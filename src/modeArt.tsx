import { useId } from 'react'

/**
 * Small isometric illustration for each game mode (original ClutchVS art, plain SVG).
 * Unknown modes get a generic trophy tile.
 */
type Palette = { a: string; b: string; glow: string }
export const MODE_PALETTE: Record<string, Palette> = {
  'Box Fight': { a: '#ffb547', b: '#ff7a3d', glow: '#ffb54755' },
  'Build Fight': { a: '#5fb4ff', b: '#3a6dff', glow: '#5fb4ff55' },
  'Zone Wars': { a: '#c08bff', b: '#7c5cff', glow: '#b06bff55' },
  'Realistic': { a: '#ff6b81', b: '#ff3b5c', glow: '#ff4d6a55' },
  'Zero Build Box Fight': { a: '#4cf0c9', b: '#16b8a0', glow: '#2ee6d655' },
}
const DEFAULT: Palette = { a: '#c6ff3d', b: '#7ccf1f', glow: '#c6ff3d44' }

export function ModeArt({ mode, size = 72 }: { mode: string; size?: number }) {
  const uid = useId().replace(/:/g, '')
  const p = MODE_PALETTE[mode] ?? DEFAULT
  const g = `ma${uid}`
  // isometric helpers: top face / left face / right face of a block at (x, y) with width w and height h
  const top = (x: number, y: number, w: number) => `M${x} ${y} l${w} ${-w / 2} l${w} ${w / 2} l${-w} ${w / 2}z`
  const left = (x: number, y: number, w: number, h: number) => `M${x} ${y} l${w} ${w / 2} v${h} l${-w} ${-w / 2}z`
  const right = (x: number, y: number, w: number, h: number) => `M${x + w} ${y + w / 2} l${w} ${-w / 2} v${h} l${-w} ${w / 2}z`
  const block = (x: number, y: number, w: number, h: number, light = 1) => (
    <g>
      <path d={left(x, y, w, h)} fill={`url(#${g}l)`} opacity={light} />
      <path d={right(x, y, w, h)} fill={`url(#${g}r)`} opacity={light} />
      <path d={top(x, y, w)} fill={`url(#${g}t)`} opacity={light} />
    </g>
  )
  let art
  switch (mode) {
    case 'Box Fight': // a 1x1 box of walls with an open front
      art = (
        <g>
          <path d={top(14, 40, 22)} fill="#0b0d14" opacity=".55" />
          {block(14, 18, 22, 22)}
          <path d={`M${36} ${29} l${11} ${-5.5} v14 l${-11} ${5.5}z`} fill="#0b0d14" opacity=".55" />
          <path d="M22 26l6 3M22 32l6 3M41 29l5-2.5M41 35l5-2.5" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      )
      break
    case 'Build Fight': // stacked ramps
      art = (
        <g>
          {block(8, 34, 16, 8)}
          {block(24, 26, 16, 16)}
          {block(40, 18, 16, 24, 0.95)}
          <path d="M10 33l14 7M26 25l14 7M42 17l14 7" stroke="#fff" strokeOpacity=".45" strokeWidth="1.3" strokeLinecap="round" />
        </g>
      )
      break
    case 'Zone Wars': // a shrinking storm circle around a small island
      art = (
        <g>
          <ellipse cx="36" cy="40" rx="27" ry="13" fill="none" stroke={p.a} strokeWidth="2.2" strokeDasharray="4 3" opacity=".9" />
          <ellipse cx="36" cy="40" rx="17" ry="8" fill={p.glow} stroke={p.b} strokeWidth="1.6" />
          {block(28, 26, 8, 10)}
          <circle cx="36" cy="16" r="5" fill={`url(#${g}t)`} />
          <path d="M33 10c2-3 5-3 7-1" stroke="#fff" strokeOpacity=".6" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </g>
      )
      break
    case 'Realistic': // crosshair over a low platform
      art = (
        <g>
          {block(12, 38, 24, 5)}
          <circle cx="36" cy="26" r="14" fill="none" stroke={p.a} strokeWidth="2.4" />
          <circle cx="36" cy="26" r="3" fill={p.b} />
          <path d="M36 8v8M36 36v8M18 26h8M46 26h8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )
      break
    case 'Zero Build Box Fight': // a box with a no-build mark
      art = (
        <g>
          {block(14, 20, 22, 20, 0.9)}
          <circle cx="50" cy="20" r="11" fill="#0b0d14" stroke={p.a} strokeWidth="2.4" />
          <path d="M43 13l14 14" stroke={p.a} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M46 20h8M50 16v8" stroke="#fff" strokeOpacity=".8" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )
      break
    default: // generic trophy
      art = (
        <g>
          {block(20, 40, 16, 6)}
          <path d="M26 14h20v8c0 7-4.5 12-10 12s-10-5-10-12z" fill={`url(#${g}t)`} />
          <path d="M26 17h-5c0 5 2.5 8 6 8M46 17h5c0 5-2.5 8-6 8" stroke={p.a} strokeWidth="2" fill="none" />
          <path d="M33 34h6v6h-6z" fill={p.b} />
        </g>
      )
  }
  return (
    <svg className="mode-art" width={size} height={size * 0.78} viewBox="0 0 72 56" role="img" aria-label={`${mode} illustration`}>
      <defs>
        <linearGradient id={`${g}t`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".35" stopColor={p.a} /><stop offset="1" stopColor={p.b} /></linearGradient>
        <linearGradient id={`${g}l`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={p.b} /><stop offset="1" stopColor={p.b} stopOpacity=".55" /></linearGradient>
        <linearGradient id={`${g}r`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={p.a} stopOpacity=".85" /><stop offset="1" stopColor={p.b} stopOpacity=".7" /></linearGradient>
        <radialGradient id={`${g}g`} cx=".5" cy=".75" r=".6"><stop offset="0" stopColor={p.glow} /><stop offset="1" stopColor={p.glow} stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="36" cy="46" rx="32" ry="10" fill={`url(#${g}g)`} />
      {art}
    </svg>
  )
}
