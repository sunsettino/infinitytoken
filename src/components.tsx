import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { PlayerSearch } from './playerSearch'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api } from './api'
import { BACKGROUND, BRAND, DEMO_MODE, GAMES, PLATFORM_FEE, SOCIALS, gameById, sizeLabel } from './config'
import { ago, prizeFor, useAuth, useLive, useToast } from './lib'
import { KindIcon, NOTIF_META, notifKind, notifText } from './notify'
import { itemById } from './shop/catalog'
import { AvatarImg, DecorationLayer } from './shop/art'
import { isStaff, type CryptoOrder, type Match, type Notification, type Role } from './types'
import { Select } from './ui/Select'
import { LoginButton, useLogin } from './loginModal'
import { ModeArt } from './modeArt'
import { Tok } from './token'
import patternUrl from './assets/cv-pattern.svg'
import { SnipeButton } from './snipe'

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label={`${BRAND.name} home`}>
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M4 6h10l-4 10 4 10H4l4-10z" fill="var(--accent)" />
        <path d="M28 6H18l4 10-4 10h10l-4-10z" fill="var(--cash)" />
      </svg>
      <span>CLUTCH<b>VS</b></span>
    </Link>
  )
}

/** Player picture: the equipped shop avatar (or initials) plus the equipped animated decoration. */
export function Avatar({ name, size = 32, avatar, decoration }: { name: string; size?: number; avatar?: string | null; decoration?: string | null }) {
  const item = itemById(avatar)
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className="uav" style={{ width: size, height: size }} aria-hidden="true">
      {item && item.kind === 'avatar'
        ? <AvatarImg item={item} size={size} />
        : <span className="avatar" style={{ background: `hsl(${h} 55% 32%)`, fontSize: size * 0.42 }}>{name.slice(0, 2).toUpperCase()}</span>}
      <DecorationLayer id={decoration} />
    </span>
  )
}

/** Animated CV pattern behind the whole site (config BACKGROUND = 'pattern'). Purely decorative. */
const TWINKLES: [number, number, number][] = [[8, 14, 0], [22, 62, 1.7], [37, 28, 3.1], [55, 80, .8], [68, 18, 2.4], [81, 52, 4.2], [92, 86, 1.2], [46, 46, 5.3], [14, 90, 3.7], [74, 70, .3]]
function PatternBackground() {
  return (
    <div className="bg-pattern" aria-hidden="true">
      <i className="bg-pattern-tile" style={{ backgroundImage: `url("${patternUrl}")` }} />
      {TWINKLES.map(([x, y, d], i) => <i key={i} className="bg-twinkle" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d}s` }} />)}
    </div>
  )
}

function Bell() {
  const { me } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [ring, setRing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { data, loading } = useLive(() => api.notifications(), [me?.id], [] as Notification[])
  const unread = data.filter((n) => !n.read).length
  // pinned: payments that arrived short stay on top (and on the badge) until the rest is paid
  const { data: orders } = useLive(() => (me ? api.cryptoOrders().catch(() => []) : Promise.resolve([])), [me?.id], [] as CryptoOrder[])
  const pinned = orders.filter((o) => o.status === 'underpaid')
  const badge = unread + pinned.length
  const markAll = useCallback(() => { if (data.some((n) => !n.read)) api.markNotificationsRead().catch(() => {}) }, [data])
  // unread ones are highlighted while the panel is open and marked read when it closes
  const close = useCallback(() => { if (open) markAll(); setOpen(false) }, [open, markAll])
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [close])
  // live: a notification that arrives while the site is open pops up as a toast and rings the bell
  // (what is already there when the page opens is only counted on the bell, not popped again)
  const seen = useRef<{ uid: string; ids: Set<string> } | null>(null)
  useEffect(() => {
    if (!me || loading || data.some((n) => n.user_id !== me.id)) return
    if (seen.current?.uid !== me.id) { seen.current = { uid: me.id, ids: new Set(data.map((n) => n.id)) }; return }
    const ids = seen.current.ids
    // wheel prizes come from your own spin: no toast, it would spoil the wheel before it stops
    const fresh = data.filter((n) => !n.read && !ids.has(n.id) && notifKind(n) !== 'prize' && Date.now() - new Date(n.created_at).getTime() < 120_000)
    data.forEach((n) => ids.add(n.id))
    if (!fresh.length) return
    fresh.slice(0, 3).reverse().forEach((n) => {
      const m = NOTIF_META[notifKind(n)]
      const alert = notifKind(n) === 'alert' // important: red, stays until closed
      toast(notifText(n.text), alert ? 'err' : 'info', { title: m.label, icon: m.icon, color: m.color, link: n.link || undefined, ms: alert ? 0 : undefined })
    })
    setRing(true)
    const t = setTimeout(() => setRing(false), 1200)
    return () => clearTimeout(t)
  }, [data, loading, me, toast])
  const fresh = data.filter((n) => !n.read)
  const earlier = data.filter((n) => n.read)
  const row = (n: Notification) => {
    const m = NOTIF_META[notifKind(n)]
    return (
      <Link key={n.id} to={n.link || '/'} className={`notif ${n.read ? '' : 'unread'}`} onClick={close}>
        <KindIcon icon={m.icon} color={m.color} />
        <span className="notif-main">
          <span className="notif-text">{notifText(n.text)}</span>
          <small><span style={{ color: m.color }}>{m.label}</span> · {ago(n.created_at)}</small>
        </span>
        {!n.read && <i className="notif-dot" aria-label="unread" />}
      </Link>
    )
  }
  return (
    <div className="bell" ref={ref}>
      <button className={`icon-btn ${ring ? 'ring' : ''} ${open ? 'on' : ''}`} onClick={() => (open ? close() : setOpen(true))} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}${pinned.length ? `, ${pinned.length} incomplete payment${pinned.length > 1 ? 's' : ''}` : ''}`} aria-expanded={open}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {badge > 0 && <span className={`dot ${pinned.length ? 'dot-alert' : ''}`}>{badge > 9 ? '9+' : badge}</span>}
      </button>
      {open && (
        <div className="dropdown notif-list">
          <div className="notif-head">
            <b>Notifications</b>
            {unread > 0 && <span className="notif-count">{unread} new</span>}
            {unread > 0 && <button className="notif-readall" onClick={() => { markAll(); setOpen(false) }}>Mark all read</button>}
          </div>
          <div className="notif-scroll">
            {pinned.length > 0 && <div className="notif-group pinned">📌 Pinned</div>}
            {pinned.map((o) => {
              const missing = Math.max(0, Math.ceil((o.quote_usdc - o.received_usdc) * 100 - 1e-9) / 100)
              return (
                <div key={o.id} className="notif notif-pinned" role="alert">
                  <KindIcon icon={NOTIF_META.alert.icon} color={NOTIF_META.alert.color} />
                  <span className="notif-main">
                    <span className="notif-text">Payment incomplete: <b>{missing.toFixed(2)} USDC missing</b></span>
                    <small>We received {o.received_usdc.toFixed(2)} of {o.quote_usdc.toFixed(2)} USDC for {o.tokens} tokens. Send the rest to the same address.</small>
                    <Link to={`/shop?tab=tokens&pay=${o.tokens}`} className="btn btn-danger btn-sm notif-cta" onClick={close}>Complete payment</Link>
                  </span>
                </div>
              )
            })}
            {data.length === 0 && pinned.length === 0 && (
              <div className="notif-empty">
                <KindIcon icon={NOTIF_META.info.icon} color="#7c5cff" size={44} />
                <b>You're all caught up</b>
                <span className="muted small">Matches, invites, gifts and payouts show up here.</span>
              </div>
            )}
            {fresh.length > 0 && <div className="notif-group">New</div>}
            {fresh.map(row)}
            {earlier.length > 0 && fresh.length > 0 && <div className="notif-group">Earlier</div>}
            {earlier.map(row)}
          </div>
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const { me } = useAuth()
  const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  if (!me) return null
  return (
    <div className="bell" ref={ref}>
      <button className="user-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Account menu">
        <Avatar name={me.username} size={30} avatar={me.avatar} decoration={me.decoration} />
        <span className="hide-sm">{me.username}</span>
      </button>
      {open && (
        <div className="dropdown menu" onClick={() => setOpen(false)}>
          <Link to="/dashboard">Dashboard</Link>
          <Link to={`/u/${me.username}`}>Statistics</Link>
          {isStaff(me.role) && <Link to="/admin">Admin panel</Link>}
          <button onClick={async () => { await api.logout(); nav('/') }}>Log out</button>
        </div>
      )}
    </div>
  )
}

const Icon = {
  announce: <path d="m3 11 18-5v12L3 14v-3zM11.6 16.8a3 3 0 1 1-5.8-1.6" />,
  matches: <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 21 18v3h-3L6.5 9.5M5 14l-2 2 4 4 2-2" />,
  teams: <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />,
  leaderboard: <path d="M3 3v18h18M8 17V11M13 17V7M18 17v-4" />,
  shop: <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" />,
  rules: <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />,
  referrals: <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
}
const NavIcon = ({ d }: { d: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)

/** Red "Live Match" shortcut under the game menu while you're in an open / live / disputed match. */
function LiveMatchLink({ onNavigate }: { onNavigate: () => void }) {
  const { me } = useAuth()
  const { data: active } = useLive(async () => (me ? api.listMatches({ user_id: me.id, status: 'active' }) : []), [me?.id], [] as Match[])
  const m = active.find((x) => x.players.some((p) => p.user_id === me?.id)) ?? active[0]
  if (!me || !m) return null
  const label = m.status === 'open' ? 'waiting for opponent' : m.status === 'disputed' ? 'in dispute' : `${m.mode} · ${sizeLabel(m.team_size)}`
  return (
    <NavLink to={`/match/${m.id}`} className="sb-live" onClick={onNavigate} aria-label={`Live match: ${label}`}>
      <span className="sb-live-dot" aria-hidden="true" />
      <span className="sb-live-text"><b>Live Match</b><small>{label}</small></span>
      <span aria-hidden="true" className="sb-live-arrow">›</span>
    </NavLink>
  )
}

/** Teams lives in the Dashboard: highlight it only on that tab (or a team page). */
function TeamsNavLink() {
  const loc = useLocation()
  const on = (loc.pathname === '/dashboard' && new URLSearchParams(loc.search).get('tab') === 'teams') || loc.pathname.startsWith('/team/')
  return <Link to="/dashboard?tab=teams" className={`sb-link ${on ? 'active' : ''}`} aria-current={on ? 'page' : undefined}><NavIcon d={Icon.teams} />Teams</Link>
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [game, setGame] = useState('fortnite')
  return (
    <>
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sb-logo"><Logo /></div>
        <div className="game-select">
          <Select ariaLabel="Game" value={game} onChange={setGame} className="block"
            options={GAMES.map((g) => ({ value: g.id, label: `${g.short} · ${g.name}`, color: g.accent, disabled: !g.available, hint: g.available ? undefined : 'soon' }))} />
        </div>
        <LiveMatchLink onNavigate={onClose} />
        <div className="sb-section">Compete</div>
        <NavLink to="/matches" className="sb-link"><NavIcon d={Icon.matches} />Matches</NavLink>
        <TeamsNavLink />
        <NavLink to="/leaderboard" className="sb-link"><NavIcon d={Icon.leaderboard} />Leaderboard</NavLink>
        <div className="sb-section">Shop</div>
        <NavLink to="/shop" className="sb-link sb-shop"><NavIcon d={Icon.shop} />Shop<span className="sb-shop-spark" aria-hidden="true" /></NavLink>
        <div className="sb-section">Referrals</div>
        <NavLink to="/referrals" className="sb-link"><NavIcon d={Icon.referrals} />Referrals</NavLink>
        <div className="sb-section">Info</div>
        <NavLink to="/announcements" className="sb-link"><NavIcon d={Icon.announce} />Announcements</NavLink>
        {/* pinned to the bottom of the sidebar */}
        <div className="sb-bottom">
          <NavLink to="/rules" className="sb-link"><NavIcon d={Icon.rules} />Rules & FAQ</NavLink>
        </div>
      </aside>
      {open && <button className="sb-backdrop" aria-label="Close menu" onClick={onClose} />}
    </>
  )
}

const SOCIAL_ICONS: Record<string, ReactNode> = {
  discord: <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.8l-.7 1.3a18.3 18.3 0 0 0-5.4 0l-.7-1.3a19.7 19.7 0 0 0-4.9 1.6C.5 9-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3c3.9 1.8 8.2 1.8 12.1 0l.4.3c-.6.4-1.2.7-1.9.9l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" />,
  youtube: <path d="M23 7.5a3 3 0 0 0-2.1-2.1C19 5 12 5 12 5s-7 0-8.9.4A3 3 0 0 0 1 7.5 31 31 0 0 0 .6 12 31 31 0 0 0 1 16.5a3 3 0 0 0 2.1 2.1C5 19 12 19 12 19s7 0 8.9-.4a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .4-4.5 31 31 0 0 0-.4-4.5zM9.7 15V9l5.8 3z" />,
  x: <path d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.3l7.9-9L.9 2.3h7l4.8 6.3zm-1.2 17.9h1.9L7 4.2H5z" />,
  tiktok: <path d="M16.6 5.8A4.8 4.8 0 0 1 15.5 2.6h-3.4v13.6a2.8 2.8 0 1 1-2-2.7V10a6.3 6.3 0 1 0 5.4 6.2V9.4a8.2 8.2 0 0 0 4.8 1.5V7.5a4.8 4.8 0 0 1-3.7-1.7z" />,
}

export function Layout({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [loc.pathname])
  const socials = Object.entries(SOCIALS).filter(([, url]) => url)
  return (
    <div className="app-shell">
      {BACKGROUND === 'pattern' && <PatternBackground />}
      <Sidebar open={menu} onClose={() => setMenu(false)} />
      <div className="app-main">
        {DEMO_MODE && <div className="demo-banner">DEMO MODE · test tokens, data saved only in this browser · no real money</div>}
        <header className="topbar">
          <div className="topbar-inner">
            <button className="icon-btn burger" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            <span className="topbar-logo"><Logo /></span>
            <PlayerSearch />
            <div className="topbar-right">
              {socials.length > 0 && (
                <span className="socials hide-sm">
                  {socials.map(([k, url]) => (
                    <a key={k} href={url} target="_blank" rel="noreferrer" className="icon-btn" aria-label={k}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{SOCIAL_ICONS[k]}</svg>
                    </a>
                  ))}
                </span>
              )}
              {me ? (
                <>
                  <Link to="/dashboard?tab=wallet" className="balance-pill" title="Wallet"><Tok v={me.balance} /></Link>
                  <Bell />
                  <UserMenu />
                </>
              ) : (
                <>
                  <LoginButton className="btn btn-ghost">Log in</LoginButton>
                  <LoginButton className="btn btn-primary">Sign up</LoginButton>
                </>
              )}
            </div>
          </div>
        </header>
        <main className="main">{children}</main>
        <footer className="footer">
          <div className="footer-inner">
            <div className="footer-brand">
              <Logo />
              <p className="muted small">© {new Date().getFullYear()} {BRAND.name}. All rights reserved.<br />Skill-based matches between players. 18+ only. Play responsibly.</p>
              <div className="footer-socials">
                <a href={`mailto:${BRAND.supportEmail}`} aria-label="Email support" title="Email support">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                </a>
                {socials.map(([k, url]) => (
                  <a key={k} href={url} target="_blank" rel="noreferrer" aria-label={k[0].toUpperCase() + k.slice(1)} title={k[0].toUpperCase() + k.slice(1)}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{SOCIAL_ICONS[k]}</svg>
                  </a>
                ))}
              </div>
            </div>
            <nav className="footer-col" aria-label="Compete">
              <b>Compete</b>
              <Link to="/matches">Matches</Link>
              <Link to="/leaderboard">Leaderboard</Link>
              <Link to="/dashboard?tab=teams">Teams</Link>
              <Link to="/shop">Shop</Link>
              <Link to="/referrals">Referrals</Link>
            </nav>
            <nav className="footer-col" aria-label="Resources">
              <b>Resources</b>
              <Link to="/announcements">Announcements</Link>
              <Link to="/rules">Rules & FAQ</Link>
              <Link to="/terms">Terms of Service</Link>
              <Link to="/privacy">Privacy Policy</Link>
              <a href={`mailto:${BRAND.supportEmail}`}>Contact</a>
            </nav>
            <p className="footer-note">
              {BRAND.name} is not affiliated with, endorsed or sponsored by Epic Games, Inc. or Discord Inc. Fortnite is a trademark of Epic Games, Inc.
              Avatar art: DiceBear styles (CC0) and Bottts by Pablo Stanley.
            </p>
          </div>
        </footer>
      </div>
    </div>
  )
}

/** Protected pages: if logged out, open the login popup (and keep a login button on the page). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, ready } = useAuth()
  const loc = useLocation()
  const { openLogin } = useLogin()
  const next = loc.pathname + loc.search
  useEffect(() => { if (ready && !me) openLogin(next) }, [ready, me, next]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <div className="loading">Loading…</div>
  if (!me) {
    return (
      <Empty title="Log in to continue">
        <p className="muted">You need an account for this page. It takes a few seconds with Discord.</p>
        <LoginButton next={next}>Log in with Discord</LoginButton>
      </Empty>
    )
  }
  return <>{children}</>
}

export const statusLabel: Record<Match['status'], string> = {
  open: 'Open', in_progress: 'Live', disputed: 'Disputed', completed: 'Completed', cancelled: 'Cancelled',
}

/* ---------- hidden opponents ----------
   While a match is open, players who haven't joined it don't see who created it (no picking/dodging opponents).
   They see "Hidden" and an incognito avatar; once the wager is accepted both sides are visible. */
export const isMatchMember = (m: Match, meId?: string | null) => !!meId && (m.creator_id === meId || m.players.some((p) => p.user_id === meId))
export const identityHidden = (m: Match, me?: { id: string; role?: Role } | null) =>
  // the server decides (match_feed.revealed: players, staff, or who sniped it); older data without the flag: same rule here
  m.revealed !== undefined ? !m.revealed : m.status === 'open' && !isMatchMember(m, me?.id) && !isStaff(me?.role)

/** Incognito figure (hat + glasses), drawn for ClutchVS. */
export function IncognitoIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7.2 4.6c.3-.9 1.3-1.4 2.2-1.1l1.4.5c.8.3 1.6.3 2.4 0l1.4-.5c.9-.3 1.9.2 2.2 1.1L18.6 9H5.4z" />
      <path d="M2 10.2c0-.4.3-.7.7-.7h18.6c.4 0 .7.3.7.7s-.3.7-.7.7H2.7c-.4 0-.7-.3-.7-.7z" />
      <path d="M7 13a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm10 0a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM7 14.6a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8zm10 0a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8z" fillRule="evenodd" />
      <path d="M10.4 15.6c1-.6 2.2-.6 3.2 0l-.5 1.2c-.7-.3-1.5-.3-2.2 0z" />
    </svg>
  )
}
export function AnonAvatar({ size = 32 }: { size?: number }) {
  return <span className="anon-avatar" style={{ width: size, height: size }} aria-label="Hidden player"><IncognitoIcon size={Math.round(size * 0.62)} /></span>
}
export function HiddenName() {
  return <span className="anon-name"><IncognitoIcon size={14} />Hidden</span>
}

/** Score target with the ping-pong mark: every match is "win by 2" (at 4-4 in a first to 5, play on until someone leads by 2). */
export function PlusTwo() {
  return <sup className="ft-plus" title="Ping pong: you must win by 2 rounds" aria-label="win by 2">+2</sup>
}
export function FirstTo({ n, label = true }: { n: number; label?: boolean }) {
  return <span className="ft">{label ? 'First to ' : ''}{n}<PlusTwo /></span>
}

export function MatchCard({ m }: { m: Match }) {
  const { me } = useAuth()
  const game = gameById(m.game)
  const prize = prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE)
  const hidden = identityHidden(m, me)
  const mineOpen = m.status === 'open' && isMatchMember(m, me?.id)
  // staff see open hosts anyway: mark that other players see "Hidden"
  const staffPeek = m.status === 'open' && !mineOpen && !hidden && isStaff(me?.role)
  return (
    <Link to={`/match/${m.id}`} className="match-card" style={{ ['--game' as string]: game.accent }}>
      <div className="mc-top">
        <span className="chip chip-game">{game.short}</span>
        <span className="chip">{sizeLabel(m.team_size)}</span>
        <span className="chip">{m.region}</span>
        <span className={`status status-${m.status}`}>{statusLabel[m.status]}</span>
        <SnipeButton m={m} />
      </div>
      <div className="mc-mode-row"><div className="mc-mode">{m.mode}</div><ModeArt mode={m.mode} size={46} /></div>
      <div className="mc-meta muted">First to {m.first_to} · {m.platform} · {ago(m.created_at)}</div>
      <div className="mc-teams">
        <span className="team-name">{hidden ? <HiddenName /> : mineOpen ? <span className="you-name">You</span> : m.sniped && m.status === 'open' ? <span className="sniped-name" title="You sniped this match: other players see Hidden">🎯 {m.team1_name}</span> : staffPeek ? <span className="staff-peek" title="Players see Hidden: you see the host because you are staff"><IncognitoIcon size={13} />{m.team1_name}</span> : m.team1_name}</span>
        <span className="vs">VS</span>
        <span className="team-name">{m.team2_name || <em className="muted">waiting…</em>}</span>
      </div>
      <div className="mc-bottom">
        <div><small className="muted">Entry</small><b>{m.entry_fee ? <Tok v={m.entry_fee} /> : 'FREE'}</b></div>
        <div className="right"><small className="muted">Prize / player</small><b className="cash">{m.entry_fee ? <Tok v={prize} /> : 'XP'}</b></div>
      </div>
    </Link>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h3>{title}</h3>{children}</div>
}
