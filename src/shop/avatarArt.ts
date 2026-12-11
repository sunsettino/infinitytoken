// Heavy part (avatar artwork). Loaded on demand through loadAvatarArt() so it stays out of the main bundle.
import { createAvatar } from '@dicebear/core'
import * as bottts from '@dicebear/bottts'
import * as lorelei from '@dicebear/lorelei'
import * as notionists from '@dicebear/notionists'
import * as openPeeps from '@dicebear/open-peeps'
import * as pixelArt from '@dicebear/pixel-art'
import * as thumbs from '@dicebear/thumbs'
import type { AvatarItem } from './catalog'

const STYLE_IMPL = { lorelei, notionists, openPeeps, pixelArt, thumbs, bottts }

export function renderAvatar(a: AvatarItem): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createAvatar(STYLE_IMPL[a.style] as any, { seed: a.seed, backgroundColor: [a.bg], backgroundType: ['gradientLinear'] }).toDataUri()
}
