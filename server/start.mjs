import express from 'express'
import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { openDatabase } from './db.mjs'
import { provisionAdmin, seedDemo, seedReference } from './seed.mjs'
import { createApp, sendReminders } from './app.mjs'

if (existsSync('.env')) process.loadEnvFile()

const dev=process.argv.includes('--dev')
const demo=process.env.SLOTIN_MODE!=='production'
const port=Number(process.env.PORT || (dev?5173:4173))
const host=process.env.HOST || '127.0.0.1'
const origin=process.env.APP_ORIGIN || 'http://localhost:'+port
if (!demo && (!process.env.DATABASE_URL || !process.env.SMTP_URL || !process.env.MAIL_FROM || !origin.startsWith('https://'))) {
  throw new Error('Production requires DATABASE_URL, SMTP_URL, MAIL_FROM and an HTTPS APP_ORIGIN.')
}
if (demo && process.env.DATABASE_URL) throw new Error('Demo mode uses the local database. Configure production mode to use DATABASE_URL.')
if (!dev && !existsSync('dist/index.html')) throw new Error('Run npm run build first.')

let app, db, vite
const server=createHttpServer((req,res)=>{
  if (app) return app(req,res)
  res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Retry-After':'2'})
  res.end('SlotIn is starting. Try again in a moment.')
})
try {
  server.listen(port,host)
  await once(server,'listening')
} catch (error) {
  if (error.code!=='EADDRINUSE') throw error
  console.error(`SlotIn could not start because ${host}:${port} is in use.`)
  if (dev) console.error(`If SlotIn is already running, open ${origin}. To restart it, stop the existing server first.`)
  process.exit(1)
}

try {
  db=await openDatabase()
  if (demo) await seedDemo(db)
  else {
    await seedReference(db)
    if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) await provisionAdmin(db,process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD)
  }
  const website=createApp(db,{demo,secure:!demo,origin})
  if (dev) {
    const { createServer }=await import('vite')
    vite=await createServer({server:{middlewareMode:true,hmr:{server}},appType:'spa'})
    website.use(vite.middlewares)
  } else {
    website.use(express.static('dist'))
    website.get('/{*path}',(_req,res)=>res.sendFile(resolve('dist/index.html')))
  }
  app=website
} catch (error) {
  server.close()
  await vite?.close()
  await db?.close()
  throw error
}

const timer=setInterval(()=>sendReminders(db).catch(console.error),60000)
timer.unref()
console.log('SlotIn is ready at '+origin+(demo?' (development demo)':''))
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  clearInterval(timer)
  server.close()
  server.closeAllConnections()
  await vite?.close()
  await db.close()
})

