import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Empty, MatchCard } from '../components'
import { GAMES, MAX_ENTRY, MIN_ENTRY, PLATFORM_FEE, PLATFORMS, REGIONS, gameById, mapCode, modesForSize, sizeLabel } from '../config'
import { money, prizeFor, useAction, useAuth, useLive } from '../lib'
import type { MatchStatus, Team } from '../types'

export function Lobby() {
  const [sp, setSp] = useSearchParams()
  const size = Number(sp.get('size') || 0)
  const region = sp.get('region') || ''
  const status = (sp.get('status') || 'open') as MatchStatus | 'active'
  const { me } = useAuth()
  const { data, loading, error } = useLive(
    () => api.listMatches({ game: 'fortnite', team_size: size || undefined, region: region || undefined, status }),
    [size, region, status], [],
  )
  const setParam = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Matches</h1>
          <p className="muted">Fortnite · pick a challenge or create your own.</p>
        </div>
        <Link to={me ? '/create' : '/login?next=/create'} className="btn btn-primary">+ Create match</Link>
      </div>
      <div className="filters" role="group" aria-label="Filters">
        <div className="seg" role="radiogroup" aria-label="Team size">
          {[0, 1, 2, 3, 4].map((n) => (
            <button key={n} role="radio" aria-checked={size === n} className={size === n ? 'on' : ''} onClick={() => setParam('size', n ? String(n) : '')}>
              {n ? sizeLabel(n) : 'All'}
            </button>
          ))}
        </div>
        <select aria-label="Region" value={region} onChange={(e) => setParam('region', e.target.value)}>
          <option value="">All regions</option>
          {REGIONS.map((r) => <option key={r}>{r}</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={(e) => setParam('status', e.target.value === 'open' ? '' : e.target.value)}>
          <option value="open">Open</option>
          <option value="in_progress">Live</option>
          <option value="completed">Completed</option>
        </select>
      </div>
      {error && <p className="form-error">{error}</p>}
      {loading && data.length === 0 ? <div className="loading">Loading matches…</div> : data.length === 0 ? (
        <Empty title="No matches here">
          <p className="muted">Try another filter, or create a match and let others accept it.</p>
          <Link to="/create" className="btn btn-primary">Create match</Link>
        </Empty>
      ) : (
        <div className="grid-cards">{data.map((m) => <MatchCard key={m.id} m={m} />)}</div>
      )}
    </>
  )
}

/** Teammates you pay for: userId -> whether you also take their winnings. */
export type CoverMap = Record<string, { take: boolean }>
/** Turns the cover map into the API arrays, keeping only players still in the roster. */
export const coverArgs = (cover: CoverMap, roster: string[]) => {
  const covers = Object.keys(cover).filter((id) => roster.includes(id))
  return { covers, take_win: covers.filter((id) => cover[id].take) }
}

/** Team + roster selection used when creating or joining a team match. */
export function RosterPicker({ size, teamId, setTeamId, roster, setRoster, excludeTeam, cover, setCover }: {
  size: number; teamId: string | null; setTeamId: (v: string | null) => void
  roster: string[]; setRoster: (v: string[]) => void; excludeTeam?: string | null
  cover: CoverMap; setCover: (v: CoverMap) => void
}) {
  const { me } = useAuth()
  const { data: teams, loading } = useLive(() => api.myTeams(), [me?.id], [] as Team[])
  const eligible = teams.filter((t) => t.members.length >= size && t.id !== excludeTeam)
  const team = eligible.find((t) => t.id === teamId) ?? null
  useEffect(() => {
    if (size <= 1) { setTeamId(null); setRoster(me ? [me.id] : []); return }
    if (!team && eligible.length) {
      const t = eligible[0]
      setTeamId(t.id)
      const others = t.members.filter((m) => m.user_id !== me?.id).slice(0, size - 1).map((m) => m.user_id)
      setRoster([me!.id, ...others])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, eligible.length, team?.id])
  if (size <= 1 || !me) return null
  if (loading) return <p className="muted">Loading teams…</p>
  if (!eligible.length) {
    return (
      <div className="notice">
        A {sizeLabel(size)} needs a team with at least {size} members. <Link to="/teams" className="link">Create a team and invite friends →</Link>
      </div>
    )
  }
  const pick = (tid: string) => {
    const t = eligible.find((x) => x.id === tid)!
    setTeamId(tid)
    setCover({})
    setRoster([me.id, ...t.members.filter((m) => m.user_id !== me.id).slice(0, size - 1).map((m) => m.user_id)])
  }
  const toggle = (uid: string) => {
    if (uid === me.id) return
    if (roster.includes(uid)) {
      setRoster(roster.filter((x) => x !== uid))
      const { [uid]: _drop, ...rest } = cover
      setCover(rest)
    } else setRoster([...roster, uid])
  }
  const toggleCover = (uid: string) => {
    if (cover[uid]) { const { [uid]: _drop, ...rest } = cover; setCover(rest) } else setCover({ ...cover, [uid]: { take: false } })
  }
  const toggleTake = (uid: string) => setCover({ ...cover, [uid]: { take: !cover[uid]?.take } })
  return (
    <fieldset className="roster">
      <legend>Team & roster ({roster.length}/{size})</legend>
      <select value={teamId ?? ''} onChange={(e) => pick(e.target.value)} aria-label="Team">
        {eligible.map((t) => <option key={t.id} value={t.id}>[{t.tag}] {t.name}</option>)}
      </select>
      <div className="roster-list">
        {team?.members.map((m) => {
          const inRoster = roster.includes(m.user_id)
          const self = m.user_id === me.id
          return (
            <div key={m.user_id} className="roster-row">
              <label className="check grow">
                <input type="checkbox" checked={inRoster} disabled={self} onChange={() => toggle(m.user_id)} />
                {m.username} <small className="muted">{m.epic_name}</small>
              </label>
              {!self && inRoster && (
                <span className="cover-opts">
                  <label className="check" title="You pay this teammate's entry fee">
                    <input type="checkbox" checked={!!cover[m.user_id]} onChange={() => toggleCover(m.user_id)} /> Cover
                  </label>
                  {cover[m.user_id] && (
                    <label className="check" title="You also take this teammate's share of the winnings">
                      <input type="checkbox" checked={cover[m.user_id].take} onChange={() => toggleTake(m.user_id)} /> Take win
                    </label>
                  )}
                </span>
              )}
            </div>
          )
        })}
      </div>
      <small className="muted">
        Each player pays their own entry. <b>Cover</b> = you pay a teammate's entry. If you win: with <b>Take win</b> you get their whole share,
        otherwise you get back what you covered and they keep the profit.
      </small>
    </fieldset>
  )
}

export function CreateMatch() {
  const { me } = useAuth()
  const nav = useNavigate()
  const game = gameById('fortnite')
  const [f, setF] = useState({ mode: game.modes[0], team_size: 1, region: me?.region || 'EU', platform: 'Any', first_to: 5, entry: '5', notes: '' })
  const [teamId, setTeamId] = useState<string | null>(null)
  const [roster, setRoster] = useState<string[]>([])
  const [cover, setCover] = useState<CoverMap>({})
  const { busy, run } = useAction()
  const entry = Math.round(Number(f.entry || 0) * 100)
  const cov = coverArgs(cover, f.team_size > 1 ? roster : [])
  const modes = modesForSize(game, f.team_size)
  const code = mapCode(f.mode, f.team_size)
  // switching to a size where the mode has no map (e.g. Zero Build 4v4) falls back to the first valid mode
  const pickSize = (n: number) => setF((p) => ({ ...p, team_size: n, mode: mapCode(p.mode, n) ? p.mode : modesForSize(game, n)[0] }))
  const prize = prizeFor(entry, f.team_size, PLATFORM_FEE)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    let id = ''
    const ok = await run(async () => {
      id = await api.createMatch({
        game: 'fortnite', mode: f.mode, team_size: f.team_size, region: f.region, platform: f.platform, first_to: f.first_to,
        entry_fee: entry, map_code: code, notes: f.notes, team_id: teamId, roster, ...cov,
      })
    }, 'Match created. Waiting for an opponent.')
    if (ok) nav(`/match/${id}`)
  }
  return (
    <div className="narrow">
      <h1>Create match</h1>
      <form className="form card" onSubmit={submit}>
        <label>Game
          <select value="fortnite" disabled>{GAMES.map((g) => <option key={g.id} value={g.id}>{g.name}{g.available ? '' : ' (soon)'}</option>)}</select>
        </label>
        <div className="form-row">
          <label>Team size
            <div className="seg" role="radiogroup">
              {game.teamSizes.map((n) => (
                <button type="button" key={n} role="radio" aria-checked={f.team_size === n} className={f.team_size === n ? 'on' : ''} onClick={() => pickSize(n)}>{sizeLabel(n)}</button>
              ))}
            </div>
          </label>
          <label>First to
            <select value={f.first_to} onChange={(e) => { const v = Number(e.target.value); setF((p) => ({ ...p, first_to: v })) }}>{game.firstTo.map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
        </div>
        <div className="form-row">
          <label>Mode<select value={f.mode} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, mode: v })) }}>{modes.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Region<select value={f.region} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, region: v })) }}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label>Platform<select value={f.platform} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, platform: v })) }}>{PLATFORMS.map((r) => <option key={r}>{r}</option>)}</select></label>
        </div>
        <label>Entry fee per player
          <div className="input-prefix"><span>{money(0)[0]}</span>
            <input type="number" min={MIN_ENTRY / 100} max={MAX_ENTRY / 100} step="0.5" required value={f.entry} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, entry: v })) }} />
          </div>
          <small className="muted">Min {money(MIN_ENTRY)}. Your balance: {money(me?.balance ?? 0)}</small>
        </label>
        <div className="quick">
          {[0.5, 1, 2, 5, 10, 25].map((v) => <button type="button" key={v} className={'chip-btn' + (f.entry === String(v) ? ' on' : '')} onClick={() => setF((p) => ({ ...p, entry: String(v) }))}>{money(v * 100)}</button>)}
        </div>
        <RosterPicker size={f.team_size} teamId={teamId} setTeamId={setTeamId} roster={roster} setRoster={setRoster} cover={cover} setCover={setCover} />
        <div className="map-code"><small className="muted">Map code (set automatically)</small><b>{code}</b></div>
        <label>Extra rules (optional)<textarea value={f.notes} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, notes: v })) }} maxLength={300} rows={2} placeholder="e.g. no snipers, full builds" /></label>
        <div className="summary">
          <div><small className="muted">Pot</small><b>{money(entry * f.team_size * 2)}</b></div>
          <div><small className="muted">Fee ({Math.round(PLATFORM_FEE * 100)}%)</small><b>{money(Math.round(entry * f.team_size * 2 * PLATFORM_FEE))}</b></div>
          <div><small className="muted">Each winner gets</small><b className="cash">{money(prize)}</b></div>
        </div>
        {cov.covers.length > 0 && (
          <p className="notice">You pay {money(entry * (1 + cov.covers.length))} (your entry + {cov.covers.length} covered teammate{cov.covers.length > 1 ? 's' : ''}).</p>
        )}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? 'Creating…' : `Create ${sizeLabel(f.team_size)} · ${money(entry * (1 + cov.covers.length))}`}</button>
      </form>
    </div>
  )
}
