import { useEffect, useState, type ReactNode } from 'react'
import { itemById, type AvatarItem, type DecoKey } from './catalog'

/* ---------- avatar artwork (lazy) ---------- */
const cache = new Map<string, string>()
let loader: Promise<typeof import('./avatarArt')> | null = null
const loadAvatarArt = () => (loader ??= import('./avatarArt'))

/** Data-URI of an avatar item's artwork; '' until the art module has loaded (then re-renders). */
export function useAvatarUri(a: AvatarItem | undefined): string {
  const [uri, setUri] = useState(() => (a ? cache.get(a.id) ?? '' : ''))
  useEffect(() => {
    if (!a) { setUri(''); return }
    const hit = cache.get(a.id)
    if (hit) { setUri(hit); return }
    let alive = true
    loadAvatarArt().then((m) => {
      let u = cache.get(a.id)
      if (!u) { u = m.renderAvatar(a); cache.set(a.id, u) }
      if (alive) setUri(u)
    })
    return () => { alive = false }
  }, [a?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return uri
}

/** <img> of an avatar item (round placeholder while the art loads). */
export function AvatarImg({ item, size, className = 'av-img' }: { item: AvatarItem; size: number; className?: string }) {
  const uri = useAvatarUri(item)
  return uri
    ? <img className={className} src={uri} alt="" width={size} height={size} />
    : <span className={className + ' av-loading'} style={{ width: size, height: size, background: '#' + item.bg }} />
}

/** SVG <image> version, used inside the wheel. */
export function AvatarSvgImage(props: { item: AvatarItem; x: number; y: number; w: number; transform?: string }) {
  const uri = useAvatarUri(props.item)
  if (!uri) return <circle cx={props.x + props.w / 2} cy={props.y + props.w / 2} r={props.w / 2} fill={'#' + props.item.bg} />
  return <image href={uri} x={props.x} y={props.y} width={props.w} height={props.w} clipPath="circle(50%)" transform={props.transform} />
}

/* ---------- decorations (original, animated) ----------
   Each is drawn in a 100x100 box that is 140% of the avatar; the avatar sits in the middle (radius ≈ 36). */
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

const Katana = ({ flip }: { flip?: boolean }) => (
  <g transform={`rotate(${flip ? -38 : 38} 50 50)${flip ? ' scale(-1 1) translate(-100 0)' : ''}`}>
    {/* blade */}
    <path d="M49 2 Q52.5 20 52 60 L48 60 Q48.5 20 49 2 Z" fill="url(#kblade)" />
    <path d="M50.2 6 Q52 22 51.4 58" stroke="#fff" strokeOpacity=".55" strokeWidth=".6" fill="none" />
    {/* guard + handle */}
    <ellipse cx="50" cy="61" rx="6" ry="2.2" fill="#d4a017" stroke="#7a5a00" strokeWidth=".5" />
    <rect x="47.6" y="62.5" width="4.8" height="24" rx="1.6" fill="#1b1b22" />
    {range(6).map((i) => <path key={i} d={`M47.6 ${64 + i * 3.8} l4.8 2.4 M52.4 ${64 + i * 3.8} l-4.8 2.4`} stroke="#c0392b" strokeWidth="1" />)}
    <rect x="47.3" y="86" width="5.4" height="2.6" rx="1" fill="#d4a017" />
  </g>
)

const DECOS: Record<DecoKey, () => ReactNode> = {
  katana: () => (
    <svg viewBox="0 0 100 100" className="deco deco-katana">
      <defs>
        <linearGradient id="kblade" x1="0" x2="1"><stop offset="0" stopColor="#9aa4b5" /><stop offset=".5" stopColor="#f4f7fb" /><stop offset="1" stopColor="#7d8798" /></linearGradient>
      </defs>
      <g className="k-l"><Katana /></g>
      <g className="k-r"><Katana flip /></g>
    </svg>
  ),
  flames: () => (
    <svg viewBox="0 0 100 100" className="deco deco-flames">
      <defs>
        <radialGradient id="fl" cx=".5" cy=".9" r=".9"><stop offset="0" stopColor="#fff3b0" /><stop offset=".35" stopColor="#ffb547" /><stop offset=".75" stopColor="#ff4d2e" /><stop offset="1" stopColor="#ff4d2e" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#ff7a1a" strokeWidth="2.5" className="fl-ring" />
      {range(13).map((i) => {
        // flames along the lower half of the ring, each pointing outward
        const deg = 5 + i * 14.2
        const rad = (deg * Math.PI) / 180
        const x = 50 + Math.cos(rad) * 37, y = 50 + Math.sin(rad) * 37
        return (
          <g key={i} transform={`translate(${x} ${y}) rotate(${deg + 90})`}>
            <path className="flame" style={{ animationDelay: `${(i % 5) * 0.11}s` }} d="M-5 0 Q-4.5 -8 0 -15 Q4.5 -8 5 0 Z" fill="url(#fl)" />
          </g>
        )
      })}
    </svg>
  ),
  lightning: () => (
    <svg viewBox="0 0 100 100" className="deco deco-lightning">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#7df9ff" strokeWidth="1.6" strokeDasharray="5 3 1 4" className="zap-ring" />
      <path className="bolt b1" d="M18 20 l8 9 -5 1 9 12" stroke="#e8fdff" strokeWidth="2" fill="none" strokeLinejoin="round" />
      <path className="bolt b2" d="M84 64 l-8 -9 5 -1 -9 -12" stroke="#e8fdff" strokeWidth="2" fill="none" strokeLinejoin="round" />
      <path className="bolt b3" d="M70 12 l-4 9 5 0 -5 10" stroke="#a5f3fc" strokeWidth="1.6" fill="none" strokeLinejoin="round" />
    </svg>
  ),
  orbit: () => (
    <svg viewBox="0 0 100 100" className="deco deco-orbit">
      <circle cx="50" cy="50" r="39" fill="none" stroke="#7c5cff" strokeOpacity=".35" strokeWidth="1" />
      <g className="spin">{[0, 120, 240].map((d) => <circle key={d} cx={50 + 39 * Math.cos((d * Math.PI) / 180)} cy={50 + 39 * Math.sin((d * Math.PI) / 180)} r="3.2" fill="#c6ff3d" />)}</g>
    </svg>
  ),
  neon: () => (
    <svg viewBox="0 0 100 100" className="deco deco-neon">
      <defs><filter id="nglow"><feGaussianBlur stdDeviation="1.8" /></filter></defs>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#00f0ff" strokeWidth="3" filter="url(#nglow)" className="pulse" />
      <circle cx="50" cy="50" r="38" fill="none" stroke="#bffcff" strokeWidth="1.2" />
    </svg>
  ),
  snow: () => (
    <svg viewBox="0 0 100 100" className="deco deco-snow">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#dff4ff" strokeOpacity=".6" strokeWidth="1.5" />
      {range(12).map((i) => <circle key={i} className="flake" cx={8 + i * 7.5} cy="-4" r={i % 3 === 0 ? 1.8 : 1.1} fill="#fff" style={{ animationDelay: `${(i * 0.37) % 3}s`, animationDuration: `${2.6 + (i % 4) * 0.5}s` }} />)}
    </svg>
  ),
  rainbow: () => null, // rendered with CSS (conic gradient), see DecorationLayer
  crown: () => (
    <svg viewBox="0 0 100 100" className="deco deco-crown">
      <defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffe27a" /><stop offset="1" stopColor="#d49a00" /></linearGradient></defs>
      <g className="bob">
        <path d="M33 22 L37 6 L45 16 L50 3 L55 16 L63 6 L67 22 Z" fill="url(#cg)" stroke="#8a6200" strokeWidth=".8" />
        <rect x="33" y="21" width="34" height="4" rx="1" fill="#d49a00" />
        <circle cx="50" cy="13" r="2" fill="#ef476f" /><circle cx="40.5" cy="16" r="1.4" fill="#3a86ff" /><circle cx="59.5" cy="16" r="1.4" fill="#3a86ff" />
      </g>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#ffd447" strokeWidth="1.6" />
    </svg>
  ),
  sakura: () => (
    <svg viewBox="0 0 100 100" className="deco deco-sakura">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#ffb7d5" strokeWidth="1.6" />
      {range(9).map((i) => <ellipse key={i} className="petal" cx={6 + i * 11} cy="-5" rx="2.6" ry="1.5" fill={i % 2 ? '#ffc6dd' : '#ff8fbf'} style={{ animationDelay: `${(i * 0.53) % 4}s` }} />)}
    </svg>
  ),
  hearts: () => (
    <svg viewBox="0 0 100 100" className="deco deco-hearts">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#ff4d8d" strokeWidth="1.5" />
      {range(6).map((i) => (
        <path key={i} className="heart" style={{ animationDelay: `${i * 0.5}s` }} transform={`translate(${14 + i * 14} 92)`}
          d="M0 3 C0 0 4 -1 4 2 C4 -1 8 0 8 3 C8 6 4 8 4 9 C4 8 0 6 0 3 Z" fill="#ff4d8d" />
      ))}
    </svg>
  ),
  shuriken: () => (
    <svg viewBox="0 0 100 100" className="deco deco-shuriken">
      <circle cx="50" cy="50" r="38" fill="none" stroke="#9aa4b5" strokeOpacity=".5" strokeWidth="1" strokeDasharray="2 3" />
      <g className="spin-slow">
        {[0, 120, 240].map((d) => {
          const x = 50 + 40 * Math.cos((d * Math.PI) / 180), y = 50 + 40 * Math.sin((d * Math.PI) / 180)
          return (
            <g key={d} transform={`translate(${x} ${y})`}>
              <g className="spin-fast"><path d="M0 -7 L1.6 -1.6 L7 0 L1.6 1.6 L0 7 L-1.6 1.6 L-7 0 L-1.6 -1.6 Z" fill="#cfd6e3" stroke="#5c6577" strokeWidth=".5" /><circle r="1.2" fill="#2a2f3a" /></g>
            </g>
          )
        })}
      </g>
    </svg>
  ),
  galaxy: () => (
    <svg viewBox="0 0 100 100" className="deco deco-galaxy">
      <defs><linearGradient id="gx" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset=".5" stopColor="#00bbf9" /><stop offset="1" stopColor="#f15bb5" /></linearGradient></defs>
      <g className="spin-slow"><circle cx="50" cy="50" r="38" fill="none" stroke="url(#gx)" strokeWidth="3.2" /></g>
      {range(10).map((i) => {
        const a = (i / 10) * Math.PI * 2 + 0.3
        return <circle key={i} className="star" cx={50 + Math.cos(a) * (42 + (i % 3) * 2)} cy={50 + Math.sin(a) * (42 + (i % 3) * 2)} r={i % 3 === 0 ? 1.4 : 0.9} fill="#fff" style={{ animationDelay: `${(i * 0.29) % 2}s` }} />
      })}
    </svg>
  ),
}

/** Decoration overlay drawn around (and partly over) an avatar. */
export function DecorationLayer({ id }: { id: string | null | undefined }) {
  const item = itemById(id)
  if (!item || item.kind !== 'decoration') return null
  if (item.deco === 'rainbow') return <span className="deco deco-rainbow" aria-hidden="true" />
  return <span className="deco-wrap" aria-hidden="true">{DECOS[item.deco]()}</span>
}
