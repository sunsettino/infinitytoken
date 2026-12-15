import type { ReactNode } from 'react'

/**
 * Illustration for each game mode (original ClutchVS art, plain SVG): cartoon isometric style with thick outlines and flat shading.
 * In winter (1 Dec – 15 Jan) the scenes get snow. Unknown modes get a trophy.
 */
type Palette = { a: string; b: string; glow: string }
export const MODE_PALETTE: Record<string, Palette> = {
  'Box Fight': { a: '#ffb547', b: '#ff7a3d', glow: '#ffb54755' },
  'Build Fight': { a: '#5fb4ff', b: '#3a6dff', glow: '#5fb4ff55' },
  'Zone Wars': { a: '#c08bff', b: '#7c5cff', glow: '#b06bff55' },
  'Realistic': { a: '#ff6b81', b: '#ff3b5c', glow: '#ff4d6a55' },
  'Zero Build Box Fight': { a: '#4cf0c9', b: '#16b8a0', glow: '#2ee6d655' },
}

const WINTER = (() => { const d = new Date(), m = d.getMonth(); return m === 11 || (m === 0 && d.getDate() <= 15) })()

/* ---------- drawing helpers (viewBox 120 × 100) ---------- */
type V = [number, number]
const O = '#1d1428' // outline
const SW = 2.6
const pt = (v: V) => `${v[0].toFixed(1)} ${v[1].toFixed(1)}`
const poly = (vs: V[]) => `M${vs.map(pt).join('L')}Z`
/** isometric projection: x goes down-right, y goes down-left, z goes up */
const iso = (cy: number) => (x: number, y: number, z: number): V => [60 + (x - y) * 0.866, cy + (x + y) * 0.5 - z]
type P3 = ReturnType<typeof iso>
const F = ({ d, fill, op }: { d: string; fill: string; op?: number }) => <path d={d} fill={fill} stroke={O} strokeWidth={SW} strokeLinejoin="round" opacity={op} />
const L = ({ a, b, op = 0.4, w = 1.5, c = O }: { a: V; b: V; op?: number; w?: number; c?: string }) => <path d={`M${pt(a)}L${pt(b)}`} stroke={c} strokeWidth={w} strokeLinecap="round" opacity={op} />
function box(P: P3, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) {
  return {
    top: poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)]),
    left: poly([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)]),
    right: poly([P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z0)]),
  }
}
const Sparkle = ({ x, y, r, c = '#fff' }: { x: number; y: number; r: number; c?: string }) => (
  <path d={`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`} fill={c} opacity=".9" />
)
const Shadow = ({ y = 88, rx = 38 }: { y?: number; rx?: number }) => <ellipse cx="60" cy={y} rx={rx} ry={rx * 0.24} fill="#000" opacity=".28" />

/** snow lying on a box top, with drips over the two front faces */
function SnowCap({ P, x0, y0, x1, y1, z }: { P: P3; x0: number; y0: number; x1: number; y1: number; z: number }) {
  const o = 2.2, t = 4
  const cap = box(P, x0 - o, y0 - o, x1 + o, y1 + o, z, z + t)
  // a rounded drop hanging from the cap: U shape between a and b, deepest at tip
  const drip = (a: V, b: V, tip: V, k: string) => (
    <path key={k} d={`M${pt(a)}C${a[0].toFixed(1)} ${tip[1].toFixed(1)} ${tip[0].toFixed(1)} ${(tip[1] + 2).toFixed(1)} ${tip[0].toFixed(1)} ${(tip[1] + 2).toFixed(1)}C${tip[0].toFixed(1)} ${(tip[1] + 2).toFixed(1)} ${b[0].toFixed(1)} ${tip[1].toFixed(1)} ${pt(b)}Z`}
      fill="#f4f8ff" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
  )
  const dl = [0.16, 0.46, 0.78].map((u, i) => {
    const x = x0 - o + (x1 - x0 + 2 * o) * u, w = 4.2
    return drip(P(x - w, y1 + o, z + 1), P(x + w, y1 + o, z + 1), P(x, y1 + o, z - 7 - (i % 2) * 4), `l${i}`)
  })
  const dr = [0.22, 0.6].map((u, i) => {
    const y = y0 - o + (y1 - y0 + 2 * o) * u, w = 4.2
    return drip(P(x1 + o, y - w, z + 1), P(x1 + o, y + w, z + 1), P(x1 + o, y, z - 6 - i * 4), `r${i}`)
  })
  return (
    <g>
      <F d={cap.left} fill="#dbe6fb" /><F d={cap.right} fill="#c2d2f3" />
      {dl}{dr}
      <F d={cap.top} fill="#fbfdff" />
      <L a={P(x0 + 4, y0 + 6, z + t)} b={P(x1 - 8, y0 + 6, z + t)} c="#b9cdf5" op={0.9} w={2} />
    </g>
  )
}

/** wooden (or stone) crate: frame + inset panels with planks and bolts */
type CrateColors = { top: string; left: string; right: string; frameTop: string; frameL: string; frameR: string }
const WOOD: CrateColors = { top: '#ffc27a', left: '#f2994a', right: '#d9782f', frameTop: '#e8a45c', frameL: '#c9692a', frameR: '#ad5522' }
function Crate({ P, s, c, snow }: { P: P3; s: number; c: CrateColors; snow: boolean }) {
  const a = -s / 2, b = s / 2, h = s, i = s * 0.14
  const f = box(P, a, a, b, b, 0, h)
  const lp = poly([P(a + i, b, h - i), P(b - i, b, h - i), P(b - i, b, i), P(a + i, b, i)])
  const rp = poly([P(b, a + i, h - i), P(b, b - i, h - i), P(b, b - i, i), P(b, a + i, i)])
  const tp = poly([P(a + i, a + i, h), P(b - i, a + i, h), P(b - i, b - i, h), P(a + i, b - i, h)])
  const zs = [1, 2, 3].map((k) => i + ((h - 2 * i) * k) / 4)
  const bolts: V[] = [P(a + i / 2, b, h - i / 2), P(b - i / 2, b, h - i / 2), P(a + i / 2, b, i / 2), P(b - i / 2, b, i / 2), P(b, a + i / 2, h - i / 2), P(b, a + i / 2, i / 2)]
  return (
    <g>
      <F d={f.left} fill={c.frameL} /><F d={lp} fill={c.left} />
      {zs.map((z) => <L key={`l${z}`} a={P(a + i, b, z)} b={P(b - i, b, z)} />)}
      <F d={f.right} fill={c.frameR} /><F d={rp} fill={c.right} />
      {zs.map((z) => <L key={`r${z}`} a={P(b, a + i, z)} b={P(b, b - i, z)} />)}
      {bolts.map((v, k) => <circle key={k} cx={v[0]} cy={v[1]} r="1.5" fill={O} opacity=".55" />)}
      {snow ? <SnowCap P={P} x0={a} y0={a} x1={b} y1={b} z={h} /> : (
        <g>
          <F d={f.top} fill={c.frameTop} /><F d={tp} fill={c.top} />
          {[1, 2].map((k) => { const y = a + i + ((b - a - 2 * i) * k) / 3; return <L key={k} a={P(a + i, y, h)} b={P(b - i, y, h)} /> })}
        </g>
      )}
    </g>
  )
}

/* ---------- the scenes ---------- */
function BoxFight() {
  const P = iso(64)
  return (
    <g>
      <Shadow y={86} rx={34} />
      <Crate P={P} s={36} c={WOOD} snow={WINTER} />
      <Sparkle x={100} y={20} r={5} c="#fff3c4" /><Sparkle x={18} y={36} r={3} c="#fff3c4" />
    </g>
  )
}

function BuildFight() {
  const P = iso(66)
  const floor = box(P, -23, -23, 23, 23, 0, 5)
  const wall = box(P, -23, -23, 23, -18, 5, 33)
  const rx0 = -15, rx1 = 8, yHi = -18, yLo = 19, zHi = 31, zLo = 5
  const slope = poly([P(rx0, yHi, zHi), P(rx1, yHi, zHi), P(rx1, yLo, zLo), P(rx0, yLo, zLo)])
  const side = poly([P(rx1, yHi, zHi), P(rx1, yLo, zLo), P(rx1, yHi, zLo)])
  return (
    <g>
      <Shadow y={92} rx={44} />
      <F d={floor.left} fill="#c9692a" /><F d={floor.right} fill="#ad5522" /><F d={floor.top} fill="#f6b46c" />
      {[-11, 0, 11].map((y) => <L key={y} a={P(-23, y, 5)} b={P(23, y, 5)} />)}
      <F d={wall.left} fill="#f2994a" /><F d={wall.right} fill="#c9692a" />
      {[12, 19, 26].map((z) => <L key={z} a={P(-23, -18, z)} b={P(23, -18, z)} />)}
      {WINTER ? <SnowCap P={P} x0={-23} y0={-23} x1={23} y1={-18} z={33} /> : <F d={wall.top} fill="#ffc27a" />}
      <F d={side} fill="#c9692a" /><F d={slope} fill="#ffc27a" />
      {[0.2, 0.4, 0.6, 0.8].map((t) => { const y = yHi + (yLo - yHi) * t, z = zHi + (zLo - zHi) * t; return <L key={t} a={P(rx0, y, z)} b={P(rx1, y, z)} /> })}
      <Sparkle x={104} y={18} r={5} c="#d9f1ff" />
    </g>
  )
}

function ZoneWars() {
  const cx = 60, cy = 70, rx = 42, ry = 21, th = 11
  const grass = WINTER ? '#eef4ff' : '#8ee07a'
  return (
    <g>
      <Shadow y={cy + th + 8} rx={46} />
      {/* storm wall behind the island */}
      <path d={`M${cx - 48} ${cy}A48 24 0 0 1 ${cx + 48} ${cy}L${cx + 48} ${cy - 40}A48 24 0 0 0 ${cx - 48} ${cy - 40}Z`} fill="#9b5cff" opacity=".55" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <path d={`M${cx - 40} ${cy - 22}C${cx - 20} ${cy - 46} ${cx + 20} ${cy - 46} ${cx + 40} ${cy - 22}M${cx - 30} ${cy - 12}C${cx - 12} ${cy - 30} ${cx + 14} ${cy - 30} ${cx + 32} ${cy - 12}`} stroke="#e4ccff" strokeWidth="2" fill="none" strokeLinecap="round" opacity=".7" />
      {/* island */}
      <path d={`M${cx - rx} ${cy}A${rx} ${ry} 0 0 0 ${cx + rx} ${cy}L${cx + rx} ${cy + th}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy + th}Z`} fill="#b9763f" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <path d={`M${cx - rx + 6} ${cy + 9}A${rx} ${ry} 0 0 0 ${cx + rx - 6} ${cy + 9}`} stroke={O} strokeWidth="1.4" fill="none" opacity=".25" />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={grass} stroke={O} strokeWidth={SW} />
      <ellipse cx={cx} cy={cy} rx={24} ry={12} fill="none" stroke={WINTER ? '#9b7bff' : '#fff'} strokeWidth="2.6" strokeDasharray="5 4" strokeLinecap="round" />
      {/* safe-zone pin */}
      <ellipse cx={cx} cy={cy + 1} rx={6} ry={2.4} fill="#000" opacity=".25" />
      <path d={`M${cx} ${cy}C${cx - 5} ${cy - 7} ${cx - 9} ${cy - 11} ${cx - 9} ${cy - 17}A9 9 0 1 1 ${cx + 9} ${cy - 17}C${cx + 9} ${cy - 11} ${cx + 5} ${cy - 7} ${cx} ${cy}Z`} fill="#c6ff3d" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <circle cx={cx} cy={cy - 17} r="3.4" fill="#fff" stroke={O} strokeWidth="1.6" />
      {/* lightning */}
      <path d="M96 10l-9 17h7l-5 14 13-19h-7l5-12z" fill="#ffd34d" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <Sparkle x={20} y={20} r={4} c="#f1e4ff" />
    </g>
  )
}

function Pine({ x, y, s = 1, snow }: { x: number; y: number; s?: number; snow: boolean }) {
  const layer = (top: number, half: number, base: number, k: string) => (
    <g key={k}>
      <path d={`M${x} ${y - top * s}L${x + half * s} ${y - base * s}L${x - half * s} ${y - base * s}Z`} fill="#2f9e5b" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <path d={`M${x} ${y - top * s}L${x + half * s} ${y - base * s}L${x + 2 * s} ${y - base * s}Z`} fill="#217a45" />
      {snow && <path d={`M${x} ${y - top * s}L${x + half * 0.42 * s} ${y - (top - (top - base) * 0.42) * s}L${x - half * 0.42 * s} ${y - (top - (top - base) * 0.42) * s}Z`} fill="#f4f8ff" stroke={O} strokeWidth="1.6" strokeLinejoin="round" />}
    </g>
  )
  return (
    <g>
      <rect x={x - 3 * s} y={y - 9 * s} width={6 * s} height={9 * s} rx="1" fill="#8a4b22" stroke={O} strokeWidth={SW} />
      {layer(26, 17, 7, 'a')}{layer(38, 14, 20, 'b')}{layer(48, 10, 31, 'c')}
    </g>
  )
}

function Realistic() {
  const P = iso(62)
  const tile = box(P, -28, -28, 28, 28, 0, 8)
  const rock = (x: number, y: number) => {
    const [bx, by] = P(x, y, 8)
    return <path d={`M${bx - 12} ${by}L${bx - 9} ${by - 9}L${bx - 2} ${by - 13}L${bx + 7} ${by - 10}L${bx + 11} ${by - 2}L${bx + 6} ${by + 3}L${bx - 6} ${by + 3}Z`} fill="#9aa3b5" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
  }
  const [tx, ty] = P(-12, -14, 8)
  return (
    <g>
      <Shadow y={92} rx={46} />
      <F d={tile.left} fill="#c98a4b" /><F d={tile.right} fill="#a86b35" />
      <F d={tile.top} fill={WINTER ? '#eef4ff' : '#8ee07a'} />
      <L a={P(-28, 28, 4)} b={P(28, 28, 4)} op={0.25} /><L a={P(28, -28, 4)} b={P(28, 28, 4)} op={0.25} />
      <Pine x={tx} y={ty} s={0.95} snow={WINTER} />
      {rock(14, 10)}
      {/* crosshair */}
      <g transform="translate(90 26)">
        <circle r="12" fill="none" stroke={O} strokeWidth="6.5" /><circle r="12" fill="none" stroke="#fff" strokeWidth="3" />
        {[[0, -18, 0, -8], [0, 8, 0, 18], [-18, 0, -8, 0], [8, 0, 18, 0]].map(([a, b, c, d], k) => (
          <g key={k}><path d={`M${a} ${b}L${c} ${d}`} stroke={O} strokeWidth="6.5" strokeLinecap="round" /><path d={`M${a} ${b}L${c} ${d}`} stroke="#fff" strokeWidth="3" strokeLinecap="round" /></g>
        ))}
        <circle r="3.2" fill="#ff3b5c" stroke={O} strokeWidth="1.6" />
      </g>
    </g>
  )
}

const STONE: CrateColors = { top: '#d6dde8', left: '#aab4c4', right: '#8e99ab', frameTop: '#c1cad8', frameL: '#8d97a8', frameR: '#747f91' }
function ZeroBuild() {
  const P = iso(66)
  return (
    <g>
      <Shadow y={88} rx={34} />
      <Crate P={P} s={34} c={STONE} snow={WINTER} />
      {/* "no building" badge */}
      <g transform="translate(92 26)">
        <circle r="15" fill="#fff" stroke={O} strokeWidth={SW} />
        <path d="M-7 4l7-11 7 11z" fill="#f2994a" stroke={O} strokeWidth="1.8" strokeLinejoin="round" />
        <circle r="11.5" fill="none" stroke="#ff3b5c" strokeWidth="3.4" />
        <path d="M-8 -8L8 8" stroke="#ff3b5c" strokeWidth="3.4" strokeLinecap="round" />
      </g>
      <Sparkle x={18} y={30} r={3.5} c="#d8fff4" />
    </g>
  )
}

function Trophy() {
  return (
    <g>
      <Shadow y={88} rx={26} />
      <path d="M44 20h32v14c0 12-7 20-16 20s-16-8-16-20z" fill="#ffd34d" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <path d="M44 26h-8c0 9 4 14 10 15M76 26h8c0 9-4 14-10 15" fill="none" stroke={O} strokeWidth={SW} strokeLinecap="round" />
      <path d="M55 54h10v12H55z" fill="#f5a524" stroke={O} strokeWidth={SW} />
      <path d="M44 66h32v10H44z" fill="#8a4b22" stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      <Sparkle x={86} y={18} r={5} c="#fff3c4" />
    </g>
  )
}

const SCENES: Record<string, () => ReactNode> = {
  'Box Fight': BoxFight, 'Build Fight': BuildFight, 'Zone Wars': ZoneWars, 'Realistic': Realistic, 'Zero Build Box Fight': ZeroBuild,
}

export function ModeArt({ mode, size = 72 }: { mode: string; size?: number }) {
  const Scene = SCENES[mode] ?? Trophy
  return (
    <svg className="mode-art" width={size} height={size * (100 / 120)} viewBox="0 0 120 100" role="img" aria-label={`${mode} illustration`}>
      <Scene />
    </svg>
  )
}
