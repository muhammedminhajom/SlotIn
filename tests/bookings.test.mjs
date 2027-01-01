import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import pg from 'pg'
import { createApp } from '../server/app.mjs'
import { first, openDatabase } from '../server/db.mjs'
import { fixtureAdmin, fixturePassword, fixturePlayer, seedFixtures } from './fixtures.mjs'
import { dayKey } from './support.mjs'

test('booking setup, ownership, price snapshots and parallel reservations',async t=>{
 const databaseUrl=process.env.SLOTIN_BOOKINGS_TEST_DATABASE_URL
 if(databaseUrl){
  const client=new pg.Client({connectionString:databaseUrl})
  await client.connect()
  try {
   const existing=await first(client,"SELECT 1 FROM pg_namespace WHERE nspname='slotin'")
   assert.equal(existing,undefined,'Use an empty disposable PostgreSQL database for the booking test.')
  } finally {await client.end()}
 }
 const db=await openDatabase({databaseUrl,dataDir:'memory://'})
 const server=createApp(db).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
  await db.close()
 })
 await seedFixtures(db)
 await db.query("UPDATE user_roles SET role='moderator' WHERE user_id=(SELECT id FROM profiles WHERE email='aditi.krishnan@example.test')")
 await db.query("UPDATE profiles SET onboarded=false WHERE email='nikhil.varma@example.test'")
 await db.query("UPDATE profiles SET verified=false WHERE email IN ('arjun.nair@example.test','diya.thomas@example.test')")
 const origin='http://127.0.0.1:'+server.address().port+'/api'
 function client(){
  let cookie=''
  return async (path,method='GET',data,status=200)=>{
   const response=await fetch(origin+path,{method,headers:{cookie,...(data&&{'Content-Type':'application/json'})},body:data&&JSON.stringify(data)})
   cookie=response.headers.get('set-cookie')?.split(';')[0]??cookie
   const result=await response.json()
   assert.ok([status].flat().includes(response.status),path+' '+response.status+' '+JSON.stringify(result))
   return {status:response.status,...(Array.isArray(result)?{items:result}:result)}
  }
 }
 const guest=client(),admin=client(),moderator=client(),one=client(),two=client(),newPlayer=client()
 const login=(request,email,admin=false)=>request('/auth/login','POST',{email,password:fixturePassword,admin})
 const facilities=client=>client('/bookings/facilities?venue=greenfield&date='+date)
 const date=dayKey(Date.now()+3*86400000)
 const a=randomUUID(),b=randomUUID()
 const root='/admin/bookings'
 const put=(request,id,data,status=200)=>request(root+'/venues/greenfield/facilities/'+id,'PUT',data,status)
 const setup={name:'Turf 1',facility_type:'Football Turf',photo:null,hourly_rate:1201,cancellation_minutes:60,
  active:true,sports:['football'],schedule:Array.from({length:7},(_,weekday)=>({weekday,opens_minute:360,closes_minute:1320}))}
 const book=(facility,start,duration=60)=>({id:randomUUID(),facility,date,start,duration,total_paise:1201*100*duration/60,cancellation_minutes:60})
 const reserve=(request,data,status=201)=>request('/bookings/reservations','POST',data,status)
 const mine=async request=>(await request('/bookings/mine')).items
 await Promise.all([login(admin,fixtureAdmin,true),login(moderator,'aditi.krishnan@example.test',true),login(one,fixturePlayer),
  login(two,'diya.thomas@example.test'),login(newPlayer,'nikhil.varma@example.test')])
 await t.test('only authorized staff can enable and configure public facilities',async()=>{
  assert.equal((await facilities(guest)).facilities.length,0)
  await guest(root+'/setup','GET',undefined,401)
  await moderator(root+'/setup','GET',undefined,403)
  await put(moderator,a,setup,403)
  await put(admin,a,setup)
  await put(admin,b,{...setup,name:'Court 2',facility_type:'Multi-sport court',sports:['football','badminton']})
  assert.equal((await facilities(guest)).facilities.length,0)
  await admin(root+'/venues/greenfield','PUT',{enabled:true,phone:'+91 98765 43210'})
  const listings=await facilities(guest)
  assert.equal(listings.facilities.length,2)
  assert.deepEqual(listings.types,['football turf','multi-sport court'])
  const filter='/bookings/facilities?city=tvm&sport=badminton&type=multi-sport+court&date='+date
  assert.deepEqual((await guest(filter+'&max_rate=1201')).facilities.map(item=>item.id),[b])
  assert.equal((await guest(filter+'&max_rate=1200')).facilities.length,0)
  const {venues}=await guest('/catalog')
  assert.equal(venues.find(item=>item.id==='greenfield').bookable,true)
  assert.equal(venues.find(item=>item.id==='jimmy-george').bookable,false)
 })
 await t.test('opening hours, blocks, account eligibility and price are rechecked',async()=>{
  await two('/matches/football-five/participation','POST',{action:'join',allow_conflict:true})
  await reserve(guest,book(a,420),401)
  await reserve(newPlayer,book(a,420),403)
  await reserve(one,book(a,330),409)
  await reserve(one,{...book(a,420),total_paise:1},409)
  await admin(root+'/facilities/'+a+'/blocks','POST',{date,start:450,duration:60,reason:'Maintenance'},201)
  await reserve(one,book(a,420),409)
  await admin(root+'/reservations','POST',{...book(a,450),offline_name:'Walk-in'},409)
  const {facility}=await guest('/bookings/facilities/'+a+'?date='+date)
  assert.equal(facility.availability[0],'closed')
  assert.equal(facility.availability[14],'available')
  assert.equal(facility.availability[15],'closed')
  const {items}=await admin(root+'/facilities/'+a+'/blocks')
  await admin(root+'/facilities/'+a+'/blocks/'+items[0].id,'DELETE')
  assert.equal((await guest('/bookings/facilities/'+a+'?date='+date)).facility.availability[15],'available')
 })
 let winner,loser,winningRequest
 await t.test('overlapping requests yield one booking and retries reuse its reference',async()=>{
  const firstRequest=book(a,600),secondRequest=book(a,630)
  const results=await Promise.all([reserve(one,firstRequest,[201,409]),reserve(two,secondRequest,[201,409])])
  assert.deepEqual(results.map(result=>result.status).sort(),[201,409])
  const firstWon=results[0].status===201
  ;[winner,loser,winningRequest]=firstWon?[one,two,firstRequest]:[two,one,secondRequest]
  const same=await reserve(winner,winningRequest,200)
  assert.equal(same.id,winningRequest.id)
  assert.equal((await mine(winner)).length,1)
  assert.equal((await mine(loser)).length,0)
  assert.equal((await guest('/bookings/facilities/'+a+'?date='+date)).facility.availability[winningRequest.start/30],'booked')
  await loser('/bookings/reservations/'+same.id+'/cancel','POST',{},404)
  await admin(root+'/facilities/'+a+'/blocks','POST',{date,start:winningRequest.start,duration:30,reason:'Maintenance'},409)
 })
 await t.test('two courts can be booked in parallel and offline bookings use the same rules',async()=>{
  const offlineRequest={...book(b,900,30),player_email:fixturePlayer}
  const [online,offline]=await Promise.all([
   reserve(one,book(a,900,30)),
   admin(root+'/reservations','POST',offlineRequest,201)
  ])
  assert.equal((await admin(root+'/reservations','POST',offlineRequest,200)).id,offline.id)
  await admin(root+'/reservations','POST',{...offlineRequest,player_email:'diya.thomas@example.test'},409)
  assert.equal((await mine(one)).find(item=>item.id===online.id).total_paise,60050)
  assert.equal((await mine(one)).find(item=>item.id===offline.id).source,'offline')
  await reserve(two,book(b,900,30),409)
  await reserve(two,book(b,930,30))
  const simultaneous=book(a,1020)
  const results=await Promise.all([reserve(one,simultaneous,[200,201]),reserve(one,simultaneous,[200,201])])
  assert.deepEqual(results.map(item=>item.status).sort(),[200,201])
  await admin(root+'/reservations/'+offline.id+'/payment','PUT',{status:'paid'})
  assert.equal((await mine(one)).find(item=>item.id===offline.id).payment_status,'paid')
 })
 await t.test('price and policy are retained, cancellations release time and staff actions are logged',async()=>{
  await put(admin,a,{...setup,hourly_rate:1900,cancellation_minutes:120})
  assert.equal((await mine(winner)).find(item=>item.id===winningRequest.id).total_paise,120100)
  assert.equal((await mine(winner)).find(item=>item.id===winningRequest.id).cancellation_minutes,60)
  const playerCancel='/bookings/reservations/'+winningRequest.id+'/cancel'
  await db.query('UPDATE booking_reservations SET cancellation_minutes=10080 WHERE id=$1',[winningRequest.id])
  assert.equal((await mine(winner)).find(item=>item.id===winningRequest.id).can_cancel,false)
  await winner(playerCancel,'POST',{},409)
  await db.query('UPDATE booking_reservations SET cancellation_minutes=60 WHERE id=$1',[winningRequest.id])
  await winner(playerCancel,'POST',{})
  await winner(playerCancel,'POST',{})
  assert.equal((await mine(winner)).find(item=>item.id===winningRequest.id).status,'cancelled')
  assert.equal((await guest('/bookings/facilities/'+a+'?date='+date)).facility.availability[winningRequest.start/30],'available')
  const offline=(await admin(root+'?venue=greenfield&facility='+b+'&date='+date+'&status=upcoming&q=arjun')).bookings[0]
  assert.equal(offline.source,'offline')
  await admin(root+'/reservations/'+offline.id+'/cancel','POST',{reason:'Operator closed the court.'})
  assert.equal((await mine(one)).find(item=>item.id===offline.id).cancellation_reason,'Operator closed the court.')
  assert.equal((await mine(one)).find(item=>item.id===offline.id).payment_status,'paid')
  const log=await first(db,"SELECT detail FROM admin_activity_logs WHERE action='bookings' AND target=$1 ORDER BY id DESC LIMIT 1",[offline.id])
  assert.match(log.detail,/Operator closed the court/)
  const notices=(await one('/me')).notifications
  assert.ok(notices.some(item=>item.title==='Booking confirmed'&&item.href==='/booking/mine'))
  assert.ok(notices.some(item=>item.title==='Booking cancelled'&&item.body.includes('Operator closed')))
  await db.query("UPDATE booking_reservations SET starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' WHERE id=$1",[offline.id])
  assert.equal((await mine(one)).find(item=>item.id===offline.id).status,'cancelled')
  await db.query("UPDATE booking_reservations SET starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' WHERE id=$1",[(await mine(two))[0].id])
  assert.equal((await mine(two))[0].status,'completed')
 })
})
