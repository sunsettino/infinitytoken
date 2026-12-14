// Supabase Edge Function "paypal" — token purchases with PayPal (Friends & Family to the site's paypal.me).
// Deploy with "Verify JWT" OFF: PayPal calls it without a login, and the claim action checks the user's session itself.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   PAYPAL_EMAIL            required: the email of the site's PayPal account. Notices for any other account are ignored
//                           (otherwise anyone could point their own PayPal's notices here).
//   DISCORD_PAYPAL_WEBHOOK  optional: Discord webhook URL; every notice and every claim is posted there as an embed.
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// PayPal → POST application/x-www-form-urlencoded (IPN). Set the notification URL in PayPal to
//   https://qygguouphtbpfleyivjt.supabase.co/functions/v1/paypal
// The notice is sent back to PayPal unchanged and only a "VERIFIED" answer is trusted. Each txn_id is recorded once.
// Site → POST { action: 'claim', tokens, email } with the user's session: count that email's payments towards the pack.
import { createClient } from 'npm:@supabase/supabase-js@2'

const VERIFY_LIVE = 'https://ipnpb.paypal.com/cgi-bin/webscr'
const VERIFY_SANDBOX = 'https://ipnpb.sandbox.paypal.com/cgi-bin/webscr'
const SITE = 'https://clutchvs.com'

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
const db = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
type Row = Record<string, unknown>

/* ---------- IPN parsing ---------- */
/** Decode a form body in the charset PayPal says it used (usually windows-1252), so names with accents stay right. */
function parseForm(raw: Uint8Array): Record<string, string> {
  const latin = new TextDecoder('latin1').decode(raw) // 1 byte = 1 char: safe to split before decoding
  const charset = /(?:^|&)charset=([^&]*)/.exec(latin)?.[1]?.toLowerCase() || 'windows-1252'
  let dec: TextDecoder
  try { dec = new TextDecoder(charset) } catch { dec = new TextDecoder('windows-1252') }
  const out: Record<string, string> = {}
  for (const part of latin.split('&')) {
    if (!part) continue
    const i = part.indexOf('=')
    const [k, v] = i < 0 ? [part, ''] : [part.slice(0, i), part.slice(i + 1)]
    const bytes = (s: string) => {
      const b: number[] = []
      const t = s.replace(/\+/g, ' ')
      for (let j = 0; j < t.length; j++) {
        if (t[j] === '%' && /^[0-9a-f]{2}$/i.test(t.slice(j + 1, j + 3))) { b.push(parseInt(t.slice(j + 1, j + 3), 16)); j += 2 } else b.push(t.charCodeAt(j) & 255)
      }
      return new Uint8Array(b)
    }
    out[dec.decode(bytes(k))] = dec.decode(bytes(v))
  }
  return out
}

/** "20:12:59 Jan 13, 2009 PST" → ISO. Falls back to now. */
function payDate(s?: string): string {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})\s+([A-Za-z]{3})\.?\s+(\d{1,2}),\s+(\d{4})\s+([A-Z]{3,4})$/.exec((s ?? '').trim())
  if (!m) return new Date().toISOString()
  const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[4].toLowerCase())
  const off = m[7] === 'PDT' ? 7 : 8 // PayPal sends Pacific time
  if (mon < 0) return new Date().toISOString()
  return new Date(Date.UTC(+m[6], mon, +m[5], +m[1] + off, +m[2], +m[3])).toISOString()
}
const num = (s?: string) => (s == null || s === '' || isNaN(Number(s)) ? null : Number(s))

/* ---------- Discord ---------- */
const eur = (v: unknown, cur = 'EUR') => `${cur === 'EUR' ? '€' : ''}${Number(v ?? 0).toFixed(2)}${cur === 'EUR' ? '' : ' ' + cur}`
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)
const clip = (s: string, n = 1000) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const COLOR = { ok: 0x22c55e, part: 0xf59e0b, wait: 0x3b82f6, bad: 0xef4444, info: 0x8b5cf6 }

async function discord(embed: Row) {
  const url = Deno.env.get('DISCORD_PAYPAL_WEBHOOK')
  if (!url) return
  try {
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ username: 'ClutchVS Payments', allowed_mentions: { parse: [] }, embeds: [{ ...embed, footer: { text: 'ClutchVS · PayPal' }, timestamp: new Date().toISOString() }] }),
    })
    if (!res.ok) console.error('discord', res.status, await res.text())
  } catch (e) { console.error('discord', e) }
}

type Order = { id: string; username: string; tokens: number; price_eur: number; received_eur: number; missing: number; status: string; review_reason?: string | null; payer_email: string }
const orderLine = (o: Order) =>
  `**${o.username}** · ${o.tokens} token pack\nReceived **${eur(o.received_eur)}** of ${eur(o.price_eur)}` +
  (o.status === 'paid' ? ' · ✅ credited' : o.status === 'review' ? ` · ⚠️ review: ${o.review_reason ?? ''}` : ` · ${eur(o.missing)} missing`)

function paymentEmbed(f: Record<string, string>, p: Row, out: Row, test: boolean) {
  const amount = Number(p.amount), cur = String(p.currency || '?'), fee = p.fee as number | null
  const result = String(out.result)
  const o = out.order as Order | undefined
  const reversal = result === 'reversal'
  const [title, color, outcome] =
    reversal ? [`↩️ PayPal ${String(p.payment_status).toLowerCase()}: ${eur(amount, cur)}`, COLOR.bad, o ? `Linked order flagged for review:\n${orderLine(o)}` : 'No ClutchVS order linked to the original payment.']
    : result === 'paid' ? [`✅ PayPal payment ${eur(amount, cur)}: tokens credited`, COLOR.ok, o ? orderLine(o) : '']
    : result === 'part' ? [`🟠 PayPal payment ${eur(amount, cur)}: still incomplete`, COLOR.part, o ? orderLine(o) : '']
    : result === 'extra' ? [`🟣 PayPal payment ${eur(amount, cur)}: extra on a paid order`, COLOR.info, o ? orderLine(o) : '']
    : result === 'held' ? [`⚠️ PayPal payment ${eur(amount, cur)}: on hold`, COLOR.bad, o ? orderLine(o) : '']
    : result === 'pending' ? [`⏳ PayPal payment ${eur(amount, cur)}: ${p.payment_status}`, COLOR.wait, `Not counted until PayPal marks it Completed.${f.pending_reason ? ` Reason: ${f.pending_reason}` : ''}`]
    : result === 'ignored' ? [`🚫 PayPal notice ignored: ${eur(amount, cur)}`, COLOR.bad, String(out.reason ?? '')]
    : [`💸 PayPal payment received: ${eur(amount, cur)}`, COLOR.wait, out.linked_user ? `Email already linked to **${out.linked_user}**, waiting for their claim on the site.` : 'Waiting for the payer to enter this email on the site.']
  const ff = p.ff === true
  const name = String(p.payer_name || '—')
  const fields = [
    { name: 'Amount', value: `**${eur(amount, cur)}**`, inline: true },
    { name: 'PayPal fee', value: fee == null ? '—' : eur(fee, cur), inline: true },
    { name: 'Type', value: ff ? '✅ Friends & Family' : '⚠️ Goods & Services', inline: true },
    { name: 'From', value: clip(`${name}\n${p.payer_email ?? '—'}${f.payer_status ? ` · ${f.payer_status}` : ''}${f.residence_country ? ` · ${f.residence_country}` : ''}`), inline: true },
    { name: 'Note', value: p.memo ? `⚠️ ${clip(String(p.memo), 300)}` : '✅ none', inline: true },
    { name: 'Status', value: `${p.payment_status}${f.txn_type ? ` · ${f.txn_type}` : ''}`, inline: true },
    { name: 'Paid at', value: `<t:${unix(String(p.paid_at))}:F> (<t:${unix(String(p.paid_at))}:R>)`, inline: false },
    { name: 'Transaction', value: `\`${p.txn_id}\`${p.parent_txn_id ? `\nOriginal: \`${p.parent_txn_id}\`` : ''}`, inline: false },
  ]
  if (outcome) fields.push({ name: 'ClutchVS', value: clip(outcome), inline: false })
  const rules = [cur !== 'EUR' && 'not in EUR', !ff && 'not Friends & Family', p.memo && 'has a note'].filter(Boolean)
  return {
    title: (test ? '[TEST] ' : '') + title, color, fields,
    description: rules.length ? `⚠️ Rules not followed: ${rules.join(', ')}.` : undefined,
    url: `https://www.paypal.com/activity/payment/${p.txn_id}`,
  }
}

/* ---------- IPN handler ---------- */
async function ipn(req: Request) {
  const raw = new Uint8Array(await req.arrayBuffer())
  const f = parseForm(raw)
  const test = f.test_ipn === '1'
  // 1. ask PayPal whether it really sent this notice (the body goes back unchanged)
  const body = new Uint8Array(raw.length + 21)
  body.set(new TextEncoder().encode('cmd=_notify-validate&')); body.set(raw, 21)
  const check = await fetch(test ? VERIFY_SANDBOX : VERIFY_LIVE, {
    method: 'POST', body, signal: AbortSignal.timeout(20_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ClutchVS-IPN' },
  }).then((r) => r.text()).catch(() => 'ERROR')
  if (check.trim() !== 'VERIFIED') {
    if (check.trim() === 'INVALID') { console.warn('IPN INVALID', f.txn_id); return new Response('ok') } // fake: drop it
    return new Response('retry', { status: 500 }) // PayPal unreachable: PayPal sends the notice again later
  }

  // 2. only payments to the site's own PayPal account (checked after the sandbox test below)
  const mine = env('PAYPAL_EMAIL').trim().toLowerCase()
  const to = [f.receiver_email, f.business].filter(Boolean).map((s) => s.trim().toLowerCase())
  const p = {
    txn_id: f.txn_id, payment_status: f.payment_status ?? '', txn_type: f.txn_type ?? null,
    amount: num(f.mc_gross ?? f.payment_gross), fee: num(f.mc_fee ?? f.payment_fee), currency: (f.mc_currency ?? '').toUpperCase(),
    ff: (num(f.mc_fee ?? f.payment_fee) ?? 0) === 0, // Friends & Family: the receiver pays no fee
    payer_email: f.payer_email ?? null, payer_name: [f.first_name, f.last_name].filter(Boolean).join(' ') || f.payer_business_name || null,
    payer_id: f.payer_id ?? null, memo: f.memo ?? null, parent_txn_id: f.parent_txn_id ?? null, paid_at: payDate(f.payment_date), raw: f,
  }
  if (!p.txn_id || p.amount == null) {
    // not a payment (e.g. a profile or dispute notice): just show it
    await discord({ title: `ℹ️ PayPal notice: ${f.txn_type ?? f.case_type ?? 'other'}`, color: COLOR.info, description: clip('```' + JSON.stringify(f, null, 1) + '```', 3500) })
    return new Response('ok')
  }
  if (test) { // PayPal's IPN simulator: show it, never credit
    await discord(paymentEmbed(f, p, { result: 'ignored', reason: 'Test notice from the PayPal sandbox / IPN simulator: nothing recorded.' }, true))
    return new Response('ok')
  }
  if (!to.includes(mine)) {
    await discord(paymentEmbed(f, p, { result: 'ignored', reason: `Sent to another PayPal account (${to.join(', ') || 'unknown'}), not ours.` }, test))
    return new Response('ok')
  }

  // 3. record it (each txn_id once) and count it if the email already has an unfinished order
  const { data: out, error } = await db().rpc('paypal_record', { p })
  if (error) { console.error('paypal_record', error); return new Response('retry', { status: 500 }) }
  if ((out as Row).result !== 'duplicate') await discord(paymentEmbed(f, p, out as Row, false))
  return new Response('ok')
}

/* ---------- claim from the site ---------- */
async function claim(req: Request, body: Row) {
  const sb = db()
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: { user } } = await sb.auth.getUser(jwt)
  if (!user) throw new Fail('You must be logged in.')
  const { data, error } = await sb.rpc('paypal_claim', { p_user: user.id, p_tokens: Number(body.tokens), p_email: String(body.email ?? '') })
  if (error) throw new Fail(error.message)
  const o = data as Row
  const applied = (o.applied as { txn_id: string; amount: number; rule: string }[] | undefined) ?? []
  if (applied.length) {
    const ord = o as unknown as Order
    const st = ord.status
    await discord({
      title: st === 'paid' ? `✅ Claimed: +${ord.tokens} tokens to ${ord.username}` : st === 'review' ? `⚠️ Claimed by ${ord.username}: on hold` : `🟠 Claimed by ${ord.username}: incomplete`,
      color: st === 'paid' ? COLOR.ok : st === 'review' ? COLOR.bad : COLOR.part,
      url: `${SITE}/#/u/${encodeURIComponent(ord.username)}`,
      fields: [
        { name: 'Player', value: `**${ord.username}**`, inline: true },
        { name: 'Pack', value: `${ord.tokens} tokens · ${eur(ord.price_eur)}`, inline: true },
        { name: 'PayPal email', value: ord.payer_email, inline: true },
        { name: 'Payments counted', value: clip(applied.map((a) => `\`${a.txn_id}\` ${eur(a.amount)} → ${a.rule}`).join('\n')), inline: false },
        { name: 'Order', value: clip(orderLine(ord)), inline: false },
      ],
    })
  }
  delete o.applied
  return json(o)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return new Response('ClutchVS PayPal endpoint', { status: 200 })
  try {
    if ((req.headers.get('Content-Type') ?? '').includes('application/x-www-form-urlencoded')) return await ipn(req)
    const body = await req.json().catch(() => ({})) as Row
    if (body.action === 'claim') return await claim(req, body)
    throw new Fail('Unknown action.')
  } catch (e) {
    const msg = e instanceof Fail ? e.message : 'Something went wrong. Try again.'
    if (!(e instanceof Fail)) console.error(e)
    return json({ error: msg }, 400)
  }
})
