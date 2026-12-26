import { readdir } from 'node:fs/promises'
import pg from 'pg'
import { databaseUrl, loadEnvironment } from './config.mjs'
import { first, rows } from './db.mjs'

loadEnvironment()
let client
try {
  client=new pg.Client({connectionString:databaseUrl(process.env),ssl:{rejectUnauthorized:true},connectionTimeoutMillis:5000})
  await client.connect()
  await client.query('BEGIN READ ONLY')
  const connection=await first(client,`SELECT current_setting('server_version') AS version,
    (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
    to_regclass('slotin.schema_migrations') IS NOT NULL AS initialized,
    has_database_privilege(current_database(),'CREATE') AS can_create_schema`)
  const migrations=await readdir(new URL('../migrations/',import.meta.url))
  const applied=connection.initialized?await rows(client,'SELECT name FROM slotin.schema_migrations'):[]
  const pending=migrations.sort().filter(name=>!applied.some(item=>item.name===name))
  const permissions=await first(client,`SELECT count(*)::int AS tables,
    count(*) FILTER (WHERE NOT has_table_privilege(c.oid,'SELECT') OR NOT has_table_privilege(c.oid,'INSERT')
      OR NOT has_table_privilege(c.oid,'UPDATE') OR NOT has_table_privilege(c.oid,'DELETE'))::int AS inaccessible_tables,
    count(*) FILTER (WHERE c.relname<>'schema_migrations' AND NOT c.relrowsecurity)::int AS tables_without_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='slotin' AND c.relkind='r'`)
  const marker=await first(client,"SELECT to_regclass('slotin.platform_settings') IS NOT NULL AS settings,to_regclass('slotin.user_roles') IS NOT NULL AS roles")
  const legacy=marker.settings?await rows(client,"SELECT key FROM slotin.platform_settings WHERE key IN ('demo_seed_v1','demo_local_login') ORDER BY key"):[]
  const admins=marker.roles?await first(client,`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE p.verified AND NOT p.suspended AND p.password_hash IS NOT NULL)::int AS password_ready
    FROM slotin.user_roles r JOIN slotin.profiles p ON p.id=r.user_id WHERE r.role='super_admin'`):null
  console.log(JSON.stringify({connection,permissions,pending,legacyFixtureMarkers:legacy.map(item=>item.key),administrators:admins},null,2))
  if (!connection.tls||pending.length||legacy.length||permissions.inaccessible_tables||permissions.tables_without_rls||!admins?.password_ready) process.exitCode=1
} catch(error) {
  console.error('Read-only database check failed.',error.message.startsWith('DATABASE_URL')?error.message:+    (error.code??'Check the database TLS trust chain and credentials.'))
  process.exitCode=1
} finally {
  await client?.end()
}
