import { useEffect, useId, useMemo, useState } from 'react'
import { VipBanner, VipModal } from '../vip'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar } from '../components'
import { errMsg, useAction, useAuth, useLive } from '../lib'
import { Select } from '../ui/Select'
import {
  ANIMATED_STICKERS, STATIC_STICKERS, STICKERS, STICKER_ANIM_PRICE, STICKER_STATIC_PRICE, type StickerItem, type WearableItem,
  AVATARS, byRarity, CUSTOM_TITLE_GLOW_PRICE, CUSTOM_TITLE_MAX, CUSTOM_TITLE_PRICE, DECORATIONS, customTitlePrice, FEATURED_AVATARS, FEATURED_DECORATIONS, RARITY_COLOR, TITLES, WHEELS, itemById,
  type AvatarItem, type AvatarStyle, type DecoItem, type Rarity, type ShopItem, type TitleItem, type WheelDef,
} from '../shop/catalog'
import { TitleText, resolveTitle } from '../shop/title'
import { isHexColor, titleProblem } from '../moderation'
import { AvatarImg, AvatarSvgImage, decorationUrl } from '../shop/art'
import type { CryptoOrder, CryptoQuote, PaypalOrder, CustomTitle, GiftTarget, SpinResult, WheelSlotRow, WheelsToday } from '../types'
import { CryptoCheckout, PaymentRules, UsdcIcon, usdc } from '../checkout'
import { PaypalCheckout, PaypalIcon, PaypalRules, paypalEnabled } from '../paypalCheckout'
import { LoginButton } from '../loginModal'
import { Tok, TokenIcon } from '../token'
import { StickerArt } from '../shop/stickerArt'
import UpgradesShop from './Upgrades'

/** order = order of the filter buttons after "All" */
const STYLE_LABEL: Record<AvatarStyle, string> = { special: 'Special', fan: 'Fan', thumbs: 'Thumbs', lorelei: 'Lorelei' }
const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'mythic', 'legendary']

const GiftIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
  </svg>
)

/** Small artwork of any item: avatar image, or a sample avatar wearing the decoration. */
function ItemArt({ item, size, baseAvatar }: { item: ShopItem; size: number; baseAvatar?: string | null }) {
  if (item.kind === 'avatar') return <AvatarImg item={item} size={size} className="item-img" />
  if (item.kind === 'sticker') return <StickerArt item={item} size={size} />
  if (item.kind === 'title') {
    return (
      <span className="title-art" style={{ width: size, height: size }}>
        <TitleText look={{ text: item.name, color: item.color, glow: item.glow }} size={Math.max(8, Math.round(size * 0.21))} />
      </span>
    )
  }
  return <Avatar name="CV" size={size} avatar={baseAvatar ?? 'av_thumbs_1'} decoration={item.id} />
}

function RarityTag({ r }: { r: Rarity }) {
  return <span className="rarity" style={{ color: RARITY_COLOR[r], borderColor: RARITY_COLOR[r] + '66' }}>{r}</span>
}

/** Buy / claim / equip button for one item. */
function ItemAction({ item, owned, equipped }: { item: WearableItem; owned: boolean; equipped: boolean }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  if (!me) return <LoginButton next="/shop" className="btn btn-primary btn-sm btn-block">{item.price === 0 ? 'Claim free' : <>Buy · <Tok v={item.price} /></>}</LoginButton>
  if (equipped) {
    return item.kind !== 'avatar'
      ? <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipItem(item.kind, null), item.kind === 'title' ? 'Title removed' : 'Decoration removed')}>Unequip</button>
      : <button className="btn btn-ghost btn-sm btn-block" disabled>Equipped</button>
  }
  if (owned) return <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipItem(item.kind, item.id), `${item.name} equipped`)}>Equip</button>
  return (
    <button className="btn btn-primary btn-sm btn-block" disabled={busy || me.balance < item.price}
      onClick={() => run(async () => { await api.buyItem(item.id); await api.equipItem(item.kind, item.id) }, item.price ? `${item.name} bought & equipped` : `${item.name} claimed & equipped`)}>
      {item.price === 0 ? 'Claim free' : me.balance < item.price ? <>Need <Tok v={item.price} /></> : <>Buy · <Tok v={item.price} /></>}
    </button>
  )
}

const saleOf = (item: ShopItem) => (item.kind === 'title' && item.listPrice ? Math.round((1 - item.price / item.listPrice) * 100) : 0)

/** inLocker: the item is already yours, so no price, discount or sale badge. */
function ItemCard({ item, owned, equipped, baseAvatar, onGift, inLocker }: { item: WearableItem; owned: boolean; equipped: boolean; baseAvatar?: string | null; onGift?: (i: ShopItem) => void; inLocker?: boolean }) {
  const sale = inLocker ? 0 : saleOf(item)
  return (
    <div className={`item-card ${item.kind === 'title' ? 'title-card' : ''} ${sale ? 'on-sale' : ''} ${equipped ? 'equipped' : ''}`} style={{ ['--rar' as string]: RARITY_COLOR[item.rarity] }}>
      {sale > 0 && <span className="sale-badge">{sale}% OFF</span>}
      <div className="item-top">
        <RarityTag r={item.rarity} />
        <span className="row gap-sm">
          {onGift && item.price > 0 && (
            <button className="gift-icon" onClick={() => onGift(item)} aria-label={`Gift ${item.name} to a friend`} title="Gift to a friend"><GiftIcon /></button>
          )}
        </span>
      </div>
      {item.kind === 'title'
        ? <div className="item-art title-big"><TitleText look={{ text: item.name, color: item.color, glow: item.glow }} size={22} /></div>
        : <><div className="item-art"><ItemArt item={item} size={item.kind === 'avatar' ? 96 : 76} baseAvatar={baseAvatar} /></div><div className="item-name">{item.name}</div></>}
      {!inLocker && <div className="item-price">
        {item.price === 0 ? <b className="cash">FREE</b> : <>
          {item.kind === 'title' && item.listPrice ? <s className="list-price"><Tok v={item.listPrice} /></s> : null}
          <b className={sale ? 'sale-price' : undefined}><Tok v={item.price} /></b>
        </>}
      </div>}
      {owned && <span className={`owned-tag ${equipped ? 'is-equipped' : ''}`}>{equipped ? '✓ Equipped' : 'Owned'}</span>}
      <ItemAction item={item} owned={owned} equipped={equipped} />
    </div>
  )
}

/* ---------------- custom titles ---------------- */
const PRESET_COLORS = ['#FFFFFF', '#FFD23F', '#FF8A1F', '#FF3B3B', '#FF4FD8', '#B06BFF', '#35A2FF', '#2EE6D6', '#4ADE80']

/** Shop card that opens the custom title editor. */
function CreateTitleCard({ onCreate }: { onCreate: () => void }) {
  const { me } = useAuth()
  return (
    <div className="item-card title-card create-title">
      <div className="item-top"><span className="rarity rarity-custom">custom</span></div>
      <div className="item-art title-big"><span className="ptitle create-text" style={{ fontSize: 20 }}>Your tag</span></div>
      <div className="item-price"><b><Tok v={CUSTOM_TITLE_PRICE} /></b></div>
      {me
        ? <button className="btn btn-primary btn-sm btn-block" onClick={onCreate}>Create</button>
        : <LoginButton next="/shop" className="btn btn-primary btn-sm btn-block">Create</LoginButton>}
    </div>
  )
}

/** Popup: write a title (max 9 characters), pick its colour and glow, for yourself or as a gift. */
function CustomTitleModal({ onClose }: { onClose: () => void }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  const [mode, setMode] = useState<'me' | 'gift'>('me')
  const [text, setText] = useState('')
  const [color, setColor] = useState('#FFD23F')
  const [hex, setHex] = useState('#FFD23F')
  const [glow, setGlow] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GiftTarget[]>([])
  const [friend, setFriend] = useState<GiftTarget | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  useEffect(() => {
    if (mode !== 'gift' || query.trim().length < 2) return
    const t = setTimeout(() => { api.giftSearch('custom_title', query).then(setResults).catch(() => setResults([])) }, 250)
    return () => clearTimeout(t)
  }, [query, mode])
  if (!me) return null
  const price = customTitlePrice(glow)
  const problem = text ? titleProblem(text) : null
  const pick = (c: string) => { setColor(c.toUpperCase()); setHex(c.toUpperCase()) }
  const valid = !!text.trim() && !problem && isHexColor(color)
  const canPay = me.balance >= price
  const who = mode === 'gift' && friend ? friend : me
  const submit = () => mode === 'me'
    ? run(async () => { const id = await api.buyCustomTitle(text.trim(), color, glow); await api.equipCustomTitle(id) }, 'Custom title created & equipped')
      .then((ok) => { if (ok) onClose() })
    : run(() => api.giftCustomTitle(text.trim(), color, glow, friend!.username), `🎁 Custom title sent to ${friend!.username}`)
      .then((ok) => { if (ok) onClose() })
  const label = !canPay ? <>Need <Tok v={price} /></>
    : mode === 'me' ? <>Buy · <Tok v={price} /></>
    : friend ? <>Gift to {friend.username} · <Tok v={price} /></> : 'Choose a friend'
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal ctitle-modal" role="dialog" aria-modal="true" aria-label="Custom title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Custom title</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="seg ctitle-mode" role="radiogroup" aria-label="Who is it for">
          <button role="radio" aria-checked={mode === 'me'} className={mode === 'me' ? 'on' : ''} onClick={() => setMode('me')}>For me</button>
          <button role="radio" aria-checked={mode === 'gift'} className={mode === 'gift' ? 'on' : ''} onClick={() => setMode('gift')}><GiftIcon /> Gift to a friend</button>
        </div>
        {mode === 'gift' && (
          <div className="field">
            <span>Send to</span>
            {friend ? (
              <div className="gift-row ctitle-friend">
                <Avatar name={friend.username} size={32} avatar={friend.avatar} decoration={friend.decoration} />
                <b className="grow">{friend.username}</b>
                <button className="btn btn-ghost btn-sm" onClick={() => { setFriend(null); setQuery('') }}>Change</button>
              </div>
            ) : (
              <>
                <input className="gift-search" type="search" placeholder="Search for player" value={query} autoFocus
                  onChange={(e) => { setQuery(e.target.value); if (e.target.value.trim().length < 2) setResults([]) }} aria-label="Search for player" />
                <div className="gift-results ctitle-results">
                  {query.trim().length < 2 ? <p className="muted small">Type at least 2 letters of a username.</p>
                    : results.length === 0 ? <p className="muted small">No players found.</p>
                    : results.map((p) => (
                      <button key={p.id} className="gift-row gift-pick-row" onClick={() => setFriend(p)}>
                        <Avatar name={p.username} size={32} avatar={p.avatar} decoration={p.decoration} />
                        <b className="grow">{p.username}</b>
                        <span className="muted small">Select</span>
                      </button>
                    ))}
                </div>
              </>
            )}
          </div>
        )}
        <div className="ctitle-preview">
          <Avatar name={who.username} size={52} avatar={who.avatar} decoration={who.decoration} />
          <div className="ctitle-preview-id">
            <b>{who.username}</b>
            <TitleText look={{ text: text.trim() || 'Your tag', color: isHexColor(color) ? color : '#FFFFFF', glow }} size={14} />
          </div>
        </div>
        <label className="field">
          <span className="row field-head"><span>Title</span><small className="muted">{text.length}/{CUSTOM_TITLE_MAX}</small></span>
          <input className="ctitle-input" value={text} maxLength={CUSTOM_TITLE_MAX} autoFocus={mode === 'me'} placeholder="e.g. GOAT" onChange={(e) => setText(e.target.value)}
            aria-invalid={!!problem} aria-describedby={problem ? 'ctitle-err' : undefined} />
        </label>
        {problem && <p id="ctitle-err" className="form-error" role="alert">{problem}</p>}
        <div className="field">
          <span>Colour</span>
          <div className="swatches" role="radiogroup" aria-label="Colour">
            {PRESET_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} className={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => pick(c)} />
            ))}
            <label className="swatch swatch-picker" title="Any colour">
              <input type="color" value={isHexColor(color) ? color.toLowerCase() : '#ffffff'} onChange={(e) => pick(e.target.value)} aria-label="Pick any colour" />
            </label>
            <input className="hex-input" value={hex} maxLength={7} spellCheck={false} aria-label="Colour code"
              onChange={(e) => { const v = e.target.value.startsWith('#') ? e.target.value : '#' + e.target.value; setHex(v.toUpperCase()); if (isHexColor(v)) setColor(v.toUpperCase()) }} />
          </div>
          {!isHexColor(hex) && <small className="form-error">Use a code like #FF3B3B.</small>}
        </div>
        <label className="glow-toggle">
          <input type="checkbox" checked={glow} onChange={(e) => setGlow(e.target.checked)} />
          <span className="glow-switch" aria-hidden="true" />
          <span><b>Glow</b> <span className="glow-price">+<Tok v={CUSTOM_TITLE_GLOW_PRICE} /></span> <small className="muted">— shines like the legendary ones</small></span>
        </label>
        <p className="muted small">
          {mode === 'me'
            ? 'Only you will own it: it goes to your Locker and is equipped right away.'
            : 'Only your friend will own it: it goes to their Locker and they get a notification.'} Offensive words are not allowed.
        </p>
        <button className="btn btn-primary btn-block btn-lg" disabled={busy || !valid || !canPay || (mode === 'gift' && !friend)} onClick={submit}>{label}</button>
      </div>
    </div>
  )
}

/** A custom title in your Locker. */
function OwnedCustomTitle({ t, equipped }: { t: CustomTitle; equipped: boolean }) {
  const { busy, run } = useAction()
  return (
    <div className={`item-card title-card ${equipped ? 'equipped' : ''}`} style={{ ['--rar' as string]: t.color }}>
      <div className="item-top"><span className="rarity rarity-custom">custom</span></div>
      <div className="item-art title-big"><TitleText look={{ text: t.text, color: t.color, glow: t.glow }} size={22} /></div>
      <span className={`owned-tag ${equipped ? 'is-equipped' : ''}`}>{equipped ? '✓ Equipped' : 'Only yours'}</span>
      {equipped
        ? <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipItem('title', null), 'Title removed')}>Unequip</button>
        : <button className="btn btn-ghost btn-sm btn-block" disabled={busy} onClick={() => run(() => api.equipCustomTitle(t.id), 'Title equipped')}>Equip</button>}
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
        {!me ? <LoginButton next="/shop" className="btn btn-primary btn-block">Log in to send gifts</LoginButton> : (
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
              <span className="muted">You pay <b className="cash"><Tok v={item.price} /></b> · balance <Tok v={me.balance} /></span>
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
                      {me.balance < item.price ? 'Not enough' : <>Gift · <Tok v={item.price} /></>}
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
const VIEWBOX = '-2 -4 104 106'

/**
 * Wheel order: rarities alternate around the wheel instead of sitting in blocks.
 * Greedy: always take the rarity with the most slots left that differs from the previous one (and, for the last slot, from the first).
 * Only the display order changes: the server still picks the result by weight. Deterministic, so the wheel looks the same on every render.
 */
function mixWheel(slots: WheelSlotRow[]): WheelSlotRow[] {
  const groups = new Map<string, WheelSlotRow[]>()
  for (const s of slots) { const r = itemById(s.item)?.rarity ?? '?'; groups.set(r, [...(groups.get(r) ?? []), s]) }
  const out: WheelSlotRow[] = []
  const rarityOf = (s?: WheelSlotRow) => (s ? itemById(s.item)?.rarity ?? '?' : null)
  while (out.length < slots.length) {
    const prev = rarityOf(out[out.length - 1])
    const first = rarityOf(out[0])
    const last = out.length === slots.length - 1
    const left = [...groups.entries()].filter(([, g]) => g.length > 0).sort((a, b) => b[1].length - a[1].length)
    const pick = left.find(([r]) => r !== prev && !(last && r === first)) ?? left.find(([r]) => r !== prev) ?? left[0]
    out.push(pick[1].shift()!)
  }
  return out
}
const wheelsTodayMixed = () => api.wheelsToday().then((t): WheelsToday => ({ ...t, slots: Object.fromEntries(Object.entries(t.slots).map(([k, v]) => [k, mixWheel(v)])) }))

/**
 * Three stacked layers: back (rim), spinning slots, front (bulbs, hub, pointer).
 * Only the slots layer rotates, and it is an HTML element so the browser spins it on the GPU:
 * smooth even when every slot is dimmed as OWNED (the old SVG-group rotation repainted everything each frame).
 */
function WheelSvg({ wheel, slots, owned, rotation, spinning, idle }: { wheel: WheelDef; slots: WheelSlotRow[]; owned: string[]; rotation: number; spinning?: boolean; idle?: boolean }) {
  const uid = useId().replace(/:/g, '')
  const n = Math.max(slots.length, 1)
  const seg = 360 / n
  const pt = (deg: number, r: number) => [50 + r * Math.sin((deg * Math.PI) / 180), 50 - r * Math.cos((deg * Math.PI) / 180)]
  return (
    <div className={`wheel-svg ${spinning ? 'is-spinning' : ''}`} role="img" aria-label={wheel.name}>
      {/* back: outer glow + rim */}
      <svg viewBox={VIEWBOX} className="wheel-layer" aria-hidden="true">
        <defs>
          <radialGradient id={`rim${uid}`}><stop offset=".85" stopColor={wheel.color} stopOpacity=".15" /><stop offset="1" stopColor={wheel.color} stopOpacity=".6" /></radialGradient>
          <filter id={`glow${uid}`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.4" /></filter>
        </defs>
        <circle cx="50" cy="50" r="49" fill="none" stroke={wheel.color} strokeWidth="2.5" filter={`url(#glow${uid})`} opacity=".8" />
        <circle cx="50" cy="50" r="49" fill={`url(#rim${uid})`} stroke={wheel.color} strokeWidth="1.2" />
      </svg>
      {/* spinning slots */}
      <div className={`wheel-spin ${idle ? 'wheel-idle' : ''}`} style={idle ? undefined : { transform: `rotate(${rotation}deg)` }}>
        <svg viewBox={VIEWBOX} className="wheel-layer" aria-hidden="true">
          <defs>
            {RARITIES.map((r) => (
              <radialGradient key={r} id={`seg${uid}${r}`} cx="50" cy="50" r="44" gradientUnits="userSpaceOnUse">
                <stop offset=".15" stopColor="#0d0f17" /><stop offset=".7" stopColor={RARITY_COLOR[r]} stopOpacity=".22" /><stop offset="1" stopColor={RARITY_COLOR[r]} stopOpacity=".55" />
              </radialGradient>
            ))}
          </defs>
          {slots.map((s, i) => {
            const it = itemById(s.item)
            if (!it) return null
            const [x1, y1] = pt(i * seg, 44), [x2, y2] = pt((i + 1) * seg, 44)
            const wedge = `M50 50 L${x1} ${y1} A44 44 0 0 1 ${x2} ${y2} Z`
            const mid = i * seg + seg / 2
            const have = owned.includes(s.item)
            const isDeco = it.kind === 'decoration'
            const [ix, iy] = pt(mid, isDeco ? 28 : 29)
            const w = isDeco ? 22 : 17
            const [tx, ty] = pt(mid, 38)
            return (
              <g key={s.item} className={have ? 'slot-owned' : undefined}>
                <path d={wedge} fill={`url(#seg${uid}${it.rarity})`} />
                <path d={`M${pt(i * seg + 2, 43)[0]} ${pt(i * seg + 2, 43)[1]} A43 43 0 0 1 ${pt((i + 1) * seg - 2, 43)[0]} ${pt((i + 1) * seg - 2, 43)[1]}`} fill="none" stroke={RARITY_COLOR[it.rarity]} strokeWidth="1.8" strokeLinecap="round" />
                <line x1="50" y1="50" x2={x1} y2={y1} stroke="#ffffff" strokeOpacity=".14" strokeWidth=".5" />
                <g transform={`rotate(${mid} ${ix} ${iy})`}>
                  {isDeco
                    ? <image href={decorationUrl((it as DecoItem).file)} x={ix - w / 2} y={iy - w / 2} width={w} height={w} />
                    : <><circle cx={ix} cy={iy} r={w / 2 + 0.8} fill="#0a0b10" stroke={RARITY_COLOR[it.rarity]} strokeWidth=".7" /><AvatarSvgImage item={it as AvatarItem} x={ix - w / 2} y={iy - w / 2} w={w} /></>}
                </g>
                {/* owned: dark veil drawn on top (cheap) instead of group opacity (forces a repaint per slot per frame) */}
                {have && <path d={wedge} fill="#0a0b10" fillOpacity=".58" />}
                {have && <text x={tx} y={ty + 1.2} textAnchor="middle" fontSize="3.4" fontWeight="800" fill="#c6ff3d" transform={`rotate(${mid} ${tx} ${ty})`}>OWNED</text>}
              </g>
            )
          })}
        </svg>
      </div>
      {/* front: light bulbs, hub, pointer */}
      <svg viewBox={VIEWBOX} className="wheel-layer" aria-hidden="true">
        <defs>
          <radialGradient id={`hub${uid}`} cx=".35" cy=".3"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".35" stopColor={wheel.color} /><stop offset="1" stopColor="#0a0b10" /></radialGradient>
        </defs>
        {Array.from({ length: BULBS }, (_, i) => {
          const [bx, by] = pt((i * 360) / BULBS, 46.6)
          return <circle key={i} className={`bulb ${i % 2 ? 'b-odd' : 'b-even'}`} cx={bx} cy={by} r="1.15" fill="#fff6d6" />
        })}
        <circle cx="50" cy="50" r="9.5" fill={`url(#hub${uid})`} stroke="#0a0b10" strokeWidth="1.2" />
        <path d="M50 45.2 l1.4 3 3.2.4-2.3 2.2.6 3.2-2.9-1.6-2.9 1.6.6-3.2-2.3-2.2 3.2-.4z" fill="#fff" opacity=".9" />
        <g className="wheel-ptr">
          <path d="M50 12 L44 -1 Q50 -4 56 -1 Z" fill={wheel.color} stroke="#0a0b10" strokeWidth="1" />
          <circle cx="50" cy="1.2" r="1.6" fill="#fff" />
        </g>
      </svg>
    </div>
  )
}

function WheelModal({ wheel, slots: liveSlots, owned: liveOwned, free = 0, onClose }: { wheel: WheelDef; slots: WheelSlotRow[]; owned: string[]; free?: number; onClose: () => void }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<{ item: ShopItem; kind: SpinResult['result']; refund: number } | null>(null)
  // The page refreshes right after the spin request (new item owned, new balance). Freeze what the
  // wheel shows from the moment you press Spin, so the item you are winning isn't marked OWNED mid-spin.
  const [frozen, setFrozen] = useState<{ slots: WheelSlotRow[]; owned: string[] } | null>(null)
  const slots = frozen?.slots ?? liveSlots
  const owned = frozen?.owned ?? liveOwned
  const won = result?.kind === 'won' ? result.item : null
  const total = slots.reduce((a, s) => a + s.weight, 0)
  const ownedText = wheel.ownedRefund > 0 ? <>owned → <Tok v={wheel.ownedRefund} size={12} /> back</> : 'owned → lose'
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !spinning) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [spinning, onClose])
  const spin = () => run(async () => {
    setResult(null)
    const snap = { slots: liveSlots, owned: liveOwned }
    setFrozen(snap)
    let res: SpinResult
    try { res = await api.spinWheel(wheel.id) } // the server decides the result
    catch (e) { setFrozen(null); throw e }
    // if the wheels rotated (new UTC day) since the page loaded, show today's slots
    if (!snap.slots.some((s) => s.item === res.item)) {
      const today = await wheelsTodayMixed()
      snap.slots = today.slots[wheel.id] ?? snap.slots
      setFrozen({ ...snap })
    }
    const idx = Math.max(0, snap.slots.findIndex((s) => s.item === res.item))
    const seg = 360 / Math.max(snap.slots.length, 1)
    const jitter = (Math.random() - 0.5) * seg * 0.5 // land somewhere inside the slot, not always dead centre
    const target = 360 - (idx * seg + seg / 2) + jitter
    setSpinning(true)
    setRotation((r) => r - (r % 360) + 360 * 7 + target)
    window.setTimeout(() => { setSpinning(false); const it = itemById(res.item); if (it) setResult({ item: it, kind: res.result, refund: res.refund }) }, 5300)
  })
  return (
    <div className="modal-backdrop" onClick={() => !spinning && onClose()}>
      <div className="modal wheel-modal" role="dialog" aria-modal="true" aria-label={wheel.name} onClick={(e) => e.stopPropagation()} style={{ ['--wc' as string]: wheel.color }}>
        <div className="modal-head">
          <h2>{wheel.name}</h2>
          <button className="icon-btn" onClick={onClose} disabled={spinning} aria-label="Close">✕</button>
        </div>
        <div className={`wheel-stage ${won ? 'has-win' : ''}`} style={won ? { ['--win' as string]: RARITY_COLOR[won.rarity] } : undefined}>
          <WheelSvg wheel={wheel} slots={slots} owned={owned} rotation={rotation} spinning={spinning} />
          {won && <div className="win-burst" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 25.7}deg`, ['--d' as string]: `${(i % 4) * 0.05}s` }} />)}</div>}
        </div>
        {won && (
          <div className="won" style={{ borderColor: RARITY_COLOR[won.rarity] }}>
            <ItemArt item={won} size={64} baseAvatar={me?.avatar} />
            <div><small className="muted">You won · <span style={{ color: RARITY_COLOR[won.rarity] }}>{won.rarity}</span></small><b style={{ color: RARITY_COLOR[won.rarity] }}>{won.name}</b></div>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.equipItem((won as WearableItem).kind, won.id), 'Equipped')}>Equip</button>
          </div>
        )}
        {result?.kind === 'refund' && (
          <div className="won refund">
            <TokenIcon size={40} className="refund-coin" />
            <div><small className="muted">Legend bonus</small><b><Tok v={result.refund} /> has been returned to your balance</b></div>
          </div>
        )}
        {result?.kind === 'lost' && (
          <div className="won lost">
            <ItemArt item={result.item} size={56} baseAvatar={me?.avatar} />
            <div><small className="muted">Already owned</small><b>You lost — you already have {result.item.name}</b></div>
          </div>
        )}
        {!me ? <LoginButton next="/shop" className="btn btn-primary btn-block btn-lg spin-btn"><>Spin · <Tok v={wheel.price} /></></LoginButton> : (
          <button className={`btn btn-primary btn-block btn-lg spin-btn ${free > 0 ? 'free' : ''}`} disabled={busy || spinning || (free === 0 && me.balance < wheel.price)} onClick={spin}>
            {spinning ? 'Spinning…' : free > 0 ? <>🎁 Free spin · {free} left</> : me.balance < wheel.price ? <>Need <Tok v={wheel.price} /></> : result ? <>Spin again · <Tok v={wheel.price} /></> : <>Spin · <Tok v={wheel.price} /></>}
          </button>
        )}
        <details className="odds">
          <summary>Chances</summary>
          <ul>
            {slots.map((s) => {
              const it = itemById(s.item)
              if (!it) return null
              const have = owned.includes(s.item)
              return <li key={s.item}><span style={{ color: RARITY_COLOR[it.rarity] }}>{it.name}</span><span className="muted">{`${((s.weight / total) * 100).toFixed(1)}%`}{have ? <> · {ownedText}</> : ''}</span></li>
            })}
          </ul>
          <small className="muted">Cosmetics only. New items every day at 00:00 UTC. Landing on something you own: {wheel.ownedRefund > 0 ? <>you get <Tok v={wheel.ownedRefund} size={12} /> back</> : 'you lose the spin'}.</small>
        </details>
      </div>
    </div>
  )
}

/** Countdown to the next 00:00 UTC, when the wheels get new items. */
function ResetTimer({ onReset }: { onReset: () => void }) {
  const next = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) }
  const [left, setLeft] = useState(() => next() - Date.now())
  useEffect(() => {
    const t = setInterval(() => {
      const l = next() - Date.now()
      setLeft((prev) => { if (l > prev) onReset(); return l }) // passed midnight -> new wheels
    }, 1000)
    return () => clearInterval(t)
  }, [onReset])
  const sec = Math.max(0, Math.floor(left / 1000))
  const parts = [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((n) => String(n).padStart(2, '0'))
  return (
    <div className="reset-timer" aria-label={`New wheels in ${parts.join(':')}`}>
      <span className="reset-label">New wheels in</span>
      {parts.map((p, i) => <span key={i} className="reset-box"><b>{p}</b><small>{['hrs', 'min', 'sec'][i]}</small></span>)}
    </div>
  )
}

/* ---------------- page ---------------- */
const equippedId = (me: { avatar?: string | null; decoration?: string | null; title?: string | null } | null, kind: ShopItem['kind']) =>
  kind === 'avatar' ? me?.avatar : kind === 'decoration' ? me?.decoration : me?.title
const isCustomEquipped = (me: { title?: string | null; title_text?: string | null; title_color?: string | null; title_glow?: boolean | null } | null, t: CustomTitle) =>
  me?.title === 'custom' && me.title_text === t.text && me.title_color === t.color && !!me.title_glow === !!t.glow

export default function Shop() {
  const { me } = useAuth()
  const [sp, setSp] = useSearchParams()
  type ShopTab = 'cosmetics' | 'tokens' | 'stickers' | 'upgrades'
  const tabParam = sp.get('tab')
  const tab: ShopTab = tabParam === 'tokens' || tabParam === 'stickers' || tabParam === 'upgrades' ? tabParam : 'cosmetics'
  const setTab = (t: ShopTab) => { const n = new URLSearchParams(sp); if (t === 'cosmetics') n.delete('tab'); else n.set('tab', t); setSp(n, { replace: true }) }
  const { data: owned } = useLive(() => api.myItems(), [me?.id], [] as string[])
  const { data: freeSpins } = useLive(() => api.myFreeSpins(), [me?.id], {} as Record<string, number>)
  const [style, setStyle] = useState<AvatarStyle | 'all'>('all')
  const [rarity, setRarity] = useState<Rarity | 'all'>('all')
  const [showAll, setShowAll] = useState(false)
  const [decoRarity, setDecoRarity] = useState<Rarity | 'all'>('all')
  const [showAllDeco, setShowAllDeco] = useState(false)
  const decoFeatured = decoRarity === 'all' && !showAllDeco
  const decorations = decoFeatured ? FEATURED_DECORATIONS : byRarity(DECORATIONS.filter((d) => decoRarity === 'all' || d.rarity === decoRarity))
  const [openWheel, setOpenWheel] = useState<WheelDef | null>(null)
  const { data: today, reload: reloadWheels } = useLive(() => wheelsTodayMixed(), [], { day: '', slots: {} } as WheelsToday)
  const [gift, setGift] = useState<{ items: ShopItem[]; initial: ShopItem | null } | null>(null)
  const featuredMode = style === 'all' && rarity === 'all' && !showAll
  const avatars = useMemo(
    () => (featuredMode ? FEATURED_AVATARS : byRarity(AVATARS.filter((a) => (style === 'all' || a.style === style) && (rarity === 'all' || a.rarity === rarity)))),
    [featuredMode, style, rarity],
  )
  const [customOpen, setCustomOpen] = useState(false)
  const vipOpen = sp.get('vip') === '1'
  const setVipOpen = (on: boolean) => { const n = new URLSearchParams(sp); if (on) n.set('vip', '1'); else n.delete('vip'); setSp(n, { replace: true }) }
  const isOwned = (i: ShopItem) => owned.includes(i.id)
  const isEquipped = (i: ShopItem) => equippedId(me, i.kind) === i.id
  const giftAvatar = (i: ShopItem) => setGift({ items: AVATARS, initial: i })
  const giftDeco = (i: ShopItem) => setGift({ items: DECORATIONS, initial: i })
  // the Locker moved to the Dashboard: keep old links (notifications) working
  if (sp.get('tab') === 'locker') return <Navigate to="/dashboard?tab=locker" replace />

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
            <div><small className="muted">Balance</small><b className="cash"><Tok v={me.balance} /></b></div>
          </div>
        )}
      </div>

      <div className="shop-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'cosmetics'} className={tab === 'cosmetics' ? 'on' : ''} onClick={() => setTab('cosmetics')}>✦ Cosmetics</button>
        <button role="tab" aria-selected={tab === 'tokens'} className={`tab-tokens ${tab === 'tokens' ? 'on' : ''}`} onClick={() => setTab('tokens')}><TokenIcon size={18} /> Tokens</button>
        <button role="tab" aria-selected={tab === 'stickers'} className={`tab-stickers ${tab === 'stickers' ? 'on' : ''}`} onClick={() => setTab('stickers')}><StickerTabIcon /> Stickers</button>
        <button role="tab" aria-selected={tab === 'upgrades'} className={`tab-upgrades ${tab === 'upgrades' ? 'on' : ''}`} onClick={() => setTab('upgrades')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg> Upgrades
        </button>
      </div>

      {vipOpen && <VipModal onClose={() => setVipOpen(false)} />}
      {tab === 'upgrades' ? <UpgradesShop /> : tab === 'tokens' ? <TokenShop /> : tab === 'stickers' ? <StickerShop owned={owned} onGift={(items, initial) => setGift({ items, initial })} /> : (
      <>
          <VipBanner onOpen={() => setVipOpen(true)} />
          <div className="section-head wheels-head">
            <h2 className="section-title">Wheels of Fortune</h2>
            <ResetTimer onReset={reloadWheels} />
          </div>
          <div className="wheel-grid">
            {WHEELS.map((w) => (
              <button key={w.id} className="wheel-card" style={{ ['--wc' as string]: w.color }} onClick={() => setOpenWheel(w)}>
                <div className="wheel-card-head"><b>{w.name}</b>{(freeSpins[w.id] ?? 0) > 0 ? <span className="price-pill free-pill">🎁 {freeSpins[w.id]} free</span> : <span className="price-pill"><Tok v={w.price} /></span>}</div>
                <div className="wheel-card-wheel"><WheelSvg wheel={w} slots={today.slots[w.id] ?? []} owned={owned} rotation={0} idle /></div>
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
          </div>
          <div className="filters">
            <div className="seg" role="radiogroup" aria-label="Avatar style">
              <button role="radio" aria-checked={style === 'all'} className={style === 'all' ? 'on' : ''} onClick={() => setStyle('all')}>All</button>
              {(Object.keys(STYLE_LABEL) as AvatarStyle[]).map((s) => <button key={s} role="radio" aria-checked={style === s} className={style === s ? 'on' : ''} onClick={() => setStyle(s)}>{STYLE_LABEL[s]}</button>)}
            </div>
            <Select ariaLabel="Rarity" value={rarity} onChange={setRarity}
              options={[{ value: 'all' as const, label: 'All rarities' }, ...RARITIES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), color: RARITY_COLOR[r] }))]} />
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
              <h2 className="section-title">Titles</h2>
              <button className="gift-btn" onClick={() => setGift({ items: TITLES, initial: null })}><GiftIcon /> Gift to Friend</button>
            </div>
            <small className="muted">Shown under your name on your profile and player card</small>
          </div>
          <div className="item-grid">
            {TITLES.map((t: TitleItem) => <ItemCard key={t.id} item={t} owned={isOwned(t)} equipped={isEquipped(t)} onGift={(i) => setGift({ items: TITLES, initial: i })} />)}
            <CreateTitleCard onCreate={() => setCustomOpen(true)} />
          </div>

          <div className="section-head">
            <div className="title-row">
              <h2 className="section-title">Decorations</h2>
              <button className="gift-btn" onClick={() => setGift({ items: DECORATIONS, initial: null })}><GiftIcon /> Gift to Friend</button>
            </div>
            <small className="muted">Animated frames around your avatar</small>
          </div>
          <div className="filters">
            <Select ariaLabel="Decoration rarity" value={decoRarity} onChange={setDecoRarity}
              options={[{ value: 'all' as const, label: 'All rarities' }, ...RARITIES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), color: RARITY_COLOR[r] }))]} />
          </div>
          {decoFeatured && <p className="muted small featured-note">★ Featured decorations</p>}
          <div className="item-grid">
            {decorations.map((d) => <ItemCard key={d.id} item={d} owned={isOwned(d)} equipped={isEquipped(d)} baseAvatar={me?.avatar} onGift={giftDeco} />)}
          </div>
          {decoRarity === 'all' && (
            <div className="show-more">
              <button className="btn btn-ghost" onClick={() => setShowAllDeco(!showAllDeco)}>{showAllDeco ? 'Show less' : `Show all ${DECORATIONS.length} decorations`}</button>
            </div>
          )}
      </>
      )}

      {customOpen && <CustomTitleModal onClose={() => setCustomOpen(false)} />}
      {openWheel && <WheelModal wheel={openWheel} slots={today.slots[openWheel.id] ?? []} owned={owned} free={freeSpins[openWheel.id] ?? 0} onClose={() => setOpenWheel(null)} />}
      {gift && <GiftModal items={gift.items} initial={gift.initial} onClose={() => setGift(null)} />}
    </>
  )
}

/** Your owned items (shown in the Dashboard → Locker). */
export function Locker() {
  const { me } = useAuth()
  const { busy, run } = useAction()
  const { data: owned } = useLive(() => api.myItems(), [me?.id], [] as string[])
  const { data: customs } = useLive(() => api.myCustomTitles(), [me?.id], [] as CustomTitle[])
  if (!me) return <p className="muted"><LoginButton next="/dashboard?tab=locker" className="linklike">Log in</LoginButton> to see your items.</p>
  const avs = byRarity(AVATARS.filter((a) => owned.includes(a.id)))
  const decs = byRarity(DECORATIONS.filter((d) => owned.includes(d.id)))
  const tits = TITLES.filter((t) => owned.includes(t.id))
  const stks = STICKERS.filter((x) => owned.includes(x.id))
  const myTitle = resolveTitle(me)
  const Grid = ({ items }: { items: (AvatarItem | DecoItem | TitleItem)[] }) => (
    <div className="item-grid">{items.map((i) => <ItemCard key={i.id} item={i} owned inLocker equipped={equippedId(me, i.kind) === i.id} baseAvatar={me.avatar} />)}</div>
  )
  return (
    <>
      <div className="locker-hero card">
        <Avatar name={me.username} size={110} avatar={me.avatar} decoration={me.decoration} />
        <div>
          <h2>{me.username}</h2>
          <TitleText look={myTitle} size={14} className="locker-title" />
          <p className="muted">Avatar: <b>{itemById(me.avatar)?.name ?? 'Default'}</b> · Decoration: <b>{itemById(me.decoration)?.name ?? 'None'}</b> · Title: <b>{myTitle?.text ?? 'None'}</b></p>
          <div className="row gap wrap-row">
            {me.avatar && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.equipItem('avatar', null), 'Back to default avatar')}>Use default avatar</button>}
            {me.decoration && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.equipItem('decoration', null), 'Decoration removed')}>Remove decoration</button>}
            {me.title && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.equipItem('title', null), 'Title removed')}>Remove title</button>}
          </div>
        </div>
      </div>
      <h2 className="section-title">My avatars ({avs.length})</h2>
      {avs.length ? <Grid items={avs} /> : <p className="muted">No avatars yet — there are free ones in the shop.</p>}
      <h2 className="section-title">My titles ({tits.length + customs.length})</h2>
      {tits.length + customs.length ? (
        <div className="item-grid">
          {tits.map((i) => <ItemCard key={i.id} item={i} owned inLocker equipped={me.title === i.id} />)}
          {customs.map((t) => <OwnedCustomTitle key={t.id} t={t} equipped={isCustomEquipped(me, t)} />)}
        </div>
      ) : <p className="muted">No titles yet.</p>}
      <h2 className="section-title">My decorations ({decs.length})</h2>
      {decs.length ? <Grid items={decs} /> : <p className="muted">No decorations yet.</p>}
      <h2 className="section-title">My stickers ({stks.length})</h2>
      {stks.length
        ? <div className="sticker-grid">{stks.map((x) => <StickerCard key={x.id} item={x} owned inLocker />)}</div>
        : <p className="muted">No stickers yet. Get some in the <Link to="/shop?tab=stickers" className="link">Shop → Stickers</Link> and send them in match chats.</p>}
    </>
  )
}

/* ---------------- tokens ---------------- */
const TOKEN_PACKS = [5, 10, 20, 50, 100]
const POPULAR_PACK = 10

function TokenShop() {
  const { me } = useAuth()
  const [checkout, setCheckout] = useState<{ tokens: number; order?: CryptoOrder } | null>(null)
  const [ppCheckout, setPpCheckout] = useState<{ tokens: number; order?: PaypalOrder } | null>(null)
  const hasPaypal = paypalEnabled()
  const [method, setMethodState] = useState<'paypal' | 'usdc'>(() => {
    try { const m = localStorage.getItem('clutchvs_pay_method'); if (m === 'usdc' || m === 'paypal') return hasPaypal ? m : 'usdc' } catch { /* ignore */ }
    return hasPaypal ? 'paypal' : 'usdc'
  })
  const setMethod = (m: 'paypal' | 'usdc') => { setMethodState(m); try { localStorage.setItem('clutchvs_pay_method', m) } catch { /* ignore */ } }
  // "Complete payment" links: /shop?tab=tokens&pay=10 (USDC) or &paypal=10 opens that pack's checkout (same unfinished order)
  const [sp, setSp] = useSearchParams()
  useEffect(() => {
    const n = Number(sp.get('pay')), pp = Number(sp.get('paypal'))
    if (!me || (!TOKEN_PACKS.includes(n) && !TOKEN_PACKS.includes(pp))) return
    // an unfinished order for that pack opens straight on the payment screen
    if (TOKEN_PACKS.includes(pp)) {
      setMethod('paypal')
      api.paypalOrders().catch(() => [] as PaypalOrder[]).then((list) => {
        setPpCheckout({ tokens: pp, order: list.find((x) => x.tokens === pp && x.status === 'underpaid') })
      })
    } else {
      api.cryptoOrders().catch(() => [] as CryptoOrder[]).then((list) => {
        const o = list.find((x) => x.tokens === n && ['awaiting', 'confirming', 'underpaid'].includes(x.status))
        setCheckout({ tokens: n, order: o })
      })
    }
    const next = new URLSearchParams(sp); next.delete('pay'); next.delete('paypal'); setSp(next, { replace: true })
  }, [sp, me]) // eslint-disable-line react-hooks/exhaustive-deps
  const buy = async (n: number) => {
    if (method === 'usdc') { setCheckout({ tokens: n }); return }
    // an incomplete PayPal payment for this pack reopens on "still to send"
    const list = await api.paypalOrders().catch(() => [] as PaypalOrder[])
    setPpCheckout({ tokens: n, order: list.find((x) => x.tokens === n && x.status === 'underpaid') })
  }
  // live USDC price of every pack (refreshed every minute)
  const { data: quote, reload: reloadQuote } = useLive(() => api.cryptoQuote().catch(() => null), [], null as CryptoQuote | null)
  useEffect(() => { const t = setInterval(reloadQuote, 60_000); return () => clearInterval(t) }, [reloadQuote])
  // no list of open payments: an unpaid order stays watched by the server (every minute) and, once paid, the tokens
  // arrive with a notification. Clicking the same pack again reopens the same payment (same address and amount).
  const close = () => { setCheckout(null); setPpCheckout(null) }
  return (
    <>
      <div className="token-intro">
        <TokenIcon size={58} className="token-intro-coin" />
        <div className="grow">
          <h2>ClutchVS Tokens</h2>
          <p className="muted">1 token = €1. Use them for match entries, cosmetics and wheels. Winnings are paid in tokens too.</p>
        </div>
        {me && <div className="token-bal"><small className="muted">Your tokens</small><Tok v={me.balance} size={20} /></div>}
      </div>

      {hasPaypal && (
        <div className="pay-methods" role="radiogroup" aria-label="Payment method">
          <button type="button" role="radio" aria-checked={method === 'paypal'} className={method === 'paypal' ? 'on' : ''} onClick={() => setMethod('paypal')}><PaypalIcon size={18} /> PayPal</button>
          <button type="button" role="radio" aria-checked={method === 'usdc'} className={method === 'usdc' ? 'on' : ''} onClick={() => setMethod('usdc')}><UsdcIcon size={18} /> USDC (Solana)</button>
        </div>
      )}

      <div className="token-grid">
        {TOKEN_PACKS.map((n) => {
          const p = quote?.packs.find((x) => x.tokens === n)
          const card = (
            <>
              {n === POPULAR_PACK && <span className="token-ribbon">Most popular</span>}
              <span className="token-art"><TokenIcon size={92} /></span>
              <b className="token-amount">{n} Tokens</b>
              <span className="token-price">€{n.toFixed(2)}</span>
              {method === 'paypal'
                ? <span className="token-pp"><PaypalIcon size={14} /> PayPal · Friends &amp; Family</span>
                : <span className="token-usdc"><UsdcIcon size={14} /> {p ? `${usdc(p.usdc)} USDC` : 'USDC'}</span>}
              <span className="token-cta">{!me ? 'Log in to buy' : method === 'paypal' ? 'Buy with PayPal' : 'Buy with USDC'}</span>
            </>
          )
          const cls = `token-pack ${n === POPULAR_PACK ? 'popular' : ''}`
          return me
            ? <button key={n} type="button" className={cls} onClick={() => buy(n)} aria-label={`${n} tokens for €${n} with ${method === 'paypal' ? 'PayPal' : 'USDC'}`}>{card}</button>
            : <LoginButton key={n} next="/shop?tab=tokens" className={cls}>{card}</LoginButton>
        })}
      </div>

      {method === 'paypal' ? (
        <div className="pay-info">
          <div className="pay-info-head"><PaypalIcon size={22} /><b>Pay with PayPal</b><small className="muted">Friends &amp; Family · exact amount · no note</small></div>
          <p className="muted small">Send the pack price to our paypal.me, then type the email of the PayPal account you paid from: the tokens are credited as soon as PayPal tells us, usually within a minute.
            {api.isDemo && ' Demo mode: no real payment, you can simulate one in the checkout.'}</p>
          <details className="pay-rules-box">
            <summary>Payment rules: read before paying</summary>
            <PaypalRules />
            <p className="muted small">Full rules in the <Link to="/terms#token-purchases" className="link">Terms of Service</Link>.</p>
          </details>
        </div>
      ) : (
      <div className="pay-info">
        <div className="pay-info-head"><UsdcIcon size={22} /><b>Pay with USDC on Solana</b>{quote && <small className="muted">1 USDC = €{quote.rate_eur.toFixed(4)} · <span className="pay-live"><i />live</span></small>}</div>
        <p className="muted small">Tokens are credited automatically as soon as your payment reaches our wallet, usually in under a minute.
          {api.isDemo && ' Demo mode: no real payment, you can simulate one in the checkout.'}</p>
        <details className="pay-rules-box">
          <summary>Payment rules: read before paying</summary>
          <PaymentRules />
          <p className="muted small">Full rules in the <Link to="/terms" className="link">Terms of Service</Link>.</p>
        </details>
      </div>
      )}

      {ppCheckout && <PaypalCheckout key={ppCheckout.order?.id ?? ppCheckout.tokens} tokens={ppCheckout.tokens} initial={ppCheckout.order ?? null} onClose={close} />}
      {checkout && <CryptoCheckout key={checkout.order?.id ?? checkout.tokens} tokens={checkout.tokens} quote={quote} initial={checkout.order ?? null} onClose={close} />}
    </>
  )
}

/* ---------------- stickers ---------------- */
const StickerTabIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15.5 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7l8-8V6a3 3 0 0 0-3-3h-2.5zM13 21v-5a3 3 0 0 1 3-3h5" /><path d="M8.5 10h.01M14.5 10h.01M8.5 14.5c1 .9 2.2 1.3 3.5 1.2" />
  </svg>
)

function StickerCard({ item, owned, inLocker }: { item: StickerItem; owned: boolean; inLocker?: boolean }) {
  const { me } = useAuth()
  const { busy, run } = useAction()
  return (
    <div className={`sticker-card ${owned ? 'owned' : ''} ${item.anim ? 'anim' : ''}`}>
      <div className="sticker-art"><StickerArt item={item} size={104} /></div>
      <div className="sticker-name">{item.name}</div>
      {owned ? <span className="sticker-owned">{inLocker ? 'Use it in match chats' : '✓ Owned'}</span>
        : !me ? <LoginButton next="/shop?tab=stickers" className="sticker-buy"><Tok v={item.price} size={13} /></LoginButton>
        : <button type="button" className="sticker-buy" disabled={busy || me.balance < item.price} title={me.balance < item.price ? 'Not enough tokens' : `Buy ${item.name}`}
            onClick={() => run(() => api.buyItem(item.id), `${item.name} sticker bought: send it in a match chat!`)}><Tok v={item.price} size={13} /></button>}
    </div>
  )
}

function StickerShop({ owned, onGift }: { owned: string[]; onGift: (items: ShopItem[], initial: ShopItem | null) => void }) {
  const [anim, setAnim] = useState(false)
  const list = anim ? ANIMATED_STICKERS : STATIC_STICKERS
  const mine = list.filter((x) => owned.includes(x.id)).length
  return (
    <>
      <div className="sticker-intro">
        <div>
          <h2>{anim ? 'Animated stickers' : 'Static stickers'}</h2>
          <p className="muted small">Buy once, then send them in any match chat as often as you like. Static <Tok v={STICKER_STATIC_PRICE} size={12} /> · animated <Tok v={STICKER_ANIM_PRICE} size={12} />.</p>
        </div>
        <button className="gift-btn" onClick={() => onGift(list, null)}><GiftIcon /> Gift to Friend</button>
        <div className="seg sticker-seg" role="radiogroup" aria-label="Sticker type">
          <button role="radio" aria-checked={!anim} className={!anim ? 'on' : ''} onClick={() => setAnim(false)}>Static</button>
          <button role="radio" aria-checked={anim} className={anim ? 'on' : ''} onClick={() => setAnim(true)}>Animated</button>
        </div>
      </div>
      <p className="muted small sticker-count">{mine}/{list.length} owned</p>
      <div className="sticker-grid">
        {list.map((x) => <StickerCard key={x.id} item={x} owned={owned.includes(x.id)} />)}
      </div>
    </>
  )
}
