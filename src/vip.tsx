import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { api } from './api'
import { Avatar } from './components'
import { errMsg, useAction, useAuth, useLive } from './lib'
import { LoginButton } from './loginModal'
import { Tok } from './token'
import type { GiftTarget, VipStatus, VipTier } from './types'

/* VIP / VIP+: monthly plans bought with tokens (supabase/vip.sql). Tags and the gold name are public. */

export const crownUrl = (tier: VipTier) => `${import.meta.env.BASE_URL}vip/${tier === 'vip_plus' ? 'vip-plus' : 'vip'}.png`
export const vipLabel = (tier: VipTier) => (tier === 'vip_plus' ? 'VIP+' : 'VIP')

type Ctx = { list: Record<string, VipStatus>; reload: () => void }
const VipCtx = createContext<Ctx>({ list: {}, reload: () => {} })

export function VipProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useLive(() => api.vipList().catch(() => ({})), [], {} as Record<string, VipStatus>)
  useEffect(() => { const t = setInterval(reload, 5 * 60_000); return () => clearInterval(t) }, [reload])
  return <VipCtx.Provider value={{ list: data, reload }}>{children}</VipCtx.Provider>
}
/** active plan of a player (or undefined) */
export function useVip(userId?: string | null): VipStatus | undefined {
  const { list } = useContext(VipCtx)
  const s = userId ? list[userId] : undefined
  return s && Date.parse(s.expires_at) > Date.now() ? s : undefined
}
/** every active plan, by user id (for sorting lists) */
export function useVipList(): Record<string, VipStatus> {
  const { list } = useContext(VipCtx)
  return Object.fromEntries(Object.entries(list).filter(([, s]) => Date.parse(s.expires_at) > Date.now()))
}
/** class for a player's name: VIP+ names shine in gold */
export const useVipName = (userId?: string | null) => (useVip(userId)?.tier === 'vip_plus' ? 'vip-name' : '')
/** a player's name; shines in gold while they have VIP+ */
export function VipName({ userId, children }: { userId?: string | null; children: ReactNode }) {
  const cls = useVipName(userId)
  return cls ? <span className={cls}>{children}</span> : <>{children}</>
}

/** purple VIP / gold VIP+ tag next to a name */
export function VipTag({ userId, size = 'md' }: { userId?: string | null; size?: 'sm' | 'md' }) {
  const s = useVip(userId)
  if (!s) return null
  return (
    <span className={`vip-tag ${s.tier === 'vip_plus' ? 'plus' : ''} ${size}`} title={`${vipLabel(s.tier)} member`}>
      <img src={crownUrl(s.tier)} alt="" aria-hidden="true" />{vipLabel(s.tier)}
    </span>
  )
}

/* ---------- plans ---------- */
type Perk = { icon: keyof typeof GLYPH; text: ReactNode; sub?: string }
type Plan = { tier: VipTier; price: number; color: string; badge?: string; lead?: string; perks: Perk[] }
export const VIP_PLANS: Plan[] = [
  {
    tier: 'vip', price: 300, color: '#a855f7', perks: [
      { icon: 'tag', text: <>Purple <b>VIP</b> tag next to your name</>, sub: 'In match chat, on your profile and player card' },
      { icon: 'snipe', text: <><b>5 Snipes</b> every 30 days</>, sub: 'See who is hosting an open match before you join' },
      { icon: 'tip', text: <><b>5% fee</b> on tips you send</>, sub: 'Everyone else pays 10%' },
      { icon: 'support', text: <><b>Priority support</b></>, sub: 'Your requests are answered first' },
    ],
  },
  {
    tier: 'vip_plus', price: 800, color: '#fbbf24', badge: 'New', lead: 'Everything in VIP, plus:', perks: [
      { icon: 'shine', text: <><b className="vip-name">Gold shining name</b> and gold <b>VIP+</b> tag</>, sub: 'VIP has the purple tag' },
      { icon: 'snipe', text: <><b>10 Snipes</b> every 30 days</>, sub: 'VIP gets 5' },
      { icon: 'shield', text: <><b>5 Streak Shields</b> every 30 days</>, sub: 'Keep your win streak after a loss' },
      { icon: 'tip', text: <><b>1% fee</b> on tips you send</>, sub: 'VIP pays 5%' },
      { icon: 'support', text: <><b>Priority support</b></>, sub: 'Your requests are answered first' },
    ],
  },
]
const S = (d: ReactNode) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const GLYPH = {
  tag: S(<><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>),
  snipe: S(<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>),
  tip: S(<><path d="M19 5 5 19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>),
  support: S(<><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>),
  shine: S(<><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z" /></>),
  shield: S(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="m8.5 12.2 2.4 2.4 4.6-4.8" /></>),
}
const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400_000))
const endDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Shop banner: opens the plans */
export function VipBanner({ onOpen }: { onOpen: () => void }) {
  const { me } = useAuth()
  const mine = useVip(me?.id)
  return (
    <button type="button" className="vip-banner" onClick={onOpen}>
      <span className="vip-banner-crowns" aria-hidden="true"><img src={crownUrl('vip')} alt="" /><img src={crownUrl('vip_plus')} alt="" /></span>
      <span className="vip-banner-text">
        <b>{mine ? <>{vipLabel(mine.tier)} active</> : 'Explore VIP'}</b>
        <small>{mine ? `${daysLeft(mine.expires_at)} days left · ends ${endDate(mine.expires_at)}. Extend or upgrade anytime.` : 'Monthly Snipes, Streak Shields, lower tip fees and a tag next to your name.'}</small>
      </span>
      <span className="vip-banner-price">{mine ? <span className="vip-banner-manage">Manage</span> : <><small>from</small><Tok v={300} size={17} /><small>/ month</small></>}</span>
      <span className="vip-banner-arrow" aria-hidden="true">→</span>
    </button>
  )
}

/** the two plans side by side */
export function VipModal({ onClose }: { onClose: () => void }) {
  const { me, refresh } = useAuth()
  const { reload } = useContext(VipCtx)
  const mine = useVip(me?.id)
  const [agree, setAgree] = useState(false)
  const [nudge, setNudge] = useState(false)
  const [giftFor, setGiftFor] = useState<VipTier | null>(null)
  const { busy, run } = useAction()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])
  const buy = useCallback((p: Plan) => {
    if (!agree) { setNudge(true); return }
    run(async () => { const r = await api.buyVip(p.tier); reload(); refresh(); return r }, mine ? `👑 ${vipLabel(p.tier)}: 30 more days added` : `👑 ${vipLabel(p.tier)} is active. Your first monthly perks were added.`)
  }, [agree, run, reload, refresh])
  const gift = useCallback((tier: VipTier, to: GiftTarget) => {
    if (!agree) { setNudge(true); return }
    run(async () => { await api.giftVip(tier, to.id); reload(); refresh() }, `🎁 You gifted ${vipLabel(tier)} to ${to.username}`).then((ok) => { if (ok) setGiftFor(null) })
  }, [agree, run, reload, refresh])

  const action = (p: Plan): { label: ReactNode; disabled?: boolean } => {
    if (mine?.tier === 'vip_plus' && p.tier === 'vip') return { label: 'Included in your VIP+', disabled: true }
    if (mine?.tier === p.tier) return { label: <>Extend 30 days · <Tok v={p.price} /></> }
    if (mine?.tier === 'vip' && p.tier === 'vip_plus') return { label: <>Upgrade to VIP+ · <Tok v={p.price} /></> }
    return { label: <>Get {vipLabel(p.tier)} · <Tok v={p.price} /></> }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal vip-modal" role="dialog" aria-modal="true" aria-label="VIP plans" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn vip-close" onClick={onClose} aria-label="Close">✕</button>
        <header className="vip-head">
          <h2>VIP <span>Membership</span></h2>
          <p className="muted">Monthly Snipes, lower tip fees and a tag next to your name. Each purchase adds 30 days and doesn't renew by itself. Perks arrive when your plan starts, then every 30 days while it's active.</p>
          {mine && (
            <p className={`vip-status ${mine.tier === 'vip_plus' ? 'plus' : ''}`}>
              <img src={crownUrl(mine.tier)} alt="" aria-hidden="true" /> {vipLabel(mine.tier)} active · {daysLeft(mine.expires_at)} days left (ends {endDate(mine.expires_at)}){mine.next_grant_at && Date.parse(mine.next_grant_at) < Date.parse(mine.expires_at) ? ` · next perks in ${daysLeft(mine.next_grant_at)} days` : ''}
            </p>
          )}
        </header>

        {giftFor ? <VipGiftPanel tier={giftFor} busy={busy} onGift={gift} onBack={() => setGiftFor(null)} /> : (
        <div className="vip-plans">
          {VIP_PLANS.map((p) => {
            const a = action(p)
            const current = mine?.tier === p.tier
            return (
              <article key={p.tier} className={`vip-plan ${p.tier === 'vip_plus' ? 'plus' : ''} ${current ? 'current' : ''}`} style={{ ['--vc' as string]: p.color }}>
                <div className="vip-plan-top">
                  <img src={crownUrl(p.tier)} alt="" aria-hidden="true" className="vip-plan-crown" />
                  <h3>{vipLabel(p.tier)}</h3>
                  {current ? <span className="vip-badge on">Your plan</span> : p.badge && <span className="vip-badge">{p.badge}</span>}
                </div>
                <div className="vip-price"><Tok v={p.price} size={30} /><span>every 30 days</span></div>
                <hr />
                {p.lead && <p className="vip-lead">{p.lead}</p>}
                <ul className="vip-perks">
                  {p.perks.map((k, i) => (
                    <li key={i}><span className="vip-ico">{GLYPH[k.icon]}</span><div><span>{k.text}</span>{k.sub && <small>{k.sub}</small>}</div></li>
                  ))}
                </ul>
                {!me ? <LoginButton next="/shop?vip=1" className="btn vip-buy">Log in to get {vipLabel(p.tier)}</LoginButton> : (
                  <button className="btn vip-buy" disabled={busy || a.disabled} onClick={() => buy(p)}>{busy ? 'Activating…' : a.label}</button>
                )}
                {me && <button type="button" className="vip-gift-link" onClick={() => setGiftFor(p.tier)}>{GIFT} Gift {vipLabel(p.tier)} to a player</button>}
              </article>
            )
          })}
        </div>
        )}

        {me && (
          <label className={`vip-agree ${nudge && !agree ? 'nudge' : ''}`}>
            <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); setNudge(false) }} />
            <span>I understand that VIP is paid in tokens, lasts 30 days per purchase, doesn't renew by itself and can't be refunded. <Link to="/terms" className="link" onClick={onClose}>Terms</Link></span>
          </label>
        )}
        {nudge && !agree && <p className="form-error center">Tick the box above to continue.</p>}
      </div>
    </div>,
    document.body,
  )
}

const GIFT = <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v9H5v-9M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>

/** gift view inside the plans window: search a player, pay, they get 30 days */
function VipGiftPanel({ tier, busy, onGift, onBack }: { tier: VipTier; busy: boolean; onGift: (tier: VipTier, to: GiftTarget) => void; onBack: () => void }) {
  const { me } = useAuth()
  const plan = VIP_PLANS.find((p) => p.tier === tier)!
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GiftTarget[]>([])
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
  const broke = !!me && me.balance < plan.price
  return (
    <section className={`vip-gift ${tier === 'vip_plus' ? 'plus' : ''}`} style={{ ['--vc' as string]: plan.color }}>
      <div className="vip-gift-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>← Back to plans</button>
        <img src={crownUrl(tier)} alt="" aria-hidden="true" />
        <div><b>Gift {vipLabel(tier)}</b><small className="muted">30 days and that month's perks for another player · you pay <Tok v={plan.price} /></small></div>
      </div>
      <input className="gift-search" type="search" placeholder="Search for player" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} aria-label="Search for player" />
      <div className="gift-results">
        {short && <p className="muted small">Type at least 2 letters of a username.</p>}
        {searching && !short && results.length === 0 && <p className="muted small">Searching…</p>}
        {!searching && !short && results.length === 0 && !error && <p className="muted small">No players found.</p>}
        {error && <p className="form-error">{error}</p>}
        {results.map((p) => (
          <div key={p.id} className="gift-row">
            <Avatar name={p.username} size={32} avatar={p.avatar} decoration={p.decoration} />
            <b className="grow"><VipName userId={p.id}>{p.username}</VipName> <VipTag userId={p.id} size="sm" /></b>
            <button className="btn vip-buy btn-sm" disabled={busy || broke} onClick={() => onGift(tier, p)}>
              {broke ? 'Not enough tokens' : <>Gift · <Tok v={plan.price} /></>}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
