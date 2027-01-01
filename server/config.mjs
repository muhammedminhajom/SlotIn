import { existsSync } from 'node:fs'

export function loadEnvironment() {
  if (existsSync('.env')) process.loadEnvFile()
}

export function protectBrowserMapsKey(env) {
  if (env.GOOGLE_MAPS_API_KEY&&env.VITE_GOOGLE_MAPS_API_KEY?.trim()===env.GOOGLE_MAPS_API_KEY.trim()) {
    env.VITE_GOOGLE_MAPS_API_KEY=''
    console.warn('Interactive maps are disabled because the browser key matches the private Maps key. Configure a separate website-restricted key.')
  }
}

function httpsOrigin(value) {
  try {
    const url=new URL(value)
    return url.protocol==='https:'&&url.origin===value&&!/^(localhost|.*\.localhost|127\.|\[::1\])/i.test(url.hostname)
  } catch { return false }
}

export function databaseUrl(env,required=true) {
  const value=env.DATABASE_URL
  if (!value&&!required) return undefined
  if (!value) throw new Error('DATABASE_URL is required for production PostgreSQL.')
  try {
    const url=new URL(value)
    if (!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||!url.username||!url.pathname.slice(1)) throw new Error()
    if (required&&[...url.searchParams.entries()].some(([key,setting])=>key==='sslmode'?setting!=='verify-full':/^ssl|^uselibpqcompat$/i.test(key))) {
      throw new Error()
    }
    return value
  } catch {
    throw new Error('DATABASE_URL must be a PostgreSQL URL. In production use sslmode=verify-full or omit SSL options to use verified TLS.')
  }
}

export function serverConfig(env,dev=false) {
  const production=!dev
  if (dev&&(env.NODE_ENV==='production'||env.SLOTIN_MODE==='production')) {
    throw new Error('Vite development mode requires NODE_ENV=development and SLOTIN_MODE=development.')
  }
  if (production) {
    const required=['DATABASE_URL','APP_ORIGIN']
    const missing=required.filter(key=>!env[key]?.trim())
    if (env.NODE_ENV!=='production') missing.unshift('NODE_ENV=production')
    if (env.SLOTIN_MODE!=='production') missing.unshift('SLOTIN_MODE=production')
    if (missing.length) throw new Error('Required production settings: '+missing.join(', ')+'.')
  }
  const port=Number(env.PORT||(dev?5173:4173))
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('PORT must be an integer from 1 to 65535.')
  const origin=env.APP_ORIGIN||'http://localhost:'+port
  if (production&&!httpsOrigin(origin)) throw new Error('APP_ORIGIN must be the public HTTPS origin with no path or trailing slash.')
  if (Boolean(env.GOOGLE_CLIENT_ID)!==Boolean(env.GOOGLE_CLIENT_SECRET)) throw new Error('Configure both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in.')
  const emailDelivery=env.ENABLE_EMAIL_DELIVERY==='1'
  if (emailDelivery) {
    const required=['SMTP_USER','SMTP_PASS','SMTP_FROM_EMAIL']
    if (required.some(key=>!env[key]?.trim())) throw new Error('Configure SMTP_USER, SMTP_PASS and SMTP_FROM_EMAIL when enabling email delivery.')
    if (Boolean(env.SUPABASE_URL)!==Boolean(env.SUPABASE_SECRET_KEY)) throw new Error('Configure both SUPABASE_URL and SUPABASE_SECRET_KEY for optional account email.')
  }
  return {production,port,host:env.HOST||'127.0.0.1',origin,databaseUrl:databaseUrl(env,production),trustProxy:env.TRUST_PROXY==='1',emailDelivery}
}
