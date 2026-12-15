import type { ReactNode } from 'react'
import type { Notification, Transaction } from './types'

/**
 * Notification + transaction look: an icon and a colour per kind.
 * The server only stores text + link, so the kind is read from them (no DB change needed).
 */
export type NotifKind = 'alert' | 'win' | 'loss' | 'shield' | 'match' | 'cancel' | 'dispute' | 'gift' | 'prize' | 'team' | 'wallet' | 'staff' | 'info'

const P = (d: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
export const ICONS = {
  trophy: P(<><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>),
  down: P(<><path d="M12 5v14M5 12l7 7 7-7" /></>),
  swords: P(<><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" /><path d="M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l-2 2M8 17l-3 3" /></>),
  x: P(<><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /></>),
  flag: P(<><path d="M4 22V4M4 4h13l-2 4 2 4H4" /></>),
  gift: P(<><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v9H5v-9M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></>),
  spark: P(<><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z" /></>),
  team: P(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>),
  wallet: P(<><path d="M3 7a2 2 0 0 1 2-2h13v4" /><rect x="3" y="7" width="18" height="13" rx="2" /><circle cx="16.5" cy="13.5" r="1.3" fill="currentColor" /></>),
  shield: P(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></>),
  bell: P(<><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>),
  check: P(<><path d="m5 12.5 4.5 4.5L19 7.5" /></>),
  alert: P(<><path d="M12 8v5M12 16.5v.5" /><circle cx="12" cy="12" r="9" /></>),
  bag: P(<><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" /></>),
  wheel: P(<><circle cx="12" cy="12" r="9" /><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" /></>),
  undo: P(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  plus: P(<><path d="M12 5v14M5 12h14" /></>),
  bolt: P(<><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></>),
  up: P(<><path d="M12 19V5M5 12l7-7 7 7" /></>),
  pencil: P(<><path d="M4 20h4L19 9l-4-4L4 16z" /></>),
  crown: P(<><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></>),
  coin: P(<><circle cx="12" cy="12" r="9" /><path d="M14.8 9.2A3 3 0 0 0 12 8c-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2a3 3 0 0 1-2.8-1.2M12 6.5V8M12 16v1.5" /></>),
}

export const NOTIF_META: Record<NotifKind, { icon: ReactNode; color: string; label: string }> = {
  alert: { icon: ICONS.alert, color: '#ff4d6a', label: 'Action needed' },
  win: { icon: ICONS.trophy, color: '#c6ff3d', label: 'Victory' },
  loss: { icon: ICONS.down, color: '#ff6b7d', label: 'Match lost' },
  shield: { icon: ICONS.shield, color: '#35a2ff', label: 'Streak saved' },
  match: { icon: ICONS.swords, color: '#7c5cff', label: 'Match' },
  cancel: { icon: ICONS.x, color: '#8c93a8', label: 'Cancelled' },
  dispute: { icon: ICONS.flag, color: '#ff9f1c', label: 'Dispute' },
  gift: { icon: ICONS.gift, color: '#ffb547', label: 'Gift' },
  prize: { icon: ICONS.spark, color: '#ffd23f', label: 'Wheel prize' },
  team: { icon: ICONS.team, color: '#35a2ff', label: 'Team' },
  wallet: { icon: ICONS.wallet, color: '#4ade80', label: 'Wallet' },
  staff: { icon: ICONS.shield, color: '#b06bff', label: 'Staff' },
  info: { icon: ICONS.bell, color: '#8c93a8', label: 'Update' },
}

export function notifKind(n: Pick<Notification, 'text' | 'link'>): NotifKind {
  const t = n.text.toLowerCase()
  if (t.startsWith('payment incomplete') || t.startsWith('paypal payment incomplete') || t.startsWith('paypal payment on hold')) return 'alert'
  if (t.startsWith('victory')) return 'win'
  if (t.includes('streak shield')) return 'shield'
  if (t.startsWith('match lost')) return 'loss'
  if (t.includes('cancelled')) return 'cancel'
  if (t.includes('disputed')) return 'dispute'
  if (t.includes('gifted you')) return 'gift'
  if (t.includes('tipped you')) return 'wallet'
  if (t.includes('vip')) return 'prize'
  if (t.startsWith('you won') || t.startsWith('referral reward') || t.includes('joined with your link')) return 'prize'
  if (t.includes('staff') || t.includes('admin')) return 'staff'
  if (n.link.includes('/team') || t.includes('invited you') || t.includes('joined') || t.includes('removed from')) return 'team'
  if (n.link.includes('/match')) return 'match'
  if (n.link.includes('wallet') || t.includes('withdraw') || t.startsWith('welcome') || t.includes('usdc') || t.includes('paypal') || t.startsWith('payment received')) return 'wallet'
  return 'info'
}
/** text without a leading emoji (the icon already says it) */
export const notifText = (text: string) => text.replace(/^\p{Extended_Pictographic}️?\s*/u, '')

export function KindIcon({ icon, color, size = 34 }: { icon: ReactNode; color: string; size?: number }) {
  return <span className="kind-icon" style={{ ['--kc' as string]: color, width: size, height: size }}>{icon}</span>
}

/* ---------- transactions ---------- */
export type TxKind = 'deposit' | 'withdraw' | 'entry' | 'refund' | 'payout' | 'admin' | 'bonus' | 'purchase' | 'upgrade' | 'spin' | 'gift' | 'tip' | 'vip'
export const TX_META: Record<TxKind, { icon: ReactNode; color: string; label: string }> = {
  deposit: { icon: ICONS.plus, color: '#4ade80', label: 'Deposit' },
  withdraw: { icon: ICONS.up, color: '#ff9f1c', label: 'Withdrawal' },
  entry: { icon: ICONS.swords, color: '#7c5cff', label: 'Match entry' },
  refund: { icon: ICONS.undo, color: '#35a2ff', label: 'Refund' },
  payout: { icon: ICONS.trophy, color: '#c6ff3d', label: 'Winnings' },
  admin: { icon: ICONS.pencil, color: '#b06bff', label: 'Adjustment' },
  bonus: { icon: ICONS.gift, color: '#ffc439', label: 'Referral reward' },
  purchase: { icon: ICONS.bag, color: '#ffb547', label: 'Purchase' },
  upgrade: { icon: ICONS.bolt, color: '#ff8a4c', label: 'Upgrade' },
  spin: { icon: ICONS.wheel, color: '#ffd23f', label: 'Wheel spin' },
  gift: { icon: ICONS.gift, color: '#ff8ad8', label: 'Gift' },
  tip: { icon: ICONS.coin, color: '#22c55e', label: 'Tip' },
  vip: { icon: ICONS.crown, color: '#a855f7', label: 'VIP' },
}
export function txKind(t: Pick<Transaction, 'type' | 'note'>): TxKind {
  if (t.type === 'shop') return t.note.startsWith('Spin:') ? 'spin' : t.note.startsWith('Gift:') ? 'gift' : t.note.startsWith('Upgrade:') ? 'upgrade' : t.note.startsWith('VIP:') ? 'vip' : 'purchase'
  return t.type
}
/** note without the "Shop: / Spin: / Gift:" prefix (the badge already says it) */
export const txNote = (note: string) => note.replace(/^(Shop|Spin|Gift|Upgrade|VIP):\s*/, '')
