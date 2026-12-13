import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Logo } from '../components'
import { DEMO_MODE, REGIONS } from '../config'
import { errMsg, useAuth, useToast } from '../lib'
import type { Me } from '../types'
import { Select, opts } from '../ui/Select'
import { saveNext, takeNext } from '../loginModal'
import { EpicButton, EpicLogo } from '../epic'

function useNext() {
  const [sp] = useSearchParams()
  const n = sp.get('next')
  return n && n.startsWith('/') ? n : '/matches'
}

/** Accounts created via Discord start with an auto username (player_xxxxxxxx) and no Epic name. */
export const needsOnboarding = (me: Me | null) => !!me && /^player_[0-9a-f]{8}$/.test(me.username)

function DiscordButton({ label = 'Continue with Discord', divider = true }: { label?: string; divider?: boolean }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  if (DEMO_MODE) return null
  const go = async () => {
    setBusy(true)
    const n = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('next')
    if (n && n.startsWith('/')) saveNext(n)
    try { await api.loginWithDiscord() } catch (e) { toast(errMsg(e), 'err'); setBusy(false) }
  }
  return (
    <>
      <button type="button" className="btn btn-block discord-btn" onClick={go} disabled={busy}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.84a.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.92 1.53.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.06a19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.29 1.23-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z" />
        </svg>
        {busy ? 'Opening Discord…' : label}
      </button>
      {divider && <div className="divider"><span>or with email</span></div>}
    </>
  )
}

/** Enter the 6-digit code we emailed (Supabase signup confirmation). */
function CodeStep({ email, sendOnMount, onBack }: { email: string; sendOnMount?: boolean; onBack: () => void }) {
  const nav = useNavigate()
  const toast = useToast()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const resend = async () => {
    setError('')
    try { await api.resendEmailCode(email); toast('New code sent.'); setCooldown(60) } catch (e) { setError(errMsg(e)) }
  }
  useEffect(() => { if (sendOnMount) resend() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await api.verifyEmailCode(email, code); toast('Email verified. Welcome!'); nav('/matches') } catch (err) { setError(errMsg(err)) } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Verify your email</h1>
      <p className="muted">We sent a code to <b>{email}</b>. Enter it below (check spam too).</p>
      <form onSubmit={submit} className="form">
        <label>Verification code
          <input className="otp" value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
            inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required minLength={6} autoFocus />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || code.length < 6}>{busy ? 'Verifying…' : 'Verify'}</button>
      </form>
      <p className="muted center small">
        No code? <button className="linklike" onClick={resend} disabled={cooldown > 0}>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}</button>
        {' · '}<button className="linklike" onClick={onBack}>Change email</button>
      </p>
    </div>
  )
}

/** Live site: accounts are Discord-only. (Email stays in demo mode and behind #/login?email=1 for staff.) */
function DiscordOnly({ title, label }: { title: string; label: string }) {
  return (
    <div className="auth-card discord-only">
      <Logo />
      <h1>{title}</h1>
      <p className="muted">ClutchVS uses your <b>Discord</b> account to log in. New here? Your account is created automatically — then you pick a username.</p>
      <DiscordButton label={label} divider={false} />
      <p className="muted small center">18+ only. By continuing you accept the <Link to="/rules" className="link">rules & terms</Link>.</p>
    </div>
  )
}

export function Login() {
  const { me } = useAuth()
  const next = useNext()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState(false)
  const [sp] = useSearchParams()
  if (me) return <Navigate to={needsOnboarding(me) ? '/welcome' : next} replace />
  if (!DEMO_MODE && sp.get('email') !== '1') return <DiscordOnly title="Log in" label="Log in with Discord" />
  if (verify) return <CodeStep email={email} sendOnMount onBack={() => setVerify(false)} />
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await api.login(email, password); nav(next) } catch (err) {
      const m = errMsg(err)
      if (m === 'CHECK_EMAIL') setVerify(true); else setError(m)
    } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Log in</h1>
      <DiscordButton />
      <form onSubmit={submit} className="form">
        <label>Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <p className="muted center">No account? <Link to="/register" className="link">Sign up</Link></p>
    </div>
  )
}

export function Register() {
  const { me } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ username: '', email: '', password: '', epic_name: '', region: 'EU' })
  const [age, setAge] = useState(false)
  const [error, setError] = useState('')
  const [checkEmail, setCheckEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  if (me) return <Navigate to={needsOnboarding(me) ? '/welcome' : '/matches'} replace />
  if (!DEMO_MODE) return <DiscordOnly title="Create account" label="Sign up with Discord" />
  if (checkEmail) return <CodeStep email={f.email} onBack={() => setCheckEmail(false)} />
  // functional update so browser autofill (several fields at once) doesn't drop values
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { const v = e.target.value; setF((prev) => ({ ...prev, [k]: v })) }
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('')
    if (!age) { setError('You must confirm you are 18+ and accept the rules.'); return }
    setBusy(true)
    try { await api.register(f); nav('/matches') } catch (err) {
      const m = errMsg(err)
      if (m === 'CHECK_EMAIL') setCheckEmail(true); else setError(m)
    } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Create account</h1>
      {DEMO_MODE && <p className="notice">Demo: you get 25 free test tokens to try matches.</p>}
      <DiscordButton />
      <form onSubmit={submit} className="form">
        <label>Username<input value={f.username} onChange={set('username')} autoComplete="username" required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title="Letters, numbers and _" /></label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></label>
        <label>Password<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" required minLength={8} /><small className="muted">At least 8 characters.</small></label>
        <label>Epic Games username<input value={f.epic_name} onChange={set('epic_name')} required maxLength={32} /><small className="muted">Opponents use it to add you in Fortnite.</small></label>
        <label>Region
          <Select ariaLabel="Region" value={f.region} onChange={(v) => setF((p) => ({ ...p, region: v }))} options={opts(REGIONS)} />
        </label>
        <label className="check"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older and accept the <Link to="/rules" className="link">rules & terms</Link>.</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      <p className="muted center">Already registered? <Link to="/login" className="link">Log in</Link></p>
    </div>
  )
}

/** First login with Discord: choose username + Epic name, accept 18+. */
export function Welcome() {
  const { me, ready, refresh } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ username: '', region: 'EU' })
  const [age, setAge] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [epicStep, setEpicStep] = useState(false)
  if (!ready) return <div className="loading">Loading…</div>
  if (!me) return <Navigate to="/login" replace />
  if (epicStep) {
    // step 3: link Epic Games right away (can be done later from the Dashboard)
    if (me.epic_account_id) return <Navigate to={takeNext() || '/matches'} replace />
    return (
      <div className="auth-card">
        <span className="epic-step-logo"><EpicLogo size={34} /></span>
        <h1>Link Epic Games</h1>
        <p className="muted">Last step: link your Epic Games account. Your Fortnite name is taken from Epic and kept in sync — you need it to create or join matches.</p>
        <EpicButton />
        <button className="linklike later" onClick={() => nav(takeNext() || '/matches')}>I'll do it later</button>
      </div>
    )
  }
  if (!needsOnboarding(me)) return <Navigate to="/matches" replace />
  const autoName = /^player_[0-9a-f]{8}$/.test(me.username)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('')
    if (!age) { setError('You must confirm you are 18+ and accept the rules.'); return }
    setBusy(true)
    try { await api.completeProfile(autoName ? f.username : '', '', f.region); setEpicStep(true); refresh() } catch (err) { setError(errMsg(err)) } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Finish your profile</h1>
      <p className="muted">One last step before your first match.</p>
      <form onSubmit={submit} className="form">
        {autoName && <label>Username<input value={f.username} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, username: v })) }} required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title="Letters, numbers and _" /><small className="muted">Shown to other players. Can't be changed later.</small></label>}
        <p className="muted small">Next: link your Epic Games account in your Dashboard — your Fortnite name is synced from Epic.</p>
        <label>Region<Select ariaLabel="Region" value={f.region} onChange={(v) => setF((p) => ({ ...p, region: v }))} options={opts(REGIONS)} /></label>
        <label className="check"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older and accept the <Link to="/rules" className="link">rules & terms</Link>.</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Start playing'}</button>
      </form>
    </div>
  )
}
