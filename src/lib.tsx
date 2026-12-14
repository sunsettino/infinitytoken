import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from './api'
import { ICONS } from './notify'
import type { Me } from './types'

export const prizeFor = (entry: number, size: number, fee: number) => Math.floor((entry * size * 2 - Math.round(entry * size * 2 * fee)) / size)
export const ago = (iso: string) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
export const level = (xp: number) => Math.floor(Math.sqrt(xp / 50)) + 1
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Fetch data and refetch automatically whenever the backend reports a change. */
export function useLive<T>(fetcher: () => Promise<T>, deps: unknown[], initial: T) {
  const [data, setData] = useState<T>(initial)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef(fetcher)
  ref.current = fetcher
  const load = useCallback(() => {
    ref.current().then((d) => { setData(d); setError(null) }).catch((e) => setError(errMsg(e))).finally(() => setLoading(false))
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); load(); return api.subscribe(load) }, deps)
  return { data, loading, error, reload: load }
}

// ---------- auth ----------
interface AuthCtx { me: Me | null; ready: boolean; refresh: () => void }
const AuthContext = createContext<AuthCtx>({ me: null, ready: false, refresh: () => {} })
export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [ready, setReady] = useState(false)
  const refresh = useCallback(() => { api.me().then(setMe).catch(() => setMe(null)).finally(() => setReady(true)) }, [])
  useEffect(() => { refresh(); return api.subscribe(refresh) }, [refresh])
  return <AuthContext.Provider value={{ me, ready, refresh }}>{children}</AuthContext.Provider>
}
export const useAuth = () => useContext(AuthContext)

// ---------- toasts ----------
export type ToastKind = 'ok' | 'err' | 'info'
export interface ToastOpts { title?: string; icon?: ReactNode; color?: string; link?: string; /** 0 = sticky */ ms?: number }
interface Toast extends ToastOpts { id: number; text: string; kind: ToastKind; ms: number }
type Push = (text: string, kind?: ToastKind, opts?: ToastOpts) => void
const ToastContext = createContext<Push>(() => {})
const TOAST_LOOK: Record<ToastKind, { icon: ReactNode; color: string }> = {
  ok: { icon: ICONS.check, color: '#c6ff3d' },
  err: { icon: ICONS.alert, color: '#ff4d6a' },
  info: { icon: ICONS.bell, color: '#7c5cff' },
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nav = useNavigate()
  const close = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const push = useCallback<Push>((text, kind = 'ok', opts = {}) => {
    const id = Date.now() + Math.random()
    const ms = opts.ms ?? (kind === 'err' ? 6000 : kind === 'info' ? 7000 : 3500)
    setToasts((t) => [...t.slice(-3), { id, text, kind, ms, ...opts }]) // max 4 on screen
    if (ms > 0) setTimeout(() => close(id), ms) // ms 0 = stays until closed (important alerts)
  }, [close])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const look = TOAST_LOOK[t.kind]
          const color = t.color ?? look.color
          const open = t.link ? () => { close(t.id); nav(t.link!) } : undefined
          return (
            <div key={t.id} className={`toast toast-${t.kind} ${open ? 'clickable' : ''} ${t.ms > 0 ? '' : 'sticky'}`} style={{ ['--kc' as string]: color, ['--ms' as string]: `${t.ms}ms` }}
              onClick={open} onKeyDown={open && ((e) => { if (e.key === 'Enter') open() })} role={open ? 'link' : undefined} tabIndex={open ? 0 : undefined}>
              <span className="kind-icon" style={{ width: 32, height: 32 }}>{t.icon ?? look.icon}</span>
              <div className="toast-body">
                {t.title && <b>{t.title}</b>}
                <span>{t.text}</span>
              </div>
              <button className="toast-x" aria-label="Dismiss" onClick={(e) => { e.stopPropagation(); close(t.id) }}>×</button>
              {t.ms > 0 && <i className="toast-bar" aria-hidden="true" />}
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
export const useToast = () => useContext(ToastContext)

/** Wrap an async action: shows error toast, optional success toast, tracks busy state. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try { await fn(); if (ok) toast(ok); return true } catch (e) { toast(errMsg(e), 'err'); return false } finally { setBusy(false) }
  }, [toast])
  return { busy, run }
}
