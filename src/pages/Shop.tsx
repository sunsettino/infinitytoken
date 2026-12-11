import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar } from '../components'
import { money, useAction, useAuth, useLive } from '../lib'
import {
  AVATARS, DECORATIONS, RARITY_COLOR, WHEELS, itemById,
  type AvatarItem, type AvatarStyle, type DecoItem, type Rarity, type ShopItem, type WheelDef,
} from '../shop/catalog'
import { AvatarImg, AvatarSvgImage } from '../shop/art'

const STYLE_LABEL: Record<AvatarStyle, string> = { thumbs: 'Thumbs', pixelArt: 'Pixel', bottts: 'Bots', lorelei: 'Lorelei', notionists: 'Sketch', openPeeps: 'Peeps' }
const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'mythic', 'legendary']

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

function ItemCard({ item, owned, equipped, baseAvatar }: { item: ShopItem; owned: boolean; equipped: boolean; baseAvatar?: string | null }) {
  return (
    <div className={`item-card ${equipped ? 'equipped' : ''}`} style={{ ['--rar' as string]: RARITY_COLOR[item.rarity] }}>
      <div className="item-top">
        <RarityTag r={item.rarity} />
        {owned && <span className="owned-tag">{equipped ? 'Equipped' : 'Owned'}</span>}
      </div>
      <div className="item-art"><ItemArt item={item} size={item.kind === 'avatar' ? 96 : 76} baseAvatar={baseAvatar} /></div>
      <div className="item-name">{item.name}</div>
      <div className="item-price">{item.price === 0 ? <b className="cash">FREE</b> : <b>{money(item.price)}</b>}</div>
      <ItemAction item={item} owned={owned} equipped={equipped} />
    </div>
  )
}

/* ---------------- wheel of fortune ---------------- */
function WheelSvg({ wheel, owned, rotation, size }: { wheel: WheelDef; owned: string[]; rotation: number; size: number }) {
  const n = wheel.slots.length
  const seg = 360 / n
  const pt = (deg: number, r: number) => [50 + r * Math.sin((deg * Math.PI) / 180), 50 - r * Math.cos((deg * Math.PI) / 180)]
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className="wheel-svg">
      <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: '50px 50px' }} className="wheel-rot">
        {wheel.slots.map((s, i) => {
          const it = itemById(s.item)!
          const [x1, y1] = pt(i * seg, 48), [x2, y2] = pt((i + 1) * seg, 48)
          const [ix, iy] = pt(i * seg + seg / 2, 31)
          const have = owned.includes(s.item)
          return (
            <g key={s.item} opacity={have ? 0.35 : 1}>
              <path d={`M50 50 L${x1} ${y1} A48 48 0 0 1 ${x2} ${y2} Z`} fill={i % 2 ? '#1d2130' : '#161924'} stroke={RARITY_COLOR[it.rarity]} strokeWidth=".6" />
              <path d={`M${x1} ${y1} A48 48 0 0 1 ${x2} ${y2}`} fill="none" stroke={RARITY_COLOR[it.rarity]} strokeWidth="2.4" />
              {it.kind === 'avatar'
                ? <AvatarSvgImage item={it as AvatarItem} x={ix - 8} y={iy - 8} w={16} transform={`rotate(${i * seg + seg / 2} ${ix} ${iy})`} />
                : <text x={ix} y={iy + 2.5} textAnchor="middle" fontSize="8" fill={RARITY_COLOR[it.rarity]} transform={`rotate(${i * seg + seg / 2} ${ix} ${iy})`}>✦</text>}
            </g>
          )
        })}
        <circle cx="50" cy="50" r="48" fill="none" stroke={wheel.color} strokeWidth="1.2" />
      </g>
      <circle cx="50" cy="50" r="7" fill="#0a0b10" stroke={wheel.color} strokeWidth="1.5" />
      <path d="M50 10 L44.5 0 L55.5 0 Z" fill={wheel.color} stroke="#0a0b10" strokeWidth=".8" />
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
    const target = 360 - (idx * seg + seg / 2)
    setSpinning(true)
    setRotation((r) => r - (r % 360) + 360 * 6 + target)
    window.setTimeout(() => { setSpinning(false); setWon(itemById(id) ?? null) }, 4300)
  })
  return (
    <div className="modal-backdrop" onClick={() => !spinning && onClose()}>
      <div className="modal wheel-modal" role="dialog" aria-modal="true" aria-label={wheel.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{wheel.name}</h2>
          <button className="icon-btn" onClick={onClose} disabled={spinning} aria-label="Close">✕</button>
        </div>
        <div className="wheel-stage"><WheelSvg wheel={wheel} owned={owned} rotation={rotation} size={300} /></div>
        {won ? (
          <div className="won">
            <ItemArt item={won} size={64} baseAvatar={me?.avatar} />
            <div><small className="muted">You won</small><b style={{ color: RARITY_COLOR[won.rarity] }}>{won.name}</b></div>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.equipItem(won.kind, won.id), 'Equipped')}>Equip</button>
          </div>
        ) : null}
        {!me ? <Link to="/login?next=/shop" className="btn btn-primary btn-block">Log in to spin</Link> : pool.length === 0 ? (
          <p className="notice">You already own everything on this wheel.</p>
        ) : (
          <button className="btn btn-primary btn-block btn-lg" disabled={busy || spinning || me.balance < wheel.price} onClick={spin}>
            {spinning ? 'Spinning…' : me.balance < wheel.price ? `Need ${money(wheel.price)}` : `Spin · ${money(wheel.price)}`}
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
  const [openWheel, setOpenWheel] = useState<WheelDef | null>(null)
  const avatars = useMemo(() => AVATARS.filter((a) => (style === 'all' || a.style === style) && (rarity === 'all' || a.rarity === rarity)), [style, rarity])
  const isOwned = (i: ShopItem) => owned.includes(i.id)
  const isEquipped = (i: ShopItem) => (i.kind === 'avatar' ? me?.avatar : me?.decoration) === i.id
  const setTab = (t: string) => { const n = new URLSearchParams(sp); if (t === 'cosmetics') n.delete('tab'); else n.set('tab', t); setSp(n, { replace: true }) }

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
                <WheelSvg wheel={w} owned={owned} rotation={0} size={150} />
                <small className="muted">{w.tagline} · click to spin</small>
              </button>
            ))}
          </div>

          <div className="section-head">
            <h2 className="section-title">Avatars</h2>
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
          <div className="item-grid">
            {avatars.map((a) => <ItemCard key={a.id} item={a} owned={isOwned(a)} equipped={isEquipped(a)} />)}
          </div>

          <div className="section-head">
            <h2 className="section-title">Decorations</h2>
            <small className="muted">Animated frames around your avatar</small>
          </div>
          <div className="item-grid">
            {DECORATIONS.map((d) => <ItemCard key={d.id} item={d} owned={isOwned(d)} equipped={isEquipped(d)} baseAvatar={me?.avatar} />)}
          </div>
        </>
      ) : (
        <Locker owned={owned} />
      )}

      {openWheel && <WheelModal wheel={openWheel} owned={owned} onClose={() => setOpenWheel(null)} />}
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
