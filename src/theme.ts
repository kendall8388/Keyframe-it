// ---- One-click recolor THEMES ----
// Recolour a symbol's art with a single click. Each theme is a 3-stop luminance ramp
// (shadow → mid → highlight); we gradient-map every art image by its per-pixel brightness, so the
// result keeps all the shading/detail but adopts the theme's colour — and it works on the built-in
// procedural symbols AND on a user's own imported art. Additive FX slots (glow / sparkles / rays)
// are tinted to the theme accent so the whole symbol reads as one palette.
//
// The original (un-recoloured) data URL is stashed on `image.themeBase` the first time a theme is
// applied, so switching themes always maps from the original (no compounding) and Clear restores it.
import type { ImageAsset, SkeletonDoc, Slot } from './types'

export interface Theme {
  id: string
  label: string
  ramp: [string, string, string] // shadow, mid, highlight (hex)
}

export const THEMES: Theme[] = [
  { id: 'gold', label: 'Gold', ramp: ['#4a2c05', '#e0a526', '#fff3bf'] },
  { id: 'ruby', label: 'Ruby', ramp: ['#3a0012', '#cc1740', '#ff9fb2'] },
  { id: 'emerald', label: 'Emerald', ramp: ['#063322', '#1ca96f', '#a6ffd8'] },
  { id: 'sapphire', label: 'Sapphire', ramp: ['#061a44', '#2f6ad9', '#a9ccff'] },
  { id: 'amethyst', label: 'Amethyst', ramp: ['#250a3a', '#8a3fd1', '#e6c0ff'] },
  { id: 'aqua', label: 'Aqua', ramp: ['#05303a', '#19b5c4', '#b3f6ff'] },
  { id: 'rose', label: 'Rose', ramp: ['#3a1020', '#e85a8a', '#ffd0e0'] },
  { id: 'onyx', label: 'Onyx', ramp: ['#0a0a10', '#5a5f6e', '#e8edf4'] },
]

type RGB = { r: number; g: number; b: number }
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** The accent colour (0..1) used to tint additive FX slots — the theme's mid stop. */
export function themeAccent(theme: Theme): RGB {
  const m = hex(theme.ramp[1])
  return { r: m.r / 255, g: m.g / 255, b: m.b / 255 }
}

/** Map a pixel's brightness L (0..1) to a colour along the 3-stop ramp. */
function rampColor(theme: Theme, L: number): RGB {
  const lo = hex(theme.ramp[0]), mid = hex(theme.ramp[1]), hi = hex(theme.ramp[2])
  if (L <= 0.5) {
    const t = L / 0.5
    return { r: lerp(lo.r, mid.r, t), g: lerp(lo.g, mid.g, t), b: lerp(lo.b, mid.b, t) }
  }
  const t = (L - 0.5) / 0.5
  return { r: lerp(mid.r, hi.r, t), g: lerp(mid.g, hi.g, t), b: lerp(mid.b, hi.b, t) }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image()
    im.onload = () => res(im)
    im.onerror = () => rej(new Error('image decode failed'))
    im.src = src
  })
}

/** Gradient-map one image's pixels by luminance onto the theme ramp. `amount` blends toward the
 *  recoloured result (1 = full recolour, keeping original alpha). Returns a PNG data URL. */
async function recolorImageSrc(src: string, theme: Theme, amount = 1): Promise<string> {
  const im = await loadImage(src)
  const c = document.createElement('canvas')
  c.width = im.naturalWidth || im.width
  c.height = im.naturalHeight || im.height
  const ctx = c.getContext('2d')!
  ctx.drawImage(im, 0, 0)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]
    if (a === 0) continue
    const L = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
    const t = rampColor(theme, L)
    d[i] = Math.round(lerp(d[i], t.r, amount))
    d[i + 1] = Math.round(lerp(d[i + 1], t.g, amount))
    d[i + 2] = Math.round(lerp(d[i + 2], t.b, amount))
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}

/** Image ids that are actual ART (referenced by a non-additive, non-clip slot) — i.e. NOT the
 *  white glow/sparkle/ray FX images, which we tint via slot colour instead of recolouring. */
function artImageIds(doc: SkeletonDoc): Set<string> {
  const ids = new Set<string>()
  for (const s of doc.slots) {
    if (s.imageId && !s.clip && s.blend !== 'additive') ids.add(s.imageId)
  }
  return ids
}

/** Apply a recolor theme to every art image + tint additive FX slots to the accent. Returns a new doc. */
export async function applyThemeToDoc(doc: SkeletonDoc, themeId: string): Promise<SkeletonDoc> {
  const theme = THEMES.find((t) => t.id === themeId)
  if (!theme) return doc
  const artIds = artImageIds(doc)
  const accent = themeAccent(theme)

  const images: ImageAsset[] = await Promise.all(
    doc.images.map(async (im) => {
      if (!artIds.has(im.id)) return im
      const base = im.themeBase ?? im.src // first apply stashes the original
      const src = await recolorImageSrc(base, theme, 1)
      return { ...im, themeBase: base, src }
    }),
  )

  const slots: Slot[] = doc.slots.map((s) =>
    s.blend === 'additive' && s.imageId
      ? { ...s, color: { ...(s.color ?? { r: 1, g: 1, b: 1, a: 1 }), r: accent.r, g: accent.g, b: accent.b } }
      : s,
  )

  return { ...doc, images, slots, theme: themeId }
}

/** Remove the recolor theme: restore every image from its stashed original and reset FX tints to white. */
export function clearThemeFromDoc(doc: SkeletonDoc): SkeletonDoc {
  const images = doc.images.map((im) => {
    if (!im.themeBase) return im
    const { themeBase, ...rest } = im
    void themeBase
    return { ...rest, src: im.themeBase! }
  })
  const slots = doc.slots.map((s) =>
    s.blend === 'additive' && s.color
      ? { ...s, color: { ...s.color, r: 1, g: 1, b: 1 } }
      : s,
  )
  const { theme, ...rest } = doc
  void theme
  return { ...rest, images, slots }
}
