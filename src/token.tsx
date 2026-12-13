import { useId } from 'react'

/**
 * ClutchVS token (original art): a gold coin with "CV" on it.
 * 1 token = €1. Amounts are stored in cents, like before: 500 = 5 tokens.
 */

/** Plain number for an amount in cents: 500 → "5", 175 → "1.75", -149 → "-1.49". */
export const tok = (cents: number) => {
  const v = Math.abs(cents) / 100
  return `${cents < 0 ? '-' : ''}${Number.isInteger(v) ? v.toString() : v.toFixed(2)}`
}
/** For text-only places (toasts, titles, aria labels): "5 tokens", "1 token". */
export const tokText = (cents: number) => `${tok(cents)} ${Math.abs(cents) === 100 ? 'token' : 'tokens'}`

export function TokenIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  const detailed = size >= 28
  return (
    <svg className={`token-icon ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}f`} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fff6c2" />
          <stop offset=".35" stopColor="#ffd84a" />
          <stop offset=".8" stopColor="#f5a813" />
          <stop offset="1" stopColor="#d9870a" />
        </radialGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe680" />
          <stop offset="1" stopColor="#b86b00" />
        </linearGradient>
        <linearGradient id={`${id}t`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c46f00" />
          <stop offset="1" stopColor="#8f4d00" />
        </linearGradient>
      </defs>
      {/* rim + face */}
      <circle cx="32" cy="32" r="31" fill={`url(#${id}r)`} />
      <circle cx="32" cy="32" r="26.5" fill={`url(#${id}f)`} />
      <circle cx="32" cy="32" r="22.5" fill="none" stroke="#c97a06" strokeOpacity=".55" strokeWidth={detailed ? 1.6 : 2.2} />
      {detailed && <path d="M14 22a21 21 0 0 1 14-10" stroke="#fff" strokeOpacity=".7" strokeWidth="2.4" strokeLinecap="round" fill="none" />}
      {/* "CV" mark: drawn as paths so it looks the same everywhere (no font needed) */}
      <g fill={`url(#${id}t)`} transform="translate(0 1) skewX(-8) translate(4.5 0)">
        {/* C */}
        <path d="M30 22.5h-7.5c-3.6 0-6 2.4-6 6v7c0 3.6 2.4 6 6 6H30v-4.6h-6.6c-1 0-1.6-.6-1.6-1.6v-6.6c0-1 .6-1.6 1.6-1.6H30z" />
        {/* V */}
        <path d="M31.5 22.5h5.4l3.6 12.2 3.6-12.2h5.4l-6.4 19h-5.2z" />
      </g>
    </svg>
  )
}

/** An amount with the token icon: <Tok v={500} /> → [coin] 5 */
/** signed: show "+" on positive amounts, after the coin (coin +18), so the sign never touches the coin. */
export function Tok({ v, size = 15, className = '', signed = false }: { v: number; size?: number; className?: string; signed?: boolean }) {
  return (
    <span className={`tok ${className}`} aria-label={(signed && v > 0 ? '+' : '') + tokText(v)}>
      <TokenIcon size={size} />
      <span aria-hidden="true">{signed && v > 0 ? '+' : ''}{tok(v)}</span>
    </span>
  )
}
