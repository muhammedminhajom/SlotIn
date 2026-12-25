import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { openDatabase, first } from '../server/db.mjs'
import { createApp } from '../server/app.mjs'
import { seedReference } from '../server/seed.mjs'

test('email verification, remembered cookies and secure logout work in production-mode routes',async t=>{
 const db=await openDatabase({dataDir:'memory://'})
 await seedReference(db)
 const messages=[]
 const appOrigin='https://slotin.example.test'
 const names=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET']
 const previous=names.map(name=>process.env[name])
 process.env.GOOGLE_CLIENT_ID='slotin-test.apps.googleusercontent.com'
 process.env.GOOGLE_CLIENT_SECRET=randomBytes(24).toString('hex')
 let app
 try {
  app=createApp(db,{
   demo:false,secure:true,origin:appOrigin,
   mailer:{sendMail:async item=>messages.push(item)}
  })
 } finally {
  names.forEach((name,index)=>{
   if(previous[index]===undefined)delete process.env[name]
   else process.env[name]=previous[index]
  })
 }
 const server=app.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/api'
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()})
 async function post(path,body,cookie) {
  return fetch(url+'/auth'+path,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)})
 }
 const google=await fetch(url+'/auth/google',{redirect:'manual'})
 assert.equal(google.status,302)
 const googleUrl=new URL(google.headers.get('location'))
 assert.equal(googleUrl.origin,'https://accounts.google.com')
 assert.equal(googleUrl.searchParams.get('redirect_uri'),appOrigin+'/api/auth/google/callback')
 assert.equal(googleUrl.searchParams.get('code_challenge_method'),'S256')
 assert.ok(googleUrl.searchParams.get('state'))
 assert.ok(googleUrl.searchParams.get('nonce'))
 assert.equal(googleUrl.searchParams.has('client_secret'),false)
 const rejected=await fetch(url+'/auth/google/callback?state=invalid&code=fake',{
  redirect:'manual',headers:{cookie:google.headers.get('set-cookie').split(';')[0]}
 })
 assert.equal(rejected.headers.get('location'),'/login?google=interrupted')
 const password=randomBytes(20).toString('hex')
 const input={name:'Email Verification',city_id:'tvm',email:'verify@example.test',password,terms:true}
 const register=await post('/register',input)
 assert.equal(register.status,201)
 assert.equal((await register.json()).signedIn,false)
 assert.equal(messages[0].to,input.email)
 assert.equal((await post('/login',{email:input.email,password})).status,403)
 const token=new URL(messages[0].text.split(' ').at(-1)).searchParams.get('token')
 assert.equal((await post('/redeem',{token,purpose:'verify'})).status,200)
 assert.equal((await post('/redeem',{token,purpose:'verify'})).status,400)
 const login=await post('/login',{email:input.email,password,remember:true})
 const header=login.headers.get('set-cookie')
 assert.equal(login.status,200)
 assert.match(header,/HttpOnly/i)
 assert.match(header,/Secure/i)
 assert.match(header,/Max-Age=1209600/i)
 assert.equal((await login.json()).destination,'/onboarding')
 const cookie=header.split(';')[0]
 assert.equal((await fetch(url+'/auth/session',{headers:{cookie}}).then(result=>result.json())).user.email,input.email)
 assert.equal((await post('/logout',{},cookie)).status,200)
 assert.equal((await fetch(url+'/auth/session',{headers:{cookie}}).then(result=>result.json())).user,null)
 assert.equal((await post('/demo',{admin:true})).status,404)
})

test('Phase 1 matches and confirmed players survive the Phase 2 SQL migrations',async t=>{
 const db=new PGlite('memory://')
 t.after(()=>db.close())
 const firstMigration=await readFile(new URL('../migrations/001_initial.sql',import.meta.url),'utf8')
 await db.exec(firstMigration.replace(/^\uFEFF/,''))
 await seedReference(db)
 const profile=await first(db,"INSERT INTO profiles(email,name) VALUES('legacy@example.test','Original name') RETURNING id")
 await db.query("INSERT INTO venues(id,name,city_id,locality,address,rate) VALUES('old-venue','Old Venue','tvm','Palayam','Palayam',500)")
 await db.query(`INSERT INTO matches(id,title,sport_id,venue_id,description,starts_at,ends_at,skill,capacity,existing,price)
  VALUES('legacy-match','Legacy football','football','old-venue','Existing data',now()+interval '1 day',now()+interval '25 hours','Beginner',8,3,0)`)
 await db.query('INSERT INTO match_participants(match_id,user_id) VALUES($1,$2)',['legacy-match',profile.id])
 for (const file of ['002_phase2.sql','003_confirmed_slots.sql']) {
  const sql=await readFile(new URL('../migrations/'+file,import.meta.url),'utf8')
  await db.exec(sql.replace(/^\uFEFF/,''))
 }
 assert.equal((await first(db,'SELECT full_name FROM profiles WHERE id=$1',[profile.id])).full_name,'Original name')
 assert.equal((await first(db,"SELECT count(*)::int AS filled FROM match_confirmed_slots WHERE match_id='legacy-match'")).filled,4)
 await db.query("UPDATE matches SET existing=2 WHERE id='legacy-match'")
 assert.equal((await first(db,"SELECT count(*)::int AS filled FROM match_confirmed_slots WHERE match_id='legacy-match'")).filled,3)
 const tables=await db.query(`SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='slotin'`)
 assert.ok(tables.rows.every(row=>row.rowsecurity))
})
