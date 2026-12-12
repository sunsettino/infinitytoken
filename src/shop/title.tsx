import type { CSSProperties } from 'react'
import { itemById } from './catalog'

export interface TitleLook { text: string; color: string; glow: boolean }

/** What a player's equipped title looks like (shop title from the catalog, or their custom one). */
export function resolveTitle(p: { title?: string | null; title_text?: string | null; title_color?: string | null; title_glow?: boolean | null } | null | undefined): TitleLook | null {
  if (!p?.title) return null
  if (p.title === 'custom') return p.title_text ? { text: p.title_text, color: p.title_color || '#ffffff', glow: !!p.title_glow } : null
  const it = itemById(p.title)
  return it?.kind === 'title' ? { text: it.name, color: it.color, glow: it.glow } : null
}

/** A title as shown on cards and profiles: uppercase, coloured, legendary ones glow. */
export function TitleText({ look, size = 13, className = '' }: { look: TitleLook | null; size?: number; className?: string }) {
  if (!look) return null
  return (
    <span className={`ptitle ${look.glow ? 'glow' : ''} ${className}`} style={{ fontSize: size, ['--tc' as string]: look.color } as CSSProperties}>
      {look.text}
    </span>
  )
}
