import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { getSession } from './auth.mjs'
import { alertPlayers, fail, key, level, notify, requireUser, text, uuid } from './http.mjs'
import { matchSelect, publicMatch } from './player.mjs'
import { avatarVisible, identityVisible, mergePreferences } from './settings-policy.mjs'

export const inputMatch = z.object({
  title:text(100,4),sport_id:key,venue_id:key,description:text(1600,10),
  starts_at:z.iso.datetime(),ends_at:z.iso.datetime(),skill:level,
  capacity:z.number().int().min(2).max(100),existing:z.number().int().min(0).max(100),
  price:z.number().int().min(0).max(100000),venue_cost:z.number().int().min(0).max(1000000),
  beginner:z.boolean(),newcomer:z.boolean(),waitlist:z.boolean(),equipment:text(500),
  rules:text(1200),cancellation:text(500),host_playing:z.boolean().optional()
})
function checkMessage(body) {
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[\s().-]*){8,}/i.test(body)) fail(400,'Keep contact details private. Share match logistics here.')
}
const memberIdentity=identityVisible('p','privacy',true)
export const participants = `SELECT p.id,(${memberIdentity}) AS profile_visible, CASE WHEN (${memberIdentity}) OR p.id=$2 THEN p.name ELSE 'Player' END name,
  CASE WHEN ((${memberIdentity}) AND ${avatarVisible('privacy')}) OR p.id=$2 THEN p.avatar END avatar,a.attended
  FROM match_participants t JOIN profiles p ON p.id=t.user_id LEFT JOIN user_settings privacy ON privacy.user_id=p.id LEFT JOIN match_attendance a
  ON a.match_id=t.match_id AND a.user_id=p.id WHERE t.match_id=$1 AND t.status='confirmed' ORDER BY t.created_at`
export const waiting = `SELECT p.id, CASE WHEN p.public_profile THEN p.name ELSE 'Player' END name
  FROM match_waitlists t JOIN profiles p ON p.id=t.user_id WHERE t.match_id=$1 ORDER BY t.created_at`
async function owns(db,id,userId,lock=false) {
  const match=await first(db,'SELECT * FROM matches WHERE id=$1 AND host_id=$2'+(lock?' FOR UPDATE':''),[id,userId])
  if (!match) fail(404,'Hosted match not found.')
  return match
}
async function canChat(db,id,userId) {
  return first(db,`SELECT m.host_id FROM matches m WHERE m.id=$1 AND m.status IN ('approved','completed')
    AND (m.host_id=$2 OR EXISTS(SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$2 AND status='confirmed'))`,[id,userId])
}
export async function notifyWaitlist(db,id,title) {
  const player=await first(db,`SELECT w.user_id FROM match_waitlists w JOIN profiles p ON p.id=w.user_id
    JOIN user_roles r ON r.user_id=p.id WHERE w.match_id=$1 AND w.alerted_at IS NULL
    AND NOT p.suspended AND p.deactivated_at IS NULL AND r.role='user'
    ORDER BY w.created_at,w.user_id LIMIT 1`,[id])
  if (!player) return
  await db.query('UPDATE match_waitlists SET alerted_at=now() WHERE match_id=$1 AND user_id=$2',[id,player.user_id])
  await notify(db,player.user_id,'A slot is available',title,'/matches/'+id)
}

export async function setParticipation(db,id,userId,playing) {
  if (playing) {
    await db.query(`INSERT INTO match_participants(match_id,user_id) VALUES($1,$2)
      ON CONFLICT(match_id,user_id) DO UPDATE SET status='confirmed',left_at=NULL,created_at=now()
      WHERE match_participants.status='left'`,[id,userId])
    return
  }
  return first(db,`UPDATE match_participants SET status='left',left_at=now()
    WHERE match_id=$1 AND user_id=$2 AND status='confirmed' RETURNING user_id`,[id,userId])
}

export async function validateMatch(db,input) {
  if (+new Date(input.starts_at)<=Date.now()||+new Date(input.ends_at)<=+new Date(input.starts_at)) fail(400,'Select a future start and a later end time.')
  const venue=await first(db,`SELECT 1 FROM venues v JOIN cities c ON c.id=v.city_id JOIN venue_sports s ON s.venue_id=v.id
    WHERE v.id=$1 AND s.sport_id=$2 AND v.active AND c.active`,[input.venue_id,input.sport_id])
  const sport=await first(db,'SELECT 1 FROM sports_categories WHERE id=$1 AND active AND $2=ANY(levels)',[input.sport_id,input.skill])
  if (!venue||!sport) fail(400,'Choose a venue and skill level available for this sport.')
}

export async function validateCapacity(db,id,hostId,{capacity,existing,host_playing}) {
  const held=await first(db,`SELECT
    count(*) FILTER (WHERE user_id IS NULL)::int AS offline,
    count(*) FILTER (WHERE user_id IS NOT NULL AND user_id IS DISTINCT FROM $2::uuid)::int AS other_players,
    COALESCE(bool_or(user_id=$2::uuid),false) AS host_playing
    FROM match_confirmed_slots WHERE match_id=$1`,[id,hostId])
  const hostPlaying=Boolean(hostId)&&(host_playing??held.host_playing)
  const occupied=(existing??held.offline)+held.other_players+Number(hostPlaying)
  if (occupied>capacity) fail(400,'The capacity cannot exclude confirmed players.')
}

async function timingConflicts(db,match,userId) {
  return rows(db,`SELECT m.title,m.starts_at FROM matches m WHERE m.id<>$1 AND m.status='approved'
    AND m.starts_at<$3 AND m.ends_at>$4 AND (m.host_id=$2 OR EXISTS
    (SELECT 1 FROM match_participants p WHERE p.match_id=m.id AND p.user_id=$2 AND p.status='confirmed'))
    ORDER BY m.starts_at LIMIT 5`,[match.id,userId,match.ends_at,match.starts_at])
}

export function matchRoutes(db,{emailService}={}) {
  const router=Router()
  const user=requireUser(db)
  router.get('/mine',user,async (req,res)=>{
    res.json(await rows(db,matchSelect.replace('SELECT m.id,','SELECT m.id,CASE WHEN m.host_id=$1 THEN m.rejection END AS rejection,CASE WHEN m.host_id=$1 THEN m.existing END AS existing,CASE WHEN m.host_id=$1 THEN m.venue_cost END AS venue_cost,')+` WHERE m.host_id=$1
      OR EXISTS (SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$1 AND status='confirmed')
      OR EXISTS (SELECT 1 FROM match_waitlists WHERE match_id=m.id AND user_id=$1) ORDER BY m.starts_at`,[req.user.id]))
  })
  router.get('/matches/:id',async (req,res)=>{
    const id=key.parse(req.params.id)
    const viewer=await getSession(db,req)
    const item=await first(db,matchSelect+` WHERE m.id=$1 AND (${publicMatch} OR m.host_id=$2 OR EXISTS
      (SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$2 AND status='confirmed'))`,[id,viewer?.id??null])
    if (!item) fail(404,'This match is unavailable.')
    const owner=Boolean(viewer&&item.host_id===viewer.id)
    const member=viewer&&await first(db,'SELECT 1 FROM match_participants WHERE match_id=$1 AND user_id=$2 AND status=\'confirmed\'',[id,viewer.id])
    const roster = owner||member ? await rows(db,participants,[id,viewer.id]) :
      (await rows(db,`SELECT p.name,CASE WHEN ${avatarVisible('privacy')} THEN p.avatar END avatar
        FROM match_participants t JOIN profiles p ON p.id=t.user_id LEFT JOIN user_settings privacy ON privacy.user_id=p.id
        WHERE t.match_id=$1 AND t.status='confirmed' AND ${identityVisible('p','privacy')} ORDER BY t.created_at LIMIT 12`,[id]))
    if (owner||member) {
      const visibleHost=await first(db,`SELECT p.name FROM profiles p LEFT JOIN user_settings privacy ON privacy.user_id=p.id
        WHERE p.id=$1 AND ((${memberIdentity}) OR p.id=$2)`,[item.host_id,viewer.id])
      if (visibleHost) item.host_name=visibleHost.name
    }
    if (!owner&&item.host_name==='SlotIn host')item.host_id=null
    const privateData=owner?await first(db,`SELECT rejection,existing,venue_cost,EXISTS(SELECT 1 FROM match_participants WHERE match_id=$1 AND user_id=$2 AND status='confirmed') AS host_playing FROM matches WHERE id=$1`,[id,viewer.id]):{}
    res.json({...item,...privateData,participants:roster})
  })
  router.get('/matches/:id/players/:player',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const player=uuid.parse(req.params.player)
    const viewer=req.user.id
    const match=await first(db,`SELECT host_id FROM matches m WHERE id=$1 AND m.status IN ('approved','completed')
      AND (m.host_id=$2 OR EXISTS(SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$2 AND status='confirmed'))
      AND (m.host_id=$3 OR EXISTS(SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$3 AND status='confirmed'))
      AND NOT EXISTS (SELECT 1 FROM blocked_users WHERE (user_id=$2 AND blocked_id=$3) OR (user_id=$3 AND blocked_id=$2))`,[id,viewer,player])
    if (!match) fail(404,'This player profile is unavailable.')
    const record=await first(db,`SELECT p.name,c.name AS city,CASE WHEN ${avatarVisible('privacy')} THEN p.avatar END avatar,privacy.preferences
      FROM profiles p LEFT JOIN user_settings privacy ON privacy.user_id=p.id LEFT JOIN cities c ON c.id=p.city_id
      WHERE p.id=$1 AND ${memberIdentity}`,[player])
    if (!record) fail(404,'This player profile is unavailable.')
    const share=mergePreferences(record.preferences).privacy
    const [sports,history,hosted,statistics,online]=await Promise.all([
      share.sports?rows(db,`SELECT s.name,CASE WHEN $2 THEN u.level END level FROM user_sports u
        JOIN sports_categories s ON s.id=u.sport_id WHERE u.user_id=$1 AND s.active ORDER BY s.name`,[player,share.skill]):undefined,
      share.history?rows(db,`SELECT s.name,count(*)::int AS total FROM match_participants t JOIN matches m ON m.id=t.match_id
        JOIN sports_categories s ON s.id=m.sport_id WHERE t.user_id=$1 AND t.status='confirmed'
        AND (m.status='completed' OR m.status='approved' AND m.ends_at<=now()) GROUP BY s.name ORDER BY s.name`,[player]):undefined,
      share.hosted?rows(db,`SELECT s.name,count(*)::int AS total FROM matches m JOIN sports_categories s ON s.id=m.sport_id
        WHERE m.host_id=$1 AND (m.status='completed' OR m.status='approved' AND m.ends_at<=now()) GROUP BY s.name ORDER BY s.name`,[player]):undefined,
      share.statistics?first(db,`SELECT count(*)::int AS appearances,count(*) FILTER(WHERE a.attended)::int AS attended
        FROM match_attendance a WHERE a.user_id=$1`,[player]):undefined,
      share.online?first(db,`SELECT EXISTS(SELECT 1 FROM sessions WHERE user_id=$1 AND NOT admin
        AND revoked_at IS NULL AND expires_at>now() AND last_active_at>=now()-interval '5 minutes') AS active`,[player]):undefined
    ])
    res.json({name:record.name,avatar:record.avatar,city:share.city?record.city:undefined,sports,history,hosted,statistics,online:online?.active})
  })
  router.post('/matches',user,save(false))
  router.put('/matches/:id',user,save(true))
  function save(edit) {
    return async (req,res)=>{
      const {host_playing,...input}=inputMatch.parse(req.body)
      const draftId=z.uuid().optional().parse(req.body.draft_id)
      const id=edit?key.parse(req.params.id):randomUUID()
      if (input.existing+Number(Boolean(host_playing))>input.capacity) fail(400,'Confirmed player count exceeds the total.')
      await db.transaction(async tx=>{
        if (draftId&&!await first(tx,`SELECT 1 FROM venue_match_drafts WHERE id=$1 AND owner_id=$2
          AND edit_match_id IS NOT DISTINCT FROM $3 FOR UPDATE`,[draftId,req.user.id,edit?id:null])) fail(404,'Match draft not found.')
        await validateMatch(tx,input)
        const columns=Object.keys(input)
        if (edit) {
          const current=await owns(tx,id,req.user.id,true)
          if (!['pending','approved','rejected'].includes(current.status)||+new Date(current.starts_at)<=Date.now()) fail(409,'This match can no longer be edited.')
          await validateCapacity(tx,id,req.user.id,{...input,host_playing})
          const significant=['sport_id','venue_id','starts_at','ends_at','price','capacity','existing','skill','waitlist'].some(name=>
            current[name] instanceof Date ? +current[name]!==+new Date(input[name]) : current[name]!==input[name])
          const pending=current.status!=='approved'||significant
          await tx.query(`UPDATE matches SET ${columns.map((name,index)=>name+'=$'+(index+2)).join(',')},
            status=$${columns.length+2},rejection=NULL,updated_at=now() WHERE id=$1`,[id,...Object.values(input),pending?'pending':'approved'])
          if (current.status==='approved') await alertPlayers(tx,id,pending?'Match changes under review':'Match details updated',input.title)
        } else {
          await tx.query(`INSERT INTO matches(id,host_id,${columns.join(',')}) VALUES(${Array.from({length:columns.length+2},(_,i)=>'$'+(i+1)).join(',')})`,[id,req.user.id,...Object.values(input)])
          await emailService?.match(tx,req.user.id,'match_hosted',{id,...input})
        }
        if (host_playing!==undefined) await setParticipation(tx,id,req.user.id,host_playing)
        await notify(tx,req.user.id,edit?'Match changes saved':'Match submitted',edit?'Check your approval status in My Matches.':'Your match is pending admin approval.','/matches/'+id)
        if (draftId) await tx.query('DELETE FROM venue_match_drafts WHERE id=$1',[draftId])
      })
      res.status(edit?200:201).json({id})
    }
  }
  router.get('/matches/:id/join-check',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const match=await first(db,`SELECT id,starts_at,ends_at FROM matches WHERE id=$1 AND status='approved' AND published_at IS NOT NULL`,[id])
    if (!match) fail(404,'This match is unavailable.')
    res.json({conflicts:await timingConflicts(db,match,req.user.id)})
  })
  router.post('/matches/:id/participation',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const {action,allow_conflict}=z.object({action:z.enum(['join','leave','wait','unwait']),allow_conflict:z.boolean().optional()}).parse(req.body)
    const userId=req.user.id
    await db.transaction(async tx=>{
      const match=await first(tx,`SELECT m.*,v.active AS venue_active,s.active AS sport_active,c.active AS city_active
        FROM matches m JOIN venues v ON v.id=m.venue_id JOIN sports_categories s ON s.id=m.sport_id
        JOIN cities c ON c.id=v.city_id WHERE m.id=$1 FOR UPDATE OF m`,[id])
      if (!match) fail(404,'Match not found.')
      const active=await first(tx,'SELECT id FROM profiles WHERE id=$1 AND NOT suspended AND deactivated_at IS NULL FOR UPDATE',[userId])
      if (!active) fail(403,'Your account cannot join matches.','account_restricted')
      // Read counts after the row lock has been acquired, so concurrent joins see committed rows.
      const {count}=await first(tx,`SELECT count(*)::int AS count FROM match_confirmed_slots WHERE match_id=$1`,[id])
      if (action==='unwait') {
        const entry=await first(tx,'DELETE FROM match_waitlists WHERE match_id=$1 AND user_id=$2 RETURNING alerted_at',[id,userId])
        if (entry?.alerted_at&&count<match.capacity&&match.status==='approved') await notifyWaitlist(tx,id,match.title)
        return
      }
      if (action==='leave') {
        if (+new Date(match.starts_at)<=Date.now() && match.status!=='cancelled') fail(409,'This match has already started.')
        if (match.host_id===userId) fail(409,'Edit your hosted match to change your participation.')
        const removed=await setParticipation(tx,id,userId,false)
        if (removed) {
          await notify(tx,match.host_id,'A player left your match',match.title,'/matches/'+id+'/manage')
          if (match.status==='approved') await notifyWaitlist(tx,id,match.title)
        }
        return
      }
      if (match.status!=='approved'||!match.published_at||!match.venue_active||!match.sport_active||!match.city_active||+new Date(match.starts_at)<=Date.now()) fail(409,'This match is closed to joins.')
      if (match.host_id===userId) fail(409,'You are hosting this match.')
      if (await first(tx,`SELECT 1 FROM match_participants WHERE match_id=$1 AND user_id=$2 AND status='confirmed'`,[id,userId])) fail(409,'You have already joined this match.')
      const full=count>=match.capacity
      if (action==='wait') {
        if (!full||!match.waitlist) fail(409,'The waiting list is unavailable.')
        await tx.query('INSERT INTO match_waitlists(match_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,userId])
        return
      }
      if (full) fail(409,'This match is full. Check the waiting list.')
      if (!allow_conflict && (await timingConflicts(tx,match,userId)).length) fail(409,'This match overlaps with another match on your schedule. Confirm the overlap to join.','match_conflict')
      await setParticipation(tx,id,userId,true)
      await tx.query('DELETE FROM match_waitlists WHERE match_id=$1 AND user_id=$2',[id,userId])
      await notify(tx,userId,'You joined a match',match.title,'/matches/'+id)
      await emailService?.match(tx,userId,'match_joined',match,randomUUID())
      await notify(tx,match.host_id,'A player joined your match',match.title,'/matches/'+id+'/manage')
    })
    res.json({ok:true})
  })
  router.get('/matches/:id/manage',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const match=await owns(db,id,req.user.id)
    res.json({match,players:await rows(db,participants,[id,req.user.id]),waiting:await rows(db,waiting,[id])})
  })
  router.post('/matches/:id/manage',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const input=z.discriminatedUnion('action',[
      z.object({action:z.literal('cancel')}),z.object({action:z.literal('complete')}),
      z.object({action:z.literal('attendance'),player:uuid,attended:z.boolean()}),
      z.object({action:z.literal('remove-waiting'),player:uuid}),
      z.object({action:z.literal('update'),body:text(800,2)})
    ]).parse(req.body)
    await db.transaction(async tx=>{
      const match=await owns(tx,id,req.user.id,true)
      if (input.action==='cancel') {
        if (['cancelled','completed'].includes(match.status)) fail(409,'This match is already closed.')
        await tx.query("UPDATE matches SET status='cancelled',updated_at=now() WHERE id=$1",[id])
        await alertPlayers(tx,id,'Match cancelled',match.title)
        await emailService?.cancel(tx,match)
      }
      if (input.action==='complete') {
        if (match.status!=='approved'||+new Date(match.starts_at)>Date.now()) fail(409,'Complete an approved match after it starts.')
        await tx.query("UPDATE matches SET status='completed',updated_at=now() WHERE id=$1",[id])
      }
      if (input.action==='attendance') {
        if (!['approved','completed'].includes(match.status)) fail(409,'Attendance is available for approved matches.')
        const player=await first(tx,`SELECT 1 FROM match_participants WHERE match_id=$1 AND user_id=$2 AND status='confirmed'`,[id,input.player])
        if (!player) fail(404,'Player is not confirmed.')
        await tx.query('INSERT INTO match_attendance VALUES($1,$2,$3,now()) ON CONFLICT(match_id,user_id) DO UPDATE SET attended=excluded.attended,updated_at=now()',[id,input.player,input.attended])
      }
      if (input.action==='remove-waiting') {
        await tx.query('DELETE FROM match_waitlists WHERE match_id=$1 AND user_id=$2',[id,input.player])
        await notify(tx,input.player,'Waiting list updated',match.title,'/matches/'+id)
        const count=await first(tx,`SELECT count(*)::int FROM match_confirmed_slots WHERE match_id=$1`,[id])
        if (match.status==='approved' && count.count<match.capacity) await notifyWaitlist(tx,id,match.title)
      }
      if (input.action==='update') {
        if (match.status!=='approved') fail(409,'Publish updates after approval.')
        checkMessage(input.body)
        await tx.query('INSERT INTO match_messages(match_id,user_id,body,announcement) VALUES($1,$2,$3,true)',[id,req.user.id,input.body])
        await alertPlayers(tx,id,'Match update',input.body,true)
      }
    })
    res.json({ok:true})
  })
  router.get('/matches/:id/chat',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    if (!await canChat(db,id,req.user.id)) fail(403,'Chat is available to the host and confirmed players.')
    const messages=await rows(db,`SELECT msg.id,msg.user_id,msg.body,msg.announcement,msg.created_at,
      CASE WHEN (${memberIdentity}) OR p.id=$2 THEN p.name ELSE 'Player' END AS name,
      CASE WHEN ((${memberIdentity}) AND ${avatarVisible('privacy')}) OR p.id=$2 THEN p.avatar END AS avatar
      FROM match_messages msg LEFT JOIN profiles p ON p.id=msg.user_id LEFT JOIN user_settings privacy ON privacy.user_id=p.id
      WHERE msg.match_id=$1 AND NOT EXISTS(SELECT 1 FROM blocked_users WHERE (user_id=$2 AND blocked_id=msg.user_id)
      OR (blocked_id=$2 AND user_id=msg.user_id)) ORDER BY msg.created_at DESC LIMIT 100`,[id,req.user.id])
    const muted=Boolean(await first(db,'SELECT 1 FROM muted_matches WHERE user_id=$1 AND match_id=$2',[req.user.id,id]))
    res.json({messages:messages.reverse(),muted})
  })
  router.get('/matches/:id/chat/events',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const sessionId=req.user.id
    if (!await canChat(db,id,sessionId)) fail(403,'Chat is available to the host and confirmed players.')
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'})
    res.flushHeaders()
    let seen
    let busy=false
    const tick=setInterval(async ()=>{
      if (busy||res.writableEnded) return
      busy=true
      try {
        if (!await getSession(db,req)||!await canChat(db,id,sessionId)) return res.end()
        const {version}=await first(db,`SELECT count(*)::text || ':' || COALESCE(max(created_at)::text,'') AS version
          FROM match_messages WHERE match_id=$1`,[id])
        if (version!==seen) res.write('data: refresh\n\n')
        else res.write(': keepalive\n\n')
        seen=version
      } catch { res.end() } finally { busy=false }
    },2000)
    res.on('close',()=>clearInterval(tick))
  })
  router.post('/matches/:id/chat',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const body=z.object({body:text(800,1)}).parse(req.body).body
    checkMessage(body)
    await db.transaction(async tx=>{
      await tx.query('SELECT id FROM matches WHERE id=$1 FOR UPDATE',[id])
      const chat=await canChat(tx,id,req.user.id)
      if (!chat) fail(403,'Chat is available to the host and confirmed players.')
      if (await first(tx,"SELECT 1 FROM match_messages WHERE match_id=$1 AND user_id=$2 AND created_at>now()-interval '2 seconds'",[id,req.user.id])) fail(429,'Wait a moment before sending another message.')
      await tx.query('INSERT INTO match_messages(match_id,user_id,body) VALUES($1,$2,$3)',[id,req.user.id,body])
      const recipients=await rows(tx,`SELECT id FROM profiles p WHERE p.id<>$2 AND (p.id=$3 OR EXISTS
        (SELECT 1 FROM match_participants WHERE match_id=$1 AND user_id=p.id AND status='confirmed'))
        AND NOT EXISTS(SELECT 1 FROM muted_matches WHERE match_id=$1 AND user_id=p.id)
        AND NOT EXISTS(SELECT 1 FROM blocked_users WHERE (user_id=p.id AND blocked_id=$2) OR (user_id=$2 AND blocked_id=p.id))`,
      [id,req.user.id,chat.host_id])
      for (const recipient of recipients) await notify(tx,recipient.id,'Match update','New messages in your match group.',
        '/matches/'+id+'/chat',`chat:${id}:${Math.floor(Date.now()/300000)}`)
    })
    res.status(201).json({ok:true})
  })
  router.post('/matches/:id/mute',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const muted=z.object({muted:z.boolean()}).parse(req.body).muted
    if (!await canChat(db,id,req.user.id)) fail(403,'Chat is unavailable.')
    if (muted) await db.query('INSERT INTO muted_matches VALUES($1,$2) ON CONFLICT DO NOTHING',[req.user.id,id])
    else await db.query('DELETE FROM muted_matches WHERE user_id=$1 AND match_id=$2',[req.user.id,id])
    res.json({ok:true})
  })
  router.delete('/matches/:id/chat/:message',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    await owns(db,id,req.user.id)
    await db.query('DELETE FROM match_messages WHERE match_id=$1 AND id=$2',[id,uuid.parse(req.params.message)])
    res.json({ok:true})
  })
  return router
}

