import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { checkPassword, clearSession, digest, sessionHash, token } from './auth.mjs'
import { first, rows } from './db.mjs'
import { email, fail, key, limitReauthentication, picture, requireUser, text, uuid } from './http.mjs'
import { cleanPicture } from './media.mjs'
import defaults from './settings-defaults.json' with {type:'json'}
import { avatarVisible, identityVisible, mergePreferences } from './settings-policy.mjs'

const bool=z.boolean()
const choice=(...values)=>z.enum(values)
const day=z.number().int().min(1).max(7)
const minutes=z.union([15,30,60,120,1440].map(value=>z.literal(value)))
const days=z.array(day).max(7).transform(values=>[...new Set(values)])
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const timezone=z.string().max(80).refine(value=>{
  try { new Intl.DateTimeFormat('en',{timeZone:value}); return true } catch { return false }
},'Choose a valid timezone.')
const standard=z.object({city_id:key,locality:text(100)})
const currentPassword=z.string().min(1).max(128)
const preferenceFields={
  general:{language:z.literal('en'),clock:choice('12','24'),date:choice('text','dmy','iso'),automaticTimezone:bool,
    homepage:choice('/home','/explore','/my-matches','/venues'),matchView:choice('grid','list'),compact:bool,countdown:bool,recommendations:bool},
  privacy:{visibility:choice('everyone','participants','private'),avatar:bool,city:bool,sports:bool,skill:bool,history:bool,
    hosted:bool,statistics:bool,online:bool,personalized:bool,location:bool},
  notifications:{...Object.fromEntries(Object.entries(defaults.notifications).filter(([,value])=>typeof value==='boolean').map(([name])=>[name,bool])),
    reminders:z.array(minutes).max(5).transform(values=>[...new Set(values)]),start:time,end:time,days,timezone},
  sports:{days,times:z.array(choice('Early Morning','Morning','Afternoon','Evening','Night')).max(5),
    price:choice('free','paid','both'),maxCost:z.number().int().min(0).max(100000).nullable(),style:choice('any','casual','competitive'),
    beginner:bool,newcomer:bool,pools:bool},
  location:{radius:z.union([2,5,10,20,50].map(value=>z.literal(value))),view:choice('map','list'),mapTheme:choice('website','light')},
  accessibility:{size:choice('small','default','large','extra'),...Object.fromEntries(
    Object.keys(defaults.accessibility).filter(name=>name!=='size').map(name=>[name,bool]))}
}

async function setPreferences(tx,id,section,patch) {
  await tx.query(`INSERT INTO user_settings(user_id,preferences) VALUES($1,jsonb_build_object($2::text,$3::jsonb))
    ON CONFLICT(user_id) DO UPDATE SET preferences=jsonb_set(user_settings.preferences,ARRAY[$2::text],
      COALESCE(user_settings.preferences->$2,'{}'::jsonb)||$3::jsonb)`,[id,section,JSON.stringify(patch)])
}

async function checkCity(db,input) {
  if (!await first(db,"SELECT 1 FROM cities WHERE id=$1 AND active AND ($2='' OR $2=ANY(localities))",[input.city_id,input.locality])) {
    fail(400,'Choose a locality in your selected city.')
  }
}

async function accountPassword(db,id,password) {
  const account=await first(db,'SELECT id,email,password_hash,verified FROM profiles WHERE id=$1 FOR UPDATE',[id])
  if (!await checkPassword(password,account?.password_hash)) fail(400,'Current password is incorrect.')
  return account
}

export function settingsRoutes(db,{secure,emailService,supabaseAuth}={}) {
  const router=Router()

  router.post('/email/confirm',async (req,res)=>{
    const value=z.strictObject({token:z.string().regex(/^[\w-]{43}$/)}).parse(req.body).token
    await db.transaction(async tx=>{
      const hash=digest(value)
      const pending=await first(tx,'SELECT user_id FROM pending_email_changes WHERE token_hash=$1 AND expires_at>now()',[hash])
      if (!pending) fail(400,'This email change link has expired or was already used.')
      const account=await first(tx,'SELECT id,email FROM profiles WHERE id=$1 AND NOT suspended AND deactivated_at IS NULL FOR UPDATE',[pending.user_id])
      const change=await first(tx,'SELECT email FROM pending_email_changes WHERE user_id=$1 AND token_hash=$2 AND expires_at>now() FOR UPDATE',[pending.user_id,hash])
      if (!account||!change) fail(400,'This email change link has expired or was already used.')
      await tx.query('UPDATE profiles SET email=$2,verified=true,updated_at=now() WHERE id=$1',[account.id,change.email])
      await supabaseAuth?.changeEmail(account,change.email)
      await tx.query('DELETE FROM pending_email_changes WHERE user_id=$1',[account.id])
      await tx.query('DELETE FROM auth_tokens WHERE user_id=$1',[account.id])
      await tx.query('DELETE FROM auth_email_requests WHERE user_id=$1',[account.id])
      await tx.query('DELETE FROM sessions WHERE user_id=$1',[account.id])
      await emailService?.queue(tx,account.id,'email_changed',randomUUID(),{previousAddress:account.email})
    })
    await clearSession(db,req,res,false,secure)
    res.json({ok:true})
  })

  router.use(requireUser(db))
  router.get('/',async (req,res)=>{
    const id=req.user.id
    const [profile,legacy,pending]=await Promise.all([
      first(db,`SELECT p.username,p.phone,p.password_hash IS NOT NULL AS has_password,
        EXISTS(SELECT 1 FROM oauth_identities WHERE user_id=p.id AND provider='google') AS google_linked FROM profiles p WHERE id=$1`,[id]),
      first(db,'SELECT notifications FROM user_preferences WHERE user_id=$1',[id]),
      first(db,'SELECT email FROM pending_email_changes WHERE user_id=$1 AND expires_at>now()',[id])
    ])
    const stored=req.user.settings
    const preferences=mergePreferences(stored)
    preferences.privacy.visibility=stored.privacy?.visibility??(req.user.public_profile?'everyone':'private')
    preferences.notifications.app=legacy?.notifications??true
    res.json({preferences,profile,pendingEmail:pending?.email??null,emailConfigured:Boolean(emailService?.verifyAddress)})
  })

  router.patch('/preferences/:section',async (req,res)=>{
    const section=z.enum(Object.keys(preferenceFields)).parse(req.params.section)
    const patch=z.strictObject(preferenceFields[section]).partial().parse(req.body)
    await db.transaction(async tx=>{
      // Keep the legacy profile and notification controls consistent.
      await tx.query('SELECT id FROM profiles WHERE id=$1 FOR UPDATE',[req.user.id])
      if (section==='privacy'&&patch.visibility) {
        await tx.query('UPDATE profiles SET public_profile=$2 WHERE id=$1',[req.user.id,patch.visibility==='everyone'])
      }
      if (section==='notifications'&&patch.app!==undefined) {
        await tx.query(`INSERT INTO user_preferences(user_id,notifications) VALUES($1,$2)
          ON CONFLICT(user_id) DO UPDATE SET notifications=excluded.notifications`,[req.user.id,patch.app])
      }
      await setPreferences(tx,req.user.id,section,patch)
    })
    res.json({ok:true})
  })

  router.put('/profile',async (req,res)=>{
    const input=standard.extend({
      name:text(80,2),full_name:text(80,2),username:z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/).nullable(),
      phone:text(20).regex(/^[+0-9 ()-]*$/),bio:text(400),avatar:picture.nullable()
    }).strict().parse(req.body)
    await checkCity(db,input)
    const avatar=input.avatar&&input.avatar!==req.user.avatar?await cleanPicture(input.avatar):input.avatar
    await db.transaction(async tx=>{
      const current=await first(tx,'SELECT city_id FROM profiles WHERE id=$1 FOR UPDATE',[req.user.id])
      await tx.query(`UPDATE profiles SET name=$2,full_name=$3,username=$4,phone=$5,bio=$6,avatar=$7,
        locality=$8,city_id=$9,updated_at=now() WHERE id=$1`,
      [req.user.id,input.name,input.full_name,input.username,input.phone||null,input.bio,avatar,input.locality,input.city_id])
      if (current.city_id!==input.city_id) await tx.query("UPDATE user_preferences SET preferred_localities='{}' WHERE user_id=$1",[req.user.id])
    })
    res.json({ok:true})
  })

  router.put('/sports',async (req,res)=>{
    const input=z.strictObject({preferences:z.strictObject(preferenceFields.sports),newcomer:bool,
      sports:z.array(z.strictObject({sport_id:key,level:text(40,1)})).max(40)}).parse(req.body)
    const id=req.user.id
    await db.transaction(async tx=>{
      await tx.query('UPDATE profiles SET newcomer=$2 WHERE id=$1',[id,input.newcomer])
      const seen=new Set()
      for (const sport of input.sports) {
        if (seen.has(sport.sport_id)||!await first(tx,'SELECT 1 FROM sports_categories WHERE id=$1 AND active AND $2=ANY(levels)',[sport.sport_id,sport.level])) {
          fail(400,'Choose one available level for each active sport.')
        }
        seen.add(sport.sport_id)
      }
      await tx.query(`DELETE FROM user_sports WHERE user_id=$1 AND sport_id IN (SELECT id FROM sports_categories WHERE active)
        AND NOT(sport_id=ANY($2::text[]))`,[id,[...seen]])
      for (const sport of input.sports) await tx.query(`INSERT INTO user_sports(user_id,sport_id,level) VALUES($1,$2,$3)
        ON CONFLICT(user_id,sport_id) DO UPDATE SET level=excluded.level`,[id,sport.sport_id,sport.level])
      await setPreferences(tx,id,'sports',input.preferences)
    })
    res.json({ok:true})
  })

  router.put('/location',async (req,res)=>{
    const input=standard.extend({preferred:text(100),preferences:z.strictObject(preferenceFields.location)}).strict().parse(req.body)
    await checkCity(db,input)
    await checkCity(db,{...input,locality:input.preferred})
    await db.transaction(async tx=>{
      const current=await first(tx,`SELECT p.city_id,u.preferred_localities[1] AS preferred
        FROM profiles p LEFT JOIN user_preferences u ON u.user_id=p.id WHERE p.id=$1 FOR UPDATE OF p`,[req.user.id])
      await tx.query('UPDATE profiles SET city_id=$2,locality=$3 WHERE id=$1',[req.user.id,input.city_id,input.locality])
      if (current.city_id!==input.city_id||(current.preferred??'')!==input.preferred) {
        await tx.query(`INSERT INTO user_preferences(user_id,preferred_localities) VALUES($1,$2)
          ON CONFLICT(user_id) DO UPDATE SET preferred_localities=excluded.preferred_localities`,[req.user.id,input.preferred?[input.preferred]:[]])
      }
      await setPreferences(tx,req.user.id,'location',input.preferences)
    })
    res.json({ok:true})
  })

  router.get('/locations',async (req,res)=>{
    res.json(await rows(db,'SELECT id,city_id,locality,label FROM saved_locations WHERE user_id=$1 ORDER BY label,id',[req.user.id]))
  })
  router.post('/locations',async (req,res)=>{
    const input=standard.extend({label:text(60,1)}).strict().parse(req.body)
    await checkCity(db,input)
    await db.transaction(async tx=>{
      await tx.query('SELECT id FROM profiles WHERE id=$1 FOR UPDATE',[req.user.id])
      const {count}=await first(tx,'SELECT count(*)::int AS count FROM saved_locations WHERE user_id=$1',[req.user.id])
      if (count>=30&&!await first(tx,'SELECT 1 FROM saved_locations WHERE user_id=$1 AND city_id=$2 AND locality=$3',[req.user.id,input.city_id,input.locality])) {
        fail(409,'Remove a saved playing location before adding another.')
      }
      await tx.query(`INSERT INTO saved_locations(user_id,city_id,locality,label) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id,city_id,locality) DO UPDATE SET label=excluded.label`,[req.user.id,input.city_id,input.locality,input.label])
    })
    res.status(201).json({ok:true})
  })
  router.delete('/locations/:id',async (req,res)=>{
    await db.query('DELETE FROM saved_locations WHERE user_id=$1 AND id=$2',[req.user.id,uuid.parse(req.params.id)])
    res.json({ok:true})
  })

  router.post('/email',limitReauthentication,async (req,res)=>{
    const input=z.strictObject({email,password:currentPassword}).parse(req.body)
    if (!emailService?.verifyAddress) fail(503,'Email changes are temporarily unavailable.')
    const value=token()
    await db.transaction(async tx=>{
      const account=await accountPassword(tx,req.user.id,input.password)
      if (!account.verified) fail(403,'Verify your current email first.')
      if (await first(tx,'SELECT 1 FROM profiles WHERE email=$1',[input.email])) fail(409,'This email address is already in use.')
      const requested=await first(tx,`INSERT INTO pending_email_changes(user_id,email,token_hash,expires_at)
        VALUES($1,$2,$3,now()+interval '1 hour') ON CONFLICT(user_id) DO UPDATE SET
        email=excluded.email,token_hash=excluded.token_hash,expires_at=excluded.expires_at,requested_at=now()
        WHERE pending_email_changes.requested_at<=now()-interval '1 minute' RETURNING user_id`,[account.id,input.email,digest(value)])
      if (!requested) fail(429,'Wait one minute before requesting another email change.')
    })
    try { await emailService.verifyAddress(input.email,'/settings/confirm-email#token='+value) }
    catch {
      await db.query('DELETE FROM pending_email_changes WHERE user_id=$1 AND token_hash=$2',[req.user.id,digest(value)])
      fail(503,'The verification email could not be sent. Please try again.')
    }
    res.status(202).json({ok:true})
  })
  router.delete('/google',limitReauthentication,async (req,res)=>{
    const input=z.strictObject({password:currentPassword}).parse(req.body)
    await db.transaction(async tx=>{
      await accountPassword(tx,req.user.id,input.password)
      await tx.query("DELETE FROM oauth_identities WHERE user_id=$1 AND provider='google'",[req.user.id])
    })
    res.json({ok:true})
  })

  router.get('/sessions',async (req,res)=>{
    const id=req.user.id
    const [sessions,activity]=await Promise.all([
      rows(db,`SELECT device_id AS id,device,browser,last_active_at,(token_hash=$2) AS current FROM sessions
        WHERE user_id=$1 AND NOT admin AND revoked_at IS NULL AND expires_at>now() ORDER BY current DESC,last_active_at DESC NULLS LAST`,[id,sessionHash(req)]),
      rows(db,'SELECT id,device,browser,succeeded,created_at FROM login_activity WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',[id])
    ])
    res.json({sessions,activity})
  })
  router.delete('/sessions/:id',limitReauthentication,async (req,res)=>{
    const input=z.strictObject({password:currentPassword}).parse(req.body)
    const id=req.params.id==='others'?null:uuid.parse(req.params.id)
    await db.transaction(async tx=>{
      await accountPassword(tx,req.user.id,input.password)
      const revoked=await first(tx,`DELETE FROM sessions WHERE user_id=$1 AND NOT admin AND token_hash<>$2 AND ($3::uuid IS NULL OR device_id=$3)
        RETURNING device_id`,[req.user.id,sessionHash(req),id])
      if (id&&!revoked) fail(404,'This session is no longer available.')
    })
    res.json({ok:true})
  })
  router.get('/blocks',async (req,res)=>{
    res.json(await rows(db,`SELECT b.blocked_id,b.blocked_at,CASE WHEN ${identityVisible('p','s')} THEN p.name ELSE 'Player' END AS name,
      CASE WHEN ${identityVisible('p','s')} AND ${avatarVisible('s')} THEN p.avatar END AS avatar
      FROM blocked_users b JOIN profiles p ON p.id=b.blocked_id LEFT JOIN user_settings s ON s.user_id=p.id
      WHERE b.user_id=$1 ORDER BY b.blocked_at DESC NULLS LAST,b.blocked_id`,[req.user.id]))
  })

  router.get('/export',async (req,res)=>{
    const id=req.user.id
    const data=await db.transaction(async tx=>{
      const selections={
        profile:'SELECT id,email,name,full_name,username,phone,city_id,locality,bio,avatar,newcomer,public_profile,created_at FROM profiles WHERE id=$1',
        settings:'SELECT preferences FROM user_settings WHERE user_id=$1',
        preferences:'SELECT availability,notifications,preferred_localities FROM user_preferences WHERE user_id=$1',
        sports:'SELECT sport_id,level FROM user_sports WHERE user_id=$1',
        savedMatches:'SELECT match_id FROM saved_matches WHERE user_id=$1',
        favouriteVenues:'SELECT venue_id FROM favourite_venues WHERE user_id=$1',
        savedLocations:'SELECT city_id,locality,label FROM saved_locations WHERE user_id=$1',
        participation:'SELECT match_id,status,created_at FROM match_participants WHERE user_id=$1',
        hostedMatches:'SELECT id,title,sport_id,starts_at,ends_at,status FROM matches WHERE host_id=$1',
        waitlist:'SELECT match_id,created_at FROM match_waitlists WHERE user_id=$1',
        pools:'SELECT pool_id FROM pool_members WHERE user_id=$1',
        chat:'SELECT match_id,body,created_at FROM match_messages WHERE user_id=$1',
        reports:'SELECT category,description,status,created_at FROM reports WHERE reporter_id=$1',
        support:'SELECT ticket_number,subject,category,message,status,screenshot,created_at FROM support_requests WHERE user_id=$1',
        loginActivity:'SELECT device,browser,succeeded,created_at FROM login_activity WHERE user_id=$1'
      }
      const result={}
      for (const [name,query] of Object.entries(selections)) result[name]=await rows(tx,query,[id])
      return result
    })
    res.attachment('slotin-account-data.json').json({...data,exportedAt:new Date().toISOString()})
  })
  router.post('/deactivate',limitReauthentication,async (req,res)=>{
    const input=z.strictObject({password:currentPassword,confirmed:z.literal(true)}).parse(req.body)
    await db.transaction(async tx=>{
      await accountPassword(tx,req.user.id,input.password)
      if (await first(tx,`SELECT 1 FROM matches m WHERE m.ends_at>now() AND m.status IN ('pending','approved') AND
        (m.host_id=$1 OR EXISTS (SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$1 AND status='confirmed')
        OR EXISTS (SELECT 1 FROM match_waitlists WHERE match_id=m.id AND user_id=$1))`,[req.user.id])) {
        fail(409,'Cancel or leave upcoming matches and waiting lists before deactivating.')
      }
      if (await first(tx,`SELECT 1 FROM pool_members member JOIN newcomer_pools pool ON pool.id=member.pool_id
        WHERE member.user_id=$1 AND pool.active AND pool.starts_at>now()`,[req.user.id])) fail(409,'Leave upcoming newcomer pools before deactivating.')
      await tx.query('UPDATE profiles SET deactivated_at=now() WHERE id=$1',[req.user.id])
      await tx.query('DELETE FROM sessions WHERE user_id=$1',[req.user.id])
      await tx.query('DELETE FROM pending_email_changes WHERE user_id=$1',[req.user.id])
    })
    await clearSession(db,req,res,false,secure)
    res.json({ok:true})
  })
  return router
}
