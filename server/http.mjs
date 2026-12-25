import { Router } from 'express'
import { z } from 'zod'
import nodemailer from 'nodemailer'
import { first, rows } from './db.mjs'
import { googleSignIn } from './google.mjs'
import { checkPassword, clearSession, digest, getSession, hashPassword, setSession, token } from './auth.mjs'

export function fail(status, message, reason) {
  throw Object.assign(new Error(message), { status, reason })
}
export const text = (max, min=0) => z.string().trim().min(min).max(max)
export const key = z.string().regex(/^[a-z0-9-]{1,80}$/)
export const uuid = z.uuid()
export const level = z.string().trim().min(1).max(40)
export const password = z.string().min(10).max(128)
export const email = z.email().max(254).transform(value=>value.toLowerCase())
export const availability = ['Morning','Afternoon','Evening','Weekdays','Weekends']
export const picture = z.string().max(1100000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
export const media = z.string().max(1000).regex(/^(\/media\/[a-z0-9.-]+|\/api\/media\/[a-f0-9-]{36}|https:\/\/[^\s]+)$/i)
export const staff = ['super_admin','moderator','support']

const notificationTypes = {
  'You joined a match':'match_joined','Match approved':'match_approved','Match rejected':'match_rejected',
  'Match cancelled':'match_cancelled','A player joined your match':'player_joined','A player left your match':'player_left',
  'A slot is available':'waiting_list','Your match is coming up':'reminder','Account warning':'account_warning'
}

export async function notify(db, userId, title, body, href, eventKey=null) {
  if (!userId) return
  const kind=notificationTypes[title]??'general'
  const reference=href.startsWith('/matches/')?href.split('/')[2]:null
  await db.query(`INSERT INTO notifications(user_id,title,body,href,event_key,kind,reference_id)
    SELECT $1,$2,$3,$4,$5,$6,$7 FROM profiles p LEFT JOIN user_preferences u ON u.user_id=p.id
    WHERE p.id=$1 AND ($6='account_warning' OR COALESCE(u.notifications,true)) ON CONFLICT(user_id,event_key) DO NOTHING`,
    [userId,title,body,href,eventKey,kind,reference])
}
export async function alertPlayers(db, id, title, body, chatUpdate=false) {
  const players = await rows(db,`SELECT user_id FROM match_participants WHERE match_id=$1 AND status='confirmed'
    AND user_id IS DISTINCT FROM (SELECT host_id FROM matches WHERE id=$1)
    AND (NOT $2::boolean OR user_id NOT IN (SELECT user_id FROM muted_matches WHERE match_id=$1))
    UNION SELECT user_id FROM match_waitlists WHERE match_id=$1 AND NOT $2::boolean`,[id,chatUpdate])
  for (const player of players) await notify(db,player.user_id,title,body,'/matches/'+id)
}

function localRequest(req) {
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    && ['127.0.0.1','localhost','::1','[::1]'].includes(req.hostname)
}

export function authRoutes(db, { demo, secure, origin, mailer }) {
  const router = Router()
  const google=googleSignIn(db,{origin,secure})
  const smtp = mailer ?? (process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null)
  const limits = new Map()
  function rateLimit(req,res,next) {
    const now = Date.now()
    if (limits.size > 3000) for (const [key,entry] of limits) if (entry.ends<now) limits.delete(key)
    const current = limits.get(req.ip)
    if (!current || current.ends<now) limits.set(req.ip,{ count:1, ends:now+600000 })
    else if (++current.count>45) return next(Object.assign(new Error('Too many attempts. Try again in a few minutes.'),{status:429}))
    next()
  }
  async function issue(profile, purpose) {
    const value = token()
    await db.query('INSERT INTO auth_tokens VALUES($1,$2,$3,$4)',[digest(value),profile.id,purpose,new Date(Date.now()+(purpose==='verify'?86400000:3600000))])
    const path = purpose==='verify'?'/verify-email':'/reset-password'
    if (smtp) {
      await smtp.sendMail({ from:process.env.MAIL_FROM, to:profile.email, subject:purpose==='verify'?'Verify your SlotIn account':'Reset your SlotIn password', text:'Open '+origin+path+'?token='+value })
    }
    return demo?path+'?token='+value:undefined
  }
  if (google) {
    router.get('/google',rateLimit,google.start)
    router.get('/google/callback',rateLimit,google.finish)
  }
  router.post('/demo',rateLimit,async (req,res)=>{
    if (!demo||!localRequest(req)) fail(404,'This route is only available in the local demo.')
    const admin=z.object({admin:z.boolean().default(false)}).parse(req.body).admin
    const emailAddress=admin?'admin@slotin.test':'arjun.nair@example.test'
    const profile=await first(db,'SELECT p.id,p.onboarded,r.role FROM profiles p JOIN user_roles r ON r.user_id=p.id WHERE p.email=$1 AND p.verified AND NOT p.suspended',[emailAddress])
    if (!profile||profile.role!==(admin?'super_admin':'user')) fail(403,'The demo account is unavailable.')
    await setSession(db,res,profile.id,admin,false,secure)
    res.json({destination:admin?'/admin/dashboard':profile.onboarded?'/home':'/onboarding'})
  })
  router.get('/session',async (req,res)=>{
    const admin = req.query.admin==='1'
    const profile = await getSession(db,req,admin,true)
    res.json({ user:profile?.suspended?null:profile??null, restricted:Boolean(profile?.suspended), demo, google:Boolean(google) })
  })
  router.post('/register',rateLimit,async (req,res)=>{
    const input = z.object({ name:text(80,2), email, password, phone:text(20).regex(/^[+0-9 ()-]*$/).optional(), city_id:key, terms:z.literal(true) }).parse(req.body)
    if (!await first(db,'SELECT 1 FROM cities WHERE id=$1 AND active',[input.city_id])) fail(400,'Select a supported city.')
    if (await first(db,'SELECT 1 FROM profiles WHERE email=$1',[input.email])) fail(409,'An account with this email already exists.')
    const profile = await db.transaction(async tx=>{
      const user = await first(tx,'INSERT INTO profiles(name,email,password_hash,phone,city_id,verified,full_name) VALUES($1,$2,$3,$4,$5,$6,$1) RETURNING *',
        [input.name,input.email,await hashPassword(input.password),input.phone||null,input.city_id,demo])
      await tx.query('INSERT INTO user_roles(user_id) VALUES($1)',[user.id])
      await notify(tx,user.id,'Welcome to SlotIn','Set up your sports preferences and find a game.','/onboarding')
      return user
    })
    if (demo) await setSession(db,res,profile.id,false,false,secure)
    else await issue(profile,'verify')
    res.status(201).json({ signedIn:demo })
  })
  router.post('/login',rateLimit,async (req,res)=>{
    const input = z.object({ email,password:z.string().max(128),admin:z.boolean().default(false),remember:z.boolean().default(false) }).parse(req.body)
    const profile = await first(db,'SELECT p.*,r.role FROM profiles p JOIN user_roles r ON r.user_id=p.id WHERE p.email=$1',[input.email])
    if (!(await checkPassword(input.password,profile?.password_hash)) || !profile || input.admin!==staff.includes(profile.role)) fail(401,'Check your email and password.')
    if (profile.suspended) fail(403,'This account is suspended. Contact SlotIn support.','account_restricted')
    if (!profile.verified) fail(403,'Verify your email before signing in.','email_unverified')
    await setSession(db,res,profile.id,input.admin,input.remember,secure)
    res.json({ destination:input.admin?'/admin/dashboard':profile.onboarded?'/home':'/onboarding' })
  })
  router.post('/logout',async (req,res)=>{
    await clearSession(db,req,res,req.body?.admin===true,secure)
    res.json({ ok:true })
  })
  router.post('/forgot',rateLimit,async (req,res)=>{
    const input = z.object({email,purpose:z.enum(['reset','verify']).default('reset')}).parse(req.body)
    const profile = await first(db,'SELECT id,email,verified FROM profiles WHERE email=$1',[input.email])
    const demoLink = profile && (input.purpose==='reset'||!profile.verified) ? await issue(profile,input.purpose) : undefined
    res.json({ demoLink:localRequest(req)?demoLink:undefined })
  })
  router.post('/redeem',rateLimit,async (req,res)=>{
    const input = z.object({ token:z.string().regex(/^[\w-]{43}$/), purpose:z.enum(['verify','reset']), password:password.optional() }).parse(req.body)
    if (input.purpose==='reset'&&!input.password) fail(400,'Choose a new password.')
    const newHash = input.password?await hashPassword(input.password):null
    await db.transaction(async tx=>{
      const item = await first(tx,'DELETE FROM auth_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id',[digest(input.token),input.purpose])
      if (!item) fail(400,'This link has expired or was already used.')
      await tx.query('DELETE FROM auth_tokens WHERE user_id=$1 AND purpose=$2',[item.user_id,input.purpose])
      if (input.purpose==='verify') await tx.query('UPDATE profiles SET verified=true WHERE id=$1',[item.user_id])
      else {
        await tx.query('UPDATE profiles SET password_hash=$2 WHERE id=$1',[item.user_id,newHash])
        await tx.query('DELETE FROM sessions WHERE user_id=$1',[item.user_id])
      }
    })
    res.json({ok:true})
  })
  return router
}

export function requireUser(db, admin=false) {
  return async (req,res,next)=>{
    req.user = await getSession(db,req,admin,true)
    if (req.user?.suspended) fail(403,'This account is suspended. Contact SlotIn support.','account_restricted')
    if (!req.user || (admin&&!staff.includes(req.user.role))) fail(401,admin?'Sign in to the admin console.':'Sign in to continue.')
    next()
  }
}
