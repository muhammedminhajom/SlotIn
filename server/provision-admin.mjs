import { z } from 'zod'
import { pathToFileURL } from 'node:url'
import { adminUsername, hashPassword } from './auth.mjs'
import { first, openDatabase } from './db.mjs'
import { databaseUrl, loadEnvironment } from './config.mjs'

function credentials(username,password) {
  const parsed=adminUsername.safeParse(username)
  if (!parsed.success) throw new Error('Provide ADMIN_USERNAME with 3–40 letters, digits, dots, underscores or hyphens, starting with a letter or digit.')
  if (typeof password!=='string'||password.length<10||password.length>16) {
    throw new Error('Provide ADMIN_PASSWORD with 10–16 characters.')
  }
  return parsed.data
}

export async function provisionFirstAdmin(db,username,password) {
  const login=credentials(username,password)
  return db.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await tx.query('SELECT pg_advisory_xact_lock(137934)')
    if (await first(tx,"SELECT 1 FROM user_roles WHERE role='super_admin'")) return false
    const profile=await first(tx,`INSERT INTO profiles(admin_username,password_hash,name,full_name,onboarded)
      VALUES($1,$2,'SlotIn Admin','SlotIn Admin',true) RETURNING id`,[login,await hashPassword(password)])
    await tx.query("INSERT INTO user_roles(user_id,role) VALUES($1,'super_admin')",[profile.id])
    return true
  })
}

export async function resetAdminPassword(db,username,password,legacyEmail) {
  const login=credentials(username,password)
  const legacy=z.email().safeParse(legacyEmail?.trim().toLowerCase())
  if (legacyEmail&&!legacy.success) throw new Error('Provide a valid ADMIN_LEGACY_EMAIL to migrate an existing administrator.')
  const hash=await hashPassword(password)
  return db.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await tx.query('SELECT pg_advisory_xact_lock(137934)')
    const admin=await first(tx,`SELECT p.id FROM profiles p JOIN user_roles r ON r.user_id=p.id
      WHERE r.role='super_admin' AND
        (CASE WHEN $2::text IS NULL THEN p.admin_username=$1 ELSE p.admin_username IS NULL AND p.email=$2 END)
      FOR UPDATE OF p,r`,[login,legacy.success?legacy.data:null])
    if (!admin) throw new Error('No matching super administrator. Check ADMIN_USERNAME or the existing administrator address.')
    if (legacy.success&&await first(tx,'SELECT 1 FROM profiles WHERE admin_username=$1',[login])) {
      throw new Error('That username already belongs to an administrator.')
    }
    await tx.query('UPDATE profiles SET admin_username=$2,password_hash=$3,updated_at=now() WHERE id=$1',[admin.id,login,hash])
    await tx.query('DELETE FROM sessions WHERE user_id=$1',[admin.id])
    await tx.query('DELETE FROM auth_tokens WHERE user_id=$1',[admin.id])
    await tx.query('DELETE FROM pending_email_changes WHERE user_id=$1',[admin.id])
    await tx.query("INSERT INTO admin_activity_logs(action,target,detail) VALUES('settings',$1,'Administrator password reset from the command line')",[admin.id])
    await tx.query("SELECT pg_notify('slotin_changes','session:' || $1::text)",[admin.id])
    return true
  })
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  let db
  try {
    loadEnvironment()
    const local=process.argv.includes('--local')
    const reset=process.argv.includes('--reset')
    const {ADMIN_USERNAME,ADMIN_PASSWORD,ADMIN_LEGACY_EMAIL}=process.env
    credentials(ADMIN_USERNAME,ADMIN_PASSWORD)
    db=await openDatabase(local?{}:{databaseUrl:databaseUrl(process.env),tls:true})
    if (reset) {
      await resetAdminPassword(db,ADMIN_USERNAME,ADMIN_PASSWORD,ADMIN_LEGACY_EMAIL)
      console.log('Administrator password updated. Existing sessions revoked.')
    } else {
      const created=await provisionFirstAdmin(db,ADMIN_USERNAME,ADMIN_PASSWORD)
      console.log(created?'Administrator created. Sign in at /admin/login.':'A super administrator already exists. No account was changed.')
    }
  } catch(error) {
    const expected=/^(Provide ADMIN_|Provide a valid ADMIN_|No matching super administrator|That username|DATABASE_URL)/
    console.error('Administrator setup failed.',expected.test(error.message)?error.message:(error.code??'Check database connectivity and permissions.'))
    process.exitCode=1
  } finally {
    await db?.close()
  }
}
