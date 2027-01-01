import { getSession } from './auth.mjs'

export function openEvents(db) {
  return async (req,res)=>{
    const admin=req.query.admin==='1'
    const profile=await getSession(db,req,admin)
    if (admin&&(!profile||profile.role==='user')) return res.status(401).end()
    const userId=profile?.id
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'})
    res.flushHeaders()
    res.write('data: connected\n\n')
    let pending=new Set()
    let flush
    function onChange(topic) {
      if (topic==='bookings') pending.add(topic)
      if (topic==='catalog'&&!admin || topic==='admin'&&admin) pending.add(topic)
      if (userId&&topic==='user:'+userId&&!admin) pending.add('personal')
      if (userId&&topic==='session:'+userId) pending.add('session')
      if (pending.size&&!flush) flush=setTimeout(()=>{
        flush=undefined
        const topics=pending
        pending=new Set()
        if (res.writableEnded) return
        for (const name of topics) {
          if (!res.write('data: '+name+'\n\n')) {res.end();return}
        }
        if (topics.has('session')) res.end()
      },60)
    }
    db.changes.on('change',onChange)
    const heartbeat=setInterval(async()=>{
      try {
        if (userId&&!(await getSession(db,req,admin))) {
          res.write('data: session\n\n')
          return res.end()
        }
        if (!res.writableEnded&&!res.write(': keepalive\n\n')) res.end()
      } catch { res.end() }
    },20000)
    res.on('close',()=>{
      clearTimeout(flush)
      clearInterval(heartbeat)
      db.changes.off('change',onChange)
    })
  }
}
