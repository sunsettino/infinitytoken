import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Empty, MatchCard } from '../components'
import { BANNERS, bannerUrl, GAMES, MAX_ENTRY, MIN_ENTRY, PLATFORM_FEE, PLATFORMS, REGIONS, gameById, mapCode, modesForSize, sizeLabel } from '../config'
import { prizeFor, useAction, useAuth, useLive } from '../lib'
import type { Match, MatchStatus, Team } from '../types'
import { Select, opts } from '../ui/Select'
import { EpicGate, syncEpicQuietly } from '../epic'
import { LoginButton } from '../loginModal'
import { Tok, TokenIcon } from '../token'
import { PerkIcon } from './Upgrades'

export function Lobby() {
  const [sp, setSp] = useSearchParams()
  const { me } = useAuth()
  const size = Number(sp.get('size') || 0)
  const region = sp.get('region') || ''
  // the Matches section lists only open and live matches; finished ones stay visible on players' profiles
  const status: MatchStatus = sp.get('status') === 'in_progress' ? 'in_progress' : 'open'
  const { data, loading, error } = useLive(
    () => api.listMatches({ game: 'fortnite', team_size: size || undefined, region: region || undefined, status }),
    [size, region, status], [],
  )
  const { data: openList } = useLive(() => api.listMatches({ game: 'fortnite', status: 'open' }), [], [] as Match[])
  const { data: liveList } = useLive(() => api.listMatches({ game: 'fortnite', status: 'in_progress' }), [], [] as Match[])
  const openCount = openList.length, liveCount = liveList.length
  const setParam = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  return (
    <>
      <section className="arena-hero">
        <div className="arena-bg" aria-hidden="true" style={{ backgroundImage: `url("${bannerUrl(BANNERS.matches || 'arena.svg')}")` }} />
        <span className="arena-icon" aria-hidden="true">⚔️</span>
        <div className="arena-text">
          <h1>Live matches</h1>
          <p>Enter the arena: create a challenge or accept one — 1v1 to 4v4 Fortnite wagers, paid out the moment the match ends.</p>
          <p className="arena-fee"><span className="fee-badge">{Math.round(PLATFORM_FEE * 100)}% FEE</span><span>only — winners take <b>{100 - Math.round(PLATFORM_FEE * 100)}%</b> of the pot</span></p>
          {me ? <Link to="/create" className="btn btn-primary arena-cta">+ Create match</Link> : <LoginButton next="/create" className="btn btn-primary arena-cta">+ Create match</LoginButton>}
        </div>
        <div className="arena-stats">
          <span className="arena-stat"><i className="dot-open" />{openCount} open</span>
          <span className="arena-stat"><i className="dot-live" />{liveCount} live</span>
        </div>
      </section>
      <div className="filters" role="group" aria-label="Filters">
        <div className="seg" role="radiogroup" aria-label="Team size">
          {[0, 1, 2, 3, 4].map((n) => (
            <button key={n} role="radio" aria-checked={size === n} className={size === n ? 'on' : ''} onClick={() => setParam('size', n ? String(n) : '')}>
              {n ? sizeLabel(n) : 'All'}
            </button>
          ))}
        </div>
        <Select ariaLabel="Region" value={region} onChange={(v) => setParam('region', v)} options={[{ value: '', label: 'All regions' }, ...opts(REGIONS)]} />
        <Select ariaLabel="Status" value={status} onChange={(v) => setParam('status', v === 'open' ? '' : v)}
          options={[{ value: 'open', label: 'Open', color: '#c6ff3d' }, { value: 'in_progress', label: 'Live', color: '#35d0ff' }]} />
      </div>
      {error && <p className="form-error">{error}</p>}
      {loading && data.length === 0 ? <div className="loading">Loading matches…</div> : data.length === 0 ? (
        <Empty title="No matches here">
          <p className="muted">Try another filter, or create a match and let others accept it.</p>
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
        A {sizeLabel(size)} needs a team with at least {size} members. <Link to="/dashboard?tab=teams" className="link">Create a team and invite friends →</Link>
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
      <Select ariaLabel="Team" className="block" value={teamId ?? ''} onChange={pick} options={eligible.map((t) => ({ value: t.id, label: `[${t.tag}] ${t.name}`, hint: `${t.members.length} players` }))} />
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
  const [params] = useSearchParams()
  const wanted = params.get('mode') // from the mode cards on the home page
  const [f, setF] = useState({ mode: wanted && mapCode(wanted, 1) ? wanted : game.modes[0], team_size: 1, region: me?.region || 'EU', platform: 'Any', first_to: 5, entry: '5', notes: '' })
  const [teamId, setTeamId] = useState<string | null>(null)
  const [roster, setRoster] = useState<string[]>([])
  const [cover, setCover] = useState<CoverMap>({})
  const [antiSnipe, setAntiSnipe] = useState(false)
  const { data: perks } = useLive(() => api.myPerks(), [me?.id], { snipes: 0, antisnipes: 0, shields: 0 })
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
      await syncEpicQuietly()
      id = await api.createMatch({
        game: 'fortnite', mode: f.mode, team_size: f.team_size, region: f.region, platform: f.platform, first_to: f.first_to,
        entry_fee: entry, map_code: code, notes: f.notes, team_id: teamId, roster, ...cov,
        anti_snipe: antiSnipe && perks.antisnipes > 0,
      })
    }, 'Match created. Waiting for an opponent.')
    if (ok) nav(`/match/${id}`)
  }
  return (
    <div className="narrow">
      <h1>Create match</h1>
      <EpicGate>
      <form className="form card" onSubmit={submit}>
        <label>Game
          <Select ariaLabel="Game" value="fortnite" onChange={() => {}} options={GAMES.map((g) => ({ value: g.id, label: g.name, color: g.accent, disabled: !g.available, hint: g.available ? undefined : 'soon' }))} />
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
            <Select ariaLabel="First to" value={f.first_to} onChange={(v) => setF((p) => ({ ...p, first_to: v }))} options={opts(game.firstTo, (n) => `First to ${n}`)} />
          </label>
        </div>
        <div className="form-row">
          <label>Mode<Select ariaLabel="Mode" value={f.mode} onChange={(v) => setF((p) => ({ ...p, mode: v }))} options={opts(modes)} /></label>
          <label>Region<Select ariaLabel="Region" value={f.region} onChange={(v) => setF((p) => ({ ...p, region: v }))} options={opts(REGIONS)} /></label>
          <label>Platform<Select ariaLabel="Platform" value={f.platform} onChange={(v) => setF((p) => ({ ...p, platform: v }))} options={opts(PLATFORMS)} /></label>
        </div>
        <label>Entry fee per player
          <div className="input-prefix"><span><TokenIcon size={16} /></span>
            <input type="number" min={MIN_ENTRY / 100} max={MAX_ENTRY / 100} step="0.5" required value={f.entry} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, entry: v })) }} />
          </div>
          <small className="muted">Min <Tok v={MIN_ENTRY} />. Your balance: <Tok v={me?.balance ?? 0} /></small>
        </label>
        <div className="quick">
          {[0.5, 1, 2, 5, 10, 25].map((v) => <button type="button" key={v} className={'chip-btn' + (f.entry === String(v) ? ' on' : '')} onClick={() => setF((p) => ({ ...p, entry: String(v) }))}><Tok v={v * 100} /></button>)}
        </div>
        <RosterPicker size={f.team_size} teamId={teamId} setTeamId={setTeamId} roster={roster} setRoster={setRoster} cover={cover} setCover={setCover} />
        <label>Extra rules (optional)<textarea value={f.notes} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, notes: v })) }} maxLength={300} rows={2} placeholder="e.g. no snipers, full builds" /></label>
        <label className={`check anti-snipe-opt ${perks.antisnipes > 0 ? '' : 'none'} ${antiSnipe ? 'on' : ''}`}>
          <input type="checkbox" checked={antiSnipe && perks.antisnipes > 0} disabled={perks.antisnipes < 1} onChange={(e) => setAntiSnipe(e.target.checked)} />
          <PerkIcon id="antisnipes" size={34} />
          <span>
            <b>Anti Snipe</b> <small className="muted">· you have {perks.antisnipes}</small><br />
            <small className="muted">Nobody can snipe this match to see who is hosting. Uses 1 Anti Snipe.</small>
            {perks.antisnipes < 1 && <> <Link to="/shop?tab=upgrades" className="link small">Get Anti Snipes</Link></>}
          </span>
        </label>
        <div className="summary">
          <div><small className="muted">Pot</small><b><Tok v={entry * f.team_size * 2} /></b></div>
          <div><small className="muted">Fee ({Math.round(PLATFORM_FEE * 100)}%)</small><b><Tok v={Math.round(entry * f.team_size * 2 * PLATFORM_FEE)} /></b></div>
          <div><small className="muted">Each winner gets</small><b className="cash"><Tok v={prize} /></b></div>
        </div>
        {cov.covers.length > 0 && (
          <p className="notice">You pay <Tok v={entry * (1 + cov.covers.length)} /> (your entry + {cov.covers.length} covered teammate{cov.covers.length > 1 ? 's' : ''}).</p>
        )}
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? 'Creating…' : <>Create {sizeLabel(f.team_size)} · <Tok v={entry * (1 + cov.covers.length)} /></>}</button>
      </form>
      </EpicGate>
    </div>
  )
}
