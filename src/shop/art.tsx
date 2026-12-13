import { useEffect, useState } from 'react'
import { itemById, type AvatarItem } from './catalog'

/* ---------- avatar artwork (lazy) ---------- */
const cache = new Map<string, string>()
let loader: Promise<typeof import('./avatarArt')> | null = null
const loadAvatarArt = () => (loader ??= import('./avatarArt'))

/** Data-URI of an avatar item's artwork; '' until the art module has loaded (then re-renders). */
export const avatarFileUrl = (file: string) => `${import.meta.env.BASE_URL}avatars/${file}`

export function useAvatarUri(a: AvatarItem | undefined): string {
  const fileUri = a?.file ? avatarFileUrl(a.file) : ''
  const [uri, setUri] = useState(() => (a ? cache.get(a.id) ?? '' : ''))
  useEffect(() => {
    if (!a || a.file) { setUri(''); return }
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
  return fileUri || uri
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

/* ---------- decorations ----------
   Square animated images in the Discord-style format: the avatar fills the inner 1/1.2 of the frame.
   The image is drawn at 120% of the avatar size, centred on it and on top of it. */
export const decorationUrl = (file: string) => `${import.meta.env.BASE_URL}decorations/${file}`

export function DecorationLayer({ id }: { id: string | null | undefined }) {
  const item = itemById(id)
  if (!item || item.kind !== 'decoration') return null
  return <img className="deco-img" src={decorationUrl(item.file)} alt="" draggable={false} />
}
