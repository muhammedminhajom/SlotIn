import express from 'express'
import { ZodError } from 'zod'
import { authRoutes } from './http.mjs'
import { playerRoutes } from './player.mjs'
import { matchRoutes } from './matches.mjs'
import { adminRoutes } from './admin.mjs'
import { rows, first } from './db.mjs'
import { notify } from './http.mjs'
import { openEvents } from './live.mjs'
import { mediaRoutes } from './media.mjs'

export function createApp(db,options={}) {
  const app=express()
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY==='1') app.set('trust proxy',1)
  app.use((req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=(self)'})
    next()
  })
  app.use('/api',(req,res,next)=>{
    res.set('Cache-Control','no-store')
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
      const requestOrigin=req.get('origin')
      const sameOrigin=requestOrigin===options.origin||requestOrigin===req.protocol+'://'+req.get('host')
      if (requestOrigin&&!sameOrigin) return res.status(403).json({error:'Request origin is invalid.'})
      if (req.get('sec-fetch-site')==='cross-site') return res.status(403).json({error:'Cross-site requests are blocked.'})
    }
    next()
  })
  app.use('/api',express.json({limit:'1250kb'}))
  app.use('/api/auth',authRoutes(db,options))
  app.get('/api/events',openEvents(db))
  app.use('/api/media',mediaRoutes(db))
  app.use('/api/admin',adminRoutes(db))
  app.use('/api',playerRoutes(db,options),matchRoutes(db))
  app.get('/api/platform',async (_req,res)=>{
    const config=await first(db,"SELECT value FROM platform_settings WHERE key='support_email'")
    res.json({support:config?.value??'support@slotin.example',demo:options.demo})
  })
  app.use('/api',(_req,res)=>res.status(404).json({error:'Endpoint not found.'}))
  app.use((error,_req,res,_next)=>{
    if (res.headersSent) return res.end()
    if (error instanceof ZodError) return res.status(400).json({error:'Check '+(error.issues[0].path.join('.')||'the submitted fields')+'. '+error.issues[0].message})
    if (error.code==='23505') return res.status(409).json({error:'This record already exists.'})
    if (['23503','23514','22P02'].includes(error.code)) return res.status(400).json({error:'One or more selections are invalid.'})
    if (error.status && error.status<500) return res.status(error.status).json({error:error.message,...(error.reason?{code:error.reason}:{})})
    console.error(error)
    res.status(500).json({error:'SlotIn could not complete that request. Try again.'})
  })
  return app
}

export async function sendReminders(db) {
  const reminders=await rows(db,`SELECT m.id,m.title,p.user_id FROM matches m JOIN match_participants p ON p.match_id=m.id AND p.status='confirmed'
    WHERE m.status='approved' AND m.starts_at BETWEEN now() AND now()+interval '24 hours'
    UNION SELECT m.id,m.title,m.host_id FROM matches m WHERE m.status='approved' AND m.host_id IS NOT NULL
    AND m.starts_at BETWEEN now() AND now()+interval '24 hours'`)
  for (const item of reminders) await notify(db,item.user_id,'Your match is coming up',item.title,'/matches/'+item.id,'reminder:'+item.id)
}
