import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { outlineFromMask } from '../engine/trace'

type SliceShape = 'rect' | 'ellipse' | 'lasso'
interface Slice {
  id: string
  x: number // SOURCE-pixel coords (the sheet's own pixels — zoom-independent)
  y: number
  w: number
  h: number
  name: string
  shape?: SliceShape // default 'rect'; ellipse/lasso mask the crop to the shape
  pts?: { x: number; y: number }[] // lasso outline, absolute source px
  mask?: HTMLCanvasElement // wand: exact pixel mask (bbox-sized) — crop uses this, pts is display-only
  maskUrl?: string // wand: tinted mask preview for the overlay
}
interface Box {
  x: number
  y: number
  w: number
  h: number
} // source-pixel coords

const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** 4-neighbour binary erosion (1px). Border pixels always erode. */
function erode1(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const q = y * w + x
      if (m[q] && m[q - 1] && m[q + 1] && m[q - w] && m[q + w]) out[q] = 1
    }
  }
  return out
}

/** 4-neighbour binary dilation (1px). */
function dilate1(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const q = y * w + x
      if (
        m[q] ||
        (x > 0 && m[q - 1]) ||
        (x < w - 1 && m[q + 1]) ||
        (y > 0 && m[q - w]) ||
        (y < h - 1 && m[q + w])
      )
        out[q] = 1
    }
  }
  return out
}

/** Flood the 4-connected component of `m` containing `seed` into a fresh mask. */
function component(m: Uint8Array, w: number, h: number, seed: number): Uint8Array {
  const out = new Uint8Array(m.length)
  const stack = [seed]
  out[seed] = 1
  while (stack.length) {
    const q = stack.pop()!
    const qx = q % w, qy = (q / w) | 0
    if (qx > 0 && m[q - 1] && !out[q - 1]) { out[q - 1] = 1; stack.push(q - 1) }
    if (qx < w - 1 && m[q + 1] && !out[q + 1]) { out[q + 1] = 1; stack.push(q + 1) }
    if (qy > 0 && m[q - w] && !out[q - w]) { out[q - w] = 1; stack.push(q - w) }
    if (qy < h - 1 && m[q + w] && !out[q + w]) { out[q + w] = 1; stack.push(q + w) }
  }
  return out
}

/** Translate a slice (and its lasso outline, if any) by a delta. */
const shifted = (s: Slice, dx: number, dy: number): Slice => ({
  ...s,
  x: s.x + dx,
  y: s.y + dy,
  pts: s.pts?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
})

const HANDLE = 12 // px grab radius for the resize corner (screen px, zoom-independent)

/** Read a loaded image's pixels once. */
function getPixels(img: HTMLImageElement, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, w, h).data
}

/** Auto-detect sprite islands: flood-fill connected non-background pixels and box each
 * group. Background = transparent, or (if the sheet has opaque corners) the corner colour. */
function autoDetectBoxes(d: Uint8ClampedArray, w: number, h: number): Box[] {
  const cornerOpaque = d[3] >= 16 && d[(w - 1) * 4 + 3] >= 16
  const bg = cornerOpaque ? [d[0], d[1], d[2]] : null
  const TOL = 3 * 26 * 26
  const isBg = (p: number) => {
    const i = p * 4
    if (d[i + 3] < 16) return true
    if (!bg) return false
    const dr = d[i] - bg[0],
      dg = d[i + 1] - bg[1],
      db = d[i + 2] - bg[2]
    return dr * dr + dg * dg + db * db < TOL
  }
  const visited = new Uint8Array(w * h)
  const stack: number[] = []
  const boxes: Box[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x
      if (visited[start] || isBg(start)) continue
      let minX = x,
        minY = y,
        maxX = x,
        maxY = y,
        count = 0
      stack.length = 0
      stack.push(start)
      while (stack.length) {
        const q = stack.pop()!
        if (visited[q]) continue
        visited[q] = 1
        if (isBg(q)) continue
        const qx = q % w
        const qy = (q / w) | 0
        count++
        if (qx < minX) minX = qx
        if (qx > maxX) maxX = qx
        if (qy < minY) minY = qy
        if (qy > maxY) maxY = qy
        if (qx > 0) stack.push(q - 1)
        if (qx < w - 1) stack.push(q + 1)
        if (qy > 0) stack.push(q - w)
        if (qy < h - 1) stack.push(q + w)
      }
      if (count >= 48 && maxX - minX >= 4 && maxY - minY >= 4) {
        boxes.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 })
      }
    }
  }
  return boxes.sort((a, b) => a.y - b.y || a.x - b.x)
}


/**
 * Modal to cut a sprite/part sheet into individual images. Draw boxes, auto-detect
 * sprites, or slice a uniform grid; move/resize boxes; optionally trim each to content.
 * The stage zooms (wheel, around the cursor) and pans (Space or middle-drag) so big
 * sheets can be sliced precisely; arrows nudge the selected box by a source pixel.
 */
export function ImageSlicer() {
  const src = useStore((s) => s.slicerSrc)
  const close = useStore((s) => s.closeSlicer)
  const addImage = useStore((s) => s.addImage)
  const importLayers = useStore((s) => s.importLayers)
  const assembleParts = useStore((s) => s.assembleParts)
  const openImageEditorSrc = useStore((s) => s.openImageEditorSrc)
  const openSlicer = useStore((s) => s.openSlicer)

  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [slices, setSlices] = useState<Slice[]>([])
  const [draft, setDraft] = useState<Slice | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [trim, setTrim] = useState(true)
  // 'scene' (default) puts parts straight into the scene; 'library' just stores assets
  const [addMode, setAddMode] = useState<'scene' | 'rig' | 'assemble' | 'library'>('scene')
  const [rows, setRows] = useState(2)
  const [cols, setCols] = useState(4)
  // shape used when drawing a new slice: box, oval, freehand lasso, or magic wand
  // (wand click flood-fills similar colour and becomes a lasso slice)
  const [drawTool, setDrawTool] = useState<SliceShape | 'wand'>('rect')
  const [wandTol, setWandTol] = useState(24)
  // stage view: zoom + pan (screen px), fitted to the viewport when the sheet loads
  const [view, setView] = useState({ z: 1, px: 0, py: 0 })
  const [spaceDown, setSpaceDown] = useState(false)

  const draftRef = useRef<Slice | null>(null)
  const lassoRef = useRef<{ x: number; y: number }[]>([])
  const inter = useRef<
    | { mode: 'draw' | 'move' | 'resize'; id?: string; sx: number; sy: number; orig?: Slice; tool?: SliceShape; op?: 'add' | 'sub' }
    | { mode: 'pan'; sx: number; sy: number; px0: number; py0: number }
    | null
  >(null)
  const pixels = useRef<Uint8ClampedArray | null>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const counter = useRef(1)

  const natW = img?.naturalWidth ?? 1
  const natH = img?.naturalHeight ?? 1

  const fitView = (image?: HTMLImageElement | null) => {
    const el = areaRef.current
    const im = image ?? img
    if (!el || !im) return
    const r = el.getBoundingClientRect()
    const w = im.naturalWidth
    const h = im.naturalHeight
    const z = Math.min((r.width - 24) / w, (r.height - 24) / h, 4)
    setView({ z, px: (r.width - w * z) / 2, py: (r.height - h * z) / 2 })
  }

  useEffect(() => {
    if (!src) return
    const i = new Image()
    i.onload = () => {
      setImg(i)
      pixels.current = getPixels(i, i.naturalWidth, i.naturalHeight)
      // fit once the modal has laid out
      requestAnimationFrame(() => fitView(i))
    }
    i.src = src
    setSlices([])
    setDraft(null)
    setSelectedId(null)
    counter.current = 1
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src])

  // Space = temporary pan; arrows nudge the selected box (Shift = 10px); Delete removes it
  useEffect(() => {
    if (!src) return
    const isField = (t: EventTarget | null) => {
      const n = (t as HTMLElement)?.tagName
      return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT'
    }
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isField(e.target)) { e.preventDefault(); setSpaceDown(true); return }
      if (isField(e.target)) return
      if (!selectedId) return
      const step = e.shiftKey ? 10 : 1
      const nudge = (dx: number, dy: number) => {
        e.preventDefault()
        setSlices((prev) => prev.map((s) => {
          if (s.id !== selectedId) return s
          const nx = clamp(s.x + dx, 0, natW - s.w)
          const ny = clamp(s.y + dy, 0, natH - s.h)
          return shifted(s, nx - s.x, ny - s.y)
        }))
      }
      if (e.key === 'ArrowLeft') nudge(-step, 0)
      else if (e.key === 'ArrowRight') nudge(step, 0)
      else if (e.key === 'ArrowUp') nudge(0, -step)
      else if (e.key === 'ArrowDown') nudge(0, step)
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        setSlices((prev) => prev.filter((s) => s.id !== selectedId))
        setSelectedId(null)
      }
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [src, selectedId, natW, natH])

  // wheel = zoom around the cursor (native listener: React's onWheel is passive and can't preventDefault)
  useEffect(() => {
    const el = areaRef.current
    if (!el || !src) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      // functional update so rapid wheel events within one frame compound correctly
      setView((v) => {
        const z = clamp(v.z * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 0.02, 12)
        const sx = (mx - v.px) / v.z // keep the source point under the cursor fixed
        const sy = (my - v.py) / v.z
        return { z, px: mx - sx * z, py: my - sy * z }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [src, img])

  if (!src) return null

  const toLocal = (e: React.PointerEvent) => {
    const r = areaRef.current!.getBoundingClientRect()
    return {
      x: clamp((e.clientX - r.left - view.px) / view.z, 0, natW),
      y: clamp((e.clientY - r.top - view.py) / view.z, 0, natH),
    }
  }
  const setDraftBoth = (d: Slice | null) => {
    draftRef.current = d
    setDraft(d)
  }
  const update = (id: string, patch: Partial<Slice>) =>
    setSlices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  // turn source-pixel boxes into named slices
  const fromBoxes = (boxes: Box[], prefix: string) =>
    setSlices(boxes.map((b, i) => ({ id: uid(), ...b, name: `${prefix}${i + 1}` })))

  const autoDetect = () => {
    if (!pixels.current) return
    const boxes = autoDetectBoxes(pixels.current, natW, natH)
    if (boxes.length) {
      fromBoxes(boxes, 'part')
      counter.current = boxes.length + 1
    }
  }

  const gridSlice = () => {
    const d = pixels.current
    const cw = natW / cols
    const ch = natH / rows
    const boxes: Box[] = []
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const bx = Math.round(c * cw)
        const by = Math.round(r * ch)
        const bw = Math.round((c + 1) * cw) - bx
        const bh = Math.round((r + 1) * ch) - by
        // skip empty cells (no opaque pixels) so blank grid slots don't become parts
        if (d) {
          let any = false
          for (let y = by; y < by + bh && !any; y += 2)
            for (let x = bx; x < bx + bw; x += 2)
              if (d[(y * natW + x) * 4 + 3] > 12) {
                any = true
                break
              }
          if (!any) continue
        }
        boxes.push({ x: bx, y: by, w: bw, h: bh })
      }
    }
    if (boxes.length) {
      fromBoxes(boxes, 'cell')
      counter.current = boxes.length + 1
    }
  }

  // ---- combining selections: any slice rasterizes to a mask, so "add to part" is a union ----
  const sliceMaskCanvas = (sl: Slice): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(sl.w))
    c.height = Math.max(1, Math.round(sl.h))
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    if (sl.mask) {
      g.drawImage(sl.mask, 0, 0, sl.mask.width, sl.mask.height, 0, 0, c.width, c.height)
    } else if (sl.shape === 'ellipse') {
      g.beginPath()
      g.ellipse(c.width / 2, c.height / 2, c.width / 2, c.height / 2, 0, 0, Math.PI * 2)
      g.fill()
    } else if (sl.shape === 'lasso' && sl.pts && sl.pts.length >= 3) {
      g.beginPath()
      sl.pts.forEach((p, i) => (i ? g.lineTo(p.x - sl.x, p.y - sl.y) : g.moveTo(p.x - sl.x, p.y - sl.y)))
      g.closePath()
      g.fill()
    } else {
      g.fillRect(0, 0, c.width, c.height)
    }
    return c
  }
  const tintOf = (mask: HTMLCanvasElement): string => {
    const t = document.createElement('canvas')
    t.width = mask.width
    t.height = mask.height
    const g = t.getContext('2d')!
    g.drawImage(mask, 0, 0)
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = '#ffcc33'
    g.fillRect(0, 0, t.width, t.height)
    return t.toDataURL()
  }
  /** Union a new region (mask + its source-px box) into an existing slice → one combined part. */
  const unionInto = (base: Slice, addMask: HTMLCanvasElement, ax: number, ay: number, aw: number, ah: number): Slice => {
    const nx = Math.min(base.x, ax)
    const ny = Math.min(base.y, ay)
    const nw = Math.max(base.x + base.w, ax + aw) - nx
    const nh = Math.max(base.y + base.h, ay + ah) - ny
    const mc = document.createElement('canvas')
    mc.width = Math.max(1, Math.round(nw))
    mc.height = Math.max(1, Math.round(nh))
    const g = mc.getContext('2d')!
    g.drawImage(sliceMaskCanvas(base), base.x - nx, base.y - ny, base.w, base.h)
    g.drawImage(addMask, ax - nx, ay - ny, aw, ah)
    return { ...base, x: nx, y: ny, w: nw, h: nh, shape: 'lasso', pts: undefined, mask: mc, maskUrl: tintOf(mc) }
  }

  /** Carve a region out of an existing slice; returns null if nothing remains. */
  const subtractFrom = (base: Slice, subMask: HTMLCanvasElement, ax: number, ay: number, aw: number, ah: number): Slice | null => {
    const mc = document.createElement('canvas')
    mc.width = Math.max(1, Math.round(base.w))
    mc.height = Math.max(1, Math.round(base.h))
    const g = mc.getContext('2d')!
    g.drawImage(sliceMaskCanvas(base), 0, 0)
    g.globalCompositeOperation = 'destination-out'
    g.drawImage(subMask, ax - base.x, ay - base.y, aw, ah)
    // re-tighten the bbox around what's left
    const d = g.getImageData(0, 0, mc.width, mc.height).data
    let minX = mc.width, minY = mc.height, maxX = -1, maxY = -1
    for (let y = 0; y < mc.height; y++) {
      for (let x = 0; x < mc.width; x++) {
        if (d[(y * mc.width + x) * 4 + 3] > 64) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < 0) return null
    const tw = maxX - minX + 1, th = maxY - minY + 1
    const tight = document.createElement('canvas')
    tight.width = tw
    tight.height = th
    tight.getContext('2d')!.drawImage(mc, -minX, -minY)
    return { ...base, x: base.x + minX, y: base.y + minY, w: tw, h: th, shape: 'lasso', pts: undefined, mask: tight, maskUrl: tintOf(tight) }
  }
  /** Apply a subtract result to the slice list (drop the part if it emptied). */
  const applySubtract = (id: string, res: Slice | null) => {
    setSlices((prev) => (res ? prev.map((s) => (s.id === id ? res : s)) : prev.filter((s) => s.id !== id)))
    if (!res) setSelectedId(null)
  }

  // magic wand: flood-fill contiguous similar colour from the clicked pixel, trace
  // the region's outline, and add it as a lasso slice cut exactly to the part
  const wandAt = (p: { x: number; y: number }, merge = false, subtract = false) => {
    const d = pixels.current
    if (!d) return
    const sx = Math.floor(clamp(p.x, 0, natW - 1))
    const sy = Math.floor(clamp(p.y, 0, natH - 1))
    const si = (sy * natW + sx) * 4
    if (d[si + 3] < 16) return // clicked transparent background
    // reference colour = 3×3 average around the click, so an antialiased pixel
    // under the cursor doesn't skew what "similar" means
    let sr = 0, sg = 0, sb = 0, sn = 0
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nx = sx + ox, ny = sy + oy
        if (nx < 0 || ny < 0 || nx >= natW || ny >= natH) continue
        const i = (ny * natW + nx) * 4
        if (d[i + 3] < 16) continue
        sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; sn++
      }
    }
    sr /= sn; sg /= sn; sb /= sn
    // per-channel tolerance (Photoshop-style): much stricter on same-hue shades
    // than a euclidean distance, so neighbouring faces of a shape don't merge
    const match = (q: number) => {
      const i = q * 4
      if (d[i + 3] < 16) return false
      return (
        Math.abs(d[i] - sr) <= wandTol &&
        Math.abs(d[i + 1] - sg) <= wandTol &&
        Math.abs(d[i + 2] - sb) <= wandTol
      )
    }
    const seed = sy * natW + sx
    const flood = new Uint8Array(natW * natH)
    const stack = [seed]
    flood[seed] = 1
    while (stack.length) {
      const q = stack.pop()!
      const qx = q % natW, qy = (q / natW) | 0
      if (qx > 0 && !flood[q - 1] && match(q - 1)) { flood[q - 1] = 1; stack.push(q - 1) }
      if (qx < natW - 1 && !flood[q + 1] && match(q + 1)) { flood[q + 1] = 1; stack.push(q + 1) }
      if (qy > 0 && !flood[q - natW] && match(q - natW)) { flood[q - natW] = 1; stack.push(q - natW) }
      if (qy < natH - 1 && !flood[q + natW] && match(q + natW)) { flood[q + natW] = 1; stack.push(q + natW) }
    }
    // morphological opening: erode 1px to cut thin corner bridges between same-colour
    // areas, keep only the piece under the click, then grow back within the flood —
    // so clicking one face of a shape selects that face, not everything it touches
    const eroded = erode1(flood, natW, natH)
    let s2 = -1
    outer: for (let r = 0; r <= 3 && s2 < 0; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          const nx = sx + ox, ny = sy + oy
          if (nx < 0 || ny < 0 || nx >= natW || ny >= natH) continue
          if (eroded[ny * natW + nx]) { s2 = ny * natW + nx; break outer }
        }
      }
    }
    let mask: Uint8Array
    if (s2 >= 0) {
      const core = component(eroded, natW, natH, s2)
      const grown = dilate1(core, natW, natH)
      for (let i = 0; i < grown.length; i++) grown[i] = grown[i] && flood[i] ? 1 : 0
      mask = dilate1(grown, natW, natH) // 1px past the flood covers the antialiased fringe
    } else {
      mask = dilate1(flood, natW, natH) // region thinner than 2px everywhere — keep it all
    }
    const maskSeed = mask[seed] ? seed : s2 >= 0 ? s2 : seed
    const pts = outlineFromMask(mask, natW, natH, maskSeed)
    if (pts.length < 3) return
    // bbox from the mask itself (pts hug the outer contour but the crop uses the mask)
    let minX = natW, minY = natH, maxX = -1, maxY = -1
    for (let y = 0; y < natH; y++) {
      for (let x = 0; x < natW; x++) {
        if (mask[y * natW + x]) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX - minX <= 3 || maxY - minY <= 3) return
    const bw = maxX - minX + 1, bh = maxY - minY + 1
    // exact pixel mask (bbox-sized) — the crop applies THIS, so holes stay holes
    const mc = document.createElement('canvas')
    mc.width = bw
    mc.height = bh
    const mimg = mc.getContext('2d')!.createImageData(bw, bh)
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        if (mask[(minY + y) * natW + minX + x]) {
          const i = (y * bw + x) * 4
          mimg.data[i] = mimg.data[i + 1] = mimg.data[i + 2] = mimg.data[i + 3] = 255
        }
      }
    }
    mc.getContext('2d')!.putImageData(mimg, 0, 0)
    // Shift-click with a part selected adds this region to it; Alt-click carves it out
    const cur = merge || subtract ? slices.find((s) => s.id === selectedId) : undefined
    if (cur && subtract) {
      applySubtract(cur.id, subtractFrom(cur, mc, minX, minY, bw, bh))
      return
    }
    if (cur) {
      const merged = unionInto(cur, mc, minX, minY, bw, bh)
      setSlices((prev) => prev.map((s) => (s.id === cur.id ? merged : s)))
      return
    }
    const id = uid()
    const name = `part${counter.current++}` // named outside the updater: StrictMode runs updaters twice
    setSlices((prev) => [...prev, {
      id, x: minX, y: minY, w: bw, h: bh,
      name, shape: 'lasso' as const, pts, mask: mc, maskUrl: tintOf(mc),
    }])
    setSelectedId(id)
  }

  // ---- pointer interaction: draw new, move/resize an existing box, or pan the view ----
  const nearHandle = (s: Slice, p: { x: number; y: number }) =>
    Math.hypot((p.x - (s.x + s.w)) * view.z, (p.y - (s.y + s.h)) * view.z) < HANDLE
  const inside = (s: Slice, p: { x: number; y: number }) =>
    p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h

  const onDown = (e: React.PointerEvent) => {
    areaRef.current!.setPointerCapture(e.pointerId)
    if (e.button === 1 || spaceDown) {
      inter.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, px0: view.px, py0: view.py }
      return
    }
    const p = toLocal(e)
    if (drawTool === 'wand') {
      // wand always selects a region — switch to Box/Oval/Lasso to move existing slices.
      // Shift-click adds the region to the selected part; Alt-click carves it out.
      wandAt(p, e.shiftKey, e.altKey)
      return
    }
    // Shift with a part selected = add the drawn shape to it, Alt = carve it out;
    // both skip move/resize hits so drawing over the part doesn't drag it
    const op = selectedId ? (e.shiftKey ? ('add' as const) : e.altKey ? ('sub' as const) : undefined) : undefined
    if (!op) {
      for (const s of [...slices].reverse()) {
        if (nearHandle(s, p)) {
          inter.current = { mode: 'resize', id: s.id, sx: p.x, sy: p.y, orig: { ...s } }
          setSelectedId(s.id)
          return
        }
      }
      for (const s of [...slices].reverse()) {
        if (inside(s, p)) {
          inter.current = { mode: 'move', id: s.id, sx: p.x, sy: p.y, orig: { ...s } }
          setSelectedId(s.id)
          return
        }
      }
    }
    inter.current = { mode: 'draw', sx: p.x, sy: p.y, tool: drawTool, op }
    if (!op) setSelectedId(null)
    if (drawTool === 'lasso') {
      lassoRef.current = [p]
      setDraftBoth({ id: '', x: p.x, y: p.y, w: 0, h: 0, name: '', shape: 'lasso', pts: [p] })
    } else {
      setDraftBoth({ id: '', x: p.x, y: p.y, w: 0, h: 0, name: '', shape: drawTool })
    }
  }
  const onMove = (e: React.PointerEvent) => {
    const it = inter.current
    if (!it) return
    if (it.mode === 'pan') {
      setView((v) => ({ ...v, px: it.px0 + (e.clientX - it.sx), py: it.py0 + (e.clientY - it.sy) }))
      return
    }
    const p = toLocal(e)
    if (it.mode === 'draw') {
      if (it.tool === 'lasso') {
        const pts = lassoRef.current
        const last = pts[pts.length - 1]
        // decimate by screen distance so zoomed-out strokes don't collect noise
        if (Math.hypot((p.x - last.x) * view.z, (p.y - last.y) * view.z) >= 2) pts.push(p)
        let minX = pts[0].x, minY = pts[0].y, maxX = pts[0].x, maxY = pts[0].y
        for (const q of pts) {
          if (q.x < minX) minX = q.x
          if (q.x > maxX) maxX = q.x
          if (q.y < minY) minY = q.y
          if (q.y > maxY) maxY = q.y
        }
        setDraftBoth({
          id: '', x: minX, y: minY, w: maxX - minX, h: maxY - minY, name: '',
          shape: 'lasso', pts: [...pts],
        })
      } else {
        // Ctrl/⌘ locks the aspect — a perfect circle (Oval) or square (Box).
        // (Shift is taken: it adds the shape to the selected part.)
        let px = p.x, py = p.y
        if (e.ctrlKey || e.metaKey) {
          const side = Math.max(Math.abs(p.x - it.sx), Math.abs(p.y - it.sy))
          px = it.sx + (p.x >= it.sx ? side : -side)
          py = it.sy + (p.y >= it.sy ? side : -side)
        }
        setDraftBoth({
          id: '',
          x: Math.min(it.sx, px),
          y: Math.min(it.sy, py),
          w: Math.abs(px - it.sx),
          h: Math.abs(py - it.sy),
          name: '',
          shape: it.tool,
        })
      }
    } else if (it.mode === 'move' && it.orig) {
      const o = it.orig
      const nx = clamp(o.x + (p.x - it.sx), 0, natW - o.w)
      const ny = clamp(o.y + (p.y - it.sy), 0, natH - o.h)
      setSlices((prev) => prev.map((s) => (s.id === it.id ? shifted(o, nx - o.x, ny - o.y) : s)))
    } else if (it.mode === 'resize' && it.orig) {
      const o = it.orig
      const w = clamp(o.w + (p.x - it.sx), 2, natW - o.x)
      const h = clamp(o.h + (p.y - it.sy), 2, natH - o.y)
      setSlices((prev) => prev.map((s) => (s.id === it.id
        ? {
            ...o, w, h,
            pts: o.pts?.map((pt) => ({
              x: o.x + (pt.x - o.x) * (w / o.w),
              y: o.y + (pt.y - o.y) * (h / o.h),
            })),
          }
        : s)))
    }
  }
  const onUp = () => {
    const it = inter.current
    inter.current = null
    if (it?.mode === 'draw') {
      const d = draftRef.current
      const valid = d && d.w > 3 && d.h > 3 && !(d.shape === 'lasso' && (d.pts?.length ?? 0) < 3)
      const cur = it.op ? slices.find((s) => s.id === selectedId) : undefined
      if (valid && cur) {
        // Shift-drag adds the drawn shape to the selected part; Alt-drag carves it out
        const dm = sliceMaskCanvas(d as Slice)
        if (it.op === 'sub') {
          applySubtract(cur.id, subtractFrom(cur, dm, d!.x, d!.y, d!.w, d!.h))
        } else {
          const merged = unionInto(cur, dm, d!.x, d!.y, d!.w, d!.h)
          setSlices((prev) => prev.map((s) => (s.id === cur.id ? merged : s)))
        }
      } else if (valid) {
        const id = uid()
        const name = `part${counter.current++}` // named outside the updater: StrictMode runs updaters twice
        setSlices((prev) => [...prev, { ...d!, id, name }])
        setSelectedId(id)
      }
      setDraftBoth(null)
    }
  }

  // crop a slice to a PNG — ellipse/lasso slices are masked to their shape — then
  // optionally trim to the remaining content; returns the kept box (source px) + image
  const prepared = (sl: Slice) => {
    const b: Box = {
      x: Math.round(sl.x),
      y: Math.round(sl.y),
      w: Math.max(1, Math.round(sl.w)),
      h: Math.max(1, Math.round(sl.h)),
    }
    const c = document.createElement('canvas')
    c.width = b.w
    c.height = b.h
    const ctx = c.getContext('2d')!
    ctx.drawImage(img!, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h)
    if (sl.mask) {
      // wand slice: cut by the exact pixel mask (holes preserved); slight blur
      // softens the hard mask edge like natural antialiasing
      ctx.globalCompositeOperation = 'destination-in'
      ctx.filter = 'blur(0.5px)'
      ctx.drawImage(sl.mask, 0, 0, sl.mask.width, sl.mask.height, 0, 0, b.w, b.h)
      ctx.filter = 'none'
      ctx.globalCompositeOperation = 'source-over'
    } else if (sl.shape === 'ellipse' || (sl.shape === 'lasso' && sl.pts && sl.pts.length >= 3)) {
      ctx.globalCompositeOperation = 'destination-in'
      ctx.beginPath()
      if (sl.shape === 'ellipse') {
        ctx.ellipse(b.w / 2, b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2)
      } else {
        sl.pts!.forEach((p, i) =>
          i ? ctx.lineTo(p.x - b.x, p.y - b.y) : ctx.moveTo(p.x - b.x, p.y - b.y),
        )
        ctx.closePath()
      }
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
    }
    let out = c
    let box = b
    if (trim) {
      const d = ctx.getImageData(0, 0, b.w, b.h).data
      let minX = b.w, minY = b.h, maxX = -1, maxY = -1
      for (let y = 0; y < b.h; y++) {
        for (let x = 0; x < b.w; x++) {
          if (d[(y * b.w + x) * 4 + 3] > 12) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      if (maxX >= 0 && (minX > 0 || minY > 0 || maxX < b.w - 1 || maxY < b.h - 1)) {
        const t = document.createElement('canvas')
        t.width = maxX - minX + 1
        t.height = maxY - minY + 1
        t.getContext('2d')!.drawImage(c, -minX, -minY)
        out = t
        box = { x: b.x + minX, y: b.y + minY, w: t.width, h: t.height }
      }
    }
    return { box, src: out.toDataURL('image/png'), w: out.width, h: out.height }
  }

  const addAll = () => {
    if (addMode === 'assemble') {
      // arrange the named parts into a standing humanoid skeleton
      assembleParts(
        slices.map((sl) => {
          const p = prepared(sl)
          return { name: sl.name || 'part', src: p.src, width: p.w, height: p.h }
        }),
      )
    } else if (addMode === 'scene' || addMode === 'rig') {
      // add each part to the scene as a slot, laid out where it sat on the sheet.
      // 'scene' = slots on root; 'rig' = give each part its own bone + auto-rig.
      const layers = slices.map((sl) => {
        const p = prepared(sl)
        return { name: sl.name || 'part', src: p.src, width: p.w, height: p.h, x: Math.round(p.box.x), y: Math.round(p.box.y) }
      })
      importLayers({ width: natW, height: natH, layers }, addMode === 'rig' ? 'rig' : 'parts')
    } else {
      // library only — store the assets without touching the scene
      for (const sl of slices) {
        const p = prepared(sl)
        addImage({ id: uid(), name: sl.name || 'part', src: p.src, width: p.w, height: p.h })
      }
    }
    close()
  }

  // screen-space rect for a slice at the current view
  const rect = (s: { x: number; y: number; w: number; h: number }) => ({
    left: s.x * view.z + view.px,
    top: s.y * view.z + view.py,
    width: s.w * view.z,
    height: s.h * view.z,
  })
  const selected = slices.find((s) => s.id === selectedId)

  const shapeClass = (s: Slice) =>
    s.shape === 'ellipse' ? ' ell' : s.shape === 'lasso' ? ' free' : ''
  // lasso outline drawn in screen px inside the slice's bounding-box div
  const lassoSvg = (s: Slice) =>
    s.shape === 'lasso' && s.pts && s.pts.length >= 2 ? (
      <svg
        className="slice-lasso"
        width={Math.max(1, s.w * view.z)}
        height={Math.max(1, s.h * view.z)}
      >
        <polygon
          points={s.pts.map((p) => `${(p.x - s.x) * view.z},${(p.y - s.y) * view.z}`).join(' ')}
        />
      </svg>
    ) : null

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal slicer">
        <div className="modal-head">
          <span>✂ Slice sheet into parts</span>
          <button className="ob-x" onClick={close}>✕</button>
        </div>
        <div className="slicer-body">
          <div className="slicer-stage">
            <div
              ref={areaRef}
              className="slicer-area"
              style={{ cursor: spaceDown ? 'grab' : 'crosshair' }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
            >
              {img && (
                <div className="slicer-sheet" style={rect({ x: 0, y: 0, w: natW, h: natH })}>
                  <img src={src} draggable={false} alt="sheet" />
                </div>
              )}
              {slices.map((sl) => (
                <div
                  key={sl.id}
                  className={'slice-rect' + (sl.id === selectedId ? ' sel' : '') + shapeClass(sl)}
                  style={rect(sl)}
                >
                  {sl.maskUrl ? (
                    <img className="slice-mask" src={sl.maskUrl} draggable={false} alt="" />
                  ) : (
                    lassoSvg(sl)
                  )}
                  <span>{sl.name}{sl.id === selectedId ? ` · ${Math.round(sl.w)}×${Math.round(sl.h)}` : ''}</span>
                  {sl.id === selectedId && <i className="slice-handle" />}
                </div>
              ))}
              {draft && (
                <div className={'slice-rect draft' + shapeClass(draft)} style={rect(draft)}>
                  {lassoSvg(draft)}
                  <span>{Math.round(draft.w)}×{Math.round(draft.h)}</span>
                </div>
              )}
              <div className="slicer-viewbar" onPointerDown={(e) => e.stopPropagation()}>
                <button className="mini" onClick={() => fitView()} title="Fit the whole sheet in view">⊡ Fit</button>
                <span className="slicer-zoom">{Math.round(view.z * 100)}%</span>
              </div>
            </div>
          </div>
          <div className="slicer-side">
            <div className="slicer-tools">
              <div className="grid-row">
                <span>cut</span>
                <button
                  className={'mini' + (drawTool === 'rect' ? ' on' : '')}
                  onClick={() => setDrawTool('rect')}
                  title="Drag a rectangle"
                >
                  ▭ Box
                </button>
                <button
                  className={'mini' + (drawTool === 'ellipse' ? ' on' : '')}
                  onClick={() => setDrawTool('ellipse')}
                  title="Drag an oval — the part is cut to the oval (e.g. a knob or an eye)"
                >
                  ⬭ Oval
                </button>
                <button
                  className={'mini' + (drawTool === 'lasso' ? ' on' : '')}
                  onClick={() => setDrawTool('lasso')}
                  title="Draw freehand around the part — it's cut to your outline"
                >
                  ➰ Lasso
                </button>
                <button
                  className={'mini' + (drawTool === 'wand' ? ' on' : '')}
                  onClick={() => setDrawTool('wand')}
                  title="Click a part — selects the connected area of similar colour and cuts exactly along its edge"
                >
                  🪄 Wand
                </button>
              </div>
              {drawTool === 'wand' && (
                <div className="grid-row">
                  <label>
                    <input
                      type="number"
                      min={0}
                      max={255}
                      value={wandTol}
                      onChange={(e) => setWandTol(clamp(+e.target.value || 0, 0, 255))}
                    />{' '}
                    tolerance
                  </label>
                  <span>0 = exact colour · higher grabs more</span>
                </div>
              )}
              <button className="mini" onClick={autoDetect} title="Find every sprite automatically (transparent or solid background)">
                ✨ Auto-detect
              </button>
              {src && (
                <button
                  className="mini"
                  onClick={() => openImageEditorSrc(src, (newSrc) => openSlicer(newSrc), 'sheet')}
                  title="Touch up the whole sheet before slicing — erase, clean a background, clone, adjust colours"
                >
                  ✏️ Edit sheet…
                </button>
              )}
              <div className="grid-row">
                <button className="mini" onClick={gridSlice} title="Slice a uniform grid; empty cells are skipped">
                  ▦ Grid
                </button>
                <label>
                  <input type="number" min={1} max={64} value={cols} onChange={(e) => setCols(clamp(+e.target.value || 1, 1, 64))} /> cols
                </label>
                <label>
                  <input type="number" min={1} max={64} value={rows} onChange={(e) => setRows(clamp(+e.target.value || 1, 1, 64))} /> rows
                </label>
              </div>
              <label className="onion-toggle">
                <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} />
                Trim each part to its content
              </label>
              <label className="field">
                <span>add as</span>
                <select value={addMode} onChange={(e) => setAddMode(e.target.value as typeof addMode)}>
                  <option value="scene">✚ Parts in the scene (on root)</option>
                  <option value="rig">🦴 Parts + a bone each (auto-rig)</option>
                  <option value="assemble">🧍 Assembled character (by name)</option>
                  <option value="library">📦 Image library only (no scene)</option>
                </select>
              </label>
              {addMode === 'assemble' ? (
                <div className="hint">
                  Name parts like <b>head, torso, upperArmL, foreArmL, handL, thighR…</b> and
                  they'll be arranged into a standing figure on a skeleton.
                </div>
              ) : addMode === 'library' ? (
                <div className="hint">
                  Parts go to the <b>🖼 Images</b> library only. Add them to the scene later from
                  there, or from a bone’s <b>+ Slot</b>.
                </div>
              ) : (
                <div className="hint">
                  Parts appear in the <b>Hierarchy</b> and on the canvas right away (and in the
                  <b> 🖼 Images</b> library). {addMode === 'rig' ? 'Each gets its own bone.' : 'All under the root bone.'}
                </div>
              )}
              {slices.length > 0 && (
                <button className="mini danger" onClick={() => { setSlices([]); setSelectedId(null) }}>
                  Clear all
                </button>
              )}
            </div>
            <div className="hint">
              Draw a box, oval or lasso — oval/lasso parts are cut to the shape, so you can
              grab a knob or an eye straight off the sheet. <b>🪄 Wand</b> does it with one
              click on the part. <b>Ctrl</b>+drag = perfect circle / square.{' '}
              <b>Shift</b>+click/drag adds the region to the selected part, <b>Alt</b> carves
              it out — combine or trim picks into one part. Or use <b>Auto-detect</b> /{' '}
              <b>Grid</b>.{' '}
              <b>Wheel</b> zooms,{' '}
              <b>Space</b>/middle-drag pans. Click a box to select; drag to move, corner to
              resize, <b>arrows</b> to nudge {selected ? '(Shift = 10px)' : ''}, Delete to
              remove. Sheet is {natW}×{natH}px.
            </div>
            <div className="slice-list">
              {slices.length === 0 && <div className="hint">No parts yet.</div>}
              {slices.map((sl) => (
                <div
                  className={'slice-row' + (sl.id === selectedId ? ' sel' : '')}
                  key={sl.id}
                  onPointerDown={() => setSelectedId(sl.id)}
                >
                  <input value={sl.name} onChange={(e) => update(sl.id, { name: e.target.value })} />
                  <span className="slice-dim">{Math.round(sl.w)}×{Math.round(sl.h)}</span>
                  <button className="mini danger" onClick={() => setSlices((prev) => prev.filter((p) => p.id !== sl.id))}>✕</button>
                </div>
              ))}
            </div>
            <div className="slicer-actions">
              <button onClick={close}>Cancel</button>
              <button className="accent on" disabled={!slices.length} onClick={addAll}>
                {addMode === 'assemble'
                  ? '🧍 Assemble'
                  : addMode === 'rig'
                    ? '🦴 Rig'
                    : addMode === 'library'
                      ? '📦 Store'
                      : '✚ Add'}{' '}
                {slices.length || ''} part{slices.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
