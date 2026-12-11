import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface SelectOption<T extends string | number> {
  value: T
  label: ReactNode
  /** accent colour: the option glows in this colour on hover (e.g. rarities) */
  color?: string
  disabled?: boolean
  hint?: ReactNode
}

/**
 * Site-wide dropdown (replaces the native <select>): rounded popover, hover glow,
 * full keyboard support (arrows, Home/End, Enter/Space, Escape, type-ahead).
 */
export function Select<T extends string | number>({ value, onChange, options, ariaLabel, className = '', disabled, size = 'md' }: {
  value: T
  onChange: (v: T) => void
  options: SelectOption<T>[]
  ariaLabel: string
  className?: string
  disabled?: boolean
  size?: 'sm' | 'md'
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const openList = () => {
    if (disabled) return
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }
  const pick = (i: number) => {
    const o = options[i]
    if (!o || o.disabled) return
    onChange(o.value)
    setOpen(false)
  }
  const move = (dir: 1 | -1, from = active) => {
    for (let i = 1; i <= options.length; i++) {
      const n = (from + dir * i + options.length) % options.length
      if (!options[n].disabled) { setActive(n); return }
    }
  }
  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList() }
      return
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
    else if (e.key === 'Home') { e.preventDefault(); move(1, -1) }
    else if (e.key === 'End') { e.preventDefault(); move(-1, options.length) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active) }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false)
    else if (e.key.length === 1) {
      const k = e.key.toLowerCase()
      const n = options.findIndex((o, i) => i > active && !o.disabled && String(typeof o.label === 'string' ? o.label : o.value).toLowerCase().startsWith(k))
      const m = n >= 0 ? n : options.findIndex((o) => !o.disabled && String(typeof o.label === 'string' ? o.label : o.value).toLowerCase().startsWith(k))
      if (m >= 0) setActive(m)
    }
  }

  return (
    <div className={`ui-select ui-select-${size} ${open ? 'open' : ''} ${className}`} ref={root}>
      <button type="button" className="ui-select-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}
        aria-controls={id} disabled={disabled} onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey}
        style={current?.color ? { ['--opt' as string]: current.color } : undefined}>
        <span className={`ui-select-value ${current?.color ? 'tinted' : ''}`}>{current?.label ?? '—'}</span>
        <svg className="ui-select-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <ul className="ui-select-list" role="listbox" id={id} ref={list} aria-label={ariaLabel} tabIndex={-1}>
          {options.map((o, i) => (
            <li key={String(o.value)} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              className={`ui-opt ${i === active ? 'active' : ''} ${o.value === value ? 'selected' : ''} ${o.disabled ? 'disabled' : ''} ${o.color ? 'colored' : ''}`}
              style={o.color ? { ['--opt' as string]: o.color } : undefined}
              onMouseEnter={() => !o.disabled && setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
              {o.color && <span className="ui-opt-dot" aria-hidden="true" />}
              <span className="ui-opt-label">{o.label}</span>
              {o.hint && <small className="ui-opt-hint">{o.hint}</small>}
              {o.value === value && (
                <svg className="ui-opt-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Helper for plain string lists. */
export const opts = <T extends string | number>(values: readonly T[], label?: (v: T) => ReactNode): SelectOption<T>[] =>
  values.map((v) => ({ value: v, label: label ? label(v) : String(v) }))
