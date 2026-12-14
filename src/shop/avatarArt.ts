// Heavy part (avatar artwork). Loaded on demand through loadAvatarArt() so it stays out of the main bundle.
import { createAvatar } from '@dicebear/core'
import * as lorelei from '@dicebear/lorelei'
import * as thumbs from '@dicebear/thumbs'
import type { AvatarItem } from './catalog'

const STYLE_IMPL = { lorelei, thumbs }

/** Drawn avatars only; special avatars are image files (see useAvatarUri). */
export function renderAvatar(a: AvatarItem): string {
  const impl = a.style === 'special' || a.style === 'fan' ? thumbs : STYLE_IMPL[a.style]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createAvatar(impl as any, { seed: a.seed, backgroundColor: [a.bg], backgroundType: ['gradientLinear'] }).toDataUri()
}
