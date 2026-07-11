import type { SlotColor } from '../types'

const isWhite = (c: SlotColor) => c.r >= 0.999 && c.g >= 0.999 && c.b >= 0.999

// cache tinted canvases by image + rgb so we don't re-tint every frame
const cache = new Map<string, HTMLCanvasElement>()

// Quantize to 1/64 per channel (≈1.5 of 255 — invisible) and RENDER the quantized colour,
// so an interpolating colour track maps to a small repeating key set. With raw 3-decimal
// keys every animated frame was a cache miss → a full re-tint (or per-pixel loop) per frame.
const q = (v: number) => Math.round(v * 64) / 64

function tintedCanvas(img: CanvasImageSource, w: number, h: number, key: string, raw: SlotColor): HTMLCanvasElement {
  const c = { ...raw, r: q(raw.r), g: q(raw.g), b: q(raw.b) }
  const ck = `${key}|${c.r}|${c.g}|${c.b}`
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

/** Two-colour ("tint black") canvas: out.rgb = tex.rgb*light.rgb + (1-tex.rgb)*dark.rgb, per-pixel,
 *  so dark and light parts of the art tint separately. Cached by image + both colours. */
function twoColorCanvas(img: CanvasImageSource, w: number, h: number, key: string, rawC: SlotColor, rawDark: SlotColor): HTMLCanvasElement {
  const c = { ...rawC, r: q(rawC.r), g: q(rawC.g), b: q(rawC.b) }
  const dark = { ...rawDark, r: q(rawDark.r), g: q(rawDark.g), b: q(rawDark.b) }
  const ck = `${key}|2c|${c.r},${c.g},${c.b}|${dark.r},${dark.g},${dark.b}`
  const hit = cache.get(ck)
  if (hit) return hit
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(w))
  cv.height = Math.max(1, Math.round(h))
  const x = cv.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0, w, h)
  const id = x.getImageData(0, 0, cv.width, cv.height)
  const d = id.data
  for (let i = 0; i < d.length; i += 4) {
    const tr = d[i] / 255, tg = d[i + 1] / 255, tb = d[i + 2] / 255
    d[i] = (tr * c.r + (1 - tr) * dark.r) * 255
    d[i + 1] = (tg * c.g + (1 - tg) * dark.g) * 255
    d[i + 2] = (tb * c.b + (1 - tb) * dark.b) * 255
    // alpha untouched
  }
  x.putImageData(id, 0, 0)
  if (cache.size > 240) cache.clear()
  cache.set(ck, cv)
  return cv
}

/** The image source to draw for a slot given its tint: the original when white/near-white,
 *  otherwise a multiply-tinted canvas — or a two-colour canvas when a `dark` (tint-black) colour is
 *  given. The caller still applies alpha via globalAlpha = color.a. */
export function tintSource(img: CanvasImageSource, w: number, h: number, key: string, c: SlotColor, dark?: SlotColor | null): CanvasImageSource {
  if (dark) return twoColorCanvas(img, w, h, key, c, dark)
  return isWhite(c) ? img : tintedCanvas(img, w, h, key, c)
}

/** Canvas compositing op for a slot's blend mode (additive = glows / light rays). */
export function blendOp(blend?: string): GlobalCompositeOperation {
  return blend === 'additive' ? 'lighter' : blend === 'multiply' ? 'multiply' : blend === 'screen' ? 'screen' : 'source-over'
}
