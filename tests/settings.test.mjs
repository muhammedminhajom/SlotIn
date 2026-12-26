import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { openDatabase, first } from '../server/db.mjs'
import { createApp, sendReminders } from '../server/app.mjs'
import { createEmailService } from '../server/email.mjs'
import { notify } from '../server/http.mjs'
import { seedFixtures, fixtureAdmin, fixturePassword, testMailbox } from './fixtures.mjs'
import { quietUntil } from '../server/settings-policy.mjs'

test('SlotIn settings update authenticated accounts and apply to the existing workflows',async t=>{
 const db=await openDatabase({dataDir:'memory://'})
 await seedFixtures(db)
 const mailbox=testMailbox()
 const sent=[]
 const emailService=createEmailService(db,{origin:'https://slotin.example.test',from:{name:'SlotIn',address:'slotin@example.test'},
  transport:{sendMail:async message=>{sent.push(message);return {accepted:[message.to.address]}}}})
 const server=createApp(db,{emailService,mailer:mailbox.mailer,origin:'https://slotin.example.test'}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()})
 const base='http://127.0.0.1:'+server.address().port+'/api'
 function client(agent='Mozilla/5.0 (Windows NT 10.0) Chrome/140'){
  const cookies=new Map()
  return async (path,method='GET',data,status=200)=>{
   const response=await fetch(base+path,{method,headers:{'User-Agent':agent,cookie:[...cookies].map(pair=>pair.join('=')).join('; '),
    ...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)})
   for(const header of response.headers.getSetCookie()){
    const [name,value]=header.split(';')[0].split('=')
    cookies.set(name,value)
   }
   const result=await response.json()
   assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(result)}`)
   return result
  }
 }
 const viewer=client(),player=client(),otherDevice=client('Mozilla/5.0 (iPhone) Mobile Safari/605'),guest=client(),admin=client()
 const password='SettingsTestPass2026'
 const email='settings-player@example.test'
 async function register(who,address,name){
  await who('/auth/register','POST',{email:address,name,password,city_id:'tvm',terms:true},201)
  await who('/auth/redeem','POST',{purpose:'verify',token:mailbox.link(address,'/verify-email').searchParams.get('token')})
  await who('/auth/login','POST',{email:address,password})
 }
 await register(player,email,'Settings Player')
 await register(viewer,'settings-viewer@example.test','Settings Viewer')
 const id=(await player('/auth/session')).user.id
 const viewerId=(await viewer('/auth/session')).user.id
 await guest('/settings','GET',undefined,401)

 await t.test('general, profile, sports, location and accessibility persist across sessions',async()=>{
  await player('/settings/preferences/general','PATCH',{homepage:'/explore',clock:'24',matchView:'list'})
  await player('/settings/preferences/general','PATCH',{timezone:'invalid'},400)
  await player('/settings/preferences/accessibility','PATCH',{size:'large',contrast:true,focus:true})
  const profile={name:'Edited Player',full_name:'Full Player Name',username:'slotin_player',phone:'+91 1234567890',
   city_id:'tvm',locality:'Karyavattom',bio:'Player bio',avatar:null}
  await player('/settings/profile','PUT',profile)
  await viewer('/settings/profile','PUT',profile,409)
  const {preferences}=await player('/settings')
  await player('/settings/sports','PUT',{newcomer:true,sports:[{sport_id:'football',level:'Beginner'}],
   preferences:{...preferences.sports,days:[1,1],times:['Morning'],price:'free',maxCost:250}})
  await player('/settings/sports','PUT',{newcomer:true,sports:[{sport_id:'not-active',level:'Beginner'}],preferences:preferences.sports},400)
  await player('/settings/location','PUT',{city_id:'tvm',locality:'',preferred:'Karyavattom',preferences:{radius:5,view:'map',mapTheme:'website'}})
  await player('/settings/locations','POST',{label:'Home ground',city_id:'tvm',locality:'Karyavattom'},201)
  const [saved]=await player('/settings/locations')
  await viewer('/settings/locations/'+saved.id,'DELETE')
  assert.deepEqual(await viewer('/settings/locations'),[])
  assert.equal((await player('/settings/locations')).length,1)
  await db.query('UPDATE profiles SET onboarded=true WHERE id=$1',[id])
  assert.equal((await otherDevice('/auth/login','POST',{email,password})).destination,'/explore')
  const state=await otherDevice('/settings')
  assert.equal(state.profile.username,profile.username)
  assert.deepEqual(state.preferences.sports.days,[1])
  assert.equal(state.preferences.accessibility.size,'large')
  assert.equal(state.preferences.location.radius,5)
  assert.equal((await otherDevice('/profile')).sports[0].sport_id,'football')
  await db.query("UPDATE matches SET price=0 WHERE id='football-five'")
  const discovery=await otherDevice('/discover?sport=football&price=free&tz=Asia%2FKolkata')
  const football=discovery.matches.find(match=>match.id==='football-five')
  assert.ok(football?.relevance>=18)
  await player('/settings/preferences/privacy','PATCH',{personalized:false})
  assert.ok((await otherDevice('/discover')).matches.every(match=>match.relevance===0))
 })

 await t.test('match privacy and blocking are enforced by the API',async()=>{
  const match='football-five'
  await db.query("UPDATE matches SET host_id=$1 WHERE id=$2",[id,match])
  await db.query("INSERT INTO match_participants(match_id,user_id,status) VALUES($1,$2,'confirmed')",[match,viewerId])
  await player('/settings/preferences/privacy','PATCH',{visibility:'participants',city:true,sports:true,skill:true})
  const publicMatch=await guest('/matches/'+match)
  assert.equal(publicMatch.host_id,null)
  assert.equal(publicMatch.host_name,'SlotIn host')
  assert.equal((await viewer('/matches/'+match)).host_name,'Edited Player')
  const path='/matches/'+match+'/players/'+id
  const shared=await viewer(path)
  assert.deepEqual(shared.sports,[{name:'Football',level:'Beginner'}])
  assert.ok(shared.city)
  for (const field of ['email','phone','locality','settings','username'])assert.ok(!(field in shared),field)
  await player('/settings/preferences/privacy','PATCH',{visibility:'private'})
  await viewer(path,'GET',undefined,404)
  await player('/settings/preferences/privacy','PATCH',{visibility:'participants'})
  await viewer('/blocks/'+id,'POST',{block:true})
  assert.ok((await viewer('/settings/blocks'))[0].blocked_at)
  await viewer(path,'GET',undefined,404)
  await player('/matches/'+match+'/chat','POST',{body:'See you at the match.'},201)
  assert.ok(!(await viewer('/matches/'+match+'/chat')).messages.some(message=>message.user_id===id))
  assert.ok(!(await viewer('/me')).notifications.some(message=>message.href==='/matches/'+match+'/chat'))
  await viewer('/blocks/'+id,'POST',{block:false})
  assert.deepEqual(await viewer('/settings/blocks'),[])
 })

 await t.test('quiet hours, queued delivery checks, login history and device revocation',async()=>{
  await player('/settings/preferences/notifications','PATCH',{start:'22:00',end:'07:00',days:[7],quiet:true,timezone:'Asia/Kolkata'})
  const {preferences}=await player('/settings')
  assert.equal(quietUntil(preferences.notifications,new Date('2026-12-27T19:00:00Z')).toISOString(),'2026-12-28T01:30:00.000Z')
  await notify(db,id,'Venue details changed','Venue moved','/matches/football-five','held-test',{now:new Date('2026-12-27T19:00:00Z')})
  assert.equal((await first(db,"SELECT delivery_pending FROM notifications WHERE user_id=$1 AND event_key='held-test'",[id])).delivery_pending,true)
  assert.ok(!(await player('/me')).notifications.some(notice=>notice.body==='Venue moved'))
  await db.query("UPDATE notifications SET visible_at=now() WHERE user_id=$1 AND event_key='held-test'",[id])
  await player('/settings/preferences/notifications','PATCH',{venue_changed:false})
  await sendReminders(db)
  assert.ok((await first(db,"SELECT dismissed_at FROM notifications WHERE user_id=$1 AND event_key='held-test'",[id])).dismissed_at)
  await player('/settings/preferences/notifications','PATCH',{quiet:false})
  await emailService.queue(db,id,'match_joined','settings-test',{id:'football-five',title:'Existing match'})
  await player('/settings/preferences/notifications','PATCH',{match_joined:false})
  await notify(db,id,'You joined a match','Existing match','/matches/football-five','settings-test')
  assert.ok(!(await player('/me')).notifications.some(notice=>notice.title==='You joined a match'))
  await emailService.drain()
  const delivery=await first(db,"SELECT status,error_code FROM email_outbox WHERE user_id=$1 AND event_key='settings-test'",[id])
  assert.deepEqual(delivery,{status:'skipped',error_code:'recipient_preferences'})
  assert.ok(!sent.some(message=>message.subject==='Your match spot is confirmed'))
  await guest('/auth/login','POST',{email,password:'IncorrectPassword'},401)
  const security=await player('/settings/sessions')
  assert.equal(security.sessions.filter(item=>item.current).length,1)
  assert.equal(security.sessions.find(item=>!item.current).browser,'Safari')
  assert.ok(security.activity.some(item=>item.succeeded===false))
  await player('/settings/sessions/others','DELETE',{password:'IncorrectPassword'},400)
  await player('/settings/sessions/others','DELETE',{password})
  assert.equal((await otherDevice('/auth/session')).user,null)
 })

 await t.test('support tickets and replies remain owner-scoped; verified email changes and account lifecycle work',async()=>{
  const result=await player('/contact','POST',{full_name:'Full Player Name',email,subject:'Settings feedback',category:'Feedback and Suggestions',
   message:'The account preferences are helpful.',privacy:true,rating:4},202)
  assert.deepEqual(await viewer('/contact/mine'),[])
  await admin('/auth/login','POST',{email:fixtureAdmin,password:fixturePassword,admin:true})
  const inbox=await admin('/admin/support')
  const item=inbox.items.find(ticket=>ticket.ticket_number===result.ticket)
  assert.ok(item)
  await admin('/admin/support/'+item.id+'/replies','POST',{id:randomUUID(),message:'Thank you for your feedback.'},202)
  assert.equal((await player('/contact/mine'))[0].replies[0].message,'Thank you for your feedback.')
  const data=await player('/settings/export')
  assert.equal(data.profile[0].email,email)
  assert.equal(data.hostedMatches[0].id,'football-five')
  assert.equal(data.profile[0].password_hash,undefined)

  const newEmail='settings-changed@example.test'
  await player('/settings/email','POST',{email:newEmail,password},202)
  assert.equal((await player('/auth/session')).user.email,email)
  const token=sent.at(-1).text.match(/#token=([\w-]{43})/)?.[1]
  assert.ok(token)
  await guest('/settings/email/confirm','POST',{token})
  await guest('/settings/email/confirm','POST',{token},400)
  assert.equal((await player('/auth/session')).user,null)
  await player('/auth/login','POST',{email:newEmail,password})
  await player('/profile','DELETE',{password},400)
  await player('/settings/deactivate','POST',{password,confirmed:true},409)
  await db.query("UPDATE matches SET host_id=NULL WHERE id='football-five'")
  await player('/settings/deactivate','POST',{password,confirmed:true})
  await player('/auth/login','POST',{email:newEmail,password},403)
  await player('/auth/login','POST',{email:newEmail,password,reactivate:true})
  await player('/profile','DELETE',{password,confirmed:true,confirmation:'DELETE'})
  assert.equal((await player('/auth/session')).user,null)
  assert.ok(await first(db,'SELECT id FROM profiles WHERE id=$1',[viewerId]))
 })
})
