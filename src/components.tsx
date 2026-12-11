import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api } from './api'
import { BRAND, DEMO_MODE, PLATFORM_FEE, gameById, sizeLabel } from './config'
import { ago, money, prizeFor, useAuth, useLive } from './lib'
import { isStaff, type Match } from './types'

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

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className="avatar" style={{ width: size, height: size, background: `hsl(${h} 55% 32%)`, fontSize: size * 0.42 }} aria-hidden="true">
      {name.slice(0, 2).toUpperCase()}
    </span>
  )
}

function Bell() {
  const { me } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { data } = useLive(() => api.notifications(), [me?.id], [])
  const unread = data.filter((n) => !n.read).length
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const toggle = () => {
    setOpen((o) => !o)
    if (!open && unread) api.markNotificationsRead().catch(() => {})
  }
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn" onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {unread > 0 && <span className="dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="dropdown notif-list">
          <div className="dropdown-title">Notifications</div>
          {data.length === 0 && <p className="muted pad">Nothing yet. Matches, invites and payouts show up here.</p>}
          {data.map((n) => (
            <Link key={n.id} to={n.link || '/'} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => setOpen(false)}>
              <span>{n.text}</span><small>{ago(n.created_at)}</small>
            </Link>
          ))}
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
        <Avatar name={me.username} size={30} />
        <span className="hide-sm">{me.username}</span>
      </button>
      {open && (
        <div className="dropdown menu" onClick={() => setOpen(false)}>
          <Link to={`/u/${me.username}`}>Profile</Link>
          <Link to="/teams">Teams</Link>
          <Link to="/wallet">Wallet</Link>
          <Link to="/settings">Settings</Link>
          {isStaff(me.role) && <Link to="/admin">Admin panel</Link>}
          <button onClick={async () => { await api.logout(); nav('/') }}>Log out</button>
        </div>
      )}
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [loc.pathname])
  return (
    <>
      {DEMO_MODE && (
        <div className="demo-banner">
          DEMO MODE · fake credits, data saved only in this browser · no real money
        </div>
      )}
      <header className="topbar">
        <div className="wrap topbar-inner">
          <button className="icon-btn burger" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <Logo />
          <nav className={`mainnav ${menu ? 'open' : ''}`}>
            <NavLink to="/matches">Matches</NavLink>
            <NavLink to="/teams">Teams</NavLink>
            <NavLink to="/leaderboard">Leaderboard</NavLink>
            <NavLink to="/rules">Rules</NavLink>
          </nav>
          <div className="topbar-right">
            {me ? (
              <>
                <Link to="/wallet" className="balance-pill" title="Wallet">{money(me.balance)}</Link>
                <Bell />
                <UserMenu />
              </>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost">Log in</Link>
                <Link to="/register" className="btn btn-primary">Sign up</Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="wrap main">{children}</main>
      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <Logo />
            <p className="muted small">{BRAND.tagline} Skill-based matches between players. 18+ only. Play responsibly.</p>
          </div>
          <div className="footer-links">
            <Link to="/rules">Rules & FAQ</Link>
            <Link to="/rules#terms">Terms</Link>
            <a href={`mailto:${BRAND.supportEmail}`}>Support</a>
          </div>
          <p className="muted small footer-note">
            {BRAND.name} is not affiliated with, endorsed or sponsored by Epic Games, Inc. Fortnite is a trademark of Epic Games, Inc.
          </p>
        </div>
      </footer>
    </>
  )
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, ready } = useAuth()
  const loc = useLocation()
  if (!ready) return <div className="loading">Loading…</div>
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />
  return <>{children}</>
}

export const statusLabel: Record<Match['status'], string> = {
  open: 'Open', in_progress: 'Live', disputed: 'Disputed', completed: 'Completed', cancelled: 'Cancelled',
}

export function MatchCard({ m }: { m: Match }) {
  const game = gameById(m.game)
  const prize = prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE)
  return (
    <Link to={`/match/${m.id}`} className="match-card" style={{ ['--game' as string]: game.accent }}>
      <div className="mc-top">
        <span className="chip chip-game">{game.short}</span>
        <span className="chip">{sizeLabel(m.team_size)}</span>
        <span className="chip">{m.region}</span>
        <span className={`status status-${m.status}`}>{statusLabel[m.status]}</span>
      </div>
      <div className="mc-mode">{m.mode}</div>
      <div className="mc-meta muted">First to {m.first_to} · {m.platform} · {ago(m.created_at)}</div>
      <div className="mc-teams">
        <span className="team-name">{m.team1_name}</span>
        <span className="vs">VS</span>
        <span className="team-name">{m.team2_name || <em className="muted">waiting…</em>}</span>
      </div>
      <div className="mc-bottom">
        <div><small className="muted">Entry</small><b>{m.entry_fee ? money(m.entry_fee) : 'FREE'}</b></div>
        <div className="right"><small className="muted">Prize / player</small><b className="cash">{m.entry_fee ? money(prize) : 'XP'}</b></div>
      </div>
    </Link>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h3>{title}</h3>{children}</div>
}
