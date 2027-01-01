import { Router } from 'express'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { digest, getSession } from './auth.mjs'
import { email, fail, notify, picture, requireUser, text, uuid } from './http.mjs'
import { cleanPicture } from './media.mjs'
import { queueSupportEmail } from './email.mjs'

const categories = ['General Enquiry','Account Issues','Technical Support','Match Related Issues','Venue Related Issues',
  'Report a Problem','Feedback and Suggestions','Venue Partnership','Privacy Request','Other']
const statuses = ['New','Open','In Progress','Resolved','Closed']
const priorities = ['Low','Normal','High','Urgent']
const feedbackAreas=['Match discovery','Hosting','Venues and maps','Account and settings','Other']
const singleLine = (max,min) => text(max,min).regex(/^[^\p{Cc}]+$/u,'Enter a single line of text.')

export function contactRoutes(db,emailService) {
  const router = Router()
  const attempts = new Map()
  router.get('/mine',requireUser(db),async (req,res)=>{
    const items=await rows(db,`SELECT s.id,s.ticket_number,s.subject,s.category,s.message,s.created_at,
      CASE WHEN s.status='New' THEN 'Open' ELSE s.status END AS status,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'message',r.message,'created_at',r.created_at)
        ORDER BY r.created_at,r.id) FROM support_replies r WHERE r.ticket_id=s.id),'[]') AS replies
      FROM support_requests s WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 100`,[req.user.id])
    res.json(items)
  })
  router.post('/',async (req,res)=>{
    const now=Date.now()
    const ip=req.ip
    if (attempts.size>=5000) for (const [key,item] of attempts) if (item.until<=now) attempts.delete(key)
    const attempt=attempts.get(ip)
    if (attempt?.until>now) {
      if (++attempt.count>10) fail(429,'Too many requests. Please try again later.')
    } else {
      if (!attempt && attempts.size>=5000) fail(429,'Please try again later.')
      attempts.set(ip,{count:1,until:now+10*60000})
    }
    const input=z.strictObject({full_name:singleLine(80,2),email,subject:singleLine(120,3),category:z.enum(categories),
      message:text(2000,10),privacy:z.literal(true),website:z.string().max(0).optional(),screenshot:picture.optional(),
      rating:z.number().int().min(1).max(5).optional(),feedbackArea:z.enum(feedbackAreas).optional()}).parse(req.body)
    const user=await getSession(db,req)
    if ((input.screenshot||input.rating!==undefined||input.feedbackArea)&&!user) fail(401,'Sign in to attach a screenshot or submit a rating.')
    if ((input.rating!==undefined||input.feedbackArea)&&input.category!=='Feedback and Suggestions') fail(400,'Choose the feedback category to submit a rating.')
    const screenshot=input.screenshot?await cleanPicture(input.screenshot):null
    const message=[input.feedbackArea&&`Feedback area: ${input.feedbackArea}`,
      input.rating!==undefined&&`Rating: ${input.rating}/5`,input.message].filter(Boolean).join('\n\n')
    const ticket=await db.transaction(async tx=>{
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['support:'+digest(input.email)])
      const duplicate=await first(tx,`SELECT ticket_number FROM support_requests WHERE email=$1 AND category=$2
        AND subject=$3 AND message=$4 AND full_name=$5 AND user_id IS NOT DISTINCT FROM $6::uuid
        AND screenshot IS NOT DISTINCT FROM $7 AND created_at>now()-interval '30 minutes'`,[input.email,input.category,input.subject,message,input.full_name,user?.id??null,screenshot])
      if (duplicate) return duplicate
      const recent=await first(tx,`SELECT count(*)::int AS count FROM support_requests WHERE email=$1 AND created_at>now()-interval '1 hour'`,[input.email])
      if (recent.count>=3) fail(429,'Too many requests from this address. Please try again later.')
      const item=await first(tx,`INSERT INTO support_requests(user_id,full_name,email,category,subject,message,screenshot)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,ticket_number`,[user?.id??null,input.full_name,input.email,input.category,input.subject,message,screenshot])
      if (emailService) {
        await queueSupportEmail(tx,item.id,'support_received','received')
        await queueSupportEmail(tx,item.id,'support_ack','acknowledgement')
      }
      return item
    })
    res.status(202).json({ticket:ticket.ticket_number})
  })
  return router
}

export function adminSupportRoutes(db,emailService) {
  const router=Router()
  router.use(requireUser(db,true),(req,_res,next)=>{
    if (!['super_admin','support'].includes(req.user.role)) fail(403,'Your admin role cannot access support enquiries.')
    next()
  })
  const counts=`SELECT count(*)::int AS total,count(*) FILTER (WHERE status='New')::int AS new,
    count(*) FILTER (WHERE status='In Progress')::int AS progress,count(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS resolved FROM support_requests`
  router.get('/count',async (_req,res)=>res.json({unread:(await first(db,counts)).new}))
  router.get('/',async (req,res)=>{
    const filter=z.object({q:text(150).default(''),status:z.enum(statuses).optional(),category:z.enum(categories).optional(),
      from:z.iso.date().optional(),to:z.iso.date().optional(),page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(req.query)
    if (filter.from && filter.to && filter.from>filter.to) fail(400,'Choose a valid date range.')
    const items=await rows(db,`SELECT id,ticket_number,full_name,email,category,subject,created_at,status,priority FROM support_requests
      WHERE ($1='' OR strpos(lower(concat_ws(' ',ticket_number,full_name,email,subject)),lower($1))>0)
        AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR category=$3)
        AND ($4::date IS NULL OR (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $4)
        AND ($5::date IS NULL OR (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $5)
      ORDER BY created_at DESC,id LIMIT 51 OFFSET $6`,[filter.q,filter.status??null,filter.category??null,filter.from??null,filter.to??null,(filter.page-1)*50])
    res.json({items:items.slice(0,50),more:items.length>50,summary:await first(db,counts)})
  })
  router.get('/:id',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const item=await first(db,'SELECT * FROM support_requests WHERE id=$1',[id])
    if (!item) fail(404,'Support ticket not found.')
    const replies=await rows(db,`SELECT r.*,p.name AS sender,e.status AS delivery FROM support_replies r
      LEFT JOIN profiles p ON p.id=r.sender_id LEFT JOIN email_outbox e ON e.support_ticket_id=r.ticket_id
      AND e.kind='support_reply' AND e.event_key=r.id::text WHERE r.ticket_id=$1 ORDER BY r.created_at,r.id`,[id])
    const delivery=await rows(db,`SELECT kind,status FROM email_outbox WHERE support_ticket_id=$1 AND kind<>'support_reply' ORDER BY kind`,[id])
    res.json({item,replies,delivery})
  })
  router.patch('/:id',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const input=z.strictObject({status:z.enum(statuses).optional(),priority:z.enum(priorities).optional(),assignToMe:z.literal(true).optional(),read:z.literal(true).optional()}).parse(req.body)
    if (input.read) {
      await db.query("UPDATE support_requests SET status='Open',updated_at=now() WHERE id=$1 AND status='New'",[id])
      return res.json({ok:true})
    }
    const updated=await first(db,`UPDATE support_requests SET status=coalesce($2,status),priority=coalesce($3,priority),
      assigned_to=coalesce($4,assigned_to),updated_at=now(),resolved_at=CASE WHEN $2='Resolved' THEN coalesce(resolved_at,now())
      WHEN $2 IN ('New','Open','In Progress') THEN NULL ELSE resolved_at END WHERE id=$1 RETURNING id`,[id,input.status??null,input.priority??null,input.assignToMe?req.user.id:null])
    if (!updated) fail(404,'Support ticket not found.')
    res.json({ok:true})
  })
  router.post('/:id/replies',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const input=z.strictObject({id:uuid,message:text(4000,2)}).parse(req.body)
    await db.transaction(async tx=>{
      const ticket=await first(tx,'SELECT status,user_id,ticket_number FROM support_requests WHERE id=$1 FOR UPDATE',[id])
      if (!ticket) fail(404,'Support ticket not found.')
      const existing=await first(tx,'SELECT ticket_id,sender_id,message FROM support_replies WHERE id=$1',[input.id])
      if (existing?.ticket_id===id && existing.sender_id===req.user.id && existing.message===input.message) return
      if (ticket.status==='Closed') fail(409,'Reopen this ticket before replying.')
      await tx.query('INSERT INTO support_replies(id,ticket_id,sender_id,message) VALUES($1,$2,$3,$4)',[input.id,id,req.user.id,input.message])
      if (emailService) await queueSupportEmail(tx,id,'support_reply',input.id)
      else await notify(tx,ticket.user_id,'Support replied','Enquiry '+ticket.ticket_number,'/settings/help#tickets','support-reply:'+input.id)
      await tx.query(`UPDATE support_requests SET updated_at=now(),status=CASE WHEN status='New' THEN 'Open' ELSE status END WHERE id=$1`,[id])
    })
    res.status(202).json({status:emailService?'pending':'saved'})
  })
  return router
}
