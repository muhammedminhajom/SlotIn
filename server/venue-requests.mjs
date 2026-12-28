import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { fail, key, notify, requireUser, text, uuid } from './http.mjs'
import { venueSelect } from './player.mjs'

const placeId=z.string().regex(/^[A-Za-z0-9_-]{1,512}$/, 'Choose a valid Google Place ID.')
const time=z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
const amount=(max)=>z.number().int().min(0).max(max)
const plain=(max,min=0)=>text(max,min).refine(value=>!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value),'Enter plain text.')
const publicText=(max,min=0)=>plain(max,min).refine(value=>!/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[ ().-]*){8,}/i.test(value),'Keep private contact details out of venue information.')
const website=z.url({protocol:/^https?$/}).max(500).refine(value=>{
  const url=URL.parse(value)
  return url&&!url.username&&!url.password&&url.hostname.includes('.')&&!url.search&&!url.hash
},'Enter the public venue website without login information or tracking parameters.')
const venueFields=z.strictObject({
  name:publicText(100,2),city_id:key,locality:publicText(100,2),address:publicText(300,4),description:publicText(1400,10),
  google_place_id:placeId.nullable(),latitude:z.number().min(-90).max(90).nullable(),longitude:z.number().min(-180).max(180).nullable(),
  rate:amount(100000).nullable(),opening:time.nullable(),closing:time.nullable(),
  amenities:publicText(600),website:website.nullable(),notes:publicText(1000),
  sports:z.array(key).min(1).max(40).transform(sports=>[...new Set(sports)]),
  public_venue:z.literal(true)
}).refine(v=>(v.latitude===null)===(v.longitude===null),{path:['latitude'],message:'Enter both public venue coordinates or leave both blank.'})
  .refine(v=>v.opening===null&&v.closing===null||v.opening&&v.closing&&v.opening<v.closing,
    {path:['closing'],message:'Enter both hours, with closing after opening.'})

const draftInput=z.strictObject({
  id:uuid,edit_match_id:key.nullable(),
  data:z.strictObject({
    title:plain(100),sport_id:key,description:plain(1600),skill:plain(40),beginner:z.boolean(),newcomer:z.boolean(),
    city_id:key,locality:plain(100),venue_id:z.union([key,z.literal('')]),
    date:z.union([z.iso.date(),z.literal('')]),start:z.union([time,z.literal('')]),end:z.union([time,z.literal('')]),
    capacity:z.number().int().min(2).max(100),existing:amount(100),host_playing:z.boolean(),waitlist:z.boolean(),
    paid:z.boolean(),venue_cost:amount(1000000),price:amount(100000),equipment:plain(500),rules:plain(1200),cancellation:plain(500)
  })
})
const searchInput=z.strictObject({q:plain(100,3),city_id:key,locality:plain(100).optional(),sport_id:key})
const finished=['approved','rejected']
const openStatuses="('pending','changes_requested')"
const requestSelect=`SELECT r.*,c.name AS city_name,
  ARRAY(SELECT sport_id FROM venue_request_sports WHERE request_id=r.id ORDER BY sport_id) AS sports
  FROM venue_requests r JOIN cities c ON c.id=r.city_id`
const draftSelect=`SELECT d.id,d.data,d.edit_match_id,d.updated_at,r.name AS venue_name,r.status AS venue_status,
  CASE WHEN v.active AND c.active THEN v.id END AS venue_id,CASE WHEN r.requester_id=d.owner_id THEN r.id END AS request_id
  FROM venue_match_drafts d JOIN venue_requests r ON r.id=d.request_id
  LEFT JOIN venues v ON v.id=r.approved_venue_id LEFT JOIN cities c ON c.id=v.city_id`
const matchIdentity=`(google_place_id=$1 OR (city_id=$2 AND venue_identity(name)=venue_identity($3)
  AND venue_identity(address)=venue_identity($4)))`
const identityValues=v=>[v.google_place_id,v.city_id,v.name,v.address]

export async function lockVenueCatalog(tx) {
  await tx.query('SELECT pg_advisory_xact_lock(137933)')
}

function rateLimit(max, timeMs) {
  const buckets=new Map()
  let sweep=0
  return (req,_res,next)=>{
    const now=Date.now()
    if (now>=sweep) {
      for (const [id,bucket] of buckets) if (bucket.until<=now) buckets.delete(id)
      sweep=now+60000
    }
    for (const [id,limit] of [[req.user.id,max],['ip:'+req.ip,max*8]]) {
      const bucket=buckets.get(id)
      if (!bucket||bucket.until<=now) buckets.set(id,{until:now+timeMs,count:1})
      else if (++bucket.count>limit) fail(429,'Too many venue requests. Try again in a few minutes.')
    }
    next()
  }
}

async function validateVenue(tx, venue) {
  const city=await first(tx,'SELECT localities FROM cities WHERE id=$1 AND active',[venue.city_id])
  if (!city) fail(400,'Select an active city.')
  const sport=await first(tx,'SELECT count(*)::int AS total FROM sports_categories WHERE active AND id=ANY($1::text[])',[venue.sports])
  if (sport.total!==venue.sports.length) fail(400,'Select supported sports that are currently active.')
  venue.locality=city.localities.find(value=>value.toLowerCase()===venue.locality.toLowerCase())??venue.locality
}

async function duplicateVenue(tx, venue) {
  return first(tx,`SELECT id,name,city_id,active,google_place_id,
    ARRAY(SELECT sport_id FROM venue_sports WHERE venue_id=venues.id ORDER BY sport_id) AS sports
    FROM venues WHERE ${matchIdentity} ORDER BY (google_place_id=$1) DESC NULLS LAST,active DESC,id LIMIT 1`,identityValues(venue))
}

async function duplicateRequest(tx, venue, except=null) {
  return first(tx,`SELECT id,name,status,requester_id FROM venue_requests WHERE ${matchIdentity}
    AND status IN ${openStatuses} AND id IS DISTINCT FROM $5 ORDER BY created_at,id LIMIT 1`,[...identityValues(venue),except])
}

const venueColumns=['name','city_id','locality','address','google_place_id','latitude','longitude','description','rate','opening','closing','amenities','website']
async function writeRequest(tx, id, owner, venue, resubmit=false) {
  const fields=[...venueColumns,'notes']
  const values=fields.map(field=>venue[field])
  if (owner) {
    await tx.query(`INSERT INTO venue_requests(id,requester_id,${fields.join(',')})
      VALUES(${Array.from({length:values.length+2},(_,i)=>'$'+(i+1)).join(',')})`,[id,owner,...values])
  } else {
    await tx.query(`UPDATE venue_requests SET ${fields.map((field,index)=>field+'=$'+(index+2)).join(',')},
      updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 millisecond')
      ${resubmit?",status='pending',reason=NULL,reviewed_by=NULL,reviewed_at=NULL":''} WHERE id=$1`,[id,...values])
    await tx.query('DELETE FROM venue_request_sports WHERE request_id=$1',[id])
  }
  for (const sport of venue.sports) await tx.query('INSERT INTO venue_request_sports VALUES($1,$2)',[id,sport])
}

async function announceSubmission(tx,id,name,event) {
  const admin=await first(tx,"SELECT user_id FROM user_roles WHERE role='super_admin'")
  await notify(tx,admin?.user_id,'Venue request submitted',name,'/admin/venues?review='+id,event,{kind:'venue_request_review',reference:id})
  await tx.query("SELECT pg_notify('slotin_changes','admin')")
}

async function verifyPlace(provider, id, current) {
  if (!id||id===current) return
  if (!provider) fail(400,'Google Maps is unavailable. Remove the Place ID to submit manually.')
  await provider.verify(id)
}

export function venueRequestRoutes(db,provider) {
  const router=Router()
  const user=requireUser(db)
  const searchLimit=rateLimit(45,60000)
  const submitLimit=rateLimit(12,600000)

  router.get('/venue-search',user,searchLimit,async (req,res)=>{
    const input=searchInput.parse(req.query)
    if (!provider) fail(503,'Google Maps search is unavailable. You can enter the venue manually.')
    const [city,sport]=await Promise.all([
      first(db,'SELECT name,localities FROM cities WHERE id=$1 AND active',[input.city_id]),
      first(db,'SELECT name FROM sports_categories WHERE id=$1 AND active',[input.sport_id])
    ])
    if (!city||!sport) fail(400,'Select a supported city and sport.')
    const results=await provider.search(input.q,{city:city.name,locality:input.locality,sport:sport.name})
    const ids=results.map(result=>result.id)
    const listed=ids.length?await rows(db,venueSelect+
      ' WHERE v.active AND c.active AND v.google_place_id=ANY($1::text[]) ORDER BY v.id',[ids]):[]
    res.json(results.map(result=>({...result,venues:listed.filter(v=>v.google_place_id===result.id)})))
  })
  router.get('/venue-requests',user,async (req,res)=>{
    const [requests,drafts]=await Promise.all([
      rows(db,requestSelect+' WHERE requester_id=$1 ORDER BY created_at DESC',[req.user.id]),
      rows(db,draftSelect+' WHERE d.owner_id=$1 ORDER BY d.updated_at DESC',[req.user.id])
    ])
    res.json({requests:requests.map(({reviewed_by,...request})=>request),drafts})
  })
  router.get('/venue-match-drafts/:id',user,async (req,res)=>{
    const draft=await first(db,draftSelect+' WHERE d.owner_id=$1 AND d.id=$2',[req.user.id,uuid.parse(req.params.id)])
    if (!draft) fail(404,'Match draft not found.')
    res.json(draft)
  })
  router.post('/venue-requests',user,submitLimit,async (req,res)=>{
    const {venue,draft}=z.strictObject({venue:venueFields,draft:draftInput}).parse(req.body)
    if (draft.data.city_id!==venue.city_id||!venue.sports.includes(draft.data.sport_id)) fail(400,'Include the match sport and city in the venue request.')
    await verifyPlace(provider,venue.google_place_id)
    const result=await db.transaction(async tx=>{
      await lockVenueCatalog(tx)
      await validateVenue(tx,venue)
      if (draft.edit_match_id&&!await first(tx,'SELECT 1 FROM matches WHERE id=$1 AND host_id=$2',[draft.edit_match_id,req.user.id])) fail(404,'Match not found.')
      const listed=await duplicateVenue(tx,venue)
      if (listed?.active) return {venue_id:listed.id}
      // An inactive listing can be reviewed for reactivation by the administrator.
      let existing=await duplicateRequest(tx,venue)
      const created=!existing
      if (!existing) {
        existing={id:randomUUID(),requester_id:req.user.id,status:'pending'}
        await writeRequest(tx,existing.id,req.user.id,venue)
        await announceSubmission(tx,existing.id,venue.name,'venue-submitted:'+existing.id)
      }
      const saved=await first(tx,`INSERT INTO venue_match_drafts(id,owner_id,request_id,edit_match_id,data)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET request_id=excluded.request_id,
        data=excluded.data,updated_at=now() WHERE venue_match_drafts.owner_id=excluded.owner_id
        AND venue_match_drafts.edit_match_id IS NOT DISTINCT FROM excluded.edit_match_id RETURNING id`,
      [draft.id,req.user.id,existing.id,draft.edit_match_id,JSON.stringify({...draft.data,venue_id:''})])
      if (!saved) fail(404,'Match draft not found.')
      return {created,draft_id:saved.id,status:existing.status,request_id:existing.requester_id===req.user.id?existing.id:null}
    })
    res.status(result.created?201:200).json(result)
  })
  router.put('/venue-requests/:id',user,submitLimit,async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const venue=venueFields.parse(req.body)
    const before=await first(db,'SELECT google_place_id,status,updated_at FROM venue_requests WHERE id=$1 AND requester_id=$2',[id,req.user.id])
    if (!before) fail(404,'Venue request not found.')
    if (before.status!=='changes_requested') fail(409,'This request is not open for changes.')
    await verifyPlace(provider,venue.google_place_id,before.google_place_id)
    await db.transaction(async tx=>{
      await lockVenueCatalog(tx)
      const current=await first(tx,'SELECT status,updated_at FROM venue_requests WHERE id=$1 AND requester_id=$2 FOR UPDATE',[id,req.user.id])
      if (!current||current.status!=='changes_requested'||+current.updated_at!==+before.updated_at) fail(409,'The request changed. Reload it before editing.')
      await validateVenue(tx,venue)
      const listed=await duplicateVenue(tx,venue)
      if (listed?.active||await duplicateRequest(tx,venue,id)) fail(409,'This venue already has a listing or a request under review.')
      await writeRequest(tx,id,null,venue,true)
      await announceSubmission(tx,id,venue.name,'venue-resubmitted:'+randomUUID())
    })
    res.json({id})
  })
  return router
}

export function adminVenueRequestRoutes(db,provider,emailService) {
  const router=Router()
  router.use(requireUser(db,true),(req,_res,next)=>{
    if (req.user.role!=='super_admin') fail(403,'Only the Super Admin can review venue requests.')
    next()
  })
  router.get('/',async (_req,res)=>{
    res.json(await rows(db,requestSelect.replace('SELECT r.*,','SELECT r.*,p.name AS submitted_by,')+
      ' LEFT JOIN profiles p ON p.id=r.requester_id ORDER BY created_at DESC'))
  })
  router.get('/notices',async (req,res)=>{
    res.json(await first(db,`SELECT count(DISTINCT n.reference_id)::int AS count FROM notifications n
      JOIN venue_requests r ON r.id::text=n.reference_id WHERE n.user_id=$1 AND n.kind='venue_request_review'
      AND n.dismissed_at IS NULL AND n.visible_at<=now() AND r.status='pending'`,[req.user.id]))
  })
  router.patch('/:id',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const {action,venue,reason,version}=z.discriminatedUnion('action',[
      z.strictObject({action:z.literal('edit'),venue:venueFields,version:z.iso.datetime()}),
      z.strictObject({action:z.literal('approve'),version:z.iso.datetime()}),
      z.strictObject({action:z.enum(['reject','request_changes']),reason:plain(500,2),version:z.iso.datetime()})
    ]).parse(req.body)
    if (venue) {
      const before=await first(db,'SELECT google_place_id FROM venue_requests WHERE id=$1',[id])
      if (!before) fail(404,'Venue request not found.')
      await verifyPlace(provider,venue.google_place_id,before.google_place_id)
    }
    const result=await db.transaction(async tx=>{
      await lockVenueCatalog(tx)
      const current=await first(tx,requestSelect+' WHERE r.id=$1 FOR UPDATE OF r',[id])
      if (!current) fail(404,'Venue request not found.')
      if (action==='approve'&&current.status==='approved') return {id,venue_id:current.approved_venue_id}
      if (+current.updated_at!==+new Date(version)) fail(409,'The request changed. Reload it before reviewing.')
      if (finished.includes(current.status)) fail(409,'This request has already been reviewed.')
      if (action==='edit') {
        await validateVenue(tx,venue)
        if (await duplicateRequest(tx,venue,id)) fail(409,'Another request already covers this venue.')
        await writeRequest(tx,id,null,venue)
      } else {
        const status={approve:'approved',reject:'rejected',request_changes:'changes_requested'}[action]
        let listing=null
        if (action==='approve') {
          await validateVenue(tx,current)
          const existing=await duplicateVenue(tx,current)
          if (existing) {
            if (!existing.active) fail(409,'Reactivate the matching listing in Venues before approving this request.')
            if (!current.sports.every(sport=>existing.sports.includes(sport))) fail(409,'Add the requested sports to the matching listing before approving.')
            listing=existing.id
          } else {
            listing=randomUUID()
            await tx.query(`INSERT INTO venues(id,${venueColumns.join(',')})
              VALUES(${Array.from({length:venueColumns.length+1},(_,index)=>'$'+(index+1)).join(',')})`,
            [listing,...venueColumns.map(field=>current[field])])
            for (const sport of current.sports) await tx.query('INSERT INTO venue_sports VALUES($1,$2)',[listing,sport])
          }
        }
        await tx.query(`UPDATE venue_requests SET status=$2,reviewed_by=$3,reason=$4,approved_venue_id=$5,
          reviewed_at=clock_timestamp(),updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 millisecond')
          WHERE id=$1`,[id,status,req.user.id,reason??null,listing])
        const event='venue-review:'+randomUUID()
        const recipients=await rows(tx,`SELECT owner_id AS id FROM venue_match_drafts WHERE request_id=$1
          UNION SELECT requester_id FROM venue_requests WHERE id=$1 AND requester_id IS NOT NULL`,[id])
        const title={approved:'Venue approved',rejected:'Venue rejected',changes_requested:'Venue changes requested'}[status]
        for (const recipient of recipients) {
          await notify(tx,recipient.id,title,current.name,'/my-matches?tab=venue-requests',event,{kind:'venue_request_update'})
          if (recipient.id===current.requester_id) await emailService?.queue(tx,recipient.id,'venue_request_update',event,{title,name:current.name})
        }
      }
      await tx.query("INSERT INTO admin_activity_logs(actor,action,target,detail) VALUES($1,'venues',$2,$3)",[req.user.id,id,'Venue request '+action])
      await tx.query("SELECT pg_notify('slotin_changes','admin')")
      return {id}
    })
    res.json(result)
  })
  return router
}
