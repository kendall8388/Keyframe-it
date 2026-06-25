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
