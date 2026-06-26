import animateRaw from '../assets/icons/animate.svg?raw'
import studioRaw from '../assets/icons/studio.svg?raw'
import imageStudioRaw from '../assets/icons/imageStudio.svg?raw'
import aiRaw from '../assets/icons/ai.svg?raw'
import menuRaw from '../assets/icons/hamburgerMenu.svg?raw'

// Inline the SVG markup (not a CSS mask / <img>): a mask-image referencing an inlined
// `data:image/svg+xml` URL renders as a blank box in the production bundle. Rendering the SVG
// directly into the DOM is identical in dev and prod, and lets it inherit the button's `currentColor`.
function prep(raw: string): string {
  let s = raw
    .replace(/<\?xml[\s\S]*?\?>/g, '') // drop the XML prolog (not valid inside HTML)
    .replace(/<!--[\s\S]*?-->/g, '') // and any comments
    .replace(/#000000/gi, 'currentColor') // hard-coded black fills/strokes -> theme colour
    .replace(/#010002/gi, 'currentColor')
  // strip the root <svg>'s fixed width/height so CSS controls the size (keep the viewBox)
  s = s.replace(/(<svg\b[^>]*?)\s+width="[^"]*"/i, '$1').replace(/(<svg\b[^>]*?)\s+height="[^"]*"/i, '$1')
  // paths with no fill default to black — make them follow the text colour
  if (!/<svg\b[^>]*\sfill=/i.test(s)) s = s.replace(/<svg\b/i, '<svg fill="currentColor"')
  return s.trim()
}

const SVGS = {
  animate: prep(animateRaw),
  studio: prep(studioRaw),
  imageStudio: prep(imageStudioRaw),
  ai: prep(aiRaw),
  menu: prep(menuRaw),
} as const

export type IconName = keyof typeof SVGS

/** A monochrome SVG glyph inlined into the DOM, inheriting the surrounding `currentColor`
 * (and the button's hover / active / disabled states). */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <span
      className="svg-icon"
      aria-hidden="true"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: SVGS[name] }}
    />
  )
}
