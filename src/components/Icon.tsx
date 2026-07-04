import animateRaw from '../assets/icons/animate.svg?raw'
import studioRaw from '../assets/icons/studio.svg?raw'
import imageStudioRaw from '../assets/icons/imageStudio.svg?raw'
import aiRaw from '../assets/icons/ai.svg?raw'
import menuRaw from '../assets/icons/hamburgerMenu.svg?raw'
import moveRaw from '../assets/icons/move_icon.svg?raw'
import brushRaw from '../assets/icons/brush_icon.svg?raw'
import eraseRaw from '../assets/icons/erase_icon.svg?raw'
import fillRaw from '../assets/icons/fill_icon.svg?raw'
import dropRaw from '../assets/icons/drop_icon.svg?raw'
import wandRaw from '../assets/icons/magic-wand-svgrepo-com.svg?raw'
import magicEraseRaw from '../assets/icons/magic_erase_icon.svg?raw'
import lassoRaw from '../assets/icons/lasso_icon.svg?raw'
import polyRaw from '../assets/icons/poly_lasso_icon.svg?raw'
import stampRaw from '../assets/icons/stamp_icon.svg?raw'
import maskBrushRaw from '../assets/icons/mask_brush_icon.svg?raw'
import panRaw from '../assets/icons/pan_icon.svg?raw'

// Inline the SVG markup (not a CSS mask / <img>): a mask-image referencing an inlined
// `data:image/svg+xml` URL renders as a blank box in the production bundle. Rendering the SVG
// directly into the DOM is identical in dev and prod, and lets it inherit the button's `currentColor`.
function prep(raw: string): string {
  let s = raw
    .replace(/<\?xml[\s\S]*?\?>/g, '') // drop the XML prolog (not valid inside HTML)
    .replace(/<!DOCTYPE[^>]*>/gi, '') // DOCTYPE too
    .replace(/<!--[\s\S]*?-->/g, '') // and any comments
    .replace(/#000000/gi, 'currentColor') // hard-coded near-black fills/strokes -> theme colour
    .replace(/#010002/gi, 'currentColor')
    .replace(/#0F0F0F/gi, 'currentColor')
    .replace(/#1F2328/gi, 'currentColor')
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
  // image-editor tools
  move: prep(moveRaw),
  brush: prep(brushRaw),
  eraser: prep(eraseRaw),
  fill: prep(fillRaw),
  eyedropper: prep(dropRaw),
  wand: prep(wandRaw),
  magicErase: prep(magicEraseRaw),
  lasso: prep(lassoRaw),
  poly: prep(polyRaw),
  maskbrush: prep(maskBrushRaw),
  clone: prep(stampRaw),
  pan: prep(panRaw),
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
