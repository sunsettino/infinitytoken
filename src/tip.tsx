import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'
import { Avatar } from './components'
import { errMsg, useAction, useAuth } from './lib'
import { LoginButton } from './loginModal'
import { Tok, TokenIcon } from './token'

/* Tips: send tokens to another player. Same rules as supabase/tips.sql. */

export type TipTarget = { id: string; username: string; avatar?: string | null; decoration?: string | null }
const QUICK = [1, 5, 10, 25]
const MIN = 10, MAX = 50000 // cents

export const TipIcon = ({ size = 16 }: { size?: number }) => <TokenIcon size={size} />

/** green "Tip" button; hidden on your own card/profile. Opens the tip window. */
export function TipButton({ to, className = 'btn btn-tip', label = 'Tip' }: { to: TipTarget; className?: string; label?: string }) {
  const { me } = useAuth()
  const [open, setOpen] = useState(false)
  if (me?.id === to.id) return null
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}><TipIcon /> {label}</button>
      {open && <TipModal to={to} onClose={() => setOpen(false)} />}
    </>
  )
}

/** the tip window; without `to` it starts with a player search (Wallet) */
export function TipModal({ to: initial, onClose }: { to?: TipTarget; onClose: () => void }) {
  const { me, refresh } = useAuth()
  const [to, setTo] = useState<TipTarget | undefined>(initial)
  const [amount, setAmount] = useState('1')
  const [message, setMessage] = useState('')
  const { busy, run } = useAction()
  useEffect(() => {
    // capture: close only this window, not a player card underneath it
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])

  const cents = Math.round(Number(amount.replace(',', '.')) * 100)
  const valid = Number.isFinite(cents) && cents >= MIN && cents <= MAX
  const enough = !!me && me.balance >= cents
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!to || !valid || !enough) return
    run(() => api.sendTip(to.id, cents, message), `💸 You tipped ${to.username} ${(cents / 100).toFixed(2)} tokens`).then((ok) => { if (ok) { refresh(); onClose() } })
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal tip-modal" role="dialog" aria-modal="true" aria-label="Send a tip" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2><TipIcon size={22} /> Send a tip</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {!me ? <LoginButton className="btn btn-primary btn-block">Log in to send tips</LoginButton>
          : !to ? <PlayerSearch onPick={setTo} />
          : (
            <form className="tip-form" onSubmit={send}>
              <div className="tip-to">
                <Avatar name={to.username} size={46} avatar={to.avatar ?? null} decoration={to.decoration ?? null} />
                <div className="grow"><small className="muted">Tip to</small><b>{to.username}</b></div>
                {!initial && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTo(undefined)}>Change</button>}
              </div>
              <div className="tip-quick" role="group" aria-label="Amount">
                {QUICK.map((v) => (
                  <button type="button" key={v} className={`chip-btn ${cents === v * 100 ? 'on' : ''}`} aria-label={`${v} tokens`} aria-pressed={cents === v * 100} onClick={() => setAmount(String(v))}><Tok v={v * 100} /></button>
                ))}
              </div>
              <label>Amount (tokens)
                <input type="number" inputMode="decimal" min={MIN / 100} max={MAX / 100} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </label>
              <label><span>Message <span className="muted">(optional)</span></span>
                <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={80} placeholder="gg, well played!" />
              </label>
              <div className="tip-sum">
                <span className="muted">Your balance</span><Tok v={me.balance} />
                {valid && enough && <><span className="muted">After the tip</span><Tok v={me.balance - cents} /></>}
              </div>
              {!valid && amount !== '' && <p className="form-error">Tips go from <Tok v={MIN} /> to <Tok v={MAX} />.</p>}
              {valid && !enough && <p className="form-error">You don't have enough tokens.</p>}
              <button className="btn btn-tip btn-block" disabled={busy || !valid || !enough}>
                {busy ? 'Sending…' : <>Send tip · <Tok v={valid ? cents : 0} /></>}
              </button>
              <small className="muted center">Tips go straight to {to.username}'s balance and can't be undone.</small>
            </form>
          )}
      </div>
    </div>,
    document.body,
  )
}

function PlayerSearch({ onPick }: { onPick: (t: TipTarget) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TipTarget[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return }
    setSearching(true)
    const t = setTimeout(() => {
      api.giftSearch('', query).then((r) => { setResults(r); setError('') }).catch((e) => setError(errMsg(e))).finally(() => setSearching(false))
    }, 250)
    return () => clearTimeout(t)
  }, [query])
  const short = query.trim().length < 2
  return (
    <>
      <input className="gift-search" type="search" placeholder="Search for player" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} aria-label="Search for player" />
      <div className="gift-results">
        {short && <p className="muted small">Type at least 2 letters of a username.</p>}
        {searching && !short && results.length === 0 && <p className="muted small">Searching…</p>}
        {!searching && !short && results.length === 0 && !error && <p className="muted small">No players found.</p>}
        {error && <p className="form-error">{error}</p>}
        {results.map((p) => (
          <div key={p.id} className="gift-row">
            <Avatar name={p.username} size={32} avatar={p.avatar ?? null} decoration={p.decoration ?? null} />
            <b className="grow">{p.username}</b>
            <button className="btn btn-tip btn-sm" onClick={() => onPick(p)}><TipIcon size={14} /> Tip</button>
          </div>
        ))}
      </div>
    </>
  )
}
