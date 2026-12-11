import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from './api'
import { Logo } from './components'
import { DEMO_MODE } from './config'
import { errMsg, useToast } from './lib'

/* Where to send the player after login (+ username + Epic) — survives the Discord/Epic redirects. */
const NEXT_KEY = 'clutchvs_next'
export const saveNext = (path: string) => { try { sessionStorage.setItem(NEXT_KEY, path) } catch { /* ignore */ } }
export const peekNext = () => { try { return sessionStorage.getItem(NEXT_KEY) } catch { return null } }
export const takeNext = () => { const n = peekNext(); try { sessionStorage.removeItem(NEXT_KEY) } catch { /* ignore */ } return n }

export const DiscordIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.84a.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.92 1.53.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.06a19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.29 1.23-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z" />
  </svg>
)

interface Ctx { openLogin: (next?: string) => void }
const LoginCtx = createContext<Ctx>({ openLogin: () => {} })
export const useLogin = () => useContext(LoginCtx)

/** Button that opens the login popup (and remembers where to come back). */
export function LoginButton({ children, next, className = 'btn btn-primary' }: { children: ReactNode; next?: string; className?: string }) {
  const { openLogin } = useLogin()
  return <button type="button" className={className} onClick={() => openLogin(next)}>{children}</button>
}

export function LoginModalProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [openPath, setOpenPath] = useState('')
  const loc = useLocation()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const openLogin = useCallback((next?: string) => { saveNext(next ?? loc.pathname + loc.search); setOpenPath(loc.pathname); setOpen(true) }, [loc.pathname, loc.search])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])
  useEffect(() => { if (open && openPath && openPath !== loc.pathname) setOpen(false) }, [loc.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  const discord = async () => {
    setBusy(true)
    try { await api.loginWithDiscord() } catch (e) { toast(errMsg(e), 'err'); setBusy(false) }
  }
  return (
    <LoginCtx.Provider value={{ openLogin }}>
      {children}
      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div className="modal login-modal" role="dialog" aria-modal="true" aria-label="Log in" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn login-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            <Logo />
            <h2>Log in to continue</h2>
            <ol className="login-steps">
              <li><DiscordIcon size={16} /><span><b>Log in with Discord</b> — no password to remember</span></li>
              <li><span className="step-n">2</span><span><b>Pick your username</b></span></li>
              <li><span className="step-n">3</span><span><b>Link Epic Games</b> — your Fortnite name is synced</span></li>
            </ol>
            {DEMO_MODE ? (
              <div className="row gap wrap-row">
                <Link to="/login" className="btn btn-primary">Log in (demo)</Link>
                <Link to="/register" className="btn btn-ghost">Create demo account</Link>
              </div>
            ) : (
              <button className="btn btn-block discord-btn btn-lg" onClick={discord} disabled={busy}>
                <DiscordIcon />{busy ? 'Opening Discord…' : 'Continue with Discord'}
              </button>
            )}
            <p className="muted small center">18+ only. By continuing you accept the <Link to="/terms" className="link">terms</Link> and <Link to="/privacy" className="link">privacy policy</Link>.</p>
          </div>
        </div>
      )}
    </LoginCtx.Provider>
  )
}
