import type { Project } from '../data/site'
import { useApp } from '../lib/app'
import { L } from '../lib/i18n'
import { href } from '../router'

export function ProjectImage({ p, sizes = '100vw' }: { p: Project; sizes?: string }) {
  const { lang } = useApp()
  if (!p.image) return null
  const { src, small, width, height, alt } = p.image
  return (
    <img className="shot" src={href(src)} srcSet={`${href(small)} 960w, ${href(src)} ${width}w`} sizes={sizes} width={width} height={height} alt={L(alt, lang)} loading="lazy" decoding="async" />
  )
}
