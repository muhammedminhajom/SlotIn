import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { existsSync } from 'node:fs'
import { first, openDatabase } from './db.mjs'
import { seedReference } from './seed.mjs'
import { createApp, sendReminders } from './app.mjs'
import { createEmailService, mailercloudTransport, supportEmail } from './email.mjs'
import { createSupabaseAuth } from './supabase-auth.mjs'
import { loadEnvironment, protectBrowserMapsKey, serverConfig } from './config.mjs'
import { mountWebsite } from './website.mjs'
import { venuePlaces } from './venue-places.mjs'

let config,smtp,supabaseAuth
const local=process.argv.includes('--local')
const dev=local||process.argv.includes('--dev')
try {
  loadEnvironment()
  if (local) Object.assign(process.env,{
    NODE_ENV:'development', SLOTIN_MODE:'development', DATABASE_URL:'',
    APP_ORIGIN:'', HOST:'127.0.0.1', TRUST_PROXY:'0',
    ENABLE_EMAIL_DELIVERY:'0', GOOGLE_CLIENT_ID:'', GOOGLE_CLIENT_SECRET:'',
    GOOGLE_MAPS_API_KEY:''
  })
  config=serverConfig(process.env,dev)
  if (config.production&&!existsSync('dist/index.html')) throw new Error('Run npm run build first.')
  smtp=config.emailDelivery?mailercloudTransport(process.env):null
  if (config.emailDelivery&&process.env.SUPABASE_URL) supabaseAuth=createSupabaseAuth({url:process.env.SUPABASE_URL,secret:process.env.SUPABASE_SECRET_KEY})
} catch (error) {
  console.error('SlotIn startup configuration:',error.code?'Check the environment file format and permissions.':error.message)
  process.exit(1)
}

let server,db,vite,emailService
try {
  db=await openDatabase({databaseUrl:config.databaseUrl,tls:config.production})
  if (config.production&&await first(db,"SELECT 1 FROM platform_settings WHERE key IN ('demo_seed_v1','demo_local_login')")) {
    throw Object.assign(new Error('Legacy fixture markers detected.'),{code:'LEGACY_FIXTURES'})
  }
  await seedReference(db)
  await supportEmail(db)
  if (smtp) emailService=createEmailService(db,{origin:config.origin,...smtp})
  const website=createApp(db,{secure:config.production,origin:config.origin,trustProxy:config.trustProxy,supabaseAuth,emailService,
    venuePlaces:venuePlaces(process.env.GOOGLE_MAPS_API_KEY)})
  server=createHttpServer(website)
  if (dev) {
    protectBrowserMapsKey(process.env)
    const { createServer }=await import('vite')
    vite=await createServer({envPrefix:['VITE_GOOGLE_MAPS_API_KEY','VITE_GOOGLE_MAPS_MAP_ID'],server:{middlewareMode:true,hmr:{server}},appType:'spa'})
    website.use(vite.middlewares)
  } else mountWebsite(website,db,config.origin)
  server.listen(config.port,config.host)
  await once(server,'listening')
} catch (error) {
  server?.close()
  await vite?.close()
  await db?.close()
  console.error('SlotIn could not start.',error.code==='EADDRINUSE'?'The configured port is already in use.':
    error.code==='LEGACY_FIXTURES'?'Legacy fixture markers were found. Review the database before using it for production.':
    'Check PostgreSQL connectivity, schema permissions and build assets.',{code:error.code})
  process.exit(1)
}

const shutdown=new AbortController()
let reminderTask,deliveryTask
function reminders() {
  if (reminderTask) return
  reminderTask=db.query('UPDATE venues SET latitude=NULL,longitude=NULL,google_coordinates_expires_at=NULL WHERE google_coordinates_expires_at<=now()')
    .then(()=>sendReminders(db,emailService)).catch(error=>{
      console.error('SlotIn reminder worker failed.',{code:error.code})
    }).finally(()=>{reminderTask=undefined})
}
function delivery() {
  if (!emailService||deliveryTask) return
  deliveryTask=emailService.drain(shutdown.signal).catch(error=>{
    console.error('SlotIn email worker failed.',{code:error.code})
  }).finally(()=>{deliveryTask=undefined})
}
const reminderTimer=setInterval(reminders,60000).unref()
const emailTimer=emailService?setInterval(delivery,5000).unref():null
reminders()
delivery()
console.log('SlotIn is ready at '+config.origin)
async function stop() {
  if (shutdown.signal.aborted) return
  shutdown.abort()
  clearInterval(reminderTimer)
  clearInterval(emailTimer)
  server.close()
  server.closeAllConnections()
  await vite?.close()
  await Promise.all([reminderTask,deliveryTask])
  await db.close()
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void stop())
