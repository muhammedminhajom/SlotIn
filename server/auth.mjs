import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { first } from './db.mjs'

const scrypt = promisify(scryptCallback)
export const digest = (token) => createHash('sha256').update(token).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const cookieName = (admin) => admin ? 'slotin_admin' : 'slotin_session'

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

export async function getSession(db, request, admin = false, includeRestricted = false) {
  const name = cookieName(admin)
  const value = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))?.slice(name.length + 1)
  if (!value) return null
  return first(db, `SELECT p.id,p.email,p.name,p.city_id,p.locality,p.avatar,p.bio,p.newcomer,p.onboarded,
    p.public_profile,p.full_name,p.created_at,p.suspended,p.verified,r.role,s.expires_at
    FROM sessions s JOIN profiles p ON p.id=s.user_id JOIN user_roles r ON r.user_id=p.id
    WHERE s.token_hash=$1 AND s.admin=$2 AND s.expires_at>now()
    AND ((s.revoked_at IS NULL AND NOT p.suspended) OR ($3 AND p.suspended))`, [digest(value),admin,includeRestricted])
}

export async function setSession(db, response, userId, admin, remember, secure) {
  const value = token()
  const maxAge = (remember ? 14 * 24 : 12) * 60 * 60 * 1000
  await db.query('INSERT INTO sessions(token_hash,user_id,expires_at,admin) VALUES($1,$2,$3,$4)', [digest(value),userId,new Date(Date.now()+maxAge),admin])
  response.cookie(cookieName(admin),value,{ httpOnly:true, sameSite:'lax', secure, path:'/', ...(remember ? { maxAge } : {}) })
}

export async function clearSession(db, request, response, admin, secure) {
  const name = cookieName(admin)
  const item = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))
  if (item) await db.query('DELETE FROM sessions WHERE token_hash=$1',[digest(item.slice(name.length+1))])
  response.clearCookie(name,{ httpOnly:true, sameSite:'lax', secure, path:'/' })
}
