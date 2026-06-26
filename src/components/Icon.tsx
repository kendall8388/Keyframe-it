import animateIcon from '../assets/icons/animate.svg'
import studioIcon from '../assets/icons/studio.svg'
import imageStudioIcon from '../assets/icons/imageStudio.svg'
import aiIcon from '../assets/icons/ai.svg'
import menuIcon from '../assets/icons/hamburgerMenu.svg'

export const ICONS = {
  animate: animateIcon,
  studio: studioIcon,
  imageStudio: imageStudioIcon,
  ai: aiIcon,
  menu: menuIcon,
} as const

export type IconName = keyof typeof ICONS

/**
 * Monochrome SVG glyph rendered as a CSS mask so it inherits the button's `currentColor`
 * (and its hover / active / disabled states) instead of being a fixed-color raster.
 */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const url = `url(${ICONS[name]})`
  return (
    <span
      className="svg-icon"
      aria-hidden="true"
      style={{ width: size, height: size, WebkitMaskImage: url, maskImage: url }}
    />
  )
}
