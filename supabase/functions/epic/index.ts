// Supabase Edge Function "epic" — links an Epic Games account and keeps display names in sync.
// Secrets needed (Supabase → Edge Functions → Secrets): EPIC_CLIENT_ID, EPIC_CLIENT_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// POST { action: 'link', code }          exchange the OAuth code from Epic and link the account
// POST { action: 'sync', userIds?: [] }  refresh the caller's Epic name (+ up to 49 other players)
import { createClient } from 'npm:@supabase/supabase-js@2'

const EPIC_TOKEN = 'https://api.epicgames.dev/epic/oauth/v2/token'
const EPIC_ACCOUNTS = 'https://api.epicgames.dev/epic/id/v2/accounts'
const SYNC_EVERY_MS = 5 * 60 * 1000 // don't hit Epic more than once every 5 minutes per user

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
class Fail extends Error {}

const env = (k: string) => {
  const v = Deno.env.get(k)
  if (!v) throw new Fail(`Server is missing the ${k} secret.`)
  return v
}

async function epicToken(params: Record<string, string>) {
  const res = await fetch(EPIC_TOKEN, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${env('EPIC_CLIENT_ID')}:${env('EPIC_CLIENT_SECRET')}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Fail(data.errorMessage || data.error_description || data.error || `Epic token error (${res.status})`)
  return data as { access_token: string; expires_in?: number; refresh_token?: string; refresh_expires_at?: string; account_id: string }
}

/**
 * App token (client_credentials grant): belongs to ClutchVS, not to a player, so it never needs a re-link.
 * Epic lets it read the accounts of players who linked (gave consent to) the app. Cached until it expires.
 * A player's own token only lasts 2 h and its refresh token 8 h: that's why using it made players "re-link" all the time.
 */
let appTok: { token: string; until: number } | null = null
async function appToken() {
  if (appTok && appTok.until > Date.now() + 60_000) return appTok.token
  const t = await epicToken({ grant_type: 'client_credentials' })
  appTok = { token: t.access_token, until: Date.now() + (t.expires_in ?? 3600) * 1000 }
  return appTok.token
}

async function epicNames(accessToken: string, accountIds: string[]) {
  if (!accountIds.length) return new Map<string, string>()
  const qs = accountIds.slice(0, 50).map((a) => 'accountId=' + encodeURIComponent(a)).join('&')
  const res = await fetch(`${EPIC_ACCOUNTS}?${qs}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  const data = await res.json().catch(() => [])
  if (!res.ok) throw new Fail(`Epic accounts error (${res.status})`)
  return new Map<string, string>((data as { accountId: string; displayName?: string }[]).map((a) => [a.accountId, a.displayName ?? '']))
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    // who is calling: validate their Supabase session token
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: { user } } = await admin.auth.getUser(jwt)
    if (!user) throw new Fail('You must be logged in.')
    const body = await req.json().catch(() => ({}))

    if (body.action === 'link') {
      if (!body.code) throw new Fail('Missing Epic code.')
      const tok = await epicToken({ grant_type: 'authorization_code', code: String(body.code) })
      const names = await epicNames(tok.access_token, [tok.account_id])
      const displayName = names.get(tok.account_id) || ''
      if (!displayName) throw new Fail('Could not read your Epic display name.')
      // one Epic account = one ClutchVS account
      const { data: other } = await admin.from('profiles').select('id').eq('epic_account_id', tok.account_id).neq('id', user.id).maybeSingle()
      if (other) throw new Fail('This Epic Games account is already linked to another ClutchVS account.')
      const { error } = await admin.from('profiles')
        .update({ epic_account_id: tok.account_id, epic_name: displayName, epic_synced_at: new Date().toISOString() })
        .eq('id', user.id)
      if (error) throw new Fail(error.message)
      await admin.from('epic_tokens').upsert({
        user_id: user.id, account_id: tok.account_id, refresh_token: tok.refresh_token ?? null,
        refresh_expires_at: tok.refresh_expires_at ?? null, updated_at: new Date().toISOString(),
      })
      return json({ ok: true, epic_name: displayName })
    }

    if (body.action === 'sync') {
      const { data: me } = await admin.from('profiles').select('id, epic_account_id, epic_synced_at').eq('id', user.id).single()
      if (!me?.epic_account_id) return json({ ok: true, skipped: 'not linked' })
      const wanted = new Set<string>([user.id, ...((Array.isArray(body.userIds) ? body.userIds : []) as string[]).slice(0, 49)])
      const { data: rows } = await admin.from('profiles').select('id, epic_account_id, epic_name, epic_synced_at')
        .in('id', [...wanted]).not('epic_account_id', 'is', null)
      const stale = (rows ?? []).filter((r) => !r.epic_synced_at || Date.now() - Date.parse(r.epic_synced_at) > SYNC_EVERY_MS)
      if (!stale.length) return json({ ok: true, updated: 0 })
      const ids = stale.map((r) => r.epic_account_id as string)
      // 1) the app's own token (no per-player expiry)
      let names: Map<string, string> | null = null
      try { names = await epicNames(await appToken(), ids) } catch (e) { console.warn('epic sync: app token failed, using the player token', e) }
      // 2) fallback: the caller's refresh token (expires 8 h after the last use)
      if (!names) {
        const { data: t } = await admin.from('epic_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle()
        if (!t?.refresh_token) return json({ ok: false, relink: true })
        let tok
        try { tok = await epicToken({ grant_type: 'refresh_token', refresh_token: t.refresh_token }) }
        catch { return json({ ok: false, relink: true }) } // refresh expired: user must link again
        await admin.from('epic_tokens').update({
          refresh_token: tok.refresh_token ?? t.refresh_token, refresh_expires_at: tok.refresh_expires_at ?? null, updated_at: new Date().toISOString(),
        }).eq('user_id', user.id)
        names = await epicNames(tok.access_token, ids)
      }
      let updated = 0
      for (const r of stale) {
        const name = names.get(r.epic_account_id as string)
        const patch: Record<string, string> = { epic_synced_at: new Date().toISOString() }
        if (name && name !== r.epic_name) { patch.epic_name = name; updated++ }
        await admin.from('profiles').update(patch).eq('id', r.id)
      }
      return json({ ok: true, updated })
    }

    throw new Fail('Unknown action.')
  } catch (e) {
    return json({ error: e instanceof Fail ? e.message : 'Server error' }, e instanceof Fail ? 400 : 500)
  }
})
