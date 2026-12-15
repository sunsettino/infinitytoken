import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { AnonAvatar, Avatar, Empty, FirstTo, HiddenName, identityHidden, statusLabel } from '../components'
import { PLATFORM_FEE, sizeLabel } from '../config'
import { ago, prizeFor, useAction, useAuth, useLive, useToast } from '../lib'
import { isStaff, type Match, type MatchPlayer } from '../types'
import { RosterPicker, coverArgs, type CoverMap } from './Matches'
import { EpicGate, EpicLogo, epicReady, syncEpicQuietly } from '../epic'
import { LoginButton } from '../loginModal'
import { ModeArt } from '../modeArt'
import { GENERAL_RULES, rulesFor } from '../matchRules'
import { PlayerCard } from '../PlayerCard'
import { Tok } from '../token'
import { STICKERS, stickerById } from '../shop/catalog'
import { StickerArt } from '../shop/stickerArt'
import { TitleText, resolveTitle } from '../shop/title'
import { LiveTag } from '../live'
import { VipName, VipTag } from '../vip'

const I = {
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  pad: 'M7 9h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.5 14h-5l-1.1 1.8A3 3 0 0 1 3 14v-1a4 4 0 0 1 4-4zM8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
}
const Ico = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

function Fact({ icon, label, children }: { icon: string; label: string; children: ReactNode }) {
  return (
    <div className="mr-fact">
      <span className="mr-fact-ico"><Ico d={icon} /></span>
      <div><small>{label}</small><b>{children}</b></div>
    </div>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const toast = useToast()
  return (
    <button type="button" className="icon-btn mini" aria-label={`Copy ${label}`} title={`Copy ${label}`}
      onClick={() => navigator.clipboard?.writeText(text).then(() => toast(`Copied ${label}`)).catch(() => {})}>
      <Ico d={I.copy} size={14} />
    </button>
  )
}

/** One side of the match: title, HOST badge, players. */
function TeamBlock({ title, players, side, m, name, teamId, hidden, onStats }: {
  title: string; players: MatchPlayer[]; side: 1 | 2; m: Match; name: string; teamId: string | null; hidden?: boolean; onStats: (id: string) => void
}) {
  const report = side === 1 ? m.report1 : m.report2
  const won = m.winner_side === side
  const solo = m.team_size === 1 && !teamId
  return (
    <div className={`tb ${won ? 'tb-won' : ''}`}>
      <div className="tb-head">
        <span className="tb-title">{title}</span>
        {side === 1 && <span className="host-badge">Host</span>}
        {won && <span className="badge-win">Winner</span>}
        {report && m.status !== 'completed' && <span className="chip">Reported: {report === 'win' ? 'won' : 'lost'}</span>}
        {!solo && players.length > 0 && <span className="tb-team">{hidden ? <HiddenName /> : teamId ? <Link to={`/team/${teamId}`}>{name}</Link> : name}</span>}
      </div>
      <ul className="tb-players">
        {hidden ? players.map((_, i) => (
          <li key={`h${i}`} className="tb-player">
            <AnonAvatar size={46} />
            <div className="tb-id"><span className="anon-name">{solo ? 'Hidden' : 'Hidden player'}</span><small className="muted">Visible once you accept the match</small></div>
          </li>
        )) : players.map((p) => (
          <li key={p.user_id} className="tb-player">
            <Avatar name={p.username} size={46} avatar={p.avatar} decoration={p.decoration} />
            <div className="tb-id">
              <div className="row gap-sm">
                <Link to={`/u/${p.username}`} className="tb-name"><VipName userId={p.user_id}>{p.username}</VipName></Link>
                <VipTag userId={p.user_id} size="sm" />
                <LiveTag userId={p.user_id} size="sm" />
                <button type="button" className="icon-btn mini" aria-label={`Statistics of ${p.username}`} title="Statistics" onClick={() => onStats(p.user_id)}><Ico d={I.chart} size={14} /></button>
              </div>
              <TitleText look={resolveTitle(p)} size={12} className="tb-ptitle" />
              <div className="tb-epic"><EpicLogo size={11} /><span>{p.epic_name || '—'}</span>{p.epic_name && <CopyButton text={p.epic_name} label="Epic name" />}</div>
              {p.paid_by && p.paid_by !== p.user_id && (
                <small className="covered">covered by {players.find((x) => x.user_id === p.paid_by)?.username ?? 'teammate'}{p.take_win ? ' · takes win' : ''}</small>
              )}
            </div>
          </li>
        ))}
        {Array.from({ length: Math.max(0, m.team_size - players.length) }).map((_, i) => (
          <li key={`s${i}`} className="tb-player slot"><span className="slot-dot" aria-hidden="true" /><span className="muted">{players.length === 0 && i === 0 ? 'Waiting for opponent…' : 'Open slot'}</span></li>
        ))}
      </ul>
    </div>
  )
}

/** Left column, second card: mode rules / general rules. */
function RulesCard({ m }: { m: Match }) {
  const [tab, setTab] = useState<'mode' | 'general'>('mode')
  const list = tab === 'mode' ? rulesFor(m.mode, m.map_code, m.first_to) : GENERAL_RULES
  return (
    <section className="mr-card mr-rules">
      <div className="mr-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'mode'} className={tab === 'mode' ? 'on' : ''} onClick={() => setTab('mode')}>{m.mode} rules</button>
        <button role="tab" aria-selected={tab === 'general'} className={tab === 'general' ? 'on' : ''} onClick={() => setTab('general')}>General rules</button>
      </div>
      <div className="mr-rules-body">
        <h4>Map code</h4>
        <div className="map-pill"><code>{m.map_code || '—'}</code>{m.map_code && <CopyButton text={m.map_code} label="map code" />}</div>
        <h4>Rules</h4>
        <ul>{list.map((r) => <li key={r}>{r}</li>)}</ul>
        {m.notes && <><h4>Extra rules from the host</h4><p className="mr-notes">{m.notes}</p></>}
        {tab === 'general' && <Link to="/rules" className="link small">Read all rules & FAQ</Link>}
      </div>
    </section>
  )
}

function Chat({ matchId }: { matchId: string }) {
  const { me } = useAuth()
  const { data, reload } = useLive(() => api.listMessages(matchId), [matchId], [])
  // safety net: refetch every 4s while the chat is open and the tab is visible, in case a live update is missed
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') reload() }, 4000)
    const onShow = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onShow)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onShow) }
  }, [reload])
  const { data: owned } = useLive(() => api.myItems(), [me?.id], [] as string[])
  const [text, setText] = useState('')
  const [picker, setPicker] = useState(false)
  const { busy, run } = useAction()
  const end = useRef<HTMLDivElement>(null)
  const pickRef = useRef<HTMLDivElement>(null)
  const scrollDown = () => { end.current?.scrollIntoView({ block: 'nearest' }) }
  useEffect(() => { scrollDown() }, [data.length])
  useEffect(() => {
    if (!picker) return
    const close = (e: MouseEvent) => { if (pickRef.current && !pickRef.current.contains(e.target as Node)) setPicker(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicker(false) }
    document.addEventListener('mousedown', close); window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc) }
  }, [picker])
  const mine = STICKERS.filter((x) => owned.includes(x.id))
  const send = async (e: FormEvent) => {
    e.preventDefault()
    const t = text
    setText('')
    await run(() => api.sendMessage(matchId, t))
  }
  const sendSticker = async (id: string) => {
    if (await run(() => api.sendSticker(matchId, id))) setPicker(false)
  }
  return (
    <section className="mr-card chat">
      <h3>Match chat</h3>
      <div className="chat-log" aria-live="polite">
        {data.map((msg) => {
          const st = stickerById(msg.sticker)
          return (
            <div key={msg.id} className={`msg ${msg.user_id ? '' : 'sys'} ${st ? 'msg-sticker' : ''}`}>
              {msg.tag === 'owner' && <span className="chip-tag tag-owner">OWNER</span>}
              {msg.tag === 'mod' && <span className="chip-tag tag-mod">MOD</span>}
              {msg.user_id && <VipTag userId={msg.user_id} size="sm" />}
              {msg.user_id && <LiveTag userId={msg.user_id} size="sm" />}
              {msg.user_id ? <b><VipName userId={msg.user_id}>{msg.username}</VipName></b> : <b className="accent">SYSTEM</b>} {!st && <span>{msg.sticker ? <i className="muted">sticker</i> : msg.body}</span>} <small className="muted">{ago(msg.created_at)}</small>
              {st && <div className="msg-sticker-art" onLoad={scrollDown}><StickerArt item={st} size={88} /></div>}
            </div>
          )
        })}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="chat-form">
        <div className="sticker-pick" ref={pickRef}>
          <button type="button" className={`icon-btn sticker-toggle ${picker ? 'on' : ''}`} aria-label="Stickers" aria-expanded={picker} title="Stickers" onClick={() => setPicker(!picker)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15.5 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7l8-8V6a3 3 0 0 0-3-3h-2.5zM13 21v-5a3 3 0 0 1 3-3h5" /><path d="M8.5 10h.01M14.5 10h.01M8.5 14.5c1 .9 2.2 1.3 3.5 1.2" /></svg>
          </button>
          {picker && (
            <div className="sticker-pop" role="dialog" aria-label="Your stickers">
              <div className="sticker-pop-head"><b>Your stickers</b><Link to="/shop?tab=stickers" className="link small">Get more</Link></div>
              {mine.length ? (
                <div className="sticker-pop-grid">
                  {mine.map((x) => (
                    <button key={x.id} type="button" className="sticker-pop-item" disabled={busy} onClick={() => sendSticker(x.id)} title={`Send ${x.name}`} aria-label={`Send ${x.name} sticker`}>
                      <StickerArt item={x} size={56} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="muted small sticker-pop-empty">No stickers yet. Buy them in the <Link to="/shop?tab=stickers" className="link">Shop → Stickers</Link>: static <Tok v={20} size={12} />, animated <Tok v={40} size={12} />.</p>
              )}
            </div>
          )}
        </div>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Share lobby code, ask questions…" maxLength={500} aria-label="Message" />
        <button className="btn btn-primary" disabled={!text.trim()}>Send</button>
      </form>
    </section>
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
  const [statsFor, setStatsFor] = useState<string | null>(null)
  // refresh everyone's Epic name when the room opens (live matches only; the server throttles it)
  const epicSynced = useRef('')
  useEffect(() => {
    if (!m || !me?.epic_account_id || m.status === 'completed' || m.status === 'cancelled' || epicSynced.current === m.id) return
    epicSynced.current = m.id
    syncEpicQuietly(m.players.map((p) => p.user_id))
  }, [m?.id, m?.status, me?.epic_account_id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !m) return <div className="loading">Loading match…</div>
  if (!m) return <Empty title="Match not found"><Link to="/matches" className="btn btn-primary">Back to matches</Link></Empty>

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

  // who's who: your side first, like "my team" vs "opponent team"
  const solo = m.team_size === 1
  const firstSide: 1 | 2 = mySide === 2 ? 2 : 1
  const otherSide: 1 | 2 = firstSide === 1 ? 2 : 1
  const titleFor = (s: 1 | 2) => mySide
    ? (s === mySide ? (solo ? 'You' : 'My team') : (solo ? 'Opponent' : 'Opponent team')) + ` · Side ${s}`
    : (s === 1 ? 'Host' : 'Challenger') + ` · Side ${s}`
  const blockFor = (s: 1 | 2) => (
    <TeamBlock title={titleFor(s)} players={s === 1 ? side1 : side2} side={s} m={m}
      name={s === 1 ? m.team1_name : m.team2_name} teamId={s === 1 ? m.team1_id : m.team2_id}
      hidden={s === 1 && hideHost} onStats={setStatsFor} />
  )
  const hostLabel = hideHost ? 'Hidden' : mySide === 1 ? 'You' : mySide === 2 ? 'Opponent' : (side1[0]?.username || m.team1_name || '—')

  return (
    <div className="mroom">
      {/* LEFT: mode, details, rules */}
      <aside className="mr-left">
        <section className="mr-card mr-mode">
          <div className="mr-mode-head">
            <div>
              <span className="mr-size">{sizeLabel(m.team_size)}</span>
              <h1>{m.mode}</h1>
            </div>
            <ModeArt mode={m.mode} size={84} />
          </div>
          <div className="mr-facts">
            <Fact icon={I.globe} label="Region">{m.region}</Fact>
            <Fact icon={I.home} label="Host">{hostLabel}</Fact>
            <Fact icon={I.flag} label="First to"><FirstTo n={m.first_to} label={false} /></Fact>
            <Fact icon={I.pad} label="Platform">{m.platform}</Fact>
          </div>
          <div className="mr-money">
            <div><small>Entry / player</small><b>{m.entry_fee ? <Tok v={m.entry_fee} /> : 'FREE'}</b></div>
            <div><small>Prize / winner</small><b className="cash">{m.entry_fee ? <Tok v={prize} /> : 'XP'}</b></div>
          </div>
        </section>
        <RulesCard m={m} />
      </aside>

      {/* CENTER: actions and players */}
      <main className="mr-center">
        <section className="mr-card actions">
          <div className="mr-status"><span className={`status status-${m.status}`}>{statusLabel[m.status]}</span><small className="muted">Created {ago(m.created_at)}</small></div>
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
                  <p>Accept this match? You pay <b><Tok v={m.entry_fee * (1 + joinCov.covers.length)} /></b>{joinCov.covers.length ? ` (your entry + ${joinCov.covers.length} covered)` : ''}{m.team_size > 1 && roster.length - 1 - joinCov.covers.length > 0 ? '; teammates you do not cover pay their own entry' : ''}.</p>
                  <div className="row gap">
                    <button className="btn btn-primary" disabled={busy} onClick={async () => { await run(async () => { await syncEpicQuietly(); await api.joinMatch(m.id, teamId, m.team_size > 1 ? roster : [me.id], joinCov.covers, joinCov.take_win) }, 'Match accepted! Head to the chat.'); setConfirm(null) }}>Confirm & join</button>
                    <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Back</button>
                  </div>
                </div>
              ) : (
                <button className="btn btn-primary btn-lg" onClick={() => setConfirm('join')}>Accept match · {m.entry_fee ? <Tok v={m.entry_fee} /> : 'Free'}</button>
              )}
            </>
          ) : <LoginButton next={`/match/${m.id}`} className="btn btn-primary btn-lg">Accept match · <Tok v={m.entry_fee} /></LoginButton>
        )}
        {m.status === 'in_progress' && mine && (
          <>
            <ol className="howto">
              <li><b>{m.team1_name}</b> (host) opens map <b>{m.map_code}</b> in a private match and shares the lobby in the chat.</li>
              <li>Add opponents using their Epic names above. Play first to {m.first_to}: you must win by 2 rounds.</li>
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
        {m.status === 'completed' && <p className="win-text">🏆 {m.winner_side === 1 ? m.team1_name : m.team2_name} won{m.entry_fee ? <> · <Tok v={prize} /> per player</> : ''}.</p>}
        {m.status === 'cancelled' && <p className="muted">This match was cancelled. All entries were refunded.</p>}

        {canResolve && (m.status === 'disputed' || m.status === 'in_progress') && (
          <div className="admin-tools">
            <b>Staff:</b>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 1), 'Resolved')}>{m.team1_name} wins</button>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 2), 'Resolved')}>{m.team2_name} wins</button>
            <button className="chip-btn" disabled={busy} onClick={() => run(() => api.adminResolve(m.id, 'refund'), 'Refunded')}>Refund all</button>
          </div>
        )}
        </section>

        <section className="mr-card mr-teams">
          {blockFor(firstSide)}
          <div className="mr-vs" aria-hidden="true"><span>VS</span></div>
          {blockFor(otherSide)}
        </section>

        {m.status === 'in_progress' && mine && m.map_code && (
          <p className="mr-maprule"><b>Map rule:</b> play every round on <code>{m.map_code}</code>. Rounds played on any other map don't count.</p>
        )}
      </main>

      {/* RIGHT: chat */}
      <aside className="mr-right">
        {(mine || isAdmin) ? <Chat matchId={m.id} /> : (
          <section className="mr-card chat-locked">
            <Ico d={I.lock} size={22} />
            <b>Match chat</b>
            <p className="muted small">The chat opens for the players once the match is accepted.</p>
          </section>
        )}
      </aside>

      {statsFor && <PlayerCard userId={statsFor} onClose={() => setStatsFor(null)} />}
    </div>
  )
}
