import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { googleSignIn } from './google.mjs'
import { adminUsername, checkPassword, clearSession, digest, getSession, hashPassword, recordLogin, setSession, token } from './auth.mjs'
import { deliverAfter, notificationEnabled, notificationPolicy } from './settings-policy.mjs'
import { logAuthEmail } from './supabase-auth.mjs'
import { termsVersion } from './policies.mjs'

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
const reauthenticationAttempts=new Map()

export function limitReauthentication(req,_res,next) {
  const now=Date.now()
  if (reauthenticationAttempts.size>=1000) for (const [id,attempt] of reauthenticationAttempts) {
    if (attempt.until<=now) reauthenticationAttempts.delete(id)
  }
  const id=req.user.id
  const attempt=reauthenticationAttempts.get(id)
  if (attempt?.until>now) {
    if (++attempt.count>12) fail(429,'Too many attempts. Try again in a few minutes.')
  } else reauthenticationAttempts.set(id,{count:1,until:now+10*60000})
  next()
}

const notificationTypes = {
  'You joined a match':'match_joined','Match approved':'match_approved','Match rejected':'match_rejected',
  'Match cancelled':'match_cancelled','A player joined your match':'player_joined','A player left your match':'player_left',
  'A slot is available':'waiting_list','Waiting list updated':'waiting_list','Your match is coming up':'reminder','Account warning':'account_warning',
  'Match details updated':'match_rescheduled','Match changes approved':'match_rescheduled','Match changes under review':'match_rescheduled',
  'Venue details changed':'venue_changed','Newcomer pool joined':'pool_joined','Newcomer pool changed':'pool_assigned',
  'Your pool has a match':'pool_assigned','Match update':'match_message'
}

export async function notify(db,userId,title,body,href,eventKey=null,{
  minutes,now=new Date(),kind=notificationTypes[title]??'general',
  reference=href.startsWith('/matches/')?href.split('/')[2]:null,expiresAt
}={}) {
  if (!userId) return
  const preferences=await notificationPolicy(db,userId)
  if (!notificationEnabled(preferences,'app',kind,minutes)) return
  const visibleAt=deliverAfter(preferences,kind,now)
  if (expiresAt&&visibleAt&&visibleAt>=new Date(expiresAt)) return
  await db.query(`INSERT INTO notifications(user_id,title,body,href,event_key,kind,reference_id,visible_at,delivery_pending,delivery_minutes,delivery_expires_at)
    SELECT id,$2,$3,$4,$5,$6,$7,COALESCE($8,now()),$8 IS NOT NULL,$9,$10 FROM profiles WHERE id=$1 ON CONFLICT(user_id,event_key) DO NOTHING`,
    [userId,title,body,href,eventKey,kind,reference,visibleAt,minutes??null,expiresAt??null])
}
export async function alertPlayers(db, id, title, body, chatUpdate=false) {
  const players = await rows(db,`SELECT p.user_id FROM match_participants p JOIN matches m ON m.id=p.match_id
    WHERE p.match_id=$1 AND p.status='confirmed' AND p.user_id IS DISTINCT FROM m.host_id
    AND (NOT $2::boolean OR (
      NOT EXISTS (SELECT 1 FROM muted_matches mute WHERE mute.match_id=$1 AND mute.user_id=p.user_id)
      AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE (b.user_id=p.user_id AND b.blocked_id=m.host_id)
        OR (b.user_id=m.host_id AND b.blocked_id=p.user_id))))
    UNION SELECT user_id FROM match_waitlists WHERE match_id=$1 AND NOT $2::boolean`,[id,chatUpdate])
  for (const player of players) await notify(db,player.user_id,title,body,'/matches/'+id)
}

export function authRoutes(db, { secure, origin, mailer, supabaseAuth, emailService }) {
  const router = Router()
  const authEmail=Boolean(supabaseAuth||mailer)
  const google=googleSignIn(db,{origin,secure,emailService})
  const limits = new Map()
  function rateLimit(req,res,next) {
    const now = Date.now()
    if (limits.size > 3000) for (const [key,entry] of limits) if (entry.ends<now) limits.delete(key)
    const current = limits.get(req.ip)
    if (!current || current.ends<now) limits.set(req.ip,{ count:1, ends:now+600000 })
    else if (++current.count>45) return next(Object.assign(new Error('Too many attempts. Try again in a few minutes.'),{status:429}))
    next()
  }
  async function issueLocal(profile, purpose) {
    const value = token()
    await db.query('INSERT INTO auth_tokens VALUES($1,$2,$3,$4)',[digest(value),profile.id,purpose,new Date(Date.now()+(purpose==='verify'?86400000:3600000))])
    const path = purpose==='verify'?'/verify-email':'/reset-password'
    try {
      await mailer.sendMail({ to:profile.email, subject:purpose==='verify'?'Verify your SlotIn account':'Reset your SlotIn password', text:'Open '+origin+path+'?token='+value })
      return true
    } catch {
      await db.query('DELETE FROM auth_tokens WHERE token_hash=$1',[digest(value)])
      return false
    }
  }
  async function markVerified(tx, userId) {
    const updated = await first(tx,'UPDATE profiles SET verified=true WHERE id=$1 AND NOT verified RETURNING id',[userId])
    if (updated) await emailService?.queue(tx,userId,'welcome','account_created')
  }
  async function issueProvider(userId, purpose) {
    return db.transaction(async tx=>{
      const profile = await first(tx,'SELECT id,name,email,verified FROM profiles WHERE id=$1 AND NOT suspended FOR UPDATE',[userId])
      if (!profile || (purpose==='verify' && profile.verified)) return true
      const claimed = await first(tx,`INSERT INTO auth_email_requests(user_id,purpose,requested_at) VALUES($1,$2,now())
        ON CONFLICT(user_id,purpose) DO UPDATE SET requested_at=excluded.requested_at
        WHERE auth_email_requests.requested_at<=now()-interval '1 minute' RETURNING user_id`,[userId,purpose])
      if (!claimed) return true
      let status
      try {
        status = await supabaseAuth.issue(profile,purpose)
      } catch (error) {
        logAuthEmail(purpose,'request_failed',error)
        return false
      }
      if (status==='confirmed') await markVerified(tx,userId)
      logAuthEmail(purpose,status)
      return true
    })
  }
  if (google) {
    router.get('/google',rateLimit,google.start)
    router.get('/google/callback',rateLimit,google.finish)
  }
  router.get('/session',async (req,res)=>{
    const admin = req.query.admin==='1'
    const profile = await getSession(db,req,admin,true)
    res.json({ user:profile?.suspended?null:profile??null, restricted:Boolean(profile?.suspended), google:Boolean(google), authEmail, appEmail:Boolean(emailService) })
  })
  router.put('/theme',async (req,res)=>{
    const input=z.strictObject({accountId:uuid,admin:z.boolean(),preference:z.enum(['light','dark','system'])}).parse(req.body)
    await requireUser(db,input.admin)(req,res,()=>{})
    if (req.user.id!==input.accountId) fail(403,'The active account has changed.')
    await db.query('UPDATE profiles SET theme_preference=$2 WHERE id=$1',[req.user.id,input.preference])
    res.json({ok:true})
  })
  router.post('/register',rateLimit,async (req,res)=>{
    const input = z.object({ name:text(80,2), email, password, phone:text(20).regex(/^[+0-9 ()-]*$/).optional(), city_id:key, terms:z.literal(true) }).parse(req.body)
    if (!await first(db,'SELECT 1 FROM cities WHERE id=$1 AND active',[input.city_id])) fail(400,'Select a supported city.')
    if (await first(db,'SELECT 1 FROM profiles WHERE email=$1',[input.email])) fail(409,'An account with this email already exists.')
    const profile = await db.transaction(async tx=>{
      const user = await first(tx,'INSERT INTO profiles(name,email,password_hash,phone,city_id,full_name,terms_version,legal_acknowledged_at) VALUES($1,$2,$3,$4,$5,$1,$6,now()) RETURNING id,email',
        [input.name,input.email,await hashPassword(input.password),input.phone||null,input.city_id,termsVersion])
      await tx.query('INSERT INTO user_roles(user_id) VALUES($1)',[user.id])
      await notify(tx,user.id,'Welcome to SlotIn','Set up your sports preferences and find a game.','/onboarding')
      return user
    })
    if (authEmail) {
      const verificationSent=supabaseAuth?await issueProvider(profile.id,'verify'):await issueLocal(profile,'verify')
      return res.status(201).json({signedIn:false,verificationSent})
    }
    await setSession(db,res,profile.id,false,false,secure,req,emailService)
    res.status(201).json({signedIn:true,destination:'/onboarding'})
  })
  router.post('/login',rateLimit,async (req,res)=>{
    const credentials={password:z.string().max(128),remember:z.boolean().default(false),reactivate:z.boolean().optional()}
    const input = z.union([
      z.object({...credentials,email,admin:z.literal(false).default(false)}),
      z.object({...credentials,admin:z.literal(true),username:z.union([adminUsername,email])}),
      z.object({...credentials,admin:z.literal(true),email})
    ]).parse(req.body)
    const identifier='username' in input?input.username:input.email
    const profile = await first(db,`SELECT p.*,r.role FROM profiles p JOIN user_roles r ON r.user_id=p.id
      WHERE ${input.admin&&!identifier.includes('@')?'p.admin_username=$1':'p.email=$1'+(input.admin?' AND p.admin_username IS NULL':'')}`,[identifier])
    if (!(await checkPassword(input.password,profile?.password_hash)) || !profile || input.admin!==staff.includes(profile.role)) {
      if (profile?.role==='user'&&profile.password_hash&&!input.admin) await recordLogin(db,profile.id,req,false)
      fail(401,input.admin?'Check your username and password.':'Check your email and password.')
    }
    if (profile.suspended) fail(403,'This account is suspended. Contact SlotIn support.','account_restricted')
    if (!input.admin&&authEmail&&!profile.verified) fail(403,'Verify your email before signing in.','email_unverified')
    if (profile.deactivated_at) {
      if (!input.reactivate) fail(403,'This account is deactivated. Confirm reactivation to sign in.','account_deactivated')
      await db.query('UPDATE profiles SET deactivated_at=NULL WHERE id=$1 AND NOT suspended',[profile.id])
    }
    await setSession(db,res,profile.id,input.admin,input.remember,secure,req,emailService,profile.password_hash)
    res.json({ destination:input.admin?'/admin/dashboard':profile.onboarded?await playerHomepage(db,profile.id):'/onboarding' })
  })
  router.post('/logout',async (req,res)=>{
    await clearSession(db,req,res,req.body?.admin===true,secure)
    res.json({ ok:true })
  })
  router.post('/forgot',rateLimit,async (req,res)=>{
    if (!authEmail) fail(404,'Email recovery is unavailable.')
    const input = z.object({email,purpose:z.enum(['reset','verify']).default('reset')}).parse(req.body)
    const profile = await first(db,`SELECT p.id,p.email,p.verified FROM profiles p JOIN user_roles r ON r.user_id=p.id
      WHERE p.email=$1 AND NOT p.suspended AND r.role='user'`,[input.email])
    if (profile && (input.purpose==='reset'?profile.verified:!profile.verified)) {
      if (supabaseAuth) await issueProvider(profile.id,input.purpose)
      else await issueLocal(profile,input.purpose)
    }
    res.json({})
  })
  router.post('/redeem',rateLimit,async (req,res)=>{
    if (!authEmail) fail(404,'Email recovery is unavailable.')
    const fields={purpose:z.enum(['verify','reset']),password:password.optional()}
    const input = z.union([
      z.strictObject({...fields,token:z.string().regex(/^[\w-]{43}$/)}),
      z.strictObject({...fields,token_hash:z.string().regex(/^[\w-]{32,128}$/)})
    ]).parse(req.body)
    if (input.purpose==='reset'&&!input.password) fail(400,'Choose a new password.')
    const newHash = input.purpose==='reset'?await hashPassword(input.password):null
    let identity
    if ('token_hash' in input && supabaseAuth) {
      try {
        identity=await supabaseAuth.redeem(input.token_hash,input.purpose)
      } catch (error) {
        logAuthEmail(input.purpose,'redemption_failed',error)
        fail(error.providerStatus===429?429:503,'Email verification is temporarily unavailable. Try again in a few minutes.')
      }
      if (!identity) fail(400,'This link has expired or was already used.')
    }
    await db.transaction(async tx=>{
      // Keep already-issued SlotIn links valid during the provider cutover.
      const profile = identity
        ? await first(tx,`SELECT p.id FROM profiles p JOIN user_roles r ON r.user_id=p.id
          WHERE p.id=$1 AND p.email=$2 AND NOT p.suspended AND r.role='user' FOR UPDATE OF p`,[identity.id,identity.email])
        : 'token' in input && await first(tx,`SELECT p.id FROM auth_tokens t JOIN profiles p ON p.id=t.user_id
          JOIN user_roles r ON r.user_id=p.id WHERE t.token_hash=$1 AND t.purpose=$2 AND t.expires_at>now()
          AND r.role='user' AND NOT p.suspended FOR UPDATE OF p`,[digest(input.token),input.purpose])
      if (!profile) fail(400,'This link has expired or was already used.')
      if ('token' in input && !await first(tx,'DELETE FROM auth_tokens WHERE token_hash=$1 RETURNING user_id',[digest(input.token)])) {
        fail(400,'This link has expired or was already used.')
      }
      await tx.query('DELETE FROM auth_tokens WHERE user_id=$1 AND purpose=$2',[profile.id,input.purpose])
      if (input.purpose==='verify'||identity) await markVerified(tx,profile.id)
      if (input.purpose==='reset') {
        await tx.query('UPDATE profiles SET password_hash=$2 WHERE id=$1',[profile.id,newHash])
        await tx.query('DELETE FROM sessions WHERE user_id=$1',[profile.id])
        await tx.query('DELETE FROM pending_email_changes WHERE user_id=$1',[profile.id])
        await emailService?.queue(tx,profile.id,'password_changed',randomUUID())
      }
    })
    res.json({ok:true})
  })
  return router
}

export async function playerHomepage(db,userId) {
  const result=await first(db,"SELECT preferences#>>'{general,homepage}' AS path FROM user_settings WHERE user_id=$1",[userId])
  return result?.path??'/home'
}

export function requireUser(db, admin=false) {
  return async (req,res,next)=>{
    req.user = await getSession(db,req,admin,true)
    if (req.user?.suspended) fail(403,'This account is suspended. Contact SlotIn support.','account_restricted')
    if (!req.user || admin!==staff.includes(req.user.role)) fail(401,admin?'Sign in to the admin console.':'Sign in to continue.')
    next()
  }
}
