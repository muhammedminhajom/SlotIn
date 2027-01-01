import express from 'express'
import { fileURLToPath } from 'node:url'
import { ZodError } from 'zod'
import { authRoutes } from './http.mjs'
import { playerRoutes } from './player.mjs'
import { matchRoutes } from './matches.mjs'
import { adminRoutes } from './admin.mjs'
import { first, rows } from './db.mjs'
import { notify } from './http.mjs'
import { openEvents } from './live.mjs'
import { mediaRoutes } from './media.mjs'
import { adminSupportRoutes, contactRoutes } from './support.mjs'
import { supportEmail } from './email.mjs'
import { settingsRoutes } from './settings.mjs'
import { deliverAfter, notificationEnabled, notificationPolicy } from './settings-policy.mjs'
import { adminVenueRequestRoutes, venueRequestRoutes } from './venue-requests.mjs'
import { adminBookingRoutes, bookingRoutes } from './bookings.mjs'

export function createApp(db,options={}) {
  const app=express()
  app.disable('x-powered-by')
  if (options.trustProxy) app.set('trust proxy',1)
  app.use((req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=(self)'})
    if (options.secure) res.set('Strict-Transport-Security','max-age=31536000')
    next()
  })
  app.use(['/verify-email','/reset-password','/settings/confirm-email','/api/auth/google/callback'],(_req,res,next)=>{
    res.set({'Referrer-Policy':'no-referrer','Cache-Control':'no-store'})
    next()
  })
  for (const weight of [400,700]) {
    const name=`poppins-latin-${weight}-normal.woff2`
    const path=fileURLToPath(import.meta.resolve(`@fontsource/poppins/files/${name}`))
    app.get('/media/'+name,(_req,res)=>res.set('Access-Control-Allow-Origin','*').sendFile(path,{maxAge:'1d'}))
  }
  app.get('/healthz',async (_req,res)=>{
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex'})
    try {
      await db.query('SELECT 1')
      res.json({status:'ok'})
    } catch {
      res.status(503).json({status:'unavailable'})
    }
  })
  app.use('/api',(req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'})
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
      const requestOrigin=req.get('origin')
      const sameOrigin=requestOrigin===(options.origin??req.protocol+'://'+req.get('host'))
      if (requestOrigin&&!sameOrigin) return res.status(403).json({error:'Request origin is invalid.'})
      if (req.get('sec-fetch-site')==='cross-site') return res.status(403).json({error:'Cross-site requests are blocked.'})
    }
    next()
  })
  app.use('/api',express.json({limit:'1250kb'}))
  app.use('/api/auth',authRoutes(db,options))
  app.get('/api/events',openEvents(db))
  app.use('/api/media',mediaRoutes(db))
  app.use('/api/contact',contactRoutes(db,options.emailService))
  app.use('/api/settings',settingsRoutes(db,options))
  app.use('/api/admin/support',adminSupportRoutes(db,options.emailService))
  app.use('/api/admin/venue-requests',adminVenueRequestRoutes(db,options.venuePlaces,options.emailService))
  app.use('/api/admin/bookings',adminBookingRoutes(db))
  app.use('/api/bookings',bookingRoutes(db))
  app.use('/api/admin',adminRoutes(db,options))
  app.use('/api',venueRequestRoutes(db,options.venuePlaces),playerRoutes(db,options),matchRoutes(db,options))
  app.get('/api/platform',async (_req,res)=>{
    res.json({support:await supportEmail(db)})
  })
  app.use('/api',(_req,res)=>res.status(404).json({error:'Endpoint not found.'}))
  app.use((error,_req,res,_next)=>{
    if (res.headersSent) return res.end()
    if (error instanceof ZodError) {
      const issue=error.issues[0]
      return res.status(400).json({error:'Check '+(issue.path.join('.')||'the submitted fields')+'. '+(issue.code==='unrecognized_keys'?'Unexpected fields were included.':issue.message)})
    }
    if (error.code==='23505') return res.status(409).json({error:'This record already exists.'})
    if (['23503','23514','22P02'].includes(error.code)) return res.status(400).json({error:'One or more selections are invalid.'})
    if (error.type==='entity.parse.failed') return res.status(400).json({error:'Send a valid JSON request.'})
    if (error.type==='entity.too.large') return res.status(413).json({error:'The submitted data is too large.'})
    if (error.status && (error.status<500||[502,503].includes(error.status))) return res.status(error.status).json({error:error.message,...(error.reason?{code:error.reason}:{})})
    console.error('SlotIn request failed.',{code:error.code})
    res.status(500).json({error:'SlotIn could not complete that request. Try again.'})
  })
  return app
}

export async function sendReminders(db,emailService) {
  const now=new Date()
  await db.transaction(async tx=>{
    const held=await rows(tx,`SELECT id,user_id,kind,reference_id,delivery_minutes,delivery_expires_at FROM notifications
      WHERE delivery_pending AND dismissed_at IS NULL AND visible_at<=now() ORDER BY visible_at LIMIT 100 FOR UPDATE SKIP LOCKED`)
    for (const notice of held) {
      const preferences=await notificationPolicy(tx,notice.user_id)
      const active=notice.kind!=='reminder'||await first(tx,`SELECT 1 FROM matches m WHERE id=$1 AND status='approved'
        AND published_at IS NOT NULL AND starts_at>now() AND date_trunc('milliseconds',starts_at)=$3::timestamptz
        AND (host_id=$2 OR EXISTS (SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$2 AND status='confirmed'))`,
      [notice.reference_id,notice.user_id,notice.delivery_expires_at])
      if (!active||!notificationEnabled(preferences,'app',notice.kind,notice.delivery_minutes)) {
        await tx.query('UPDATE notifications SET delivery_pending=false,dismissed_at=now() WHERE id=$1',[notice.id])
        continue
      }
      const after=deliverAfter(preferences,notice.kind,now)
      if (after) await tx.query('UPDATE notifications SET visible_at=$2 WHERE id=$1',[notice.id,after])
      else await tx.query('UPDATE notifications SET delivery_pending=false WHERE id=$1',[notice.id])
    }
    const reminders=await rows(tx,`SELECT m.id,m.title,m.starts_at,recipient.user_id FROM matches m
      CROSS JOIN LATERAL (SELECT user_id FROM match_participants p WHERE p.match_id=m.id AND p.status='confirmed'
        UNION SELECT m.host_id WHERE m.host_id IS NOT NULL) recipient
      WHERE m.status='approved' AND m.published_at IS NOT NULL AND m.starts_at>now() AND m.starts_at<=now()+interval '24 hours'
      ORDER BY m.id,recipient.user_id`)
    for (const item of reminders) {
      const preferences=await notificationPolicy(tx,item.user_id)
      if (!preferences) continue
      const remaining=(+new Date(item.starts_at)-+now)/60000
      const timing=preferences.reminders.filter(minutes=>minutes>=remaining).sort((a,b)=>a-b)[0]
      if (!timing) continue
      const event=`${item.id}:${new Date(item.starts_at).toISOString()}:${timing}`
      await notify(tx,item.user_id,'Your match is coming up',item.title,'/matches/'+item.id,'reminder:'+event,
        {minutes:timing,now,expiresAt:item.starts_at})
      await emailService?.queue(tx,item.user_id,'reminder',event,{id:item.id,title:item.title,startsAt:item.starts_at,minutes:timing})
    }
  })
}
