import type { ImageAsset } from '../types'

export interface AtlasPlacement {
  id: string
  name: string
  x: number
  y: number
  w: number
  h: number
}

export interface AtlasLayout {
  width: number
  height: number
  placements: AtlasPlacement[]
}

/**
 * Pack images into a single atlas using a shelf (next-fit-decreasing-height)
 * algorithm. Simple and fast; good enough for a few dozen parts.
 */
export function packImages(images: ImageAsset[], padding = 2, maxWidth = 2048): AtlasLayout {
  const items = images
    .map((i) => ({ id: i.id, name: i.name, w: i.width + padding * 2, h: i.height + padding * 2 }))
    .sort((a, b) => b.h - a.h)

  let x = 0
  let y = 0
  let shelfH = 0
  let atlasW = 0
  const placements: AtlasPlacement[] = []

  for (const it of items) {
    if (x > 0 && x + it.w > maxWidth) {
      x = 0
      y += shelfH
      shelfH = 0
    }
    placements.push({
      id: it.id,
      name: it.name,
      x: x + padding,
      y: y + padding,
      w: it.w - padding * 2,
      h: it.h - padding * 2,
    })
    x += it.w
    shelfH = Math.max(shelfH, it.h)
    atlasW = Math.max(atlasW, x)
  }

  return { width: Math.max(1, atlasW), height: Math.max(1, y + shelfH), placements }
}

/**
 * Pack images across one or more pages, each capped at `maxWidth`×`maxHeight` (default
 * 2048×2048 — the safe GPU texture-size baseline). A single oversized part still gets a
 * page sized to fit it rather than being dropped. Used for the Spine atlas export so large
 * projects split into multiple texture pages instead of producing one runtime-breaking
 * oversized PNG.
 */
export function packImagesMultiPage(
  images: ImageAsset[],
  padding = 2,
  maxWidth = 2048,
  maxHeight = 2048,
): AtlasLayout[] {
  const items = images
    .map((i) => ({ id: i.id, name: i.name, w: i.width + padding * 2, h: i.height + padding * 2 }))
    .sort((a, b) => b.h - a.h)

  const pages: AtlasLayout[] = []
  let x = 0
  let y = 0
  let shelfH = 0
  let atlasW = 0
  let placements: AtlasPlacement[] = []

  const flush = () => {
    if (placements.length) pages.push({ width: Math.max(1, atlasW), height: Math.max(1, y + shelfH), placements })
    x = 0
    y = 0
    shelfH = 0
    atlasW = 0
    placements = []
  }

  for (const it of items) {
    if (x > 0 && x + it.w > maxWidth) {
      x = 0
      y += shelfH
      shelfH = 0
    }
    // start a fresh page once this row would overflow the page height — but never on an
    // empty page, so one oversized item still lands somewhere instead of looping forever
    if (y > 0 && y + it.h > maxHeight) flush()

    placements.push({
      id: it.id,
      name: it.name,
      x: x + padding,
      y: y + padding,
      w: it.w - padding * 2,
      h: it.h - padding * 2,
    })
    x += it.w
    shelfH = Math.max(shelfH, it.h)
    atlasW = Math.max(atlasW, x)
  }
  flush()

  return pages.length ? pages : [{ width: 1, height: 1, placements: [] }]
}

/**
 * Edge-extrude (alpha bleed) a cutout image into a tile with a `pad`-px transparent
 * margin around it. A linear-filtered atlas samples the edge texel against its
 * neighbour; if that neighbour is transparent black it produces a dark, fuzzy
 * fringe. Bleeding the part's own edge colour outward into the margin removes it.
 *
 * The part is drawn centred at (pad, pad); each pass smears the existing pixels 1px
 * outward via `destination-over` (which only fills still-transparent pixels, so the
 * opaque art is never touched and anti-aliased edges keep their ramp — now over solid
 * colour instead of black). Returns a (w+2·pad)×(h+2·pad) canvas.
 */
export function extrudeTile(
  img: CanvasImageSource,
  w: number,
  h: number,
  pad: number,
): HTMLCanvasElement {
  const cv = document.createElement('canvas')
  cv.width = w + pad * 2
  cv.height = h + pad * 2
  const c = cv.getContext('2d')!
  c.imageSmoothingEnabled = false
  c.drawImage(img, pad, pad, w, h)
  for (let i = 0; i < pad; i++) {
    c.globalCompositeOperation = 'destination-over'
    c.drawImage(cv, -1, 0)
    c.drawImage(cv, 1, 0)
    c.drawImage(cv, 0, -1)
    c.drawImage(cv, 0, 1)
  }
  c.globalCompositeOperation = 'source-over'
  return cv
}
