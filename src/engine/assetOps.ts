// Pure canvas operations on image assets — background removal, fringe cleanup, trimming,
// sprite-sheet detection and slicing. Shared by the agent API (window.keyframe) so scripts
// and AI agents can clean up art and slice sheets without driving the editor UI.

/** Decode a data-URL / URL into a canvas at native size. */
export function loadAssetCanvas(src: string): Promise<HTMLCanvasElement> {
  return new Promise((res, rej) => {
    const im = new Image()
    im.onload = () => {
      const c = document.createElement('canvas')
      c.width = im.naturalWidth
      c.height = im.naturalHeight
      c.getContext('2d')!.drawImage(im, 0, 0)
      res(c)
    }
    im.onerror = () => rej(new Error('image decode failed'))
    im.src = src
  })
}

const ctxOf = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!

/** Flood-remove similar colour from seed points (default: all four corners — classic
 *  "remove the background" for sprites exported on a solid colour). */
export function removeBackground(c: HTMLCanvasElement, opts: { points?: { x: number; y: number }[]; tolerance?: number } = {}): number {
  const w = c.width, h = c.height
  const ctx = ctxOf(c)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const tol = opts.tolerance ?? 40
  const tolSq = 3 * tol * tol
  const seeds = opts.points ?? [
    { x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: 0, y: h - 1 }, { x: w - 1, y: h - 1 },
  ]
  const visited = new Uint8Array(w * h)
  const stack: number[] = []
  let removed = 0
  for (const s of seeds) {
    const sx = Math.max(0, Math.min(w - 1, Math.round(s.x)))
    const sy = Math.max(0, Math.min(h - 1, Math.round(s.y)))
    const si = (sy * w + sx) * 4
    if (d[si + 3] === 0) continue // already transparent
    const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3]
    stack.push(sy * w + sx)
    while (stack.length) {
      const p = stack.pop()!
      if (visited[p]) continue
      visited[p] = 1
      const o = p * 4
      const dr = d[o] - tr, dg = d[o + 1] - tg, db = d[o + 2] - tb, da = d[o + 3] - ta
      if (dr * dr + dg * dg + db * db + da * da > tolSq) continue
      d[o + 3] = 0
      removed++
      const x = p % w, y = (p / w) | 0
      if (x > 0) stack.push(p - 1)
      if (x < w - 1) stack.push(p + 1)
      if (y > 0) stack.push(p - w)
      if (y < h - 1) stack.push(p + w)
    }
  }
  if (removed) ctx.putImageData(img, 0, 0)
  return removed
}

/** Defringe: drop faint pixels, then erode `edgePx` off every edge bordering transparency —
 *  removes leftover anti-aliased halos (same approach as the image editor's Clean edges). */
export function cleanEdges(c: HTMLCanvasElement, edgePx = 1, faintAlpha = 36): void {
  const w = c.width, h = c.height
  const ctx = ctxOf(c)
  const img = ctx.getImageData(0, 0, w, h)
  const a = img.data
  const op = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) op[i] = a[i * 4 + 3] > faintAlpha ? 1 : 0
  for (let k = 0; k < Math.max(0, Math.round(edgePx)); k++) {
    const nx = op.slice()
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (!op[i]) continue
        if ((x > 0 && !op[i - 1]) || (x < w - 1 && !op[i + 1]) || (y > 0 && !op[i - w]) || (y < h - 1 && !op[i + w])) nx[i] = 0
      }
    op.set(nx)
  }
  for (let i = 0; i < w * h; i++) if (!op[i]) a[i * 4 + 3] = 0
  ctx.putImageData(img, 0, 0)
}

/** Crop transparent margins (returns the same canvas if nothing to trim / fully empty). */
export function trimCanvas(c: HTMLCanvasElement, margin = 0): HTMLCanvasElement {
  const w = c.width, h = c.height
  const d = ctxOf(c).getImageData(0, 0, w, h).data
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
  if (maxX < 0) return c
  minX = Math.max(0, minX - margin)
  minY = Math.max(0, minY - margin)
  maxX = Math.min(w - 1, maxX + margin)
  maxY = Math.min(h - 1, maxY + margin)
  if (minX === 0 && minY === 0 && maxX === w - 1 && maxY === h - 1) return c
  const out = document.createElement('canvas')
  out.width = maxX - minX + 1
  out.height = maxY - minY + 1
  out.getContext('2d')!.drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

export interface SpriteRect {
  x: number
  y: number
  w: number
  h: number
  parts?: number // how many connected components merged into this box
  textLike?: boolean // looks like a caption/label (many small parts, wide & flat) — not art
}

/** Detect the disconnected sprites in a sheet: connected alpha components → merged bounding
 *  rects. `gap` merges components whose boxes sit within that many px of each other (a sprite's
 *  detached pieces, e.g. a dot over an i). Sorted top-to-bottom then left-to-right.
 *  Boxes built from MANY merged parts with a wide-flat shape are flagged `textLike` —
 *  expression/asset sheets usually carry caption text that isn't art. */
export function detectSpriteRects(c: HTMLCanvasElement, opts: { minSize?: number; alpha?: number; gap?: number } = {}): SpriteRect[] {
  const w = c.width, h = c.height
  const minSize = opts.minSize ?? 12
  const thr = opts.alpha ?? 8
  const gap = opts.gap ?? 6
  const d = ctxOf(c).getImageData(0, 0, w, h).data
  const label = new Int32Array(w * h)
  const rects: SpriteRect[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (label[start] || d[start * 4 + 3] <= thr) continue
    const id = rects.length + 1
    let minX = w, minY = h, maxX = -1, maxY = -1
    stack.length = 0
    stack.push(start)
    label[start] = id
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w, y = (p / w) | 0
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx2 = x + dx, ny2 = y + dy
          if (nx2 < 0 || ny2 < 0 || nx2 >= w || ny2 >= h) continue
          const q = ny2 * w + nx2
          if (!label[q] && d[q * 4 + 3] > thr) { label[q] = id; stack.push(q) }
        }
    }
    rects.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, parts: 1 })
  }
  // merge near/overlapping boxes (within `gap`) until stable
  let merged = true
  while (merged) {
    merged = false
    outer: for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j]
        if (a.x - gap < b.x + b.w && b.x - gap < a.x + a.w && a.y - gap < b.y + b.h && b.y - gap < a.y + a.h) {
          const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
          rects[i] = {
            x, y,
            w: Math.max(a.x + a.w, b.x + b.w) - x,
            h: Math.max(a.y + a.h, b.y + b.h) - y,
            parts: (a.parts ?? 1) + (b.parts ?? 1),
          }
          rects.splice(j, 1)
          merged = true
          break outer
        }
      }
  }
  const kept = rects
    .filter((r) => r.w >= minSize && r.h >= minSize)
    .sort((a, b) => (Math.abs(a.y - b.y) > Math.max(a.h, b.h) * 0.5 ? a.y - b.y : a.x - b.x))
  // caption text = a run of merged letter components, much wider than tall, and small next to
  // the real art. A single-component wide sprite (a lying sword) is NOT flagged.
  const maxArea = Math.max(1, ...kept.map((r) => r.w * r.h))
  for (const r of kept) {
    r.textLike = (r.parts ?? 1) >= 3 && r.w / r.h >= 2.2 && r.w * r.h <= maxArea * 0.6
  }
  return kept
}

/** Cut rects out of a sheet into their own canvases. */
export function sliceRects(c: HTMLCanvasElement, rects: SpriteRect[]): HTMLCanvasElement[] {
  return rects.map((r) => {
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(r.w))
    out.height = Math.max(1, Math.round(r.h))
    out.getContext('2d')!.drawImage(c, Math.round(r.x), Math.round(r.y), out.width, out.height, 0, 0, out.width, out.height)
    return out
  })
}
