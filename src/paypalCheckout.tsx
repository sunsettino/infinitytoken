import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { Copy } from './checkout'
import { PAYPAL_ME, paypalMeUrl } from './config'
import { errMsg, useAuth, useToast } from './lib'
import { Tok, TokenIcon } from './token'
import type { PaypalOrder } from './types'

/**
 * Token checkout with PayPal: the user sends the exact price as Friends & Family (no note) to the site's paypal.me,
 * then types the PayPal email they paid from. PayPal notifies our server of every payment; the server counts the
 * payments from that email (each PayPal transaction only once). Too little = "€X missing" until the rest arrives.
 */
const RETRY_MS = 10_000
const MAX_TRIES = 30 // ~5 minutes of automatic checks after "Confirm payment"
const eur = (v: number) => `€${v.toFixed(2)}`
export const paypalEnabled = () => !!PAYPAL_ME || api.isDemo
const meName = () => PAYPAL_ME || 'clutchvs-demo'

export const PaypalIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#fff" />
    <path d="M12.4 25.5H8.6c-.4 0-.6-.3-.6-.7L10.7 7.6c.1-.4.4-.6.8-.6h6.8c3.9 0 6.1 2 5.6 5.3-.6 3.9-3.3 5.8-7.2 5.8h-2.4c-.4 0-.7.3-.8.7z" fill="#003087" />
    <path d="M14.9 26.5h-3.1c-.3 0-.5-.3-.5-.6l.3-1.9 1-6.6c.1-.4.4-.7.8-.7h2.4c3.9 0 6.6-1.9 7.2-5.8 1.8 1 2.6 2.8 2.2 5.2-.6 3.6-3 5.4-6.6 5.4h-1.6c-.4 0-.7.3-.8.7z" fill="#0070e0" />
  </svg>
)

export function PaypalRules({ compact }: { compact?: boolean }) {
  return (
    <ul className={`pay-rules ${compact ? 'compact' : ''}`}>
      <li>Send to <b>paypal.me/{meName()}</b> only.</li>
      <li>Choose <b>Friends &amp; Family</b>. Goods &amp; Services payments are held for a manual check.</li>
      <li><b>Write no note</b> in the payment.</li>
      <li>Send the <b>exact amount</b> in <b>euros</b>. Too little: nothing until the rest arrives from the same PayPal. Too much: only the tokens of your pack.</li>
      <li>Payments that don't follow these rules are <b>not refunded</b>.</li>
    </ul>
  )
}

export function PaypalCheckout({ tokens, initial, onClose }: { tokens: number; initial?: PaypalOrder | null; onClose: () => void }) {
  const { refresh } = useAuth()
  const toast = useToast()
  const [stage, setStage] = useState<'intro' | 'claim'>(initial ? 'claim' : 'intro')
  const [order, setOrder] = useState<PaypalOrder | null>(initial ?? null)
  const [agree, setAgree] = useState(false)
  const [email, setEmail] = useState(initial?.payer_email ?? '')
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(0) // automatic checks left while no payment has arrived yet
  const [nextIn, setNextIn] = useState(RETRY_MS / 1000)
  const [err, setErr] = useState<string | null>(null)
  const lastStatus = useRef(order?.status)
  const price = order ? order.missing : tokens
  const done = order?.status === 'paid' || order?.status === 'review' || order?.status === 'closed'

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const claim = useCallback(async (auto = false) => {
    if (!email.trim()) { setErr('Enter the email of the PayPal account you paid from.'); return }
    setBusy(true); if (!auto) setErr(null)
    try {
      const r = await api.paypalClaim(tokens, email)
      if (r.status === 'waiting') {
        setWaiting((w) => (auto ? w - 1 : MAX_TRIES))
      } else {
        setOrder(r); setWaiting(0); setErr(null)
        if (r.status !== lastStatus.current) refresh()
        lastStatus.current = r.status
      }
    } catch (e) { setErr(errMsg(e)); setWaiting(0) } finally { setBusy(false); setNextIn(RETRY_MS / 1000) }
  }, [email, tokens, refresh])

  // automatic checks: while waiting for PayPal's notice, and while an incomplete order waits for the rest
  const watching = (waiting > 0 || order?.status === 'underpaid') && !done
  useEffect(() => {
    if (!watching) return
    const t = setInterval(() => setNextIn((n) => (n <= 1 ? 0 : n - 1)), 1000)
    return () => clearInterval(t)
  }, [watching])
  useEffect(() => {
    if (!watching || nextIn !== 0 || busy) return
    if (order?.status === 'underpaid') {
      api.paypalOrders().then((list) => {
        const o = list.find((x) => x.id === order.id)
        if (o) { setOrder(o); if (o.status !== lastStatus.current) { refresh(); lastStatus.current = o.status } }
      }).catch(() => {}).finally(() => setNextIn(RETRY_MS / 1000))
    } else claim(true)
  }, [watching, nextIn, busy, order, claim, refresh])

  const simulate = async (amount: number, opts?: { gs?: boolean; note?: string }) => {
    if (!api.paypalSimulate) return
    const mail = email.trim() || 'you@example.com'
    if (!email.trim()) setEmail(mail)
    try { await api.paypalSimulate(mail, amount, opts); toast(`Demo: PayPal notified a payment of ${eur(amount)} from ${mail}`) } catch (e) { toast(errMsg(e), 'err') }
  }

  const openPaypal = (amount: number) => (
    api.isDemo && !PAYPAL_ME
      ? <button type="button" className="btn btn-pp" onClick={() => { setStage('claim'); toast('Demo: no real PayPal. Simulate the payment below.') }}><PaypalIcon size={18} /> Open PayPal · {eur(amount)}</button>
      : <a className="btn btn-pp" href={paypalMeUrl(amount)} target="_blank" rel="noreferrer" onClick={() => setStage('claim')}><PaypalIcon size={18} /> Open PayPal · {eur(amount)}</a>
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal pay-modal" role="dialog" aria-modal="true" aria-labelledby="pp-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="pp-title" className="pay-title"><TokenIcon size={26} /> Buy {tokens} tokens</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {done && order ? (
          /* ---------- done: credited or on hold ---------- */
          <>
            {order.status === 'paid' ? (
              <div className="pay-done">
                <span className="pay-done-icon">✓</span>
                <b>Payment received!</b>
                <div className="pay-done-amount cash">+<Tok v={order.credited} size={22} /></div>
                <p className="muted small">
                  {order.received_eur > order.price_eur
                    ? `You sent ${eur(order.received_eur)}, more than the ${eur(order.price_eur)} needed: you get the ${order.tokens} tokens of your pack, the extra is not refunded.`
                    : `Received ${eur(order.received_eur)} from ${order.payer_email}. The tokens are on your balance.`}
                </p>
              </div>
            ) : (
              <div className="pay-done review">
                <span className="pay-done-icon">!</span>
                <b>{order.status === 'closed' ? 'Payment closed' : 'Payment on hold'}</b>
                <p className="muted">{order.review_reason ? `${order.review_reason}. ` : ''}Staff will check it and decide. No action needed from you.</p>
              </div>
            )}
            <div className="row gap-sm end">
              <Link to="/dashboard?tab=wallet" className="btn btn-ghost" onClick={onClose}>Open wallet</Link>
              <button className="btn btn-primary" onClick={onClose}>Done</button>
            </div>
          </>
        ) : stage === 'intro' ? (
          /* ---------- 1. what to send, the rules ---------- */
          <>
            <div className="pay-summary">
              <div><small className="muted">You get</small><b className="cash"><Tok v={tokens * 100} size={20} /></b></div>
              <div className="pay-arrow" aria-hidden="true">→</div>
              <div className="right"><small className="muted">You pay</small><b>{eur(tokens)}</b><small className="muted">with PayPal</small></div>
            </div>
            <div className="pay-method pp">
              <PaypalIcon size={34} />
              <div className="grow"><b>PayPal</b><small className="muted">Friends &amp; Family · paypal.me/{meName()}</small></div>
              <span className="pay-chip">Exact amount</span>
            </div>
            <div className="pay-how">
              <b>How it works</b>
              <ol>
                <li>Open PayPal and send <b>exactly {eur(tokens)}</b> to <b>paypal.me/{meName()}</b> as <b>Friends &amp; Family</b>, with <b>no note</b>.</li>
                <li>Come back here and type the <b>email of the PayPal account</b> you paid from.</li>
                <li>As soon as PayPal tells us about your payment the tokens land on your balance (usually within a minute).</li>
              </ol>
            </div>
            <div className="pay-warn">
              <b>⚠ Read before paying</b>
              <PaypalRules />
            </div>
            <label className="pay-agree">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>I'll send <b>{eur(tokens)}</b> as <b>Friends &amp; Family</b> with <b>no note</b>, and I accept the <Link to="/terms#token-purchases" className="link" onClick={onClose}>payment rules</Link>.</span>
            </label>
            <div className={`pp-go ${agree ? '' : 'off'}`} aria-disabled={!agree}>{openPaypal(tokens)}</div>
            <button className="btn btn-ghost btn-block" disabled={!agree} onClick={() => setStage('claim')}>I've already paid</button>
          </>
        ) : (
          /* ---------- 2. which PayPal paid: email, then automatic checks ---------- */
          <>
            <div className="pay-amount pp">
              <small className="muted">{order ? 'Still to send' : 'Send exactly'}</small>
              <div className="pay-amount-row">
                <span className="pay-amount-big"><PaypalIcon size={26} /> {eur(price)}</span>
                <Copy text={price.toFixed(2)} label="Amount" />
              </div>
              <small className="muted">to <b>paypal.me/{meName()}</b> · Friends &amp; Family · no note
                {order && <> · received {eur(order.received_eur)} of {eur(order.price_eur)}</>}</small>
            </div>

            {order?.status === 'underpaid' ? (
              <>
                <div className="pay-status">
                  <span className="pay-spinner" aria-hidden="true" />
                  <div className="grow">
                    <b>Payment incomplete: {eur(order.missing)} missing</b>
                    <small className="muted">Send the rest from <b>{order.payer_email}</b>. It's counted automatically, no need to come back.</small>
                  </div>
                  <small className="muted pay-next" aria-live="off">{busy ? 'checking…' : `next check ${nextIn}s`}</small>
                </div>
                {openPaypal(order.missing)}
              </>
            ) : (
              <>
                <label className="pp-field">
                  <span>Email of the PayPal account you paid from</span>
                  <input type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" value={email} disabled={waiting > 0}
                    onChange={(e) => { setEmail(e.target.value); setErr(null) }} onKeyDown={(e) => { if (e.key === 'Enter') claim() }} />
                  <small className="muted">Used only to find your payment. One PayPal email can be used by one ClutchVS account.</small>
                </label>
                {waiting > 0 ? (
                  <div className="pay-status">
                    <span className="pay-spinner" aria-hidden="true" />
                    <div className="grow">
                      <b>Looking for your payment…</b>
                      <small className="muted">No payment from {email.trim()} yet. PayPal usually tells us within a minute: we keep checking.</small>
                    </div>
                    <small className="muted pay-next" aria-live="off">{busy ? 'checking…' : `next check ${nextIn}s`}</small>
                  </div>
                ) : null}
                {err && <p className="form-error">{err}</p>}
                <div className="row gap-sm pay-actions">
                  <button className="btn btn-ghost" onClick={() => { setStage('intro'); setWaiting(0) }}>Back</button>
                  {waiting > 0
                    ? <button className="btn btn-ghost grow" onClick={() => setWaiting(0)}>Change email</button>
                    : <button className="btn btn-primary grow" disabled={busy || !email.trim()} onClick={() => claim()}>{busy ? 'Checking…' : 'Confirm payment'}</button>}
                </div>
                {waiting === 0 && !order && <div className="pp-notyet"><small className="muted">Not paid yet?</small>{openPaypal(tokens)}</div>}
              </>
            )}
            {err && order && <p className="form-error">{err}</p>}

            {api.isDemo && api.paypalSimulate && (
              <div className="pay-demo">
                <small className="muted">Demo: no real PayPal. Pretend PayPal notified a payment from {email.trim() || 'you@example.com'}:</small>
                <div className="row gap-sm wrap-row">
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(price)}>Exact {eur(price)}</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(Math.max(1, Math.floor(price / 2)))}>Too little</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(price, { gs: true })}>Goods &amp; Services</button>
                </div>
              </div>
            )}
            <div className="pay-warn compact"><PaypalRules compact /></div>
            <p className="muted small pay-foot">You can close this window: payments are recorded as soon as PayPal sends them. To finish later, pick the same pack and enter the same email.</p>
          </>
        )}
      </div>
    </div>
  )
}
