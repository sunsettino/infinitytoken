/**
 * Shop catalog — single source of truth.
 * `npm run gen:shop` turns this file into supabase/migrations/007_shop_seed.sql (prices live server-side).
 * Prices are in cents. Keep ids stable: users own items by id.
 *
 * Avatar art: DiceBear styles with CC0 licence (lorelei, notionists, open-peeps, pixel-art, thumbs)
 * and bottts ("free for personal and commercial use", Pablo Stanley).
 * Decorations: original animated SVG/CSS made for ClutchVS.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'
export type AvatarStyle = 'lorelei' | 'notionists' | 'openPeeps' | 'pixelArt' | 'thumbs' | 'bottts'
export type DecoKey =
  | 'katana' | 'flames' | 'lightning' | 'orbit' | 'neon' | 'snow'
  | 'rainbow' | 'crown' | 'sakura' | 'hearts' | 'shuriken' | 'galaxy'

export interface AvatarItem { id: string; kind: 'avatar'; name: string; price: number; rarity: Rarity; style: AvatarStyle; seed: string; bg: string }
export interface DecoItem { id: string; kind: 'decoration'; name: string; price: number; rarity: Rarity; deco: DecoKey }
export type ShopItem = AvatarItem | DecoItem
export interface WheelDef { id: string; name: string; price: number; tagline: string; color: string; slots: { item: string; weight: number }[] }

export const RARITY_COLOR: Record<Rarity, string> = { common: '#8c93a8', rare: '#35a2ff', epic: '#b06bff', legendary: '#ffb547' }
const PRICE: Record<Rarity, number> = { common: 50, rare: 100, epic: 200, legendary: 350 }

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

export const DECORATIONS: DecoItem[] = [
  { id: 'dec_neon', kind: 'decoration', name: 'Neon Pulse', price: 100, rarity: 'common', deco: 'neon' },
  { id: 'dec_orbit', kind: 'decoration', name: 'Orbit', price: 100, rarity: 'common', deco: 'orbit' },
  { id: 'dec_snow', kind: 'decoration', name: 'Snowfall', price: 150, rarity: 'rare', deco: 'snow' },
  { id: 'dec_hearts', kind: 'decoration', name: 'Lovestruck', price: 150, rarity: 'rare', deco: 'hearts' },
  { id: 'dec_rainbow', kind: 'decoration', name: 'Prism Spin', price: 200, rarity: 'rare', deco: 'rainbow' },
  { id: 'dec_sakura', kind: 'decoration', name: 'Sakura Drift', price: 250, rarity: 'epic', deco: 'sakura' },
  { id: 'dec_lightning', kind: 'decoration', name: 'Overcharge', price: 250, rarity: 'epic', deco: 'lightning' },
  { id: 'dec_shuriken', kind: 'decoration', name: 'Shuriken Storm', price: 300, rarity: 'epic', deco: 'shuriken' },
  { id: 'dec_flames', kind: 'decoration', name: 'Inferno', price: 350, rarity: 'legendary', deco: 'flames' },
  { id: 'dec_galaxy', kind: 'decoration', name: 'Galaxy Core', price: 350, rarity: 'legendary', deco: 'galaxy' },
  { id: 'dec_crown', kind: 'decoration', name: 'Champion Crown', price: 400, rarity: 'legendary', deco: 'crown' },
  { id: 'dec_katana', kind: 'decoration', name: 'Twin Katanas', price: 450, rarity: 'legendary', deco: 'katana' },
]

export const ITEMS: ShopItem[] = [...AVATARS, ...DECORATIONS]
export const itemById = (id: string | null | undefined): ShopItem | undefined => (id ? ITEMS.find((i) => i.id === id) : undefined)

const WEIGHT: Record<Rarity, number> = { common: 40, rare: 24, epic: 10, legendary: 4 }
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
    slots: [...paid('common').slice(0, 4), ...paid('rare').slice(0, 3), 'dec_neon'].map(slot),
  },
  {
    id: 'wheel_elite', name: 'Elite Wheel', price: 250, tagline: 'Rare & epic, animated decorations', color: '#b06bff',
    slots: [...paid('rare').slice(3, 6), ...paid('epic').slice(0, 2), 'dec_snow', 'dec_rainbow', 'dec_sakura'].map(slot),
  },
  {
    id: 'wheel_legend', name: 'Legend Wheel', price: 500, tagline: 'Epic & legendary only', color: '#ffb547',
    slots: [...paid('epic').slice(2, 4), ...paid('legendary').slice(0, 3), 'dec_flames', 'dec_galaxy', 'dec_katana'].map(slot),
  },
]
export const wheelById = (id: string) => WHEELS.find((w) => w.id === id)
