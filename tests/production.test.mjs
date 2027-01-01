import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import pg from 'pg'
import { createApp } from '../server/app.mjs'
import { databaseUrl, serverConfig } from '../server/config.mjs'
import { first, openDatabase } from '../server/db.mjs'
import { provisionFirstAdmin, resetAdminPassword } from '../server/provision-admin.mjs'
import { seedReference } from '../server/seed.mjs'

const origin='https://slotin.example.test'
const env={
 NODE_ENV:'production',SLOTIN_MODE:'production',APP_ORIGIN:origin,
 DATABASE_URL:'postgresql://fixture:fixture@db.example.test:5432/slotin?sslmode=verify-full'
}

test('production config fails closed and keeps connection secrets out of startup errors',()=>{
 const config=serverConfig(env)
 assert.equal(config.production,true)
 assert.equal(config.databaseUrl,env.DATABASE_URL)
 assert.equal(config.emailDelivery,false)
 assert.equal(serverConfig({...env,SUPABASE_URL:'stale-value',SMTP_USER:'stale-value'}).emailDelivery,false)
 assert.throws(()=>serverConfig({...env,ENABLE_EMAIL_DELIVERY:'1'}),/when enabling email delivery/)
 assert.throws(()=>serverConfig({...env,DATABASE_URL:undefined}),/DATABASE_URL/)
 assert.throws(()=>serverConfig({...env,APP_ORIGIN:'http://localhost:5173'}),/public HTTPS origin/)
 assert.throws(()=>serverConfig({...env,SLOTIN_MODE:'development'}),/SLOTIN_MODE=production/)
 assert.throws(()=>serverConfig(env,true),/Vite development mode/)
 assert.throws(()=>databaseUrl({DATABASE_URL:env.DATABASE_URL.replace('verify-full','disable')}),/verified TLS/)
 assert.throws(()=>serverConfig({...env,GOOGLE_CLIENT_ID:'fixture'}),/both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/)
})

const native=process.env.SLOTIN_ISOLATED_TEST_DB
async function assertEmptyNativeTarget(value){
 const url=new URL(value)
 assert.ok(['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname==='/slotin_install',
  'The native test requires a disposable loopback database named slotin_install.')
 const client=new pg.Client({connectionString:value,ssl:{rejectUnauthorized:true}})
 await client.connect()
 try {
  assert.equal((await first(client,"SELECT to_regnamespace('slotin') IS NULL AS empty")).empty,true,
   'Use a fresh disposable database for the integration test.')
 } finally {await client.end()}
}

test('a fresh production install supports a single username administrator and local password rotation without email',async()=>{
 if(native) await assertEmptyNativeTarget(native)
 const open=()=>openDatabase(native?{databaseUrl:native,tls:true}:{dataDir:'memory://'})
 const db=await open()
 const server=createApp(db,{origin,secure:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port
 const username='first-owner'
 const password='Admin#4271'
 const newPassword='Rotate#123456789'
 const signIn=(password,status=200)=>post('/auth/login',{username,password,admin:true},status)
 async function post(path,body,status,headers={}){
  const response=await fetch(base+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
  assert.equal(response.status,status,path)
  return response
 }
 try {
  await seedReference(db)
  assert.equal((await first(db,'SELECT count(*)::int AS n FROM profiles')).n,0)
  assert.equal((await first(db,'SELECT count(*)::int AS n FROM matches')).n,0)
  assert.equal((await first(db,'SELECT count(*)::int AS n FROM venues')).n,0)
  if(native){
   assert.equal((await first(db,'SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()')).ssl,true)
   assert.equal((await first(db,'SELECT rolsuper FROM pg_roles WHERE rolname=current_user')).rolsuper,false)
  }
  assert.equal((await fetch(base+'/healthz')).status,200)
  await post('/auth/demo',{admin:true},404)
  assert.equal((await fetch(base+'/api/admin/dashboard')).status,401)
  await assert.rejects(provisionFirstAdmin(db,username,'a'.repeat(9)),/10–16 characters/)
  await assert.rejects(provisionFirstAdmin(db,username,'a'.repeat(17)),/10–16 characters/)
  const created=await Promise.all([provisionFirstAdmin(db,username,password),provisionFirstAdmin(db,username,password)])
  assert.deepEqual(created.sort(),[false,true])
  const admin=await first(db,'SELECT id,email,verified,password_hash FROM profiles WHERE admin_username=$1',[username])
  assert.equal(admin.email,null)
  assert.equal(admin.verified,false)
  assert.notEqual(admin.password_hash,password)
  await post('/auth/login',{username,password},400)
  await post('/auth/forgot',{email:'first-owner@example.test',purpose:'verify'},403,{Origin:'https://other.example.test'})
  await post('/auth/forgot',{email:'first-owner@example.test',purpose:'reset'},404)
  await post('/auth/redeem',{},404)
  const login=await signIn(password)
  assert.equal((await login.json()).destination,'/admin/dashboard')
  const issued=login.headers.getSetCookie()[0]
  assert.match(issued,/; Secure/i)
  assert.match(issued,/; HttpOnly/i)
  const cookie=issued.split(';')[0]
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie}})).status,200)
  const second=(await signIn(password)).headers.getSetCookie()[0].split(';')[0]
  await assert.rejects(resetAdminPassword(db,username,'a'.repeat(17)),/10–16 characters/)
  await resetAdminPassword(db,username,newPassword)
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie}})).status,401)
  assert.equal((await fetch(base+'/api/admin/bookings/setup',{headers:{cookie:second}})).status,401)
  await signIn(password,401)
  const renewed=(await signIn(newPassword)).headers.getSetCookie()[0].split(';')[0]
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie:renewed}})).status,200)
  await post('/auth/logout',{admin:true},200,{cookie:renewed})
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie:renewed}})).status,401)
  let rateLimited=false
  for (let attempt=0;attempt<46;attempt++) {
   const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
   await response.json()
   if(response.status===429){rateLimited=true;break}
   assert.equal(response.status,400)
  }
  assert.equal(rateLimited,true)
 } finally {
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
  await db.close()
 }
 if(native){
  const reopened=await open()
  try {assert.equal((await first(reopened,'SELECT verified FROM profiles WHERE admin_username=$1',[username])).verified,false)}
  finally {await reopened.close()}
 }
})
