import { useId } from 'react'
import type { StaticShape, StickerIcon, StickerItem } from './catalog'

/** Image stickers (static emoji pack and animated memes): WebP files in public/stickers. */
export const stickerFileUrl = (file: string) => `${import.meta.env.BASE_URL}stickers/${file}`

// Shapes drawn in a 120x120 box. The white outline gives the "die-cut sticker" look.
const SHAPES: Record<StaticShape, string> = {
  burst: (() => {
    const pts: string[] = []
    for (let i = 0; i < 24; i++) {
      const r = i % 2 ? 44 : 56
      const a = (Math.PI * 2 * i) / 24 - Math.PI / 2
      pts.push(`${(60 + r * Math.cos(a)).toFixed(1)},${(60 + r * Math.sin(a)).toFixed(1)}`)
    }
    return `M${pts.join('L')}Z`
  })(),
  pill: 'M30 30h60a26 26 0 0 1 0 60H30a26 26 0 0 1 0-60z',
  shield: 'M60 8l42 14v34c0 28-19 46-42 56C37 102 18 84 18 56V22z',
  bubble: 'M22 18h76a14 14 0 0 1 14 14v42a14 14 0 0 1-14 14H58l-22 20 4-20H22A14 14 0 0 1 8 74V32a14 14 0 0 1 14-14z',
  circle: 'M60 6a54 54 0 1 1 0 108A54 54 0 0 1 60 6z',
  tag: 'M14 30l12-12h80v84H26l-12-12z',
}
// text box (centre y) per shape
const TEXT_Y: Record<StaticShape, number> = { burst: 61, pill: 61, shield: 60, bubble: 54, circle: 61, tag: 61 }

const ICONS: Record<StickerIcon, string> = {
  crown: 'M-11 4l-3-12 8 6 6-10 6 10 8-6-3 12z',
  skull: 'M0-11a10 10 0 0 0-10 10c0 4 2 6 4 7v4h12V6c2-1 4-3 4-7A10 10 0 0 0 0-11zM-4-3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4-3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  bolt: 'M3-13l-12 15h8l-3 11 12-15H0z',
  target: 'M0-11a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm0 5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm0 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  flame: 'M0-13c2 6 9 8 9 15a9 9 0 0 1-18 0c0-4 2-6 4-8 0 3 1 5 3 5-1-5 0-9 2-12z',
  wifi: 'M-12-3a17 17 0 0 1 24 0l-3 3a13 13 0 0 0-18 0zM-7 2a10 10 0 0 1 14 0l-3 3a6 6 0 0 0-8 0zM0 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  box: 'M0-12l11 6v12L0 12l-11-6V-6zM0-12v24M-11-6L0 0l11-6',
  drop: 'M0-13c5 7 9 11 9 16a9 9 0 0 1-18 0c0-5 4-9 9-16z',
  star: 'M0-12l3.5 7.5 8 1-6 5.5 1.6 8L0 6l-7.1 4 1.6-8-6-5.5 8-1z',
}

function StaticSticker({ item, size }: { item: StickerItem; size: number }) {
  const id = useId().replace(/:/g, '')
  const shape = item.shape ?? 'circle'
  const text = item.text ?? item.name
  const fs = text.length <= 2 ? 40 : text.length <= 4 ? 27 : text.length <= 6 ? 20 : 16
  const ty = TEXT_Y[shape] + (item.icon ? 8 : 0)
  return (
    <svg className="sticker-svg" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${item.name} sticker`}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={item.c1} /><stop offset="1" stopColor={item.c2} /></linearGradient>
        <filter id={`${id}s`} x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#000" floodOpacity=".45" /></filter>
      </defs>
      <g transform="rotate(-6 60 60)" filter={`url(#${id}s)`}>
        <path d={SHAPES[shape]} fill="#fff" stroke="#fff" strokeWidth="12" strokeLinejoin="round" />
        <path d={SHAPES[shape]} fill={`url(#${id}g)`} stroke="#0b0d14" strokeWidth="2.5" strokeLinejoin="round" />
        {item.icon && <path d={ICONS[item.icon]} transform={`translate(60 ${TEXT_Y[shape] - 16})`} fill="#fff" stroke="#0b0d14" strokeWidth="2" strokeLinejoin="round" fillRule="evenodd" />}
        <text x="60" y={ty} textAnchor="middle" dominantBaseline="middle" fontFamily="'Chakra Petch', system-ui, sans-serif" fontWeight="800" fontSize={fs}
          fill="#fff" stroke="#0b0d14" strokeWidth={fs > 30 ? 6 : 4.5} strokeLinejoin="round" paintOrder="stroke" letterSpacing=".5">{text}</text>
      </g>
    </svg>
  )
}

/** Any sticker, static or animated. */
export function StickerArt({ item, size = 96 }: { item: StickerItem; size?: number }) {
  if (item.file) {
    return <img className="sticker-gif" src={stickerFileUrl(item.file)} width={size} height={size} alt={`${item.name} sticker`} loading="lazy" decoding="async" draggable={false} />
  }
  return <StaticSticker item={item} size={size} />
}
