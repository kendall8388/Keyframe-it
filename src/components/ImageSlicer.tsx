import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

interface Slice {
  id: string
  x: number // display coords
  y: number
  w: number
  h: number
  name: string
}
interface Box {
  x: number
  y: number
  w: number
  h: number
} // source-pixel coords

const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

const MAX_W = 760
const MAX_H = 520
const HANDLE = 11 // px grab radius for the resize corner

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

/** Tight non-transparent bounds inside a source rectangle (for trim-to-content). */
function trimBox(d: Uint8ClampedArray, w: number, b: Box): Box {
  let minX = b.x + b.w,
    minY = b.y + b.h,
    maxX = -1,
    maxY = -1
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      if (d[(y * w + x) * 4 + 3] > 12) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return b
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

/**
 * Modal to cut a sprite/part sheet into individual images. Draw boxes, auto-detect
 * sprites, or slice a uniform grid; move/resize boxes; optionally trim each to content.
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

  const draftRef = useRef<Slice | null>(null)
  const inter = useRef<
    { mode: 'draw' | 'move' | 'resize'; id?: string; sx: number; sy: number; orig?: Slice } | null
  >(null)
  const pixels = useRef<Uint8ClampedArray | null>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const counter = useRef(1)

  useEffect(() => {
    if (!src) return
    const i = new Image()
    i.onload = () => {
      setImg(i)
      pixels.current = getPixels(i, i.naturalWidth, i.naturalHeight)
    }
    i.src = src
    setSlices([])
    setDraft(null)
    setSelectedId(null)
    counter.current = 1
  }, [src])

  if (!src) return null

  const natW = img?.naturalWidth ?? 1
  const natH = img?.naturalHeight ?? 1
  const scale = Math.min(MAX_W / natW, MAX_H / natH, 1)
  const dispW = natW * scale
  const dispH = natH * scale

  const toLocal = (e: React.PointerEvent) => {
    const r = areaRef.current!.getBoundingClientRect()
    return {
      x: clamp(e.clientX - r.left, 0, dispW),
      y: clamp(e.clientY - r.top, 0, dispH),
    }
  }
  const setDraftBoth = (d: Slice | null) => {
    draftRef.current = d
    setDraft(d)
  }
  const update = (id: string, patch: Partial<Slice>) =>
    setSlices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  // turn source-pixel boxes into named display slices
  const fromBoxes = (boxes: Box[], prefix: string) =>
    setSlices(
      boxes.map((b, i) => ({
        id: uid(),
        x: b.x * scale,
        y: b.y * scale,
        w: b.w * scale,
        h: b.h * scale,
        name: `${prefix}${i + 1}`,
      })),
    )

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

  // ---- pointer interaction: draw new, or move/resize an existing box ----
  const nearHandle = (s: Slice, p: { x: number; y: number }) =>
    Math.hypot(p.x - (s.x + s.w), p.y - (s.y + s.h)) < HANDLE
  const inside = (s: Slice, p: { x: number; y: number }) =>
    p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h

  const onDown = (e: React.PointerEvent) => {
    const p = toLocal(e)
    areaRef.current!.setPointerCapture(e.pointerId)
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
    inter.current = { mode: 'draw', sx: p.x, sy: p.y }
    setSelectedId(null)
    setDraftBoth({ id: '', x: p.x, y: p.y, w: 0, h: 0, name: '' })
  }
  const onMove = (e: React.PointerEvent) => {
    const it = inter.current
    if (!it) return
    const p = toLocal(e)
    if (it.mode === 'draw') {
      setDraftBoth({
        id: '',
        x: Math.min(it.sx, p.x),
        y: Math.min(it.sy, p.y),
        w: Math.abs(p.x - it.sx),
        h: Math.abs(p.y - it.sy),
        name: '',
      })
    } else if (it.mode === 'move' && it.orig) {
      update(it.id!, {
        x: clamp(it.orig.x + (p.x - it.sx), 0, dispW - it.orig.w),
        y: clamp(it.orig.y + (p.y - it.sy), 0, dispH - it.orig.h),
      })
    } else if (it.mode === 'resize' && it.orig) {
      update(it.id!, {
        w: clamp(it.orig.w + (p.x - it.sx), 4, dispW - it.orig.x),
        h: clamp(it.orig.h + (p.y - it.sy), 4, dispH - it.orig.y),
      })
    }
  }
  const onUp = () => {
    const it = inter.current
    inter.current = null
    if (it?.mode === 'draw') {
      const d = draftRef.current
      if (d && d.w > 6 && d.h > 6) {
        const id = uid()
        setSlices((prev) => [...prev, { ...d, id, name: `part${counter.current++}` }])
        setSelectedId(id)
      }
      setDraftBoth(null)
    }
  }

  // crop a slice to a PNG, applying trim; returns the kept box (source px) + image
  const prepared = (sl: Slice) => {
    let b: Box = { x: sl.x / scale, y: sl.y / scale, w: sl.w / scale, h: sl.h / scale }
    if (trim && pixels.current) b = trimBox(pixels.current, natW, b)
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(b.w))
    c.height = Math.max(1, Math.round(b.h))
    c.getContext('2d')!.drawImage(img!, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height)
    return { box: b, src: c.toDataURL('image/png'), w: c.width, h: c.height }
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
              style={{ width: dispW, height: dispH }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
            >
              {img && <img src={src} width={dispW} height={dispH} draggable={false} alt="sheet" />}
              {slices.map((sl) => (
                <div
                  key={sl.id}
                  className={'slice-rect' + (sl.id === selectedId ? ' sel' : '')}
                  style={{ left: sl.x, top: sl.y, width: sl.w, height: sl.h }}
                >
                  <span>{sl.name}</span>
                  {sl.id === selectedId && <i className="slice-handle" />}
                </div>
              ))}
              {draft && (
                <div className="slice-rect draft" style={{ left: draft.x, top: draft.y, width: draft.w, height: draft.h }} />
              )}
            </div>
          </div>
          <div className="slicer-side">
            <div className="slicer-tools">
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
              Draw a box, or use <b>Auto-detect</b> / <b>Grid</b>. Click a box to select; drag it
              to move, or drag its corner to resize. Sheet is {natW}×{natH}px.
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
                  <span className="slice-dim">{Math.round(sl.w / scale)}×{Math.round(sl.h / scale)}</span>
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
