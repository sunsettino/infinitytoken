import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { AnonAvatar, Avatar, Empty, HiddenName, identityHidden, statusLabel } from '../components'
import { PLATFORM_FEE, gameById, sizeLabel } from '../config'
import { ago, money, prizeFor, useAction, useAuth, useLive } from '../lib'
import { isStaff, type Match, type MatchPlayer } from '../types'
import { RosterPicker, coverArgs, type CoverMap } from './Matches'
import { EpicGate, epicReady, syncEpicQuietly } from '../epic'
import { LoginButton } from '../loginModal'

function Side({ name, players, side, m, teamId, hidden }: { name: string; players: MatchPlayer[]; side: 1 | 2; m: Match; teamId: string | null; hidden?: boolean }) {
  const report = side === 1 ? m.report1 : m.report2
  const won = m.winner_side === side
  // 1v1: the player row already shows the name, so the heading only appears for teams (or while waiting)
  const solo = m.team_size === 1 && !teamId
  const heading = players.length === 0 ? <em className="muted">Waiting for opponent…</em>
    : solo ? null
    : hidden ? <HiddenName />
    : teamId ? <Link to={`/team/${teamId}`}>{name}</Link> : name
  return (
    <div className={`side ${won ? 'won' : ''}`}>
      <div className="side-head">
        <span className="side-label">{side === 1 ? 'Host' : 'Challenger'}</span>
        {heading && <h3>{heading}</h3>}
        {won && <span className="badge-win">WINNER</span>}
        {report && m.status !== 'completed' && <span className="chip">Reported: {report === 'win' ? 'won' : 'lost'}</span>}
      </div>
      <ul className="players">
        {hidden ? players.map((_, i) => (
          <li key={`h${i}`}><AnonAvatar size={32} /><span className="anon-name">{solo ? 'Hidden' : 'Hidden player'}</span></li>
        )) : players.map((p) => (
          <li key={p.user_id}>
            <Avatar name={p.username} size={32} avatar={p.avatar} decoration={p.decoration} />
            <Link to={`/u/${p.username}`}>{p.username}</Link>
            <button className="epic" title="Copy Epic name" onClick={() => navigator.clipboard?.writeText(p.epic_name)}>Epic: {p.epic_name}</button>
            {p.paid_by && p.paid_by !== p.user_id && (
              <span className="covered">covered by {players.find((x) => x.user_id === p.paid_by)?.username ?? 'teammate'}{p.take_win ? ' · takes win' : ''}</span>
            )}
          </li>
        ))}
        {Array.from({ length: Math.max(0, m.team_size - players.length) }).map((_, i) => <li key={`s${i}`} className="muted slot">Open slot</li>)}
      </ul>
    </div>
  )
}

function Chat({ matchId }: { matchId: string }) {
  const { data } = useLive(() => api.listMessages(matchId), [matchId], [])
  const [text, setText] = useState('')
  const { run } = useAction()
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [data.length])
  const send = async (e: FormEvent) => {
    e.preventDefault()
    const t = text
    setText('')
    await run(() => api.sendMessage(matchId, t))
  }
  return (
    <div className="chat card">
      <h3>Match chat</h3>
      <div className="chat-log" aria-live="polite">
        {data.map((msg) => (
          <div key={msg.id} className={`msg ${msg.user_id ? '' : 'sys'}`}>
            {msg.tag === 'owner' && <span className="chip-tag tag-owner">OWNER</span>}
            {msg.tag === 'mod' && <span className="chip-tag tag-mod">MOD</span>}
            {msg.user_id ? <b>{msg.username}</b> : <b className="accent">SYSTEM</b>} <span>{msg.body}</span> <small className="muted">{ago(msg.created_at)}</small>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="chat-form">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Share lobby code, ask questions…" maxLength={500} aria-label="Message" />
        <button className="btn btn-primary" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  )
}

export default function MatchRoom() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const { data: m, loading } = useLive(() => api.getMatch(id), [id], null as Match | null)
  const { busy, run } = useAction()
  const [teamId, setTeamId] = useState<string | null>(null)
  const [roster, setRoster] = useState<string[]>([])
  const [cover, setCover] = useState<CoverMap>({})
  const [confirm, setConfirm] = useState<null | 'win' | 'loss' | 'join'>(null)
  // refresh everyone's Epic name when the room opens (live matches only; the server throttles it)
  const epicSynced = useRef('')
  useEffect(() => {
    if (!m || !me?.epic_account_id || m.status === 'completed' || m.status === 'cancelled' || epicSynced.current === m.id) return
    epicSynced.current = m.id
    syncEpicQuietly(m.players.map((p) => p.user_id))
  }, [m?.id, m?.status, me?.epic_account_id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !m) return <div className="loading">Loading match…</div>
  if (!m) return <Empty title="Match not found"><Link to="/matches" className="btn btn-primary">Back to matches</Link></Empty>

  const game = gameById(m.game)
  const mine = me ? m.players.find((p) => p.user_id === me.id) : undefined
  const mySide = mine?.side
  const side1 = m.players.filter((p) => p.side === 1)
  const side2 = m.players.filter((p) => p.side === 2)
  const prize = prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE)
  const myReport = mySide === 1 ? m.report1 : mySide === 2 ? m.report2 : null
  const myCancel = mySide === 1 ? m.cancel1 : mySide === 2 ? m.cancel2 : false
  const isAdmin = isStaff(me?.role)
  // admins can't act as staff on matches they play in; owners can
  const canResolve = isAdmin && (me?.role === 'owner' || !mine)
  const joinCov = coverArgs(cover, m.team_size > 1 ? roster : [])
  const needsEpic = !!me && !epicReady(me)
  // open match you haven't joined: the host stays hidden until you accept the wager
  const hideHost = identityHidden(m, me)

  return (
    <div className="match-room">
      <div className="page-head">
        <div>
          <p className="eyebrow">{game.name} · {sizeLabel(m.team_size)} · {m.region}</p>
          <h1>{m.mode} <span className="muted">· First to {m.first_to}</span></h1>
        </div>
        <span className={`status status-${m.status} big`}>{statusLabel[m.status]}</span>
      </div>

      <div className="info-grid">
        <div><small className="muted">Entry / player</small><b>{m.entry_fee ? money(m.entry_fee) : 'FREE'}</b></div>
        <div><small className="muted">Prize / winner</small><b className="cash">{m.entry_fee ? money(prize) : 'XP'}</b></div>
        <div><small className="muted">Platform</small><b>{m.platform}</b></div>
        <div><small className="muted">Map code</small><b>{m.map_code || '—'}</b></div>
      </div>
      {m.notes && <p className="notice">Extra rules: {m.notes}</p>}

      <div className="versus">
        <Side name={m.team1_name} players={side1} side={1} m={m} teamId={m.team1_id} hidden={hideHost} />
        <div className="vs-big">VS</div>
        <Side name={m.team2_name} players={side2} side={2} m={m} teamId={m.team2_id} />
      </div>

      {/* ACTIONS */}
      <div className="card actions">
        {m.status === 'open' && mine && (
          <>
            <p>Waiting for an opponent to accept. Your entry is held in escrow and refunded if you cancel.</p>
            <div className="row gap wrap-row">
              {m.creator_id === me?.id && <button className="btn btn-danger" disabled={busy} onClick={() => run(() => api.cancelMatch(m.id), 'Match cancelled, entry refunded.')}>Cancel match</button>}
              {api.demoSimulateJoin && <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.demoSimulateJoin!(m.id), 'A demo opponent accepted!')}>Demo: simulate opponent joining</button>}
            </div>
          </>
        )}
        {m.status === 'open' && !mine && needsEpic && <EpicGate>{null}</EpicGate>}
        {m.status === 'open' && !mine && !needsEpic && (
          me ? (
            <>
              <RosterPicker size={m.team_size} teamId={teamId} setTeamId={setTeamId} roster={roster} setRoster={setRoster} excludeTeam={m.team1_id} cover={cover} setCover={setCover} />
              {confirm === 'join' ? (
                <div className="confirm">
                  <p>Accept this match? You pay <b>{money(m.entry_fee * (1 + joinCov.covers.length))}</b>{joinCov.covers.length ? ` (your entry + ${joinCov.covers.length} covered)` : ''}{m.team_size > 1 && roster.length - 1 - joinCov.covers.length > 0 ? '; teammates you do not cover pay their own entry' : ''}.</p>
                  <div className="row gap">
                    <button className="btn btn-primary" disabled={busy} onClick={async () => { await run(async () => { await syncEpicQuietly(); await api.joinMatch(m.id, teamId, m.team_size > 1 ? roster : [me.id], joinCov.covers, joinCov.take_win) }, 'Match accepted! Head to the chat.'); setConfirm(null) }}>Confirm & join</button>
                    <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Back</button>
                  </div>
                </div>
              ) : (
                <button className="btn btn-primary btn-lg" onClick={() => setConfirm('join')}>Accept match · {m.entry_fee ? money(m.entry_fee) : 'Free'}</button>
              )}
            </>
          ) : <LoginButton next={`/match/${m.id}`} className="btn btn-primary btn-lg">Accept match · {money(m.entry_fee)}</LoginButton>
        )}
        {m.status === 'in_progress' && mine && (
          <>
            <ol className="howto">
              <li><b>{m.team1_name}</b> (host) opens map <b>{m.map_code}</b> in a private match and shares the lobby in the chat.</li>
              <li>Add opponents using their Epic names above. Play first to {m.first_to}.</li>
              <li>Record your games — clips are your proof if there's a dispute.</li>
              <li>When it's over, report honestly. If you lost, report the loss: it pays out instantly.</li>
            </ol>
            {myReport ? (
              <p className="notice">You reported <b>{myReport === 'win' ? 'you won' : 'you lost'}</b>. Waiting for the other team…</p>
            ) : confirm === 'win' || confirm === 'loss' ? (
              <div className="confirm">
                <p>Report that you <b>{confirm === 'win' ? 'WON' : 'LOST'}</b>? This can't be changed. False reports lead to bans.</p>
                <div className="row gap">
                  <button className={`btn ${confirm === 'win' ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={async () => { await run(() => api.reportResult(m.id, confirm)); setConfirm(null) }}>Yes, you {confirm === 'win' ? 'won' : 'lost'}</button>
                  <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Back</button>
                </div>
              </div>
            ) : (
              <div className="row gap wrap-row">
                <button className="btn btn-primary btn-lg" onClick={() => setConfirm('win')}>You won</button>
                <button className="btn btn-danger btn-lg" onClick={() => setConfirm('loss')}>You lost</button>
                <button className="btn btn-ghost" disabled={busy || myCancel} onClick={() => run(() => api.requestCancel(m.id), 'Cancel requested. The other team must agree.')}>
                  {myCancel ? 'Cancel requested' : 'Request cancel'}
                </button>
              </div>
            )}
            {api.demoSimulateReport && (
              <div className="demo-tools">
                <small className="muted">Demo tools (opponent):</small>
                <button className="chip-btn" disabled={busy} onClick={() => run(() => api.demoSimulateReport!(m.id, 'loss'))}>Opponent reports loss</button>
                <button className="chip-btn" disabled={busy} onClick={() => run(() => api.demoSimulateReport!(m.id, 'win'))}>Opponent reports win</button>
              </div>
            )}
          </>
        )}
        {m.status === 'in_progress' && !mine && <p className="muted">This match is live.</p>}
        {m.status === 'disputed' && <p className="notice">Both teams claimed the win. Staff will review it. Post clips/screenshots links in the chat. Funds stay in escrow until resolved.</p>}
        {m.status === 'completed' && <p className="win-text">🏆 {m.winner_side === 1 ? m.team1_name : m.team2_name} won{m.entry_fee ? ` · ${money(prize)} per player` : ''}.</p>}
        {m.status === 'cancelled' && <p className="muted">This match was cancelled. All entries were refunded.</p>}

        {canResolve && (m.status === 'disputed' || m.status === 'in_progress') && (
          <div className="admin-tools">
            <b>Staff:</b>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 1), 'Resolved')}>{m.team1_name} wins</button>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 2), 'Resolved')}>{m.team2_name} wins</button>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 'refund'), 'Refunded')}>Refund all</button>
          </div>
        )}
      </div>

      {(mine || isAdmin) && <Chat matchId={m.id} />}
    </div>
  )
}
