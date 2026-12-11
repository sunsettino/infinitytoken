import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { Logo } from '../components'
import { DEMO_MODE, REGIONS } from '../config'
import { errMsg, useAuth } from '../lib'

function useNext() {
  const [sp] = useSearchParams()
  const n = sp.get('next')
  return n && n.startsWith('/') ? n : '/matches'
}

export function Login() {
  const { me } = useAuth()
  const next = useNext()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (me) return <Navigate to={next} replace />
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await api.login(email, password); nav(next) } catch (err) { setError(errMsg(err)) } finally { setBusy(false) }
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Log in</h1>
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
  if (me) return <Navigate to="/matches" replace />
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
  if (checkEmail) {
    return (
      <div className="auth-card">
        <Logo /><h1>Check your inbox</h1>
        <p className="muted">We sent a confirmation link to <b>{f.email}</b>. Click it, then log in.</p>
        <Link to="/login" className="btn btn-primary btn-block">Go to login</Link>
      </div>
    )
  }
  return (
    <div className="auth-card">
      <Logo />
      <h1>Create account</h1>
      {DEMO_MODE && <p className="notice">Demo: you get 25.00 fake credits to try matches.</p>}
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
