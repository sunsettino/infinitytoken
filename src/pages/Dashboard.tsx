import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { LiveTag, useLiveStream } from '../live'
import { Avatar } from '../components'
import { DEMO_MODE, EPIC_UNLINK_PRICE, REGIONS } from '../config'
import { EpicButton, EpicLogo, startEpicLink } from '../epic'
import { level, useAction, useAuth, useLive, useToast } from '../lib'
import { Select, opts } from '../ui/Select'
import { TitleText, resolveTitle } from '../shop/title'
import { Locker } from './Shop'
import { Wallet } from './Account'
import { Teams } from './Teams'
import { Tok } from '../token'

type Tab = 'profile' | 'locker' | 'wallet' | 'teams'
const TABS: Tab[] = ['profile', 'locker', 'wallet', 'teams']

const I = {
  user: 'M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14h.01',
  teams: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  shield: 'M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  alert: 'M12 8v5M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  check: 'M5 12l5 5 9-10',
  arrow: 'M9 6l6 6-6 6',
  sync: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
}
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const DiscordIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.8l-.7 1.3a18.3 18.3 0 0 0-5.4 0l-.7-1.3a19.7 19.7 0 0 0-4.9 1.6C.5 9-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-1.9-.9l.4-.3c3.9 1.8 8.2 1.8 12.1 0l.4.3c-.6.4-1.2.7-1.9.9l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" /></svg>
)

const TwitchIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.3 2 3 5.4v13.8h4.7V22h2.6l2.8-2.8h3.8L22 14.1V2zm15.9 11.2-2.9 2.9h-4.7l-2.5 2.5v-2.5H6.2V3.8h14zM16.6 6.7v5.1h-1.8V6.7zm-4.7 0v5.1h-1.8V6.7z" /></svg>
)

const memberSince = (iso: string) => {
  const d = new Date(iso)
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000)
  if (days < 1) return 'Member since today'
  return `Member since ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
}

function CardHead({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="dash-card-head">
      <span className="dash-ico"><Ico d={icon} size={20} /></span>
      <h2>{title}</h2>
      {children && <div className="dash-card-extra">{children}</div>}
    </div>
  )
}

/* ---------------- Profile tab ---------------- */
function ProfileHero({ onLocker }: { onLocker: () => void }) {
  const { me } = useAuth()
  if (!me) return null
  return (
    <section className="dash-card dash-hero">
      <div className="dash-hero-av">
        <Avatar name={me.username} size={120} avatar={me.avatar} decoration={me.decoration} />
        <button type="button" className="dash-av-edit" onClick={onLocker} aria-label="Change avatar in your Locker" title="Change avatar"><Ico d={I.pen} size={16} /></button>
      </div>
      <div className="dash-hero-id">
        <h1>{me.username}</h1>
        <TitleText look={resolveTitle(me)} size={14} className="dash-title" />
        <p className="muted dash-since"><Ico d={I.cal} size={15} /> {memberSince(me.created_at)} · Level {level(me.xp)}</p>
      </div>
      <Link to={`/u/${me.username}`} className="btn btn-ghost dash-hero-btn">View public profile</Link>
    </section>
  )
}

function AccountInfo() {
  const { me } = useAuth()
  const [region, setRegion] = useState(me?.region ?? 'EU')
  const [epicName, setEpicName] = useState(me?.epic_name ?? '')
  const { busy, run } = useAction()
  useEffect(() => { if (me) { setRegion(me.region); setEpicName(me.epic_name) } }, [me?.region, me?.epic_name]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!me) return null
  const dirty = region !== me.region || (DEMO_MODE && epicName !== me.epic_name)
  return (
    <section className="dash-card">
      <CardHead icon={I.user} title="Account information" />
      <div className="dash-rows">
        <div className="dash-row">
          <div><small>Username</small><b>{me.username}</b></div>
          <span className="muted small">Chosen at signup</span>
        </div>
        <div className="dash-row">
          <div className="dash-row-main"><small>Email</small><b className="dash-email">{me.email || '—'}</b></div>
          {me.email && <span className="dash-ok" title="Verified"><Ico d={I.check} size={14} /></span>}
        </div>
        <div className="dash-row">
          <div className="dash-row-main"><small>Epic Games name</small>
            {DEMO_MODE
              ? <input className="dash-input" value={epicName} onChange={(e) => setEpicName(e.target.value)} maxLength={32} aria-label="Epic Games name" />
              : <b>{me.epic_account_id ? me.epic_name : <span className="muted">Not linked</span>}</b>}
          </div>
          <span className="muted small">{DEMO_MODE ? 'Demo: typed by hand' : 'Synced from Epic'}</span>
        </div>
        <div className="dash-row">
          <div className="dash-row-main"><small>Region</small>
            <Select ariaLabel="Region" value={region} onChange={setRegion} options={opts(REGIONS)} />
          </div>
          <button className="btn btn-primary btn-sm" disabled={busy || !dirty}
            onClick={() => run(() => api.updateProfile({ epic_name: DEMO_MODE ? epicName : me.epic_name, region }), 'Saved')}>Save</button>
        </div>
      </div>
    </section>
  )
}

function Security() {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState('')
  const { busy, run } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.length < 8) return setError('At least 8 characters.')
    if (pw !== pw2) return setError('The two passwords don\'t match.')
    setError('')
    if (await run(() => api.changePassword(pw), 'Password updated')) { setOpen(false); setPw(''); setPw2('') }
  }
  return (
    <section className="dash-card">
      <CardHead icon={I.shield} title="Security" />
      <div className="dash-rows">
        <div className="dash-tip">
          <Ico d={I.lock} size={18} />
          <div><b>Keep your account safe</b><p className="muted small">Use a strong password and never share it, or your Discord login, with anyone.</p></div>
        </div>
        {!open ? (
          <div className="dash-row">
            <div><small>Password</small><b className="dash-dots">••••••••••</b></div>
            <button className="linklike dash-link" onClick={() => setOpen(true)}>Change password <Ico d={I.arrow} size={14} /></button>
          </div>
        ) : (
          <form className="dash-row dash-pw" onSubmit={submit}>
            <label><small>New password</small><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} required /></label>
            <label><small>Repeat password</small><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} minLength={8} required /></label>
            {error && <p className="form-error">{error}</p>}
            <div className="row gap-sm">
              <button className="btn btn-primary btn-sm" disabled={busy}>Save password</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setOpen(false); setError('') }}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}

function UnlinkEpicModal({ name, onClose }: { name: string; onClose: () => void }) {
  const { me, refresh } = useAuth()
  const { busy, run } = useAction()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const poor = (me?.balance ?? 0) < EPIC_UNLINK_PRICE
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unlink-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2 id="unlink-title">Unlink Epic Games?</h2><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>
        <p>You're about to unlink <b>{name}</b>. It costs <b className="cash"><Tok v={EPIC_UNLINK_PRICE} /></b>, taken from your balance, and can't be refunded.</p>
        <ul className="muted small dash-list">
          <li>You can't play matches until you link an Epic account again.</li>
          <li>Not possible while you're in an open or live match.</li>
          <li>Name out of date? Use <b>Resync</b> instead: it's free.</li>
        </ul>
        {poor && <p className="form-error">Your balance is <Tok v={me?.balance ?? 0} />: add funds in your Wallet first.</p>}
        <div className="row gap-sm end">
          <button className="btn btn-ghost" onClick={onClose}>Keep it</button>
          <button className="btn btn-danger" disabled={busy || poor}
            onClick={async () => { if (await run(() => api.unlinkEpic(), 'Epic Games unlinked')) { refresh(); onClose() } }}>
            Unlink · <Tok v={EPIC_UNLINK_PRICE} />
          </button>
        </div>
      </div>
    </div>
  )
}

function LinkedAccounts() {
  const { me, refresh } = useAuth()
  const toast = useToast()
  const { data: providers, loading } = useLive(() => api.linkedProviders(), [me?.id], [] as string[])
  const { data: server } = useLive(() => (me ? api.discordStatus() : Promise.resolve(null)), [me?.id], null as { in_guild: boolean } | null)
  const inServer = !!server?.in_guild
  const { busy, run } = useAction()
  const [unlink, setUnlink] = useState(false)
  if (!me) return null
  const discord = providers.includes('discord')
  const twitch = providers.includes('twitch')
  const live = useLiveStream(me?.id)
  const epicLinked = DEMO_MODE ? !!me.epic_name : !!me.epic_account_id
  const resync = async () => {
    if (DEMO_MODE) return toast('Epic sync works only on the live site.', 'err')
    await run(async () => {
      const r = await api.syncEpic()
      if (r.relink) { startEpicLink(); return }
      refresh()
      toast('Epic Games name is up to date')
    })
  }
  return (
    <section className="dash-card">
      <CardHead icon={I.link} title="Linked accounts" />
      {epicLinked && (
        <div className="dash-notice">
          <span className="dash-notice-ico"><Ico d={I.alert} size={18} /></span>
          <div><b>Epic name out of date?</b><p className="small">Click <b>Resync Epic Games</b> below to update your name on ClutchVS. It's free.</p></div>
        </div>
      )}
      <div className="dash-links">
        <div className="dash-link-row">
          <span className="dash-brand dash-epic"><EpicLogo size={22} /></span>
          <div className="grow"><b>Epic Games</b><small className="muted">{epicLinked ? me.epic_name : 'Required to play matches'}</small></div>
          {epicLinked ? (
            <div className="row gap-sm wrap-row end">
              <button className="btn btn-outline btn-sm" disabled={busy} onClick={resync}><Ico d={I.sync} size={15} /> Resync Epic Games</button>
              <button className="btn btn-outline btn-sm" onClick={() => setUnlink(true)}>Unlink · <Tok v={EPIC_UNLINK_PRICE} /></button>
            </div>
          ) : <EpicButton />}
        </div>
        <div className="dash-link-row">
          <span className="dash-brand dash-discord"><DiscordIcon /></span>
          <div className="grow"><b>Discord</b><small className="muted">{!discord ? 'Link it so you never lose access, and join the ClutchVS server'
            : inServer ? `Linked · You're in the ClutchVS server${epicLinked ? ' with your Epic name' : ''}`
            : 'Linked: you can log in with Discord. Join the server to get your Verified role'}</small></div>
          {loading ? null : discord
            ? <div className="row gap-sm wrap-row end">
                <span className="owned-chip">Linked</span>
                {inServer ? <span className="owned-chip">In server</span>
                  : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.joinDiscordServer())}>Join server</button>}
              </div>
            : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api.linkDiscord())}>Link Discord</button>}
        </div>
        <div className="dash-link-row">
          <span className="dash-brand dash-twitch"><TwitchIcon /></span>
          <div className="grow"><b>Twitch {live && <LiveTag userId={me.id} size="sm" />}</b><small className="muted">{twitch
            ? live ? `You're live: the LIVE tag shows next to your name` : 'Linked: when you go live, a LIVE tag shows next to your name'
            : 'Streamer? Link it and a LIVE tag shows next to your name while you stream'}</small></div>
          {loading ? null : twitch
            ? <div className="row gap-sm wrap-row end"><span className="owned-chip">Linked</span><button className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(() => api.unlinkTwitch(), 'Twitch unlinked')}>Unlink</button></div>
            : <button className="btn btn-twitch btn-sm" disabled={busy} onClick={() => run(() => api.linkTwitch())}>Link Twitch</button>}
        </div>
      </div>
      <p className="muted small dash-foot">Changing Epic account: unlink the current one (<Tok v={EPIC_UNLINK_PRICE} />), then link the new one. Re-linking the same account is always free.</p>
      {unlink && <UnlinkEpicModal name={me.epic_name || 'your Epic account'} onClose={() => setUnlink(false)} />}
    </section>
  )
}

function DemoTools() {
  const { me } = useAuth()
  const { busy, run } = useAction()
  if (!api.isDemo || !me) return null
  return (
    <section className="dash-card">
      <h3>Demo tools</h3>
      <p className="muted small">Only in demo mode. On the real site admins are set in the database.</p>
      <div className="row gap wrap-row">
        {me.role !== 'owner' && <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.demoMakeOwner!(), 'You are now owner (demo)')}>Make me owner</button>}
        {api.demoSetLive && <DemoLiveButton />}
        <button className="btn btn-danger" disabled={busy} onClick={() => { if (confirm('Delete all demo data in this browser?')) run(() => api.demoReset!(), 'Demo data reset') }}>Reset demo data</button>
      </div>
    </section>
  )
}

function DemoLiveButton() {
  const { me } = useAuth()
  const { busy, run } = useAction()
  const live = useLiveStream(me?.id)
  return <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.demoSetLive!(!live), live ? 'Stream ended (demo)' : 'You are live (demo): look for the LIVE tag')}>{live ? 'End stream' : 'Go live on Twitch'}</button>
}

/* ---------------- page ---------------- */
export default function Dashboard() {
  const { me } = useAuth()
  const [sp, setSp] = useSearchParams()
  const tab: Tab = TABS.find((t) => t === sp.get('tab')) ?? 'profile'
  const setTab = (t: Tab) => { const n = new URLSearchParams(sp); if (t === 'profile') n.delete('tab'); else n.set('tab', t); setSp(n, { replace: true }); window.scrollTo({ top: 0 }) }
  if (!me) return null
  const NavBtn = ({ t, icon, label }: { t: Tab; icon: string; label: string }) => (
    <button className={`dash-nav-item ${tab === t ? 'on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}><Ico d={icon} /> {label}</button>
  )
  return (
    <div className="dash">
      <aside className="dash-side">
        <div className="dash-me">
          <b className="dash-me-name" title={me.username}>{me.username}</b>
          <span className="cash"><Tok v={me.balance} /></span>
        </div>
        <nav className="dash-nav" aria-label="Dashboard">
          <NavBtn t="profile" icon={I.user} label="Profile" />
          <NavBtn t="locker" icon={I.box} label="Locker" />
          <NavBtn t="wallet" icon={I.wallet} label="Wallet" />
          <NavBtn t="teams" icon={I.teams} label="Teams" />
          <Link className="dash-nav-item" to={`/u/${me.username}`}><Ico d={I.history} /> Match history</Link>
        </nav>
      </aside>

      <div className="dash-main">
        {tab === 'wallet' ? <Wallet /> : tab === 'teams' ? <Teams /> : tab === 'profile' ? (
          <>
            <div className="dash-head"><h1>Profile</h1><p className="muted">Manage your account details and linked services.</p></div>
            <ProfileHero onLocker={() => setTab('locker')} />
            <div className="dash-two">
              <AccountInfo />
              <Security />
            </div>
            <LinkedAccounts />
            <DemoTools />
          </>
        ) : (
          <>
            <div className="dash-head"><h1>Locker</h1><p className="muted">Your avatars, titles and decorations. Pick what to equip.</p></div>
            <Locker />
          </>
        )}
      </div>
    </div>
  )
}
