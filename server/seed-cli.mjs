import { openDatabase } from './db.mjs'
import { seedReference } from './seed.mjs'
import { databaseUrl, loadEnvironment } from './config.mjs'
loadEnvironment()
let db
try {
  const development=process.argv.includes('--local')
  if (development&&process.env.DATABASE_URL) throw new Error('Clear DATABASE_URL before seeding the local database.')
  db=await openDatabase({databaseUrl:databaseUrl(process.env,!development),tls:!development})
  await seedReference(db)
  console.log('SlotIn migrations and reference data are ready.')
} catch(error) {
  console.error('Error code:', error.code)
  console.error('Error type:', error.name)
  console.error('Error details:', error.message)
  console.error('Migration position:', error.position)
  console.error('SlotIn database setup failed.',error.code??(db?'Check schema write permissions.':error instanceof TypeError?'Check DATABASE_URL.':error.message.startsWith('DATABASE_URL')||error.message.startsWith('Clear DATABASE_URL')?error.message:'Check database connectivity and migration permissions.'))
  process.exitCode=1
} finally {
  await db?.close()
}
