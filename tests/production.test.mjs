import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import pg from 'pg'
import { createApp } from '../server/app.mjs'
import { databaseUrl, serverConfig } from '../server/config.mjs'
import { first, openDatabase } from '../server/db.mjs'
import { provisionFirstAdmin } from '../server/provision-admin.mjs'
import { seedReference } from '../server/seed.mjs'
import { testMailbox } from './fixtures.mjs'

const origin='https://slotin.example.test'
const env={
 NODE_ENV:'production',SLOTIN_MODE:'production',APP_ORIGIN:origin,
 DATABASE_URL:'postgresql://fixture:fixture@db.example.test:5432/slotin?sslmode=verify-full',
 SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture',
 SMTP_USER:'fixture',SMTP_PASS:'fixture',SMTP_FROM_EMAIL:'system@example.test'
}

test('production config fails closed and keeps connection secrets out of startup errors',()=>{
 const config=serverConfig(env)
 assert.equal(config.production,true)
 assert.equal(config.databaseUrl,env.DATABASE_URL)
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

test('a fresh installation has only reference data and first-admin provisioning requires email verification',async()=>{
 if(native) await assertEmptyNativeTarget(native)
 const open=()=>openDatabase(native?{databaseUrl:native,tls:true}:{dataDir:'memory://'})
 const db=await open()
 const mailbox=testMailbox()
 const server=createApp(db,{origin,secure:true,mailer:mailbox.mailer}).listen(0,'127.0.0.1')
 await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port
 const address='first-owner@example.test'
 const password='FixtureAdminPassword!2026'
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
  assert.equal(await provisionFirstAdmin(db,address,password),true)
  assert.equal(await provisionFirstAdmin(db,'another@example.test','UnrelatedFixture!2026'),false)
  await post('/auth/login',{email:address,password,admin:true},403)
  await post('/auth/forgot',{email:address,purpose:'verify'},403,{Origin:'https://other.example.test'})
  assert.deepEqual(await (await post('/auth/forgot',{email:address,purpose:'verify'},200)).json(),{})
  const link=mailbox.link(address,'/verify-email')
  assert.equal(link.origin,origin)
  await post('/auth/redeem',{purpose:'verify',token:link.searchParams.get('token')},200)
  const login=await post('/auth/login',{email:address,password,admin:true},200)
  const issued=login.headers.getSetCookie()[0]
  assert.match(issued,/; Secure/i)
  assert.match(issued,/; HttpOnly/i)
  const cookie=issued.split(';')[0]
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie}})).status,200)
  await post('/auth/logout',{admin:true},200,{cookie})
  assert.equal((await fetch(base+'/api/admin/dashboard',{headers:{cookie}})).status,401)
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
  try {assert.equal((await first(reopened,'SELECT verified FROM profiles WHERE email=$1',[address])).verified,true)}
  finally {await reopened.close()}
 }
})
