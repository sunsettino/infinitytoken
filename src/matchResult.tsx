import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { api } from './api'
import { PLATFORM_FEE } from './config'
import { ago, prizeFor, useAction, useLive } from './lib'
import { Tok } from './token'
import { LOSS_REPORT_DELAY_MS, REPORT_CATEGORIES, type Match, type MatchReport, type ReportCategory } from './types'

/* Match room: "Mark match as finished" (result window), Report flag, status banners and the staff panel. */

const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const P = {
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  x: 'M18 6 6 18M6 6l12 12',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** seconds until a loss can be reported (0 = now) */
export function useLossWait(m: Match) {
  const unlockAt = Date.parse(m.accepted_at ?? m.created_at) + LOSS_REPORT_DELAY_MS
  const calc = () => Math.max(0, Math.ceil((unlockAt - Date.now()) / 1000))
  const [left, setLeft] = useState(calc)
  useEffect(() => {
    setLeft(calc())
    if (calc() <= 0) return
    const t = setInterval(() => { const v = calc(); setLeft(v); if (v <= 0) clearInterval(t) }, 1000)
    return () => clearInterval(t)
  }, [unlockAt]) // eslint-disable-line react-hooks/exhaustive-deps
  return left
}

/* ---------- small dialog shell (Esc closes, focus moves in) ---------- */
function Dialog({ title, sub, onClose, busy, children, labelId }: { title: string; sub?: ReactNode; onClose: () => void; busy?: boolean; children: ReactNode; labelId: string }) {
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef({ busy, onClose })
  latest.current = { busy, onClose }
  // once on open: focus the first control, Esc closes, focus goes back where it was on close
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLElement>('select, textarea, button:not(.mrd-x)')?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !latest.current.busy) { e.stopPropagation(); latest.current.onClose() } }
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('keydown', esc, true); prev?.focus?.() }
  }, [])
  return createPortal(
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div ref={box} className="modal mrd" role="dialog" aria-modal="true" aria-labelledby={labelId} onClick={(e) => e.stopPropagation()}>
        <div className="mrd-head">
          <div><h2 id={labelId}>{title}</h2>{sub && <p className="muted">{sub}</p>}</div>
          <button type="button" className="icon-btn mrd-x" onClick={onClose} aria-label="Close" disabled={busy}><Ico d={P.x} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/* ---------- Mark match as finished ---------- */
export function FinishCard({ m, myReport, otherName }: { m: Match; myReport: 'win' | 'loss' | null; otherName: string }) {
  const [open, setOpen] = useState(false)
  if (myReport) {
    return (
      <div className="mr-reported">
        <span className="mr-reported-ico"><Ico d={P.check} size={20} /></span>
        <div><b>You reported {myReport === 'win' ? 'a win' : 'a loss'}</b><small className="muted">Waiting for {otherName} to confirm the result…</small></div>
      </div>
    )
  }
  return (
    <>
      <button type="button" className="mr-finish" onClick={() => setOpen(true)}>Mark match as finished</button>
      {open && <FinishDialog m={m} onClose={() => setOpen(false)} />}
    </>
  )
}

function FinishDialog({ m, onClose }: { m: Match; onClose: () => void }) {
  const { busy, run } = useAction()
  const wait = useLossWait(m)
  const send = (r: 'win' | 'loss') => run(async () => { await api.reportResult(m.id, r); onClose() },
    r === 'loss' ? 'Loss confirmed: the other team has been paid' : 'Win submitted: waiting for the other team')
  return (
    <Dialog title="Mark match as finished" sub="Choose the result you're submitting for this match." onClose={onClose} busy={busy} labelId="mr-finish-title">
      <div className="mrd-warn">
        <Ico d={P.warn} size={18} />
        <div><b>Submit the real result</b><p>A false result confirmed by staff can get your account banned. If you lost, confirm the loss: the other team is paid instantly{m.entry_fee ? <> (<Tok v={prizeFor(m.entry_fee, m.team_size, PLATFORM_FEE)} size={12} /> each)</> : null}.</p></div>
      </div>
      <div className="mrd-actions two">
        <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => send('win')}>Confirm win</button>
        <button type="button" className="btn btn-outline btn-lg mrd-loss" disabled={busy || wait > 0} onClick={() => send('loss')}
          title={wait > 0 ? 'Available 3 minutes after the match starts' : undefined}>
          {wait > 0 ? <><Ico d={P.clock} size={16} /> Confirm loss · {mmss(wait)}</> : 'Confirm loss'}
        </button>
      </div>
      {wait > 0 && <p className="muted small mrd-note">A loss can be confirmed 3 minutes after the match starts, so nobody can trade wins.</p>}
    </Dialog>
  )
}

/* ---------- Report flag ---------- */
export function ReportFlag({ m }: { m: Match }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="mr-flag" onClick={() => setOpen(true)}><Ico d={P.flag} size={15} /> Report</button>
      {open && <ReportDialog m={m} onClose={() => setOpen(false)} />}
    </>
  )
}

function ReportDialog({ m, onClose }: { m: Match; onClose: () => void }) {
  const [cat, setCat] = useState<ReportCategory>('cheating')
  const [details, setDetails] = useState('')
  const { busy, run } = useAction()
  const tooShort = cat === 'other' && details.trim().length < 10
  const live = m.status === 'in_progress'
  return (
    <Dialog title="Report match" sub="Tell us what happened. Staff will review the match." onClose={onClose} busy={busy} labelId="mr-report-title">
      <form onSubmit={(e) => { e.preventDefault(); if (!tooShort) run(async () => { await api.reportMatch(m.id, cat, details); onClose() }, live ? 'Report sent: the match is now under review' : 'Report sent to the staff') }}>
        <label className="mrd-field"><span>Reason</span>
          <select value={cat} onChange={(e) => setCat(e.target.value as ReportCategory)}>
            {REPORT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="mrd-field"><span>Details{cat !== 'other' && <small className="muted"> (optional)</small>}</span>
          <textarea rows={4} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What happened? Add links to clips if you have them." />
        </label>
        {live && <p className="mrd-info"><Ico d={P.eye} size={16} /><span>The match goes to <b>dispute</b>: entries stay in escrow until staff decide.</span></p>}
        <div className="mrd-actions two">
          <button type="button" className="btn btn-outline btn-lg" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary btn-lg" disabled={busy || tooShort}>{busy ? 'Sending…' : 'Send report'}</button>
        </div>
      </form>
    </Dialog>
  )
}

/* ---------- status banners ---------- */
export function StatusBanner({ m, winnerName, prize }: { m: Match; winnerName: string; prize: number }) {
  if (m.status === 'completed') return (
    <div className="mr-banner done">
      <span className="mr-banner-ico"><Ico d={P.check} size={22} /></span>
      <div><b>Match finished</b><small>🏆 {winnerName} won{m.entry_fee ? <> · <Tok v={prize} size={12} /> per player</> : ''}</small></div>
    </div>
  )
  if (m.status === 'disputed') return (
    <div className="mr-banner review">
      <span className="mr-banner-ico"><Ico d={P.eye} size={22} /></span>
      <div><b>Under review</b><small>Staff will check this match. Post your clips or screenshots in the chat. Entries stay in escrow until it's resolved.</small></div>
    </div>
  )
  if (m.status === 'cancelled') return (
    <div className="mr-banner off">
      <span className="mr-banner-ico"><Ico d={P.x} size={22} /></span>
      <div><b>Match cancelled</b><small>All entries were refunded.</small></div>
    </div>
  )
  return null
}

/* ---------- staff (disputed matches they don't play in) ---------- */
export function StaffPanel({ m, ownMatch = false }: { m: Match; ownMatch?: boolean }) {
  const { data: reports } = useLive(() => api.adminMatchReports([m.id]), [m.id, m.status], [] as MatchReport[])
  const { busy, run } = useAction()
  const [sure, setSure] = useState<null | 1 | 2 | 'refund'>(null)
  const label = (w: 1 | 2 | 'refund') => (w === 'refund' ? 'Refund everyone' : `${w === 1 ? m.team1_name : m.team2_name} wins`)
  return (
    <div className="mr-staff">
      <div className="mr-staff-head"><b>Staff review</b><small className="muted">{ownMatch ? "You play in this match: as owner you can still resolve it. Be fair." : "You don't play in this match, so you can resolve it."}</small></div>
      <ReportList reports={reports} m={m} />
      {sure ? (
        <div className="mr-staff-confirm">
          <span>{label(sure)}? This can't be undone.</span>
          <div className="row gap-sm">
            <button className={`btn btn-sm ${sure === 'refund' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
              onClick={async () => { await run(() => api.adminResolve(m.id, sure), sure === 'refund' ? 'Match refunded' : 'Match resolved'); setSure(null) }}>Confirm</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setSure(null)}>Back</button>
          </div>
        </div>
      ) : (
        <div className="row gap-sm wrap-row">
          <button className="btn btn-outline btn-sm" onClick={() => setSure(1)}>{m.team1_name} wins</button>
          <button className="btn btn-outline btn-sm" onClick={() => setSure(2)}>{m.team2_name} wins</button>
          <button className="btn btn-ghost btn-sm danger-text" onClick={() => setSure('refund')}>Refund all</button>
        </div>
      )}
    </div>
  )
}

/** the reasons players gave (shared with Admin → Matches) */
export function ReportList({ reports, m }: { reports: MatchReport[]; m: Match }) {
  if (!reports.length) return <p className="muted small mr-noreports">{m.report1 === 'win' && m.report2 === 'win' ? 'Both teams claimed the win. No player report.' : 'No player report.'}</p>
  return (
    <ul className="mr-reports">
      {reports.map((r) => (
        <li key={r.id}>
          <span className={`rep-cat ${r.category}`}>{REPORT_CATEGORIES.find((c) => c.id === r.category)?.label ?? r.category}</span>
          <span className="muted small">by <b>{r.reporter}</b> ({r.side === 1 ? m.team1_name : m.team2_name}) · {ago(r.created_at)}</span>
          {r.details && <p className="mr-report-text">{r.details}</p>}
        </li>
      ))}
    </ul>
  )
}
