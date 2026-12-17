import { Link } from 'react-router-dom'
import { PLATFORM_FEE, sizeLabel } from './config'
import { prizeFor } from './lib'
import { ModeArt } from './modeArt'
import { Tok } from './token'
import type { Match } from './types'

/* One compact line per match (player card "Recent matches" and the profile history). */

export type RowResult = 'win' | 'loss' | 'dispute' | 'cancel' | 'live' | 'open'
export function rowResult(m: Match, userId: string): RowResult {
  if (m.status === 'cancelled') return 'cancel'
  if (m.status === 'open') return 'open'
  if (m.status === 'disputed') return 'dispute'
  if (m.status !== 'completed' || !m.winner_side) return 'live'
  return m.players.find((p) => p.user_id === userId)?.side === m.winner_side ? 'win' : 'loss'
}
/** after a "Reset Stats": hide matches finished before it (a dispute still open always shows) */
export function afterStatsReset(m: Match, resetAt: string | null | undefined) {
  if (!resetAt || m.status === 'disputed') return true
  return (m.completed_at ?? m.created_at) >= resetAt
}
export const resetDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
/** gain for this player: prize minus entry on a win, minus the entry on a loss (covers / take win not included) */
export function rowProfit(m: Match, r: RowResult) {
  if (!m.entry_fee) return 0
  if (r === 'win') return prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE) - m.entry_fee
  if (r === 'loss') return -m.entry_fee
  return 0
}

const I = (d: React.ReactNode) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const ICON: Record<RowResult, React.ReactNode> = {
  win: I(<><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>),
  loss: I(<><circle cx="12" cy="12" r="8.5" /><path d="m15 9-6 6M9 9l6 6" /></>),
  dispute: I(<><path d="M5 21V4M5 4h12l-2 4 2 4H5" /></>),
  cancel: I(<><circle cx="12" cy="12" r="8.5" /><path d="M8 12h8" /></>),
  live: I(<><path d="M5 12a7 7 0 0 1 14 0M8.5 12a3.5 3.5 0 0 1 7 0" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /></>),
  open: I(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></>),
}
const LABEL: Record<RowResult, string> = { win: 'Win', loss: 'Loss', dispute: 'Disputed', cancel: 'Cancelled', live: 'Live', open: 'Open' }

export function MatchRow({ m, userId, onOpen, showOpponent = true }: { m: Match; userId: string; onOpen?: () => void; showOpponent?: boolean }) {
  const r = rowResult(m, userId)
  const profit = rowProfit(m, r)
  const mine = m.players.find((p) => p.user_id === userId)
  const otherSide = mine?.side === 1 ? 2 : 1
  const others = m.players.filter((p) => p.side === otherSide)
  const opponent = m.team_size > 1 ? (otherSide === 1 ? m.team1_name : m.team2_name) || others[0]?.username : others[0]?.username
  const when = new Date(m.completed_at ?? m.created_at)
  return (
    <Link to={`/match/${m.id}`} className={`pr-row ${r}`} onClick={onOpen}>
      <span className="pr-res" title={LABEL[r]} aria-label={LABEL[r]}>{ICON[r]}</span>
      <span className="pr-art" aria-hidden="true"><ModeArt mode={m.mode} size={42} /></span>
      <span className="pr-text">
        <b>{sizeLabel(m.team_size)} {m.mode}{showOpponent && <span className="pr-vs"> vs {opponent || 'waiting…'}</span>}</b>
        <small>{when.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · First to {m.first_to}{r !== 'win' && r !== 'loss' && <> · <span className={`pr-status ${r}`}>{LABEL[r]}</span></>}</small>
      </span>
      <span className={`pr-amount ${profit > 0 ? 'pos' : profit < 0 ? 'neg' : ''}`}>
        {!m.entry_fee ? 'XP' : r === 'win' || r === 'loss' ? <Tok v={profit} signed /> : <span className="pr-entry"><Tok v={m.entry_fee} size={13} /><small>{r === 'cancel' ? 'refunded' : r === 'dispute' ? 'on hold' : 'entry'}</small></span>}
      </span>
      <span className="pr-chev" aria-hidden="true">›</span>
    </Link>
  )
}
