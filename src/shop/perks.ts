/**
 * Match / profile upgrades (Shop → Upgrades). Consumables, not giftable, not refundable.
 * Packs and prices (token cents) must match _perk_price / _reset_price in supabase/perks.sql.
 */
export type PerkId = 'snipes' | 'antisnipes' | 'shields'
export type ResetKind = 'stats' | 'earnings' | 'all'
export interface PerkPack { qty: number; price: number }
export interface PerkDef { id: PerkId; name: string; one: string; many: string; desc: string; how: string; color: string; packs: PerkPack[] }

export const PERKS: PerkDef[] = [
  {
    id: 'snipes', name: 'Snipes', one: 'Snipe', many: 'Snipes', color: '#ff4d6a',
    desc: 'See who is hosting an open match before you join it.',
    how: 'Tap 🎯 on an open match: you see the host and their stats. Uses 1 Snipe per match; looking again at the same match is free.',
    packs: [{ qty: 5, price: 200 }, { qty: 10, price: 300 }, { qty: 25, price: 500 }, { qty: 50, price: 700 }],
  },
  {
    id: 'antisnipes', name: 'Anti Snipe', one: 'Anti Snipe', many: 'Anti Snipes', color: '#ff9f1c',
    desc: 'Nobody can snipe the matches you create.',
    how: 'Turn on Anti Snipe when you create a match: it uses 1 Anti Snipe and the 🎯 disappears from that match for everyone.',
    packs: [{ qty: 5, price: 400 }, { qty: 10, price: 600 }, { qty: 25, price: 1000 }, { qty: 50, price: 1400 }],
  },
  {
    id: 'shields', name: 'Streak Shield', one: 'Streak Shield', many: 'Streak Shields', color: '#35a2ff',
    desc: 'A loss doesn\'t break your win streak.',
    how: 'Used automatically when you lose while on a win streak: the streak carries on (the loss still counts in your W/L).',
    packs: [{ qty: 1, price: 100 }, { qty: 2, price: 200 }, { qty: 5, price: 400 }, { qty: 10, price: 800 }],
  },
]
export const perkById = (id: PerkId) => PERKS.find((p) => p.id === id)!

export interface ResetDef { id: ResetKind; name: string; desc: string; detail: string; price: number }
export const RESETS: ResetDef[] = [
  { id: 'stats', name: 'Reset Stats', price: 200, desc: 'Wins, losses and streaks start again from zero.',
    detail: 'Your wins, losses, win rate and streaks (profile, player card and Wins leaderboard) count only matches played from now on. Older matches are hidden from your profile history and player card.' },
  { id: 'earnings', name: 'Reset Earnings', price: 300, desc: 'Earned, wagered and profit start again from zero.',
    detail: 'Your earned, wagered and profit (profile, player card and money leaderboards) count only matches played from now on. Your token balance does not change.' },
  { id: 'all', name: 'Reset All', price: 400, desc: 'Stats and earnings both start again from zero.',
    detail: 'Wins, losses, streaks, earned, wagered and profit all count only matches played from now on. Older matches are hidden from your profile history and player card. Your token balance doesn\'t change.' },
]
