import { useState, type ReactNode } from 'react'
import { PlayerCard } from '../PlayerCard'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar } from '../components'
import { money, useLive } from '../lib'
import type { LeaderBoard, LeaderPeriod, LeaderRow } from '../types'

const I = (d: ReactNode) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const BOARDS: { id: LeaderBoard; label: string; unit: string; icon: ReactNode }[] = [
  { id: 'earned', label: 'Most Earned', unit: 'Earned', icon: <span className="lb-coin" aria-hidden="true">€</span> },
  { id: 'profit', label: 'Most Profit', unit: 'Profit', icon: I(<path d="m22 7-8.5 8.5-5-5L2 17M16 7h6v6" />) },
  { id: 'wins', label: 'Most Wins', unit: 'Wins', icon: I(<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z" />) },
  { id: 'teams', label: 'Most Earned Teams', unit: 'Earned', icon: I(<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />) },
]
const PERIODS: { id: LeaderPeriod; label: string; note: string }[] = [
  { id: 'all', label: 'All Time', note: 'All-time standings' },
  { id: 'week', label: 'This Week', note: 'Since Monday 00:00 UTC' },
  { id: 'month', label: 'This Month', note: 'Since the 1st, 00:00 UTC' },
]
const PODIUM_COLOR = ['#ffcf5a', '#cfd6e3', '#e39b5b']

function fmt(board: LeaderBoard, v: number) {
  if (board === 'wins') return `${v}`
  return `${v > 0 ? '+' : ''}${money(v)}`
}

/** Player avatar (with decoration) or a team tag badge. */
function Pic({ row, board, size }: { row: LeaderRow; board: LeaderBoard; size: number }) {
  if (board === 'teams') return <span className="lb-team-pic" style={{ width: size, height: size, fontSize: size * 0.3 }}>{row.tag}</span>
  return <Avatar name={row.name} size={size} avatar={row.avatar} decoration={row.decoration} />
}
const linkTo = (row: LeaderRow, board: LeaderBoard) => (board === 'teams' ? `/team/${row.id}` : `/u/${row.name}`)
/** Players open the stats popup; teams open their page. */
function Openable({ row, board, onOpen, className, children }: { row: LeaderRow; board: LeaderBoard; onOpen: (r: LeaderRow) => void; className: string; children: ReactNode }) {
  if (board === 'teams') return <Link to={linkTo(row, board)} className={className}>{children}</Link>
  return <button type="button" className={className + ' as-button'} onClick={() => onOpen(row)}>{children}</button>
}

function PodiumSpot({ row, place, board, unit, onOpen }: { row: LeaderRow | undefined; place: 1 | 2 | 3; board: LeaderBoard; unit: string; onOpen: (r: LeaderRow) => void }) {
  const color = PODIUM_COLOR[place - 1]
  return (
    <div className={`podium-spot place-${place}`} style={{ ['--pc' as string]: color }}>
      {row ? (
        <Openable row={row} board={board} onOpen={onOpen} className="podium-player">
          {place === 1 && (
            <svg className="podium-crown" width="34" height="26" viewBox="0 0 34 26" aria-hidden="true">
              <path d="M3 22 L1 6 L10 13 L17 2 L24 13 L33 6 L31 22 Z" fill="#ffcf5a" stroke="#a87400" strokeWidth="1.2" />
              <rect x="3" y="21" width="28" height="4" rx="1.5" fill="#e0a800" />
              <circle cx="17" cy="14" r="2.2" fill="#ef476f" /><circle cx="9" cy="17" r="1.5" fill="#3a86ff" /><circle cx="25" cy="17" r="1.5" fill="#3a86ff" />
            </svg>
          )}
          <span className="podium-pic">
            <Pic row={row} board={board} size={place === 1 ? 104 : 78} />
            <span className="podium-rank">{place}</span>
          </span>
          <span className="podium-name">{row.name}</span>
        </Openable>
      ) : <div className="podium-player empty"><span className="podium-pic"><span className="lb-empty-pic" /></span><span className="podium-name muted">—</span></div>}
      <div className="podium-value">
        <small>{unit}</small>
        <b>{row ? fmt(board, row.value) : '—'}</b>
      </div>
      <div className="podium-block" />
    </div>
  )
}

export default function Leaderboard() {
  const [sp, setSp] = useSearchParams()
  const board = (BOARDS.find((b) => b.id === sp.get('board'))?.id ?? 'earned') as LeaderBoard
  const period = (PERIODS.find((p) => p.id === sp.get('period'))?.id ?? 'all') as LeaderPeriod
  const { data: rows, loading } = useLive(() => api.leaderboardV2(board, period), [board, period], [] as LeaderRow[])
  const set = (k: string, v: string, def: string) => { const n = new URLSearchParams(sp); if (v === def) n.delete(k); else n.set(k, v); setSp(n, { replace: true }) }
  const meta = BOARDS.find((b) => b.id === board)!
  const [open, setOpen] = useState<LeaderRow | null>(null)
  const top = rows.slice(0, 3)
  const rest = rows.slice(3, 50)

  return (
    <>
      <div className="shop-head">
        <span className="shop-icon lb-icon" aria-hidden="true">{I(<path d="M3 3v18h18M8 17V11M13 17V7M18 17v-4" />)}</span>
        <div>
          <p className="eyebrow lb-eyebrow">Top players</p>
          <h1>Leaderboard</h1>
        </div>
      </div>

      <div className="shop-tabs lb-tabs" role="tablist" aria-label="Leaderboard">
        {BOARDS.map((b) => (
          <button key={b.id} role="tab" aria-selected={board === b.id} className={board === b.id ? 'on' : ''} onClick={() => set('board', b.id, 'earned')}>
            {b.icon}<span>{b.label}</span>
          </button>
        ))}
      </div>

      <div className="lb-sub">
        <div className="lb-periods" role="radiogroup" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.id} role="radio" aria-checked={period === p.id} className={period === p.id ? 'on' : ''} onClick={() => set('period', p.id, 'all')}>
              {period === p.id && <i className="lb-dot" />}{p.label}
            </button>
          ))}
        </div>
        <span className="lb-note"><i className="lb-dot" />{PERIODS.find((p) => p.id === period)!.note}</span>
      </div>

      <section className="podium" aria-label="Top 3">
        <PodiumSpot row={top[1]} place={2} board={board} unit={meta.unit} onOpen={setOpen} />
        <PodiumSpot row={top[0]} place={1} board={board} unit={meta.unit} onOpen={setOpen} />
        <PodiumSpot row={top[2]} place={3} board={board} unit={meta.unit} onOpen={setOpen} />
      </section>

      {loading && rows.length === 0 && <div className="loading">Loading…</div>}
      {!loading && rows.length === 0 && <p className="muted center lb-empty">No results for this period yet — play a match to get on the board.</p>}

      <ol className="lb-list" start={4}>
        {rest.map((r) => (
          <li key={r.id}>
            <Openable row={r} board={board} onOpen={setOpen} className="lb-row">
              <span className="lb-rank">{r.rank}</span>
              <Pic row={r} board={board} size={40} />
              <span className="lb-name">{r.name}{board === 'teams' && <small className="muted"> [{r.tag}]</small>}</span>
              <span className="lb-val">
                <small>{meta.unit}</small>
                <b className={board !== 'wins' && r.value < 0 ? 'neg' : board === 'wins' ? '' : 'cash'}>{fmt(board, r.value)}</b>
              </span>
            </Openable>
          </li>
        ))}
      </ol>
      {rows.length >= 50 && <p className="muted center small">Showing the top 50.</p>}
      {open && <PlayerCard userId={open.id} rank={open.rank} rankLabel={meta.label} rankValue={fmt(board, open.value)} onClose={() => setOpen(null)} />}
    </>
  )
}
