import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { LiveTag } from './live'
import { VipName, VipTag } from './vip'
import { Avatar } from './components'
import { EpicLogo } from './epic'
import { level, prizeFor, useLive, useToast } from './lib'
import { PLATFORM_FEE, sizeLabel } from './config'
import { ModeArt } from './modeArt'
import { DiscordIcon } from './loginModal'
import { TitleText, resolveTitle } from './shop/title'
import type { LeaderPeriod, Match, PlayerStats } from './types'
import { Select } from './ui/Select'
import { Tok } from './token'
import { TipButton } from './tip'

const PERIODS: { value: LeaderPeriod; label: string }[] = [
  { value: 'all', label: 'All time' }, { value: 'week', label: 'This week' }, { value: 'month', label: 'This month' },
]
const signed = (v: number) => <Tok v={v} signed />
const tone = (v: number) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '')

/** Minimal-but-detailed player popup (opened from the leaderboard). */
export function PlayerCard({ userId, rank, rankLabel, rankValue, onClose }: {
  userId: string; rank?: number; rankLabel?: string; rankValue?: ReactNode; onClose: () => void
}) {
  const [period, setPeriod] = useState<LeaderPeriod>('all')
  const [showMatches, setShowMatches] = useState(false)
  const toast = useToast()
  const { data: s, loading, error } = useLive(() => api.playerStats(userId, period), [userId, period], null as PlayerStats | null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const games = s ? s.wins + s.losses : 0
  const winRate = games ? (s!.wins / games) * 100 : 0
  const lvl = s ? level(s.xp) : 1
  const lvlFrom = (lvl - 1) ** 2 * 50, lvlTo = lvl ** 2 * 50
  const lvlPct = s ? Math.min(100, ((s.xp - lvlFrom) / Math.max(1, lvlTo - lvlFrom)) * 100) : 0

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal pcard" role="dialog" aria-modal="true" aria-label="Player statistics" onClick={(e) => e.stopPropagation()}>
        <div className="pcard-head">
          <h2>Player statistics</h2>
          <div className="row gap-sm">
            <Select size="sm" ariaLabel="Period" value={period} onChange={setPeriod} options={PERIODS} />
            <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>

        {!s ? <div className="loading">{error ?? (loading ? 'Loading…' : '')}</div> : (
          <>
            <section className="pcard-hero">
              <Avatar name={s.username} size={68} avatar={s.avatar} decoration={s.decoration} />
              <div className="pcard-id">
                <div className="row gap-sm wrap-row">
                  <b className="pcard-name"><VipName userId={s.id}>{s.username}</VipName></b>
                  {s.role === 'owner' && <span className="chip chip-owner">Owner</span>}
                  {s.role === 'admin' && <span className="chip">Staff</span>}
                  <VipTag userId={s.id} />
                  <LiveTag userId={s.id} />
                </div>
                <TitleText look={resolveTitle(s)} size={14} className="pcard-title" />
                <div className="row gap-sm wrap-row">
                  {rank && <span className="pill pill-gold">▲ Rank #{rank}{rankLabel ? ` · ${rankLabel}` : ''}</span>}
                  {rankValue && <span className="pill pill-green">{rankValue}</span>}
                </div>
                <div className="row gap-sm wrap-row pcard-links">
                  {s.discord && (
                    <button type="button" className="acc acc-discord has-tip" aria-label={`Discord: ${s.discord_name ?? s.username}. Click to copy the username`}
                      onClick={() => { const u = s.discord_username || s.discord_name; if (u) navigator.clipboard?.writeText(u).then(() => toast(`Copied Discord username: ${u}`)).catch(() => {}) }}>
                      <DiscordIcon size={14} />
                      <span className="tip" role="tooltip">
                        <b>{s.discord_name ?? 'Discord linked'}</b>
                        {s.discord_username && <small>@{s.discord_username}</small>}
                        {(s.discord_username || s.discord_name) && <em>Click to copy</em>}
                      </span>
                    </button>
                  )}
                  {s.epic_name && <span className="acc acc-epic" title="Epic Games"><EpicLogo size={13} /> {s.epic_name}</span>}
                </div>
              </div>
              <div className="pcard-side">
                <span className="streak">🔥 Best <b>{s.best_streak}</b> <i>|</i> Current <b>{s.current_streak}</b></span>
                <div className="row gap-sm">
                  <Link to={`/u/${s.username}`} className="btn btn-ghost btn-sm" onClick={onClose}>View profile</Link>
                  <TipButton to={s} className="btn btn-tip btn-sm" />
                </div>
              </div>
            </section>

            {showMatches ? <RecentMatches userId={s.id} username={s.username} onHide={() => setShowMatches(false)} onOpen={onClose} /> : (
            <>
            <div className="pcard-grid">
              <section className="pbox">
                <header><span>📊 Performance</span><small>Joined {new Date(s.joined).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</small></header>
                <div className="pbox-2">
                  <div><small>Win rate</small><b className="gold">{winRate.toFixed(1)}%</b></div>
                  <div><small>Matches</small><b>{games}</b></div>
                </div>
                <div className="wl">
                  <b className="pos">{s.wins}W</b><small>W / L</small><b className="neg">{s.losses}L</b>
                </div>
                <div className="wl-bar" aria-hidden="true"><i style={{ width: `${games ? winRate : 50}%` }} /></div>
              </section>

              <section className="pbox">
                <header><span>💰 Money</span></header>
                <div className="pbox-2">
                  <div><small>Total profit</small><b className={tone(s.profit)}>{signed(s.profit)}</b></div>
                  <div><small>Total earned</small><b><Tok v={s.earned} /></b></div>
                </div>
                <div className="pbox-3">
                  <div><small>Wagered</small><span><Tok v={s.wagered} /></span></div>
                  <div><small>Avg / match</small><span><Tok v={games ? Math.round(s.wagered / games) : 0} /></span></div>
                  <div><small>Avg profit</small><span className={tone(s.profit)}>{signed(games ? Math.round(s.profit / games) : 0)}</span></div>
                </div>
              </section>

              <section className="pbox">
                <header><span>⭐ Level</span><small>{s.xp} XP</small></header>
                <div className="lvl-row">
                  <b className="lvl-num">{lvl}</b>
                  <div className="lvl-bar-wrap">
                    <div className="lvl-bar"><i style={{ width: `${lvlPct}%` }} /></div>
                    <small>{Math.max(0, lvlTo - s.xp)} XP to level {lvl + 1}</small>
                  </div>
                </div>
              </section>

              <section className="pbox">
                <header><span>⚔️ You vs {s.username}</span>{s.h2h && 'wins' in s.h2h && <small>{s.h2h.wins + s.h2h.losses} matches</small>}</header>
                {s.h2h === null ? <p className="muted small">Log in to see your record against {s.username}.</p>
                  : 'self' in s.h2h ? <p className="muted small">This is you.</p> : (
                    <>
                      <div className="kv"><span>Record</span><b><span className="pos">{s.h2h.wins}W</span> – <span className="neg">{s.h2h.losses}L</span></b></div>
                      <div className="kv"><span>Profit</span><b className={tone(s.h2h.profit)}>{signed(s.h2h.profit)}</b></div>
                    </>
                  )}
              </section>
            </div>

            <button type="button" className="pcard-foot" onClick={() => setShowMatches(true)}>🕘 View matches <span aria-hidden="true">›</span></button>
            </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ---------- last 5 finished matches, inside the card ---------- */
const HistoryIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
)
const WinIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
)
const LossIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="m15 9-6 6M9 9l6 6" /></svg>
)

function RecentMatches({ userId, username, onHide, onOpen }: { userId: string; username: string; onHide: () => void; onOpen: () => void }) {
  const { data, loading, error } = useLive(() => api.listMatches({ user_id: userId }), [userId], [] as Match[])
  const done = data
    .filter((m) => m.status === 'completed' && m.winner_side && m.players.some((p) => p.user_id === userId))
    .sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at))
    .slice(0, 5)
  return (
    <section className="pcard-recent">
      <header>
        <h3><HistoryIcon /> Recent matches</h3>
        <button type="button" className="pcard-hide" onClick={onHide}>← Hide</button>
      </header>
      {loading && !data.length ? <p className="muted small pcard-recent-note">Loading…</p>
        : error ? <p className="form-error">{error}</p>
        : !done.length ? <p className="muted small pcard-recent-note">{username} hasn't finished a match yet.</p> : (
          <ul>
            {done.map((m) => {
              const me = m.players.find((p) => p.user_id === userId)!
              const won = me.side === m.winner_side
              const profit = m.entry_fee ? (won ? prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE) - m.entry_fee : -m.entry_fee) : 0
              const when = new Date(m.completed_at ?? m.created_at)
              return (
                <li key={m.id}>
                  <Link to={`/match/${m.id}`} className={`pr-row ${won ? 'win' : 'loss'}`} onClick={onOpen}>
                    <span className="pr-res" aria-label={won ? 'Win' : 'Loss'}>{won ? <WinIcon /> : <LossIcon />}</span>
                    <span className="pr-art" aria-hidden="true"><ModeArt mode={m.mode} size={42} /></span>
                    <span className="pr-text">
                      <b>{sizeLabel(m.team_size)} {m.mode}</b>
                      <small>{when.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · First to {m.first_to}</small>
                    </span>
                    <span className={`pr-amount ${profit > 0 ? 'pos' : profit < 0 ? 'neg' : ''}`}>{m.entry_fee ? <Tok v={profit} signed /> : 'XP'}</span>
                    <span className="pr-chev" aria-hidden="true">›</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      <Link to={`/u/${username}`} className="pcard-recent-all" onClick={onOpen}>Open full profile →</Link>
    </section>
  )
}
