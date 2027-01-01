import { Router } from 'express'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { email, fail, key, media, notify, picture, requireUser, text, uuid } from './http.mjs'
import { storeListingImage } from './media.mjs'

const zone='Asia/Kolkata'
const dayMs=86400000
const stepMs=1800000
const day = z.iso.date()
const minutes = z.number().int().min(0).max(1440).multipleOf(30)
const rate = z.number().int().min(0).max(1000000)
const cutoff = z.number().int().min(0).max(10080)
const interval = {date:day,start:minutes,duration:minutes.min(30)}
const reservation = z.strictObject({...interval,id:uuid,facility:uuid,total_paise:z.number().int().min(0),cancellation_minutes:cutoff})
const offline = reservation.extend({player_email:email.optional(),offline_name:text(100,1).optional()})
const facilityInput=z.strictObject({
  name:text(100,1), facility_type:text(60,1).transform(value=>value.toLowerCase()),
  photo:z.union([media,picture]).nullable(), hourly_rate:rate, cancellation_minutes:cutoff, active:z.boolean(),
  sports:z.array(key).min(1).max(40),
  schedule:z.array(z.strictObject({weekday:z.number().int().min(0).max(6),opens_minute:minutes,closes_minute:minutes})).max(7)
})
const browseInput=z.object({city:key.optional(),sport:key.optional(),type:text(60,1).optional(),
  venue:key.optional(),date:day.optional(),max_rate:z.coerce.number().pipe(rate).optional()})
const timeStatus=`CASE WHEN r.cancelled_at IS NOT NULL THEN 'cancelled'
  WHEN r.ends_at<=statement_timestamp() THEN 'completed' ELSE 'upcoming' END`
const monthDay=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
const midnight=date=>new Date(date+'T00:00:00+05:30')
const weekday=date=>new Date(date+'T00:00:00Z').getUTCDay()
const visible='v.booking_enabled AND v.active AND c.active AND f.active AND EXISTS (SELECT 1 FROM booking_schedules WHERE facility_id=f.id)'
const facilityFields=`SELECT f.*,v.name AS venue_name,v.city_id,c.name AS city_name,v.locality,v.address,
  COALESCE(f.photo,(SELECT url FROM venue_images WHERE venue_id=v.id ORDER BY position LIMIT 1)) AS image,
  ARRAY(SELECT sport_id FROM booking_facility_sports WHERE facility_id=f.id ORDER BY sport_id) AS sports
  FROM booking_facilities f JOIN venues v ON v.id=f.venue_id JOIN cities c ON c.id=v.city_id`
const bookingFields=`SELECT r.id,r.facility_id,f.venue_id,r.starts_at,r.ends_at,r.total_paise,r.payment_status,
  r.cancellation_minutes,r.cancellation_reason,r.source,${timeStatus} AS status,
  r.cancelled_at IS NULL AND r.starts_at>statement_timestamp()
    AND r.starts_at-r.cancellation_minutes*interval '1 minute'>=statement_timestamp() AS can_cancel,
  f.name AS facility_name,v.name AS venue_name,v.address,v.locality,c.name AS city_name,v.google_place_id,
  CASE WHEN v.google_coordinates_expires_at IS NULL OR v.google_coordinates_expires_at>now() THEN v.latitude END AS latitude,
  CASE WHEN v.google_coordinates_expires_at IS NULL OR v.google_coordinates_expires_at>now() THEN v.longitude END AS longitude
  FROM booking_reservations r JOIN booking_facilities f ON f.id=r.facility_id
  JOIN venues v ON v.id=f.venue_id JOIN cities c ON c.id=v.city_id`

function windowFor(date,start,duration) {
  if (start+duration>1440) fail(400,'Choose a booking that ends on the same day.')
  const base=+midnight(date)
  return [new Date(base+start*60000),new Date(base+(start+duration)*60000)]
}
function bookingDay(date) {
  const now=new Date()
  const value=date??monthDay.format(now)
  if (value<monthDay.format(now)||value>monthDay.format(new Date(+now+90*dayMs))) fail(400,'Choose a date within the next 90 days (IST).')
  return value
}
async function getAvailability(db,date,filters={},id=null) {
  const start=midnight(date)
  return rows(db,`SELECT listing.*,slots.availability,slots.available
    FROM (${facilityFields} WHERE ${visible}
      AND ($1::text IS NULL OR v.city_id=$1) AND ($2::text IS NULL OR v.id=$2)
      AND ($3::text IS NULL OR f.facility_type=$3) AND ($4::integer IS NULL OR f.hourly_rate<=$4)
      AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM booking_facility_sports WHERE facility_id=f.id AND sport_id=$5))
      AND ($6::uuid IS NULL OR f.id=$6)) listing
    CROSS JOIN LATERAL (
      SELECT array_agg(status ORDER BY slot) AS availability,count(*) FILTER (WHERE status='available')::int AS available
      FROM (
        SELECT slot, CASE
          WHEN EXISTS (SELECT 1 FROM booking_reservations r WHERE r.facility_id=listing.id AND r.cancelled_at IS NULL
            AND r.starts_at<edge+interval '30 minutes' AND r.ends_at>edge) THEN 'booked'
          WHEN edge<=statement_timestamp() OR NOT EXISTS (SELECT 1 FROM booking_schedules s WHERE s.facility_id=listing.id
            AND s.weekday=$8 AND s.opens_minute<=slot AND s.closes_minute>=slot+30)
            OR EXISTS (SELECT 1 FROM booking_blocks b WHERE b.facility_id=listing.id AND b.starts_at<edge+interval '30 minutes' AND b.ends_at>edge)
            THEN 'closed' ELSE 'available' END AS status
        FROM generate_series(0,1410,30) slot
        CROSS JOIN LATERAL (SELECT $7::timestamptz+slot*interval '1 minute' AS edge) time_edge
      ) timeline
    ) slots ORDER BY slots.available DESC,listing.venue_name,listing.name,listing.id`,
  [filters.city??null,filters.venue??null,filters.type??null,filters.max_rate??null,filters.sport??null,id,start,weekday(date)])
}

// Writers take the venue lock before the facility lock. Separate courts share
// the venue lock, while schedule edits, holds and reservations on a court serialize.
async function lockFacility(tx,id) {
  const venue=await first(tx,`SELECT v.id,v.booking_enabled,v.active,c.active AS city_active
    FROM booking_facilities f JOIN venues v ON v.id=f.venue_id JOIN cities c ON c.id=v.city_id
    WHERE f.id=$1 FOR SHARE OF v,c`,[id])
  if (!venue) fail(404,'Facility not found.')
  const facility=await first(tx,'SELECT * FROM booking_facilities WHERE id=$1 FOR UPDATE',[id])
  return {venue,facility}
}
async function assertFree(tx,id,start,end) {
  const overlap=await first(tx,`SELECT 1 FROM booking_reservations
    WHERE facility_id=$1 AND cancelled_at IS NULL AND starts_at<$3 AND ends_at>$2
    UNION ALL SELECT 1 FROM booking_blocks WHERE facility_id=$1 AND starts_at<$3 AND ends_at>$2 LIMIT 1`,[id,start,end])
  if (overlap) fail(409,'This time overlaps a reservation or blocked time. Choose another time.')
}
async function publish(tx) {
  await tx.query("SELECT pg_notify('slotin_changes','bookings')")
}
async function audit(tx,actor,id,detail) {
  await tx.query("INSERT INTO admin_activity_logs(actor,action,target,detail) VALUES($1,'bookings',$2,$3)",[actor,id,detail])
  await tx.query("SELECT pg_notify('slotin_changes','admin')")
}
async function reserve(db,actor,input,staff=false) {
  const [start,end]=windowFor(input.date,input.start,input.duration)
  return db.transaction(async tx=>{
    // The overlap query must see changes committed while acquiring the facility lock.
    await tx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    const {venue,facility}=await lockFacility(tx,input.facility)
    const existing=await first(tx,'SELECT * FROM booking_reservations WHERE id=$1',[input.id])
    if (existing) {
      if (existing.created_by!==actor||existing.facility_id!==facility.id||+existing.starts_at!==+start||+existing.ends_at!==+end||
        existing.total_paise!==input.total_paise||existing.cancellation_minutes!==input.cancellation_minutes||existing.source!==(staff?'offline':'player'))
        fail(409,'This booking reference was used for another request.')
      if (staff) {
        const owner=existing.user_id&&await first(tx,'SELECT email FROM profiles WHERE id=$1',[existing.user_id])
        if ((owner?.email??null)!==(input.player_email??null)||(!owner&&existing.offline_name!==input.offline_name)) {
          fail(409,'This booking reference was used for another guest or player.')
        }
      }
      return {id:existing.id,replayed:true}
    }
    if (!facility.active||!venue.booking_enabled||!venue.active||!venue.city_active) fail(409,'This facility is closed for SlotIn reservations.')
    bookingDay(input.date)
    const schedule=await first(tx,`SELECT 1 FROM booking_schedules WHERE facility_id=$1 AND weekday=$2
      AND opens_minute<=$3 AND closes_minute>=$4 AND $5::timestamptz>statement_timestamp()`,
    [facility.id,weekday(input.date),input.start,input.start+input.duration,start])
    if (!schedule) fail(409,'Choose a future time during opening hours.')
    const total=facility.hourly_rate*100*input.duration/60
    if (input.total_paise!==total||input.cancellation_minutes!==facility.cancellation_minutes) fail(409,'The price or cancellation policy changed. Review the latest details.')
    let userId=null
    if (!staff||input.player_email) {
      const user=await first(tx,`SELECT p.id FROM profiles p JOIN user_roles role ON role.user_id=p.id
        WHERE ${staff?'p.email=$1':'p.id=$1'} AND role.role='user' AND p.onboarded
        AND NOT p.suspended AND p.deactivated_at IS NULL FOR SHARE OF p,role`,[staff?input.player_email:actor])
      if (!user) fail(staff?400:403,staff?'Use the email of an eligible SlotIn player or record a guest reservation.':'Complete your profile before booking.')
      userId=user.id
    }
    if (staff&&!userId&&!input.offline_name) fail(400,'Enter a guest name or a SlotIn player email.')
    await assertFree(tx,facility.id,start,end)
    const inserted=await first(tx,`INSERT INTO booking_reservations
      (id,facility_id,user_id,created_by,offline_name,source,starts_at,ends_at,total_paise,cancellation_minutes,payment_status)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 WHERE $7::timestamptz>statement_timestamp()
      ON CONFLICT(id) DO NOTHING RETURNING id`,
    [input.id,facility.id,userId,actor,userId?null:input.offline_name??null,staff?'offline':'player',start,end,total,facility.cancellation_minutes,total?'unpaid':'not_required'])
    if (!inserted) fail(409,'This time or booking reference is no longer available.')
    await notify(tx,userId,'Booking confirmed',facility.name+' · Reference '+input.id,'/booking/mine','booking-confirmed:'+input.id)
    if (staff) await audit(tx,actor,input.id,'Recorded an offline reservation for '+facility.name)
    await publish(tx)
    return {id:inserted.id,replayed:false}
  })
}

async function cancel(db,actor,id,reason,staff=false) {
  return db.transaction(async tx=>{
    const booking=await first(tx,`SELECT r.facility_id FROM booking_reservations r WHERE r.id=$1 AND ($2::boolean OR r.user_id=$3)`,[id,staff,actor])
    if (!booking) fail(404,'Booking not found.')
    const {facility}=await lockFacility(tx,booking.facility_id)
    const current=await first(tx,'SELECT cancelled_at FROM booking_reservations WHERE id=$1',[id])
    if (current.cancelled_at) return
    const updated=await first(tx,`UPDATE booking_reservations SET cancelled_at=statement_timestamp(),cancelled_by=$2,cancellation_reason=$3
      WHERE id=$1 AND ($4::boolean OR user_id=$2) AND ends_at>statement_timestamp() AND
        ($4::boolean OR (starts_at>statement_timestamp() AND starts_at-cancellation_minutes*interval '1 minute'>=statement_timestamp()))
      RETURNING user_id`,[id,actor,reason,staff])
    if (!updated) fail(409,staff?'This booking has already ended.':'The cancellation window has closed.')
    await notify(tx,updated.user_id,'Booking cancelled',facility.name+' · '+reason,'/booking/mine','booking-cancelled:'+id)
    if (staff) await audit(tx,actor,id,'Cancelled booking: '+reason)
    await publish(tx)
  })
}

export function bookingRoutes(db) {
  const router=Router()
  const user=requireUser(db)
  router.get('/facilities',async (req,res)=>{
    const filters=browseInput.parse(req.query)
    const date=bookingDay(filters.date)
    const [facilities,types]=await Promise.all([
      getAvailability(db,date,filters),
      rows(db,`SELECT DISTINCT f.facility_type FROM booking_facilities f JOIN venues v ON v.id=f.venue_id
        JOIN cities c ON c.id=v.city_id WHERE ${visible} ORDER BY 1`)
    ])
    res.json({date,types:types.map(item=>item.facility_type),facilities:facilities.map(({availability,...facility})=>facility)})
  })
  router.get('/facilities/:id',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const date=bookingDay(day.optional().parse(req.query.date))
    const [facility]=await getAvailability(db,date,{},id)
    if (!facility) fail(404,'This facility is unavailable for online booking.')
    res.json({date,facility})
  })
  router.get('/mine',user,async (req,res)=>{
    res.json(await rows(db,bookingFields+' WHERE r.user_id=$1 ORDER BY r.starts_at DESC',[req.user.id]))
  })
  router.post('/reservations',user,async (req,res)=>{
    if (req.user.role!=='user') fail(403,'Use a player account to book.')
    const result=await reserve(db,req.user.id,reservation.parse(req.body))
    res.status(result.replayed?200:201).json(result)
  })
  router.post('/reservations/:id/cancel',user,async (req,res)=>{
    await cancel(db,req.user.id,uuid.parse(req.params.id),'Cancelled by the player.')
    res.json({ok:true})
  })
  return router
}

export function adminBookingRoutes(db) {
  const router=Router()
  router.use(requireUser(db,true),(req,_res,next)=>{
    if (req.user.role!=='super_admin') fail(403,'Your admin role cannot manage bookings.')
    next()
  })
  router.get('/setup',async (_req,res)=>{
    const [venues,facilities]=await Promise.all([
      rows(db,'SELECT id,name,city_id,active,booking_enabled,contact_phone FROM venues ORDER BY name'),
      rows(db,`SELECT listing.*,COALESCE((SELECT jsonb_agg(s ORDER BY s.weekday) FROM
        (SELECT weekday,opens_minute,closes_minute FROM booking_schedules WHERE facility_id=listing.id) s),'[]') AS schedule
        FROM (${facilityFields}) listing ORDER BY venue_name,name`)
    ])
    res.json({venues,facilities})
  })
  router.put('/venues/:id',async (req,res)=>{
    const id=key.parse(req.params.id)
    const input=z.strictObject({enabled:z.boolean(),phone:text(20).regex(/^(?:|\+?[0-9 ()-]*[0-9][0-9 ()-]*)$/)}).parse(req.body)
    await db.transaction(async tx=>{
      if (!await first(tx,'UPDATE venues SET booking_enabled=$2,contact_phone=$3 WHERE id=$1 RETURNING id',[id,input.enabled,input.phone||null])) fail(404,'Venue not found.')
      await audit(tx,req.user.id,id,input.enabled?'Enabled venue booking':'Disabled venue booking')
      await tx.query("SELECT pg_notify('slotin_changes','catalog')")
      await publish(tx)
    })
    res.json({ok:true})
  })
  router.put('/venues/:venue/facilities/:id',async (req,res)=>{
    const venueId=key.parse(req.params.venue)
    const id=uuid.parse(req.params.id)
    const input=facilityInput.parse(req.body)
    if (new Set(input.schedule.map(item=>item.weekday)).size!==input.schedule.length||
      input.schedule.some(item=>item.opens_minute>=item.closes_minute)) fail(400,'Set one valid opening range per weekday.')
    if (input.active&&!input.schedule.length) fail(400,'Set opening hours before making the facility active.')
    await db.transaction(async tx=>{
      if (!await first(tx,'SELECT id FROM venues WHERE id=$1 FOR SHARE',[venueId])) fail(404,'Venue not found.')
      const photo=input.photo&&await storeListingImage(tx,input.photo)
      const saved=await first(tx,`INSERT INTO booking_facilities(id,venue_id,name,facility_type,photo,hourly_rate,cancellation_minutes,active)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET name=excluded.name,
        facility_type=excluded.facility_type,photo=excluded.photo,hourly_rate=excluded.hourly_rate,
        cancellation_minutes=excluded.cancellation_minutes,active=excluded.active
        WHERE booking_facilities.venue_id=excluded.venue_id RETURNING id`,
      [id,venueId,input.name,input.facility_type,photo,input.hourly_rate,input.cancellation_minutes,input.active])
      if (!saved) fail(404,'Facility not found at this venue.')
      await tx.query('DELETE FROM booking_facility_sports WHERE facility_id=$1',[id])
      for (const sport of new Set(input.sports)) await tx.query('INSERT INTO booking_facility_sports VALUES($1,$2)',[id,sport])
      await tx.query('DELETE FROM booking_schedules WHERE facility_id=$1',[id])
      for (const item of input.schedule) await tx.query('INSERT INTO booking_schedules VALUES($1,$2,$3,$4)',[id,item.weekday,item.opens_minute,item.closes_minute])
      await audit(tx,req.user.id,id,'Saved facility '+input.name)
      await tx.query("SELECT pg_notify('slotin_changes','catalog')")
      await publish(tx)
    })
    res.json({id})
  })
  router.get('/facilities/:id/blocks',async (req,res)=>{
    res.json(await rows(db,'SELECT * FROM booking_blocks WHERE facility_id=$1 AND ends_at>now() ORDER BY starts_at',[uuid.parse(req.params.id)]))
  })
  router.post('/facilities/:id/blocks',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const input=z.strictObject({...interval,reason:text(300,1)}).parse(req.body)
    const [start,end]=windowFor(input.date,input.start,input.duration)
    await db.transaction(async tx=>{
      await tx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
      await lockFacility(tx,id)
      if (start<=new Date()) fail(400,'Choose a future time to block.')
      await assertFree(tx,id,start,end)
      const block=await first(tx,'INSERT INTO booking_blocks(facility_id,starts_at,ends_at,reason) VALUES($1,$2,$3,$4) RETURNING id',[id,start,end,input.reason])
      await audit(tx,req.user.id,block.id,'Blocked facility time: '+input.reason)
      await publish(tx)
    })
    res.status(201).json({ok:true})
  })
  router.delete('/facilities/:id/blocks/:block',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const block=uuid.parse(req.params.block)
    await db.transaction(async tx=>{
      await lockFacility(tx,id)
      if (!await first(tx,'DELETE FROM booking_blocks WHERE facility_id=$1 AND id=$2 RETURNING id',[id,block])) fail(404,'Blocked time not found.')
      await audit(tx,req.user.id,block,'Removed a facility block')
      await publish(tx)
    })
    res.json({ok:true})
  })
  router.get('/',async (req,res)=>{
    const filter=z.object({venue:key.optional(),facility:uuid.optional(),date:day.optional(),
      status:z.enum(['upcoming','completed','cancelled']).optional(),q:text(200).optional(),page:z.coerce.number().int().min(1).max(10000).default(1)}).parse(req.query)
    const start=filter.date?midnight(filter.date):null
    const query=bookingFields.replace('SELECT r.id','SELECT COALESCE(p.name,r.offline_name) AS player_name,p.email AS player_email,r.id')
    const results=await rows(db,query+` LEFT JOIN profiles p ON p.id=r.user_id
      WHERE ($1::text IS NULL OR f.venue_id=$1) AND ($2::uuid IS NULL OR r.facility_id=$2)
      AND ($3::timestamptz IS NULL OR (r.starts_at>=$3 AND r.starts_at<$3+interval '24 hours'))
      AND ($4::text IS NULL OR (${timeStatus})=$4) AND ($5::text IS NULL OR position(lower($5) IN
        lower(concat_ws(' ',r.id,p.name,p.email,r.offline_name,f.name,v.name)))>0)
      ORDER BY r.starts_at DESC,r.id LIMIT 51 OFFSET $6`,
    [filter.venue??null,filter.facility??null,start,filter.status??null,filter.q??null,(filter.page-1)*50])
    res.json({bookings:results.slice(0,50),more:results.length>50})
  })
  router.post('/reservations',async (req,res)=>{
    const result=await reserve(db,req.user.id,offline.parse(req.body),true)
    res.status(result.replayed?200:201).json(result)
  })
  router.post('/reservations/:id/cancel',async (req,res)=>{
    await cancel(db,req.user.id,uuid.parse(req.params.id),text(300,1).parse(req.body?.reason),true)
    res.json({ok:true})
  })
  router.put('/reservations/:id/payment',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const status=z.enum(['paid','unpaid']).parse(req.body?.status)
    await db.transaction(async tx=>{
      const payment=await first(tx,'SELECT payment_status FROM booking_reservations WHERE id=$1 FOR UPDATE',[id])
      if (!payment) fail(404,'Booking not found.')
      if (payment.payment_status==='not_required') fail(409,'This booking has no payment due.')
      if (payment.payment_status===status) return
      await tx.query('UPDATE booking_reservations SET payment_status=$2 WHERE id=$1',[id,status])
      await audit(tx,req.user.id,id,'Marked venue payment '+status)
      await publish(tx)
    })
    res.json({ok:true})
  })
  return router
}
