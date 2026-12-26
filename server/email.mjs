import nodemailer from 'nodemailer'
import { z } from 'zod'
import { first, rows } from './db.mjs'
import { renderEmail } from './email-templates.mjs'
import { deliverAfter, notificationEnabled, notificationPolicy } from './settings-policy.mjs'

export async function supportEmail(db) {
  if (process.env.SUPPORT_EMAIL) {
    if (!z.email().safeParse(process.env.SUPPORT_EMAIL).success) throw new Error('Set SUPPORT_EMAIL to a valid mailbox.')
    return process.env.SUPPORT_EMAIL
  }
  const configured=await first(db,"SELECT value FROM platform_settings WHERE key='support_email'")
  return configured?.value && configured.value!=='support@slotin.example' ? configured.value : 'supportstolin@gmail.com'
}

export async function queueSupportEmail(tx,ticketId,kind,eventKey) {
  await tx.query(`INSERT INTO email_outbox(support_ticket_id,kind,event_key) VALUES($1,$2,$3)
    ON CONFLICT(support_ticket_id,kind,event_key) DO NOTHING`,[ticketId,kind,eventKey])
}

export function mailercloudTransport(env) {
  const host = env.SMTP_HOST || 'smtp-prod.mailrcld.com'
  const port = Number(env.SMTP_PORT || 587)
  const { SMTP_USER: user, SMTP_PASS: pass, SMTP_FROM_EMAIL: address } = env
  const name = env.SMTP_FROM_NAME || 'SlotIn'
  if (!user || !pass || !z.email().safeParse(address).success || /[\r\n]/.test(name)) {
    throw new Error('Set SMTP_USER, SMTP_PASS and a valid SMTP_FROM_EMAIL and SMTP_FROM_NAME.')
  }
  if (port !== 587) throw new Error('SlotIn SMTP requires port 587 with STARTTLS.')
  return {
    from: { name, address },
    transport: nodemailer.createTransport({
      host, port, secure: false, requireTLS: true, tls: { minVersion: 'TLSv1.2' }, auth: { user, pass },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      disableFileAccess: true, disableUrlAccess: true
    })
  }
}

export function createEmailService(db, { origin, from, transport }) {
  async function queue(tx, userId, kind, eventKey, data = {}) {
    if (!userId) return
    const policy=await notificationPolicy(tx,userId)
    if (!notificationEnabled(policy,'email',kind,data.minutes)) return
    return first(tx, `INSERT INTO email_outbox(user_id,kind,event_key,data,available_at)
      VALUES($1,$2,$3,$4,COALESCE($5,now())) ON CONFLICT(user_id,kind,event_key) DO NOTHING RETURNING id`,
    [userId, kind, eventKey, JSON.stringify(data),deliverAfter(policy,kind,new Date())])
  }

  function match(tx, userId, kind, item, eventKey = item.id, reason) {
    return queue(tx, userId, kind, eventKey, { id: item.id, title: item.title, startsAt: item.starts_at, reason })
  }

  async function cancel(tx, item, includeHost = true) {
    const recipients = await rows(tx, `SELECT user_id FROM (
      SELECT user_id FROM match_participants WHERE match_id=$1 AND status='confirmed'
      UNION SELECT user_id FROM match_waitlists WHERE match_id=$1
      UNION SELECT $2::uuid WHERE $2::uuid IS NOT NULL AND $3::boolean
    ) recipients WHERE $3::boolean OR user_id IS DISTINCT FROM $2::uuid`, [item.id, item.host_id, includeHost])
    for (const recipient of recipients) await match(tx, recipient.user_id, 'match_cancelled', item)
  }

  async function latestTest(tx, userId) {
    return first(tx, `SELECT status,created_at FROM email_outbox WHERE user_id=$1 AND kind='admin_test'
      ORDER BY created_at DESC LIMIT 1`, [userId])
  }

  async function finish(job, status, code = null) {
    await db.query(`UPDATE email_outbox SET status=$2,error_code=$3,updated_at=now(),
      available_at=CASE WHEN $2='pending' THEN now()+$4::int*interval '1 minute' ELSE available_at END,
      data=CASE WHEN $2='pending' THEN data ELSE '{}'::jsonb END WHERE id=$1 AND status='sending'`,
    [job.id, status, code, 2 ** job.attempts])
    if (status==='failed'||status==='uncertain'||status==='pending') {
      console.warn('SlotIn email', { id: job.id, kind: job.kind, status, attempt: job.attempts, code })
    }
  }

  async function deliver(job) {
    if (job.user_id) {
      const policy=await notificationPolicy(db,job.user_id)
      if (!notificationEnabled(policy,'email',job.kind,job.data.minutes)) return finish(job,'skipped','recipient_preferences')
      const after=deliverAfter(policy,job.kind,new Date())
      if (after) {
        await db.query("UPDATE email_outbox SET status='pending',available_at=$2,attempts=attempts-1,updated_at=now() WHERE id=$1",[job.id,after])
        return
      }
    }
    const ticket = job.support_ticket_id && await first(db,`SELECT s.*,r.message AS reply FROM support_requests s
      LEFT JOIN support_replies r ON r.ticket_id=s.id AND r.id::text=$2 WHERE s.id=$1`,[job.support_ticket_id,job.event_key])
    const support = ticket && await supportEmail(db)
    const recipient = job.support_ticket_id ? ticket && {
      name:job.kind==='support_received'?'SlotIn support':ticket.full_name,
      email:job.kind==='support_received'?support:ticket.email
    } : await first(db, `SELECT p.name,p.email FROM profiles p JOIN user_roles r ON r.user_id=p.id
      WHERE p.id=$1 AND p.verified AND NOT p.suspended AND p.deactivated_at IS NULL AND ($2<>'admin_test' OR r.role='super_admin')`,
    [job.user_id, job.kind])
    if (!recipient) return finish(job, 'skipped', 'recipient_ineligible')
    if (job.kind === 'reminder') {
      const active = await first(db, `SELECT 1 FROM matches m WHERE m.id=$1 AND m.status='approved' AND m.published_at IS NOT NULL
        AND date_trunc('milliseconds',m.starts_at)=$3::timestamptz AND m.starts_at>now()
        AND (m.host_id=$2 OR EXISTS (SELECT 1 FROM match_participants p WHERE p.match_id=m.id AND p.user_id=$2 AND p.status='confirmed'))`,
      [job.data.id, job.user_id, job.data.startsAt])
      if (!active) return finish(job, 'skipped', 'reminder_obsolete')
    }
    let message
    try {
      message = renderEmail(job.kind, { origin, name: recipient.name, data: ticket || job.data })
    } catch {
      return finish(job, 'failed', 'template_error')
    }
    try {
      const result = await transport.sendMail({
        ...message, from, to: { address: job.kind==='email_changed'?job.data.previousAddress:recipient.email },
        ...(ticket && {replyTo:{address:job.kind==='support_received'?ticket.email:support}}),
        messageId: `<${job.id}@${from.address.split('@').at(-1)}>`,
        headers: { 'mld-track-campaign-type': 'TRANSACTIONAL', 'mld-track-opens': 'false', 'mld-track-clicks': 'false' }
      })
      if (!result.accepted?.length) return finish(job, 'failed', 'no_recipient_accepted')
    } catch (error) {
      const response = Number(error.responseCode)
      const code = /^[A-Z0-9_]{1,24}$/.test(error.code ?? '') ? error.code : 'SMTP_ERROR'
      const temporary = response >= 400 && response < 500
      const definite = temporary || (response >= 500 && response < 600) || ['EAUTH','EENVELOPE','ETLS','EDNS'].includes(code)
      // A dropped connection can mean the relay accepted DATA but its reply was lost.
      return finish(job, temporary && job.attempts < 3 ? 'pending' : definite ? 'failed' : 'uncertain',
        Number.isInteger(response) ? `${code}_${response}` : code)
    }
    await finish(job, 'sent')
  }

  async function drain(signal) {
    const expired = await rows(db, `UPDATE email_outbox SET status='uncertain',error_code='worker_interrupted',data='{}',updated_at=now()
      WHERE status='sending' AND updated_at<now()-interval '15 minutes' RETURNING id,kind`)
    for (const job of expired) console.warn('SlotIn email', { ...job, status: 'uncertain', code: 'worker_interrupted' })
    for (let i = 0; i < 25 && !signal?.aborted; i++) {
      const job = await first(db, `UPDATE email_outbox SET status='sending', attempts=attempts+1, updated_at=now()
        WHERE id=(SELECT id FROM email_outbox WHERE status='pending' AND available_at<=now()
          ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,user_id,kind,data,attempts,support_ticket_id,event_key`)
      if (!job) return
      await deliver(job)
    }
  }

  async function verifyAddress(address,path) {
    const message=renderEmail('verify_address',{origin,name:'there',data:{path}})
    const result=await transport.sendMail({...message,from,to:{address},
      headers:{'mld-track-campaign-type':'TRANSACTIONAL','mld-track-opens':'false','mld-track-clicks':'false'}})
    if (!result.accepted?.length) throw new Error('Email rejected by relay.')
  }
  return { queue, match, cancel, latestTest, drain, verifyAddress }
}
