import { mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { EventEmitter } from 'node:events'
import pg from 'pg'

export async function openDatabase({ databaseUrl, dataDir, tls=false } = {}) {
  const directory = dataDir ?? process.env.DATA_DIR ?? '.data/slotin'
  if (!databaseUrl && directory !== 'memory://') await mkdir(dirname(directory), { recursive:true })
  const db = databaseUrl
    ? new pg.Pool({ connectionString:databaseUrl, ...(tls&&{ssl:{rejectUnauthorized:true}}),
      connectionTimeoutMillis:5000, options:'-c search_path=slotin,pg_catalog' })
    : new (await import('@electric-sql/pglite')).PGlite(directory)
  if (databaseUrl) db.on('error',error=>console.error('SlotIn database connection failed.',{code:error.code}))

  const transaction = databaseUrl ? async (work) => {
    const client = await db.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  } : (work) => db.transaction(work)

  try {
    await db.query('CREATE SCHEMA IF NOT EXISTS slotin')
    await db.query('CREATE TABLE IF NOT EXISTS slotin.schema_migrations (name text PRIMARY KEY)')
    const migrations = new URL('../migrations/', import.meta.url)
    for (const name of (await readdir(migrations)).sort()) {
      const sql = (await readFile(new URL(name, migrations), 'utf8')).replace(/^\uFEFF/, '')
      await transaction(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(137932)")
        if (await first(client,'SELECT name FROM slotin.schema_migrations WHERE name=$1',[name])) return
        await (client.exec ? client.exec(sql) : client.query(sql))
        await client.query('INSERT INTO slotin.schema_migrations VALUES($1)',[name])
      })
    }
    if (!databaseUrl) await db.query('SET search_path TO slotin,pg_catalog')
    const changes = new EventEmitter().setMaxListeners(0)
    const emit = (payload) => changes.emit('change',payload)
    const stop = databaseUrl ? await listenToPostgres(db,emit) : await db.listen('slotin_changes',emit)
    return {
      query: db.query.bind(db), transaction, changes,
      close: async () => { await stop(); await (databaseUrl ? db.end() : db.close()) }
    }
  } catch (error) {
    await (databaseUrl?db.end():db.close())
    throw error
  }
}

async function listenToPostgres(pool,emit) {
  let connection, retry, closed=false
  function reconnect() {
    if (closed||retry) return
    retry=setTimeout(()=>{ retry=undefined; void connect() },2000)
    retry.unref()
  }
  async function connect() {
    if (closed) return
    try {
      connection=await pool.connect()
      if (closed) { connection.release(true); return }
      const client=connection
      client.once('error',()=>{
        if (connection===client) connection=undefined
        client.release(true)
        reconnect()
      })
      client.on('notification',event=>{ if (event.channel==='slotin_changes') emit(event.payload) })
      await client.query('LISTEN slotin_changes')
    } catch (error) {
      if (connection) {
        connection.release(true)
        connection=undefined
      }
      if (!closed) {
        console.error('SlotIn could not open its database event stream.',{code:error.code})
        reconnect()
      }
    }
  }
  await connect()
  return async ()=>{
    closed=true
    clearTimeout(retry)
    if (connection) { connection.release(true); connection=undefined }
  }
}

export async function rows(db, sql, params = []) {
  return (await db.query(sql, params)).rows
}
export async function first(db, sql, params = []) {
  return (await rows(db,sql,params))[0]
}

