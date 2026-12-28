import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { openDatabase, first } from '../server/db.mjs'
import { createApp } from '../server/app.mjs'
import { venuePlaces } from '../server/venue-places.mjs'
import { createEmailService } from '../server/email.mjs'
import { fixtureAdmin, fixturePassword, fixturePlayer, seedFixtures } from './fixtures.mjs'
import { seedReference } from '../server/seed.mjs'

test('the incremental migration preserves historical venues and blocks new duplicate identities',async t=>{
 const db=new PGlite('memory://')
 t.after(()=>db.close())
 const directory=new URL('../migrations/',import.meta.url)
 const migration='009_venue_requests.sql'
 for(const name of (await readdir(directory)).sort().filter(name=>name<migration)){
  await db.exec((await readFile(new URL(name,directory),'utf8')).replace(/^\uFEFF/,''))
 }
 await seedReference(db)
 const insert=`INSERT INTO venues(id,name,city_id,locality,address,rate,google_place_id)
  VALUES($1,$2,'tvm','Palayam',$3,500,$4)`
 await db.query(insert,['legacy-a','Original Ground','Stadium Road','PLACE_LEGACY'])
 await db.query(insert,['legacy-b','Original Ground','Stadium Road','PLACE_LEGACY'])
 await db.exec(await readFile(new URL(migration,directory),'utf8'))
 assert.equal((await first(db,"SELECT count(*)::int AS count FROM venues WHERE google_place_id='PLACE_LEGACY'")).count,2)
 await db.query(insert+' ON CONFLICT(id) DO UPDATE SET rate=750',['legacy-a','Original Ground','Stadium Road','PLACE_LEGACY'])
 assert.equal((await first(db,"SELECT rate FROM venues WHERE id='legacy-a'")).rate,750)
 await assert.rejects(db.query(insert,['duplicate-id','Other Ground','Other Road','PLACE_LEGACY']),{code:'23505'})
 await assert.rejects(db.query(insert,['duplicate-address','original-ground','Stadium Road.',null]),{code:'23505'})
 await db.exec('CREATE ROLE venue_client; GRANT USAGE ON SCHEMA slotin TO venue_client; GRANT SELECT ON venue_requests TO venue_client; SET ROLE venue_client')
 assert.equal((await first(db,'SELECT count(*)::int AS count FROM venue_requests')).count,0)
})

test('venue discovery and review preserve private match drafts and the existing match approval flow',async t=>{
 const db=await openDatabase({dataDir:'memory://'})
 await seedFixtures(db)
 await db.query("UPDATE venues SET google_place_id='GREENFIELD_PLACE' WHERE id='greenfield'")
 let upstreamSearch
 const places=venuePlaces('fixture-server-key',async (url,options)=>{
  if(url.endsWith(':searchText')){
   upstreamSearch=JSON.parse(options.body)
   if(upstreamSearch.textQuery.startsWith('offline'))throw new Error('Simulated network failure')
   return Response.json({places:[{id:'GREENFIELD_PLACE',displayName:{text:'Greenfield Turf Arena'},
    formattedAddress:'Karyavattom, Kerala',location:{latitude:8.56,longitude:76.88}}]})
  }
  const id=url.split('/').at(-1)
  return id==='UNKNOWN_PLACE'?new Response(null,{status:404}):Response.json({id})
 })
 const emails=[]
 const emailService=createEmailService(db,{origin:'https://slotin.example.test',from:{address:'mail@example.test'},
  transport:{sendMail:async message=>{emails.push(message);return {accepted:[message.to.address]}}}})
 const server=createApp(db,{venuePlaces:places,emailService}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
 const base='http://127.0.0.1:'+server.address().port+'/api'
 function client(){
  let cookie=''
  return async (path,method='GET',data,status=200)=>{
   const response=await fetch(base+path,{method,headers:{cookie,...(data&&{'Content-Type':'application/json'})},body:data&&JSON.stringify(data)})
   cookie=response.headers.get('set-cookie')?.split(';')[0]??cookie
   const result=await response.json()
   assert.ok((Array.isArray(status)?status:[status]).includes(response.status),path+' '+response.status+' '+JSON.stringify(result))
   return result
  }
 }
 const owner=client(),other=client(),admin=client(),guest=client()
 await owner('/auth/login','POST',{email:fixturePlayer,password:fixturePassword})
 await other('/auth/login','POST',{email:'diya.thomas@example.test',password:fixturePassword})
 await admin('/auth/login','POST',{email:fixtureAdmin,password:fixturePassword,admin:true})
 const endpoint='/venue-requests'
 const adminEndpoint='/admin/venue-requests'
 const venue={name:'Harbour Sports Centre',city_id:'tvm',locality:'Palayam',address:'12 Harbour Grounds Road, Palayam',
  description:'A public sports facility with outdoor football pitches.',google_place_id:null,latitude:null,longitude:null,
  rate:null,opening:null,closing:null,amenities:'Water station',website:'https://venue.example.test/',notes:'Review pitch access.',
  sports:['football'],public_venue:true}
 const match={title:'Football at the Harbour',sport_id:'football',city_id:'tvm',locality:'Palayam',venue_id:'',
  description:'An afternoon football match for nearby players.',skill:'Beginner',beginner:true,newcomer:true,date:'',
  start:'',end:'',capacity:10,existing:0,host_playing:true,waitlist:true,paid:false,venue_cost:0,price:0,equipment:'Shoes',rules:'',cancellation:''}
 const draft=()=>({id:randomUUID(),edit_match_id:null,data:match})
 const payload={venue,draft:draft()}
 const catalog=()=>guest('/catalog')
 const search=(query)=>'/venue-search?city_id=tvm&sport_id=football&locality=Karyavattom&q='+query

 await t.test('Google search is authenticated, location biased and resolves an approved Place ID',async()=>{
  await guest(search('turf'),'GET',undefined,401)
  const [result]=await owner(search('turf'))
  assert.deepEqual(result.venues.map(item=>item.id),['greenfield'])
  assert.match(upstreamSearch.textQuery,/turf, Football, sports venue, Karyavattom, Thiruvananthapuram/i)
  assert.match((await owner(search('offline'),'GET',undefined,502)).error,/enter the venue manually/i)
  await owner(endpoint,'POST',{...payload,venue:{...venue,google_place_id:'UNKNOWN_PLACE'}},400)
  await owner(endpoint,'POST',{...payload,venue:{...venue,google_place_id:'GREENFIELD_PLACE'}},200)
 })

 let created,duplicate,record
 await t.test('manual submissions deduplicate concurrently and only expose the linked draft to its owner',async()=>{
  await owner(endpoint,'POST',{...payload,venue:{...venue,notes:'Email me at someone@example.test'}},400)
  await owner(endpoint,'POST',{...payload,venue:{...venue,website:'not a website'}},400)
  const otherDraft=draft()
  const results=await Promise.all([
   owner(endpoint,'POST',payload,[200,201]),
   other(endpoint,'POST',{venue:{...venue,name:' HARBOUR Sports-Centre ',address:'12 Harbour Grounds Road Palayam'},draft:otherDraft},[200,201])
  ])
  created=results.find(result=>result.created)
  duplicate=results.find(result=>!result.created)
  assert.ok(created?.request_id)
  assert.equal(duplicate?.request_id,null)
  assert.equal((await admin(adminEndpoint+'/notices')).count,1)
  assert.equal((await catalog()).venues.some(item=>item.name.toLowerCase().includes('harbour')),false)
  assert.equal((await owner(endpoint)).drafts.length,1)
  assert.equal((await other(endpoint)).drafts.length,1)
  const requestOwner=results[0].created?owner:other
  const follower=results[0].created?other:owner
  assert.equal((await follower(endpoint)).requests.length,0)
  await follower('/venue-match-drafts/'+created.draft_id,'GET',undefined,404)
  await follower(endpoint+'/'+created.request_id,'PUT',venue,404)
  record=(await admin(adminEndpoint))[0]
  await owner(adminEndpoint+'/'+record.id,'PATCH',{action:'approve',version:record.updated_at},401)
  await admin(adminEndpoint+'/'+record.id,'PATCH',{action:'request_changes',version:record.updated_at,reason:'Please confirm the court surface.'})
  const pending=(await requestOwner(endpoint)).requests[0]
  assert.equal(pending.status,'changes_requested')
  assert.equal(pending.reason,'Please confirm the court surface.')
  await requestOwner(endpoint+'/'+record.id,'PUT',{...venue,description:'Public football pitches with an artificial playing surface.'})
  record=(await admin(adminEndpoint))[0]
  assert.equal(record.status,'pending')
 })

 await t.test('concurrent approvals publish one eligible venue and retain draft contents until match submission',async()=>{
  const approval={action:'approve',version:record.updated_at}
  await Promise.all([admin(adminEndpoint+'/'+record.id,'PATCH',approval),admin(adminEndpoint+'/'+record.id,'PATCH',approval)])
  const listed=(await catalog()).venues.filter(item=>item.name===venue.name)
  assert.equal(listed.length,1)
  assert.deepEqual(listed[0].sports,['football'])
  assert.equal(listed[0].rate,null)
  assert.equal(listed[0].opening,null)
  const saved=await owner('/venue-match-drafts/'+payload.draft.id)
  assert.deepEqual(saved.data,match)
  assert.equal(saved.venue_id,listed[0].id)
  const input={...match,starts_at:new Date(Date.now()+3600000).toISOString(),
   ends_at:new Date(Date.now()+7200000).toISOString(),draft_id:saved.id}
  await owner('/matches','POST',{...input,venue_id:record.id},400)
  assert.equal((await owner('/venue-match-drafts/'+saved.id)).id,saved.id)
  const submitted=await owner('/matches','POST',{...input,venue_id:listed[0].id},201)
  assert.equal((await owner('/matches/'+submitted.id)).status,'pending')
  await owner('/venue-match-drafts/'+saved.id,'GET',undefined,404)
  await other('/venue-match-drafts/'+(created.draft_id===saved.id?duplicate.draft_id:created.draft_id))
  await owner(endpoint,'POST',{...payload,draft:draft()},200)
  assert.equal((await first(db,'SELECT count(*)::int AS total FROM venue_requests')).total,1)
  const queued=await first(db,"SELECT count(*)::int AS total FROM email_outbox WHERE kind='venue_request_update'")
  assert.ok(queued.total>=1)
  assert.equal(emails.length,0)
 })

 await t.test('rejecting with feedback keeps the venue private and preserves the match draft',async()=>{
  const item={...venue,name:'Unavailable Courts',address:'94 Stadium Road, Palayam'}
  const submission=await owner(endpoint,'POST',{venue:item,draft:draft()},201)
  const saved=(await admin(adminEndpoint)).find(r=>r.id===submission.request_id)
  await admin(adminEndpoint+'/'+saved.id,'PATCH',{action:'reject',version:saved.updated_at,reason:'The facility is not open to the public.'})
  const rejected=(await owner(endpoint)).requests.find(r=>r.id===saved.id)
  assert.equal(rejected.status,'rejected')
  assert.match(rejected.reason,/open to the public/)
  assert.equal((await owner('/venue-match-drafts/'+submission.draft_id)).venue_status,'rejected')
  assert.equal((await catalog()).venues.some(item=>item.name==='Unavailable Courts'),false)
 })
})
