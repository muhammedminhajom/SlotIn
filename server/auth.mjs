import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { first } from './db.mjs'

const scrypt = promisify(scryptCallback)
export const digest = (token) => createHash('sha256').update(token).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const cookieName = (admin) => admin ? 'slotin_admin' : 'slotin_session'
const deviceCookie='slotin_device'
export const adminUsername=z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/)

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex')
}

const fallback = '00000000000000000000000000000000:' + '00'.repeat(64)
export async function checkPassword(password, hash = fallback) {
  const [salt, value] = (hash || fallback).split(':')
  const derived = await scrypt(password, salt, 64)
  return timingSafeEqual(derived, Buffer.from(value, 'hex')) && Boolean(hash) && hash !== fallback
}

function readCookie(request,name) {
  return request?.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name+'='))?.slice(name.length+1)
}
export function sessionHash(request,admin=false) {
  const value=readCookie(request,cookieName(admin))
  return value?digest(value):null
}

export function sessionDevice(request) {
  const agent=request?.get('user-agent')??''
  const device=/iPad|Tablet/i.test(agent)?'Tablet':/Mobi|Android/i.test(agent)?'Phone':/Windows|Macintosh|Linux/i.test(agent)?'Computer':null
  const browser=/Edg/i.test(agent)?'Edge':/Firefox|FxiOS/i.test(agent)?'Firefox':/Chrome|CriOS/i.test(agent)?'Chrome':/Safari/i.test(agent)?'Safari':null
  return [device,browser]
}

export async function recordLogin(db,userId,request,succeeded,deviceKey=null) {
  await db.query('INSERT INTO login_activity(user_id,device,browser,succeeded,device_key) VALUES($1,$2,$3,$4,$5)',
    [userId,...sessionDevice(request),succeeded,deviceKey])
}

export async function getSession(db, request, admin = false, includeRestricted = false) {
  const hash=sessionHash(request,admin)
  if (!hash) return null
  await db.query(`UPDATE sessions SET last_active_at=now() WHERE token_hash=$1 AND admin=$2 AND revoked_at IS NULL
    AND expires_at>now() AND (last_active_at IS NULL OR last_active_at<now()-interval '1 minute')`,[hash,admin])
  return first(db, `SELECT p.id,p.email,p.name,p.city_id,p.locality,p.avatar,p.bio,p.newcomer,p.onboarded,
    p.public_profile,p.full_name,p.created_at,p.suspended,p.verified,p.theme_preference,r.role,s.expires_at,
    COALESCE(settings.preferences,'{}') AS settings
    FROM sessions s JOIN profiles p ON p.id=s.user_id JOIN user_roles r ON r.user_id=p.id
    LEFT JOIN user_settings settings ON settings.user_id=p.id
    WHERE s.token_hash=$1 AND s.admin=$2 AND s.expires_at>now()
    AND p.deactivated_at IS NULL AND ((s.revoked_at IS NULL AND NOT p.suspended) OR ($3 AND p.suspended))`, [hash,admin,includeRestricted])
}

export async function setSession(db, response, userId, admin, remember, secure, request, emailService, expectedPasswordHash) {
  const value = token()
  const maxAge = (remember ? 14 * 24 : 12) * 60 * 60 * 1000
  const [device,browser]=sessionDevice(request)
  const knownCookie=readCookie(request,deviceCookie)
  const deviceValue=!admin&&(device||browser)?(/^[-\w]{43}$/.test(knownCookie??'')?knownCookie:token()):null
  const deviceKey=deviceValue?digest(deviceValue):null
  await db.transaction(async tx=>{
    const account=await first(tx,`SELECT p.deactivated_at,p.suspended,p.password_hash,r.role FROM profiles p
      JOIN user_roles r ON r.user_id=p.id WHERE p.id=$1 FOR UPDATE OF p`,[userId])
    if (!account||account.deactivated_at||account.suspended) throw Object.assign(new Error('This account is unavailable.'),{status:403})
    if (admin===(account.role==='user')||(expectedPasswordHash!==undefined&&account.password_hash!==expectedPasswordHash)) {
      throw Object.assign(new Error('Sign in again with your current credentials.'),{status:401})
    }
    const known=!deviceKey||await first(tx,'SELECT 1 FROM login_activity WHERE user_id=$1 AND succeeded AND device_key=$2',[userId,deviceKey])
    await tx.query('INSERT INTO sessions(token_hash,user_id,expires_at,admin,device,browser,last_active_at) VALUES($1,$2,$3,$4,$5,$6,now())',
      [digest(value),userId,new Date(Date.now()+maxAge),admin,device,browser])
    if (!admin) await recordLogin(tx,userId,request,true,deviceKey)
    if (!admin&&!known) await emailService?.queue(tx,userId,'new_device',randomUUID(),{device,browser})
  })
  response.cookie(cookieName(admin),value,{ httpOnly:true, sameSite:'lax', secure, path:'/', ...(remember ? { maxAge } : {}) })
  if (deviceValue) response.cookie(deviceCookie,deviceValue,{httpOnly:true,sameSite:'lax',secure,path:'/api/auth',maxAge:90*86400000})
}

export async function clearSession(db, request, response, admin, secure) {
  const name = cookieName(admin)
  const item = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))
  if (item) await db.query('DELETE FROM sessions WHERE token_hash=$1',[digest(item.slice(name.length+1))])
  response.clearCookie(name,{ httpOnly:true, sameSite:'lax', secure, path:'/' })
}
