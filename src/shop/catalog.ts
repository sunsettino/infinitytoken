/**
 * Shop catalog — single source of truth.
 * `npm run gen:shop` turns this file into supabase/migrations/007_shop_seed.sql (prices live server-side).
 * Prices are in cents. Keep ids stable: users own items by id.
 *
 * Avatar art: DiceBear styles with CC0 licence (lorelei, notionists, open-peeps, pixel-art, thumbs)
 * and bottts ("free for personal and commercial use", Pablo Stanley).
 * Decorations: animated GIFs supplied by the site owner (public/decorations/).
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'mythic' | 'legendary'
export type AvatarStyle = 'lorelei' | 'notionists' | 'openPeeps' | 'pixelArt' | 'thumbs' | 'bottts'

export interface AvatarItem { id: string; kind: 'avatar'; name: string; price: number; rarity: Rarity; style: AvatarStyle; seed: string; bg: string }
/** file = animated image in public/decorations, square, drawn at 120% of the avatar and centred on it */
export interface DecoItem { id: string; kind: 'decoration'; name: string; price: number; rarity: Rarity; file: string }
export type ShopItem = AvatarItem | DecoItem
export interface WheelDef { id: string; name: string; price: number; tagline: string; color: string; slots: { item: string; weight: number }[] }

export const RARITY_COLOR: Record<Rarity, string> = { common: '#8c93a8', rare: '#35a2ff', epic: '#b06bff', mythic: '#ff4d6a', legendary: '#ffb547' }
/** avatar prices */
const PRICE: Record<Rarity, number> = { common: 50, rare: 100, epic: 200, mythic: 275, legendary: 350 }
/** decoration prices: common 1.00 · rare 2.00 · epic 3.00 · mythic 4.00 · legendary 5.50 */
const DECO_PRICE: Record<Rarity, number> = { common: 100, rare: 200, epic: 300, mythic: 400, legendary: 550 }

const BGS = ['ff7a59', '5b7cfa', '9b5de5', 'f15bb5', '00bbf9', '00c49a', 'fee440', 'ef476f', '3a86ff', 'ff9f1c', '2ec4b6', 'e63946']
const NAMES = ['Blaze', 'Nova', 'Echo', 'Viper', 'Ghost', 'Rogue', 'Zen', 'Frost', 'Jinx', 'Onyx']
const STYLES: { style: AvatarStyle; label: string; rarities: Rarity[] }[] = [
  { style: 'thumbs', label: 'Thumb', rarities: ['common', 'common', 'common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'epic'] },
  { style: 'pixelArt', label: 'Pixel', rarities: ['common', 'common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'legendary'] },
  { style: 'bottts', label: 'Bot', rarities: ['common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'legendary', 'legendary'] },
  { style: 'lorelei', label: 'Lorelei', rarities: ['common', 'common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'epic', 'legendary'] },
  { style: 'notionists', label: 'Sketch', rarities: ['common', 'common', 'common', 'rare', 'rare', 'epic', 'epic', 'epic', 'legendary', 'legendary'] },
  { style: 'openPeeps', label: 'Peep', rarities: ['common', 'common', 'rare', 'rare', 'rare', 'epic', 'epic', 'epic', 'legendary', 'legendary'] },
]
/** First two of each style are free so every new player can personalise their profile. */
const FREE_PER_STYLE = 2

export const AVATARS: AvatarItem[] = STYLES.flatMap((s, si) =>
  NAMES.map((n, i) => {
    const rarity = s.rarities[i]
    return {
      id: `av_${s.style}_${i + 1}`,
      kind: 'avatar' as const,
      name: `${s.label} ${n}`,
      price: i < FREE_PER_STYLE ? 0 : PRICE[rarity],
      rarity: i < FREE_PER_STYLE ? 'common' : rarity,
      style: s.style,
      seed: `${n}-${s.style}`,
      bg: BGS[(i + si * 3) % BGS.length],
    }
  }),
)

const deco = (id: string, name: string, rarity: Rarity, file: string): DecoItem => ({ id, kind: 'decoration', name, rarity, price: DECO_PRICE[rarity], file })
export const DECORATIONS: DecoItem[] = [
  deco('dec_neon_arcs', 'Neon Arcs', 'common', 'neon-arcs.gif'),
  deco('dec_sticker_party', 'Sticker Party', 'common', 'sticker-party.gif'),
  deco('dec_golden_crown', 'Golden Crown', 'common', 'golden-crown.gif'),
  deco('dec_pastel_web', 'Pastel Web', 'rare', 'pastel-web.gif'),
  deco('dec_void_beast', 'Void Beast', 'rare', 'void-beast.gif'),
  deco('dec_heartbeat', 'Heartbeat', 'rare', 'heartbeat.gif'),
  deco('dec_kitsune', 'Kitsune', 'epic', 'kitsune.gif'),
  deco('dec_fairy_lights', 'Fairy Lights', 'epic', 'fairy-lights.gif'),
  deco('dec_black_widow', 'Black Widow', 'epic', 'black-widow.gif'),
  deco('dec_wildfire', 'Wildfire', 'mythic', 'wildfire.gif'),
  deco('dec_ink_blossom', 'Ink Blossom', 'legendary', 'ink-blossom.gif'),
  deco('dec_sakura_tree', 'Sakura Tree', 'legendary', 'sakura-tree.gif'),
  deco('dec_clown_fiesta', 'Clown Fiesta', 'legendary', 'clown-fiesta.gif'),
]

/** Shown under "All" before "Show all": every legendary, a couple of epics and two free ones. */
export const FEATURED_AVATARS: AvatarItem[] = [
  ...AVATARS.filter((a) => a.rarity === 'legendary'),
  ...AVATARS.filter((a) => a.rarity === 'epic').slice(0, 2),
  ...AVATARS.filter((a) => a.price === 0).filter((_, i) => i % 6 === 0),
]

export const ITEMS: ShopItem[] = [...AVATARS, ...DECORATIONS]
export const itemById = (id: string | null | undefined): ShopItem | undefined => (id ? ITEMS.find((i) => i.id === id) : undefined)

const WEIGHT: Record<Rarity, number> = { common: 40, rare: 24, epic: 10, mythic: 6, legendary: 4 }
const slot = (id: string) => ({ item: id, weight: WEIGHT[itemById(id)!.rarity] })
/** Paid avatars of a rarity, interleaved across styles so each wheel mixes different looks. */
const paid = (r: Rarity) => {
  const byStyle = STYLES.map((s) => AVATARS.filter((a) => a.style === s.style && a.price > 0 && a.rarity === r).map((a) => a.id))
  const out: string[] = []
  for (let i = 0; byStyle.some((l) => i < l.length); i++) for (const l of byStyle) if (i < l.length) out.push(l[i])
  return out
}

/** Wheels give cosmetics only (never credits). The server only lands on items you don't own yet. */
export const WHEELS: WheelDef[] = [
  {
    id: 'wheel_starter', name: 'Starter Wheel', price: 100, tagline: 'Common & rare avatars', color: '#35a2ff',
    slots: [...paid('common').slice(0, 4), ...paid('rare').slice(0, 2), 'dec_neon_arcs', 'dec_sticker_party'].map(slot),
  },
  {
    id: 'wheel_elite', name: 'Elite Wheel', price: 250, tagline: 'Rare & epic avatars and decorations', color: '#b06bff',
    slots: [...paid('rare').slice(3, 5), ...paid('epic').slice(0, 2), 'dec_pastel_web', 'dec_heartbeat', 'dec_kitsune', 'dec_fairy_lights'].map(slot),
  },
  {
    id: 'wheel_legend', name: 'Legend Wheel', price: 500, tagline: 'Epic, mythic & legendary', color: '#ffb547',
    slots: [...paid('epic').slice(2, 3), ...paid('legendary').slice(0, 2), 'dec_black_widow', 'dec_wildfire', 'dec_ink_blossom', 'dec_sakura_tree', 'dec_clown_fiesta'].map(slot),
  },
]
export const wheelById = (id: string) => WHEELS.find((w) => w.id === id)
