import { existsSync } from 'node:fs'
import { openDatabase } from './db.mjs'
import { provisionAdmin, seedDemo, seedReference } from './seed.mjs'
if (existsSync('.env')) process.loadEnvFile()
const production=process.env.SLOTIN_MODE==='production'
if (production&&!process.env.DATABASE_URL) throw new Error('Production requires DATABASE_URL.')
if (!production&&process.env.DATABASE_URL) throw new Error('Demo data is intended for the local database.')
const db = await openDatabase()
try {
  if (production) {
    await seedReference(db)
    if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) await provisionAdmin(db,process.env.ADMIN_EMAIL,process.env.ADMIN_PASSWORD)
  } else {
    await seedDemo(db)
  }
  console.log('SlotIn database is ready.')
} finally {
  await db.close()
}
