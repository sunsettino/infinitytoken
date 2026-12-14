import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAction, useAuth, useLive } from '../lib'
import { LoginButton } from '../loginModal'
import { PERKS, RESETS, type PerkDef, type PerkId, type ResetDef, type ResetKind } from '../shop/perks'
import { Tok } from '../token'
import type { Perks } from '../types'

/* Shop → Upgrades: match perks (consumables) and profile resets. Not giftable, not refundable. */

const NO_PERKS: Perks = { snipes: 0, antisnipes: 0, shields: 0 }

/** 🎯 = Snipe (same emoji as on the match cards); the others are drawn in the same tile. */
export function PerkIcon({ id, size = 46 }: { id: PerkId; size?: number }) {
  const def = PERKS.find((p) => p.id === id)!
  return (
    <span className={`perk-icon perk-${id}`} style={{ ['--pc' as string]: def.color, width: size, height: size, fontSize: Math.round(size * 0.52) }} aria-hidden="true">
      {id === 'shields' ? <ShieldGlyph /> : <span className="perk-emoji">🎯</span>}
      {id === 'antisnipes' && <span className="perk-ban" />}
    </span>
  )
}
const ShieldGlyph = () => (
  <svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" fill="color-mix(in srgb, currentColor 22%, transparent)" /><path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
  </svg>
)
const RESET_ICON: Record<ResetKind, ReactNode> = {
  stats: <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />,
  earnings: <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></>,
  all: <><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M4 4v4h4M20 20v-4h-4" /></>,
}
function ResetIcon({ id }: { id: ResetKind }) {
  return <span className="reset-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{RESET_ICON[id]}</svg></span>
}

const fromPrice = (d: PerkDef) => Math.min(...d.packs.map((p) => p.price))
const perUnit = (price: number, qty: number) => (price / qty / 100).toFixed(2)

export default function UpgradesShop() {
  const { me } = useAuth()
  const { data: perks } = useLive(() => api.myPerks(), [me?.id], NO_PERKS)
  const [buy, setBuy] = useState<PerkDef | null>(null)
  const [reset, setReset] = useState<ResetDef | null>(null)
  return (
    <div className="upg">
      <div className="upg-intro">
        <h2>Match perks</h2>
        <p className="muted small">Edge for your next wagers. Packs are used one at a time and never expire. Upgrades can't be gifted or refunded.</p>
      </div>
      <div className="upg-grid">
        {PERKS.map((d) => (
          <article key={d.id} className="upg-card" style={{ ['--pc' as string]: d.color }}>
            <div className="upg-card-top">
              <PerkIcon id={d.id} />
              <div>
                <h3>{d.name}</h3>
                <p className="muted small">{d.desc}</p>
              </div>
            </div>
            <p className="upg-how small">{d.how}</p>
            <div className="upg-card-foot">
              <span className="upg-from"><small className="muted">From</small> <Tok v={fromPrice(d)} size={14} /></span>
              {me && <span className="upg-own" title={`${d.many} you own`}>You have <b>{perks[d.id]}</b></span>}
              {me ? <button className="btn btn-primary upg-buy" onClick={() => setBuy(d)}>Buy</button>
                : <LoginButton next="/shop?tab=upgrades" className="btn btn-primary upg-buy">Log in</LoginButton>}
            </div>
          </article>
        ))}
      </div>

      <div className="upg-intro">
        <h2>Profile resets</h2>
        <p className="muted small">A fresh start for your numbers. Your token balance and match history never change.</p>
      </div>
      <div className="upg-grid">
        {RESETS.map((r) => (
          <article key={r.id} className="upg-card upg-reset">
            <div className="upg-card-top">
              <ResetIcon id={r.id} />
              <div>
                <h3>{r.name}</h3>
                <p className="muted small">{r.desc}</p>
              </div>
            </div>
            <div className="upg-card-foot">
              <span className="upg-from"><Tok v={r.price} size={15} /></span>
              {me ? <button className="btn upg-buy" onClick={() => setReset(r)}>Reset</button>
                : <LoginButton next="/shop?tab=upgrades" className="btn upg-buy">Log in</LoginButton>}
            </div>
          </article>
        ))}
      </div>

      {buy && <BuyPerkModal def={buy} have={perks[buy.id]} onClose={() => setBuy(null)} />}
      {reset && <ResetModal def={reset} onClose={() => setReset(null)} />}
    </div>
  )
}

function NoRefundCheck({ ok, setOk, onClose }: { ok: boolean; setOk: (v: boolean) => void; onClose: () => void }) {
  return (
    <label className="check upg-check">
      <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
      <span>I understand this purchase is <b>not refundable</b> and I accept the <Link to="/terms" className="link" onClick={onClose}>terms</Link>.</span>
    </label>
  )
}

function BuyPerkModal({ def, have, onClose }: { def: PerkDef; have: number; onClose: () => void }) {
  const { me } = useAuth()
  const [qty, setQty] = useState(def.packs[1]?.qty ?? def.packs[0].qty)
  const [ok, setOk] = useState(false)
  const { busy, run } = useAction()
  const pack = def.packs.find((p) => p.qty === qty)!
  const base = def.packs[0].price / def.packs[0].qty
  const short = (me?.balance ?? 0) < pack.price
  const submit = async () => {
    if (await run(() => api.buyPerk(def.id, qty), `+${qty} ${qty === 1 ? def.one : def.many} added.`)) onClose()
  }
  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div className="modal upg-modal" role="dialog" aria-modal="true" aria-label={`Buy ${def.many}`} onClick={(e) => e.stopPropagation()} style={{ ['--pc' as string]: def.color }}>
        <div className="modal-head">
          <div className="upg-modal-title"><PerkIcon id={def.id} size={42} /><div><h2>Buy {def.many}</h2><small className="muted">You have {have}</small></div></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="muted small upg-modal-how">{def.how}</p>
        <div className="upg-packs" role="radiogroup" aria-label="Amount">
          {def.packs.map((p) => {
            const save = Math.round((1 - p.price / p.qty / base) * 100)
            return (
              <button key={p.qty} type="button" role="radio" aria-checked={p.qty === qty} className={`upg-pack ${p.qty === qty ? 'on' : ''}`} onClick={() => setQty(p.qty)}>
                {save > 0 && <span className="upg-save">−{save}%</span>}
                <b className="upg-qty">{p.qty}</b>
                <small className="muted">{p.qty === 1 ? def.one : def.many}</small>
                <span className="upg-pack-price"><Tok v={p.price} size={13} /></span>
                <small className="muted upg-unit">{perUnit(p.price, p.qty)} each</small>
              </button>
            )
          })}
        </div>
        <div className="upg-total"><span>Price</span><b><Tok v={pack.price} size={16} /></b></div>
        <NoRefundCheck ok={ok} setOk={setOk} onClose={onClose} />
        {short && <p className="notice small">Not enough tokens: you have <Tok v={me?.balance ?? 0} size={12} />. <Link to="/shop?tab=tokens" className="link" onClick={onClose}>Get tokens</Link></p>}
        <button className="btn btn-primary btn-block btn-lg" disabled={!ok || short || busy} onClick={submit}>
          {busy ? 'Buying…' : <>Buy {qty} {qty === 1 ? def.one : def.many} · <Tok v={pack.price} size={14} /></>}
        </button>
      </div>
    </div>
  )
}

function ResetModal({ def, onClose }: { def: ResetDef; onClose: () => void }) {
  const { me } = useAuth()
  const [ok, setOk] = useState(false)
  const { busy, run } = useAction()
  const short = (me?.balance ?? 0) < def.price
  const submit = async () => {
    if (await run(() => api.buyReset(def.id), `${def.name} done: a fresh start!`)) onClose()
  }
  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div className="modal upg-modal" role="dialog" aria-modal="true" aria-label={def.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="upg-modal-title"><ResetIcon id={def.id} /><h2>{def.name}</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="small">{def.detail}</p>
        <p className="notice small">This can't be undone: the old numbers won't come back.</p>
        <div className="upg-total"><span>Price</span><b><Tok v={def.price} size={16} /></b></div>
        <NoRefundCheck ok={ok} setOk={setOk} onClose={onClose} />
        {short && <p className="notice small">Not enough tokens: you have <Tok v={me?.balance ?? 0} size={12} />. <Link to="/shop?tab=tokens" className="link" onClick={onClose}>Get tokens</Link></p>}
        <button className="btn btn-primary btn-block btn-lg" disabled={!ok || short || busy} onClick={submit}>
          {busy ? 'Resetting…' : <>{def.name} · <Tok v={def.price} size={14} /></>}
        </button>
      </div>
    </div>
  )
}
