// Supabase Edge Function "support-mail": the support@clutchvs.com mailbox, through Resend (resend.com).
// Deploy with "Verify JWT" OFF: Resend's webhook has no Supabase login (it is checked with its signature instead),
// and the owner's actions check the session themselves.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY          Resend → API Keys (full access: it sends and reads received emails)
//   RESEND_WEBHOOK_SECRET   Resend → Webhooks → the email.received webhook → Signing secret (whsec_…)
//   SUPPORT_FROM            optional, default "ClutchVS Support <support@clutchvs.com>"
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Resend webhook (svix-* headers)   email.received → fetch the full email from Resend → support_ingest()
// POST { action: 'reply', thread_id, text }        owner: answer a conversation
// POST { action: 'compose', to, subject, text }    owner: write a new email
// POST { action: 'attachment', message_id, attachment_id }   owner: a fresh download link for an attachment
import { createClient } from 'npm:@supabase/supabase-js@2'

const RESEND = 'https://api.resend.com'
const DOMAIN = 'clutchvs.com'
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
type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/* ---------- Resend ---------- */
async function resend(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(RESEND + path, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Fail(`Resend ${res.status}: ${data?.message ?? data?.name ?? 'error'}`)
  return data as Row
}

/* ---------- webhook signature (Svix, used by Resend): HMAC-SHA256 of "id.timestamp.body", key = base64 after "whsec_" ---------- */
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
async function verifyWebhook(req: Request, raw: string) {
  const id = req.headers.get('svix-id'), ts = req.headers.get('svix-timestamp'), sig = req.headers.get('svix-signature')
  if (!id || !ts || !sig) return false
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 5 * 60) return false // stops replays of an old webhook
  const secret = env('RESEND_WEBHOOK_SECRET').replace(/^whsec_/, '')
  const keyBytes = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${raw}`)))
  return sig.split(' ').some((part) => { const [v, s] = part.split(','); return v === 'v1' && !!s && safeEqual(s, expected) })
}

/* ---------- helpers ---------- */
/** "Name <a@b.c>" → { name, email } */
function parseAddress(v: unknown) {
  const s = String(v ?? '').trim()
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : { name: '', email: s.toLowerCase() }
}
const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => parseAddress(x).email).filter(Boolean)
const header = (h: Row | undefined, name: string) => {
  if (!h) return ''
  const k = Object.keys(h).find((x) => x.toLowerCase() === name)
  const v = k ? h[k] : ''
  return Array.isArray(v) ? v.join(' ') : String(v ?? '')
}
const isEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const toHtml = (text: string) =>
  `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${escapeHtml(text).replace(/\r?\n/g, '<br>')}</div>`
const from = () => Deno.env.get('SUPPORT_FROM') || `ClutchVS Support <support@${DOMAIN}>`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
    const rpc = async (fn: string, args: Row) => {
      const { data, error } = await admin.rpc(fn, args)
      if (error) throw new Fail(error.message)
      return data
    }

    /* ----- Resend webhook ----- */
    if (req.headers.get('svix-id')) {
      const raw = await req.text()
      if (!(await verifyWebhook(req, raw))) return json({ error: 'Bad signature.' }, 401)
      const ev = JSON.parse(raw) as Row
      if (ev.type !== 'email.received') return json({ ok: true, ignored: ev.type })
      const meta = (ev.data ?? {}) as Row
      const rcpt = [...list(meta.to), ...list(meta.cc), ...list(meta.received_for)]
      if (!rcpt.some((a) => a.endsWith('@' + DOMAIN))) return json({ ok: true, ignored: 'not for us' })
      const mail = await resend('GET', `/emails/receiving/${encodeURIComponent(String(meta.email_id))}`)
      const sender = parseAddress(header(mail.headers, 'from') || mail.from || meta.from)
      const refs = `${header(mail.headers, 'in-reply-to')} ${header(mail.headers, 'references')}`.match(/<[^>]+>/g) ?? []
      const thread = await rpc('support_ingest', {
        p: {
          resend_id: String(mail.id ?? meta.email_id), message_id: mail.message_id ?? meta.message_id ?? null,
          from_email: sender.email || parseAddress(meta.from).email, from_name: sender.name,
          to: list(mail.to ?? meta.to), cc: list(mail.cc ?? meta.cc), subject: mail.subject ?? meta.subject ?? '',
          text: mail.text ?? '', html: mail.html ?? null, refs,
          attachments: ((mail.attachments ?? meta.attachments ?? []) as Row[]).map((a) => ({ id: a.id, filename: a.filename, content_type: a.content_type, size: a.size ?? null })),
          auth: mail.authentication ?? null,
        },
      })
      return json({ ok: true, thread })
    }

    /* ----- owner actions ----- */
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: { user } } = await admin.auth.getUser(jwt)
    if (!user) throw new Fail('You must be logged in.')
    const { data: me } = await admin.from('profiles').select('role').eq('id', user.id).single()
    if (me?.role !== 'owner') throw new Fail('Only the owner can use the support mailbox.')
    const body = await req.json().catch(() => ({})) as Row

    if (body.action === 'reply' || body.action === 'compose') {
      const text = String(body.text ?? '').trim()
      if (!text) throw new Fail('Write a message first.')
      if (text.length > 20_000) throw new Fail('Message too long (20,000 characters max).')
      let to: string, subject: string, threadId: string | null = null
      const headers: Record<string, string> = {}
      if (body.action === 'reply') {
        const info = await rpc('support_reply_info', { p_thread: String(body.thread_id ?? '') }) as Row | null
        if (!info) throw new Fail('Conversation not found.')
        threadId = String(body.thread_id)
        to = String(info.contact_email)
        subject = /^re\s*:/i.test(info.subject) ? info.subject : `Re: ${info.subject}`
        const refs = ((info.refs ?? []) as string[]).slice(-20)
        if (refs.length) { headers['In-Reply-To'] = refs[refs.length - 1]; headers['References'] = refs.join(' ') }
      } else {
        to = String(body.to ?? '').trim().toLowerCase()
        subject = String(body.subject ?? '').trim()
        if (!isEmail(to)) throw new Fail('Enter a valid email address.')
        if (!subject) throw new Fail('Add a subject.')
      }
      const sent = await resend('POST', '/emails', {
        from: from(), to: [to], subject: subject.slice(0, 300), text, html: toHtml(text),
        ...(Object.keys(headers).length ? { headers } : {}),
      }, { 'Idempotency-Key': `support-${user.id}-${crypto.randomUUID()}` })
      const thread = await rpc('support_store_sent', {
        p_thread: threadId, p_by: user.id, p_resend_id: String(sent.id ?? ''), p_message_id: null,
        p_to: to, p_subject: subject, p_text: text, p_from: parseAddress(from()).email,
      })
      return json({ ok: true, thread })
    }

    if (body.action === 'attachment') {
      const { data: msg } = await admin.from('support_messages').select('resend_id, direction').eq('id', String(body.message_id ?? '')).maybeSingle()
      if (!msg?.resend_id || msg.direction !== 'in') throw new Fail('Attachment not found.')
      const res = await resend('GET', `/emails/receiving/${encodeURIComponent(msg.resend_id)}/attachments?limit=100`)
      const a = ((res.data ?? []) as Row[]).find((x) => x.id === body.attachment_id)
      if (!a?.download_url) throw new Fail('This attachment is no longer available (Resend keeps files for 30 days).')
      return json({ ok: true, url: a.download_url, filename: a.filename })
    }

    throw new Fail('Unknown action.')
  } catch (e) {
    return json({ error: e instanceof Fail ? e.message : `Server error: ${(e as Error).message ?? e}` }, e instanceof Fail ? 400 : 500)
  }
})
