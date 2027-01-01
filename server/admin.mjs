import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { alertPlayers, fail, key, level, media, notify, picture, requireUser, text, uuid } from './http.mjs'
import { matchSelect, poolSelect, venueSelect } from './player.mjs'
import { lockVenueCatalog } from './venue-requests.mjs'
import { inputMatch, notifyWaitlist, setParticipation, validateCapacity, validateMatch, waiting } from './matches.mjs'
import { storeListingImage } from './media.mjs'
import { adminMetrics } from './metrics.mjs'

const grants={
  super_admin:['dashboard','users','matches','venues','bookings','categories','newcomer-pools','reports','analytics','announcements','settings','support'],
  moderator:['dashboard','users','matches','newcomer-pools','reports','analytics'],
  support:['dashboard','users','reports','support']
}
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const count=z.number().int().min(2).max(100)
const listingImage=z.union([media,picture])
export function adminRoutes(db,{emailService}={}) {
  const router=Router()
  router.use(requireUser(db,true))
  router.get('/access',(req,res)=>res.json(grants[req.user.role]))
  function access(req,area) {
    if (!grants[req.user.role]?.includes(area)) fail(403,'Your admin role cannot access this section.')
  }
  router.get('/settings/test-email',async (req,res)=>{
    access(req,'settings')
    res.json({enabled:Boolean(emailService),latest:await emailService?.latestTest(db,req.user.id)??null})
  })
  router.post('/settings/test-email',async (req,res)=>{
    access(req,'settings')
    z.strictObject({}).parse(req.body??{})
    if (!emailService) fail(409,'Application email is unavailable on this server.')
    await db.transaction(async tx=>{
      const admin=await first(tx,`SELECT p.id FROM profiles p JOIN user_roles r ON r.user_id=p.id
        WHERE p.id=$1 AND p.verified AND NOT p.suspended AND r.role='super_admin' FOR UPDATE OF p`,[req.user.id])
      if (!admin) fail(403,'Only verified super administrators can send a test email.')
      const recent=await first(tx,`SELECT 1 FROM email_outbox WHERE user_id=$1 AND kind='admin_test'
        AND (status IN ('pending','sending') OR created_at>now()-interval '1 minute') LIMIT 1`,[admin.id])
      if (recent) fail(429,'Wait a minute for your previous test before sending another.')
      const item=await emailService.queue(tx,admin.id,'admin_test',randomUUID())
      await tx.query("INSERT INTO admin_activity_logs(actor,action,target,detail) VALUES($1,'settings',$2,'Queued a test email to the administrator account')",[admin.id,item.id])
    })
    res.status(202).json({status:'pending'})
  })
  router.get('/:area',async (req,res)=>{
    const area=req.params.area
    access(req,area)
    const queries={
      users:`SELECT p.id,p.name,p.email,p.admin_username,p.city_id,p.created_at,p.suspended,p.onboarded,p.deactivated_at,p.verified,p.newcomer,r.role,
        ARRAY(SELECT sport_id FROM user_sports WHERE user_id=p.id) AS sports,
        (SELECT count(*)::int FROM matches WHERE host_id=p.id) AS hosted FROM profiles p JOIN user_roles r ON r.user_id=p.id ORDER BY p.created_at DESC`,
      matches:matchSelect.replace('SELECT m.id,','SELECT m.id,m.rejection,p.name AS private_host_name,')+' ORDER BY m.starts_at',
      venues:venueSelect+' ORDER BY v.name',
      categories:'SELECT * FROM sports_categories ORDER BY name',
      'newcomer-pools':poolSelect+` LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'availability',
        COALESCE(pr.availability,'{}'::text[])) ORDER BY m.created_at) AS members FROM pool_members m JOIN profiles p ON p.id=m.user_id
        LEFT JOIN user_preferences pr ON pr.user_id=p.id WHERE m.pool_id=n.id) detail ON true ORDER BY n.starts_at`,
      reports:`SELECT r.id,r.category,r.description,r.target,r.status,r.note,r.created_at,r.evidence IS NOT NULL AS has_evidence,
        p.name reporter FROM reports r LEFT JOIN profiles p ON p.id=r.reporter_id ORDER BY r.created_at DESC`,
      announcements:'SELECT * FROM announcements ORDER BY created_at DESC',
      settings:'SELECT * FROM cities ORDER BY name'
    }
    if (area==='analytics'||area==='dashboard') return res.json(await adminMetrics(db,req.query))
    if (area==='newcomer-pools') queries[area]=queries[area].replace('SELECT n.*,','SELECT n.*,detail.members,')
    const items=await rows(db,queries[area])
    if (area==='settings') return res.json({items,config:await rows(db,"SELECT key,value FROM platform_settings WHERE key IN ('support_email')")})
    res.json(items)
  })
  router.get('/users/:id',async (req,res)=>{
    access(req,'users')
    const id=uuid.parse(req.params.id)
    const user=await first(db,`SELECT p.id,p.name,p.full_name,p.email,p.admin_username,p.city_id,p.locality,p.bio,p.avatar,p.verified,p.suspended,p.onboarded,p.deactivated_at,p.newcomer,p.created_at,
      r.role, c.name AS city_name FROM profiles p JOIN user_roles r ON p.id=r.user_id LEFT JOIN cities c ON c.id=p.city_id WHERE p.id=$1`,[id])
    if (!user) fail(404,'Player account not found.')
    const [sports,participation,history]=await Promise.all([
      rows(db,`SELECT s.name,u.level FROM user_sports u JOIN sports_categories s ON s.id=u.sport_id WHERE u.user_id=$1 ORDER BY s.name`,[id]),
      rows(db,`SELECT m.id,m.title,m.starts_at,m.status,p.status AS participation,p.created_at AS joined_at,a.attended FROM matches m
        LEFT JOIN match_participants p ON p.match_id=m.id AND p.user_id=$1
        LEFT JOIN match_attendance a ON a.match_id=m.id AND a.user_id=$1
        WHERE p.user_id IS NOT NULL OR m.host_id=$1 ORDER BY m.starts_at DESC LIMIT 100`,[id]),
      rows(db,'SELECT action,detail,created_at FROM admin_activity_logs WHERE target=$1 AND detail IS NOT NULL ORDER BY id DESC LIMIT 20',[id])
    ])
    res.json({...user,sports,participation,history})
  })
  router.get('/matches/:id',async (req,res)=>{
    access(req,'matches')
    const id=key.parse(req.params.id)
    const item=await first(db,matchSelect.replace('SELECT m.id,',`SELECT m.id,m.rejection,m.existing,m.venue_cost,p.name AS private_host_name,
      EXISTS(SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=m.host_id AND status='confirmed') AS host_playing,`)+
      ' WHERE m.id=$1',[id])
    if (!item) fail(404,'Match not found.')
    const players=await rows(db,`SELECT p.id,p.name,a.attended,p.joined FROM (
      SELECT u.id,u.name,t.created_at AS joined FROM match_participants t JOIN profiles u ON u.id=t.user_id
      WHERE t.match_id=$1 AND t.status='confirmed'
    ) p LEFT JOIN match_attendance a ON a.match_id=$1 AND a.user_id=p.id ORDER BY p.joined`,[id])
    res.json({...item,participants:players,waiting:await rows(db,waiting,[id])})
  })
  router.get('/reports/:id/evidence',async (req,res)=>{
    access(req,'reports')
    const item=await first(db,'SELECT evidence FROM reports WHERE id=$1',[uuid.parse(req.params.id)])
    if (!item?.evidence) fail(404,'Screenshot not found.')
    const [header,body]=item.evidence.split(',')
    res.set('Content-Disposition','attachment; filename="slotin-report.'+header.split(/[\/;]/)[1]+'"')
    res.type(header.slice(5,header.indexOf(';'))).send(Buffer.from(body,'base64'))
  })
  router.put('/matches/:id',async (req,res)=>{
    access(req,'matches')
    const id=key.parse(req.params.id)
    const {host_playing,...input}=inputMatch.parse(req.body)
    await db.transaction(async tx=>{
      const current=await first(tx,'SELECT * FROM matches WHERE id=$1 FOR UPDATE',[id])
      if (!current) fail(404,'Match not found.')
      if (!['approved','pending','rejected'].includes(current.status)||+new Date(current.starts_at)<=Date.now()) fail(409,'This match can no longer be edited.')
      await validateMatch(tx,input)
      await validateCapacity(tx,id,current.host_id,{...input,host_playing})
      const fields=Object.keys(input)
      await tx.query(`UPDATE matches SET ${fields.map((name,index)=>name+'=$'+(index+2)).join(',')},updated_at=now() WHERE id=$1`,
        [id,...Object.values(input)])
      if (host_playing!==undefined&&current.host_id) await setParticipation(tx,id,current.host_id,host_playing)
      await notify(tx,current.host_id,'Match details updated by staff',input.title,'/matches/'+id)
      if (current.status==='approved') {
        await alertPlayers(tx,id,'Match details updated',input.title)
        const joined=await first(tx,`SELECT count(*)::int AS count FROM match_confirmed_slots WHERE match_id=$1`,[id])
        if (input.capacity>joined.count&&input.capacity>current.capacity) await notifyWaitlist(tx,id,input.title)
      }
      await tx.query("INSERT INTO admin_activity_logs(actor,action,target,detail) VALUES($1,'matches',$2,'Edited match details')",[req.user.id,id])
    })
    res.json({id})
  })
  router.post('/:area',async (req,res)=>{
    const area=req.params.area
    access(req,area)
    const actor=req.user.id
    const id=await db.transaction(async tx=>{
      let target, detail
      if (area==='users') {
        if (req.user.role==='support') fail(403,'Support accounts have read-only access to users.')
        const input=z.union([
          z.object({id:uuid,suspended:z.boolean(),reason:text(500).optional()}),
          z.object({id:uuid,action:z.literal('warn'),reason:text(500,5)})
        ]).parse(req.body)
        if (!await first(tx,"SELECT 1 FROM user_roles WHERE user_id=$1 AND role='user'",[input.id])) fail(403,'Choose a player account.')
        if ('suspended' in input) {
          await tx.query('UPDATE profiles SET suspended=$2,updated_at=now() WHERE id=$1',[input.id,input.suspended])
          if (input.suspended) await tx.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[input.id])
          detail=(input.suspended?'Suspended':'Reactivated')+(input.reason?' ? '+input.reason:'')
        } else {
          await notify(tx,input.id,'Account warning',input.reason,'/notifications')
          detail='Warning ? '+input.reason
        }
        target=input.id
      }
      if (area==='matches') {
        const input=z.object({id:key,status:z.enum(['approved','rejected','cancelled']),reason:text(500).default('')}).parse(req.body)
        const current=await first(tx,'SELECT * FROM matches WHERE id=$1 FOR UPDATE',[input.id])
        if (!current) fail(404,'Match not found.')
        if (input.status!=='cancelled'&&current.status!=='pending') fail(409,'Only pending matches can be reviewed.')
        if (input.status==='cancelled'&&['cancelled','completed'].includes(current.status)) fail(409,'Match is already closed.')
        if (input.status==='approved') {
          await validateMatch(tx,current)
          await validateCapacity(tx,input.id,current.host_id,{capacity:current.capacity})
        }
        if (input.status==='rejected'&&!input.reason) fail(400,'Enter a private reason for the host.')
        await tx.query("UPDATE matches SET status=$2,rejection=$3,published_at=CASE WHEN $2='approved' THEN now() ELSE published_at END,updated_at=now() WHERE id=$1",[input.id,input.status,input.reason||null])
        await notify(tx,current.host_id,'Match '+input.status,input.reason||current.title,'/matches/'+input.id)
        if (input.status==='cancelled') {
          await alertPlayers(tx,input.id,'Match cancelled',current.title)
          await emailService?.cancel(tx,current)
        } else {
          await emailService?.match(tx,current.host_id,'match_'+input.status,current,randomUUID(),input.reason)
        }
        if (input.status==='approved'&&current.published_at) await alertPlayers(tx,input.id,'Match changes approved',current.title)
        target=input.id
      }
      if (area==='venues') {
        const input=z.object({id:key,name:text(100,2),city_id:key,locality:text(100,2),address:text(300,4),rate:z.number().int().min(0).max(100000).nullable(),
          description:text(1400).default(''),latitude:z.number().min(-90).max(90).nullable().default(null),longitude:z.number().min(-180).max(180).nullable().default(null),
          google_place_id:z.string().regex(/^[A-Za-z0-9_-]{1,512}$/).nullable().optional(),google_location_selected:z.boolean().default(false),google_location_cached:z.boolean().default(false),
          opening:time.nullable(),closing:time.nullable(),amenities:text(600),active:z.boolean(),sports:z.array(key).min(1).max(40),images:z.array(listingImage).max(8)}).parse(req.body)
        if ((input.latitude===null)!==(input.longitude===null)) fail(400,'Enter both latitude and longitude.')
        if ((input.opening===null)!==(input.closing===null)||input.opening&&input.closing&&input.opening>=input.closing) fail(400,'Enter both hours with closing after opening.')
        await lockVenueCatalog(tx)
        const old=await first(tx,'SELECT * FROM venues WHERE id=$1 FOR UPDATE',[input.id])
        const placeId=input.google_place_id===undefined?old?.google_place_id??null:input.google_place_id
        if (input.google_location_selected && (!placeId||input.latitude===null)) fail(400,'Select a Google place with valid coordinates.')
        const samePoint=old?.latitude!=null&&input.latitude===Number(old.latitude)&&input.longitude===Number(old.longitude)
        const priorExpiry=old?.google_coordinates_expires_at&&input.latitude!==null&&(samePoint||input.google_location_cached)?old.google_coordinates_expires_at:null
        if (input.google_location_cached&&(!priorExpiry||+new Date(priorExpiry)<=Date.now())) fail(409,'The Google coordinates expired. Select the venue again or enter independent coordinates.')
        if (priorExpiry && !placeId) fail(400,'Enter independently supplied coordinates before removing the Google place ID.')
        await tx.query(`INSERT INTO venues(id,name,city_id,locality,address,rate,opening,closing,amenities,active,description,latitude,longitude,google_place_id,google_coordinates_expires_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $15::boolean THEN now()+interval '29 days' ELSE $16::timestamptz END)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,city_id=excluded.city_id,locality=excluded.locality,address=excluded.address,
          rate=excluded.rate,opening=excluded.opening,closing=excluded.closing,amenities=excluded.amenities,active=excluded.active,description=excluded.description,latitude=excluded.latitude,longitude=excluded.longitude,
          google_place_id=excluded.google_place_id,google_coordinates_expires_at=excluded.google_coordinates_expires_at,updated_at=now()`,
          [input.id,input.name,input.city_id,input.locality,input.address,input.rate,input.opening,input.closing,input.amenities,input.active,input.description,input.latitude,input.longitude,placeId,input.google_location_selected,priorExpiry])
        await tx.query('DELETE FROM venue_sports WHERE venue_id=$1',[input.id])
        await tx.query('DELETE FROM venue_images WHERE venue_id=$1',[input.id])
        for (const sport of new Set(input.sports)) await tx.query('INSERT INTO venue_sports VALUES($1,$2)',[input.id,sport])
        for (const [index,image] of input.images.entries()) await tx.query('INSERT INTO venue_images VALUES($1,$2,$3)',[input.id,await storeListingImage(tx,image),index])
        if (old && Object.keys(old).some(field=>field in input&&old[field]!==input[field])) {
          const affected=await rows(tx,"SELECT id,host_id,title FROM matches WHERE venue_id=$1 AND status='approved' AND starts_at>now()",[input.id])
          for (const match of affected) {
            await notify(tx,match.host_id,'Venue details changed',input.name,'/matches/'+match.id)
            await alertPlayers(tx,match.id,'Venue details changed',input.name)
          }
        }
        target=input.id
      }
      if (area==='categories') {
        const input=z.object({id:key,name:text(70,2),icon:text(20),image:listingImage,description:text(1000).default(''),default_slots:count,levels:z.array(level).min(1).max(10),active:z.boolean()}).parse(req.body)
        await tx.query(`INSERT INTO sports_categories(id,name,icon,image,default_slots,levels,active,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,image=excluded.image,default_slots=excluded.default_slots,levels=excluded.levels,active=excluded.active,description=excluded.description`,
          [input.id,input.name,input.icon,await storeListingImage(tx,input.image),input.default_slots,[...new Set(input.levels)],input.active,input.description])
        target=input.id
      }
      if (area==='newcomer-pools') {
        const input=z.discriminatedUnion('action',[
          z.object({action:z.literal('save'),id:key,name:text(100,4),sport_id:key,venue_id:key,starts_at:z.iso.datetime(),skill:level,capacity:count,active:z.boolean()}),
          z.object({action:z.literal('assign'),id:key,match_id:key}),
          z.object({action:z.literal('remove'),id:key,player:uuid}),
          z.object({action:z.literal('move'),id:key,player:uuid,destination:key})
        ]).parse(req.body)
        if (input.action==='move') {
          if (input.id===input.destination) fail(400,'Choose a different group.')
          await tx.query('SELECT id FROM newcomer_pools WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE',[[input.id,input.destination]])
        }
        const pool=await first(tx,'SELECT * FROM newcomer_pools WHERE id=$1 FOR UPDATE',[input.id])
        if (input.action==='save') {
          if (!await first(tx,'SELECT 1 FROM venue_sports WHERE venue_id=$1 AND sport_id=$2',[input.venue_id,input.sport_id])) fail(400,'This venue does not support that sport.')
          const members=await first(tx,'SELECT count(*)::int FROM pool_members WHERE pool_id=$1',[input.id])
          if (members.count>input.capacity) fail(400,'Capacity cannot exclude current members.')
          await tx.query(`INSERT INTO newcomer_pools(id,name,sport_id,venue_id,starts_at,skill,capacity,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,sport_id=excluded.sport_id,venue_id=excluded.venue_id,starts_at=excluded.starts_at,
            skill=excluded.skill,capacity=excluded.capacity,active=excluded.active`,[input.id,input.name,input.sport_id,input.venue_id,input.starts_at,input.skill,input.capacity,input.active])
        } else {
          if (!pool) fail(404,'Pool not found.')
          if (input.action==='remove') await tx.query('DELETE FROM pool_members WHERE pool_id=$1 AND user_id=$2',[input.id,input.player])
          if (input.action==='move') {
            const destination=await first(tx,poolSelect+' WHERE n.id=$1 AND n.active AND n.assigned_match IS NULL AND n.starts_at>now()',[input.destination])
            const source=await first(tx,poolSelect+' WHERE n.id=$1',[input.id])
            if (!destination||destination.sport_id!==pool.sport_id||destination.city_id!==source.city_id) fail(400,'Choose an open group for the same city and sport.')
            if (destination.filled>=destination.capacity) fail(409,'This group is full.')
            const player=await first(tx,'DELETE FROM pool_members WHERE pool_id=$1 AND user_id=$2 RETURNING user_id',[input.id,input.player])
            if (!player) fail(404,'This player is no longer a member.')
            await tx.query('INSERT INTO pool_members(pool_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[destination.id,input.player])
            await notify(tx,input.player,'Newcomer pool changed',destination.name,'/newcomer-pools/'+destination.id)
          }
          if (input.action==='assign') {
            const match=await first(tx,`SELECT m.id,m.title FROM matches m JOIN venues v ON v.id=m.venue_id
              JOIN venues pv ON pv.id=$3 WHERE m.id=$1 AND m.sport_id=$2 AND v.city_id=pv.city_id AND m.status='approved' AND m.starts_at>now()`,[input.match_id,pool.sport_id,pool.venue_id])
            if (!match) fail(400,'Choose an upcoming approved match for the same city and sport.')
            await tx.query('UPDATE newcomer_pools SET assigned_match=$2 WHERE id=$1',[input.id,match.id])
            const members=await rows(tx,'SELECT user_id FROM pool_members WHERE pool_id=$1',[input.id])
            for (const member of members) await notify(tx,member.user_id,'Your pool has a match',match.title,'/newcomer-pools/'+input.id)
          }
        }
        target=input.id
      }
      if (area==='reports') {
        const input=z.object({id:uuid,status:z.enum(['open','reviewing','resolved','dismissed']),note:text(1000)}).parse(req.body)
        const report=await first(tx,'UPDATE reports SET status=$2,note=$3,updated_at=now() WHERE id=$1 RETURNING reporter_id',[input.id,input.status,input.note])
        if (!report) fail(404,'Report not found.')
        await notify(tx,report.reporter_id,'Report status updated',input.note||'Your report is '+input.status+'.','/my-reports')
        target=input.id
      }
      if (area==='announcements') {
        const input=z.object({id:uuid.optional(),title:text(100,3),body:text(1600,5),city_id:key.nullable(),audience:z.enum(['all','newcomers','hosts']),published:z.boolean()}).parse(req.body)
        const before=input.id?await first(tx,'SELECT published FROM announcements WHERE id=$1 FOR UPDATE',[input.id]):null
        if (input.id&&!before) fail(404,'Announcement was not found.')
        const fields=[input.title,input.body,input.city_id,input.audience,input.published]
        const item=input.id
          ? await first(tx,'UPDATE announcements SET title=$1,body=$2,city_id=$3,audience=$4,published=$5 WHERE id=$6 RETURNING id',[...fields,input.id])
          : await first(tx,'INSERT INTO announcements(title,body,city_id,audience,published) VALUES($1,$2,$3,$4,$5) RETURNING id',fields)
        if (input.published&&!before?.published) {
          const recipients=await rows(tx,`SELECT p.id FROM profiles p JOIN user_roles r ON r.user_id=p.id
            WHERE r.role='user' AND NOT p.suspended AND p.deactivated_at IS NULL
            AND ($1::text IS NULL OR p.city_id=$1) AND ($2='all' OR ($2='newcomers' AND p.newcomer)
            OR ($2='hosts' AND EXISTS(SELECT 1 FROM matches WHERE host_id=p.id)))`,[input.city_id,input.audience])
          for (const recipient of recipients) await notify(tx,recipient.id,input.title,input.body,'/home',null,
            {kind:'announcement',reference:item.id})
        }
        target=item.id
      }
      if (area==='settings') {
        const input=z.discriminatedUnion('action',[
          z.object({action:z.literal('city'),id:key,name:text(70,2),localities:z.array(text(100,1)).max(50),active:z.boolean()}),
          z.object({action:z.literal('support'),email:z.email()}),
          z.object({action:z.literal('role'),id:uuid,role:z.enum(['user','moderator','support','super_admin'])})
        ]).parse(req.body)
        if (input.action==='city') await tx.query(`INSERT INTO cities(id,name,localities,active) VALUES($1,$2,$3,$4)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,localities=excluded.localities,active=excluded.active`,[input.id,input.name,input.localities,input.active])
        if (input.action==='support') await tx.query("INSERT INTO platform_settings VALUES('support_email',$1,now()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()",[JSON.stringify(input.email)])
        if (input.action==='role') {
          if (input.id===actor) fail(400,'You cannot change your own role.')
          const account=await first(tx,'SELECT admin_username FROM profiles WHERE id=$1 FOR UPDATE',[input.id])
          if (!account) fail(404,'Account not found.')
          if (account.admin_username&&input.role!=='super_admin') fail(400,'This administrator is managed from the command line.')
          await tx.query('UPDATE user_roles SET role=$2 WHERE user_id=$1',[input.id,input.role])
          await tx.query('DELETE FROM sessions WHERE user_id=$1',[input.id])
        }
        target=input.id??'support_email'
      }
      if (!target) fail(405,'This section is read-only.')
      await tx.query('INSERT INTO admin_activity_logs(actor,action,target,detail) VALUES($1,$2,$3,$4)',[actor,area,target,detail??null])
      return target
    })
    res.json({id})
  })
  return router
}
