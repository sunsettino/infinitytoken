// Supabase Edge Function "discord": the ClutchVS Discord bot. It only uses Discord's REST API (no always-on process).
// Deploy with "Verify JWT" OFF: pg_cron calls 'sync' every minute without a login; 'join' checks the caller's session itself.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   DISCORD_BOT_TOKEN       Bot tab of the SAME Discord application used for the Discord login (Supabase → Auth → Providers → Discord).
//                           guilds.join only works with a bot from the application the player authorised.
//   DISCORD_GUILD_ID        the ClutchVS server id
//   DISCORD_ROLE_VERIFIED, DISCORD_ROLE_VIP, DISCORD_ROLE_VIP_PLUS   role ids (optional: a missing one is skipped)
//   DISCORD_ADS_CHANNEL_ID  the announcements channel shown on the site (Info → Announcements). The bot needs
//                           View Channel + Read Message History there, and "Message Content Intent" ON (Bot tab).
//   DISCORD_ADS_KEEP        optional, default 10: how many of the newest posts the site keeps (older ones disappear)
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// The bot needs Create Invite, Manage Nicknames and Manage Roles, and its role must sit ABOVE Verified / VIP / VIP+.
//
// POST { action: 'join', access_token }  right after a Discord login with the guilds.join scope: adds the player to the
//                                        server with the Verified (+ VIP) role and their Epic name as nickname.
// POST { action: 'sync' }                works through discord_sync_queue (Epic linked/unlinked, VIP bought/expired).
//                                        Anyone may call it: it only brings queued players in line with the database.
// POST { action: 'feed' }                mirrors the announcements channel into public.announcements (pg_cron, every
//                                        minute; at most once every 45 s whoever calls it). Images are copied to Storage.
import { createClient } from 'npm:@supabase/supabase-js@2'

const API = 'https://discord.com/api/v10'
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
const opt = (k: string) => Deno.env.get(k) || null
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Tier = '' | 'vip' | 'vip_plus'
type Want = { nick: string | null; tier: Tier }
type Applied = { in_guild: boolean; bot_nick: string | null; vip_tier: Tier; error: string | null; retry: boolean }
type Res = { status: number; data: Record<string, unknown> | null }

/* ---------- Discord REST (bot token), waits on rate limits ---------- */
async function bot(method: string, path: string, body?: unknown): Promise<Res> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + path, {
      method, signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bot ${env('DISCORD_BOT_TOKEN')}`, 'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://clutchvs.com, 1.0)', 'X-Audit-Log-Reason': 'ClutchVS sync',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    if (res.status === 429 && attempt < 2) { await sleep(Math.min(Number(data?.retry_after ?? 1), 10) * 1000 + 100); continue }
    return { status: res.status, data }
  }
}
const errText = (r: Res) => `Discord ${r.status}${r.data?.code ? ` (${r.data.code})` : ''}: ${String(r.data?.message ?? 'error')}`

/* ---------- roles: only these three are ever added or removed ---------- */
function roleIds() {
  return { verified: opt('DISCORD_ROLE_VERIFIED'), vip: opt('DISCORD_ROLE_VIP'), vip_plus: opt('DISCORD_ROLE_VIP_PLUS') }
}
const managed = () => Object.values(roleIds()).filter((r): r is string => !!r)
function wantedRoles(tier: Tier) {
  const r = roleIds()
  return [r.verified, tier === 'vip' ? r.vip : tier === 'vip_plus' ? r.vip_plus : null].filter((x): x is string => !!x)
}
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

/** bring one server member in line: managed roles + nickname (Epic name; cleared on unlink only if the bot set it) */
async function reconcile(discordId: string, want: Want, botNick: string | null, prevTier: Tier): Promise<Applied> {
  const path = `/guilds/${env('DISCORD_GUILD_ID')}/members/${discordId}`
  const got = await bot('GET', path)
  if (got.status === 404) return { in_guild: false, bot_nick: null, vip_tier: '', error: null, retry: false } // left the server
  if (got.status !== 200 || !got.data) return { in_guild: true, bot_nick: botNick, vip_tier: prevTier, error: errText(got), retry: got.status >= 500 || got.status === 429 }
  const current = { nick: (got.data.nick as string | null) ?? null, roles: (got.data.roles as string[]) ?? [] }

  const patch: { nick?: string | null; roles?: string[] } = {}
  const mine = managed()
  const roles = [...current.roles.filter((r) => !mine.includes(r)), ...wantedRoles(want.tier)]
  if (!sameSet(roles, current.roles)) patch.roles = roles
  let nickAfter: string | null = null
  if (want.nick) { nickAfter = want.nick; if (current.nick !== want.nick) patch.nick = want.nick }
  else if (botNick && current.nick === botNick) patch.nick = null   // Epic unlinked: back to their Discord name
  // (a nickname the player chose themselves is never touched)

  if (!Object.keys(patch).length) return { in_guild: true, bot_nick: nickAfter, vip_tier: want.tier, error: null, retry: false }
  let r = await bot('PATCH', path, patch)
  let note: string | null = null
  if (r.status === 403 && 'nick' in patch) {
    // the server owner, or someone with a role above the bot, can't be renamed: still fix the roles
    note = "Can't change this member's nickname (server owner or role above the bot)."
    nickAfter = botNick
    r = patch.roles ? await bot('PATCH', path, { roles: patch.roles }) : { status: 204, data: null }
  }
  if (r.status === 404) return { in_guild: false, bot_nick: null, vip_tier: '', error: null, retry: false }
  if (r.status >= 300) return { in_guild: true, bot_nick: botNick, vip_tier: prevTier, error: errText(r), retry: r.status >= 500 || r.status === 429 }
  return { in_guild: true, bot_nick: nickAfter, vip_tier: want.tier, error: note, retry: false }
}

/** the Discord user ids of the Supabase user's linked Discord identity */
function discordIdsOf(user: { identities?: { provider: string; id?: string; identity_data?: Record<string, unknown> }[] }) {
  const ids = new Set<string>()
  for (const i of user.identities ?? []) {
    if (i.provider !== 'discord') continue
    for (const v of [i.id, i.identity_data?.sub, i.identity_data?.provider_id]) if (v) ids.add(String(v))
  }
  return ids
}

/** friendly message for the player when Discord refuses to add them */
function joinError(r: Res) {
  const code = Number(r.data?.code ?? 0)
  if (code === 40007) return 'You are banned from the ClutchVS Discord server.'
  if (code === 30001) return "You're in too many Discord servers (100 max). Leave one and try again."
  if (code === 50025 || r.status === 401) return 'Discord did not accept the login. Log in with Discord again.'
  if (code === 50013 || r.status === 403) return 'The ClutchVS bot is missing permissions on the server. Tell the staff.'
  return `Could not add you to the Discord server (${errText(r)}).`
}

/* ---------- announcements feed: the Discord channel mirrored on the site ---------- */
const CDN = 'https://cdn.discordapp.com'
const BUCKET = 'announcements'
const FILE_MAX = 10 * 1024 * 1024
/** Discord file links (attachments) expire after about a day, so those files are copied to Storage */
const isDiscordFile = (u: string) => /^https:\/\/(cdn|media)\.discordapp\.(com|net)\/(attachments|ephemeral-attachments)\//.test(u)
type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
/** JSON with sorted keys: Postgres (jsonb) stores keys in its own order, so compare this way */
const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => (v as Row)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Row)[k])}`).join(',')}}`
  : JSON.stringify(v ?? null)
const safeName = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(-80) || 'file'
type Admin = ReturnType<typeof createClient>

async function copyFile(admin: Admin, url: string, path: string, type?: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > FILE_MAX) return null
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > FILE_MAX) return null
    const { error } = await admin.storage.from(BUCKET).upload(path, buf, {
      contentType: type || res.headers.get('content-type') || 'application/octet-stream', upsert: true, cacheControl: '31536000',
    })
    return error ? null : admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
  } catch { return null }
}

function avatarOf(user: Row, member: Row | null | undefined, guild: string) {
  if (member?.avatar) return `${CDN}/guilds/${guild}/users/${user.id}/avatars/${member.avatar}.${String(member.avatar).startsWith('a_') ? 'gif' : 'png'}?size=128`
  if (user.avatar) return `${CDN}/avatars/${user.id}/${user.avatar}.${String(user.avatar).startsWith('a_') ? 'gif' : 'png'}?size=128`
  return `${CDN}/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`
}

/** keep only what the page draws; Discord-hosted images are copied (and reused when already copied) */
async function cleanEmbed(admin: Admin, e: Row, msgId: string, i: number, prev: Map<string, Row>, files: string[]) {
  const pic = async (img: Row | undefined, kind: string) => {
    if (!img?.url) return undefined
    const src = String(img.url)
    const out: Row = { url: src, width: img.width ?? null, height: img.height ?? null }
    if (isDiscordFile(src)) {
      const old = prev.get(src)
      const path = old?.path ?? `${msgId}/embed${i}-${kind}-${safeName(new URL(src).pathname.split('/').pop() ?? kind)}`
      const url = old?.url ?? await copyFile(admin, src, path)
      if (!url) return undefined
      Object.assign(out, { url, src, path }); files.push(path)
    }
    return out
  }
  return {
    type: e.type ?? 'rich', title: e.title ?? null, description: e.description ?? null, url: e.url ?? null, color: e.color ?? null,
    timestamp: e.timestamp ?? null,
    author: e.author ? { name: e.author.name ?? '', url: e.author.url ?? null, icon_url: e.author.icon_url ?? null } : null,
    footer: e.footer ? { text: e.footer.text ?? '', icon_url: e.footer.icon_url ?? null } : null,
    provider: e.provider ? { name: e.provider.name ?? '', url: e.provider.url ?? null } : null,
    fields: ((e.fields ?? []) as Row[]).slice(0, 25).map((f) => ({ name: String(f.name ?? ''), value: String(f.value ?? ''), inline: !!f.inline })),
    image: await pic(e.image, 'image'), thumbnail: await pic(e.thumbnail, 'thumb'),
    video: e.video?.url && !isDiscordFile(String(e.video.url)) ? { url: e.video.url, width: e.video.width ?? null, height: e.video.height ?? null } : null,
  }
}

async function syncFeed(admin: Admin, rpc: (fn: string, a: Row) => Promise<unknown>) {
  const channel = Deno.env.get('DISCORD_ADS_CHANNEL_ID')
  if (!channel) return { skipped: 'DISCORD_ADS_CHANNEL_ID not set' }
  if (!(await rpc('announcements_sync_due', {}))) return { skipped: 'too soon' }
  const guild = env('DISCORD_GUILD_ID')
  const keep = Math.min(Math.max(Math.round(Number(Deno.env.get('DISCORD_ADS_KEEP') ?? 10)) || 10, 1), 80)
  const limit = Math.min(keep + 20, 100) // a few extra: system messages (pins, joins) are skipped
  const r = await bot('GET', `/channels/${channel}/messages?limit=${limit}`)
  if (r.status !== 200 || !Array.isArray(r.data)) throw new Fail(`Can't read the announcements channel: ${errText(r)}`)
  const all = r.data as unknown as Row[]
  const posts = all.filter((m) => m.type === 0 || m.type === 19).slice(0, keep) // normal messages and replies (no "pinned a message", joins…)
  const known = (await rpc('announcements_known', { p_ids: posts.map((m) => m.id) }) ?? {}) as Record<string, Row>

  // names for authors (server nickname + server avatar), mentioned roles and channels
  const members = new Map<string, Row | null>()
  for (const m of posts) {
    if (m.webhook_id || members.has(m.author.id)) continue
    const mr = await bot('GET', `/guilds/${guild}/members/${m.author.id}`)
    members.set(m.author.id, mr.status === 200 ? mr.data : null)
  }
  const text = posts.map((m) => `${m.content} ${JSON.stringify(m.embeds ?? [])}`).join(' ')
  const roles = new Map<string, Row>(), channels = new Map<string, string>()
  if (/<@&\d+>/.test(text) || posts.some((m) => (m.mention_roles ?? []).length)) {
    const rr = await bot('GET', `/guilds/${guild}/roles`)
    if (Array.isArray(rr.data)) for (const x of rr.data as unknown as Row[]) roles.set(x.id, { name: x.name, color: x.color ? `#${Number(x.color).toString(16).padStart(6, '0')}` : null })
  }
  if (/<#\d+>/.test(text)) {
    const cr = await bot('GET', `/guilds/${guild}/channels`)
    if (Array.isArray(cr.data)) for (const x of cr.data as unknown as Row[]) channels.set(x.id, x.name)
  }

  const changed: Row[] = []
  for (const m of posts) {
    const k = known[m.id]
    const files: string[] = []
    const prevAtt = new Map<string, Row>(((k?.attachments ?? []) as Row[]).map((a) => [String(a.id), a]))
    const attachments: Row[] = []
    for (const a of (m.attachments ?? []) as Row[]) {
      const old = prevAtt.get(String(a.id))
      const path = old?.path ?? `${m.id}/${a.id}-${safeName(String(a.filename ?? 'file'))}`
      const url = old?.url ?? (a.size > FILE_MAX ? null : await copyFile(admin, String(a.url), path, a.content_type))
      if (url) files.push(path)
      attachments.push({ id: String(a.id), url, path: url ? path : null, filename: String(a.filename ?? 'file'), content_type: a.content_type ?? null,
        width: a.width ?? null, height: a.height ?? null, size: a.size ?? null, spoiler: String(a.filename ?? '').startsWith('SPOILER_') })
    }
    const prevPics = new Map<string, Row>()
    for (const e of (k?.embeds ?? []) as Row[]) for (const p of [e.image, e.thumbnail]) if (p?.src) prevPics.set(p.src, p)
    const embeds: Row[] = []
    for (const [i, e] of ((m.embeds ?? []) as Row[]).slice(0, 10).entries()) embeds.push(await cleanEmbed(admin, e, m.id, i, prevPics, files))

    const users: Record<string, string> = {}
    for (const u of (m.mentions ?? []) as Row[]) users[u.id] = members.get(u.id)?.nick ?? u.global_name ?? u.username
    const ids = (re: RegExp) => [...`${m.content} ${JSON.stringify(m.embeds ?? [])}`.matchAll(re)].map((x) => x[1])
    const mRoles: Record<string, Row> = {}, mChannels: Record<string, string> = {}
    for (const id of new Set([...(m.mention_roles ?? []), ...ids(/<@&(\d+)>/g)])) if (roles.has(id)) mRoles[id] = roles.get(id)!
    for (const id of new Set(ids(/<#(\d+)>/g))) if (channels.has(id)) mChannels[id] = channels.get(id)!

    const member = members.get(m.author.id)
    const row = {
      id: m.id, author_id: m.author.id,
      author_name: (m.webhook_id ? null : member?.nick) ?? m.author.global_name ?? m.author.username,
      author_avatar: avatarOf(m.author, m.webhook_id ? null : member, guild),
      content: String(m.content ?? ''), attachments, embeds, mentions: { users, roles: mRoles, channels: mChannels }, files,
      created_at: m.timestamp, edited_at: m.edited_timestamp ?? null,
    }
    const same = k && k.author_name === row.author_name && k.author_avatar === row.author_avatar && k.content === row.content
      && canon(k.attachments) === canon(attachments) && canon(k.embeds) === canon(embeds) && canon(k.mentions) === canon(row.mentions)
      && (k.edited_at ? Date.parse(k.edited_at) : null) === (row.edited_at ? Date.parse(row.edited_at) : null)
    if (!same) changed.push(row)
  }
  const gone = (await rpc('announcements_apply', { p_ids: posts.map((m) => m.id), p_rows: changed, p_complete: all.length < limit, p_keep: keep }) ?? []) as string[]
  if (gone.length) await admin.storage.from(BUCKET).remove(gone)
  return { ok: true, posts: posts.length, changed: changed.length, removed_files: gone.length }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
    const body = await req.json().catch(() => ({}))
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await admin.rpc(fn, args)
      if (error) throw new Fail(error.message)
      return data
    }
    const record = (userId: string, a: Applied, tries = 0) => rpc('discord_applied', {
      p_user: userId, p_in_guild: a.in_guild, p_bot_nick: a.bot_nick, p_vip_tier: a.vip_tier,
      p_error: a.error, p_retry: a.retry, p_tries: tries,
    })

    if (body.action === 'join') {
      const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
      const { data: { user } } = await admin.auth.getUser(jwt)
      if (!user) throw new Fail('You must be logged in.')
      const accessToken = String(body.access_token ?? '')
      if (!accessToken) throw new Fail('Missing Discord token.')
      // whose Discord token is this? It must be the Discord account linked to this ClutchVS account.
      const meRes = await fetch(`${API}/users/@me`, { signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${accessToken}` } })
      const dUser = await meRes.json().catch(() => ({}))
      if (!meRes.ok || !dUser.id) throw new Fail('Discord did not accept the login. Log in with Discord again.')
      if (!discordIdsOf(user).has(String(dUser.id))) throw new Fail('This Discord account is not the one linked to your ClutchVS account.')

      const st = await rpc('discord_joined', { p_user: user.id, p_discord_id: String(dUser.id) }) as Want & { bot_nick: string | null; vip_tier: Tier }
      const want: Want = { nick: st.nick ?? null, tier: (st.tier ?? '') as Tier }
      const put = await bot('PUT', `/guilds/${env('DISCORD_GUILD_ID')}/members/${dUser.id}`, {
        access_token: accessToken, roles: wantedRoles(want.tier), ...(want.nick ? { nick: want.nick } : {}),
      })
      if (put.status === 201) {
        await record(user.id, { in_guild: true, bot_nick: want.nick, vip_tier: want.tier, error: null, retry: false })
        return json({ ok: true, already: false })
      }
      if (put.status === 204) { // already on the server: PUT changes nothing, so fix roles / nickname now
        const a = await reconcile(String(dUser.id), want, st.bot_nick ?? null, (st.vip_tier ?? '') as Tier)
        await record(user.id, a)
        return json({ ok: true, already: true })
      }
      await record(user.id, { in_guild: false, bot_nick: st.bot_nick ?? null, vip_tier: '', error: errText(put), retry: false })
      throw new Fail(joinError(put))
    }

    if (body.action === 'sync') {
      const list = (await rpc('discord_claim', { p_limit: 25 }) ?? []) as {
        user_id: string; discord_id: string; bot_nick: string | null; vip_tier: Tier; tries: number; nick: string | null; tier: Tier
      }[]
      let done = 0, failed = 0
      for (const it of list) {
        let a: Applied
        try { a = await reconcile(it.discord_id, { nick: it.nick ?? null, tier: (it.tier ?? '') as Tier }, it.bot_nick, it.vip_tier ?? '') }
        catch (e) { a = { in_guild: true, bot_nick: it.bot_nick, vip_tier: it.vip_tier ?? '', error: String((e as Error).message ?? e), retry: true } }
        await record(it.user_id, a, it.tries)
        if (a.error && a.retry) failed++; else done++
      }
      return json({ ok: true, done, failed })
    }

    if (body.action === 'feed') return json(await syncFeed(admin, rpc))

    throw new Fail('Unknown action.')
  } catch (e) {
    return json({ error: e instanceof Fail ? e.message : `Server error: ${(e as Error).message ?? e}` }, e instanceof Fail ? 400 : 500)
  }
})
