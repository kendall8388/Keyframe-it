import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

interface Slice {
  id: string
  x: number // SOURCE-pixel coords (the sheet's own pixels — zoom-independent)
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
  // stage view: zoom + pan (screen px), fitted to the viewport when the sheet loads
  const [view, setView] = useState({ z: 1, px: 0, py: 0 })
  const [spaceDown, setSpaceDown] = useState(false)

  const draftRef = useRef<Slice | null>(null)
  const inter = useRef<
    | { mode: 'draw' | 'move' | 'resize'; id?: string; sx: number; sy: number; orig?: Slice }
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
        setSlices((prev) => prev.map((s) => (s.id === selectedId
          ? { ...s, x: clamp(s.x + dx, 0, natW - s.w), y: clamp(s.y + dy, 0, natH - s.h) }
          : s)))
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
    if (it.mode === 'pan') {
      setView((v) => ({ ...v, px: it.px0 + (e.clientX - it.sx), py: it.py0 + (e.clientY - it.sy) }))
      return
    }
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
        x: clamp(it.orig.x + (p.x - it.sx), 0, natW - it.orig.w),
        y: clamp(it.orig.y + (p.y - it.sy), 0, natH - it.orig.h),
      })
    } else if (it.mode === 'resize' && it.orig) {
      update(it.id!, {
        w: clamp(it.orig.w + (p.x - it.sx), 2, natW - it.orig.x),
        h: clamp(it.orig.h + (p.y - it.sy), 2, natH - it.orig.y),
      })
    }
  }
  const onUp = () => {
    const it = inter.current
    inter.current = null
    if (it?.mode === 'draw') {
      const d = draftRef.current
      if (d && d.w > 3 && d.h > 3) {
        const id = uid()
        setSlices((prev) => [...prev, { ...d, id, name: `part${counter.current++}` }])
        setSelectedId(id)
      }
      setDraftBoth(null)
    }
  }

  // crop a slice to a PNG, applying trim; returns the kept box (source px) + image
  const prepared = (sl: Slice) => {
    let b: Box = { x: sl.x, y: sl.y, w: sl.w, h: sl.h }
    if (trim && pixels.current) b = trimBox(pixels.current, natW, {
      x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
    })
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

  // screen-space rect for a slice at the current view
  const rect = (s: { x: number; y: number; w: number; h: number }) => ({
    left: s.x * view.z + view.px,
    top: s.y * view.z + view.py,
    width: s.w * view.z,
    height: s.h * view.z,
  })
  const selected = slices.find((s) => s.id === selectedId)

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
                  className={'slice-rect' + (sl.id === selectedId ? ' sel' : '')}
                  style={rect(sl)}
                >
                  <span>{sl.name}{sl.id === selectedId ? ` · ${Math.round(sl.w)}×${Math.round(sl.h)}` : ''}</span>
                  {sl.id === selectedId && <i className="slice-handle" />}
                </div>
              ))}
              {draft && (
                <div className="slice-rect draft" style={rect(draft)}>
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
              Draw a box, or use <b>Auto-detect</b> / <b>Grid</b>. <b>Wheel</b> zooms,{' '}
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
