import { useRef, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Avatar, MatchCard } from '../components'
import { BRAND, SOCIALS, gameById, mapCode, sizeLabel } from '../config'
import { ago, useAuth, useLive } from '../lib'
import { LoginButton } from '../loginModal'
import { MODE_PALETTE, ModeArt } from '../modeArt'
import { Tok, TokenIcon } from '../token'
import type { HomeStats, RecentWin } from '../types'
import { VipName, crownUrl } from '../vip'

const EMPTY: HomeStats = { paid_out: 0, players: 0, matches: 0, live: 0, open: 0, top_by_mode: {} }
const n = (v: number) => v.toLocaleString('en-US')
const Arrow = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>

export default function Home() {
  const { me } = useAuth()
  const { data: stats } = useLive(() => api.homeStats(), [], EMPTY)
  const { data: wins } = useLive(() => api.recentWins(20), [], [] as RecentWin[])
  const { data: open } = useLive(() => api.listMatches({ status: 'open' }), [], [])
  const modes = gameById('fortnite').modes
  const play = (label: string, next = '/matches', cls = 'btn btn-primary btn-lg home-cta') =>
    me ? <Link to={next} className={cls}>{label} <Arrow /></Link> : <LoginButton next={next} className={cls}>{label} <Arrow /></LoginButton>

  return (
    <div className="home">
      {/* ---------- hero ---------- */}
      <section className="home-hero">
        <div className="home-hero-text">
          <p className="eyebrow">Fortnite wagers · 1v1 to 4v4</p>
          <h1>Your skill.<br /><span>Your payout.</span></h1>
          <p className="lead">Box Fights, Zone Wars, Realistics and Build Fights for real tokens. Entries are held in escrow and the winner is paid the moment the match ends.</p>
          <div className="home-hero-cta">
            {play('Find a match')}
            {me ? <Link to="/create" className="btn btn-ghost btn-lg">Create match</Link> : <a href={SOCIALS.discord} target="_blank" rel="noreferrer" className="btn btn-ghost btn-lg">Join the Discord</a>}
          </div>
        </div>

        <div className="home-prize">
          <div className="home-prize-art" aria-hidden="true">
            <span className="hp-glow" />
            <TokenIcon size={118} className="hp-coin" />
            <i className="hp-spark s1" /><i className="hp-spark s2" /><i className="hp-spark s3" />
          </div>
          <small className="home-prize-label">Paid to winners</small>
          <b className="home-prize-amount"><TokenIcon size={40} /> {n(Math.floor(stats.paid_out / 100))}</b>
          <div className="home-prize-stats">
            <div><b>{n(stats.players)}</b><small>Players</small></div>
            <div><b>{n(stats.matches)}</b><small>Matches played</small></div>
          </div>
          <p className="home-prize-live"><i aria-hidden="true" /> <b>{stats.live}</b> live {stats.live === 1 ? 'match' : 'matches'} · <b>{stats.open}</b> open</p>
        </div>
      </section>

      {/* ---------- latest winners (scrolling) ---------- */}
      {wins.length > 0 && <WinnersBar wins={wins} />}

      {/* ---------- the match room, as a mock window ---------- */}
      <section className="home-block">
        <h2 className="home-h2">Queue. Play. Win.</h2>
        <p className="home-sub">Every match has its own room: both rosters, the map code, a live chat with staff, and the payout the moment it ends.</p>
        <MatchWindow />
      </section>

      {/* ---------- modes ---------- */}
      <section className="home-block">
        <h2 className="home-h2">Choose your mode.</h2>
        <div className="home-modes">
          {modes.map((m) => {
            const pal = MODE_PALETTE[m] ?? { a: '#c6ff3d', b: '#7ccf1f', glow: '#c6ff3d44' }
            const top = stats.top_by_mode[m]
            return (
              <Link key={m} to={`/create?mode=${encodeURIComponent(m)}`} className="home-mode" style={{ ['--ma' as string]: pal.a, ['--mb' as string]: pal.b }}>
                <div className="home-mode-head"><b>{m}</b><small>Map {mapCode(m, 1) || mapCode(m, 2)}</small></div>
                <div className="home-mode-art"><ModeArt mode={m} size={150} /></div>
                <div className="home-mode-foot">
                  {top ? (
                    <>
                      <Avatar name={top.username} size={30} avatar={top.avatar} decoration={top.decoration} />
                      <div className="grow"><b>#1 <VipName userId={top.user_id}>{top.username}</VipName></b><small>{top.wins} {top.wins === 1 ? 'win' : 'wins'}</small></div>
                    </>
                  ) : <b className="grow">Play now</b>}
                  <Arrow />
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      {/* ---------- open matches ---------- */}
      {open.length > 0 && (
        <section className="home-block">
          <div className="section-head">
            <h2 className="section-title">Open right now</h2>
            <Link to="/matches" className="link">View all →</Link>
          </div>
          <div className="grid-cards">{open.slice(0, 3).map((m) => <MatchCard key={m.id} m={m} />)}</div>
        </section>
      )}

      {/* ---------- final call ---------- */}
      <section className="home-final">
        <h2>Your first win<br />is waiting.</h2>
        <p className="home-steps"><span>Sign up</span><Arrow /><span>Link Epic Games</span><Arrow /><span>Find a match</span></p>
        {play('Find a match')}
        <a href={SOCIALS.discord} target="_blank" rel="noreferrer" className="home-discord">Need a team? Join the {BRAND.name} Discord <Arrow /></a>
      </section>
    </div>
  )
}

/** latest prizes, scrolling sideways forever (pauses on hover) */
function WinnersBar({ wins }: { wins: RecentWin[] }) {
  const items = wins.length < 8 ? [...wins, ...wins, ...wins] : wins // short lists: repeat so the bar is always full
  const row = (key: string, hidden = false) => (
    <div className="wb-row" aria-hidden={hidden || undefined} key={key}>
      {items.map((w, i) => (
        <Link key={`${key}${i}`} to={`/u/${w.username}`} className="wb-item" tabIndex={hidden ? -1 : undefined}>
          <Avatar name={w.username} size={26} avatar={w.avatar} decoration={w.decoration} />
          <b><VipName userId={w.user_id}>{w.username}</VipName></b>
          <span className="muted">won {w.mode} {sizeLabel(w.team_size)}</span>
          <b className="cash"><Tok v={w.amount} signed size={13} /></b>
          <small className="muted">{ago(w.created_at)}</small>
        </Link>
      ))}
    </div>
  )
  return (
    <section className="winners-bar" aria-label="Latest winners" style={{ ['--wb-dur' as string]: `${Math.max(30, items.length * 4)}s` }}>
      <div className="wb-track">{row('a')}{row('b', true)}</div>
    </section>
  )
}

/* ---------- mock match room (static example, not real players) ---------- */
type MockPlayer = { name: string; epic: string; avatar: string; tag?: ReactNode; gold?: boolean }
const TAG = {
  vip: <span className="vip-tag sm"><img src={crownUrl('vip')} alt="" />VIP</span>,
  vipPlus: <span className="vip-tag plus sm"><img src={crownUrl('vip_plus')} alt="" />VIP+</span>,
  live: <span className="live-tag sm"><i />LIVE</span>,
}
const TEAMS: { name: string; side: string; score: string; won: boolean; host?: boolean; players: MockPlayer[] }[] = [
  { name: 'night owls', side: 'Side 2', score: '3-1', won: true, players: [
    { name: 'zenpiece', epic: 'zen piece ttv', avatar: 'av_lorelei_10', tag: TAG.vipPlus, gold: true },
    { name: 'kyroedits', epic: 'Kyro 1x', avatar: 'av_thumbs_7', tag: TAG.vip },
  ] },
  { name: 'storm kings', side: 'Side 1', score: '1-3', won: false, host: true, players: [
    { name: 'lowground', epic: 'LowGround', avatar: 'av_lorelei_4', tag: TAG.live },
    { name: 'mintyboxer', epic: 'minty', avatar: 'av_thumbs_2' },
  ] },
]
const ChartIcon = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
const CopyIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>

/** tilts towards the mouse (3D), with a soft light where the pointer is; flat again when the mouse leaves */
function MatchWindow() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = ref.current, r = el?.getBoundingClientRect()
    if (!el || !r) return
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty('--rx', `${((0.5 - y) * 10).toFixed(2)}deg`)
      el.style.setProperty('--ry', `${((x - 0.5) * 14).toFixed(2)}deg`)
      el.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`)
      el.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`)
      el.classList.add('tilting')
    })
  }
  const leave = () => {
    cancelAnimationFrame(frame.current)
    const el = ref.current
    if (!el) return
    el.classList.remove('tilting')
    el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg')
  }
  return (
    <div className="mw-stage" onPointerMove={move} onPointerLeave={leave}>
    <div ref={ref} className="mw" role="img" aria-label="Example of a ClutchVS match room: match complete, two teams, and the match chat with VIP and VIP+ tags">
      <div className="mw-bar"><i /><i /><i /><span>{BRAND.domain}/match</span></div>
      <div className="mw-body">
        <div className="mw-main">
          <div className="mw-done"><span>✓</span>Match complete</div>
          <div className="mw-teams">
            {TEAMS.map((t) => (
              <div key={t.name} className="mw-team">
                <div className="mw-team-head">
                  <b>{t.name}</b><small>({t.side})</small><span className="mw-score">{t.score}</span>
                  {t.host && <span className="host-badge">Host</span>}
                  <span className={`mw-res ${t.won ? 'w' : 'l'}`}>{t.won ? '✓' : '✕'}</span>
                </div>
                {t.players.map((p) => (
                  <div key={p.name} className="mw-player">
                    <Avatar name={p.name} size={40} avatar={p.avatar} />
                    <div>
                      <div className="mw-pname"><b className={p.gold ? 'vip-name' : ''}>{p.name}</b>{p.tag}<span className="mw-ico"><ChartIcon /></span></div>
                      <small className="muted">{p.epic} <CopyIcon /></small>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="mw-chat">
          <p className="mw-help"><b>Join our Discord</b> if you need support.</p>
          <p className="mw-date"><span>Today</span></p>
          <p className="mw-sys"><time>21:16</time> All players are ready, the match has started. Good luck!</p>
          <p className="mw-sys"><time>21:28</time> night owls reported a win.</p>
          <div className="mw-msg"><Avatar name="zenpiece" size={28} avatar="av_lorelei_10" /><div><div><b className="vip-name">zenpiece</b>{TAG.vipPlus}<time>21:28</time></div><span>gg 🔥</span></div></div>
          <div className="mw-msg"><Avatar name="kyroedits" size={28} avatar="av_thumbs_7" /><div><div><b>kyroedits</b>{TAG.vip}<time>21:28</time></div><span>clean 3-1</span></div></div>
          <p className="mw-sys"><time>21:29</time> storm kings reported a loss.</p>
          <p className="mw-sys win"><time>21:29</time> night owls won the match! <Tok v={1800} signed size={12} /> paid out</p>
        </div>
      </div>
      <span className="mw-glare" aria-hidden="true" />
    </div>
    </div>
  )
}
