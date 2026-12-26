import { z } from 'zod'
import { pathToFileURL } from 'node:url'
import { hashPassword } from './auth.mjs'
import { first, openDatabase } from './db.mjs'
import { databaseUrl, loadEnvironment } from './config.mjs'

export async function provisionFirstAdmin(db,email,password) {
  const parsed=z.email().max(254).safeParse(email?.trim().toLowerCase())
  if (!parsed.success||!password||password.length<10||password.length>128) {
    throw new Error('Provide ADMIN_EMAIL and a unique ADMIN_PASSWORD of 16â€“128 characters.')
  }
  return db.transaction(async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(137934)')
    if (await first(tx,"SELECT 1 FROM user_roles WHERE role='super_admin'")) return false
    const profile=await first(tx,`INSERT INTO profiles(email,password_hash,name,full_name,onboarded)
      VALUES($1,$2,'SlotIn Admin','SlotIn Admin',true) ON CONFLICT DO NOTHING RETURNING id`,[parsed.data,await hashPassword(password)])
    if (!profile) throw new Error('That address belongs to an existing account. Use a dedicated administrator email.')
    await tx.query("INSERT INTO user_roles(user_id,role) VALUES($1,'super_admin')",[profile.id])
    return true
  })
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  loadEnvironment()
  let db
  try {
    db=await openDatabase({databaseUrl:databaseUrl(process.env),tls:true})
    const created=await provisionFirstAdmin(db,process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD)
    console.log(created?'Administrator created. Remove the provisioning credentials and request verification for the administrator email.':'A super administrator already exists. No account was changed.')
  } catch(error) {
    const expected=/^(Provide ADMIN_EMAIL|That address|DATABASE_URL)/
    console.error('Administrator setup failed.',expected.test(error.message)?error.message:(error.code??'Check database connectivity and permissions.'))
    process.exitCode=1
  } finally {
    await db?.close()
  }
}
