import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { availability, fail, key, level, limitReauthentication, notify, password, picture, requireUser, text, uuid } from './http.mjs'
import { checkPassword, clearSession, getSession, hashPassword } from './auth.mjs'
import { cleanPicture } from './media.mjs'
import { avatarVisible, identityVisible, notificationEnabled, notificationPolicy } from './settings-policy.mjs'

const venueCoordinates = `CASE WHEN v.google_coordinates_expires_at IS NULL OR v.google_coordinates_expires_at>now() THEN v.latitude END AS latitude,
  CASE WHEN v.google_coordinates_expires_at IS NULL OR v.google_coordinates_expires_at>now() THEN v.longitude END AS longitude,v.google_place_id`
export const venueSelect = `SELECT v.id,v.name,v.city_id,v.locality,v.address,v.rate,v.opening,v.closing,v.amenities,v.active,v.website,v.google_place_id,
  v.contact_phone,v.booking_enabled AND EXISTS (SELECT 1 FROM booking_facilities f
    JOIN booking_schedules s ON s.facility_id=f.id WHERE f.venue_id=v.id AND f.active) AS bookable,
  v.created_at,v.updated_at,v.description,v.google_coordinates_expires_at,${venueCoordinates},c.name AS city_name,
  ARRAY(SELECT sport_id FROM venue_sports WHERE venue_id=v.id ORDER BY sport_id) AS sports,
  ARRAY(SELECT url FROM venue_images WHERE venue_id=v.id ORDER BY position) AS images FROM venues v JOIN cities c ON c.id=v.city_id`
export const matchSelect = `SELECT m.id,m.title,m.sport_id,m.venue_id,m.host_id,m.description,m.starts_at,m.ends_at,m.skill,m.capacity,m.price,
  m.beginner,m.newcomer,m.waitlist,m.equipment,m.rules,m.cancellation,m.status,m.published_at,
  v.name AS venue_name,v.city_id,v.locality,v.address,${venueCoordinates},c.name AS city_name,s.name AS sport_name,s.image,
  CASE WHEN ${identityVisible('p','host_settings')} THEN p.name ELSE 'SlotIn host' END AS host_name,
  (SELECT count(*)::int FROM match_confirmed_slots WHERE match_id=m.id) AS filled
  FROM matches m JOIN venues v ON v.id=m.venue_id JOIN cities c ON c.id=v.city_id
  JOIN sports_categories s ON s.id=m.sport_id LEFT JOIN profiles p ON p.id=m.host_id
  LEFT JOIN user_settings host_settings ON host_settings.user_id=p.id`
export const publicMatch = `m.published_at IS NOT NULL AND m.status IN ('approved','cancelled','completed') AND (m.status<>'approved' OR (v.active AND c.active AND s.active))`
export const publicMatchSelect=matchSelect.replace('m.host_id,m.description',
  `CASE WHEN ${identityVisible('p','host_settings')} THEN m.host_id END AS host_id,m.description`)
export const poolSelect = `SELECT n.*,v.name venue_name,v.locality,v.city_id,c.name city_name,s.name sport_name,s.image,
  (SELECT count(*)::int FROM pool_members WHERE pool_id=n.id) AS filled
  FROM newcomer_pools n JOIN venues v ON v.id=n.venue_id JOIN cities c ON c.id=v.city_id JOIN sports_categories s ON s.id=n.sport_id`
const profileInput = z.object({
  name:text(80,2), full_name:text(80,2).nullable().optional(), city_id:key, locality:text(100), bio:text(400), avatar:picture.nullable(),
  newcomer:z.boolean(), public_profile:z.boolean(), availability:z.array(z.enum(availability)).max(5),
  sports:z.array(z.object({sport_id:key,level})).max(40), onboarded:z.boolean(), notifications:z.boolean().default(true),
  preferred_localities:z.array(text(100,1)).max(20).optional()
})
const categories = ['Inappropriate behaviour','Fake match','Spam','Harassment','Incorrect venue details','Fraudulent activity','Other issue']

export function playerRoutes(db,{ secure, emailService, supabaseAuth }) {
  const router = Router()
  const user = requireUser(db)
  router.get('/catalog',async (req,res)=>{
    const [cities,sports,venues,matches] = await Promise.all([
      rows(db,'SELECT * FROM cities WHERE active ORDER BY created_at,id'),
      rows(db,'SELECT * FROM sports_categories WHERE active ORDER BY created_at,id'),
      rows(db,venueSelect+' WHERE v.active AND c.active ORDER BY v.created_at,v.name'),
      rows(db,publicMatchSelect+` WHERE ${publicMatch} ORDER BY (m.ends_at>now()) DESC,m.starts_at LIMIT 1000`)
    ])
    res.json({cities,sports,venues,matches})
  })
  router.get('/discover',async (req,res)=>res.json(await discover(db,req)))
  router.get('/profile',user,async (req,res)=>{
    const id=req.user.id
    const [prefs,sports,stats,blocks] = await Promise.all([
      first(db,'SELECT availability,notifications,preferred_localities FROM user_preferences WHERE user_id=$1',[id]),
      rows(db,'SELECT u.sport_id,u.level,s.name FROM user_sports u JOIN sports_categories s ON s.id=u.sport_id WHERE u.user_id=$1 ORDER BY s.name',[id]),
      first(db,`SELECT (SELECT count(*)::int FROM match_participants p WHERE p.user_id=$1 AND p.status='confirmed') AS joined,
        (SELECT count(*)::int FROM match_participants p JOIN matches m ON m.id=p.match_id WHERE p.user_id=$1 AND p.status='confirmed'
         AND (m.status='completed' OR m.status='approved' AND m.ends_at<=now())) AS played,
        (SELECT count(*)::int FROM matches WHERE host_id=$1) AS hosted,
        (SELECT s.name FROM match_participants p JOIN matches m ON m.id=p.match_id JOIN sports_categories s ON s.id=m.sport_id
         WHERE p.user_id=$1 AND p.status='confirmed' GROUP BY s.name ORDER BY count(*) DESC,s.name LIMIT 1) AS favourite_sport,
        (SELECT password_hash IS NOT NULL FROM profiles WHERE id=$1) AS has_password`,[id]),
      rows(db,`SELECT b.blocked_id,CASE WHEN ${identityVisible('p','s')} THEN p.name ELSE 'Player' END name,
        CASE WHEN ${identityVisible('p','s')} AND ${avatarVisible('s')} THEN p.avatar END avatar
        FROM blocked_users b JOIN profiles p ON p.id=b.blocked_id LEFT JOIN user_settings s ON s.user_id=p.id WHERE b.user_id=$1`,[id])
    ])
    res.json({...req.user, ...prefs, sports, ...stats, favourite_sport:stats.favourite_sport??sports[0]?.name??null, blocks})
  })
  router.put('/profile',user,async (req,res)=>{
    const input=profileInput.parse(req.body)
    if (!await first(db,'SELECT 1 FROM cities WHERE id=$1 AND active AND ($2=\'\' OR $2=ANY(localities))',[input.city_id,input.locality])) fail(400,'Choose a locality in your selected city.')
    const avatar=input.avatar&&input.avatar!==req.user.avatar?await cleanPicture(input.avatar):input.avatar
    const preferred=Array.from(new Set(input.preferred_localities??(input.locality?[input.locality]:[])))
    if (!await first(db,'SELECT 1 FROM cities WHERE id=$1 AND localities @> $2::text[]',[input.city_id,preferred])) fail(400,'Select preferred localities in your city.')
    if (input.onboarded&&!req.user.onboarded&&!input.sports.length) fail(400,'Choose at least one favourite sport.')
    await db.transaction(async tx=>{
      const id=req.user.id
      const current=await first(tx,'SELECT public_profile FROM profiles WHERE id=$1 FOR UPDATE',[id])
      if (input.public_profile!==current.public_profile) {
        await tx.query(`UPDATE user_settings SET preferences=jsonb_set(preferences,'{privacy,visibility}',to_jsonb($2::text))
          WHERE user_id=$1 AND preferences ? 'privacy'`,[id,input.public_profile?'everyone':'private'])
      }
      await tx.query('UPDATE profiles SET name=$2,city_id=$3,locality=$4,bio=$5,avatar=$6,newcomer=$7,public_profile=$8,onboarded=onboarded OR $9,full_name=COALESCE($10,full_name),updated_at=now() WHERE id=$1',
        [id,input.name,input.city_id,input.locality,input.bio,avatar,input.newcomer,input.public_profile,input.onboarded,input.full_name??null])
      await tx.query(`INSERT INTO user_preferences(user_id,availability,notifications,preferred_localities) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id) DO UPDATE SET availability=excluded.availability,notifications=excluded.notifications,preferred_localities=excluded.preferred_localities`,[id,input.availability,input.notifications,preferred])
      const previous=await rows(tx,'SELECT sport_id,level FROM user_sports WHERE user_id=$1',[id])
      for (const sport of input.sports) {
        const unchanged=previous.some(item=>item.sport_id===sport.sport_id&&item.level===sport.level)
        if (!unchanged&&!await first(tx,'SELECT 1 FROM sports_categories WHERE id=$1 AND active AND $2=ANY(levels)',[sport.sport_id,sport.level])) {
          fail(400,'Choose an available sport and skill level.')
        }
      }
      await tx.query('DELETE FROM user_sports WHERE user_id=$1',[id])
      for (const sport of input.sports) {
        await tx.query('INSERT INTO user_sports VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,sport.sport_id,sport.level])
      }
    })
    res.json({ok:true})
  })
  router.post('/profile/password',user,limitReauthentication,async (req,res)=>{
    const input=z.object({current:z.string().max(128),password}).parse(req.body)
    await db.transaction(async tx=>{
      const profile=await first(tx,'SELECT password_hash FROM profiles WHERE id=$1 FOR UPDATE',[req.user.id])
      if (!await checkPassword(input.current,profile?.password_hash)) fail(400,'Current password is incorrect.')
      if (input.current===input.password) fail(400,'Choose a password different from your current one.')
      await tx.query('UPDATE profiles SET password_hash=$2 WHERE id=$1',[req.user.id,await hashPassword(input.password)])
      await tx.query('DELETE FROM sessions WHERE user_id=$1',[req.user.id])
      await tx.query('DELETE FROM pending_email_changes WHERE user_id=$1',[req.user.id])
      await tx.query('DELETE FROM auth_tokens WHERE user_id=$1 AND purpose=$2',[req.user.id,'reset'])
      await emailService?.queue(tx,req.user.id,'password_changed',randomUUID())
    })
    await clearSession(db,req,res,false,secure)
    res.json({ok:true})
  })
  router.delete('/profile',user,limitReauthentication,async (req,res)=>{
    const input=z.strictObject({password:z.string().max(128),confirmation:z.literal('DELETE'),confirmed:z.literal(true)}).parse(req.body)
    await db.transaction(async tx=>{
      const profile=await first(tx,'SELECT id,email,password_hash FROM profiles WHERE id=$1 FOR UPDATE',[req.user.id])
      if (!await checkPassword(input.password,profile?.password_hash)) fail(400,'Password is incorrect.')
      const matches=await rows(tx,"UPDATE matches SET status='cancelled' WHERE host_id=$1 AND status IN ('pending','approved') AND ends_at>now() RETURNING id,title,host_id",[req.user.id])
      for (const match of matches) {
        const players=await rows(tx,`SELECT user_id FROM match_participants WHERE match_id=$1 AND status='confirmed' UNION SELECT user_id FROM match_waitlists WHERE match_id=$1`,[match.id])
        for (const player of players) await notify(tx,player.user_id,'Match cancelled',match.title,'/matches/'+match.id)
        await emailService?.cancel(tx,match,false)
      }
      if (supabaseAuth) await supabaseAuth.remove(profile)
      await tx.query('DELETE FROM profiles WHERE id=$1',[req.user.id])
    })
    await clearSession(db,req,res,false,secure)
    res.json({ok:true})
  })
  router.get('/me',user,async (req,res)=>{
    const id=req.user.id
    const preferences=await notificationPolicy(db,id)
    const [saved,favourites,joined,waiting,notifications,announcements,pools,unread] = await Promise.all([
      rows(db,'SELECT match_id AS id FROM saved_matches WHERE user_id=$1',[id]),
      rows(db,'SELECT venue_id AS id FROM favourite_venues WHERE user_id=$1',[id]),
      rows(db,`SELECT match_id AS id FROM match_participants WHERE user_id=$1 AND status='confirmed'`,[id]),
      rows(db,'SELECT match_id AS id FROM match_waitlists WHERE user_id=$1',[id]),
      rows(db,'SELECT id,title,body,href,read_at,kind,reference_id,created_at FROM notifications WHERE user_id=$1 AND NOT delivery_pending AND dismissed_at IS NULL ORDER BY created_at DESC LIMIT 100',[id]),
      rows(db,`SELECT a.id,a.title,a.body,a.created_at FROM announcements a JOIN profiles p ON p.id=$1 WHERE a.published
        AND (a.city_id IS NULL OR a.city_id=p.city_id) AND (a.audience='all' OR (a.audience='newcomers' AND p.newcomer)
        OR (a.audience='hosts' AND EXISTS(SELECT 1 FROM matches WHERE host_id=p.id))) AND $2 ORDER BY a.created_at DESC LIMIT 20`,
        [id,notificationEnabled(preferences,'app','announcements')]),
      rows(db,'SELECT pool_id AS id FROM pool_members WHERE user_id=$1',[id]),
      first(db,'SELECT count(*)::int AS total FROM notifications WHERE user_id=$1 AND NOT delivery_pending AND read_at IS NULL AND dismissed_at IS NULL',[id])
    ])
    res.json({saved,favourites,joined,waiting,notifications,announcements,pools,unread:unread.total})
  })
  router.get('/saved-list',user,async (req,res)=>{
    const id=req.user.id
    const [matches,venues]=await Promise.all([
      rows(db,publicMatchSelect+` WHERE ${publicMatch} AND EXISTS
        (SELECT 1 FROM saved_matches WHERE match_id=m.id AND user_id=$1) ORDER BY m.starts_at`,[id]),
      rows(db,venueSelect+` WHERE v.active AND c.active AND EXISTS
        (SELECT 1 FROM favourite_venues WHERE venue_id=v.id AND user_id=$1) ORDER BY v.name`,[id])
    ])
    res.json({matches,venues})
  })
  router.post('/notifications/read',user,async (req,res)=>{
    const id=z.object({id:uuid.optional()}).parse(req.body).id
    await db.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND ($2::uuid IS NULL OR id=$2) AND NOT delivery_pending AND read_at IS NULL AND dismissed_at IS NULL',[req.user.id,id??null])
    res.json({ok:true})
  })
  router.delete('/notifications',user,async (req,res)=>{
    await db.query('UPDATE notifications SET dismissed_at=now() WHERE user_id=$1 AND dismissed_at IS NULL',[req.user.id])
    res.json({ok:true})
  })
  for (const [kind,table,col] of [['match','saved_matches','match_id'],['venue','favourite_venues','venue_id']]) {
    router.post('/favourites/'+kind+'/:id',user,async (req,res)=>{
      const id=key.parse(req.params.id)
      const saved=z.object({saved:z.boolean()}).parse(req.body).saved
      if (saved) {
        const visible=kind==='match'?await first(db,matchSelect+` WHERE m.id=$1 AND ${publicMatch}`,[id]):await first(db,'SELECT 1 FROM venues WHERE id=$1 AND active',[id])
        if (!visible) fail(404,'This listing is unavailable.')
        await db.query(`INSERT INTO ${table}(user_id,${col}) VALUES($1,$2) ON CONFLICT DO NOTHING`,[req.user.id,id])
      } else await db.query(`DELETE FROM ${table} WHERE user_id=$1 AND ${col}=$2`,[req.user.id,id])
      res.json({ok:true})
    })
  }
  router.get('/pools',user,async (req,res)=>{
    const items=await rows(db,poolSelect+` WHERE (n.active AND v.active AND c.active AND s.active AND n.starts_at>now()) OR EXISTS
      (SELECT 1 FROM pool_members WHERE pool_id=n.id AND user_id=$1) ORDER BY n.starts_at`,[req.user.id])
    res.json(items)
  })
  router.post('/pools/:id/member',user,async (req,res)=>{
    const id=key.parse(req.params.id)
    const join=z.object({join:z.boolean()}).parse(req.body).join
    await db.transaction(async tx=>{
      const pool=await first(tx,'SELECT * FROM newcomer_pools WHERE id=$1 FOR UPDATE',[id])
      if (!pool) fail(404,'Pool not found.')
      if (!join) return tx.query('DELETE FROM pool_members WHERE pool_id=$1 AND user_id=$2',[id,req.user.id])
      if (!pool.active || +new Date(pool.starts_at)<=Date.now() || pool.assigned_match) fail(409,'This pool is closed.')
      if (await first(tx,'SELECT 1 FROM pool_members WHERE pool_id=$1 AND user_id=$2',[id,req.user.id])) return
      const count=await first(tx,'SELECT count(*)::int AS count FROM pool_members WHERE pool_id=$1',[id])
      if (count.count>=pool.capacity) fail(409,'This pool is full.')
      await tx.query('INSERT INTO pool_members(pool_id,user_id) VALUES($1,$2)',[id,req.user.id])
      await notify(tx,req.user.id,'Newcomer pool joined',pool.name,'/newcomer-pools/'+id)
      await emailService?.queue(tx,req.user.id,'pool_joined',randomUUID(),{id,title:pool.name,startsAt:pool.starts_at})
    })
    res.json({ok:true})
  })
  router.get('/reports',user,async (req,res)=>{
    res.json(await rows(db,'SELECT id,category,description,target,status,note,created_at FROM reports WHERE reporter_id=$1 ORDER BY created_at DESC',[req.user.id]))
  })
  router.post('/reports',user,async (req,res)=>{
    const input=z.object({category:z.enum(categories),description:text(2000,10),target:text(240).optional(),evidence:picture.nullable().optional()}).parse(req.body)
    const {id}=await first(db,'INSERT INTO reports(reporter_id,category,description,target,evidence) VALUES($1,$2,$3,$4,$5) RETURNING id',[req.user.id,input.category,input.description,input.target??null,input.evidence?await cleanPicture(input.evidence):null])
    res.status(201).json({id})
  })
  router.post('/blocks/:id',user,async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const block=z.object({block:z.boolean()}).parse(req.body).block
    if (id===req.user.id) fail(400,'Choose another player.')
    if (block) await db.query('INSERT INTO blocked_users(user_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.user.id,id])
    else await db.query('DELETE FROM blocked_users WHERE user_id=$1 AND blocked_id=$2',[req.user.id,id])
    res.json({ok:true})
  })
  return router
}
const discoveryInput=z.object({
  q:text(120).optional(),city:key.optional(),locality:text(100).optional(),sport:key.optional(),
  date:z.iso.date().optional(),time:z.enum(['Morning','Afternoon','Evening']).optional(),skill:level.optional(),
  cost:z.coerce.number().int().min(0).max(100000).optional(),price:z.enum(['free','paid']).optional(),
  status:z.enum(['Open','Filling fast','Full','Live']).optional(),
  slots:z.literal('1').optional(),beginner:z.literal('1').optional(),newcomer:z.literal('1').optional(),
  sort:z.enum(['nearest','earliest','price','slots']).optional(),
  page:z.coerce.number().int().min(1).max(10000).default(1)
})

async function discover(db,req) {
  const filters=discoveryInput.parse(req.query)
  const user=await getSession(db,req)
  const args=[user?.id??null]
  function param(value) {args.push(value);return '$'+args.length}
  const clauses=[]
  if (filters.q) clauses.push(`strpos(lower(concat_ws(' ',title,sport_name,venue_name,city_name,locality)),lower(${param(filters.q)}))>0`)
  if (filters.city) clauses.push('city_id='+param(filters.city))
  if (filters.locality) clauses.push('locality='+param(filters.locality))
  if (filters.sport) clauses.push('sport_id='+param(filters.sport))
  const timezone=param(user?.settings.general?.automaticTimezone===false?'Asia/Kolkata':
    (z.string().max(80).safeParse(req.query.tz).success && validTimezone(req.query.tz)?req.query.tz:'Asia/Kolkata'))
  if (filters.date) clauses.push(`(starts_at AT TIME ZONE ${timezone})::date=`+param(filters.date)+'::date')
  if (filters.time) clauses.push('period='+param(filters.time))
  if (filters.skill) clauses.push('skill='+param(filters.skill))
  if (filters.cost!==undefined) clauses.push('price<='+param(filters.cost))
  if (filters.price) clauses.push(filters.price==='free'?'price=0':'price>0')
  if (filters.status) clauses.push('slot_status='+param(filters.status))
  if (filters.slots) clauses.push('capacity>filled AND starts_at>now()')
  if (filters.beginner) clauses.push('beginner')
  if (filters.newcomer) clauses.push('newcomer')
  const sort={nearest:'nearby DESC,',earliest:'',price:'price,',slots:'capacity-filled DESC,'}[filters.sort]??'relevance DESC,'
  const pageSize=12
  const offset=param((filters.page-1)*pageSize)
  const listing=await first(db,`WITH public_listing AS (
    ${publicMatchSelect} WHERE ${publicMatch} AND m.status='approved' AND m.ends_at>now()
  ), schedule AS (
    SELECT l.*,
      CASE WHEN starts_at<=now() THEN 'Live' WHEN capacity<=filled THEN 'Full'
        WHEN capacity-filled<=3 THEN 'Filling fast' ELSE 'Open' END AS slot_status,
      CASE WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<12 THEN 'Morning'
        WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<16 THEN 'Afternoon' ELSE 'Evening' END AS period,
      CASE WHEN extract(isodow FROM starts_at AT TIME ZONE ${timezone}) IN (6,7) THEN 'Weekends' ELSE 'Weekdays' END AS week_part,
      extract(isodow FROM starts_at AT TIME ZONE ${timezone})::int AS weekday,
      CASE WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<7 THEN 'Early Morning'
        WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<12 THEN 'Morning'
        WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<16 THEN 'Afternoon'
        WHEN extract(hour FROM starts_at AT TIME ZONE ${timezone})<21 THEN 'Evening' ELSE 'Night' END AS preferred_period
    FROM public_listing l
  ), ranked AS (
    SELECT l.*, ranking.nearby,
      CASE WHEN s.preferences#>>'{privacy,personalized}'='false' OR s.preferences#>>'{general,recommendations}'='false' THEN 0
      ELSE ranking.nearby +
      CASE WHEN sport.sport_id IS NOT NULL THEN 8 ELSE 0 END + CASE WHEN sport.level=l.skill THEN 4 ELSE 0 END +
      CASE WHEN l.period=ANY(pref.availability) THEN 3 ELSE 0 END + CASE WHEN l.week_part=ANY(pref.availability) THEN 2 ELSE 0 END +
      CASE WHEN l.starts_at>now() AND l.filled<l.capacity THEN 4 ELSE 0 END +
      CASE WHEN s.preferences#>'{sports,days}' @> jsonb_build_array(l.weekday) THEN 5 ELSE 0 END +
      CASE WHEN s.preferences#>'{sports,times}' @> jsonb_build_array(l.preferred_period) THEN 5 ELSE 0 END +
      CASE WHEN s.preferences#>>'{sports,price}'=CASE WHEN l.price=0 THEN 'free' ELSE 'paid' END THEN 5 ELSE 0 END +
      CASE WHEN l.price<=(s.preferences#>>'{sports,maxCost}')::int THEN 5 ELSE 0 END +
      CASE WHEN s.preferences#>>'{sports,style}'='casual' AND l.skill='Casual' OR
        s.preferences#>>'{sports,style}'='competitive' AND l.skill='Advanced' THEN 5 ELSE 0 END +
      CASE WHEN COALESCE((s.preferences#>>'{sports,beginner}')::boolean,false) AND l.beginner THEN 5 ELSE 0 END +
      CASE WHEN COALESCE((s.preferences#>>'{sports,newcomer}')::boolean,false) AND l.newcomer THEN 5 ELSE 0 END END AS relevance
    FROM schedule l LEFT JOIN profiles p ON p.id=$1 LEFT JOIN user_preferences pref ON pref.user_id=p.id
    LEFT JOIN user_sports sport ON sport.user_id=p.id AND sport.sport_id=l.sport_id
    LEFT JOIN user_settings s ON s.user_id=p.id
    CROSS JOIN LATERAL (SELECT CASE WHEN s.preferences#>>'{privacy,location}'='false' THEN 0 ELSE
      CASE WHEN l.city_id=p.city_id THEN 10 ELSE 0 END +
      CASE WHEN l.city_id=p.city_id AND (l.locality=p.locality OR l.locality=ANY(pref.preferred_localities)) THEN 6 ELSE 0 END END AS nearby) ranking
  ), filtered AS (
    SELECT * FROM ranked ${clauses.length?'WHERE '+clauses.join(' AND '):''}
  )
  SELECT (SELECT count(*)::int FROM filtered) AS total, COALESCE(
    (SELECT jsonb_agg(to_jsonb(page)) FROM (SELECT * FROM filtered ORDER BY ${sort} starts_at,id LIMIT ${pageSize} OFFSET ${offset}) page),
    '[]'::jsonb) AS matches`,args)
  return {...listing,page:filters.page,pageSize}
}

function validTimezone(value) {
  try { new Intl.DateTimeFormat('en',{timeZone:value}); return /^[A-Za-z0-9_+/-]+$/.test(value) }
  catch { return false }
}
