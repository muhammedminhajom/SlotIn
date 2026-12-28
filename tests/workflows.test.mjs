import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { once } from 'node:events'
import { openDatabase, first, rows } from '../server/db.mjs'
import { createApp, sendReminders } from '../server/app.mjs'
import { createEmailService } from '../server/email.mjs'
import { seedFixtures, fixtureAdmin, fixturePlayer, fixturePassword, testMailbox } from './fixtures.mjs'

test('player and admin workflows share a persistent relational model',async t=>{
 const db=await openDatabase({dataDir:'memory://'})
 await seedFixtures(db)
 const mailbox=testMailbox()
 const emails=[]
 const emailService=createEmailService(db,{
  origin:'https://slotin.example.test',from:{name:'SlotIn',address:'mail@example.test'},
  transport:{sendMail:async message=>{emails.push(message);return {accepted:[message.to.address]}}}
 })
 const server=createApp(db,{secure:false,emailService,mailer:mailbox.mailer,origin:'https://slotin.example.test'}).listen(0,'127.0.0.1')
 await once(server,'listening')
 const origin='http://127.0.0.1:'+server.address().port
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
 function client() {
  let cookie=''
  return async (path,method='GET',body,status=200)=>{
   const response=await fetch(origin+'/api'+path,{method,headers:{cookie,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)})
   const updated=response.headers.get('set-cookie')
   if(updated)cookie=updated.split(';')[0]
   const json=await response.json()
   assert.equal(response.status,status,path+' '+JSON.stringify(json))
   return json
  }
 }
 const guest=client(),host=client(),player1=client(),player2=client(),admin=client()
 const password='TestPlayer!2026'
 async function register(client,address,name) {
  await client('/auth/register','POST',{name,email:address,password,city_id:'tvm',terms:true},201)
  await client('/auth/redeem','POST',{purpose:'verify',token:mailbox.link(address,'/verify-email').searchParams.get('token')})
  await client('/auth/login','POST',{email:address,password})
  const {user}=await client('/auth/session')
  return user
 }
 const matchInput={
  title:'Integration Football Session',sport_id:'football',venue_id:'greenfield',description:'A friendly community match for the integration test.',
  starts_at:new Date(Date.now()+3600000).toISOString(),ends_at:new Date(Date.now()+7200000).toISOString(),
  skill:'Beginner',capacity:2,existing:1,price:0,venue_cost:0,beginner:true,newcomer:true,
  waitlist:true,equipment:'Shoes',rules:'Respect your teammates.',cancellation:'Leave through SlotIn.'
 }
 let hostId,hosted,playerOneId,playerTwoId,winner,waiting,winnerId,report
 await t.test('public catalog, registration, onboarding, and duplicate prevention',async()=>{
  const catalog=await guest('/catalog')
  assert.equal(catalog.cities.length,5)
  assert.equal(catalog.venues.length,15)
  assert.equal(catalog.matches.length,30)
  hostId=(await register(host,'host@example.test','Integration Host')).id
  playerOneId=(await register(player1,'player1@example.test','Integration Player')).id
  playerTwoId=(await register(player2,'player2@example.test','Second Player')).id
  await guest('/auth/theme','PUT',{accountId:hostId,admin:false,preference:'dark'},401)
  await host('/auth/theme','PUT',{accountId:playerOneId,admin:false,preference:'dark'},403)
  await host('/auth/theme','PUT',{accountId:hostId,admin:false,preference:'invalid'},400)
  await host('/auth/theme','PUT',{accountId:hostId,admin:true,preference:'dark'},401)
  await host('/auth/theme','PUT',{accountId:hostId,admin:false,preference:'dark'})
  assert.equal((await host('/auth/session')).user.theme_preference,'dark')
  assert.equal((await player1('/auth/session')).user.theme_preference,null)
  await guest('/auth/register','POST',{name:'Duplicate',email:'host@example.test',password,city_id:'tvm',terms:true},409)
  await host('/profile','PUT',{name:'Integration Host',city_id:'tvm',locality:'Karyavattom',avatar:null,bio:'A local player.',newcomer:true,
   public_profile:false,availability:['Evening'],sports:[{sport_id:'football',level:'Beginner'}],onboarded:true})
  const profile=await host('/profile')
  assert.equal(profile.sports[0].sport_id,'football')
  assert.equal(profile.public_profile,false)
  assert.equal((await host('/auth/session')).user.onboarded,true)
  await host('/admin/users','GET',undefined,401)
  await host('/auth/login','POST',{email:'host@example.test',password,admin:true},401)
 })
 await t.test('pending, rejection, resubmission, approval and private review data',async()=>{
  await admin('/auth/login','POST',{email:fixtureAdmin,password:fixturePassword,admin:true})
  const staffId=(await admin('/auth/session?admin=1')).user.id
  await admin('/auth/theme','PUT',{accountId:staffId,admin:true,preference:'system'})
  assert.equal((await admin('/auth/session?admin=1')).user.theme_preference,'system')
  for (const area of await admin('/admin/access')) await admin('/admin/'+area)
  assert.ok((await admin('/admin/users')).some(user=>user.id===hostId))
  const login=await guest('/auth/session')
  assert.equal(login.user,null)
  hosted=(await host('/matches','POST',matchInput,201)).id
  assert.ok((await admin('/admin/matches')).some(item=>item.id===hosted&&item.status==='pending'))
  await guest('/matches/'+hosted,'GET',undefined,404)
  await admin('/admin/matches','POST',{id:hosted,status:'rejected',reason:'Add a cancellation policy.'})
  assert.equal((await host('/matches/'+hosted)).rejection,'Add a cancellation policy.')
  assert.ok((await host('/me')).notifications.some(item=>item.title==='Match rejected'))
  await host('/matches/'+hosted,'PUT',matchInput)
  await admin('/admin/matches','POST',{id:hosted,status:'approved'})
  assert.ok((await guest('/catalog')).matches.some(item=>item.id===hosted))
  const visible=await guest('/matches/'+hosted)
  assert.equal(visible.host_name,'SlotIn host')
  assert.equal(visible.rejection,undefined)
 })
 await t.test('simultaneous joins are atomic and the waiting list receives a slot alert',async()=>{
  await guest('/matches/'+hosted+'/participation','POST',{action:'join'},401)
  const joinPath='/matches/'+hosted+'/participation'
  const results=await Promise.allSettled([player1(joinPath,'POST',{action:'join'}),player2(joinPath,'POST',{action:'join'})])
  assert.equal(results.filter(item=>item.status==='fulfilled').length,1)
  const firstWon=results[0].status==='fulfilled'
  winner=firstWon?player1:player2
  waiting=firstWon?player2:player1
  winnerId=firstWon?playerOneId:playerTwoId
  assert.equal((await guest('/matches/'+hosted)).filled,2)
  await winner(joinPath,'POST',{action:'join'},409)
  await waiting('/matches/'+hosted+'/chat','GET',undefined,403)
  await waiting(joinPath,'POST',{action:'wait'})
  await winner(joinPath,'POST',{action:'leave'})
  assert.ok((await waiting('/me')).notifications.some(item=>item.title==='A slot is available'))
  await waiting(joinPath,'POST',{action:'join'})
  assert.equal((await guest('/matches/'+hosted)).filled,2)
  assert.ok((await host('/me')).notifications.some(item=>item.title==='A player joined your match'))
  assert.equal((await waiting('/mine')).find(item=>item.id===hosted).rejection,null)
 })
 await t.test('authorized chat, private sender names, moderation, reminders and saved lists',async()=>{
  await waiting('/matches/'+hosted+'/chat','POST',{body:'I’ll see you on the turf.'},201)
  await winner('/matches/'+hosted+'/chat','GET',undefined,403)
  const chat=await host('/matches/'+hosted+'/chat')
  assert.equal(chat.messages[0].name,'Player')
  assert.equal(chat.messages[0].body,'I’ll see you on the turf.')
  await waiting('/matches/'+hosted+'/chat','POST',{body:'Email me at player@example.test'},400)
  await host('/blocks/'+chat.messages[0].user_id,'POST',{block:true})
  assert.equal((await host('/matches/'+hosted+'/chat')).messages.length,0)
  await host('/matches/'+hosted+'/chat/'+chat.messages[0].id,'DELETE')
  await waiting('/favourites/match/'+hosted,'POST',{saved:true})
  await waiting('/favourites/venue/greenfield','POST',{saved:true})
  assert.ok((await waiting('/me')).saved.some(item=>item.id===hosted))
  await sendReminders(db,emailService)
  await sendReminders(db,emailService)
  assert.equal((await waiting('/me')).notifications.filter(item=>item.title==='Your match is coming up').length,1)
 })
 await t.test('venue edits sync, pool assignment reaches members and reports reach staff',async()=>{
  const venues=await admin('/admin/venues')
  const venue=venues.find(item=>item.id==='greenfield')
  await admin('/admin/venues','POST',{...venue,rate:1500})
  assert.equal((await guest('/catalog')).venues.find(item=>item.id==='greenfield').rate,1500)
  await admin('/admin/venues','POST',{...venue,rate:1500,latitude:8.55,longitude:76.88,google_place_id:'fixture-place',google_location_selected:true})
  assert.equal(Number((await guest('/matches/'+hosted)).latitude),8.55)
  assert.equal((await guest('/matches/'+hosted)).google_place_id,'fixture-place')
  await db.query("UPDATE venues SET google_coordinates_expires_at=now()-interval '1 hour' WHERE id='greenfield'")
  const expired=(await guest('/catalog')).venues.find(item=>item.id==='greenfield')
  assert.equal(expired.latitude,null)
  assert.equal(expired.google_place_id,'fixture-place')
  assert.equal((await guest('/matches/'+hosted)).longitude,null)
  await waiting('/pools/pool-2/member','POST',{join:true})
  assert.ok((await admin('/admin/newcomer-pools')).find(item=>item.id==='pool-2').members.some(member=>member.id!==winnerId))
  await admin('/admin/newcomer-pools','POST',{action:'assign',id:'pool-2',match_id:hosted})
  assert.equal((await waiting('/pools')).find(item=>item.id==='pool-2').assigned_match,hosted)
  assert.ok((await waiting('/me')).notifications.some(item=>item.title==='Your pool has a match'))
  report=(await waiting('/reports','POST',{category:'Other issue',description:'This report is from the workflow test.',target:'/matches/'+hosted},201)).id
  await admin('/admin/reports','POST',{id:report,status:'resolved',note:'Reviewed by the moderation team.'})
  assert.equal((await waiting('/reports')).find(item=>item.id===report).status,'resolved')
  assert.ok((await waiting('/me')).notifications.some(item=>item.title==='Report status updated'))
  await admin('/admin/announcements','POST',{title:'Local test broadcast',body:'This message is for the integration test.',city_id:'tvm',audience:'all',published:true})
  assert.ok((await waiting('/me')).announcements.some(item=>item.title==='Local test broadcast'))
 })
 await t.test('filtered discovery, host participation, timing conflicts and live admin counts',async()=>{
  const filtered=await guest('/discover?city=tvm&sport=football&beginner=1&slots=1&page=1')
  assert.ok(filtered.matches.every(item=>item.city_id==='tvm'&&item.sport_id==='football'&&item.beginner&&item.status==='approved'))
  await guest('/discover?date=invalid','GET',undefined,400)
  const overlap={...matchInput,title:'Overlapping Football Session',existing:0,capacity:3,host_playing:true}
  const next=(await host('/matches','POST',overlap,201)).id
  assert.equal((await host('/matches/'+next)).host_playing,true)
  await admin('/admin/matches','POST',{id:next,status:'approved'})
  assert.equal((await guest('/matches/'+next)).filled,1)
  assert.ok((await waiting('/matches/'+next+'/join-check')).conflicts.some(item=>item.title===matchInput.title))
  await waiting('/matches/'+next+'/participation','POST',{action:'join'},409)
  const before=(await admin('/admin/dashboard')).totals.participants
  await waiting('/matches/'+next+'/participation','POST',{action:'join',allow_conflict:true})
  assert.equal((await admin('/admin/dashboard')).totals.participants,before+1)
  assert.equal((await admin('/admin/matches/'+next)).participants.length,2)
  await admin('/admin/matches/'+next,'PUT',{...overlap,title:'Updated Football Session',capacity:2})
  assert.equal((await guest('/matches/'+next)).title,'Updated Football Session')
  await admin('/admin/matches/'+next,'PUT',{...overlap,capacity:2,existing:1},400)
  await waiting('/matches/'+next+'/participation','POST',{action:'leave'})
  assert.equal((await guest('/matches/'+next)).filled,1)
  assert.equal((await admin('/admin/dashboard')).totals.participants,before)
  assert.equal((await admin('/admin/dashboard?from=2000-01-01&to=2000-02-01')).totals.matches,0)
  assert.ok((await host('/me')).notifications.some(item=>item.kind==='player_left'&&item.reference_id===next))
  assert.equal((await first(db,`SELECT status FROM match_participants WHERE match_id=$1 AND user_id<>$2`,[next,hostId])).status,'left')
 })
 await t.test('profile uploads, staff image management, warnings and notification clearing',async()=>{
  const example=await sharp({create:{width:64,height:64,channels:3,background:'#6d28d9'}}).png().toBuffer()
  const image='data:image/png;base64,'+example.toString('base64')
  const profile=await host('/profile')
  const update={...profile,name:'Updated Host',avatar:image}
  await host('/profile','PUT',update)
  assert.equal((await host('/profile')).name,'Updated Host')
  await host('/profile','PUT',{...update,avatar:'data:image/png;base64,AAAA'},400)
  const category={id:'test-futsal',name:'Test Futsal',default_slots:10,levels:['Beginner'],icon:'goal',active:true,image}
  await admin('/admin/categories','POST',category)
  const saved=(await guest('/catalog')).sports.find(item=>item.id===category.id)
  assert.ok(saved.image.startsWith('/api/media/'))
  const photo=await fetch(origin+saved.image)
  assert.equal(photo.status,200)
  assert.equal(photo.headers.get('content-type'),'image/webp')
  const venue=(await admin('/admin/venues')).find(item=>item.id==='greenfield')
  await admin('/admin/venues','POST',{...venue,images:[image],latitude:8.55,longitude:76.88})
  assert.ok((await guest('/catalog')).venues.find(item=>item.id===venue.id).images[0].startsWith('/api/media/'))
  await admin('/admin/users','POST',{id:hostId,action:'warn',reason:'Please review the SlotIn match policies.'})
  assert.ok((await admin('/admin/users/'+hostId)).history.some(item=>item.detail.startsWith('Warning')))
  assert.ok((await host('/me')).notifications.some(item=>item.kind==='account_warning'))
  await host('/notifications','DELETE')
  assert.equal((await host('/me')).notifications.length,0)
 })
 await t.test('suspension revokes access and reset tokens are one-time',async()=>{
  await admin('/admin/users','POST',{id:winnerId,suspended:true})
  assert.equal((await winner('/auth/session')).user,null)
  await winner('/profile','GET',undefined,403)
  await admin('/admin/users','POST',{id:winnerId,suspended:false})
  await guest('/auth/forgot','POST',{email:'host@example.test'})
  const token=mailbox.link('host@example.test','/reset-password').searchParams.get('token')
  await guest('/auth/redeem','POST',{token,purpose:'reset',password:'NewPlayerPass!2026'})
  await guest('/auth/redeem','POST',{token,purpose:'reset',password:'NewPlayerPass!2026'},400)
  await guest('/auth/login','POST',{email:'host@example.test',password},401)
  await guest('/auth/login','POST',{email:'host@example.test',password:'NewPlayerPass!2026'})
  assert.equal((await first(db,'SELECT count(*)::int FROM match_participants WHERE match_id=$1 AND status=\'confirmed\'',[hosted])).count,1)
 })
 await t.test('match and pool emails follow committed events and test mail stays inside the super admin account',async()=>{
  const moderator=client()
  await db.query("UPDATE user_roles SET role='moderator' WHERE user_id=$1",[winnerId])
  await moderator('/auth/login','POST',{admin:true,email:winnerId===playerOneId?'player1@example.test':'player2@example.test',password})
  const testPath='/admin/settings/test-email'
  await guest(testPath,'POST',{},401)
  await moderator(testPath,'POST',{},403)
  await admin(testPath,'POST',{email:'external@example.test'},400)
  await admin(testPath,'POST',{},202)
  await admin(testPath,'POST',{},429)
  assert.equal((await admin(testPath)).latest.status,'pending')

  await Promise.all([emailService.drain(),emailService.drain()])
  assert.equal((await admin(testPath)).latest.status,'sent')
  await admin('/admin/matches','POST',{id:hosted,status:'cancelled',reason:'Private staff note'})
  await admin('/admin/matches','POST',{id:hosted,status:'cancelled'},409)
  await sendReminders(db,emailService)
  await emailService.drain()

  const delivered=await rows(db,`SELECT kind,count(*)::int AS count FROM email_outbox WHERE status='sent'
   AND (user_id=ANY($1::uuid[]) OR kind='admin_test') AND (kind<>'reminder' OR event_key LIKE $2)
   GROUP BY kind`,[[hostId,playerOneId,playerTwoId],hosted+':%'])
  const counts=Object.fromEntries(delivered.map(item=>[item.kind,item.count]))
  assert.equal(counts.match_hosted,2)
  assert.equal(counts.match_rejected,1)
  assert.equal(counts.match_approved,2)
  assert.equal(counts.match_joined,3)
  assert.equal(counts.pool_joined,1)
  assert.equal(counts.reminder,2)
  assert.equal(counts.match_cancelled,2)
  assert.equal(counts.admin_test,1)
  assert.equal(new Set(emails.map(message=>message.messageId)).size,emails.length)
  assert.equal(emails.find(message=>message.subject==='SlotIn email test').to.address,fixtureAdmin)
  assert.ok(emails.every(message=>message.headers['mld-track-opens']==='false'))
  assert.ok(!emails.some(message=>message.text.includes('Private staff note')))
 })
 await t.test('approval and capacity edits count each offline and registered reservation once',async()=>{
  const approvalHost=client()
  await approvalHost('/auth/login','POST',{email:fixturePlayer,password:fixturePassword})
  const scenarios=[
   {capacity:10,hostPlaying:true,players:[playerOneId,playerTwoId],filled:8},
   {capacity:10,hostPlaying:false,players:[playerOneId],filled:6},
   {capacity:6,hostPlaying:true,players:[],filled:6},
   {capacity:6,hostPlaying:true,players:[playerOneId],filled:7}
  ]
  for (const {capacity,hostPlaying,players,filled} of scenarios) {
   const input={...matchInput,title:'Capacity regression match',capacity,existing:5,host_playing:hostPlaying}
   const {id}=await approvalHost('/matches','POST',input,201)
   for (const player of players) await db.query('INSERT INTO match_participants(match_id,user_id) VALUES($1,$2)',[id,player])
   if (!players.includes(playerTwoId)) {
    await db.query("INSERT INTO match_participants(match_id,user_id,status,left_at) VALUES($1,$2,'left',now())",[id,playerTwoId])
   }
   const registered=()=>rows(db,'SELECT * FROM match_participants WHERE match_id=$1 ORDER BY user_id',[id])
   const offline=()=>rows(db,'SELECT * FROM match_guest_slots WHERE match_id=$1 ORDER BY slot_no',[id])
   const beforeRegistered=await registered()
   const beforeOffline=await offline()
   const path='/admin/matches/'+id
   const beforeReview=await admin(path)
   assert.equal(beforeReview.status,'pending')
   assert.equal(beforeReview.capacity,capacity)
   assert.equal(beforeReview.filled,filled)
   assert.equal(beforeReview.host_playing,hostPlaying)
   const approve={id,status:'approved'}
   if (filled<=capacity) {
    await admin('/admin/matches','POST',approve)
    const approved=await guest('/matches/'+id)
    assert.equal(approved.capacity,capacity)
    assert.equal(approved.filled,filled)
    await admin(path,'PUT',{...input,capacity:filled,host_playing:undefined})
    assert.equal((await admin(path)).host_playing,hostPlaying)
    assert.equal((await admin(path)).capacity,filled)
    await admin(path,'PUT',{...input,capacity:filled-1},400)
    assert.equal((await admin(path)).capacity,filled)
   } else {
    const error=await admin('/admin/matches','POST',approve,400)
    assert.equal(error.error,'The capacity cannot exclude confirmed players.')
    const rejectedApproval=await admin(path)
    assert.equal(rejectedApproval.status,'pending')
    assert.equal(rejectedApproval.capacity,capacity)
    await guest('/matches/'+id,'GET',undefined,404)
   }
   assert.deepEqual(await registered(),beforeRegistered)
   assert.deepEqual(await offline(),beforeOffline)
  }
 })
})
