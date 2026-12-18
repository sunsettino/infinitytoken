import { useState, type RefObject } from 'react'

/* Long lists: the first few rows, then "View all" with numbered pages (wallet, profile history, admin panel). */

export function Pager({ page, pages, onPage, label = 'Pages' }: { page: number; pages: number; onPage: (n: number) => void; label?: string }) {
  const nums: (number | '…')[] = []
  for (let i = 0; i < pages; i++) {
    if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 1) nums.push(i)
    else if (nums[nums.length - 1] !== '…') nums.push('…')
  }
  return (
    <nav className="pager" aria-label={label}>
      <button className="pg" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
      {nums.map((n, i) => n === '…'
        ? <span key={`e${i}`} className="pg-gap">…</span>
        : <button key={n} className={`pg ${n === page ? 'on' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n + 1}</button>)}
      <button className="pg" disabled={page === pages - 1} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
    </nav>
  )
}

export function usePaged<T>(items: T[], preview: number, pageSize: number) {
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / pageSize))
  const p = Math.min(page, pages - 1)
  const rows = expanded ? items.slice(p * pageSize, (p + 1) * pageSize) : items.slice(0, preview)
  return { rows, expanded, setExpanded, page: p, setPage, pages, total: items.length, preview, pageSize, reset: () => { setExpanded(false); setPage(0) } }
}
export type Paged = ReturnType<typeof usePaged>

/** "Last 10 of 84 · View all" / "1–25 of 84 · pages · Show less" */
export function PagedFoot({ pg, top, label }: { pg: Paged; top?: RefObject<HTMLElement | null>; label?: string }) {
  if (pg.total <= pg.preview && !pg.expanded) return null
  const scroll = () => top?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className="tx-foot">
      {pg.expanded && pg.pages > 1 ? (
        <>
          <small className="muted">{pg.page * pg.pageSize + 1}–{Math.min(pg.total, (pg.page + 1) * pg.pageSize)} of {pg.total}</small>
          <Pager page={pg.page} pages={pg.pages} onPage={(n) => { pg.setPage(n); scroll() }} label={label} />
        </>
      ) : <small className="muted">{pg.expanded ? `All ${pg.total}` : `Latest ${Math.min(pg.preview, pg.total)} of ${pg.total}`}</small>}
      <button className="btn btn-ghost btn-sm" onClick={() => { const was = pg.expanded; pg.setExpanded(!was); pg.setPage(0); if (was) scroll() }}>
        {pg.expanded ? 'Show less' : 'View all'}
      </button>
    </div>
  )
}
