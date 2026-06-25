import type { SlotColor } from '../types'

const isWhite = (c: SlotColor) => c.r >= 0.999 && c.g >= 0.999 && c.b >= 0.999

// cache tinted canvases by image + rgb so we don't re-tint every frame
const cache = new Map<string, HTMLCanvasElement>()

function tintedCanvas(img: CanvasImageSource, w: number, h: number, key: string, c: SlotColor): HTMLCanvasElement {
  const ck = `${key}|${c.r.toFixed(3)}|${c.g.toFixed(3)}|${c.b.toFixed(3)}`
  const hit = cache.get(ck)
  if (hit) return hit
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(w))
  cv.height = Math.max(1, Math.round(h))
  const x = cv.getContext('2d')!
  x.drawImage(img, 0, 0, w, h)
  x.globalCompositeOperation = 'multiply' // RGB multiply tint
  x.fillStyle = `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`
  x.fillRect(0, 0, w, h)
  x.globalCompositeOperation = 'destination-in' // mask back to the image's own alpha
  x.drawImage(img, 0, 0, w, h)
  if (cache.size > 240) cache.clear()
  cache.set(ck, cv)
  return cv
}

/** The image source to draw for a slot given its tint: the original when white/near-white,
 *  otherwise a multiply-tinted canvas. The caller still applies alpha via globalAlpha = color.a. */
export function tintSource(img: CanvasImageSource, w: number, h: number, key: string, c: SlotColor): CanvasImageSource {
  return isWhite(c) ? img : tintedCanvas(img, w, h, key, c)
}

/** Canvas compositing op for a slot's blend mode (additive = glows / light rays). */
export function blendOp(blend?: string): GlobalCompositeOperation {
  return blend === 'additive' ? 'lighter' : blend === 'multiply' ? 'multiply' : blend === 'screen' ? 'screen' : 'source-over'
}
