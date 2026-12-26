import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../server/app.mjs'
import { openDatabase, first } from '../server/db.mjs'
import { createEmailService } from '../server/email.mjs'
import { seedFixtures, fixturePlayer, fixturePassword, testMailbox } from './fixtures.mjs'

test('support tickets, deduplication, permissions and reply delivery use the existing queue',async t=>{
 const db=await openDatabase({dataDir:'memory://'})
 await seedFixtures(db)
 const mailbox=testMailbox()
 const messages=[]
 const from={name:'SlotIn',address:'sender@example.test'}
 const emailService=createEmailService(db,{origin:'https://slotin.example.test',from,transport:{sendMail:async message=>{
  messages.push(message)
  if(message.subject.startsWith('We received'))throw Object.assign(new Error('Rejected'),{code:'EENVELOPE',responseCode:550})
  return {accepted:[message.to.address]}
 }}})
 const server=createApp(db,{emailService,mailer:mailbox.mailer,origin:'https://slotin.example.test'}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()})
 const origin=`http://127.0.0.1:${server.address().port}/api`
 async function call(path,{body,cookie='',method=body?'POST':'GET',status=200}={}){
  const res=await fetch(origin+path,{method,headers:{cookie,...(body&&{'Content-Type':'application/json'})},body:body&&JSON.stringify(body)})
  const json=await res.json()
  assert.equal(res.status,status,JSON.stringify(json))
  return {json,cookie:res.headers.get('set-cookie')?.split(';')[0]}
 }
 const contact={full_name:'Guest <One>',email:'guest@example.test',subject:'Need a hand',category:'Technical Support',message:'I need assistance with the schedule.',privacy:true,website:''}
 for(const change of [{privacy:false},{message:'short'},{email:'x@example.test\r\nBcc: y@example.test'},{website:'bot'}]){
  await call('/contact',{body:{...contact,...change},status:400})
 }
 const submitted=await Promise.all([call('/contact',{body:contact,status:202}),call('/contact',{body:contact,status:202})])
 assert.equal(submitted[0].json.ticket,submitted[1].json.ticket)
 assert.equal((await first(db,'SELECT count(*)::int AS count FROM support_requests')).count,1)
 assert.equal((await first(db,'SELECT count(*)::int AS count FROM email_outbox WHERE support_ticket_id IS NOT NULL')).count,2)
 const second=await call('/contact',{body:{...contact,email:'other@example.test',category:'Privacy Request'},status:202})
 assert.notEqual(second.json.ticket,submitted[0].json.ticket)
 await call('/admin/support',{status:401})
 const player=(await call('/auth/login',{body:{email:fixturePlayer,password:fixturePassword}})).cookie
 await call('/admin/support',{cookie:player,status:401})
 const registration={name:'Support Tester',email:'staff@example.test',city_id:'tvm',password:'SupportPass!2026'}
 await call('/auth/register',{body:{...registration,terms:false},status:400})
 await call('/auth/register',{body:{...registration,terms:true},status:201})
 await call('/auth/redeem',{body:{purpose:'verify',token:mailbox.link(registration.email,'/verify-email').searchParams.get('token')}})
 const account=await first(db,'SELECT id,terms_version,legal_acknowledged_at FROM profiles WHERE email=$1',[registration.email])
 assert.equal(account.terms_version,'2026-12-25')
 assert.ok(account.legal_acknowledged_at)
 const login={body:{email:registration.email,password:registration.password,admin:true}}
 await db.query("UPDATE user_roles SET role='moderator' WHERE user_id=$1",[account.id])
 await call('/admin/support',{cookie:(await call('/auth/login',login)).cookie,status:403})
 await db.query("UPDATE user_roles SET role='support' WHERE user_id=$1",[account.id])
 const cookie=(await call('/auth/login',login)).cookie
 assert.equal((await call('/admin/support/count',{cookie})).json.unread,2)
 const filtered=await call('/admin/support?category=Technical+Support&status=New&q=Need',{cookie})
 assert.equal(filtered.json.items.length,1)
 const ticket='/admin/support/'+filtered.json.items[0].id
 for(const body of [{read:true},{priority:'High',status:'In Progress',assignToMe:true}])await call(ticket,{cookie,method:'PATCH',body})
 assert.equal((await call('/admin/support/count',{cookie})).json.unread,1)
 const reply={id:randomUUID(),message:'Thanks, we can help with your schedule.'}
 await call(ticket+'/replies',{cookie,body:reply,status:202})
 await call(ticket+'/replies',{cookie,body:reply,status:202})
 for(const status of ['Resolved','Closed'])await call(ticket,{cookie,method:'PATCH',body:{status}})
 await call(ticket+'/replies',{cookie,body:{...reply,id:randomUUID()},status:409})
 await emailService.drain()
 const detail=(await call(ticket,{cookie})).json
 assert.equal(detail.item.status,'Closed')
 assert.equal(detail.item.priority,'High')
 assert.equal(detail.item.assigned_to,account.id)
 assert.ok(detail.item.resolved_at)
 assert.equal(detail.replies.length,1)
 assert.equal(detail.replies[0].delivery,'sent')
 assert.equal(detail.delivery.find(item=>item.kind==='support_ack').status,'failed')
 const internal=messages.find(message=>message.replyTo?.address===contact.email)
 assert.equal(internal.from.address,from.address)
 assert.match(internal.html,/Guest &lt;One&gt;/)
 assert.match(internal.html,/\/admin\/support\?ticket=/)
 assert.ok(messages.some(message=>message.to.address===contact.email&&message.text.includes(reply.message)))
})
