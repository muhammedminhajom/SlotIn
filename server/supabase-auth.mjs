import { z } from 'zod'

export function createSupabaseAuth({ url, secret, fetcher = fetch }) {
  let origin
  try {
    origin = new URL(url)
    if (origin.protocol !== 'https:' || origin.origin !== url.replace(/\/$/, '')) throw new Error()
  } catch {
    throw new Error('Set SUPABASE_URL to your Supabase project HTTPS origin.')
  }
  if (!secret || secret.startsWith('sb_publishable_')) throw new Error('Set the server-only SUPABASE_SECRET_KEY.')
  const headers = { apikey: secret, 'Content-Type': 'application/json' }
  if (!secret.startsWith('sb_secret_')) headers.Authorization = `Bearer ${secret}`

  async function request(path, { method = 'GET', body } = {}) {
    try {
      const response = await fetcher(new URL('/auth/v1' + path, origin), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(8000)
      })
      const result = await response.json()
      if (response.ok) return result
      const code = result.error_code ?? result.code
      throw Object.assign(new Error('Supabase Auth request failed.'), {
        providerStatus: response.status, code: /^[a-z0-9_]{1,60}$/.test(code ?? '') ? code : 'provider_error'
      })
    } catch (error) {
      if (error.providerStatus) throw error
      throw Object.assign(new Error('Supabase Auth is unavailable.'), { code: 'provider_unavailable' })
    }
  }

  function assertIdentity(user, profile) {
    if (user?.id !== profile.id || user?.email?.toLowerCase() !== profile.email || user?.app_metadata?.slotin_profile_id !== profile.id) {
      throw Object.assign(new Error('Supabase Auth identity does not match SlotIn.'), { code: 'identity_mismatch' })
    }
    return user
  }

  async function getIdentity(profile) {
    try {
      return assertIdentity(await request(`/admin/users/${profile.id}`), profile)
    } catch (error) {
      if (error.providerStatus !== 404) throw error
      return null
    }
  }

  async function issue(profile, purpose) {
    // Use the SlotIn ID so an interrupted provisioning request can be retried safely.
    // GoTrue generates an independent random credential for this email identity.
    let identity = await getIdentity(profile)
    if (!identity) {
      identity = assertIdentity(await request('/admin/users', { method: 'POST', body: {
        id: profile.id, email: profile.email, email_confirm: profile.verified,
        user_metadata: { name: profile.name }, app_metadata: { slotin_profile_id: profile.id }
      } }), profile)
    }
    if (purpose === 'verify' && identity.email_confirmed_at) return 'confirmed'
    await request(purpose === 'verify' ? '/resend' : '/recover', {
      method: 'POST', body: purpose === 'verify' ? { type: 'signup', email: profile.email } : { email: profile.email }
    })
    return 'requested'
  }

  async function redeem(tokenHash, purpose) {
    let result
    try {
      result = await request('/verify', { method: 'POST', body: { token_hash: tokenHash, type: purpose === 'verify' ? 'signup' : 'recovery' } })
    } catch (error) {
      if (error.code === 'otp_expired' || error.code === 'validation_failed' || error.code === 'user_banned') return null
      throw error
    }
    const user = result.user
    if (!z.uuid().safeParse(user?.id).success || !z.email().safeParse(user?.email).success ||
      user.app_metadata?.slotin_profile_id !== user.id || !user.email_confirmed_at) return null
    return { id: user.id, email: user.email.toLowerCase() }
  }

  async function remove(profile) {
    if (!await getIdentity(profile)) return
    try {
      await request(`/admin/users/${profile.id}`, { method: 'DELETE' })
    } catch (error) {
      if (error.providerStatus !== 404) throw error
    }
  }

  async function changeEmail(profile,newEmail) {
    let existing
    try { existing=await request(`/admin/users/${profile.id}`) }
    catch (error) { if (error.providerStatus===404) return; throw error }
    if (existing.email?.toLowerCase()===newEmail) {
      assertIdentity(existing,{...profile,email:newEmail})
      return
    }
    assertIdentity(existing,profile)
    const updated=await request(`/admin/users/${profile.id}`,{method:'PUT',body:{email:newEmail,email_confirm:true}})
    assertIdentity(updated,{...profile,email:newEmail})
  }

  return { issue, redeem, remove, changeEmail }
}

export function logAuthEmail(purpose, status, error) {
  if (error) console.warn('SlotIn auth email', { purpose, status, code: error.code, providerStatus: error.providerStatus })
}
