// Supabase Edge Function "twitch" — who is live on Twitch right now (for the red LIVE tag on the site).
// Deploy with "Verify JWT" OFF: pg_cron calls it every minute without a login.
//
// Secrets (Supabase → Edge Functions → Secrets), from your app at dev.twitch.tv/console:
//   TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET   (the same app you use for the Twitch login provider in Supabase Auth)
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// POST { action: 'sync' }   reads the linked Twitch accounts, asks Twitch which are live, saves the list.
//                           Runs at most once every 30 seconds, whoever calls it.
import { createClient } from 'npm:@supabase/supabase-js@2'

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

/* ---------- Twitch app token (client credentials), kept while the function stays warm ---------- */
let token: { value: string; until: number } | null = null
async function appToken(force = false) {
  if (!force && token && Date.now() < token.until) return token.value
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('TWITCH_CLIENT_ID'), client_secret: env('TWITCH_CLIENT_SECRET'), grant_type: 'client_credentials' }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.access_token) throw new Fail(`Twitch token error: ${data.message ?? res.status}`)
  token = { value: data.access_token, until: Date.now() + (Number(data.expires_in ?? 3600) - 300) * 1000 }
  return token.value
}

type Stream = { user_id: string; user_login: string; title: string; viewer_count: number; started_at: string; type: string }
/** live streams for up to 100 Twitch user ids per request */
async function liveStreams(ids: string[]): Promise<Stream[]> {
  const out: Stream[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const q = new URLSearchParams(); q.set('first', '100')
    for (const id of ids.slice(i, i + 100)) q.append('user_id', id)
    let res: Response | null = null
    for (const force of [false, true]) { // token expired early: get a new one and retry once
      res = await fetch(`https://api.twitch.tv/helix/streams?${q}`, {
        signal: AbortSignal.timeout(15_000), headers: { 'Client-Id': env('TWITCH_CLIENT_ID'), Authorization: `Bearer ${await appToken(force)}` },
      })
      if (res.status !== 401) break
    }
    const data = await res!.json().catch(() => ({}))
    if (!res!.ok) throw new Fail(`Twitch API error: ${data.message ?? res!.status}`)
    out.push(...((data.data ?? []) as Stream[]).filter((s) => s.type === 'live'))
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json().catch(() => ({}))
    if (body.action !== 'sync') throw new Fail('Unknown action.')
    const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
    const { data: due, error: dueErr } = await sb.rpc('twitch_sync_due')
    if (dueErr) throw new Fail(dueErr.message)
    if (!due) return json({ skipped: true })
    const { data: accounts, error } = await sb.rpc('twitch_accounts')
    if (error) throw new Fail(error.message)
    const byTwitch = new Map<string, string>() // twitch id -> ClutchVS user id
    for (const a of (accounts ?? []) as { user_id: string; twitch_id: string }[]) if (a.twitch_id) byTwitch.set(String(a.twitch_id), a.user_id)
    const streams = byTwitch.size ? await liveStreams([...byTwitch.keys()]) : []
    const live = streams.filter((s) => byTwitch.has(s.user_id)).map((s) => ({
      user_id: byTwitch.get(s.user_id), login: s.user_login, title: s.title, viewers: s.viewer_count, started_at: s.started_at,
    }))
    const { data: n, error: setErr } = await sb.rpc('twitch_set_live', { p: live })
    if (setErr) throw new Fail(setErr.message)
    return json({ linked: byTwitch.size, live: n })
  } catch (e) {
    const msg = e instanceof Fail ? e.message : 'Something went wrong.'
    console.error(e)
    return json({ error: msg }, 400)
  }
})
