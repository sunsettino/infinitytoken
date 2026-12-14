// Supabase Edge Function "crypto" — token purchases with USDC on Solana through CryptAPI.
// No secrets needed: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// Optional secret SOLANA_RPC_URL: your own Solana RPC (e.g. Helius/QuickNode) if the public ones rate-limit.
// Optional secret DISCORD_USDC_WEBHOOK (falls back to DISCORD_PAYPAL_WEBHOOK): every credited payment is posted there as an embed.
// Deploy with "Verify JWT" OFF: the function checks the caller's session itself.
//
// POST { action: 'quote' }                 live price: how much USDC each pack costs right now
// POST { action: 'create', tokens }        new order (or the open one for that pack): deposit address + amount + QR
// POST { action: 'status', order }         re-quote while waiting, look for payments, credit verified ones
// POST { action: 'reconcile' }             called every minute by pg_cron: checks all open orders
//
// Nothing that arrives from outside is trusted: payments are read from CryptAPI's API over HTTPS (webhooks are not used)
// and credited only when the Solana blockchain shows the USDC in the site wallet. crypto_credit() credits each
// incoming transaction once. Payments to an order add up; the pack is credited once the total reaches the amount.
import { createClient } from 'npm:@supabase/supabase-js@2'

/** Site wallet (USDC on Solana). Every payment is forwarded here by CryptAPI. */
const PAYOUT_ADDRESS = 'Bu9qnQmVexW3m8t1gMmHXScWnrB4qFGJVowfBctmauBV'
/** USDC token on Solana (Circle). */
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const TICKER = 'sol/usdc'
const CRYPTAPI = 'https://api.cryptapi.io'
/** Callbacks must use a domain verified at cryptapi.io/verify_domain. They are never processed (see above):
 *  the URL just identifies the order at CryptAPI and holds a secret key so nobody else can read its logs. */
const CALLBACK_BASE = 'https://clutchvs.com/pay/callback'
const PACKS = [5, 10, 20, 50, 100] // tokens; 1 token = €1
const QUOTE_EVERY_MS = 60_000
const RPCS = [Deno.env.get('SOLANA_RPC_URL'), 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(Boolean) as string[]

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
type Db = ReturnType<typeof db>
type Row = Record<string, unknown>

async function cryptapi(path: string, params: Record<string, string> = {}) {
  const url = `${CRYPTAPI}/${path}/?${new URLSearchParams(params)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.status === 'error') throw new Fail(`Payment provider error: ${data.error ?? res.status}`)
  return data
}

/* ---------- price ---------- */
let infoCache: { at: number; eur: number; updated: string; min: number } | null = null
async function price() {
  if (infoCache && Date.now() - infoCache.at < 30_000) return infoCache
  const info = await cryptapi(`${TICKER}/info`)
  const eur = Number(info.prices?.EUR) // EUR value of 1 USDC
  if (!(eur > 0.5 && eur < 2)) throw new Fail('USDC price unavailable, try again in a minute.')
  infoCache = { at: Date.now(), eur, updated: info.prices_updated ?? new Date().toISOString(), min: Number(info.minimum_transaction_coin ?? 1) }
  return infoCache
}
/** USDC to send for a price in EUR, rounded UP to the cent so the user never falls short. */
const usdcFor = (eurPrice: number, eurPerUsdc: number) => Math.ceil((eurPrice / eurPerUsdc) * 100 - 1e-9) / 100

/* ---------- Solana: did the USDC really reach the site wallet? ---------- */
async function rpc(method: string, params: unknown[]) {
  let last: unknown
  for (const url of RPCS) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) })
      const data = await res.json()
      if (data.error) throw new Error(data.error.message)
      return data.result
    } catch (e) { last = e }
  }
  throw new Fail(`Solana RPC unavailable (${last instanceof Error ? last.message : last})`)
}
type TokenBal = { owner?: string; mint: string; uiTokenAmount: { amount: string } }
/** 'ok' when txid_out is finalized, succeeded and moved at least `forwarded` USDC into the site wallet. */
async function verifyOnChain(txid: string, forwarded: number): Promise<'ok' | 'wait' | 'bad'> {
  const tx = await rpc('getTransaction', [txid, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }])
  if (!tx) return 'wait' // not finalized yet (or not found yet)
  if (tx.meta?.err) return 'bad'
  const sum = (list: TokenBal[] = []) => list.filter((b) => b.owner === PAYOUT_ADDRESS && b.mint === USDC_MINT).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n)
  const delta = sum(tx.meta?.postTokenBalances) - sum(tx.meta?.preTokenBalances) // raw units, 6 decimals
  const need = BigInt(Math.floor(forwarded * 1e6)) - 1n
  return delta >= need && delta > 0n ? 'ok' : 'bad'
}

/** The wallet that sent the USDC of txid_in: the owner whose USDC balance went down (else the fee payer). */
async function senderWallet(txid: string): Promise<string | null> {
  try {
    const tx = await rpc('getTransaction', [txid, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }])
    if (!tx) return null
    const pre = (tx.meta?.preTokenBalances ?? []) as TokenBal[], post = (tx.meta?.postTokenBalances ?? []) as TokenBal[]
    const amt = (list: TokenBal[], owner?: string) => list.filter((b) => b.owner === owner && b.mint === USDC_MINT).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n)
    const from = pre.filter((b) => b.mint === USDC_MINT && b.owner && amt(post, b.owner) < amt(pre, b.owner)).map((b) => b.owner!)[0]
    if (from) return from
    const keys = tx.transaction?.message?.accountKeys as ({ pubkey: string; signer?: boolean } | string)[] | undefined
    const k = keys?.[0]
    return typeof k === 'string' ? k : k?.pubkey ?? null
  } catch (e) { console.error('senderWallet', txid, e); return null }
}

/* ---------- Discord ---------- */
const short = (s: string, n = 6) => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s)
async function discordPayment(sb: Db, orderId: unknown, txIn: string, txOut: string, value: number, result: string) {
  const url = Deno.env.get('DISCORD_USDC_WEBHOOK') ?? Deno.env.get('DISCORD_PAYPAL_WEBHOOK')
  if (!url) return
  try {
    const { data: o } = await sb.from('crypto_orders').select('user_id, tokens, quote_usdc, received_usdc, rate_eur, status').eq('id', String(orderId)).single()
    const { data: p } = await sb.from('crypto_payments').select('rule').eq('txid_in', txIn).maybeSingle()
    const { data: u } = o ? await sb.from('profiles').select('username').eq('id', o.user_id).single() : { data: null }
    const from = await senderWallet(txIn)
    const rule = result === 'review' ? 'review' : String(p?.rule ?? '')
    const usd = (v: unknown) => `${Number(v ?? 0).toFixed(2)} USDC`
    const eur = o ? ` (≈ €${(value * Number(o.rate_eur)).toFixed(2)})` : ''
    const [title, color] =
      rule === 'paid' ? [`✅ USDC payment ${usd(value)}: tokens credited`, 0x22c55e]
      : rule === 'part' ? [`🟠 USDC payment ${usd(value)}: still incomplete`, 0xf59e0b]
      : rule === 'extra' ? [`🟣 USDC payment ${usd(value)}: extra on a paid order`, 0x8b5cf6]
      : [`⚠️ USDC payment ${usd(value)}: on hold for review`, 0xef4444]
    const order = !o ? '—' : `${o.tokens} token pack · received **${usd(o.received_usdc)}** of ${usd(o.quote_usdc)}` +
      (o.status === 'paid' ? ' · ✅ credited' : o.status === 'review' ? ' · ⚠️ review' : ` · ${usd(Math.max(0, Number(o.quote_usdc) - Number(o.received_usdc)))} missing`)
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ username: 'ClutchVS Payments', allowed_mentions: { parse: [] }, embeds: [{
        title, color, url: `https://solscan.io/tx/${txIn}`,
        fields: [
          { name: 'Player', value: u?.username ? `**${u.username}**` : '—', inline: true },
          { name: 'Amount', value: `**${usd(value)}**${eur}`, inline: true },
          { name: 'Network', value: 'Solana · USDC', inline: true },
          { name: 'From wallet', value: from ? `[${short(from)}](https://solscan.io/account/${from})\n\`${from}\`` : 'unknown', inline: false },
          { name: 'Transaction', value: `[${short(txIn, 8)}](https://solscan.io/tx/${txIn}) · forwarded to our wallet: [${short(txOut, 8)}](https://solscan.io/tx/${txOut})`, inline: false },
          { name: 'Order', value: order, inline: false },
        ],
        footer: { text: 'ClutchVS · USDC' }, timestamp: new Date().toISOString(),
      }] }),
    })
    if (!res.ok) console.error('discord', res.status, await res.text())
  } catch (e) { console.error('discord', e) }
}

/* ---------- orders ---------- */
const PUBLIC_COLS = 'id, user_id, tokens, price_eur, address_in, qr, quote_usdc, rate_eur, quoted_at, status, received_usdc, credited, created_at, paid_at'
async function publicOrder(sb: Db, id: string) {
  const { data: o } = await sb.from('crypto_orders').select(PUBLIC_COLS).eq('id', id).single()
  const { data: payments } = await sb.from('crypto_payments').select('txid_in, value_usdc, status, rule, credited, created_at, credited_at').eq('order_id', id).order('created_at')
  return { ...o, payments: payments ?? [] }
}

/** Read this order's payments from CryptAPI and credit the ones verified on-chain. */
async function reconcile(sb: Db, o: Row) {
  await sb.from('crypto_orders').update({ checked_at: new Date().toISOString() }).eq('id', o.id)
  const logs = await cryptapi(`${TICKER}/logs`, { callback: String(o.callback_url) }).catch((e) => {
    if (/not found|no callback|does not exist/i.test(String(e?.message))) return null // nothing paid yet
    throw e
  })
  if (!logs) return
  // the address must be the one we handed out, forwarding to the site wallet
  if (logs.address_in && logs.address_in !== o.address_in) throw new Fail('Deposit address mismatch.')
  if (logs.address_out && logs.address_out !== PAYOUT_ADDRESS) throw new Fail('Payout address mismatch.')
  for (const c of (logs.callbacks ?? []) as Row[]) {
    const txIn = String(c.txid_in ?? '')
    const value = Number(c.value_coin)
    if (!txIn || !(value > 0)) continue
    if (c.coin && !String(c.coin).toLowerCase().includes('usdc')) continue // only USDC is accepted
    const result = String(c.result ?? '')
    if (['pending', 'received', 'waiting'].includes(result)) {
      await sb.rpc('crypto_record_pending', { p_order: o.id, p_txid_in: txIn, p_value: value })
    } else if (['sent', 'done'].includes(result) && c.txid_out) {
      const forwarded = Number(c.value_forwarded_coin ?? 0)
      const check = await verifyOnChain(String(c.txid_out), forwarded)
      if (check === 'wait') { await sb.rpc('crypto_record_pending', { p_order: o.id, p_txid_in: txIn, p_value: value }); continue }
      if (check === 'bad') { console.error('on-chain check failed', o.id, txIn, c.txid_out); continue }
      // already counted (or held) on an earlier check: nothing new to credit or announce
      const { data: seen } = await sb.from('crypto_payments').select('status').eq('txid_in', txIn).maybeSingle()
      if (seen && seen.status !== 'pending') continue
      const { data: result, error } = await sb.rpc('crypto_credit', { p_order: o.id, p_txid_in: txIn, p_value: value, p_txid_out: String(c.txid_out), p_forwarded: forwarded })
      if (error) console.error('crypto_credit', o.id, txIn, error.message)
      else await discordPayment(sb, o.id, txIn, String(c.txid_out), value, String(result))
    }
  }
}

/** How often an order is looked at again, by age: fresh orders every minute, old ones less often. */
const due = (o: Row) => {
  const age = Date.now() - new Date(String(o.created_at)).getTime()
  const last = o.checked_at ? Date.now() - new Date(String(o.checked_at)).getTime() : Infinity
  const every = age < 2 * 3600e3 ? 50e3 : age < 48 * 3600e3 ? 10 * 60e3 : 60 * 60e3
  return last >= every
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const sb = db()
    const body = await req.json().catch(() => ({}))
    const action = String(body.action ?? '')

    if (action === 'quote') {
      const p = await price()
      return json({ rate_eur: p.eur, updated: p.updated, min_usdc: p.min, packs: PACKS.map((t) => ({ tokens: t, eur: t, usdc: usdcFor(t, p.eur) })) })
    }

    if (action === 'reconcile') {
      // open orders of the last 14 days, plus paid ones of the last day (to record extra payments)
      const since = new Date(Date.now() - 14 * 86400e3).toISOString()
      const { data: open } = await sb.from('crypto_orders').select('id, address_in, callback_url, created_at, checked_at, status')
        .in('status', ['awaiting', 'confirming', 'underpaid']).gte('created_at', since).order('checked_at', { ascending: true, nullsFirst: true }).limit(200)
      const { data: recent } = await sb.from('crypto_orders').select('id, address_in, callback_url, created_at, checked_at, status')
        .eq('status', 'paid').gte('paid_at', new Date(Date.now() - 86400e3).toISOString()).limit(100)
      const todo = [...(open ?? []), ...(recent ?? [])].filter(due).slice(0, 25)
      let done = 0
      for (const o of todo) { try { await reconcile(sb, o); done++ } catch (e) { console.error('reconcile', o.id, e) } }
      return json({ checked: done })
    }

    // everything else needs a logged-in user
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: { user } } = await sb.auth.getUser(jwt)
    if (!user) throw new Fail('You must be logged in.')

    if (action === 'create') {
      const tokens = Number(body.tokens)
      if (!PACKS.includes(tokens)) throw new Fail('Choose a token pack.')
      // an unfinished order for the same pack (not paid yet, or paid too little): reopen it, same address and amount
      const { data: open } = await sb.from('crypto_orders').select('id').eq('user_id', user.id).eq('tokens', tokens).in('status', ['awaiting', 'confirming', 'underpaid'])
        .gte('created_at', new Date(Date.now() - 14 * 86400e3).toISOString()).order('created_at', { ascending: false }).limit(1)
      if (open?.[0]) return json(await publicOrder(sb, open[0].id as string))
      // anti-spam: at most 5 orders waiting for payment per user
      const { count } = await sb.from('crypto_orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'awaiting')
      if ((count ?? 0) >= 5) throw new Fail('You already have 5 payments waiting. Finish or wait for one of them first.')

      const p = await price()
      const id = crypto.randomUUID()
      const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')
      const callback = `${CALLBACK_BASE}?o=${id}&k=${key}`
      const created = await cryptapi(`${TICKER}/create`, { callback, address: PAYOUT_ADDRESS, pending: '1', json: '1' })
      if (created.address_out && created.address_out !== PAYOUT_ADDRESS) throw new Fail('Payout address mismatch.')
      // QR of the address only: the user picks USDC and types the amount (a QR with an amount can make some wallets send SOL)
      const qr = await cryptapi(`${TICKER}/qrcode`, { address: created.address_in, size: '300' }).then((q) => q.qr_code as string).catch(() => null)
      const { error } = await sb.from('crypto_orders').insert({
        id, user_id: user.id, tokens, price_eur: tokens, address_in: created.address_in, address_out: PAYOUT_ADDRESS, callback_url: callback,
        qr, quote_usdc: usdcFor(tokens, p.eur), rate_eur: p.eur, quoted_at: new Date().toISOString(),
      })
      if (error) throw new Fail(error.message)
      return json(await publicOrder(sb, id))
    }

    if (action === 'status') {
      const { data: o } = await sb.from('crypto_orders').select('*').eq('id', String(body.order ?? '')).eq('user_id', user.id).maybeSingle()
      if (!o) throw new Fail('Payment not found.')
      // live amount: re-quote while nothing has been paid yet
      if (o.status === 'awaiting' && Date.now() - new Date(o.quoted_at).getTime() > QUOTE_EVERY_MS) {
        const { count } = await sb.from('crypto_payments').select('txid_in', { count: 'exact', head: true }).eq('order_id', o.id)
        if (!count) {
          const p = await price()
          await sb.from('crypto_orders').update({ quote_usdc: usdcFor(Number(o.price_eur), p.eur), rate_eur: p.eur, quoted_at: new Date().toISOString() }).eq('id', o.id)
        }
      }
      if (!o.checked_at || Date.now() - new Date(o.checked_at).getTime() > 10_000) {
        try { await reconcile(sb, o) } catch (e) { console.error('status reconcile', o.id, e) }
      }
      return json(await publicOrder(sb, o.id))
    }

    throw new Fail('Unknown action.')
  } catch (e) {
    const msg = e instanceof Fail ? e.message : 'Something went wrong. Try again.'
    if (!(e instanceof Fail)) console.error(e)
    return json({ error: msg }, 400)
  }
})
