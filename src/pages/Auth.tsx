import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Logo } from '../components'
import { DEMO_MODE, REGIONS } from '../config'
import { errMsg, useAuth, useToast } from '../lib'
import type { Me } from '../types'

function useNext() {
  const [sp] = useSearchParams()
  const n = sp.get('next')
  return n && n.startsWith('/') ? n : '/matches'
}

/** Accounts created via Google start with an auto username (player_xxxxxxxx) and no Epic name. */
export const needsOnboarding = (me: Me | null) => !!me && (/^player_[0-9a-f]{8}$/.test(me.username) || !me.epic_name)

function GoogleButton() {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  if (DEMO_MODE) return null
  const go = async () => {
    setBusy(true)
    try { await api.loginWithGoogle() } catch (e) { toast(errMsg(e), 'err'); setBusy(false) }
  }
  return (
    <>
      <button type="button" className="btn btn-ghost btn-block google-btn" onClick={go} disabled={busy}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      <div className="divider"><span>or with email</span></div>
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

export function Login() {
  const { me } = useAuth()
  const next = useNext()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState(false)
  if (me) return <Navigate to={needsOnboarding(me) ? '/welcome' : next} replace />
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
      <GoogleButton />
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
      {DEMO_MODE && <p className="notice">Demo: you get 25.00 fake credits to try matches.</p>}
      <GoogleButton />
      <form onSubmit={submit} className="form">
        <label>Username<input value={f.username} onChange={set('username')} autoComplete="username" required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title="Letters, numbers and _" /></label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></label>
        <label>Password<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" required minLength={8} /><small className="muted">At least 8 characters.</small></label>
        <label>Epic Games username<input value={f.epic_name} onChange={set('epic_name')} required maxLength={32} /><small className="muted">Opponents use it to add you in Fortnite.</small></label>
        <label>Region
          <select value={f.region} onChange={set('region')}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
        <label className="check"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older and accept the <Link to="/rules" className="link">rules & terms</Link>.</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      <p className="muted center">Already registered? <Link to="/login" className="link">Log in</Link></p>
    </div>
  )
}

/** First login with Google: choose username + Epic name, accept 18+. */
export function Welcome() {
  const { me, ready, refresh } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ username: '', epic_name: '', region: 'EU' })
  const [age, setAge] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!ready) return <div className="loading">Loading…</div>
  if (!me) return <Navigate to="/login" replace />
  if (!needsOnboarding(me)) return <Navigate to="/matches" replace />
  const autoName = /^player_[0-9a-f]{8}$/.test(me.username)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('')
    if (!age) { setError('You must confirm you are 18+ and accept the rules.'); return }
    setBusy(true)
    try { await api.completeProfile(autoName ? f.username : '', f.epic_name, f.region); refresh(); nav('/matches') } catch (err) { setError(errMsg(err)) } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Finish your profile</h1>
      <p className="muted">One last step before your first match.</p>
      <form onSubmit={submit} className="form">
        {autoName && <label>Username<input value={f.username} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, username: v })) }} required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title="Letters, numbers and _" /><small className="muted">Shown to other players. Can't be changed later.</small></label>}
        <label>Epic Games username<input value={f.epic_name} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, epic_name: v })) }} required maxLength={32} /></label>
        <label>Region<select value={f.region} onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, region: v })) }}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} /> I am 18 or older and accept the <Link to="/rules" className="link">rules & terms</Link>.</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Start playing'}</button>
      </form>
    </div>
  )
}
