import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar } from '../components'
import { errMsg, money, useAction, useAuth, useLive } from '../lib'
import {
  AVATARS, DECORATIONS, FEATURED_AVATARS, RARITY_COLOR, WHEELS, itemById,
  type AvatarItem, type AvatarStyle, type DecoItem, type Rarity, type ShopItem, type WheelDef,
} from '../shop/catalog'
import { AvatarImg, AvatarSvgImage, decorationUrl } from '../shop/art'
import type { GiftTarget } from '../types'

const STYLE_LABEL: Record<AvatarStyle, string> = { thumbs: 'Thumbs', pixelArt: 'Pixel', bottts: 'Bots', lorelei: 'Lorelei', notionists: 'Sketch', openPeeps: 'Peeps' }
const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'mythic', 'legendary']

const GiftIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
  </svg>
)

/** Small artwork of any item: avatar image, or a sample avatar wearing the decoration. */
function ItemArt({ item, size, baseAvatar }: { item: ShopItem; size: number; baseAvatar?: string | null }) {
  if (item.kind === 'avatar') return <AvatarImg item={item} size={size} className="item-img" />
  return <Avatar name="CV" size={size} avatar={baseAvatar ?? 'av_thumbs_1'} decoration={item.id} />
}

function RarityTag({ r }: { r: Rarity }) {
  return <span className="rarity" style={{ color: RARITY_COLOR[r], borderColor: RARITY_COLOR[r] + '66' }}>{r}</span>
}

/** Buy / claim / equip button for one item. */
function ItemAction({ item, owned, equipped }: { item: ShopItem; owned: boolean; equipped: boolean }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  if (!me) return <Link to="/login?next=/shop" className="btn btn-ghost btn-sm btn-block">Log in to buy</Link>
  if (equipped) {
    return item.kind === 'decoration'
      ? <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipItem('decoration', null), 'Decoration removed')}>Unequip</button>
      : <button className="btn btn-ghost btn-sm btn-block" disabled>Equipped</button>
  }
  if (owned) return <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipItem(item.kind, item.id), `${item.name} equipped`)}>Equip</button>
  return (
    <button className="btn btn-primary btn-sm btn-block" disabled={busy || me.balance < item.price}
      onClick={() => run(async () => { await api.buyItem(item.id); await api.equipItem(item.kind, item.id) }, item.price ? `${item.name} bought & equipped` : `${item.name} claimed & equipped`)}>
      {item.price === 0 ? 'Claim free' : me.balance < item.price ? `Need ${money(item.price)}` : `Buy · ${money(item.price)}`}
    </button>
  )
}

function ItemCard({ item, owned, equipped, baseAvatar, onGift }: { item: ShopItem; owned: boolean; equipped: boolean; baseAvatar?: string | null; onGift?: (i: ShopItem) => void }) {
  return (
    <div className={`item-card ${equipped ? 'equipped' : ''}`} style={{ ['--rar' as string]: RARITY_COLOR[item.rarity] }}>
      <div className="item-top">
        <RarityTag r={item.rarity} />
        <span className="row gap-sm">
          {owned && <span className="owned-tag">{equipped ? 'Equipped' : 'Owned'}</span>}
          {onGift && item.price > 0 && (
            <button className="gift-icon" onClick={() => onGift(item)} aria-label={`Gift ${item.name} to a friend`} title="Gift to a friend"><GiftIcon /></button>
          )}
        </span>
      </div>
      <div className="item-art"><ItemArt item={item} size={item.kind === 'avatar' ? 96 : 76} baseAvatar={baseAvatar} /></div>
      <div className="item-name">{item.name}</div>
      <div className="item-price">{item.price === 0 ? <b className="cash">FREE</b> : <b>{money(item.price)}</b>}</div>
      <ItemAction item={item} owned={owned} equipped={equipped} />
    </div>
  )
}

/* ---------------- gift to friend ---------------- */
function GiftModal({ items, initial, onClose }: { items: ShopItem[]; initial: ShopItem | null; onClose: () => void }) {
  const { me } = useAuth()
  const giftable = items.filter((i) => i.price > 0)
  const [item, setItem] = useState<ShopItem>(initial && initial.price > 0 ? initial : giftable[0])
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GiftTarget[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)
  const { busy, run } = useAction()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  useEffect(() => {
    if (!me || query.trim().length < 2) { setResults([]); return }
    setSearching(true)
    const t = setTimeout(() => {
      api.giftSearch(item.id, query).then((r) => { setResults(r); setError('') }).catch((e) => setError(errMsg(e))).finally(() => setSearching(false))
    }, 250)
    return () => clearTimeout(t)
  }, [query, item.id, me, nonce])
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal gift-modal" role="dialog" aria-modal="true" aria-label="Gift to a friend" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2><GiftIcon /> Gift to Friend</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {!me ? <Link to="/login?next=/shop" className="btn btn-primary btn-block">Log in to send gifts</Link> : (
          <>
            <div className="gift-pick" role="listbox" aria-label="Item to gift">
              {giftable.map((i) => (
                <button key={i.id} role="option" aria-selected={i.id === item.id} className={`gift-opt ${i.id === item.id ? 'on' : ''}`} style={{ ['--rar' as string]: RARITY_COLOR[i.rarity] }}
                  onClick={() => setItem(i)} title={i.name}>
                  <ItemArt item={i} size={44} />
                </button>
              ))}
            </div>
            <div className="gift-selected">
              <b style={{ color: RARITY_COLOR[item.rarity] }}>{item.name}</b>
              <span className="muted">You pay <b className="cash">{money(item.price)}</b> · balance {money(me.balance)}</span>
            </div>
            <input className="gift-search" type="search" placeholder="Search for player" value={query} autoFocus
              onChange={(e) => setQuery(e.target.value)} aria-label="Search for player" />
            <div className="gift-results">
              {query.trim().length < 2 && <p className="muted small">Type at least 2 letters of a username.</p>}
              {searching && query.trim().length >= 2 && results.length === 0 && <p className="muted small">Searching…</p>}
              {!searching && query.trim().length >= 2 && results.length === 0 && <p className="muted small">No players found.</p>}
              {error && <p className="form-error">{error}</p>}
              {results.map((p) => (
                <div key={p.id} className="gift-row">
                  <Avatar name={p.username} size={32} avatar={p.avatar} decoration={p.decoration} />
                  <b className="grow">{p.username}</b>
                  {p.owned ? <span className="owned-chip">Owned</span> : (
                    <button className="btn btn-primary btn-sm" disabled={busy || me.balance < item.price}
                      onClick={() => run(() => api.giftItem(item.id, p.username), `🎁 ${item.name} sent to ${p.username}`).then((ok) => ok && setNonce((n) => n + 1))}>
                      {me.balance < item.price ? 'Not enough' : `Gift · ${money(item.price)}`}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ---------------- wheel of fortune ---------------- */
const BULBS = 24
function WheelSvg({ wheel, owned, rotation, spinning, idle }: { wheel: WheelDef; owned: string[]; rotation: number; spinning?: boolean; idle?: boolean }) {
  const uid = useId().replace(/:/g, '')
  const n = wheel.slots.length
  const seg = 360 / n
  const pt = (deg: number, r: number) => [50 + r * Math.sin((deg * Math.PI) / 180), 50 - r * Math.cos((deg * Math.PI) / 180)]
  return (
    <svg viewBox="-2 -4 104 106" className={`wheel-svg ${spinning ? 'is-spinning' : ''}`} role="img" aria-label={wheel.name}>
      <defs>
        <radialGradient id={`rim${uid}`}><stop offset=".85" stopColor={wheel.color} stopOpacity=".15" /><stop offset="1" stopColor={wheel.color} stopOpacity=".6" /></radialGradient>
        <radialGradient id={`hub${uid}`} cx=".35" cy=".3"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".35" stopColor={wheel.color} /><stop offset="1" stopColor="#0a0b10" /></radialGradient>
        {RARITIES.map((r) => (
          <radialGradient key={r} id={`seg${uid}${r}`} cx="50" cy="50" r="44" gradientUnits="userSpaceOnUse">
            <stop offset=".15" stopColor="#0d0f17" /><stop offset=".7" stopColor={RARITY_COLOR[r]} stopOpacity=".22" /><stop offset="1" stopColor={RARITY_COLOR[r]} stopOpacity=".55" />
          </radialGradient>
        ))}
        <filter id={`glow${uid}`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.4" /></filter>
      </defs>
      {/* outer glow + rim */}
      <circle cx="50" cy="50" r="49" fill="none" stroke={wheel.color} strokeWidth="2.5" filter={`url(#glow${uid})`} opacity=".8" />
      <circle cx="50" cy="50" r="49" fill={`url(#rim${uid})`} stroke={wheel.color} strokeWidth="1.2" />
      <g className={idle ? 'wheel-idle' : undefined}>
        <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: '50px 50px' }} className="wheel-rot">
          {wheel.slots.map((s, i) => {
            const it = itemById(s.item)!
            const [x1, y1] = pt(i * seg, 44), [x2, y2] = pt((i + 1) * seg, 44)
            const mid = i * seg + seg / 2
            const have = owned.includes(s.item)
            const isDeco = it.kind === 'decoration'
            const [ix, iy] = pt(mid, isDeco ? 28 : 29)
            const w = isDeco ? 22 : 17
            return (
              <g key={s.item} className={have ? 'slot-owned' : undefined}>
                <path d={`M50 50 L${x1} ${y1} A44 44 0 0 1 ${x2} ${y2} Z`} fill={`url(#seg${uid}${it.rarity})`} />
                <path d={`M${pt(i * seg + 2, 43)[0]} ${pt(i * seg + 2, 43)[1]} A43 43 0 0 1 ${pt((i + 1) * seg - 2, 43)[0]} ${pt((i + 1) * seg - 2, 43)[1]}`} fill="none" stroke={RARITY_COLOR[it.rarity]} strokeWidth="1.8" strokeLinecap="round" />
                <line x1="50" y1="50" x2={x1} y2={y1} stroke="#ffffff" strokeOpacity=".14" strokeWidth=".5" />
                <g transform={`rotate(${mid} ${ix} ${iy})`}>
                  {isDeco
                    ? <image href={decorationUrl((it as DecoItem).file)} x={ix - w / 2} y={iy - w / 2} width={w} height={w} />
                    : <><circle cx={ix} cy={iy} r={w / 2 + 0.8} fill="#0a0b10" stroke={RARITY_COLOR[it.rarity]} strokeWidth=".7" /><AvatarSvgImage item={it as AvatarItem} x={ix - w / 2} y={iy - w / 2} w={w} /></>}
                </g>
                {have && <text x={pt(mid, 38)[0]} y={pt(mid, 38)[1] + 1.2} textAnchor="middle" fontSize="3.4" fontWeight="800" fill="#c6ff3d" transform={`rotate(${mid} ${pt(mid, 38)[0]} ${pt(mid, 38)[1]})`}>OWNED</text>}
              </g>
            )
          })}
        </g>
      </g>
      {/* light bulbs on the rim */}
      {Array.from({ length: BULBS }, (_, i) => {
        const [bx, by] = pt((i * 360) / BULBS, 46.6)
        return <circle key={i} className={`bulb ${i % 2 ? 'b-odd' : 'b-even'}`} cx={bx} cy={by} r="1.15" fill="#fff6d6" />
      })}
      {/* hub */}
      <circle cx="50" cy="50" r="9.5" fill={`url(#hub${uid})`} stroke="#0a0b10" strokeWidth="1.2" />
      <path d="M50 45.2 l1.4 3 3.2.4-2.3 2.2.6 3.2-2.9-1.6-2.9 1.6.6-3.2-2.3-2.2 3.2-.4z" fill="#fff" opacity=".9" />
      {/* pointer */}
      <g className="wheel-ptr">
        <path d="M50 12 L44 -1 Q50 -4 56 -1 Z" fill={wheel.color} stroke="#0a0b10" strokeWidth="1" />
        <circle cx="50" cy="1.2" r="1.6" fill="#fff" />
      </g>
    </svg>
  )
}

function WheelModal({ wheel, owned, onClose }: { wheel: WheelDef; owned: string[]; onClose: () => void }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [won, setWon] = useState<ShopItem | null>(null)
  const pool = wheel.slots.filter((s) => !owned.includes(s.item))
  const total = pool.reduce((a, s) => a + s.weight, 0)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !spinning) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [spinning, onClose])
  const spin = () => run(async () => {
    setWon(null)
    const id = await api.spinWheel(wheel.id) // the server decides the result
    const idx = wheel.slots.findIndex((s) => s.item === id)
    const seg = 360 / wheel.slots.length
    const jitter = (Math.random() - 0.5) * seg * 0.5 // land somewhere inside the slot, not always dead centre
    const target = 360 - (idx * seg + seg / 2) + jitter
    setSpinning(true)
    setRotation((r) => r - (r % 360) + 360 * 7 + target)
    window.setTimeout(() => { setSpinning(false); setWon(itemById(id) ?? null) }, 5300)
  })
  return (
    <div className="modal-backdrop" onClick={() => !spinning && onClose()}>
      <div className="modal wheel-modal" role="dialog" aria-modal="true" aria-label={wheel.name} onClick={(e) => e.stopPropagation()} style={{ ['--wc' as string]: wheel.color }}>
        <div className="modal-head">
          <h2>{wheel.name}</h2>
          <button className="icon-btn" onClick={onClose} disabled={spinning} aria-label="Close">✕</button>
        </div>
        <div className={`wheel-stage ${won ? 'has-win' : ''}`} style={won ? { ['--win' as string]: RARITY_COLOR[won.rarity] } : undefined}>
          <WheelSvg wheel={wheel} owned={owned} rotation={rotation} spinning={spinning} />
          {won && <div className="win-burst" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 25.7}deg`, ['--d' as string]: `${(i % 4) * 0.05}s` }} />)}</div>}
        </div>
        {won && (
          <div className="won" style={{ borderColor: RARITY_COLOR[won.rarity] }}>
            <ItemArt item={won} size={64} baseAvatar={me?.avatar} />
            <div><small className="muted">You won · <span style={{ color: RARITY_COLOR[won.rarity] }}>{won.rarity}</span></small><b style={{ color: RARITY_COLOR[won.rarity] }}>{won.name}</b></div>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.equipItem(won.kind, won.id), 'Equipped')}>Equip</button>
          </div>
        )}
        {!me ? <Link to="/login?next=/shop" className="btn btn-primary btn-block">Log in to spin</Link> : pool.length === 0 ? (
          <p className="notice">You already own everything on this wheel.</p>
        ) : (
          <button className="btn btn-primary btn-block btn-lg spin-btn" disabled={busy || spinning || me.balance < wheel.price} onClick={spin}>
            {spinning ? 'Spinning…' : me.balance < wheel.price ? `Need ${money(wheel.price)}` : won ? `Spin again · ${money(wheel.price)}` : `Spin · ${money(wheel.price)}`}
          </button>
        )}
        <details className="odds">
          <summary>Chances</summary>
          <ul>
            {wheel.slots.map((s) => {
              const it = itemById(s.item)!
              const have = owned.includes(s.item)
              return <li key={s.item}><span style={{ color: RARITY_COLOR[it.rarity] }}>{it.name}</span><span className="muted">{have ? 'owned' : `${((s.weight / total) * 100).toFixed(1)}%`}</span></li>
            })}
          </ul>
          <small className="muted">Cosmetics only. You never win an item you already own.</small>
        </details>
      </div>
    </div>
  )
}

/* ---------------- page ---------------- */
export default function Shop() {
  const { me } = useAuth()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') === 'locker' ? 'locker' : 'cosmetics'
  const { data: owned } = useLive(() => api.myItems(), [me?.id], [] as string[])
  const [style, setStyle] = useState<AvatarStyle | 'all'>('all')
  const [rarity, setRarity] = useState<Rarity | 'all'>('all')
  const [showAll, setShowAll] = useState(false)
  const [openWheel, setOpenWheel] = useState<WheelDef | null>(null)
  const [gift, setGift] = useState<{ items: ShopItem[]; initial: ShopItem | null } | null>(null)
  const featuredMode = style === 'all' && rarity === 'all' && !showAll
  const avatars = useMemo(
    () => (featuredMode ? FEATURED_AVATARS : AVATARS.filter((a) => (style === 'all' || a.style === style) && (rarity === 'all' || a.rarity === rarity))),
    [featuredMode, style, rarity],
  )
  const isOwned = (i: ShopItem) => owned.includes(i.id)
  const isEquipped = (i: ShopItem) => (i.kind === 'avatar' ? me?.avatar : me?.decoration) === i.id
  const setTab = (t: string) => { const n = new URLSearchParams(sp); if (t === 'cosmetics') n.delete('tab'); else n.set('tab', t); setSp(n, { replace: true }) }
  const giftAvatar = (i: ShopItem) => setGift({ items: AVATARS, initial: i })
  const giftDeco = (i: ShopItem) => setGift({ items: DECORATIONS, initial: i })

  return (
    <>
      <div className="shop-head">
        <span className="shop-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" /></svg>
        </span>
        <div>
          <p className="eyebrow">Customize your profile</p>
          <h1>Shop</h1>
        </div>
        {me && (
          <div className="shop-me">
            <Avatar name={me.username} size={44} avatar={me.avatar} decoration={me.decoration} />
            <div><small className="muted">Balance</small><b className="cash">{money(me.balance)}</b></div>
          </div>
        )}
      </div>

      <div className="shop-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'cosmetics'} className={tab === 'cosmetics' ? 'on' : ''} onClick={() => setTab('cosmetics')}>✦ Cosmetics</button>
        <button role="tab" aria-selected={tab === 'locker'} className={tab === 'locker' ? 'on' : ''} onClick={() => setTab('locker')}>Locker{owned.length ? ` (${owned.length})` : ''}</button>
      </div>

      {tab === 'cosmetics' ? (
        <>
          <h2 className="section-title">Wheels of Fortune</h2>
          <div className="wheel-grid">
            {WHEELS.map((w) => (
              <button key={w.id} className="wheel-card" style={{ ['--wc' as string]: w.color }} onClick={() => setOpenWheel(w)}>
                <div className="wheel-card-head"><b>{w.name}</b><span className="price-pill">{money(w.price)}</span></div>
                <div className="wheel-card-wheel"><WheelSvg wheel={w} owned={owned} rotation={0} idle /></div>
                <span className="wheel-cta">Spin now</span>
                <small className="muted">{w.tagline}</small>
              </button>
            ))}
          </div>

          <div className="section-head">
            <div className="title-row">
              <h2 className="section-title">Avatars</h2>
              <button className="gift-btn" onClick={() => setGift({ items: AVATARS, initial: null })}><GiftIcon /> Gift to Friend</button>
            </div>
            <small className="muted">{AVATARS.filter((a) => a.price === 0).length} free · permanent, never rotate</small>
          </div>
          <div className="filters">
            <div className="seg" role="radiogroup" aria-label="Avatar style">
              <button role="radio" aria-checked={style === 'all'} className={style === 'all' ? 'on' : ''} onClick={() => setStyle('all')}>All</button>
              {(Object.keys(STYLE_LABEL) as AvatarStyle[]).map((s) => <button key={s} role="radio" aria-checked={style === s} className={style === s ? 'on' : ''} onClick={() => setStyle(s)}>{STYLE_LABEL[s]}</button>)}
            </div>
            <select aria-label="Rarity" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | 'all')}>
              <option value="all">All rarities</option>
              {RARITIES.map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
            </select>
          </div>
          {featuredMode && <p className="muted small featured-note">★ Featured avatars</p>}
          <div className="item-grid">
            {avatars.map((a) => <ItemCard key={a.id} item={a} owned={isOwned(a)} equipped={isEquipped(a)} onGift={giftAvatar} />)}
          </div>
          {style === 'all' && rarity === 'all' && (
            <div className="show-more">
              <button className="btn btn-ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show less' : `Show all ${AVATARS.length} avatars`}</button>
            </div>
          )}

          <div className="section-head">
            <div className="title-row">
              <h2 className="section-title">Decorations</h2>
              <button className="gift-btn" onClick={() => setGift({ items: DECORATIONS, initial: null })}><GiftIcon /> Gift to Friend</button>
            </div>
            <small className="muted">Animated frames around your avatar</small>
          </div>
          <div className="item-grid">
            {DECORATIONS.map((d) => <ItemCard key={d.id} item={d} owned={isOwned(d)} equipped={isEquipped(d)} baseAvatar={me?.avatar} onGift={giftDeco} />)}
          </div>
        </>
      ) : (
        <Locker owned={owned} />
      )}

      {openWheel && <WheelModal wheel={openWheel} owned={owned} onClose={() => setOpenWheel(null)} />}
      {gift && <GiftModal items={gift.items} initial={gift.initial} onClose={() => setGift(null)} />}
    </>
  )
}

function Locker({ owned }: { owned: string[] }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  if (!me) return <p className="muted"><Link to="/login?next=/shop?tab=locker" className="link">Log in</Link> to see your items.</p>
  const avs = AVATARS.filter((a) => owned.includes(a.id))
  const decs = DECORATIONS.filter((d) => owned.includes(d.id))
  const Grid = ({ items }: { items: (AvatarItem | DecoItem)[] }) => (
    <div className="item-grid">{items.map((i) => <ItemCard key={i.id} item={i} owned equipped={(i.kind === 'avatar' ? me.avatar : me.decoration) === i.id} baseAvatar={me.avatar} />)}</div>
  )
  return (
    <>
      <div className="locker-hero card">
        <Avatar name={me.username} size={110} avatar={me.avatar} decoration={me.decoration} />
        <div>
          <h2>{me.username}</h2>
          <p className="muted">Avatar: <b>{itemById(me.avatar)?.name ?? 'Default'}</b> · Decoration: <b>{itemById(me.decoration)?.name ?? 'None'}</b></p>
          <div className="row gap wrap-row">
            {me.avatar && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.equipItem('avatar', null), 'Back to default avatar')}>Use default avatar</button>}
            {me.decoration && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.equipItem('decoration', null), 'Decoration removed')}>Remove decoration</button>}
          </div>
        </div>
      </div>
      <h2 className="section-title">My avatars ({avs.length})</h2>
      {avs.length ? <Grid items={avs} /> : <p className="muted">No avatars yet — there are free ones in the shop.</p>}
      <h2 className="section-title">My decorations ({decs.length})</h2>
      {decs.length ? <Grid items={decs} /> : <p className="muted">No decorations yet.</p>}
    </>
  )
}
