import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createApp } from '../server/app.mjs'
import { openDatabase, first } from '../server/db.mjs'
import { createEmailService, mailercloudTransport } from '../server/email.mjs'
import { renderSupabaseTemplate } from '../server/email-templates.mjs'
import { seedReference } from '../server/seed.mjs'
import { createSupabaseAuth } from '../server/supabase-auth.mjs'

test('Supabase confirmation and recovery emails use one-time links tied to the SlotIn account',async t=>{
  const db=await openDatabase({dataDir:'memory://'})
  await seedReference(db)
  const identities=new Map(), links=new Map(), requests=[], messages=[]
  const secret='sb_secret_test_key'
  const supabaseAuth=createSupabaseAuth({url:'https://auth.example.test',secret,fetcher:async (url,options)=>{
    assert.equal(options.headers.apikey,secret)
    const payload=options.body?JSON.parse(options.body):undefined
    requests.push({path:url.pathname,payload})
    if (url.pathname==='/auth/v1/admin/users') {
      assert.equal(payload.password,undefined)
      const identity={id:payload.id,email:payload.email,app_metadata:payload.app_metadata,user_metadata:payload.user_metadata}
      if (payload.email_confirm) identity.email_confirmed_at=new Date().toISOString()
      identities.set(identity.id,identity)
      return Response.json(identity)
    }
    if (url.pathname.startsWith('/auth/v1/admin/users/')) {
      const id=url.pathname.split('/').at(-1)
      const identity=identities.get(id)
      if (options.method==='DELETE') {
        identities.delete(id)
        return Response.json({})
      }
      if (identity&&options.method==='PUT') {
        identity.email=payload.email
        if (payload.email_confirm) identity.email_confirmed_at=new Date().toISOString()
      }
      return identity?Response.json(identity):Response.json({error_code:'user_not_found'},{status:404})
    }
    if (url.pathname==='/auth/v1/verify') {
      const link=links.get(payload.token_hash)
      if (!link || link.type!==payload.type) return Response.json({error_code:'otp_expired'},{status:403})
      links.delete(payload.token_hash)
      link.user.email_confirmed_at=new Date().toISOString()
      return Response.json({user:link.user,access_token:'must-stay-on-server'})
    }
    const type=url.pathname.endsWith('/resend')?payload.type:'recovery'
    const user=[...identities.values()].find(item=>item.email===payload.email)
    assert.ok(user)
    links.set(randomBytes(28).toString('hex'),{type,user})
    return Response.json({})
  }})
  const origin='https://slotin.example.test'
  const emailService=createEmailService(db,{origin,from:{name:'SlotIn',address:'test@example.test'},
    transport:{sendMail:async message=>{messages.push(message);return {accepted:[message.to.address]}}}})
  const server=createApp(db,{secure:true,origin,supabaseAuth,emailService}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()})
  const base=`http://127.0.0.1:${server.address().port}/api`
  async function post(path,body,status,cookie='') {
    const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)})
    assert.equal(response.status,status,path)
    return response
  }

  const input={email:'player@example.test',name:'Player <One>',password:'UnrelatedPass2026!',city_id:'tvm',terms:true}
  const registration=await post('/auth/register',input,201)
  assert.deepEqual(await registration.json(),{signedIn:false,verificationSent:true})
  await post('/auth/login',{email:input.email,password:input.password},403)
  await post('/auth/forgot',{email:input.email,purpose:'verify'},200)
  assert.equal(requests.filter(request=>request.path.endsWith('/resend')).length,1)
  assert.equal(await first(db,'SELECT id FROM email_outbox'),undefined)

  const [confirmation]=links.keys()
  await post('/auth/redeem',{token_hash:confirmation,purpose:'reset',password:'Replacement2026!'},400)
  const verified=await post('/auth/redeem',{token_hash:confirmation,purpose:'verify'},200)
  assert.deepEqual(await verified.json(),{ok:true})
  await post('/auth/redeem',{token_hash:confirmation,purpose:'verify'},400)
  const login=await post('/auth/login',{email:input.email,password:input.password},200)
  const cookie=login.headers.get('set-cookie').split(';')[0]

  assert.deepEqual(await (await post('/auth/forgot',{email:'unknown@example.test'},200)).json(),{})
  assert.deepEqual(await (await post('/auth/forgot',{email:input.email},200)).json(),{})
  const [recovery]=links.keys()
  await post('/auth/redeem',{token_hash:recovery,purpose:'reset',password:'Replacement2026!'},200)
  await post('/auth/redeem',{token_hash:recovery,purpose:'reset',password:'Replacement2026!'},400)
  assert.equal((await fetch(base+'/auth/session',{headers:{cookie}}).then(res=>res.json())).user,null)
  await post('/auth/login',{email:input.email,password:input.password},401)

  await emailService.drain()
  assert.equal(messages.length,2)
  assert.equal(messages[0].subject,'Welcome to SlotIn')
  assert.match(messages[0].html,/Hi Player &lt;One&gt;,/)
  assert.equal(messages[1].subject,'Your SlotIn password changed')
  const updated=await post('/auth/login',{email:input.email,password:'Replacement2026!'},200)
  const updatedCookie=updated.headers.get('set-cookie').split(';')[0]
  const replacementEmail='replacement@example.test'
  await post('/settings/email',{email:replacementEmail,password:'Replacement2026!'},202,updatedCookie)
  const emailChange=messages.at(-1)
  assert.equal(emailChange.to.address,replacementEmail)
  assert.equal([...identities.values()][0].email,input.email)
  const changeToken=emailChange.text.match(/#token=([\w-]{43})/)?.[1]
  assert.ok(changeToken)
  await post('/settings/email/confirm',{token:changeToken},200)
  assert.equal([...identities.values()][0].email,replacementEmail)
  const changed=await post('/auth/login',{email:replacementEmail,password:'Replacement2026!'},200)
  const changedCookie=changed.headers.get('set-cookie').split(';')[0]
  const deleted=await fetch(base+'/profile',{method:'DELETE',headers:{'Content-Type':'application/json',cookie:changedCookie},
    body:JSON.stringify({password:'Replacement2026!',confirmation:'DELETE',confirmed:true})})
  assert.equal(deleted.status,200)
  assert.equal(identities.size,0)
})

test('SMTP requires STARTTLS and checked-in Supabase templates match the untracked email layout',async()=>{
  const env={SMTP_USER:'test',SMTP_PASS:'test',SMTP_FROM_EMAIL:'test@example.test'}
  const {transport}=mailercloudTransport(env)
  assert.equal(transport.options.port,587)
  assert.equal(transport.options.secure,false)
  assert.equal(transport.options.requireTLS,true)
  assert.throws(()=>mailercloudTransport({...env,SMTP_PORT:'465'}),/587/)
  for (const [kind,file,path] of [['verify','confirm-signup','verify-email'],['reset','reset-password','reset-password']]) {
    const html=await readFile(new URL(`../supabase/email-templates/${file}.html`,import.meta.url),'utf8')
    assert.equal(html,renderSupabaseTemplate(kind))
    assert.ok(html.includes(`{{ .SiteURL }}/${path}#token_hash={{ .TokenHash }}`))
    assert.ok(html.includes('data-mc-track="off"'))
  }
})
