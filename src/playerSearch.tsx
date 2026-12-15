import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api } from './api'
import { Avatar } from './components'
import { errMsg, level } from './lib'
import type { PlayerHit } from './types'
import { VipName, VipTag } from './vip'

/* Top-bar player search: type 2+ letters, pick a player, open their profile. Keyboard: ↑ ↓ Enter Esc. */

const SearchIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></svg>
)

export function PlayerSearch() {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<PlayerHit[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)       // dropdown visible
  const [mobile, setMobile] = useState(false)   // phones: the box opens over the top bar
  const [active, setActive] = useState(0)
  const nav = useNavigate()
  const loc = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const listId = useId()
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) { setHits([]); setBusy(false); setError(''); return }
    setBusy(true)
    const n = ++seq.current
    const t = setTimeout(() => {
      api.searchPlayers(term)
        .then((r) => { if (n === seq.current) { setHits(r); setError(''); setActive(0) } })
        .catch((e) => { if (n === seq.current) setError(errMsg(e)) })
        .finally(() => { if (n === seq.current) setBusy(false) })
    }, 200)
    return () => clearTimeout(t)
  }, [term])

  // close when clicking elsewhere or when the page changes
  useEffect(() => {
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setMobile(false) } }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [])
  useEffect(() => { setOpen(false); setMobile(false) }, [loc.pathname])

  const go = (p: PlayerHit) => { nav(`/u/${encodeURIComponent(p.username)}`); setQ(''); setOpen(false); setMobile(false); input.current?.blur() }
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, hits.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') { const p = hits[active]; if (p) { e.preventDefault(); go(p) } }
    else if (e.key === 'Escape') { if (q) setQ(''); else { setOpen(false); setMobile(false); input.current?.blur() } }
  }
  const show = open && term.length > 0

  return (
    <div ref={box} className={`psearch ${mobile ? 'open' : ''}`}>
      <button type="button" className="icon-btn psearch-toggle" aria-label="Search players" onClick={() => { setMobile(true); setTimeout(() => input.current?.focus(), 0) }}><SearchIcon /></button>
      <div className="psearch-field">
        <SearchIcon />
        <input ref={input} type="search" value={q} placeholder="Search players…" autoComplete="off" spellCheck={false} maxLength={32}
          role="combobox" aria-label="Search players" aria-expanded={show} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={show && hits[active] ? `${listId}-${active}` : undefined}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={key} />
        {mobile && <button type="button" className="psearch-close" aria-label="Close search" onClick={() => { setMobile(false); setOpen(false); setQ('') }}>✕</button>}
      </div>
      {show && (
        <div className="psearch-pop">
          {term.length < 2 ? <p className="psearch-note">Type at least 2 letters.</p>
            : error ? <p className="psearch-note form-error">{error}</p>
            : busy && hits.length === 0 ? <p className="psearch-note">Searching…</p>
            : hits.length === 0 ? <p className="psearch-note">No players found for “{term}”.</p>
            : (
              <ul id={listId} role="listbox" aria-label="Players">
                {hits.map((p, i) => (
                  <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); go(p) }}>
                    <Avatar name={p.username} size={34} avatar={p.avatar} decoration={p.decoration} />
                    <div className="grow">
                      <div className="psearch-name"><b><VipName userId={p.id}>{p.username}</VipName></b><VipTag userId={p.id} size="sm" />
                        {p.role === 'owner' && <span className="chip chip-owner psearch-role">Owner</span>}{p.role === 'admin' && <span className="chip psearch-role">Staff</span>}</div>
                      <small className="muted">Level {level(p.xp)}</small>
                    </div>
                    <span className="psearch-go" aria-hidden="true">View profile →</span>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}
