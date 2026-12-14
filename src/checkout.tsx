import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { ago, errMsg, useAuth, useToast } from './lib'
import { Tok, TokenIcon } from './token'
import type { CryptoOrder, CryptoQuote } from './types'

/**
 * Token checkout: USDC on the Solana network (CryptAPI).
 * The amount is re-quoted by the server while waiting; the page checks for the payment every 15 s
 * (and the server checks every minute even when this page is closed).
 */
const POLL_MS = 15_000
const FINAL = ['paid', 'review']
export const usdc = (v: number) => v.toFixed(2)

export const UsdcIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="16" fill="#2775ca" />
    <path d="M20.2 18.4c0-2.2-1.3-3-4-3.3-1.9-.3-2.3-.8-2.3-1.7s.7-1.5 1.9-1.5c1.1 0 1.8.4 2.1 1.3.1.2.2.3.4.3h1c.2 0 .4-.2.4-.4v-.1c-.3-1.3-1.3-2.3-2.7-2.4V9.2c0-.2-.2-.4-.5-.4h-.9c-.2 0-.4.2-.5.4v1.4c-1.8.3-3 1.5-3 3 0 2.1 1.3 2.9 4 3.2 1.8.3 2.3.7 2.3 1.8 0 1-.9 1.7-2.1 1.7-1.6 0-2.2-.7-2.4-1.6 0-.2-.2-.3-.4-.3h-1.1c-.2 0-.4.2-.4.4v.1c.3 1.5 1.2 2.5 3.1 2.8v1.4c0 .2.2.4.5.4h.9c.2 0 .4-.2.5-.4v-1.4c1.9-.3 3.1-1.6 3.1-3.3z" fill="#fff" />
    <path d="M12.9 24.9c-4.8-1.7-7.3-7-5.5-11.8.9-2.6 3-4.6 5.5-5.5.2-.1.4-.3.4-.6v-.8c0-.2-.1-.4-.4-.4h-.1C7 7.6 3.9 13.6 5.7 19.4c1.1 3.4 3.7 6 7.1 7.1.2.1.5 0 .5-.2v-.9c0-.2-.2-.4-.4-.5zm6.3-18.1c-.2-.1-.5 0-.5.2v.9c0 .2.2.4.4.5 4.8 1.7 7.3 7 5.5 11.8-.9 2.6-3 4.6-5.5 5.5-.2.1-.4.3-.4.6v.8c0 .2.1.4.4.4h.1c5.7-1.8 8.8-7.8 7-13.6-1.1-3.4-3.7-6-7-7.1z" fill="#fff" />
  </svg>
)
export const SolanaIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <defs><linearGradient id="solg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#9945ff" /><stop offset="1" stopColor="#14f195" /></linearGradient></defs>
    <circle cx="16" cy="16" r="16" fill="#0b0d14" />
    <path d="M10 20.5h12.6l-2.6 2.6H7.4zM10 8.9h12.6L20 11.5H7.4zM20 14.7H7.4l2.6 2.6h12.6z" fill="url(#solg)" />
  </svg>
)

export function Copy({ text, label }: { text: string; label: string }) {
  const toast = useToast()
  const [done, setDone] = useState(false)
  return (
    <button type="button" className={`copy-btn ${done ? 'done' : ''}`} aria-label={`Copy ${label}`}
      onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); toast(`${label} copied`); setTimeout(() => setDone(false), 1600) }).catch(() => toast('Copy failed: select it and copy by hand.', 'err'))}>
      {done ? '✓ Copied' : 'Copy'}
    </button>
  )
}

function Steps({ at }: { at: number }) {
  const steps = ['Send USDC', 'Confirming', 'Tokens credited']
  return (
    <ol className="pay-steps" aria-label="Payment progress">
      {steps.map((s, i) => (
        <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span className="pay-step-dot">{i < at ? '✓' : i + 1}</span><span>{s}</span>
        </li>
      ))}
    </ol>
  )
}

export function PaymentRules({ compact }: { compact?: boolean }) {
  return (
    <ul className={`pay-rules ${compact ? 'compact' : ''}`}>
      <li><b>Only USDC on the Solana network.</b> Any other token or network (Ethereum, Base, BNB, Tron…) is lost and is not refunded.</li>
      <li><b>Send the exact amount</b> shown, to the address of <b>this</b> payment. Network fees are paid by you on top: <b>from an exchange</b> (Binance, Coinbase…) add its withdrawal fee so the exact amount arrives.</li>
      <li><b>Too little:</b> you get nothing until you send the rest to the same address; payments add up. <b>Too much</b> (or a second payment after the order is paid): you only get the tokens you paid for. Extra money is <b>not refunded</b>.</li>
      <li>Payments under 1 USDC are ignored by the network provider and lost.</li>
    </ul>
  )
}

export function CryptoCheckout({ tokens, quote, initial, onClose }: { tokens: number; quote: CryptoQuote | null; initial?: CryptoOrder | null; onClose: () => void }) {
  const { refresh } = useAuth()
  const toast = useToast()
  const [order, setOrder] = useState<CryptoOrder | null>(initial ?? null)
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [sent, setSent] = useState(false)
  const [nextIn, setNextIn] = useState(POLL_MS / 1000)
  const [err, setErr] = useState<string | null>(null)
  const lastStatus = useRef(order?.status)
  const pack = quote?.packs.find((p) => p.tokens === tokens)
  const final = !!order && FINAL.includes(order.status)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const check = useCallback(async () => {
    if (!order) return
    setChecking(true)
    try {
      const o = await api.cryptoStatus(order.id)
      setOrder(o); setErr(null)
      if (o.status !== lastStatus.current && FINAL.includes(o.status)) refresh()
      lastStatus.current = o.status
    } catch (e) { setErr(errMsg(e)) } finally { setChecking(false); setNextIn(POLL_MS / 1000) }
  }, [order, refresh])

  // live: check every 15 s while waiting (also refreshes the amount), with a visible countdown
  useEffect(() => {
    if (!order || final) return
    const t = setInterval(() => setNextIn((n) => (n <= 1 ? 0 : n - 1)), 1000)
    return () => clearInterval(t)
  }, [order, final])
  useEffect(() => { if (order && !final && nextIn === 0 && !checking) check() }, [nextIn, order, final, checking, check])

  const create = async () => {
    setBusy(true); setErr(null)
    try { const o = await api.cryptoCreate(tokens); setOrder(o); lastStatus.current = o.status } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const simulate = async (amount: number) => {
    if (!order || !api.cryptoSimulate) return
    try { await api.cryptoSimulate(order.id, amount); await check() } catch (e) { toast(errMsg(e), 'err') }
  }

  const stepAt = !order ? 0 : order.status === 'confirming' ? 1 : 0
  const underpaid = order?.status === 'underpaid'
  /** still to send: the whole amount, or the rest after a payment that was too small */
  const toSend = order ? Math.max(0, Math.ceil((order.quote_usdc - order.received_usdc) * 100 - 1e-9) / 100) : 0
  const pending = order?.payments.filter((p) => p.status === 'pending') ?? []

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal pay-modal" role="dialog" aria-modal="true" aria-labelledby="pay-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="pay-title" className="pay-title"><TokenIcon size={26} /> Buy {tokens} tokens</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {!order ? (
          /* ---------- 1. before the order: what you pay and the rules ---------- */
          <>
            <div className="pay-summary">
              <div><small className="muted">You get</small><b className="cash"><Tok v={tokens * 100} size={20} /></b></div>
              <div className="pay-arrow" aria-hidden="true">→</div>
              <div className="right"><small className="muted">You pay</small><b>€{tokens.toFixed(2)}</b><small className="muted">{pack ? `≈ ${usdc(pack.usdc)} USDC` : 'in USDC'}</small></div>
            </div>
            <div className="pay-method">
              <UsdcIcon size={34} />
              <div className="grow"><b>USDC</b><small className="muted"><SolanaIcon size={13} /> Solana network</small></div>
              <span className="pay-chip">Only method</span>
            </div>
            <div className="pay-how">
              <b>How it works</b>
              <ol>
                <li>We create a payment address just for you and show the exact USDC amount (kept up to date).</li>
                <li>You send it from any wallet or exchange that supports <b>USDC on Solana</b> (Phantom, Solflare, Binance, Coinbase…).</li>
                <li>As soon as the payment reaches our wallet the tokens land on your balance (usually in under a minute) and you get a notification. You can close this window: we keep checking.</li>
              </ol>
            </div>
            <div className="pay-warn">
              <b>⚠ Read before paying</b>
              <PaymentRules />
            </div>
            <label className="pay-agree">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>I'll send <b>USDC on Solana</b>, the exact amount, and I accept the <Link to="/terms" className="link" onClick={onClose}>payment rules</Link>.</span>
            </label>
            {err && <p className="form-error">{err}</p>}
            <button className="btn btn-primary btn-block pay-go" disabled={!agree || busy} onClick={create}>{busy ? 'Creating your payment…' : 'Get payment address'}</button>
          </>
        ) : FINAL.includes(order.status) ? (
          /* ---------- 3. done ---------- */
          <>
            <Steps at={3} />
            {order.status === 'review' ? (
              <div className="pay-done review">
                <span className="pay-done-icon">!</span>
                <b>Payment under review</b>
                <p className="muted">Something about this payment needs a manual check. Staff will look at it and credit the tokens. No action needed from you.</p>
              </div>
            ) : (
              <div className="pay-done">
                <span className="pay-done-icon">✓</span>
                <b>Payment received!</b>
                <div className="pay-done-amount cash">+<Tok v={order.credited} size={22} /></div>
                <p className="muted small">
                  {order.received_usdc > order.quote_usdc * 1.01 + 0.01
                    ? `You sent ${usdc(order.received_usdc)} USDC, more than the ${usdc(order.quote_usdc)} USDC needed: you get the ${order.tokens} tokens you paid for, the extra is not refunded.`
                    : `Received ${usdc(order.received_usdc)} USDC. The tokens are on your balance.`}
                </p>
              </div>
            )}
            <div className="row gap-sm end">
              <Link to="/dashboard?tab=wallet" className="btn btn-ghost" onClick={onClose}>Open wallet</Link>
              <button className="btn btn-primary" onClick={onClose}>Done</button>
            </div>
          </>
        ) : (
          /* ---------- 2. waiting for the payment ---------- */
          <>
            <Steps at={stepAt} />
            <div className="pay-amount">
              <small className="muted">{underpaid ? 'Still to send' : 'Send exactly'}</small>
              <div className="pay-amount-row">
                <span className="pay-amount-big"><UsdcIcon size={26} /> {usdc(toSend)} <span className="muted">USDC</span></span>
                <Copy text={usdc(toSend)} label="Amount" />
              </div>
              {underpaid
                ? <small className="muted">Received {usdc(order.received_usdc)} of {usdc(order.quote_usdc)} USDC (= €{order.price_eur.toFixed(2)}). Send the rest to the <b>same address</b>: the amount is fixed for this order.</small>
                : <small className="muted">= €{order.price_eur.toFixed(2)} · 1 USDC = €{order.rate_eur.toFixed(4)} · <span className="pay-live"><i />live, updated {ago(order.quoted_at)}</span></small>}
            </div>

            <div className="pay-address">
              <div className="pay-qr">
                {order.qr
                  ? <img src={`data:image/png;base64,${order.qr}`} alt="QR code of the payment address" width={150} height={150} />
                  : <span className="muted small">QR not available{api.isDemo ? ' in demo' : ''}</span>}
              </div>
              <div className="pay-address-main">
                <small className="muted">To this address <span className="pay-net"><SolanaIcon size={12} /> Solana · USDC</span></small>
                <code className="pay-addr">{order.address_in}</code>
                <Copy text={order.address_in} label="Address" />
                <small className="muted">The QR contains the address only: in your wallet pick <b>USDC</b> and type the amount above.</small>
              </div>
            </div>

            <div className="pay-warn compact"><PaymentRules compact /></div>

            <div className={`pay-status ${order.status}`}>
              <span className="pay-spinner" aria-hidden="true" />
              <div className="grow">
                {underpaid && !pending.length ? (
                  <><b>Payment incomplete</b><small className="muted">We received {usdc(order.received_usdc)} USDC: send {usdc(toSend)} USDC more and the {order.tokens} tokens are credited.</small></>
                ) : order.status === 'confirming' || pending.length ? (
                  <><b>Payment detected{pending[0] ? `: ${usdc(pending[0].value_usdc)} USDC` : ''}</b><small className="muted">Confirming on Solana and forwarding to our wallet. Usually under a minute.</small></>
                ) : sent ? (
                  <><b>Looking for your payment…</b><small className="muted">It shows up here a few seconds after the network confirms it.</small></>
                ) : (
                  <><b>Waiting for your payment</b><small className="muted">Send the amount above, then press “I've sent it”.</small></>
                )}
              </div>
              <small className="muted pay-next" aria-live="off">{checking ? 'checking…' : `next check ${nextIn}s`}</small>
            </div>
            {err && <p className="form-error">{err}</p>}
            <div className="row gap-sm pay-actions">
              <button className="btn btn-ghost" onClick={onClose}>Close, I'll pay later</button>
              <button className="btn btn-primary grow" disabled={checking} onClick={() => { setSent(true); check() }}>I've sent it</button>
            </div>
            {api.isDemo && api.cryptoSimulate && (
              <div className="pay-demo">
                <small className="muted">Demo: no real payment, try what happens:</small>
                <div className="row gap-sm wrap-row">
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(toSend)}>Pay {underpaid ? 'the rest' : 'exact amount'}</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(Math.max(1, Math.round(toSend * 50) / 100))}>Pay too little</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => simulate(Math.round(toSend * 130) / 100)}>Pay too much</button>
                </div>
              </div>
            )}
            <p className="muted small pay-foot">You can close this window: we keep checking every minute, credit the tokens automatically and send you a notification. To see this payment again, pick the same pack.</p>
          </>
        )}
      </div>
    </div>
  )
}
