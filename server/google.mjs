import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import { first } from './db.mjs'
import { getSession, setSession, token } from './auth.mjs'
import { termsVersion } from './policies.mjs'
import { playerHomepage } from './http.mjs'

const cookie='slotin_google_flow'
function bookingNext(value) {
  if (typeof value!=='string'||value.length>512) return ''
  const [path]=value.split('?')
  return /^\/booking\/(?:mine|[a-f0-9-]{36})$/.test(path)?value:''
}
const identitySchema=z.object({
  sub:z.string().min(1).max(255),
  email:z.email().max(254),
  email_verified:z.literal(true),
  name:z.string().optional(),
  nonce:z.string()
})

export function googleSignIn(db,{ origin,secure,emailService }) {
  const {GOOGLE_CLIENT_ID:clientId,GOOGLE_CLIENT_SECRET:clientSecret}=process.env
  if (!clientId||!clientSecret||!origin) return null
  const callback=new URL('/api/auth/google/callback',origin).href
  const client=new OAuth2Client(clientId,clientSecret,callback)
  const cookieOptions={httpOnly:true,sameSite:'lax',secure:Boolean(secure),path:'/api/auth/google'}
  return {
    async start(req,res) {
      const linking=req.query.link==='1'
      const user=linking?await getSession(db,req):null
      if (linking&&!user) return res.redirect('/login')
      const state=token()
      const nonce=token()
      const {codeVerifier,codeChallenge}=await client.generateCodeVerifierAsync()
      const accepted=req.query.terms===termsVersion?termsVersion:''
      const next=linking?'':bookingNext(req.query.next)
      res.cookie(cookie,[state,nonce,codeVerifier,user?.id??'',accepted,Buffer.from(next).toString('base64url')].join('.'),{...cookieOptions,maxAge:600000})
      res.redirect(client.generateAuthUrl({
        scope:['openid','email','profile'],state,nonce,code_challenge:codeChallenge,code_challenge_method:'S256',
        prompt:'select_account'
      }))
    },
    async finish(req,res) {
      const item=req.headers.cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith(cookie+'='))
      const [state,nonce,verifier,linkId,accepted,encodedNext]=item?.slice(cookie.length+1).split('.')??[]
      const next=bookingNext(Buffer.from(encodedNext??'','base64url').toString())
      const continuation=next?'&next='+encodeURIComponent(next):''
      res.clearCookie(cookie,cookieOptions)
      const base=linkId?'/settings/account':'/login'
      const redirect=(result)=>res.redirect(base+'?google='+result+continuation)
      if (!state||req.query.state!==state||typeof req.query.code!=='string'||req.query.code.length>2048) return redirect('interrupted')
      let identity
      try {
        const {tokens}=await client.getToken({code:req.query.code,codeVerifier:verifier})
        if (!tokens.id_token) return redirect('unverified')
        const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:clientId})
        const result=identitySchema.safeParse(ticket.getPayload())
        if (!result.success||result.data.nonce!==nonce) return redirect('unverified')
        identity=result.data
      } catch {
        return redirect('unavailable')
      }
      const address=identity.email.toLowerCase()
      const name=identity.name?.trim().slice(0,80)||address.split('@')[0].slice(0,80)
      const requester=linkId?await getSession(db,req):null
      if (linkId&&(!requester||requester.id!==linkId||requester.email!==address)) return redirect('link_email')
      let account
      try {
        account=await db.transaction(async tx=>{
          const existing=await first(tx,`SELECT p.id,p.onboarded,p.suspended,p.deactivated_at,r.role FROM oauth_identities i
            JOIN profiles p ON p.id=i.user_id JOIN user_roles r ON r.user_id=p.id
            WHERE i.provider='google' AND i.subject=$1`,[identity.sub])
          if (existing) return linkId&&existing.id!==linkId?null:existing
          if (linkId) {
            const linked=await first(tx,`INSERT INTO oauth_identities(provider,subject,user_id)
              VALUES('google',$1,$2) ON CONFLICT DO NOTHING RETURNING user_id`,[identity.sub,linkId])
            return linked?requester:null
          }
          if (await first(tx,'SELECT id FROM profiles WHERE email=$1',[address])) return null
          if (accepted!==termsVersion) return {needsTerms:true}
          const profile=await first(tx,`INSERT INTO profiles(name,full_name,email,verified,terms_version,legal_acknowledged_at,public_profile)
            VALUES($1,$1,$2,true,$3,now(),false) ON CONFLICT(email) DO NOTHING RETURNING id,onboarded,suspended`,[name,address,termsVersion])
          if (!profile) return null
          await tx.query('INSERT INTO user_roles(user_id) VALUES($1)',[profile.id])
          await tx.query("INSERT INTO oauth_identities(provider,subject,user_id) VALUES('google',$1,$2)",[identity.sub,profile.id])
          await emailService?.queue(tx,profile.id,'welcome','account_created')
          return {...profile,role:'user'}
        })
      } catch (error) {
        if (error.code==='23505') return redirect('account_exists')
        throw error
      }
      if (account?.needsTerms) return res.redirect('/register?google=terms_required'+continuation)
      if (!account||account.role!=='user') return redirect('account_exists')
      if (account.suspended) return res.redirect('/account-restricted')
      if (linkId) return redirect('linked')
      if (account.deactivated_at) return redirect('account_deactivated')
      await setSession(db,res,account.id,false,false,secure,req,emailService)
      res.redirect(account.onboarded?(next||await playerHomepage(db,account.id)):'/onboarding'+(next?'?next='+encodeURIComponent(next):''))
    }
  }
}
