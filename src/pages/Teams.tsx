import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Avatar, Empty, MatchCard, identityHidden } from '../components'
import { DEMO_MODE, sizeLabel } from '../config'
import { useAction, useAuth, useLive } from '../lib'
import type { Team } from '../types'

export function Teams() {
  const { me } = useAuth()
  const nav = useNavigate()
  const { data: teams, loading } = useLive(() => api.myTeams(), [me?.id], [] as Team[])
  const { data: invites } = useLive(() => api.myInvites(), [me?.id], [])
  const [f, setF] = useState({ name: '', tag: '', size: 2 })
  const { busy, run } = useAction()
  const create = async (e: FormEvent) => {
    e.preventDefault()
    let id = ''
    if (await run(async () => { id = await api.createTeam(f.name, f.tag, f.size) }, 'Team created. Now invite your friends.')) nav(`/team/${id}`)
  }
  return (
    <>
      <div className="page-head"><div><h1>Teams</h1><p className="muted">Build a duo, trio or squad to queue 2v2, 3v3 and 4v4 matches.</p></div></div>
      {invites.length > 0 && (
        <div className="card">
          <h3>Pending invites</h3>
          <ul className="list">
            {invites.map((i) => (
              <li key={i.id}>
                <span><b>{i.from_username}</b> invited you to <b>{i.team_name}</b></span>
                <span className="row gap">
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.respondInvite(i.id, true), `You joined ${i.team_name}`)}>Accept</button>
                  <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.respondInvite(i.id, false))}>Decline</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="two-col">
        <div>
          <h2 className="section-title">My teams</h2>
          {loading ? <div className="loading">Loading…</div> : teams.length === 0 ? (
            <Empty title="No teams yet"><p className="muted">Create one on the right, then invite friends by username.</p></Empty>
          ) : (
            <div className="team-list">
              {teams.map((t) => (
                <Link key={t.id} to={`/team/${t.id}`} className="team-row card">
                  <span className="team-tag">{t.tag}</span>
                  <span className="grow"><b>{t.name}</b><small className="muted"> · {t.members.length}/{t.max_size} players · up to {sizeLabel(t.max_size)}</small></span>
                  <span className="muted small">{t.wins}W {t.losses}L</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <form className="form card" onSubmit={create}>
          <h2 className="section-title">Create team</h2>
          <label>Team name<input value={f.name} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, name: v })) }} required minLength={3} maxLength={24} /></label>
          <label>Tag<input value={f.tag} onChange={(e) => { const v = e.target.value.toUpperCase(); setF((p) => ({ ...p, tag: v })) }} required minLength={2} maxLength={5} pattern="[A-Za-z0-9]+" placeholder="e.g. CLX" /></label>
          <label>Max players
            <div className="seg" role="radiogroup">
              {[2, 3, 4].map((n) => <button type="button" key={n} role="radio" aria-checked={f.size === n} className={f.size === n ? 'on' : ''} onClick={() => setF((p) => ({ ...p, size: n }))}>{n} ({sizeLabel(n)})</button>)}
            </div>
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>Create team</button>
        </form>
      </div>
    </>
  )
}

export function TeamDetail() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const nav = useNavigate()
  const { data: t, loading } = useLive(() => api.getTeam(id), [id], null as Team | null)
  const { data: matches } = useLive(async () => (await api.listMatches({})).filter((m) => m.team1_id === id || m.team2_id === id).slice(0, 12), [id], [])
  const visibleMatches = matches.filter((x) => !identityHidden(x, me)) // open matches stay anonymous
  const [name, setName] = useState('')
  const { data: suggestions } = useLive(() => api.searchUsers(name), [name], [])
  const { busy, run } = useAction()
  if (loading && !t) return <div className="loading">Loading…</div>
  if (!t) return <Empty title="Team not found"><Link to="/dashboard?tab=teams" className="btn btn-primary">My teams</Link></Empty>
  const captain = me?.id === t.captain_id
  const member = t.members.some((m) => m.user_id === me?.id)
  const invite = async (e: FormEvent) => {
    e.preventDefault()
    if (await run(() => api.invite(t.id, name), `Invite sent to ${name}`)) setName('')
  }
  return (
    <>
      <div className="page-head">
        <div className="row gap"><span className="team-tag big">{t.tag}</span><div><h1>{t.name}</h1><p className="muted">{t.members.length}/{t.max_size} players · {t.wins}W {t.losses}L</p></div></div>
        <div className="row gap">
          {member && !captain && <button className="btn btn-ghost" disabled={busy} onClick={async () => { if (await run(() => api.leaveTeam(t.id), 'You left the team')) nav('/dashboard?tab=teams') }}>Leave team</button>}
          {captain && <button className="btn btn-danger" disabled={busy} onClick={async () => { if (confirm(`Disband ${t.name}? This can't be undone.`) && await run(() => api.disbandTeam(t.id), 'Team disbanded')) nav('/dashboard?tab=teams') }}>Disband</button>}
        </div>
      </div>
      <div className="two-col">
        <div className="card">
          <h3>Roster</h3>
          <ul className="players">
            {t.members.map((m) => (
              <li key={m.user_id}>
                <Avatar name={m.username} size={32} avatar={m.avatar} decoration={m.decoration} />
                <Link to={`/u/${m.username}`}>{m.username}</Link>
                {m.role === 'captain' && <span className="chip">Captain</span>}
                <small className="muted grow">Epic: {m.epic_name}</small>
                {captain && m.user_id !== me?.id && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.kickMember(t.id, m.user_id), 'Player removed')}>Kick</button>}
              </li>
            ))}
          </ul>
        </div>
        {captain && t.members.length < t.max_size && (
          <form className="form card" onSubmit={invite}>
            <h3>Invite a player</h3>
            <label>Username<input value={name} onChange={(e) => setName(e.target.value)} list="user-suggest" required autoComplete="off" /></label>
            <datalist id="user-suggest">{suggestions.map((s) => <option key={s.id} value={s.username} />)}</datalist>
            {DEMO_MODE && <small className="muted">Demo: invite a bot like <b>NovaBuilds</b> or <b>ZoneKing</b> — bots accept instantly.</small>}
            <button className="btn btn-primary" disabled={busy}>Send invite</button>
          </form>
        )}
      </div>
      <h2 className="section-title">Recent matches</h2>
      {visibleMatches.length ? <div className="grid-cards">{visibleMatches.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <p className="muted">No matches yet.</p>}
    </>
  )
}
