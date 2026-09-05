import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { ColorPicker } from './ColorPicker'
import { Icon } from './Icon'
import { saveProject } from '../persistence'
import { imageFingerprint, reorderImageLayers, type ImageEditorDocument, type ImageEditorLayer as Layer, type TextMeta, type WarpKind } from '../imageEditorDocument'

type Tool =
  | 'move' | 'brush' | 'pencil' | 'pen' | 'pathpen' | 'text' | 'eraser' | 'magic' | 'wand' | 'fill' | 'gradient' | 'clone'
  | 'lasso' | 'poly' | 'rect' | 'ellipse' | 'shape'
  | 'drect' | 'dellipse' | 'dline' | 'dstamp'
  | 'maskpaint' | 'eyedropper' | 'pan'
const NAV = 150
const TOOL_LABELS: Record<Tool, string> = {
  move: '✥ Move layer',
  brush: '🖌 Brush',
  pencil: '✎ Pencil (crisp pixels)',
  pen: '✒ Ink (hard brush)',
  pathpen: '🖋 Pen (paths & curves)',
  text: '🅣 Text',
  eraser: '🧽 Eraser',
  fill: '🪣 Fill',
  gradient: '◧ Gradient fill',
  magic: '✨ Magic erase',
  wand: '🪄 Magic wand (select)',
  clone: '🅒 Clone stamp',
  lasso: '🪢 Lasso select',
  poly: '⬠ Polygon lasso',
  rect: '▭ Rectangle select',
  ellipse: '⬭ Ellipse select',
  shape: '☆ Custom shape select',
  drect: '■ Draw rectangle',
  dellipse: '● Draw ellipse',
  dline: '╱ Draw line',
  dstamp: '★ Stamp shape (paint)',
  maskpaint: '🎭 Select brush',
  eyedropper: '💧 Eyedropper',
  pan: '🖐 Pan',
}
// text glyphs for tools without an SVG icon (rendered in the toolbar / flyouts)
const TOOL_GLYPH: Partial<Record<Tool, string>> = {
  rect: '▭', ellipse: '⬭', shape: '☆',
  pencil: '✎', pen: '✒', pathpen: '🖋', gradient: '◧',
  drect: '■', dellipse: '●', dline: '╱', dstamp: '★',
}
// grouped toolbar slots (Photoshop-style): the slot shows the last-used variant; long-press /
// right-click opens the flyout; the group's KEY cycles through its variants.
const TOOL_GROUPS: { id: string; key: string; tools: { t: Tool; label: string; key: string }[] }[] = [
  { id: 'brush', key: 'b', tools: [
    { t: 'brush', label: 'Brush', key: 'B' },
    { t: 'pencil', label: 'Pencil', key: 'B' },
    { t: 'pen', label: 'Ink', key: 'B' },
  ] },
  { id: 'eraser', key: 'e', tools: [
    { t: 'eraser', label: 'Eraser', key: 'E' },
    { t: 'magic', label: 'Magic erase', key: 'K' },
  ] },
  { id: 'fill', key: 'g', tools: [
    { t: 'fill', label: 'Fill (bucket)', key: 'G' },
    { t: 'gradient', label: 'Gradient', key: 'G' },
  ] },
  { id: 'draw', key: 'r', tools: [
    { t: 'drect', label: 'Rectangle', key: 'R' },
    { t: 'dellipse', label: 'Ellipse', key: 'R' },
    { t: 'dline', label: 'Line', key: 'R' },
    { t: 'dstamp', label: 'Custom shape', key: 'R' },
  ] },
  { id: 'select', key: '', tools: [
    { t: 'lasso', label: 'Lasso', key: 'L' },
    { t: 'poly', label: 'Polygon', key: 'P' },
    { t: 'rect', label: 'Rectangle', key: 'M' },
    { t: 'ellipse', label: 'Ellipse', key: 'O' },
    { t: 'shape', label: 'Custom shape…', key: 'U' },
  ] },
]
const groupOf = (t: Tool) => TOOL_GROUPS.find((g) => g.tools.some((x) => x.t === t))
type Pt2 = { x: number; y: number }

// web-safe stacks that suit game/slot text; user-loaded fonts get listed above these
const BUILTIN_FONTS = [
  'Impact', 'Arial Black', 'Arial', 'Verdana', 'Trebuchet MS',
  'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS',
]

/** Collapsible right-panel section; open state persists per section id. Most sections default
 * CLOSED to keep the panel scannable — Layers stays open (it's the one you live in). */
function IESec(props: { id: string; title: React.ReactNode; headExtra?: React.ReactNode; defaultOpen?: boolean; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kf-ie-secs') || '{}') as Record<string, boolean>
      return saved[props.id] ?? props.defaultOpen ?? false
    } catch {
      return props.defaultOpen ?? false
    }
  })
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      const saved = JSON.parse(localStorage.getItem('kf-ie-secs') || '{}') as Record<string, boolean>
      saved[props.id] = next
      localStorage.setItem('kf-ie-secs', JSON.stringify(saved))
    } catch { /* private mode etc. */ }
  }
  return (
    <div className={'ie-sec' + (props.className ? ' ' + props.className : '')}>
      <div className="ie-sec-h ie-sec-toggle" onClick={toggle} role="button" title={open ? 'Collapse' : 'Expand'}>
        <span className="chev">{open ? '▾' : '▸'}</span> {props.title}
        {props.headExtra && <span className="ie-sec-hx" onClick={(e) => e.stopPropagation()}>{props.headExtra}</span>}
      </div>
      {open && props.children}
    </div>
  )
}

const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const MAX_W = 760
const MAX_H = 600

type Pt = { x: number; y: number }
// a live text layer: its pixels are always regenerated from this meta, so the text stays
// editable (string, font, styling, position) until the layer is painted on (→ rasterized)
const BLEND_MODES: [GlobalCompositeOperation, string][] = [
  ['source-over', 'Normal'],
  ['multiply', 'Multiply'],
  ['screen', 'Screen'],
  ['overlay', 'Overlay'],
  ['darken', 'Darken'],
  ['lighten', 'Lighten'],
  ['color-dodge', 'Dodge'],
  ['color-burn', 'Burn'],
  ['hard-light', 'Hard light'],
  ['soft-light', 'Soft light'],
  ['difference', 'Difference'],
  ['hue', 'Hue'],
  ['saturation', 'Saturation'],
  ['color', 'Color'],
  ['luminosity', 'Luminosity'],
  ['lighter', 'Add'],
]
type Snap = {
  dims: { w: number; h: number }
  activeId: string
  // `data` absent = the op didn't touch this layer's pixels; undo keeps its current canvas
  layers: { meta: Layer; data?: ImageData }[]
}

const newId = () => 'L' + Math.random().toString(36).slice(2, 8)
const makeCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  // prime the 2d context as read-frequently: layer/scratch/mask canvases are read back via
  // getImageData (snapshot, magic wand, split, defringe…), which is far faster on a CPU-backed
  // canvas. Later getContext('2d') calls reuse this same context.
  c.getContext('2d', { willReadFrequently: true })
  return c
}
const hexToRgba = (hex: string, a: number) => {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${a})`
}

/** A layered part editor: soft brush, eraser, magic-erase, fill, clone stamp, lasso select,
 * outline/shadow effects, canvas expand, flip & colour adjust — flatten to one image,
 * or pull any layer out as its own movable/recolourable asset. */
export function ImageEditor() {
  const session = useStore((s) => s.editorSession)
  const editorView = useStore((s) => s.editorView)
  const setEditorView = useStore((s) => s.setEditorView)
  const close = useStore((s) => s.closeImageEditor)
  const updateImageAsset = useStore((s) => s.updateImageAsset)
  const addImage = useStore((s) => s.addImage)

  const dispRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const cursorRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const onWheelRef = useRef<(e: WheelEvent) => void>(() => {})
  const drawOverlayRef = useRef<() => void>(() => {}) // latest drawOverlay (declared below the early return)
  // stroke-time redraws are batched to one per animation frame: pointer events fire far more
  // often than the screen refreshes, and each dab used to trigger a full-document recomposite
  const recompositeRef = useRef<() => void>(() => {})
  const compositePending = useRef(false)
  const overlayPending = useRef(false)
  // stable wheel handler (reads the latest onWheel via the ref) attached NON-passive via a
  // callback ref, so preventDefault() works (React's onWheel is passive → it can't, and floods
  // the console). The callback ref fires when the stage node mounts/unmounts.
  const wheelHandler = useRef((e: WheelEvent) => onWheelRef.current(e)).current
  const setStageNode = useRef((node: HTMLDivElement | null) => {
    if (stageRef.current) stageRef.current.removeEventListener('wheel', wheelHandler)
    stageRef.current = node
    if (node) node.addEventListener('wheel', wheelHandler, { passive: false })
  }).current
  const stageWrapRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLCanvasElement>(null)
  const panStart = useRef<{ px: number; py: number; x: number; y: number } | null>(null)
  const navDragging = useRef(false)
  // layer canvases, keyed by layer id (metadata lives in `layers` state)
  const canvases = useRef<Map<string, HTMLCanvasElement>>(new Map())
  const thumbnails = useRef(new Map<string, HTMLCanvasElement>())
  const draggedLayer = useRef<string | null>(null)
  const layerDragStart = useRef<Pt | null>(null)
  const [layerDrop, setLayerDrop] = useState<{ id: string; above: boolean } | null>(null)
  const [loadedSession, setLoadedSession] = useState<typeof session>(null)
  const [loadError, setLoadError] = useState('')
  const [savingImage, setSavingImage] = useState(false)
  const undoStack = useRef<Snap[]>([])
  const redoStack = useRef<Snap[]>([])
  const drawing = useRef(false)
  const lastPt = useRef<Pt | null>(null)
  const lastEnd = useRef<Pt | null>(null) // previous stroke's endpoint — Shift+click strokes a straight line from here
  const cloneSrc = useRef<Pt | null>(null)
  const cloneOffset = useRef<Pt | null>(null)
  const strokeSnap = useRef<HTMLCanvasElement | null>(null)
  const selMask = useRef<HTMLCanvasElement | null>(null) // raster selection mask (white=selected), null=whole image
  const maskSub = useRef(false) // select-brush stroke is subtracting (Alt held at pointerdown)
  const selToLayerRef = useRef<(cut: boolean) => void>(() => {}) // latest selToLayer, for the keyboard handler
  const selectAllRef = useRef<() => void>(() => {}) // latest selectAll / invertSel, same reason
  const invertSelRef = useRef<() => void>(() => {})
  const commitPenRef = useRef<(a: 'fill' | 'stroke' | 'select') => void>(() => {})
  const clearPenRef = useRef<() => void>(() => {})
  const scratchRef = useRef<HTMLCanvasElement | null>(null) // reused buffer for masked paint ops
  const lassoPts = useRef<Pt[]>([])
  const polyHover = useRef<Pt | null>(null) // polygon lasso: live rubber-band endpoint
  // in-progress rect/ellipse/shape marquee (image px; shift = square/circle/shape-aspect)
  const shapeSel = useRef<{ x0: number; y0: number; x1: number; y1: number; shift: boolean } | null>(null)
  // the uploaded custom-shape stamp (its ALPHA becomes the selection); persists across sessions
  const customShape = useRef<HTMLCanvasElement | null>(null)
  const shapeInput = useRef<HTMLInputElement>(null)
  // bezier Pen path: anchors with symmetric out-handles (in-handle mirrors). Click = corner
  // (h = 0), click-drag = smooth point, drag anchor = move, Alt-drag anchor = reshape handles.
  const penPts = useRef<{ x: number; y: number; hx: number; hy: number }[]>([])
  const penDrag = useRef<{ index: number; mode: 'move' | 'handle' } | null>(null)
  const penHover = useRef<Pt | null>(null)
  const [penCount, setPenCount] = useState(0) // mirrors penPts.length so buttons re-render
  // Text tool: click places the anchor (drag repositions), the options strip holds the string
  // and styling; commit rasterizes onto the active layer. Custom fonts load via FontFace.
  const textAnchor = useRef<Pt | null>(null)
  const commitTextRef = useRef<() => void>(() => {})
  const applyTextEditRef = useRef<() => void>(() => {}) // latest applyTextEdit (declared below the early return)
  const textEditSnap = useRef<string | null>(null) // layer id already snapshotted this edit session
  const fontInput = useRef<HTMLInputElement>(null)
  const [textStr, setTextStr] = useState('WILD')
  const [fontFamily, setFontFamily] = useState('Impact')
  const [fontSize, setFontSize] = useState(48)
  const [fontBold, setFontBold] = useState(true)
  const [fontItalic, setFontItalic] = useState(false)
  const [textOutline, setTextOutline] = useState(6)
  const [textWarp, setTextWarp] = useState<'none' | WarpKind>('none')
  const [textBend, setTextBend] = useState(50)
  const [textVertical, setTextVertical] = useState(false)
  const [textDistH, setTextDistH] = useState(0)
  const [textDistV, setTextDistV] = useState(0)
  const [customFonts, setCustomFonts] = useState<string[]>([])
  const lassoPix = useRef<ImageData | null>(null) // composite pixels cached for magnetic edge-snap
  const moveRef = useRef<{ x: number; y: number; src: HTMLCanvasElement; layerId: string; dx: number; dy: number } | null>(null) // move-tool drag
  // free-transform of the active layer
  const tfSrc = useRef<HTMLCanvasElement | null>(null)
  // when transforming a SELECTION (not the whole layer): the layer minus the selected pixels,
  // drawn untransformed underneath the floating (transformed) tfSrc
  const tfHole = useRef<HTMLCanvasElement | null>(null)
  const tfBox = useRef<{ x: number; y: number; w: number; h: number }>({ x: 0, y: 0, w: 1, h: 1 })
  const tf = useRef<{ s: number; rot: number; tx: number; ty: number }>({ s: 1, rot: 0, tx: 0, ty: 0 })
  const tfDrag = useRef<{ mode: 'move' | 'scale' | 'rotate'; sx: number; sy: number; s0: number; rot0: number; d0: number; a0: number } | null>(null)
  const transformingRef = useRef(false)
  const tfActions = useRef<{ enter: () => void; apply: () => void; cancel: () => void }>({ enter: () => {}, apply: () => {}, cancel: () => {} })

  const [tool, setTool] = useState<Tool>('eraser')
  const [size, setSize] = useState(18)
  const [hardness, setHardness] = useState(85)
  const [strokeOpacity, setStrokeOpacity] = useState(100) // brush/eraser: per-STROKE opacity
  // active reduced-opacity stroke: dabs accumulate at FULL alpha in `buf`, and the layer is
  // rebuilt each frame as snap + buf@opacity — so one stroke is uniformly faint (no dab stacking)
  const strokeBuf = useRef<{ snap: HTMLCanvasElement; buf: HTMLCanvasElement; erase: boolean; opacity: number } | null>(null)
  const [mirrorX, setMirrorX] = useState(false) // symmetry: mirror brush/eraser dabs across the vertical centre
  const [magnet, setMagnet] = useState(false) // lasso/poly: snap points to the nearest strong edge
  const [autoSelect, setAutoSelect] = useState(true) // move: clicking a part selects its layer first
  const [color, setColor] = useState('#ffffff') // foreground colour
  const [bgColor, setBgColor] = useState('#000000') // background colour
  const [tol, setTol] = useState(40)
  const [edgePx, setEdgePx] = useState(2) // how many edge px to eat when deleting / cleaning fringe
  const [fxSize, setFxSize] = useState(4)
  const [margin, setMargin] = useState(24)
  const [bri, setBri] = useState(0) // signed: 0 = no change, ±100 → CSS (100±100)%
  const [con, setCon] = useState(0)
  const [sat, setSat] = useState(0)
  const [dims, setDims] = useState({ w: 1, h: 1 })
  const [szW, setSzW] = useState(0) // canvas-size inputs (synced from dims)
  const [szH, setSzH] = useState(0)
  const [stageBox, setStageBox] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [spacePan, setSpacePan] = useState(false) // hold Space → temporary pan
  const [navOpen, setNavOpen] = useState(false) // collapsible navigator
  // grouped toolbar slots: each shows its last-used variant; long-press / right-click opens the
  // flyout; the group's key cycles variants (Photoshop-style)
  const [groupVariant, setGroupVariant] = useState<Record<string, Tool>>(
    () => Object.fromEntries(TOOL_GROUPS.map((g) => [g.id, g.tools[0].t])) as Record<string, Tool>,
  )
  const groupVariantRef = useRef(groupVariant)
  groupVariantRef.current = groupVariant
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const flyTimer = useRef<number | null>(null)
  const toolRef = useRef<Tool>('move')
  // right-click context menu on the canvas (Photoshop-style; never disturbs the selection)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [transforming, setTransforming] = useState(false) // free-transform mode (active layer)
  const [picker, setPicker] = useState<{ which: 'fg' | 'bg'; x: number; y: number } | null>(null)
  const [layers, setLayers] = useState<Layer[]>([])
  const [activeId, setActiveId] = useState('')
  const [dropping, setDropping] = useState(false) // drag-an-image-onto-the-canvas hint
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [hasSel, setHasSel] = useState(false)
  const [hasCloneSrc, setHasCloneSrc] = useState(false)
  const [flash, setFlash] = useState('')

  // Decode into a temporary map so a cancelled load cannot replace a newer edit.
  useEffect(() => {
    if (!session) return
    let cancelled = false
    setLoadError('')
    const decode = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Unable to load image pixels.'))
      img.src = src
    })
    const load = async () => {
      const saved = session.editorDocument
      const base = saved ? null : await decode(session.src)
      const w = saved?.width ?? base!.naturalWidth
      const h = saved?.height ?? base!.naturalHeight
      const id = saved?.activeId ?? newId()
      const entries = saved?.layers ?? [{ id, name: 'Base', visible: true, opacity: 1, mode: 'source-over' as const, src: session.src }]
      const map = new Map<string, HTMLCanvasElement>()
      const metas: Layer[] = []
      for (const { src, ...meta } of entries) {
        const img = base ?? await decode(src)
        if (cancelled) return
        if (img.naturalWidth !== w || img.naturalHeight !== h) throw new Error('Layer dimensions do not match the canvas.')
        const cv = makeCanvas(w, h)
        cv.getContext('2d')!.drawImage(img, 0, 0)
        map.set(meta.id, cv)
        metas.push(meta)
      }
      if (cancelled) return
      canvases.current = map
      undoStack.current = []
      redoStack.current = []
      selMask.current = null
      cloneSrc.current = null
      drawing.current = false
      moveRef.current = null
      strokeBuf.current = null
      textAnchor.current = null
      textEditSnap.current = null
      tfSrc.current = null
      tfHole.current = null
      setTransforming(false)
      setLayers(metas)
      setActiveId(id)
      setCanUndo(false)
      setCanRedo(false)
      setHasSel(false)
      setHasCloneSrc(false)
      setFlash('')
      setDims({ w, h })
      setZoom(1)
      setPan({ x: 0, y: 0 })
      setBri(0)
      setCon(0)
      setSat(0)
      setLoadedSession(session)
    }
    void load().catch(() => {
      if (!cancelled) setLoadError('The editable image could not be loaded. Close the editor and try again; your saved image has not changed.')
    })
    return () => { cancelled = true }
  }, [session])

  // fit the image into the available stage area (measured); falls back before first measure
  const padW = Math.max(40, stageBox.w - 24)
  const padH = Math.max(40, stageBox.h - 24)
  const scale = stageBox.w > 0 ? Math.min(padW / dims.w, padH / dims.h) : Math.min(MAX_W / dims.w, MAX_H / dims.h, 1)
  const effScale = scale * zoom // on-screen px per native px
  const Vw = stageBox.w > 0 ? stageBox.w : MAX_W // full canvas viewport (centre column)
  const Vh = stageBox.h > 0 ? stageBox.h : MAX_H
  const cw = dims.w * effScale // document size on screen
  const ch = dims.h * effScale
  const filter = `brightness(${100 + bri}%) contrast(${100 + con}%) saturate(${100 + sat}%)`
  const drawTool: Tool = spacePan ? 'pan' : tool // Space temporarily forces the pan tool
  const showBrushCursor = !transforming && (drawTool === 'brush' || drawTool === 'pencil' || drawTool === 'pen' || drawTool === 'eraser' || drawTool === 'clone' || drawTool === 'maskpaint')
  // navigator thumbnail size (longest side = NAV)
  const navW = dims.w >= dims.h ? NAV : Math.round(NAV * (dims.w / dims.h))
  const navH = dims.w >= dims.h ? Math.round(NAV * (dims.h / dims.w)) : NAV

  // free-transform: apply the active transform around the box centre to a context
  const tfCenter = () => ({ x: tfBox.current.x + tfBox.current.w / 2, y: tfBox.current.y + tfBox.current.h / 2 })
  const applyTf = (ctx: CanvasRenderingContext2D) => {
    const c = tfCenter()
    ctx.translate(c.x + tf.current.tx, c.y + tf.current.ty)
    ctx.rotate(tf.current.rot)
    ctx.scale(tf.current.s, tf.current.s)
    ctx.translate(-c.x, -c.y)
  }
  // map a source point through the active transform (for handle positions / hit-testing)
  const tfMap = (px: number, py: number): Pt2 => {
    const c = tfCenter()
    let x = (px - c.x) * tf.current.s
    let y = (py - c.y) * tf.current.s
    const cos = Math.cos(tf.current.rot)
    const sin = Math.sin(tf.current.rot)
    return { x: x * cos - y * sin + c.x + tf.current.tx, y: x * sin + y * cos + c.y + tf.current.ty }
  }

  // keep the pan within bounds for a given zoom
  const clampPan = (p: Pt, z = zoom): Pt => {
    const w = dims.w * scale * z
    const h = dims.h * scale * z
    // centre the document when it's smaller than the viewport, else keep it covering
    const ax = w <= Vw ? (Vw - w) / 2 : Math.min(0, Math.max(Vw - w, p.x))
    const ay = h <= Vh ? (Vh - h) / 2 : Math.min(0, Math.max(Vh - h, p.y))
    return { x: ax, y: ay }
  }

  // draw the navigator thumbnail + the current viewport rectangle
  const updateNav = () => {
    const nav = navRef.current
    const disp = dispRef.current
    if (!nav || !disp) return
    if (nav.width !== navW) nav.width = navW
    if (nav.height !== navH) nav.height = navH
    const n = nav.getContext('2d')!
    n.clearRect(0, 0, navW, navH)
    n.drawImage(disp, 0, 0, navW, navH)
    // rectangle = portion of the document currently visible in the viewport
    const vx0 = Math.max(0, -pan.x)
    const vx1 = Math.min(cw, Vw - pan.x)
    const vy0 = Math.max(0, -pan.y)
    const vy1 = Math.min(ch, Vh - pan.y)
    n.strokeStyle = '#5cf'
    n.lineWidth = 1.5
    n.strokeRect((vx0 / cw) * navW + 0.5, (vy0 / ch) * navH + 0.5, ((vx1 - vx0) / cw) * navW - 1, ((vy1 - vy0) / ch) * navH - 1)
  }

  // composite all visible layers onto the display canvas (active layer gets the live adjust filter)
  const drawThumbnail = (id: string, thumb: HTMLCanvasElement) => {
    const cv = canvases.current.get(id)
    const ctx = thumb.getContext('2d')!
    ctx.clearRect(0, 0, 40, 40)
    if (!cv) return
    const scale = Math.min(36 / cv.width, 36 / cv.height)
    ctx.drawImage(cv, (40 - cv.width * scale) / 2, (40 - cv.height * scale) / 2, cv.width * scale, cv.height * scale)
  }
  const recomposite = () => {
    const disp = dispRef.current
    if (!disp) return
    if (disp.width !== dims.w) disp.width = dims.w
    if (disp.height !== dims.h) disp.height = dims.h
    // GPU-backed on purpose: this full-canvas composite runs every animation frame during a
    // brush stroke, and a CPU-backed context makes large documents lag badly. The eyedropper /
    // wand / magnet-capture reads are single-click actions — an occasional GPU readback there
    // costs a few ms once, not every frame.
    const ctx = disp.getContext('2d')!
    applyStrokeBuffer() // live reduced-opacity stroke: rebuild its layer once per frame
    ctx.clearRect(0, 0, disp.width, disp.height)
    for (const L of layers) {
      if (!L.visible) continue
      const cv = canvases.current.get(L.id)
      if (!cv) continue
      ctx.globalAlpha = L.opacity
      ctx.globalCompositeOperation = L.mode
      ctx.filter = L.id === activeId && !L.locked ? filter : 'none'
      if (L.id === activeId && transforming && tfSrc.current) {
        if (tfHole.current) ctx.drawImage(tfHole.current, 0, 0) // selection transform: the rest of the layer stays put
        ctx.save()
        applyTf(ctx)
        ctx.drawImage(tfSrc.current, 0, 0)
        ctx.restore()
      } else {
        ctx.drawImage(cv, 0, 0)
      }
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.filter = 'none'
    if (!drawing.current) {
      updateNav()
      thumbnails.current.forEach((thumb, id) => drawThumbnail(id, thumb))
    }
  }
  recompositeRef.current = recomposite
  // coalesce stroke redraws: any number of dabs between two frames → one composite / overlay pass
  const scheduleRecomposite = () => {
    if (compositePending.current) return
    compositePending.current = true
    requestAnimationFrame(() => {
      compositePending.current = false
      recompositeRef.current()
    })
  }
  const scheduleOverlay = () => {
    if (overlayPending.current) return
    overlayPending.current = true
    requestAnimationFrame(() => {
      overlayPending.current = false
      drawOverlayRef.current()
    })
  }
  useEffect(recomposite, [layers, activeId, dims, bri, con, sat, transforming])
  // mirror the live canvas size into the size inputs whenever it changes
  useEffect(() => { setSzW(dims.w); setSzH(dims.h) }, [dims.w, dims.h])
  // however a tool gets activated (key, flyout, cycling), its group's slot keeps showing it
  useEffect(() => {
    toolRef.current = tool
    const g = groupOf(tool)
    if (g && groupVariantRef.current[g.id] !== tool) setGroupVariant((v) => ({ ...v, [g.id]: tool }))
  }, [tool])
  // any click outside closes an open tool flyout
  useEffect(() => {
    if (!openGroup) return
    const close = () => setOpenGroup(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [openGroup])
  // any click outside closes the canvas context menu (the menu itself stops propagation)
  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [ctxMenu])
  // restore the persisted custom shape once; prompt for one the first time the tool is picked
  useEffect(() => {
    const src = localStorage.getItem('kf-ie-shape')
    if (!src || customShape.current) return
    const im = new Image()
    im.onload = () => {
      const c = makeCanvas(im.naturalWidth, im.naturalHeight)
      c.getContext('2d')!.drawImage(im, 0, 0)
      customShape.current = c
    }
    im.src = src
  }, [])
  useEffect(() => {
    if ((tool === 'shape' || tool === 'dstamp') && !customShape.current) shapeInput.current?.click()
  }, [tool])
  const loadShapeFile = (f: File | undefined | null) => {
    if (!f) return
    const r = new FileReader()
    r.onload = () => {
      const im = new Image()
      im.onload = () => {
        const c = makeCanvas(im.naturalWidth, im.naturalHeight)
        c.getContext('2d')!.drawImage(im, 0, 0)
        customShape.current = c
        const src = r.result as string
        try { if (src.length < 400_000) localStorage.setItem('kf-ie-shape', src) } catch { /* full/private */ }
        flashMsg(`Shape loaded (${im.naturalWidth}×${im.naturalHeight}) — drag to stamp it as a selection`)
      }
      im.src = r.result as string
    }
    r.readAsDataURL(f)
  }
  // redraw the navigator rectangle when the view (zoom/pan) changes or it's expanded
  useEffect(updateNav, [zoom, pan, dims, navOpen])
  // keep pan in-bounds / re-centred when zoom, document, or viewport size changes
  useEffect(() => setPan((p) => clampPan(p)), [zoom, dims, stageBox])
  // measure the stage area so the canvas fills the available full-screen space
  useEffect(() => {
    const el = stageWrapRef.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) setStageBox({ w: r.width, h: r.height })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [session, loadedSession, editorView])

  // keep the symmetry guide in sync with the mirror toggle / active tool, and abandon any
  // half-built polygon outline when switching tools
  useEffect(() => {
    if (tool !== 'poly' && !drawing.current && lassoPts.current.length) {
      lassoPts.current = []
      polyHover.current = null
    }
    if (session && editorView) drawOverlayRef.current()
  }, [mirrorX, tool, session, editorView, zoom, scale]) // zoom/scale: overlay handles are screen-constant sized

  // never leave the "drop image" hint stuck on: clear it when any drag ends anywhere
  // (drop elsewhere, Esc-cancelled drag, drag leaving the window) and on session change
  useEffect(() => {
    setDropping(false)
    const clear = () => setDropping(false)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [session, editorView])

  // keyboard shortcuts — only while the editor is the active full-screen view
  useEffect(() => {
    if (!session || !editorView || loadedSession !== session || savingImage) return
    const isField = (t: EventTarget | null) => {
      const n = (t as HTMLElement)?.tagName
      return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT'
    }
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomCentered(zoom * 1.3); return }
      if (mod && e.key === '-') { e.preventDefault(); zoomCentered(zoom / 1.3); return }
      if (mod && e.key === '0') { e.preventDefault(); fitView(); return }
      // while a polygon outline is pending, Ctrl+Z removes the last placed vertex instead
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey && lassoPts.current.length && !drawing.current) {
        e.preventDefault()
        lassoPts.current.pop()
        if (!lassoPts.current.length) polyHover.current = null
        drawOverlayRef.current()
        return
      }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); if (selMask.current) clearSel(); return } // deselect (and block the browser's bookmark shortcut)
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllRef.current(); return } // select all (blocks the browser's text select-all)
      if (mod && e.key.toLowerCase() === 'i' && e.shiftKey) { e.preventDefault(); invertSelRef.current(); return } // invert selection (Ctrl+Shift+I, Photoshop-style)
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); selToLayerRef.current(e.shiftKey); return }
      if (mod) return // leave other Ctrl/Cmd combos alone
      if (isField(e.target)) return
      if (transformingRef.current) {
        if (e.key === 'Enter') { e.preventDefault(); tfActions.current.apply(); return }
        if (e.key === 'Escape') { e.preventDefault(); tfActions.current.cancel(); return }
      }
      if (e.code === 'Space') { e.preventDefault(); setSpacePan(true); return }
      if (e.key === 't' || e.key === 'T') { if (transformingRef.current) tfActions.current.apply(); else tfActions.current.enter(); return }
      // polygon lasso: Enter closes the outline, Backspace removes the last vertex,
      // Escape abandons it (all before the generic Escape)
      if (e.key === 'Enter' && lassoPts.current.length >= 3) { e.preventDefault(); commitLasso(); drawOverlayRef.current(); return }
      if (e.key === 'Enter' && penPts.current.length >= 3) { e.preventDefault(); commitPenRef.current('select'); return }
      if (e.key === 'Enter' && toolRef.current === 'text' && textAnchor.current) { e.preventDefault(); commitTextRef.current(); return }
      if (e.key === 'Escape' && textAnchor.current) { e.preventDefault(); textAnchor.current = null; drawOverlayRef.current(); return }
      if (e.key === 'Backspace' && penPts.current.length && !drawing.current) {
        e.preventDefault()
        penPts.current.pop()
        setPenCount(penPts.current.length)
        if (!penPts.current.length) penHover.current = null
        drawOverlayRef.current()
        return
      }
      if (e.key === 'Backspace' && lassoPts.current.length && !drawing.current) {
        e.preventDefault()
        lassoPts.current.pop()
        if (!lassoPts.current.length) polyHover.current = null
        drawOverlayRef.current()
        return
      }
      if (e.key === 'Escape' && penPts.current.length) { e.preventDefault(); clearPenRef.current(); return }
      if (e.key === 'Escape' && lassoPts.current.length) { e.preventDefault(); lassoPts.current = []; polyHover.current = null; drawOverlayRef.current(); return }
      if (e.key === 'Escape') { e.preventDefault(); if (selMask.current) clearSel(); else setEditorView(false); return }
      if (e.key === '[') { setSize((s) => Math.max(1, s - Math.max(1, Math.round(s * 0.18)))); return }
      if (e.key === ']') { setSize((s) => Math.min(200, s + Math.max(1, Math.round(s * 0.18)))); return }
      if (e.key === '+' || e.key === '=') { zoomCentered(zoom * 1.3); return }
      if (e.key === '-' || e.key === '_') { zoomCentered(zoom / 1.3); return }
      if (e.key === 'x' || e.key === 'X') { const c = color; setColor(bgColor); setBgColor(c); return } // swap fg/bg
      if (e.key === 'd' || e.key === 'D') { setColor('#000000'); setBgColor('#ffffff'); return } // default colours
      const k = e.key.toLowerCase()
      // group keys (B/E/G/R) cycle their variants Photoshop-style; pressed from outside the
      // group they return to its last-used variant
      const grp = TOOL_GROUPS.find((g) => g.key === k)
      if (grp) {
        const cur = toolRef.current
        const i = grp.tools.findIndex((x) => x.t === cur)
        setTool(i >= 0 ? grp.tools[(i + 1) % grp.tools.length].t : (groupVariantRef.current[grp.id] ?? grp.tools[0].t))
        return
      }
      const map: Record<string, Tool> = { v: 'move', a: 'pathpen', y: 'text', w: 'wand', k: 'magic', s: 'clone', l: 'lasso', p: 'poly', m: 'rect', o: 'ellipse', u: 'shape', q: 'maskpaint', i: 'eyedropper', h: 'pan' }
      const t = map[k]
      if (t) setTool(t)
    }
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') setSpacePan(false) }
    const onBlur = () => setSpacePan(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [session, loadedSession, editorView, savingImage, zoom, pan, color, bgColor, dims, layers, activeId])

  // load previously uploaded fonts (persisted as data URLs) so they're usable every session
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kf-ie-fonts') || '[]') as { name: string; data: string }[]
      for (const f of saved) {
        if (document.fonts.check(`16px "${f.name}"`)) {
          setCustomFonts((p) => (p.includes(f.name) ? p : [...p, f.name]))
          continue
        }
        const ff = new FontFace(f.name, `url(${f.data})`)
        ff.load()
          .then((l) => {
            document.fonts.add(l)
            setCustomFonts((p) => (p.includes(f.name) ? p : [...p, f.name]))
          })
          .catch(() => {})
      }
    } catch { /* corrupt storage — ignore */ }
  }, [])

  // selecting a text layer with the Text tool loads its meta into the controls (edit mode);
  // switching layer or tool also starts a fresh undo session for live edits
  useEffect(() => {
    textEditSnap.current = null
    if (tool !== 'text') return
    const m = layers.find((l) => l.id === activeId)?.text
    if (!m) return
    setTextStr(m.str)
    setFontFamily(m.font)
    setFontSize(m.size)
    setFontBold(m.bold)
    setFontItalic(m.italic)
    setTextOutline(m.outline)
    setColor(m.fill)
    setBgColor(m.stroke)
    setTextWarp(m.warp?.kind ?? 'none')
    setTextBend(m.warp?.bend ?? 50)
    setTextVertical(!!m.vertical)
    setTextDistH(m.distH ?? 0)
    setTextDistV(m.distV ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, activeId, loadedSession])

  // text options changed: live-edit the active text layer, and refresh the drafting preview
  useEffect(() => {
    applyTextEditRef.current()
    if (textAnchor.current) drawOverlayRef.current()
  }, [textStr, fontFamily, fontSize, fontBold, fontItalic, textOutline, textWarp, textBend, textVertical, textDistH, textDistV, color, bgColor])

  if (!session) return null
  if (loadedSession !== session) return editorView ? <div className="ie-loading" role="status">
    <p>{loadError || 'Loading editable image…'}</p><button onClick={close}>Close editor</button>
  </div> : null

  const active = () => canvases.current.get(activeId)!
  const actx = () => active().getContext('2d', { willReadFrequently: true })!

  const activeLocked = !!layers.find(l => l.id === activeId)?.locked
  const allowEdit = (all = false, id = activeId) => {
    if (layers.some(l => l.locked && (all || l.id === id))) {
      flashMsg(all ? 'Unlock all layers before changing the canvas.' : 'This layer is locked. Unlock it to edit.')
      return false
    }
    return true
  }

  // ---- selection (raster mask) ----
  const scratch = () => {
    let sc = scratchRef.current
    if (!sc || sc.width !== dims.w || sc.height !== dims.h) {
      sc = makeCanvas(dims.w, dims.h)
      scratchRef.current = sc
    }
    return sc
  }
  // run a draw operation, limited to the selection mask if one exists
  const composeMasked = (draw: (ctx: CanvasRenderingContext2D) => void, erase: boolean) => {
    const layer = actx()
    if (!selMask.current) {
      layer.save()
      if (erase) layer.globalCompositeOperation = 'destination-out'
      draw(layer)
      layer.restore()
      return
    }
    const sc = scratch()
    const sctx = sc.getContext('2d')!
    sctx.save()
    sctx.globalCompositeOperation = 'source-over'
    sctx.clearRect(0, 0, dims.w, dims.h)
    draw(sctx)
    sctx.globalCompositeOperation = 'destination-in'
    sctx.drawImage(selMask.current, 0, 0)
    sctx.restore()
    layer.save()
    if (erase) layer.globalCompositeOperation = 'destination-out'
    layer.drawImage(sc, 0, 0)
    layer.restore()
  }
  const drawOverlay = () => {
    const ov = overlayRef.current
    if (!ov) return
    const octx = ov.getContext('2d')!
    octx.clearRect(0, 0, ov.width, ov.height)
    // in-progress lasso polyline
    if (lassoPts.current.length > 1) {
      const pts = lassoPts.current
      octx.beginPath()
      octx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i++) octx.lineTo(pts[i].x, pts[i].y)
      octx.lineWidth = 1.5 / effScale
      octx.setLineDash([6 / effScale, 4 / effScale])
      octx.strokeStyle = '#fff'
      octx.stroke()
      octx.strokeStyle = '#000'
      octx.lineDashOffset = 5 / effScale
      octx.stroke()
      octx.setLineDash([])
      octx.lineDashOffset = 0
    } else if (selMask.current) {
      // tint the selected region
      octx.save()
      octx.drawImage(selMask.current, 0, 0)
      octx.globalCompositeOperation = 'source-in'
      octx.fillStyle = 'rgba(90, 200, 255, 0.3)'
      octx.fillRect(0, 0, ov.width, ov.height)
      octx.restore()
    }
    if (cloneSrc.current) {
      const c = cloneSrc.current
      octx.strokeStyle = '#5cf'
      octx.lineWidth = 1.5 / effScale
      octx.beginPath()
      octx.moveTo(c.x - 6 / effScale, c.y)
      octx.lineTo(c.x + 6 / effScale, c.y)
      octx.moveTo(c.x, c.y - 6 / effScale)
      octx.lineTo(c.x, c.y + 6 / effScale)
      octx.stroke()
    }
    // marquee / draw / gradient drags: dashed live preview (stamps show a ghost)
    if (shapeSel.current && (tool === 'rect' || tool === 'ellipse' || tool === 'shape' || tool === 'gradient' || tool === 'drect' || tool === 'dellipse' || tool === 'dline' || tool === 'dstamp')) {
      const sh = shapeSel.current
      const isStamp = tool === 'shape' || tool === 'dstamp'
      const r = shapeRect(sh, isStamp ? shapeAspect() : undefined)
      octx.strokeStyle = tool.startsWith('d') || tool === 'gradient' ? color : '#5cf'
      octx.lineWidth = 1.5 / effScale
      octx.setLineDash([5 / effScale, 4 / effScale])
      if (tool === 'rect' || tool === 'drect') octx.strokeRect(r.x, r.y, r.w, r.h)
      else if (tool === 'ellipse' || tool === 'dellipse') {
        octx.beginPath()
        octx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
        octx.stroke()
      } else if (tool === 'gradient' || tool === 'dline') {
        const end = sh.shift ? snap45(sh) : { x1: sh.x1, y1: sh.y1 }
        octx.beginPath()
        octx.moveTo(sh.x0, sh.y0)
        octx.lineTo(end.x1, end.y1)
        octx.stroke()
        if (tool === 'gradient') {
          // dots mark start (foreground colour) and end (background colour)
          octx.setLineDash([])
          octx.fillStyle = color
          octx.beginPath(); octx.arc(sh.x0, sh.y0, 4 / effScale, 0, Math.PI * 2); octx.fill()
          octx.fillStyle = bgColor
          octx.beginPath(); octx.arc(end.x1, end.y1, 4 / effScale, 0, Math.PI * 2); octx.fill()
        }
      } else if (customShape.current) {
        octx.strokeRect(r.x, r.y, r.w, r.h)
        octx.globalAlpha = 0.45
        octx.drawImage(customShape.current, r.x, r.y, r.w, r.h)
        octx.globalAlpha = 1
      }
      octx.setLineDash([])
    }
    // bezier Pen: the curve so far, anchors (squares), curve handles, and a rubber band
    if (tool === 'pathpen' && penPts.current.length) {
      const pts = penPts.current
      octx.strokeStyle = '#5cf'
      octx.lineWidth = 1.5 / effScale
      octx.stroke(buildPenPath(false))
      if (penHover.current && !drawing.current) {
        octx.setLineDash([4 / effScale, 4 / effScale])
        octx.beginPath()
        octx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y)
        octx.lineTo(penHover.current.x, penHover.current.y)
        octx.stroke()
        octx.setLineDash([])
      }
      for (const a of pts) {
        if (a.hx || a.hy) {
          octx.strokeStyle = 'rgba(90,200,255,0.55)'
          octx.lineWidth = 1 / effScale
          octx.beginPath()
          octx.moveTo(a.x - a.hx, a.y - a.hy)
          octx.lineTo(a.x + a.hx, a.y + a.hy)
          octx.stroke()
          for (const [hx, hy] of [[a.x + a.hx, a.y + a.hy], [a.x - a.hx, a.y - a.hy]]) {
            octx.beginPath()
            octx.arc(hx, hy, 2.5 / effScale, 0, Math.PI * 2)
            octx.fillStyle = '#5cf'
            octx.fill()
          }
        }
        const s = 4 / effScale
        octx.fillStyle = '#fff'
        octx.strokeStyle = '#5cf'
        octx.lineWidth = 1.2 / effScale
        octx.fillRect(a.x - s, a.y - s, s * 2, s * 2)
        octx.strokeRect(a.x - s, a.y - s, s * 2, s * 2)
      }
    }
    // text tool: live preview of exactly what commit will paint, plus an anchor cross
    if (tool === 'text' && textAnchor.current) {
      const at = textAnchor.current
      drawTextInto(octx, at)
      octx.strokeStyle = 'rgba(90,200,255,0.85)'
      octx.lineWidth = 1 / effScale
      octx.setLineDash([3 / effScale, 3 / effScale])
      const r = 12 / effScale
      octx.beginPath()
      octx.moveTo(at.x - r, at.y)
      octx.lineTo(at.x + r, at.y)
      octx.moveTo(at.x, at.y - r)
      octx.lineTo(at.x, at.y + r)
      octx.stroke()
      octx.setLineDash([])
    }
    // polygon lasso: vertex dots, a rubber-band to the cursor, and a "click to close" ring
    if (tool === 'poly' && lassoPts.current.length) {
      const pts = lassoPts.current
      if (polyHover.current) {
        octx.beginPath()
        octx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y)
        octx.lineTo(polyHover.current.x, polyHover.current.y)
        octx.lineWidth = 1.5 / effScale
        octx.setLineDash([4 / effScale, 4 / effScale])
        octx.strokeStyle = '#5cf'
        octx.stroke()
        octx.setLineDash([])
      }
      for (let i = 0; i < pts.length; i++) {
        octx.beginPath()
        octx.arc(pts[i].x, pts[i].y, (i === 0 ? 5 : 3) / effScale, 0, Math.PI * 2)
        octx.fillStyle = i === 0 ? '#ffcc33' : '#fff'
        octx.strokeStyle = '#0b1118'
        octx.lineWidth = 1 / effScale
        octx.fill()
        octx.stroke()
      }
    }
    // symmetry guide: dashed line down the mirror axis while mirror drawing is on
    if (mirrorX && (tool === 'brush' || tool === 'pencil' || tool === 'pen' || tool === 'eraser')) {
      octx.strokeStyle = 'rgba(255, 204, 51, 0.7)'
      octx.lineWidth = 1 / effScale
      octx.setLineDash([8 / effScale, 6 / effScale])
      octx.beginPath()
      octx.moveTo(dims.w / 2, 0)
      octx.lineTo(dims.w / 2, dims.h)
      octx.stroke()
      octx.setLineDash([])
    }
    if (transforming && tfSrc.current) {
      const b = tfBox.current
      const corners = [tfMap(b.x, b.y), tfMap(b.x + b.w, b.y), tfMap(b.x + b.w, b.y + b.h), tfMap(b.x, b.y + b.h)]
      const rot = tfRotateHandle()
      const top = tfMap(b.x + b.w / 2, b.y)
      octx.lineWidth = 1.4 / effScale
      octx.strokeStyle = '#5cf'
      octx.beginPath()
      octx.moveTo(corners[0].x, corners[0].y)
      for (let i = 1; i < 4; i++) octx.lineTo(corners[i].x, corners[i].y)
      octx.closePath()
      octx.stroke()
      // rotate handle stem
      octx.beginPath()
      octx.moveTo(top.x, top.y)
      octx.lineTo(rot.x, rot.y)
      octx.stroke()
      const hs = 5 / effScale
      octx.fillStyle = '#fff'
      octx.strokeStyle = '#2b6cff'
      for (const c of [...corners, rot]) {
        octx.beginPath()
        octx.rect(c.x - hs, c.y - hs, hs * 2, hs * 2)
        octx.fill()
        octx.stroke()
      }
    }
  }
  // keep the ref pointing at the latest closure (the symmetry-guide effect above the early return uses it)
  drawOverlayRef.current = drawOverlay
  const tfRotateHandle = (): Pt2 => {
    const b = tfBox.current
    const top = tfMap(b.x + b.w / 2, b.y)
    const c = tfMap(b.x + b.w / 2, b.y + b.h / 2)
    const dx = top.x - c.x
    const dy = top.y - c.y
    const len = Math.hypot(dx, dy) || 1
    const out = 28 / scale
    return { x: top.x + (dx / len) * out, y: top.y + (dy / len) * out }
  }

  // ---- undo (snapshot of the layers an op touches) ----
  // Snapshot of the current document. `ids` limits the expensive pixel capture to the layers
  // the op will actually mutate (a brush stroke touches ONE layer — copying every layer's raw
  // RGBA per stroke cost hundreds of MB and a visible hitch on big multi-layer docs); layer
  // meta (order/names/opacity) is always captured in full since it's cheap.
  const captureSnap = (ids?: Set<string>): Snap => ({
    dims: { ...dims },
    activeId,
    layers: layers.map((L) => {
      if (ids && !ids.has(L.id)) return { meta: { ...L } }
      const cv = canvases.current.get(L.id)!
      return { meta: { ...L }, data: cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height) }
    }),
  })
  const restoreSnap = (snap: Snap) => {
    const map = new Map<string, HTMLCanvasElement>()
    for (const L of snap.layers) {
      if (L.data) {
        const cv = makeCanvas(L.data.width, L.data.height)
        cv.getContext('2d')!.putImageData(L.data, 0, 0)
        map.set(L.meta.id, cv)
      } else {
        // untouched by the op — its current pixels ARE the pre-op pixels
        map.set(L.meta.id, canvases.current.get(L.meta.id) ?? makeCanvas(snap.dims.w, snap.dims.h))
      }
    }
    canvases.current = map
    setDims(snap.dims)
    setLayers(snap.layers.map((L) => L.meta))
    setActiveId(snap.activeId)
    textEditSnap.current = null // undo/redo ends any live text-edit session
  }
  const snapBytes = (s: Snap) => s.layers.reduce((n, L) => n + (L.data ? L.data.data.byteLength : 0), 0)
  // call BEFORE a mutating op: pushes the pre-op state so it can be undone (and kills the redo
  // chain, since a fresh edit invalidates any redo history). By default a mutating op also
  // rasterizes the active layer's live text (painting on a text layer converts it to pixels —
  // undo brings the editability back); text/move/layer-management ops pass false to keep it.
  // `scope: 'active'` = the op mutates ONLY the active layer's pixels (hot stroke paths);
  // anything that adds/removes/reorders layers, resizes, or touches other layers uses 'all'.
  const snapshot = (rasterizeText: boolean | 'all' = true, scope: 'all' | 'active' = 'all') => {
    if (rasterizeText && !allowEdit(rasterizeText === 'all')) return false
    undoStack.current.push(captureSnap(scope === 'active' ? new Set([activeId]) : undefined))
    // depth-capped AND byte-budgeted — a dozen 2048² multi-layer snapshots is real memory
    let total = undoStack.current.reduce((n, s) => n + snapBytes(s), 0)
    while (undoStack.current.length > 12 || (total > 384e6 && undoStack.current.length > 2)) {
      total -= snapBytes(undoStack.current.shift()!)
    }
    redoStack.current = []
    setCanUndo(true)
    setCanRedo(false)
    if (rasterizeText) {
      setLayers((ls) => ls.map((l) => ((rasterizeText === 'all' || l.id === activeId) && l.text ? { ...l, text: undefined } : l)))
    }
    return true
  }
  // capture the redo/undo counterpart of `snap`: pixel data for exactly the layers it carries
  const counterSnap = (snap: Snap) => {
    const previousIds = new Set(snap.layers.map(l => l.meta.id))
    const changedIds = new Set(snap.layers.filter(l => l.data).map(l => l.meta.id))
    // Undoing an add removes its canvas; redo must carry those new pixels explicitly.
    for (const l of layers) if (!previousIds.has(l.id)) changedIds.add(l.id)
    return captureSnap(changedIds)
  }
  const undo = () => {
    const snap = undoStack.current.pop()
    if (!snap) return
    redoStack.current.push(counterSnap(snap)) // remember current state so redo can return to it
    restoreSnap(snap)
    setCanUndo(undoStack.current.length > 0)
    setCanRedo(true)
  }
  const redo = () => {
    const snap = redoStack.current.pop()
    if (!snap) return
    undoStack.current.push(counterSnap(snap))
    restoreSnap(snap)
    setCanRedo(redoStack.current.length > 0)
    setCanUndo(true)
  }

  const flashMsg = (m: string) => {
    setFlash(m)
    window.setTimeout(() => setFlash(''), 2600)
  }

  // screen → native pixel coords (canvas rect already reflects zoom + pan)
  const toPx = (e: React.PointerEvent): Pt => {
    const r = dispRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * dims.w, y: ((e.clientY - r.top) / r.height) * dims.h }
  }

  // soft round dab (hardness → radial falloff), limited to the selection if any.
  // With mirror-X on, every dab is repeated across the vertical canvas centre (symmetry drawing).
  const paintDab = (x: number, y: number) => {
    const erase = drawTool === 'eraser'
    const col = erase ? '#000000' : color
    const r = size / 2
    // pencil = crisp aliased squares (pixel art); pen = hard round ink (hardness locked 100)
    const h = drawTool === 'pen' ? 1 : hardness / 100
    const shape = (ctx: CanvasRenderingContext2D, cx: number, cy: number) => {
      if (drawTool === 'pencil') {
        const s = Math.max(1, Math.round(size))
        ctx.fillStyle = col
        ctx.fillRect(Math.round(cx - s / 2), Math.round(cy - s / 2), s, s)
        return
      }
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      if (h >= 0.99) {
        ctx.fillStyle = col
      } else {
        const g = ctx.createRadialGradient(cx, cy, Math.max(0.01, r * h), cx, cy, r)
        g.addColorStop(0, hexToRgba(col, 1))
        g.addColorStop(1, hexToRgba(col, 0))
        ctx.fillStyle = g
      }
      ctx.fill()
    }
    const sb = strokeBuf.current
    const dabAt = sb
      ? (cx: number, cy: number) => shape(sb.buf.getContext('2d')!, cx, cy) // full alpha into the buffer
      : (cx: number, cy: number) => composeMasked((ctx) => shape(ctx, cx, cy), erase)
    dabAt(x, y)
    if (mirrorX) {
      const mx = dims.w - x
      if (Math.abs(mx - x) > 0.5) dabAt(mx, y)
    }
    scheduleRecomposite()
  }

  // rebuild the active layer from the stroke buffer: original pixels, then the whole stroke
  // applied ONCE at the stroke opacity (respecting the selection mask). Runs per composite
  // frame while a reduced-opacity stroke is live, and finally on pointer-up.
  const applyStrokeBuffer = () => {
    const sb = strokeBuf.current
    if (!sb) return
    const cv = canvases.current.get(activeId)
    if (!cv) return
    let src: HTMLCanvasElement = sb.buf
    if (selMask.current) {
      const tmp = makeCanvas(dims.w, dims.h)
      const tc = tmp.getContext('2d')!
      tc.drawImage(sb.buf, 0, 0)
      tc.globalCompositeOperation = 'destination-in'
      tc.drawImage(selMask.current, 0, 0)
      src = tmp
    }
    const ctx = cv.getContext('2d', { willReadFrequently: true })!
    ctx.clearRect(0, 0, dims.w, dims.h)
    ctx.drawImage(sb.snap, 0, 0)
    ctx.save()
    ctx.globalAlpha = sb.opacity
    ctx.globalCompositeOperation = sb.erase ? 'destination-out' : 'source-over'
    ctx.drawImage(src, 0, 0)
    ctx.restore()
  }

  // select brush (quick mask): dabs paint INTO the selection mask instead of the layer.
  // Alt at pointerdown subtracts from the selection for the whole stroke.
  const paintMaskDab = (x: number, y: number, subtract: boolean) => {
    let m = selMask.current
    if (!m) {
      m = makeCanvas(dims.w, dims.h)
      selMask.current = m
    }
    const ctx = m.getContext('2d')!
    const r = size / 2
    const h = hardness / 100
    ctx.save()
    ctx.globalCompositeOperation = subtract ? 'destination-out' : 'source-over'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    if (h >= 0.99) {
      ctx.fillStyle = '#fff'
    } else {
      const g = ctx.createRadialGradient(x, y, Math.max(0.01, r * h), x, y, r)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
    }
    ctx.fill()
    ctx.restore()
    setHasSel(true)
    scheduleOverlay()
  }

  const cloneDab = (x: number, y: number) => {
    const snap = strokeSnap.current!
    const off = cloneOffset.current!
    composeMasked((ctx) => {
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, y, size / 2, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(snap, off.x, off.y)
      ctx.restore()
    }, false)
    scheduleRecomposite()
  }

  const magicErase = (px: number, py: number) => {
    const ctx = actx()
    const w = dims.w
    const h = dims.h
    const id = ctx.getImageData(0, 0, w, h)
    const d = id.data
    const sx = Math.floor(px)
    const sy = Math.floor(py)
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return
    const si = (sy * w + sx) * 4
    const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3]
    const tolSq = 3 * tol * tol
    const stack = [sy * w + sx]
    const seen = new Uint8Array(w * h)
    const flooded: number[] = [] // pixels cleared this click — erode inward from their border
    while (stack.length) {
      const p = stack.pop()!
      if (seen[p]) continue
      seen[p] = 1
      const o = p * 4
      const dr = d[o] - tr, dg = d[o + 1] - tg, db = d[o + 2] - tb, da = d[o + 3] - ta
      if (dr * dr + dg * dg + db * db + da * da > tolSq) continue
      d[o + 3] = 0
      flooded.push(p)
      const x = p % w
      const y = (p / w) | 0
      if (x > 0) stack.push(p - 1)
      if (x < w - 1) stack.push(p + 1)
      if (y > 0) stack.push(p - w)
      if (y < h - 1) stack.push(p + w)
    }
    // eat the anti-aliased rim: erode `edgePx` px inward from the freshly-cleared boundary only
    // (so repeated clicks don't compound away the art).
    const n = Math.max(0, Math.round(edgePx))
    if (n && flooded.length) {
      const cleared = new Uint8Array(w * h)
      let frontier = flooded
      for (let k = 0; k < n && frontier.length; k++) {
        const next: number[] = []
        for (const p of frontier) {
          const x = p % w, y = (p / w) | 0
          const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]
          for (const q of nb) {
            if (q < 0 || cleared[q]) continue
            if (d[q * 4 + 3] !== 0) { cleared[q] = 1; d[q * 4 + 3] = 0; next.push(q) }
          }
        }
        frontier = next
      }
    }
    ctx.putImageData(id, 0, 0)
    recomposite()
  }

  const floodFill = (px: number, py: number) => {
    const ctx = actx()
    const w = dims.w
    const h = dims.h
    const id = ctx.getImageData(0, 0, w, h)
    const d = id.data
    const sx = Math.floor(px)
    const sy = Math.floor(py)
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return
    const si = (sy * w + sx) * 4
    const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3]
    const fr = parseInt(color.slice(1, 3), 16)
    const fg = parseInt(color.slice(3, 5), 16)
    const fb = parseInt(color.slice(5, 7), 16)
    const tolSq = 3 * tol * tol
    const mask = selMask.current ? selMask.current.getContext('2d')!.getImageData(0, 0, w, h).data : null
    const inSel = (i: number) => !mask || mask[i * 4 + 3] > 127
    const stack = [sy * w + sx]
    const seen = new Uint8Array(w * h)
    while (stack.length) {
      const p = stack.pop()!
      if (seen[p]) continue
      seen[p] = 1
      const o = p * 4
      const dr = d[o] - tr, dg = d[o + 1] - tg, db = d[o + 2] - tb, da = d[o + 3] - ta
      if (dr * dr + dg * dg + db * db + da * da > tolSq) continue
      if (!inSel(p)) continue
      const x = p % w
      const y = (p / w) | 0
      d[o] = fr; d[o + 1] = fg; d[o + 2] = fb; d[o + 3] = 255
      if (x > 0) stack.push(p - 1)
      if (x < w - 1) stack.push(p + 1)
      if (y > 0) stack.push(p - w)
      if (y < h - 1) stack.push(p + w)
    }
    ctx.putImageData(id, 0, 0)
    recomposite()
  }

  // magic wand: flood-select contiguous similar pixels from what's on screen → a mask
  const magicWand = (px: number, py: number) => {
    const src = dispRef.current!
    const w = dims.w
    const h = dims.h
    const d = src.getContext('2d')!.getImageData(0, 0, w, h).data
    const sx = Math.floor(px)
    const sy = Math.floor(py)
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return
    const si = (sy * w + sx) * 4
    const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3]
    const tolSq = 3 * tol * tol
    const stack = [sy * w + sx]
    const sel = new Uint8Array(w * h)
    while (stack.length) {
      const p = stack.pop()!
      if (sel[p]) continue
      const o = p * 4
      const dr = d[o] - tr, dg = d[o + 1] - tg, db = d[o + 2] - tb, da = d[o + 3] - ta
      if (dr * dr + dg * dg + db * db + da * da > tolSq) continue
      sel[p] = 1
      const x = p % w
      const y = (p / w) | 0
      if (x > 0) stack.push(p - 1)
      if (x < w - 1) stack.push(p + 1)
      if (y > 0) stack.push(p - w)
      if (y < h - 1) stack.push(p + w)
    }
    const mask = makeCanvas(w, h)
    const mctx = mask.getContext('2d')!
    const out = mctx.createImageData(w, h)
    for (let p = 0; p < sel.length; p++)
      if (sel[p]) {
        const o = p * 4
        out.data[o] = 255
        out.data[o + 1] = 255
        out.data[o + 2] = 255
        out.data[o + 3] = 255
      }
    mctx.putImageData(out, 0, 0)
    selMask.current = mask
    setHasSel(true)
    drawOverlay()
  }

  // eyedropper: sample the composite colour under the cursor → foreground colour
  const eyedrop = (px: number, py: number) => {
    const src = dispRef.current!
    const sx = Math.floor(px)
    const sy = Math.floor(py)
    if (sx < 0 || sy < 0 || sx >= dims.w || sy >= dims.h) return
    const d = src.getContext('2d')!.getImageData(sx, sy, 1, 1).data
    if (d[3] === 0) return // ignore fully transparent
    const hex = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    setColor(hex)
  }

  // rasterise the lasso polygon into the selection mask
  // ---- magnetic edge-snap for the lasso tools ----
  // Cache the composite's pixels once per gesture (reading the display canvas is cheap — it's
  // created with willReadFrequently).
  const captureLassoPix = () => {
    const disp = dispRef.current
    lassoPix.current = disp ? disp.getContext('2d')!.getImageData(0, 0, dims.w, dims.h) : null
  }
  /** Snap a point to the strongest nearby edge (alpha silhouette first, luminance second).
   *  Perfect for cutout art: the lasso hugs the sprite's outline instead of your shaky hand. */
  const snapToEdge = (p: Pt): Pt => {
    const pix = lassoPix.current
    if (!magnet || !pix) return p
    const { width: w, height: h, data: d } = pix
    const R = 10 // search radius in source px
    const cx = Math.round(p.x)
    const cy = Math.round(p.y)
    const at = (x: number, y: number, ch: number) => d[(clampN(y, 0, h - 1) * w + clampN(x, 0, w - 1)) * 4 + ch]
    const lum = (x: number, y: number) => at(x, y, 0) * 0.3 + at(x, y, 1) * 0.59 + at(x, y, 2) * 0.11
    let best = p
    let bestScore = 24 // threshold: below this, no snapping (keeps flat areas free-hand)
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx
        const y = cy + dy
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue
        const ga = Math.abs(at(x + 1, y, 3) - at(x - 1, y, 3)) + Math.abs(at(x, y + 1, 3) - at(x, y - 1, 3))
        const gl = Math.abs(lum(x + 1, y) - lum(x - 1, y)) + Math.abs(lum(x, y + 1) - lum(x, y - 1))
        // alpha edges (the sprite silhouette) dominate; distance falloff keeps the snap local
        const score = (ga * 2 + gl * 0.5) * (1 - Math.hypot(dx, dy) / (R * 1.5))
        if (score > bestScore) {
          bestScore = score
          best = { x, y }
        }
      }
    }
    return best
  }

  const commitLasso = () => {
    polyHover.current = null
    lassoPix.current = null
    if (lassoPts.current.length < 3) {
      lassoPts.current = []
      return
    }
    const mask = makeCanvas(dims.w, dims.h)
    const mctx = mask.getContext('2d')!
    mctx.fillStyle = '#fff'
    mctx.beginPath()
    mctx.moveTo(lassoPts.current[0].x, lassoPts.current[0].y)
    for (let i = 1; i < lassoPts.current.length; i++) mctx.lineTo(lassoPts.current[i].x, lassoPts.current[i].y)
    mctx.closePath()
    mctx.fill()
    selMask.current = mask
    lassoPts.current = []
    setHasSel(true)
  }

  /** Normalize the in-progress marquee to {x, y, w, h}. Shift locks a square/circle — or, when
   * an `aspect` (h/w) is given (custom shape), locks the shape's own proportions. */
  const shapeRect = (s: { x0: number; y0: number; x1: number; y1: number; shift: boolean }, aspect?: number) => {
    let w = s.x1 - s.x0
    let h = s.y1 - s.y0
    if (s.shift) {
      if (aspect && aspect > 0) {
        h = (h < 0 ? -1 : 1) * Math.abs(w) * aspect
      } else {
        const m = Math.max(Math.abs(w), Math.abs(h))
        w = (w < 0 ? -1 : 1) * m
        h = (h < 0 ? -1 : 1) * m
      }
    }
    return { x: Math.min(s.x0, s.x0 + w), y: Math.min(s.y0, s.y0 + h), w: Math.abs(w), h: Math.abs(h) }
  }
  const shapeAspect = () =>
    customShape.current && customShape.current.width > 0 ? customShape.current.height / customShape.current.width : undefined
  /** Finish a rect/ellipse/shape marquee drag into a selection mask (tiny drag = clear). */
  const commitShape = (kind: 'rect' | 'ellipse' | 'shape') => {
    const sh = shapeSel.current
    shapeSel.current = null
    if (!sh) return
    const r = shapeRect(sh, kind === 'shape' ? shapeAspect() : undefined)
    if (r.w < 3 || r.h < 3) {
      clearSel()
      return
    }
    const mask = makeCanvas(dims.w, dims.h)
    const mctx = mask.getContext('2d')!
    mctx.fillStyle = '#fff'
    if (kind === 'rect') mctx.fillRect(r.x, r.y, r.w, r.h)
    else if (kind === 'ellipse') {
      mctx.beginPath()
      mctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
      mctx.fill()
    } else {
      if (!customShape.current) return
      // the stamp's ALPHA is the selection (masks composite by alpha everywhere downstream)
      mctx.drawImage(customShape.current, r.x, r.y, r.w, r.h)
    }
    selMask.current = mask
    setHasSel(true)
  }

  // ---- free-transform of the active layer (or just the current SELECTION) ----
  /** Alpha bounds of one canvas (the selection mask is opaque where selected). */
  const alphaBounds = (cv: HTMLCanvasElement) => {
    const w = cv.width
    const h = cv.height
    const d = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data
    let minX = w, minY = h, maxX = -1, maxY = -1
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
    return { minX, minY, maxX, maxY }
  }
  const enterTransform = () => {
    if (!allowEdit()) return
    const src = makeCanvas(dims.w, dims.h)
    const sctx = src.getContext('2d')!
    sctx.drawImage(active(), 0, 0)
    if (selMask.current) {
      // transform ONLY the selected pixels: float them in tfSrc, keep the rest of the
      // layer in tfHole (drawn untransformed underneath), box = the selection's bounds
      sctx.globalCompositeOperation = 'destination-in'
      sctx.drawImage(selMask.current, 0, 0)
      sctx.globalCompositeOperation = 'source-over'
      const hole = makeCanvas(dims.w, dims.h)
      const hctx = hole.getContext('2d')!
      hctx.drawImage(active(), 0, 0)
      hctx.globalCompositeOperation = 'destination-out'
      hctx.drawImage(selMask.current, 0, 0)
      tfHole.current = hole
      const b = alphaBounds(selMask.current)
      tfBox.current = b.maxX < 0 ? { x: 0, y: 0, w: dims.w, h: dims.h } : { x: b.minX, y: b.minY, w: b.maxX - b.minX + 1, h: b.maxY - b.minY + 1 }
      clearSel() // the marching ants no longer match once the pixels start moving
    } else {
      tfHole.current = null
      const b = contentBounds()
      tfBox.current = b.maxX < 0 ? { x: 0, y: 0, w: dims.w, h: dims.h } : { x: b.minX, y: b.minY, w: b.maxX - b.minX + 1, h: b.maxY - b.minY + 1 }
    }
    tfSrc.current = src
    tf.current = { s: 1, rot: 0, tx: 0, ty: 0 }
    setTransforming(true)
  }
  const applyTransform = () => {
    if (tfSrc.current) {
      if (!snapshot()) return
      // a PURE translation must land on whole pixels — fractional offsets resample the whole
      // layer into permanent blur. Rotation/scale resample inherently, so leave those exact.
      if (tf.current.rot === 0 && tf.current.s === 1) {
        tf.current = { ...tf.current, tx: Math.round(tf.current.tx), ty: Math.round(tf.current.ty) }
      }
      const out = makeCanvas(dims.w, dims.h)
      const o = out.getContext('2d')!
      if (tfHole.current) o.drawImage(tfHole.current, 0, 0) // the unselected rest stays put
      applyTf(o)
      o.drawImage(tfSrc.current, 0, 0)
      o.resetTransform() // contexts persist with their canvas — a leftover transform breaks all later painting
      canvases.current.set(activeId, out)
    }
    tfSrc.current = null
    tfHole.current = null
    setTransforming(false)
    recomposite()
  }
  const cancelTransform = () => {
    tfSrc.current = null
    tfHole.current = null
    setTransforming(false)
    recomposite()
  }
  const pointInQuad = (p: Pt2, q: Pt2[]) => {
    let inside = false
    for (let i = 0, j = 3; i < 4; j = i++) {
      if ((q[i].y > p.y) !== (q[j].y > p.y) && p.x < ((q[j].x - q[i].x) * (p.y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) inside = !inside
    }
    return inside
  }
  const tfHit = (p: Pt2): 'move' | 'scale' | 'rotate' | null => {
    const b = tfBox.current
    const hs = 10 / effScale
    const corners = [tfMap(b.x, b.y), tfMap(b.x + b.w, b.y), tfMap(b.x + b.w, b.y + b.h), tfMap(b.x, b.y + b.h)]
    const rot = tfRotateHandle()
    if (Math.hypot(p.x - rot.x, p.y - rot.y) <= hs) return 'rotate'
    for (const c of corners) if (Math.hypot(p.x - c.x, p.y - c.y) <= hs) return 'scale'
    if (pointInQuad(p, corners)) return 'move'
    return null
  }
  const tfCenterMapped = () => ({ x: tfCenter().x + tf.current.tx, y: tfCenter().y + tf.current.ty })

  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2) return // right-click opens the context menu — it must never start a drag or touch the selection
    setCtxMenu(null)
    try { dispRef.current!.setPointerCapture(e.pointerId) } catch {}
    if (transforming) {
      const p = toPx(e)
      const hit = tfHit(p)
      if (!hit) return
      const cm = tfCenterMapped()
      drawing.current = true
      tfDrag.current = {
        mode: hit,
        sx: p.x, sy: p.y,
        s0: tf.current.s, rot0: tf.current.rot,
        d0: Math.hypot(p.x - cm.x, p.y - cm.y) || 1,
        a0: Math.atan2(p.y - cm.y, p.x - cm.x),
      }
      return
    }
    if (drawTool === 'pan') {
      panStart.current = { px: e.clientX, py: e.clientY, x: pan.x, y: pan.y }
      drawing.current = true
      return
    }
    const p = toPx(e)
    if (['brush', 'pencil', 'pen', 'eraser', 'magic', 'fill', 'gradient', 'clone', 'drect', 'dellipse', 'dline', 'dstamp', 'text'].includes(drawTool) && !allowEdit()) return
    if (drawTool === 'move') {
      // smart move: pick the TOPMOST visible layer with opaque pixels under the cursor
      let targetId = activeId
      if (autoSelect) {
        const px = Math.round(clampN(p.x, 0, dims.w - 1))
        const py = Math.round(clampN(p.y, 0, dims.h - 1))
        for (let i = layers.length - 1; i >= 0; i--) {
          const L = layers[i]
          if (!L.visible || L.locked) continue
          const cv = canvases.current.get(L.id)
          if (!cv) continue
          const a = cv.getContext('2d', { willReadFrequently: true })!.getImageData(px, py, 1, 1).data[3]
          if (a > 8) {
            targetId = L.id
            break
          }
        }
        if (targetId !== activeId) {
          setActiveId(targetId)
          flashMsg(`Layer: ${layers.find((l) => l.id === targetId)?.name ?? ''}`)
        }
      }
      if (!allowEdit(false, targetId)) return
      snapshot(false) // moving a text layer keeps it editable (its anchor syncs on release)
      const src = makeCanvas(dims.w, dims.h)
      src.getContext('2d')!.drawImage(canvases.current.get(targetId)!, 0, 0)
      moveRef.current = { x: p.x, y: p.y, src, layerId: targetId, dx: 0, dy: 0 }
      drawing.current = true
      return
    }
    if (drawTool === 'eyedropper') {
      eyedrop(p.x, p.y)
      return
    }
    if (drawTool === 'wand') {
      magicWand(p.x, p.y)
      return
    }
    if (drawTool === 'magic') {
      if (!snapshot()) return
      magicErase(p.x, p.y)
      return
    }
    if (drawTool === 'fill') {
      if (!snapshot()) return
      floodFill(p.x, p.y)
      return
    }
    if (drawTool === 'text') {
      if (layers.find((l) => l.id === activeId)?.text) {
        // editing an existing text layer: click (and drag) moves it live
        updateTextLayer({ x: p.x, y: p.y })
        drawing.current = true
        return
      }
      // drafting: click positions the pending text; commit via Enter or ✔ Place
      textAnchor.current = p
      drawing.current = true
      drawOverlay()
      return
    }
    if (drawTool === 'pathpen') {
      const pts = penPts.current
      const hitR = 8 / effScale
      const hit = pts.findIndex((a) => Math.hypot(a.x - p.x, a.y - p.y) <= hitR)
      if (hit >= 0) {
        // existing anchor: drag moves it; Alt-drag re-pulls its curve handles (convert point)
        penDrag.current = { index: hit, mode: e.altKey ? 'handle' : 'move' }
      } else {
        pts.push({ x: p.x, y: p.y, hx: 0, hy: 0 })
        penDrag.current = { index: pts.length - 1, mode: 'handle' } // dragging pulls out a curve
        setPenCount(pts.length)
      }
      drawing.current = true
      drawOverlay()
      return
    }
    if (drawTool === 'rect' || drawTool === 'ellipse' || drawTool === 'shape' || drawTool === 'gradient' || drawTool === 'drect' || drawTool === 'dellipse' || drawTool === 'dline' || drawTool === 'dstamp') {
      if ((drawTool === 'shape' || drawTool === 'dstamp') && !customShape.current) {
        shapeInput.current?.click() // no stamp loaded yet — ask for one instead of dragging nothing
        return
      }
      shapeSel.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, shift: e.shiftKey }
      drawing.current = true
      return
    }
    if (drawTool === 'lasso') {
      if (magnet) captureLassoPix()
      lassoPts.current = [snapToEdge(p)]
      drawing.current = true
      return
    }
    if (drawTool === 'poly') {
      // click to place vertices; close by clicking the first point, double-clicking, or Enter
      const pts = lassoPts.current
      if (pts.length === 0 && magnet) captureLassoPix()
      const closeR = 8 / effScale
      if (pts.length >= 3 && (e.detail >= 2 || Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < closeR)) {
        commitLasso()
        drawOverlay()
        return
      }
      pts.push(snapToEdge(p))
      polyHover.current = p
      drawOverlay()
      return
    }
    if (drawTool === 'maskpaint') {
      // paint the selection itself — no layer snapshot, Alt subtracts for the whole stroke
      maskSub.current = e.altKey
      drawing.current = true
      lastPt.current = p
      paintMaskDab(p.x, p.y, maskSub.current)
      return
    }
    if (drawTool === 'clone') {
      if (e.altKey || !cloneSrc.current) {
        cloneSrc.current = { x: p.x, y: p.y }
        setHasCloneSrc(true)
        drawOverlay()
        return
      }
      if (!snapshot(true, 'active')) return // a clone stroke only touches the active layer
      const snap = makeCanvas(dims.w, dims.h)
      snap.getContext('2d')!.drawImage(active(), 0, 0)
      strokeSnap.current = snap
      cloneOffset.current = { x: p.x - cloneSrc.current.x, y: p.y - cloneSrc.current.y }
      drawing.current = true
      lastPt.current = p
      cloneDab(p.x, p.y)
      return
    }
    // brush / pencil / pen / eraser stroke (pen is always full-opacity ink)
    if (!snapshot(true, 'active')) return // strokes only touch the active layer — skip copying the rest
    if (strokeOpacity < 100 && drawTool !== 'pen') {
      const snap = makeCanvas(dims.w, dims.h)
      snap.getContext('2d')!.drawImage(active(), 0, 0)
      strokeBuf.current = { snap, buf: makeCanvas(dims.w, dims.h), erase: drawTool === 'eraser', opacity: strokeOpacity / 100 }
    }
    drawing.current = true
    if (e.shiftKey && lastEnd.current) {
      // Shift+click strokes a STRAIGHT LINE from the previous stroke's endpoint (Photoshop-style)
      const a = lastEnd.current
      const dist = Math.hypot(p.x - a.x, p.y - a.y)
      const steps = Math.max(1, Math.floor(dist / Math.max(1, size / 4)))
      for (let i = 0; i <= steps; i++) paintDab(a.x + ((p.x - a.x) * i) / steps, a.y + ((p.y - a.y) * i) / steps)
      lastPt.current = p
      return
    }
    lastPt.current = p
    paintDab(p.x, p.y)
  }

  const onMove = (e: React.PointerEvent) => {
    if (transforming) {
      if (!tfDrag.current || !drawing.current) return
      const p = toPx(e)
      const d = tfDrag.current
      if (d.mode === 'move') {
        tf.current.tx += p.x - d.sx
        tf.current.ty += p.y - d.sy
        d.sx = p.x
        d.sy = p.y
      } else if (d.mode === 'scale') {
        const cm = tfCenterMapped()
        tf.current.s = Math.max(0.04, d.s0 * ((Math.hypot(p.x - cm.x, p.y - cm.y) || 1) / d.d0))
      } else {
        const cm = tfCenterMapped()
        tf.current.rot = d.rot0 + (Math.atan2(p.y - cm.y, p.x - cm.x) - d.a0)
      }
      recomposite()
      drawOverlay()
      return
    }
    if (drawTool === 'pan') {
      if (panStart.current) {
        const s = panStart.current
        setPan(clampPan({ x: s.x + (e.clientX - s.px), y: s.y + (e.clientY - s.py) }))
      }
      return
    }
    const p = toPx(e)
    if (drawTool === 'move') {
      if (moveRef.current) {
        const m = moveRef.current
        // write into the layer the drag STARTED on (smart move may have just switched activeId,
        // and state updates lag the pointer stream)
        const cv = canvases.current.get(m.layerId)
        if (!cv) return
        const ctx = cv.getContext('2d', { willReadFrequently: true })!
        ctx.clearRect(0, 0, dims.w, dims.h)
        // integer offsets only — a fractional drawImage resamples the whole layer (permanent blur)
        m.dx = Math.round(p.x - m.x)
        m.dy = Math.round(p.y - m.y)
        ctx.drawImage(m.src, m.dx, m.dy)
        scheduleRecomposite()
      }
      return
    }
    if (drawTool === 'poly') {
      // rubber-band preview from the last placed vertex to the cursor
      if (lassoPts.current.length) {
        polyHover.current = p
        scheduleOverlay()
      }
      return
    }
    if (cursorRef.current && showBrushCursor) {
      const sr = stageRef.current!.getBoundingClientRect()
      cursorRef.current.style.transform = `translate(${e.clientX - sr.left}px, ${e.clientY - sr.top}px)`
    }
    // pen hover: rubber-band from the last anchor to the cursor while not dragging
    if (drawTool === 'pathpen' && !drawing.current && penPts.current.length) {
      penHover.current = p
      scheduleOverlay()
    }
    if (!drawing.current) return
    if (drawTool === 'text') {
      if (layers.find((l) => l.id === activeId)?.text) {
        updateTextLayer({ x: p.x, y: p.y }) // dragging moves the live text layer
      } else {
        textAnchor.current = p // drag repositions the pending text
        scheduleOverlay()
      }
      return
    }
    if (drawTool === 'pathpen' && penDrag.current) {
      const a = penPts.current[penDrag.current.index]
      if (a) {
        if (penDrag.current.mode === 'move') {
          a.x = p.x
          a.y = p.y
        } else {
          a.hx = p.x - a.x
          a.hy = p.y - a.y
        }
        scheduleOverlay()
      }
      return
    }
    if ((drawTool === 'rect' || drawTool === 'ellipse' || drawTool === 'shape' || drawTool === 'gradient' || drawTool === 'drect' || drawTool === 'dellipse' || drawTool === 'dline' || drawTool === 'dstamp') && shapeSel.current) {
      shapeSel.current.x1 = p.x
      shapeSel.current.y1 = p.y
      shapeSel.current.shift = e.shiftKey
      scheduleOverlay()
      return
    }
    if (drawTool === 'lasso') {
      lassoPts.current.push(snapToEdge(p))
      scheduleOverlay()
      return
    }
    const a = lastPt.current!
    const dab =
      drawTool === 'clone' ? cloneDab
      : drawTool === 'maskpaint' ? (x: number, y: number) => paintMaskDab(x, y, maskSub.current)
      : paintDab
    const dist = Math.hypot(p.x - a.x, p.y - a.y)
    const steps = Math.max(1, Math.floor(dist / Math.max(1, size / 4)))
    for (let i = 1; i <= steps; i++) dab(a.x + ((p.x - a.x) * i) / steps, a.y + ((p.y - a.y) * i) / steps)
    lastPt.current = p
  }

  const onUp = () => {
    // one final composite after the stroke — refreshes the navigator thumbnail too, since
    // the rAF callback runs after drawing.current is cleared below
    if (drawing.current) scheduleRecomposite()
    if (transforming) {
      tfDrag.current = null
      drawing.current = false
      return
    }
    if (drawTool === 'move') {
      const m = moveRef.current
      if (m && (m.dx || m.dy)) {
        // keep a moved text layer's anchor in sync so re-editing renders where it now sits
        setLayers((ls) => ls.map((l) => (l.id === m.layerId && l.text
          ? { ...l, text: { ...l.text, x: l.text.x + m.dx, y: l.text.y + m.dy } }
          : l)))
      }
      moveRef.current = null
      drawing.current = false
      return
    }
    if (drawTool === 'pan') {
      panStart.current = null
      drawing.current = false
      return
    }
    if (drawTool === 'pathpen') {
      penDrag.current = null
      drawing.current = false
      return
    }
    if (drawTool === 'text') {
      drawing.current = false
      return
    }
    if ((drawTool === 'rect' || drawTool === 'ellipse' || drawTool === 'shape') && drawing.current) {
      commitShape(drawTool)
      drawOverlay()
      drawing.current = false
      return
    }
    if (drawTool === 'gradient' && drawing.current) {
      commitGradient()
      drawOverlay()
      drawing.current = false
      return
    }
    if ((drawTool === 'drect' || drawTool === 'dellipse' || drawTool === 'dline' || drawTool === 'dstamp') && drawing.current) {
      commitDraw(drawTool)
      drawOverlay()
      drawing.current = false
      return
    }
    if (drawTool === 'lasso' && drawing.current) {
      commitLasso()
      drawOverlay()
    }
    // remember where this stroke ended so Shift+click can stroke a straight line from it
    if (drawing.current && lastPt.current && (drawTool === 'brush' || drawTool === 'pencil' || drawTool === 'pen' || drawTool === 'eraser')) {
      lastEnd.current = lastPt.current
    }
    // finish a reduced-opacity stroke: bake the buffer into the layer one last time
    if (strokeBuf.current) {
      applyStrokeBuffer()
      strokeBuf.current = null
      scheduleRecomposite()
    }
    drawing.current = false
    lastPt.current = null
  }

  const clearSel = () => {
    selMask.current = null
    lassoPts.current = []
    setHasSel(false)
    drawOverlay()
  }
  const selectAll = () => {
    const mask = makeCanvas(dims.w, dims.h)
    const m = mask.getContext('2d')!
    m.fillStyle = '#fff'
    m.fillRect(0, 0, dims.w, dims.h)
    selMask.current = mask
    setHasSel(true)
    drawOverlay()
  }
  /** Invert the selection — the classic "select the background, invert, get the subject". */
  const invertSel = () => {
    if (!selMask.current) return
    const mask = makeCanvas(dims.w, dims.h)
    const m = mask.getContext('2d')!
    m.fillStyle = '#fff'
    m.fillRect(0, 0, dims.w, dims.h)
    m.globalCompositeOperation = 'destination-out'
    m.drawImage(selMask.current, 0, 0)
    m.globalCompositeOperation = 'source-over'
    selMask.current = mask
    setHasSel(true)
    drawOverlay()
  }
  /** The Pen path as a Path2D — bezier segments between anchors; `close` adds the return
   * segment for fills/selections (stroking leaves the path open). */
  const buildPenPath = (close: boolean) => {
    const pts = penPts.current
    const p = new Path2D()
    if (!pts.length) return p
    const seg = (a: (typeof pts)[number], b: (typeof pts)[number]) =>
      p.bezierCurveTo(a.x + a.hx, a.y + a.hy, b.x - b.hx, b.y - b.hy, b.x, b.y)
    p.moveTo(pts[0].x, pts[0].y)
    for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1])
    if (close && pts.length > 2) {
      seg(pts[pts.length - 1], pts[0])
      p.closePath()
    }
    return p
  }
  const clearPen = () => {
    penPts.current = []
    penDrag.current = null
    penHover.current = null
    setPenCount(0)
    drawOverlay()
  }
  /** Turn the Pen path into paint or a selection: fill / stroke (brush size) / marching ants. */
  const commitPen = (action: 'fill' | 'stroke' | 'select') => {
    const pts = penPts.current
    if (pts.length < 2 || (action !== 'stroke' && pts.length < 3)) {
      flashMsg(action === 'stroke' ? 'Place at least 2 points first' : 'Place at least 3 points first')
      return
    }
    const path = buildPenPath(action !== 'stroke')
    if (action === 'select') {
      const mask = makeCanvas(dims.w, dims.h)
      const m = mask.getContext('2d')!
      m.fillStyle = '#fff'
      m.fill(path)
      selMask.current = mask
      setHasSel(true)
    } else {
      if (!snapshot()) return
      const buf = makeCanvas(dims.w, dims.h)
      const b = buf.getContext('2d')!
      if (action === 'fill') {
        b.fillStyle = color
        b.fill(path)
      } else {
        b.strokeStyle = color
        b.lineWidth = Math.max(1, size)
        b.lineJoin = 'round'
        b.lineCap = 'round'
        b.stroke(path)
      }
      if (selMask.current) {
        b.globalCompositeOperation = 'destination-in'
        b.drawImage(selMask.current, 0, 0)
      }
      actx().drawImage(buf, 0, 0)
      recomposite()
    }
    clearPen()
  }

  /** Snap a drag's endpoint to the nearest 45° from its start (Shift on line/gradient drags). */
  const snap45 = (s: { x0: number; y0: number; x1: number; y1: number }) => {
    const dx = s.x1 - s.x0
    const dy = s.y1 - s.y0
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    const len = Math.hypot(dx, dy)
    return { x1: s.x0 + Math.cos(ang) * len, y1: s.y0 + Math.sin(ang) * len }
  }
  /** Paint a linear gradient (foreground → background colour) along the drag, clipped to the
   * selection when one is active. */
  const commitGradient = () => {
    const sh = shapeSel.current
    shapeSel.current = null
    if (!sh || Math.hypot(sh.x1 - sh.x0, sh.y1 - sh.y0) < 4) return
    const end = sh.shift ? snap45(sh) : { x1: sh.x1, y1: sh.y1 }
    if (!snapshot()) return
    const buf = makeCanvas(dims.w, dims.h)
    const b = buf.getContext('2d')!
    const gr = b.createLinearGradient(sh.x0, sh.y0, end.x1, end.y1)
    gr.addColorStop(0, color)
    gr.addColorStop(1, bgColor)
    b.fillStyle = gr
    b.fillRect(0, 0, dims.w, dims.h)
    if (selMask.current) {
      b.globalCompositeOperation = 'destination-in'
      b.drawImage(selMask.current, 0, 0)
    }
    actx().drawImage(buf, 0, 0)
    recomposite()
    flashMsg(`Gradient: foreground → background${selMask.current ? ' (in selection)' : ''}`)
  }
  /** Paint a filled shape (rect / ellipse / line / custom stamp) in the foreground colour,
   * clipped to the selection when one is active. */
  const commitDraw = (kind: 'drect' | 'dellipse' | 'dline' | 'dstamp') => {
    const sh = shapeSel.current
    shapeSel.current = null
    if (!sh) return
    const buf = makeCanvas(dims.w, dims.h)
    const b = buf.getContext('2d')!
    b.fillStyle = color
    b.strokeStyle = color
    if (kind === 'dline') {
      const end = sh.shift ? snap45(sh) : { x1: sh.x1, y1: sh.y1 }
      if (Math.hypot(end.x1 - sh.x0, end.y1 - sh.y0) < 2) return
      b.lineWidth = Math.max(1, size)
      b.lineCap = 'round'
      b.beginPath()
      b.moveTo(sh.x0, sh.y0)
      b.lineTo(end.x1, end.y1)
      b.stroke()
    } else {
      const r = shapeRect(sh, kind === 'dstamp' ? shapeAspect() : undefined)
      if (r.w < 2 || r.h < 2) return
      if (kind === 'drect') b.fillRect(r.x, r.y, r.w, r.h)
      else if (kind === 'dellipse') {
        b.beginPath()
        b.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
        b.fill()
      } else {
        if (!customShape.current) return
        // the stamp's alpha, tinted in the foreground colour
        b.drawImage(customShape.current, r.x, r.y, r.w, r.h)
        b.globalCompositeOperation = 'source-in'
        b.fillRect(0, 0, dims.w, dims.h)
        b.globalCompositeOperation = 'source-over'
      }
    }
    if (!snapshot()) return
    if (selMask.current) {
      b.globalCompositeOperation = 'destination-in'
      b.drawImage(selMask.current, 0, 0)
    }
    actx().drawImage(buf, 0, 0)
    recomposite()
  }
  /** Render a text layer's meta: outline in its stroke colour (thick, rounded — the
   * slot-symbol look), fill on top, centred on its anchor. Arc/Wave warps place each
   * character along the curve with tangent rotation; the outline pass runs for ALL
   * characters before any fill so thick outlines never cover a neighbour's fill. */
  const renderTextMeta = (g: CanvasRenderingContext2D, m: TextMeta) => {
    g.font = `${m.italic ? 'italic ' : ''}${m.bold ? 'bold ' : ''}${m.size}px "${m.font}"`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    const bend = m.warp ? clampN(m.warp.bend, -100, 100) : 0
    const warpOn = !!m.warp && Math.abs(bend) >= 3
    const vertical = !!m.vertical
    const dh = clampN(m.distH ?? 0, -100, 100) / 100
    const dv = clampN(m.distV ?? 0, -100, 100) / 100
    if (!warpOn && !vertical && !dh && !dv) {
      if (m.outline > 0) {
        g.strokeStyle = m.stroke
        g.lineWidth = m.outline
        g.strokeText(m.str, m.x, m.y)
      }
      g.fillStyle = m.fill
      g.fillText(m.str, m.x, m.y)
      return
    }
    // per-character layout in STRING SPACE: u runs along the string, v is perpendicular
    // (screen-down for horizontal text). Vertical orientation just swaps the axes.
    const chars = [...m.str]
    const baseAdv = vertical
      ? chars.map(() => m.size * 1.05) // stacked: advance by the em height
      : chars.map((c) => g.measureText(c).width)
    const total = Math.max(1, baseAdv.reduce((a, b2) => a + b2, 0))
    const b = bend / 100
    const kind = warpOn ? m.warp!.kind : null
    const bell = (t: number) => 1 - (2 * t - 1) ** 2 // 0 at the ends, 1 in the middle
    // shape parameter along the string (0..1, from unscaled advances)…
    let cum = 0
    const ts = chars.map((_, i) => {
      const t = (cum + baseAdv[i] / 2) / total
      cum += baseAdv[i]
      return t
    })
    // …then each character's scale (warp-kind dependent, times the H-distortion perspective)…
    const scales = ts.map((t) => {
      let sx = 1, sy = 1
      if (kind === 'bulge' || kind === 'shellL' || kind === 'shellU') sy = 1 + 0.8 * b * bell(t)
      else if (kind === 'fish') sx = 1 + 0.7 * b * bell(t)
      else if (kind === 'fisheye') sx = sy = 1 + 1.4 * b * bell(t) ** 3
      else if (kind === 'inflate') sx = sy = 1 + 0.5 * b * bell(t)
      else if (kind === 'squeeze') sy = 1 + 0.6 * b * (1 - 2 * bell(t))
      if (dh) { // perspective: letters grow toward one end, shrink toward the other
        const k = 1 + 0.9 * dh * (t - 0.5)
        sx *= k
        sy *= k
      }
      return { sx: Math.max(0.15, sx), sy: Math.max(0.15, sy) }
    })
    // …and scaled advances, so wider/narrower letters don't overlap or gap
    const advs = baseAdv.map((w, i) => w * (vertical ? scales[i].sy : scales[i].sx))
    const sTotal = Math.max(1, advs.reduce((a, c) => a + c, 0))
    const pass = (mode: 'stroke' | 'fill') => {
      let adv = 0
      for (let i = 0; i < chars.length; i++) {
        const s = adv + advs[i] / 2 - sTotal / 2 // arc-length from the string centre
        adv += advs[i]
        if (chars[i].trim() === '') continue
        const t = ts[i]
        const { sx, sy } = scales[i]
        let u = s, v = 0, rot = 0
        if (kind === 'arc') {
          // bend>0 arcs upward (rainbow): circle centre sits |R| below the anchor
          const angTotal = b * Math.PI // up to ±180° across the whole string
          const R = sTotal / Math.abs(angTotal)
          const sign = b > 0 ? 1 : -1
          const a = s / R
          u = R * Math.sin(a)
          v = sign * R * (1 - Math.cos(a))
          rot = sign * a
        } else if (kind === 'arch') {
          v = -b * m.size * 0.8 * bell(t) // parabolic lift, letters stay upright
        } else if (kind === 'shellL') {
          v = (sy - 1) * m.size * 0.5 // extra height grows DOWNWARD (top edge stays)
        } else if (kind === 'shellU') {
          v = -(sy - 1) * m.size * 0.5 // extra height grows UPWARD (bottom edge stays)
        } else if (kind === 'flag') {
          v = b * m.size * 0.5 * Math.sin(t * Math.PI * 3) // 1.5 ripples, upright letters
        } else if (kind === 'wave') {
          const amp = b * m.size * 0.6 // one full sine, letters tilt along the slope
          const ph = (s / sTotal) * Math.PI * 2
          v = amp * Math.sin(ph)
          rot = Math.atan((amp * Math.cos(ph) * Math.PI * 2) / sTotal)
        } else if (kind === 'fish') {
          v = b * m.size * 0.2 * Math.sin(t * Math.PI * 2) // body swells, slight S-curve
        } else if (kind === 'rise') {
          v = -b * s * 0.35 // constant slope up (or down) across the string
          rot = -Math.atan(0.35 * b)
        } else if (kind === 'twist') {
          rot = b * (t - 0.5) * Math.PI // rotation sweeps ±90° end to end at full bend
        }
        const px = vertical ? m.x + v : m.x + u
        const py = vertical ? m.y + u : m.y + v
        g.save()
        g.translate(px, py)
        g.rotate(rot)
        if (sx !== 1 || sy !== 1) g.scale(sx, sy)
        if (dv) g.transform(1, 0, -dv * 0.7, 1, 0, 0) // V-distortion: glyphs lean
        if (mode === 'stroke') {
          g.strokeStyle = m.stroke
          g.lineWidth = m.outline / ((sx + sy) / 2) // keep the outline visually uniform
          g.strokeText(chars[i], 0, 0)
        } else {
          g.fillStyle = m.fill
          g.fillText(chars[i], 0, 0)
        }
        g.restore()
      }
    }
    if (m.outline > 0) pass('stroke')
    pass('fill')
  }
  /** The current tool-options as a TextMeta anchored at `at`. */
  const currentTextMeta = (at: Pt): TextMeta => ({
    str: textStr, font: fontFamily, size: fontSize, bold: fontBold, italic: fontItalic,
    outline: textOutline, fill: color, stroke: bgColor, x: at.x, y: at.y,
    warp: textWarp === 'none' ? undefined : { kind: textWarp, bend: textBend },
    // falsy → undefined so JSON comparison stays stable against older metas
    vertical: textVertical || undefined,
    distH: textDistH || undefined,
    distV: textDistV || undefined,
  })
  /** Drafting preview (before a layer exists) — exactly what Place will create. */
  const drawTextInto = (g: CanvasRenderingContext2D, at: Pt) => renderTextMeta(g, currentTextMeta(at))
  /** Place → a NEW editable text layer above the active one. The layer keeps its TextMeta,
   * so string / font / styling / position stay editable until it's painted on. */
  const commitText = () => {
    const at = textAnchor.current
    if (!at || !textStr.trim()) {
      flashMsg(at ? 'Type some text first' : 'Click the canvas to place the text first')
      return
    }
    snapshot(false)
    const meta = currentTextMeta(at)
    const id = newId()
    const cv = makeCanvas(dims.w, dims.h)
    renderTextMeta(cv.getContext('2d')!, meta)
    canvases.current.set(id, cv)
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i + 1, 0, { id, name: `T: ${meta.str}`.slice(0, 26), visible: true, opacity: 1, mode: 'source-over', text: meta })
      return next
    })
    setActiveId(id)
    textAnchor.current = null
    drawOverlay()
    flashMsg(`Text layer “${meta.str}” — still editable while the Text tool is on it`)
  }
  /** Live-edit the active text layer: merge a patch into its meta and regenerate its pixels.
   * One undo snapshot per edit session (first change after selecting the layer). */
  const updateTextLayer = (patch: Partial<TextMeta>) => {
    const L = layers.find((l) => l.id === activeId)
    if (!L?.text || L.locked) return
    const m = { ...L.text, ...patch }
    if (JSON.stringify(m) === JSON.stringify(L.text)) return
    if (textEditSnap.current !== activeId) {
      snapshot(false)
      textEditSnap.current = activeId
    }
    const cv = canvases.current.get(activeId)
    if (!cv) return
    const g = cv.getContext('2d')!
    g.clearRect(0, 0, dims.w, dims.h)
    renderTextMeta(g, m)
    setLayers((ls) => ls.map((l) => (l.id === activeId ? { ...l, name: `T: ${m.str}`.slice(0, 26), text: m } : l)))
    scheduleRecomposite()
  }
  /** Controls → live edit (runs from the options-effect while the Text tool is on a text layer). */
  const applyTextEdit = () => {
    if (tool !== 'text') return
    const L = layers.find((l) => l.id === activeId)
    if (!L?.text) return
    updateTextLayer({
      str: textStr, font: fontFamily, size: fontSize, bold: fontBold, italic: fontItalic,
      outline: textOutline, fill: color, stroke: bgColor,
      warp: textWarp === 'none' ? undefined : { kind: textWarp, bend: textBend },
      vertical: textVertical || undefined,
      distH: textDistH || undefined,
      distV: textDistV || undefined,
    })
  }
  applyTextEditRef.current = applyTextEdit
  /** Load a user font file via FontFace and persist it (size-capped) for future sessions. */
  const loadFontFile = async (file: File) => {
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[^\w -]/g, '').trim() || 'CustomFont'
    try {
      const ff = new FontFace(name, await file.arrayBuffer())
      const loaded = await ff.load()
      document.fonts.add(loaded)
      setCustomFonts((p) => (p.includes(name) ? p : [...p, name]))
      setFontFamily(name)
      flashMsg(`Font "${name}" loaded`)
      try {
        const data = await new Promise<string>((res, rej) => {
          const r = new FileReader()
          r.onload = () => res(r.result as string)
          r.onerror = rej
          r.readAsDataURL(file)
        })
        const saved = (JSON.parse(localStorage.getItem('kf-ie-fonts') || '[]') as { name: string; data: string }[])
          .filter((f) => f.name !== name)
        saved.push({ name, data })
        // keep the newest fonts under ~4MB total so localStorage stays healthy
        while (saved.length > 1 && saved.reduce((n, f) => n + f.data.length, 0) > 4_000_000) saved.shift()
        localStorage.setItem('kf-ie-fonts', JSON.stringify(saved))
      } catch { /* quota — the font still works for this session */ }
    } catch {
      flashMsg('Could not read that font file (.ttf / .otf / .woff2)')
    }
  }
  commitTextRef.current = commitText

  /** Erode a selection mask inward by n px (the inverse of grownMask's dilation). */
  const shrunkSelMask = (mask: HTMLCanvasElement, n: number) => {
    if (n <= 0) return mask
    const invOf = (src: HTMLCanvasElement) => {
      const out = makeCanvas(src.width, src.height)
      const c = out.getContext('2d')!
      c.fillStyle = '#fff'
      c.fillRect(0, 0, src.width, src.height)
      c.globalCompositeOperation = 'destination-out'
      c.drawImage(src, 0, 0)
      return out
    }
    return invOf(grownMask(invOf(mask), n))
  }
  /** Photoshop-style Modify: grow / shrink / feather the current selection. */
  const modifySel = (op: 'grow' | 'shrink' | 'feather', px: number) => {
    if (!selMask.current) return
    if (op === 'grow') selMask.current = grownMask(selMask.current, px)
    else if (op === 'shrink') selMask.current = shrunkSelMask(selMask.current, px)
    else {
      const m = makeCanvas(dims.w, dims.h)
      const c = m.getContext('2d')!
      c.filter = `blur(${px}px)`
      c.drawImage(selMask.current, 0, 0)
      c.filter = 'none'
      selMask.current = m
    }
    drawOverlay()
    flashMsg(op === 'grow' ? `Selection grown ${px}px` : op === 'shrink' ? `Selection shrunk ${px}px` : `Selection feathered ${px}px`)
  }
  /** Stroke the selection edge with the foreground colour onto the active layer. */
  const strokeSel = (w: number) => {
    if (!selMask.current) return
    if (!snapshot()) return
    const ring = makeCanvas(dims.w, dims.h)
    const rc = ring.getContext('2d')!
    rc.drawImage(grownMask(selMask.current, Math.max(1, Math.ceil(w / 2))), 0, 0)
    rc.globalCompositeOperation = 'destination-out'
    rc.drawImage(shrunkSelMask(selMask.current, Math.max(1, Math.floor(w / 2))), 0, 0)
    rc.globalCompositeOperation = 'source-in'
    rc.fillStyle = color
    rc.fillRect(0, 0, dims.w, dims.h)
    actx().drawImage(ring, 0, 0)
    recomposite()
    flashMsg(`Stroked selection edge (${w}px)`)
  }
  /** Fill the selected pixels with the foreground colour on the active layer. */
  const fillSel = () => {
    if (!selMask.current) return
    if (!snapshot()) return
    const buf = makeCanvas(dims.w, dims.h)
    const b = buf.getContext('2d')!
    b.fillStyle = color
    b.fillRect(0, 0, dims.w, dims.h)
    b.globalCompositeOperation = 'destination-in'
    b.drawImage(selMask.current, 0, 0)
    actx().drawImage(buf, 0, 0)
    recomposite()
    flashMsg('Filled selection')
  }
  // grow a white selection mask outward by `n` px (8-connected) so deleting it also takes the
  // anti-aliased rim that sits just outside the tolerance boundary.
  const grownMask = (mask: HTMLCanvasElement, n: number) => {
    if (n <= 0) return mask
    let cur = mask
    const offs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
    for (let k = 0; k < n; k++) {
      const out = makeCanvas(cur.width, cur.height)
      const c = out.getContext('2d')!
      c.drawImage(cur, 0, 0)
      for (const [dx, dy] of offs) c.drawImage(cur, dx, dy)
      cur = out
    }
    return cur
  }
  const deleteSel = (inside: boolean) => {
    if (!selMask.current) return
    if (!snapshot()) return
    const ctx = actx()
    // when erasing the selected region (e.g. a magic-wand bg pick), grow it by `edgePx` so the
    // fringe just outside the selection goes too. Keep-only stays exact.
    const mask = inside ? grownMask(selMask.current, Math.max(0, Math.round(edgePx))) : selMask.current
    ctx.save()
    ctx.globalCompositeOperation = inside ? 'destination-out' : 'destination-in'
    ctx.drawImage(mask, 0, 0)
    ctx.restore()
    clearSel()
    recomposite()
  }
  /** Copy (or cut) the selected pixels of the active layer onto a NEW layer above it. */
  const selToLayer = (cut: boolean) => {
    if (!selMask.current) return
    if (!snapshot()) return
    const id = newId()
    const cv = makeCanvas(dims.w, dims.h)
    const c = cv.getContext('2d')!
    c.drawImage(active(), 0, 0)
    c.globalCompositeOperation = 'destination-in'
    c.drawImage(selMask.current, 0, 0)
    canvases.current.set(id, cv)
    if (cut) {
      const ctx = actx()
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(selMask.current, 0, 0)
      ctx.restore()
    }
    const srcName = layers.find((l) => l.id === activeId)?.name ?? 'Layer'
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i + 1, 0, { id, name: `${srcName} ${cut ? 'cut' : 'copy'}`, visible: true, opacity: 1, mode: 'source-over' })
      return next
    })
    setActiveId(id)
    clearSel()
    recomposite()
    flashMsg(cut ? 'Selection cut to a new layer' : 'Selection copied to a new layer')
  }
  selToLayerRef.current = selToLayer
  /** Selection → a NEW ASSET in the Images library: the visible composite masked by the
   * selection, trimmed to content — circle a knob, click, and it's its own part-ready image. */
  const selToAsset = () => {
    if (!selMask.current || !dispRef.current) return
    const cv = makeCanvas(dims.w, dims.h)
    const c = cv.getContext('2d')!
    c.drawImage(dispRef.current, 0, 0) // what you SEE (all visible layers)
    c.globalCompositeOperation = 'destination-in'
    c.drawImage(selMask.current, 0, 0)
    const b = alphaBounds(cv)
    if (b.maxX < 0) { flashMsg('Selection is empty (nothing visible inside it)'); return }
    const w = b.maxX - b.minX + 1
    const h = b.maxY - b.minY + 1
    const out = makeCanvas(w, h)
    out.getContext('2d')!.drawImage(cv, -b.minX, -b.minY)
    const name = `${session!.name.replace(/\.[^.]+$/, '')} cut`
    addImage({ id: newId(), name, src: out.toDataURL('image/png'), width: w, height: h })
    flashMsg(`“${name}” added to 🖼 Images (${w}×${h}) — attach it to a bone from there`)
  }
  selectAllRef.current = selectAll
  invertSelRef.current = invertSel
  commitPenRef.current = commitPen
  clearPenRef.current = clearPen
  // defringe the active layer: drop faint (<th) pixels, then erode `n` px off every edge that
  // borders transparency — removes a leftover anti-aliased halo without needing a selection.
  const cleanEdges = () => {
    const n = Math.max(1, Math.round(edgePx))
    if (!snapshot()) return
    const ctx = actx()
    const w = dims.w, h = dims.h
    const id = ctx.getImageData(0, 0, w, h)
    const a = id.data
    const op = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) op[i] = a[i * 4 + 3] > 36 ? 1 : 0
    for (let k = 0; k < n; k++) {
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
    ctx.putImageData(id, 0, 0)
    recomposite()
    flashMsg(`Cleaned ${n}px of fringe off the edges`)
  }

  // ---- whole-image transforms (all layers) ----
  const eachLayer = (fn: (cv: HTMLCanvasElement) => HTMLCanvasElement) => {
    const map = new Map<string, HTMLCanvasElement>()
    for (const L of layers) map.set(L.id, fn(canvases.current.get(L.id)!))
    canvases.current = map
  }
  const flip = (horizontal: boolean) => {
    if (!snapshot('all')) return
    const w = dims.w
    const h = dims.h
    eachLayer((src) => {
      const out = makeCanvas(w, h)
      const o = out.getContext('2d')!
      o.translate(horizontal ? w : 0, horizontal ? 0 : h)
      o.scale(horizontal ? -1 : 1, horizontal ? 1 : -1)
      o.drawImage(src, 0, 0)
      o.resetTransform() // contexts persist with their canvas — a leftover transform breaks all later painting
      return out
    })
    recomposite()
    setLayers((ls) => [...ls])
  }

  // rotate ALL layers 90° (the canvas turns with them, so width/height swap)
  const rotateAll = (cw: boolean) => {
    if (!snapshot('all')) return
    const w = dims.w
    const h = dims.h
    eachLayer((src) => {
      const out = makeCanvas(h, w)
      const o = out.getContext('2d')!
      o.translate(h / 2, w / 2)
      o.rotate(((cw ? 90 : -90) * Math.PI) / 180)
      o.drawImage(src, -w / 2, -h / 2)
      o.resetTransform() // contexts persist with their canvas — a leftover transform breaks all later painting
      return out
    })
    selMask.current = null
    setHasSel(false)
    setDims({ w: h, h: w })
    setLayers((ls) => [...ls])
    flashMsg(cw ? 'Rotated 90° clockwise' : 'Rotated 90° counter-clockwise')
  }

  // alpha bounds across all layers
  const contentBounds = () => {
    const w = dims.w
    const h = dims.h
    const comp = makeCanvas(w, h)
    const cc = comp.getContext('2d')!
    for (const L of layers) cc.drawImage(canvases.current.get(L.id)!, 0, 0)
    const d = cc.getImageData(0, 0, w, h).data
    let minX = w, minY = h, maxX = -1, maxY = -1
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
    return { minX, minY, maxX, maxY }
  }
  const trim = () => {
    const { minX, minY, maxX, maxY } = contentBounds()
    if (maxX < 0 || (minX === 0 && minY === 0 && maxX === dims.w - 1 && maxY === dims.h - 1)) return
    if (!snapshot('all')) return
    const tw = maxX - minX + 1
    const th = maxY - minY + 1
    eachLayer((src) => {
      const out = makeCanvas(tw, th)
      out.getContext('2d')!.drawImage(src, minX, minY, tw, th, 0, 0, tw, th)
      return out
    })
    selMask.current = null
    setHasSel(false)
    setDims({ w: tw, h: th })
  }
  const expand = () => {
    const m = Math.max(0, Math.round(margin))
    if (!m) return
    if (!snapshot('all')) return
    const nw = dims.w + m * 2
    const nh = dims.h + m * 2
    eachLayer((src) => {
      const out = makeCanvas(nw, nh)
      out.getContext('2d')!.drawImage(src, m, m)
      return out
    })
    selMask.current = null
    setHasSel(false)
    setDims({ w: nw, h: nh })
  }

  // ---- effects on the active layer ----
  const effectOutline = () => {
    if (!snapshot()) return
    const w = dims.w
    const h = dims.h
    const src = active()
    // coloured silhouette of the layer
    const sil = makeCanvas(w, h)
    const sc = sil.getContext('2d')!
    sc.drawImage(src, 0, 0)
    sc.globalCompositeOperation = 'source-in'
    sc.fillStyle = color
    sc.fillRect(0, 0, w, h)
    // stamp the silhouette around a ring, then the original on top
    const out = makeCanvas(w, h)
    const oc = out.getContext('2d')!
    const N = 20
    for (let i = 0; i < N; i++) {
      const a = (Math.PI * 2 * i) / N
      oc.drawImage(sil, Math.cos(a) * fxSize, Math.sin(a) * fxSize)
    }
    oc.drawImage(src, 0, 0)
    const ctx = actx()
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(out, 0, 0)
    recomposite()
    flashMsg(`Outline added to “${layers.find((l) => l.id === activeId)?.name}”`)
  }
  const effectShadow = () => {
    if (!snapshot()) return
    const w = dims.w
    const h = dims.h
    const src = active()
    const out = makeCanvas(w, h)
    const oc = out.getContext('2d')!
    oc.shadowColor = 'rgba(0,0,0,0.55)'
    oc.shadowBlur = fxSize * 1.6
    oc.shadowOffsetX = fxSize * 0.7
    oc.shadowOffsetY = fxSize * 0.7
    oc.drawImage(src, 0, 0)
    const ctx = actx()
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(out, 0, 0)
    recomposite()
    flashMsg('Drop shadow added')
  }

  // ---- layer operations ----
  const addLayer = () => {
    snapshot(false)
    const id = newId()
    canvases.current.set(id, makeCanvas(dims.w, dims.h))
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i + 1, 0, { id, name: `Layer ${ls.length}`, visible: true, opacity: 1, mode: 'source-over' })
      return next
    })
    setActiveId(id)
  }
  /** Add an image as a NEW layer, fit (contain) and centred on the canvas — scales the image
   *  UP to fill the canvas if it's smaller, DOWN if it's larger. */
  const addImageLayer = (img: HTMLImageElement, name = 'Image') => {
    snapshot(false)
    const id = newId()
    const cv = makeCanvas(dims.w, dims.h)
    const iw = img.naturalWidth || 1, ih = img.naturalHeight || 1
    const s = Math.min(dims.w / iw, dims.h / ih) // contain: up for small images, down for big
    const w = iw * s, h = ih * s
    const ictx = cv.getContext('2d')!
    ictx.imageSmoothingEnabled = true
    ictx.imageSmoothingQuality = 'high'
    ictx.drawImage(img, (dims.w - w) / 2, (dims.h - h) / 2, w, h)
    canvases.current.set(id, cv)
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i + 1, 0, { id, name, visible: true, opacity: 1, mode: 'source-over' })
      return next
    })
    setActiveId(id)
    flashMsg(`Added “${name}” as a new layer`)
  }
  /** Drop image files onto the canvas → each becomes a new layer. */
  const onDropImages = (e: React.DragEvent) => {
    e.preventDefault()
    setDropping(false)
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
    for (const f of files) {
      const img = new Image()
      img.onload = () => { addImageLayer(img, f.name.replace(/\.[^.]+$/, '')); URL.revokeObjectURL(img.src) }
      img.src = URL.createObjectURL(f)
    }
  }
  /** Resize the canvas to w×h, scaling every layer's art to fit (high-quality resample). */
  const resizeCanvas = (w: number, h: number) => {
    w = Math.round(w); h = Math.round(h)
    if (w < 1 || h < 1 || w > 4096 || h > 4096) return
    if (w === dims.w && h === dims.h) return
    if (!snapshot('all')) return
    for (const [id, cv] of canvases.current) {
      const next = makeCanvas(w, h)
      const nc = next.getContext('2d')!
      nc.imageSmoothingEnabled = true
      nc.imageSmoothingQuality = 'high'
      nc.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, w, h)
      canvases.current.set(id, next)
    }
    selMask.current = null
    setHasSel(false)
    setDims({ w, h })
    flashMsg(`Canvas resized to ${w}×${h}`)
  }

  const duplicateLayer = () => {
    snapshot(false)
    const id = newId()
    const cp = makeCanvas(dims.w, dims.h)
    cp.getContext('2d')!.drawImage(active(), 0, 0)
    canvases.current.set(id, cp)
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i + 1, 0, { ...ls[i], id, name: ls[i].name + ' copy' })
      return next
    })
    setActiveId(id)
  }
  const deleteLayer = () => {
    if (layers.length <= 1 || !allowEdit()) return
    snapshot(false)
    const i = layers.findIndex((l) => l.id === activeId)
    canvases.current.delete(activeId)
    const next = layers.filter((l) => l.id !== activeId)
    setLayers(next)
    setActiveId(next[Math.min(i, next.length - 1)].id)
  }
  const moveLayer = (dir: -1 | 1) => {
    snapshot(false)
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const j = i + dir
      if (j < 0 || j >= ls.length) return ls
      const next = ls.slice()
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }
  const mergeDown = () => {
    const i = layers.findIndex((l) => l.id === activeId)
    if (i <= 0 || !allowEdit(false, layers[i - 1].id)) return
    if (!snapshot()) return // merging destroys a layer — it MUST be undoable
    const below = layers[i - 1]
    const belowCtx = canvases.current.get(below.id)!.getContext('2d')!
    belowCtx.save()
    belowCtx.setTransform(1, 0, 0, 1, 0, 0) // never trust a leftover transform on a layer context
    belowCtx.globalAlpha = layers[i].opacity
    belowCtx.globalCompositeOperation = layers[i].mode // honor the merged layer's blend mode
    belowCtx.drawImage(active(), 0, 0)
    belowCtx.restore()
    canvases.current.delete(activeId)
    // merging into a HIDDEN layer used to make the art silently vanish ("my scene got
    // deleted") — the layer receiving the merge always becomes visible
    setLayers((ls) => ls.filter((l) => l.id !== activeId).map((l) => (l.id === below.id ? { ...l, visible: true, text: undefined } : l)))
    setActiveId(below.id)
    flashMsg(`Merged into “${below.name}”`)
  }
  // flip ONLY the active layer across the canvas centre (the bottom Flip H/V flip every layer)
  const flipLayer = (horizontal: boolean) => {
    if (!snapshot()) return
    const w = dims.w, h = dims.h
    const out = makeCanvas(w, h)
    const o = out.getContext('2d')!
    o.translate(horizontal ? w : 0, horizontal ? 0 : h)
    o.scale(horizontal ? -1 : 1, horizontal ? 1 : -1)
    o.drawImage(active(), 0, 0)
    o.resetTransform() // contexts persist with their canvas — a leftover transform breaks all later painting
    canvases.current.set(activeId, out)
    recomposite()
    setLayers((ls) => [...ls])
    flashMsg(horizontal ? 'Flipped layer horizontally' : 'Flipped layer vertically')
  }
  // scale the active layer's content (its alpha bounds) to fill the canvas, centred — a one-click
  // "scale up" for art that came in small.
  const fitLayer = () => {
    const w = dims.w, h = dims.h
    const d = actx().getImageData(0, 0, w, h).data
    let minX = w, minY = h, maxX = -1, maxY = -1
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < minX) minX = x; if (x > maxX) maxX = x
          if (y < minY) minY = y; if (y > maxY) maxY = y
        }
    if (maxX < 0) { flashMsg('Layer is empty'); return }
    const bw = maxX - minX + 1, bh = maxY - minY + 1
    const s = Math.min(w / bw, h / bh)
    if (!snapshot()) return
    const out = makeCanvas(w, h)
    const o = out.getContext('2d')!
    o.imageSmoothingEnabled = true
    o.imageSmoothingQuality = 'high'
    const dw = bw * s, dh = bh * s
    o.drawImage(active(), minX, minY, bw, bh, (w - dw) / 2, (h - dh) / 2, dw, dh)
    canvases.current.set(activeId, out)
    recomposite()
    setLayers((ls) => [...ls])
    flashMsg(`Scaled layer to fit (${Math.round(s * 100)}%)`)
  }
  // split the active layer into one layer per disconnected piece (separated by transparent gaps).
  const splitToLayers = () => {
    const w = dims.w, h = dims.h
    const img = actx().getImageData(0, 0, w, h)
    const d = img.data
    const label = new Int32Array(w * h)
    type Comp = { id: number; count: number; minX: number; minY: number; maxX: number; maxY: number }
    const comps: Comp[] = []
    const stack: number[] = []
    let nextId = 0
    for (let start = 0; start < w * h; start++) {
      if (label[start] || d[start * 4 + 3] <= 8) continue
      const id = ++nextId
      const c: Comp = { id, count: 0, minX: w, minY: h, maxX: -1, maxY: -1 }
      stack.length = 0; stack.push(start); label[start] = id
      while (stack.length) {
        const p = stack.pop()!
        c.count++
        const x = p % w, y = (p / w) | 0
        if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x
        if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue
            const nx = x + dx, ny = y + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const q = ny * w + nx
            if (!label[q] && d[q * 4 + 3] > 8) { label[q] = id; stack.push(q) }
          }
      }
      comps.push(c)
    }
    let keep = comps.filter((c) => c.count >= 64).sort((a, b) => b.count - a.count)
    if (keep.length <= 1) { flashMsg('Only one piece found — nothing to split'); return }
    let capped = false
    if (keep.length > 64) { keep = keep.slice(0, 64); capped = true }
    if (!snapshot()) return
    const baseName = layers.find((l) => l.id === activeId)?.name || 'Piece'
    const made: Layer[] = []
    for (let idx = 0; idx < keep.length; idx++) {
      const c = keep[idx]
      const cv = makeCanvas(w, h)
      const out = cv.getContext('2d')!.createImageData(w, h)
      for (let y = c.minY; y <= c.maxY; y++)
        for (let x = c.minX; x <= c.maxX; x++) {
          const p = y * w + x
          if (label[p] === c.id) {
            const o = p * 4
            out.data[o] = d[o]; out.data[o + 1] = d[o + 1]; out.data[o + 2] = d[o + 2]; out.data[o + 3] = d[o + 3]
          }
        }
      cv.getContext('2d')!.putImageData(out, 0, 0)
      const id = newId()
      canvases.current.set(id, cv)
      made.push({ id, name: `${baseName} ${idx + 1}`, visible: true, opacity: 1, mode: 'source-over' })
    }
    canvases.current.delete(activeId)
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === activeId)
      const next = ls.slice()
      next.splice(i, 1, ...made)
      return next
    })
    setActiveId(made[made.length - 1].id)
    flashMsg(`Split into ${made.length} layers${capped ? ' (largest 64)' : ''}`)
  }
  const setActiveMode = (v: GlobalCompositeOperation) => {
    if (!allowEdit()) return
    snapshot(false)
    setLayers((ls) => ls.map((l) => (l.id === activeId ? { ...l, mode: v } : l)))
  }
  const setActiveOpacity = (v: number) => {
    if (!allowEdit()) return
    snapshot(false)
    setLayers((ls) => ls.map((l) => (l.id === activeId ? { ...l, opacity: v } : l)))
  }
  const toggleVisible = (id: string) => {
    snapshot(false)
    setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)))
  }
  const toggleLocked = (id: string) => {
    if (transforming || drawing.current) { flashMsg('Finish the current edit before locking a layer.'); return }
    if (id === activeId) { bakeAdjust(); setBri(0); setCon(0); setSat(0) }
    snapshot(false)
    textEditSnap.current = null
    setLayers(ls => ls.map(l => l.id === id ? { ...l, locked: !l.locked } : l))
  }
  const layerAtPointer = (e: React.PointerEvent) => {
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-ie-layer]')
    if (!row) return null
    const r = row.getBoundingClientRect()
    return { id: row.dataset.ieLayer!, above: e.clientY < r.top + r.height / 2 }
  }
  const dropLayer = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const id = draggedLayer.current
    const start = layerDragStart.current
    draggedLayer.current = null
    layerDragStart.current = null
    setLayerDrop(null)
    const target = layerAtPointer(e)
    if (!id || !start || !target || transforming || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return
    const next = reorderImageLayers(layers, id, target.id, target.above)
    if (next === layers) return
    snapshot(false)
    setLayers(next)
    setActiveId(id)
  }
  const renameLayer = (id: string, name: string) => {
    setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, name } : l)))
  }

  // bake the live colour adjust into the active layer
  const bakeAdjust = () => {
    if (activeLocked || (bri === 0 && con === 0 && sat === 0)) return
    if (!snapshot()) return
    const w = dims.w
    const h = dims.h
    const tmp = makeCanvas(w, h)
    tmp.getContext('2d')!.drawImage(active(), 0, 0)
    const ctx = actx()
    ctx.clearRect(0, 0, w, h)
    ctx.filter = filter
    ctx.drawImage(tmp, 0, 0)
    ctx.filter = 'none'
    setBri(0)
    setCon(0)
    setSat(0)
  }

  const flatten = () => {
    bakeAdjust()
    const out = makeCanvas(dims.w, dims.h)
    const oc = out.getContext('2d')!
    for (const L of layers) {
      if (!L.visible) continue
      oc.globalAlpha = L.opacity
      oc.globalCompositeOperation = L.mode
      oc.drawImage(canvases.current.get(L.id)!, 0, 0)
    }
    oc.globalAlpha = 1
    oc.globalCompositeOperation = 'source-over'
    return out
  }

  const saveLayerAsImage = () => {
    bakeAdjust()
    const w = dims.w
    const h = dims.h
    const src = active()
    const d = src.getContext('2d')!.getImageData(0, 0, w, h).data
    let minX = w, minY = h, maxX = -1, maxY = -1
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
    if (maxX < 0) {
      flashMsg('That layer is empty.')
      return
    }
    const tw = maxX - minX + 1
    const th = maxY - minY + 1
    const out = makeCanvas(tw, th)
    out.getContext('2d')!.drawImage(src, minX, minY, tw, th, 0, 0, tw, th)
    const name = layers.find((l) => l.id === activeId)?.name || 'layer'
    addImage({ id: 'img-' + Math.random().toString(36).slice(2, 9), name, src: out.toDataURL('image/png'), width: tw, height: th })
    flashMsg(`Saved “${name}” as a new image (${tw}×${th})`)
  }

  const saveImage = async (slice = false) => {
    if (savingImage) return
    if (transforming) { flashMsg('Apply or cancel the transform before saving.'); return }
    const state = useStore.getState()
    if (session.imageId && (state.projectId !== session.projectId || !state.doc.images.some(i => i.id === session.imageId))) {
      flashMsg('Return to the original project before applying this edit.')
      return
    }
    setSavingImage(true)
    try {
      const adjusted = !activeLocked && (bri !== 0 || con !== 0 || sat !== 0)
      const out = flatten()
      const url = out.toDataURL('image/png')
      if (session.imageId) {
        const editorDocument: ImageEditorDocument = {
          version: 1, width: dims.w, height: dims.h, activeId, sourceFingerprint: imageFingerprint(url),
          layers: layers.map(l => ({ ...l, text: adjusted && l.id === activeId ? undefined : l.text,
            src: canvases.current.get(l.id)!.toDataURL('image/png') })),
        }
        updateImageAsset(session.imageId, url, out.width, out.height, editorDocument)
        const current = useStore.getState()
        await saveProject({ id: current.projectId, name: current.projectName, doc: current.doc, updatedAt: Date.now() })
        useStore.getState().dismissToast('autosave-fail')
      } else session.onApply?.(url, out.width, out.height)
      if (useStore.getState().editorSession !== session) return
      close()
      if (slice) useStore.getState().openSlicer(url)
    } catch {
      flashMsg('Could not save locally. Keep the editor open and try again, or export your project from Studio.')
    } finally {
      setSavingImage(false)
    }
  }
  const saveAndClose = () => saveImage()
  const saveAndSlice = () => saveImage(true)

  // zoom keeping a native point fixed under a given viewport position
  const zoomAround = (z1: number, nx: number, ny: number, vx: number, vy: number) => {
    const z = Math.min(16, Math.max(1, z1))
    setZoom(z)
    setPan(clampPan({ x: vx - nx * scale * z, y: vy - ny * scale * z }, z))
  }
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const r = dispRef.current!.getBoundingClientRect()
    const nx = ((e.clientX - r.left) / r.width) * dims.w
    const ny = ((e.clientY - r.top) / r.height) * dims.h
    const sr = stageRef.current!.getBoundingClientRect()
    zoomAround(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), nx, ny, e.clientX - sr.left, e.clientY - sr.top)
  }
  // keep the ref pointing at the latest closure (the native listener below reads it)
  onWheelRef.current = onWheel
  // zoom toward the centre of the viewport (button / slider)
  const zoomCentered = (z1: number) => {
    const nx = (Vw / 2 - pan.x) / effScale
    const ny = (Vh / 2 - pan.y) / effScale
    zoomAround(z1, nx, ny, Vw / 2, Vh / 2)
  }
  const fitView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }
  const navTo = (e: React.PointerEvent) => {
    const r = navRef.current!.getBoundingClientRect()
    const fx = (e.clientX - r.left) / r.width
    const fy = (e.clientY - r.top) / r.height
    setPan(clampPan({ x: -(fx * cw - Vw / 2), y: -(fy * ch - Vh / 2) }))
  }
  const onNavDown = (e: React.PointerEvent) => {
    try { navRef.current!.setPointerCapture(e.pointerId) } catch {}
    navDragging.current = true
    navTo(e)
  }
  const onNavMove = (e: React.PointerEvent) => {
    if (navDragging.current) navTo(e)
  }
  const onNavUp = () => {
    navDragging.current = false
  }

  const activeOpacity = layers.find((l) => l.id === activeId)?.opacity ?? 1
  const activeMode = layers.find((l) => l.id === activeId)?.mode ?? 'source-over'

  // keep refs fresh so the keyboard handler always calls the latest closures
  transformingRef.current = transforming
  tfActions.current = { enter: enterTransform, apply: applyTransform, cancel: cancelTransform }

  // toolbar helpers: an icon for any tool (SVG when we have one, glyph otherwise) and a
  // grouped slot with a long-press / right-click flyout
  const toolIcon = (t: Tool, px: number) => {
    const glyph = TOOL_GLYPH[t]
    if (glyph) return <span style={{ fontSize: px, lineHeight: 1 }}>{glyph}</span>
    // every glyph-less tool maps onto an SVG icon name (magic/maskpaint differ from their ids)
    type IconName = React.ComponentProps<typeof Icon>['name']
    const name = (t === 'magic' ? 'magicErase' : t === 'maskpaint' ? 'maskbrush' : t) as IconName
    return <Icon name={name} size={px + 3} />
  }
  const renderToolGroup = (gid: string) => {
    const grp = TOOL_GROUPS.find((g) => g.id === gid)!
    const cur = grp.tools.find((x) => x.t === groupVariant[gid]) ?? grp.tools[0]
    return (
      <div key={gid} className="ie-toolgroup" onPointerDown={(e) => e.stopPropagation()}>
        <button
          className={grp.tools.some((x) => x.t === tool) ? 'on' : ''}
          onPointerDown={() => {
            flyTimer.current = window.setTimeout(() => { flyTimer.current = null; setOpenGroup(gid) }, 350)
          }}
          onPointerUp={() => {
            if (flyTimer.current !== null) {
              clearTimeout(flyTimer.current)
              flyTimer.current = null
              if (openGroup !== gid) setTool(cur.t)
            }
          }}
          onContextMenu={(e) => { e.preventDefault(); setOpenGroup(gid) }}
          title={`${TOOL_LABELS[cur.t]} — click to use; long-press / right-click for ${grp.tools.map((x) => x.label).join(' / ')}${grp.key ? `. ${grp.key.toUpperCase()} cycles the group` : ''}`}
        >
          {toolIcon(cur.t, 17)}
          <span className="ie-toolgroup-corner">◢</span>
        </button>
        {openGroup === gid && (
          <div className="ie-flyout">
            {grp.tools.map((x) => (
              <button key={x.t} className={tool === x.t ? 'on' : ''} onClick={() => { setTool(x.t); setOpenGroup(null) }} title={`${TOOL_LABELS[x.t]} (${x.key})`}>
                {toolIcon(x.t, 15)}
                <span className="ie-flyout-lbl">{x.label}</span>
                <span className="ie-flyout-key">{x.key}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={'ie-fullscreen' + (editorView ? '' : ' ie-hidden')} aria-busy={savingImage}
      onKeyDownCapture={savingImage ? e => { e.preventDefault(); e.stopPropagation() } : undefined}>
      {savingImage && <div className="ie-saving" role="status">Saving image and editable layers…</div>}
      <div className="ie-topbar">
        <span className="brand">
          <img className="brand-logo" src="/logo.png" alt="" /> <span className="brand-w">Keyframe</span><span className="brand-mark">.</span><span className="brand-w">it</span>
        </span>
        <div className="ie-tabs">
          <button onClick={() => setEditorView(false)} title="Back to the rig / animation workspace (your edits stay open)"><Icon name="studio" /> Studio</button>
          <button className="on"><Icon name="imageStudio" /> Image Editor</button>
        </div>
        <span className="ie-title">✏️ {session.name}{flash && <em className="ie-flash"> — {flash}</em>}</span>
        <div className="spacer" />
        <button onClick={close} title="Discard edits and close">Cancel</button>
        <button onClick={saveAndSlice} title="Apply the edit, then open the result in the sheet slicer to cut it into parts">✂ Apply &amp; Slice</button>
        <button className="accent on" onClick={saveAndClose} title={session.imageId ? "Save image with editable layers" : "Apply the rendered image"}>💾 Apply</button>
      </div>
      <div className="ie-body">
        <div className="ie-tools">
          <button className={tool === 'move' ? 'on' : ''} onClick={() => setTool('move')} title="Move — drag to reposition the active layer (V)"><Icon name="move" size={20} /></button>
          <div className="ie-tools-sep" />
          {renderToolGroup('brush')}
          {renderToolGroup('eraser')}
          {renderToolGroup('fill')}
          {renderToolGroup('draw')}
          <button className={tool === 'pathpen' ? 'on' : ''} onClick={() => setTool('pathpen')} title="Pen — paths & curves: click to place corner points, click-DRAG to pull out curves. Drag a point to move it, Alt-drag a point to reshape its curve, Backspace removes the last. Then Fill / Stroke / Make selection from the tool options (A)"><span style={{ fontSize: 17, lineHeight: 1 }}>🖋</span></button>
          <button className={tool === 'text' ? 'on' : ''} onClick={() => setTool('text')} title="Text — WILD / BONUS / any label: click the canvas to place, type & style in the options above, Enter to commit. Fill = foreground colour, outline = background colour. Load your own .ttf/.otf/.woff2 fonts (Y)"><span style={{ fontSize: 15, lineHeight: 1, fontWeight: 700 }}>T</span></button>
          <button className={tool === 'eyedropper' ? 'on' : ''} onClick={() => setTool('eyedropper')} title="Eyedropper — pick a colour from the image (I)"><Icon name="eyedropper" size={20} /></button>
          <div className="ie-tools-sep" />
          <button className={tool === 'wand' ? 'on' : ''} onClick={() => setTool('wand')} title="Magic wand — click to select a similar-colour region (W)"><Icon name="wand" size={20} /></button>
          {renderToolGroup('select')}
          <button className={tool === 'maskpaint' ? 'on' : ''} onClick={() => setTool('maskpaint')} title="Select brush — paint a selection with the brush; hold Alt to remove from it (Q)"><Icon name="maskbrush" size={20} /></button>
          <div className="ie-tools-sep" />
          <button className={tool === 'clone' ? 'on' : ''} onClick={() => setTool('clone')} title="Clone stamp — alt-click a source, then paint to copy (S)"><Icon name="clone" size={20} /></button>
          <button className={tool === 'pan' ? 'on' : ''} onClick={() => setTool('pan')} title="Pan / hand — drag to move when zoomed in (H, or hold Space)"><Icon name="pan" size={20} /></button>
          <div className="ie-tools-sep" />
          <div className="ie-swatches" title="Foreground / background colours — click to pick, X swaps, D resets">
            <button
              className="sw-bg"
              style={{ background: bgColor }}
              onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setPicker({ which: 'bg', x: r.right + 8, y: r.top - 40 }) }}
              title="Background colour"
            />
            <button
              className="sw-fg"
              style={{ background: color }}
              onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setPicker({ which: 'fg', x: r.right + 8, y: r.top - 20 }) }}
              title="Foreground colour"
            />
            <button className="sw-swap" onClick={() => { const c = color; setColor(bgColor); setBgColor(c) }} title="Swap colours (X)">⇄</button>
            <button className="sw-def" onClick={() => { setColor('#000000'); setBgColor('#ffffff') }} title="Default black / white (D)">◳</button>
          </div>
        </div>
        <div
          className="ie-stagewrap"
          ref={stageWrapRef}
          onDragOver={(e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); if (!dropping) setDropping(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false) }}
          onDrop={onDropImages}
        >
          {dropping && <div className="ie-drop-hint"><div>⬇ Drop image to add it as a new layer</div></div>}
          <div className="ie-stage" ref={setStageNode} style={{ width: Vw, height: Vh }}>
            <div className="ie-content" style={{ width: cw, height: ch, transform: `translate(${pan.x}px, ${pan.y}px)` }}>
              <canvas
                ref={dispRef}
                className="ie-canvas"
                width={dims.w}
                height={dims.h}
                style={{ width: cw, height: ch, cursor: transforming ? 'default' : drawTool === 'move' ? 'move' : drawTool === 'pan' ? (drawing.current ? 'grabbing' : 'grab') : showBrushCursor ? 'none' : 'crosshair' }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY }) }}
                onPointerLeave={() => { if (cursorRef.current) cursorRef.current.style.opacity = '0' }}
                onPointerEnter={() => { if (cursorRef.current && showBrushCursor) cursorRef.current.style.opacity = '1' }}
              />
              <canvas ref={overlayRef} className="ie-overlay" width={dims.w} height={dims.h} style={{ width: cw, height: ch }} />
            </div>
            {showBrushCursor && (
              <div ref={cursorRef} className="ie-brushcursor" style={{ width: size * effScale, height: size * effScale, opacity: 0 }} />
            )}
            {transforming && (
              <div className="ie-tfbar">
                <span>⛶ Transforming — drag corners to scale, the top handle to rotate, inside to move</span>
                <button onClick={cancelTransform} title="Cancel (Esc)">✕ Cancel</button>
                <button className="accent on" onClick={applyTransform} title="Apply (Enter)">✓ Apply</button>
              </div>
            )}
            <input
              ref={shapeInput}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => { loadShapeFile(e.target.files?.[0]); e.target.value = '' }}
            />
            <input
              ref={fontInput}
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadFontFile(f); e.target.value = '' }}
            />
            {ctxMenu && (
              <div
                className="dock-ctx"
                style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - (hasSel ? 330 : 120)) }}
                onPointerDown={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.preventDefault()}
              >
                {hasSel ? (
                  <>
                    <button className="dock-ctx-item" onClick={() => { clearSel(); setCtxMenu(null) }}>Deselect <span className="ie-flyout-key">Ctrl+D</span></button>
                    <button className="dock-ctx-item" onClick={() => { invertSel(); setCtxMenu(null) }}>Invert selection <span className="ie-flyout-key">Ctrl+Shift+I</span></button>
                    <button className="dock-ctx-item" onClick={() => { enterTransform(); setCtxMenu(null) }}>⛶ Transform selection <span className="ie-flyout-key">T</span></button>
                    <button className="dock-ctx-item" onClick={() => { selToLayer(false); setCtxMenu(null) }}>⧉ Copy → layer <span className="ie-flyout-key">Ctrl+J</span></button>
                    <button className="dock-ctx-item" onClick={() => { selToLayer(true); setCtxMenu(null) }}>✂ Cut → layer <span className="ie-flyout-key">Ctrl+Shift+J</span></button>
                    <button className="dock-ctx-item" onClick={() => modifySel('grow', 2)} title="Expand the selection edge outward (repeatable — the menu stays open)">Grow 2px</button>
                    <button className="dock-ctx-item" onClick={() => modifySel('shrink', 2)} title="Pull the selection edge inward (repeatable)">Shrink 2px</button>
                    <button className="dock-ctx-item" onClick={() => modifySel('feather', 3)} title="Soften the selection edge — cuts and fills blend instead of ending hard (repeatable)">Feather 3px</button>
                    <button className="dock-ctx-item" onClick={() => { strokeSel(Math.max(1, fxSize)); setCtxMenu(null) }} title="Outline the selection edge with the brush colour (width = the Effects 'w' slider)">Stroke edge ({Math.max(1, fxSize)}px)</button>
                    <button className="dock-ctx-item" onClick={() => { fillSel(); setCtxMenu(null) }}>Fill with colour</button>
                    <button className="dock-ctx-item" onClick={() => { deleteSel(true); setCtxMenu(null) }}>Delete inside</button>
                    <button className="dock-ctx-item danger" onClick={() => { deleteSel(false); setCtxMenu(null) }}>Keep only selection</button>
                  </>
                ) : (
                  <>
                    <button className="dock-ctx-item" onClick={() => { selectAll(); setCtxMenu(null) }}>Select all <span className="ie-flyout-key">Ctrl+A</span></button>
                    <button className="dock-ctx-item" onClick={() => { enterTransform(); setCtxMenu(null) }}>⛶ Transform layer <span className="ie-flyout-key">T</span></button>
                  </>
                )}
              </div>
            )}
            </div>
          </div>
          <div className="ie-side">
            <div className="ie-toolname">{TOOL_LABELS[tool]}</div>

            <div className="ie-sec">
              <button className="ie-collapse" onClick={() => setNavOpen((v) => !v)} title="Pop out the navigator + zoom controls">
                <span className="chev">{navOpen ? '▾' : '▸'}</span> 🧭 Navigator &amp; zoom <span className="muted">{Math.round(effScale * 100)}%</span>
              </button>
            </div>

            {(tool === 'brush' || tool === 'pencil' || tool === 'pen' || tool === 'eraser' || tool === 'clone' || tool === 'dline') && (
              <label className="field"><span>size</span><input type="range" min={1} max={200} value={size} onChange={(e) => setSize(+e.target.value)} /><span className="range-val">{size}</span></label>
            )}
            {tool === 'move' && (
              <label className="onion-toggle" title="Click a part and its layer is selected automatically before the move — no hunting in the layer list">
                <input type="checkbox" checked={autoSelect} onChange={(e) => setAutoSelect(e.target.checked)} />
                auto-select layer
              </label>
            )}
            {(tool === 'lasso' || tool === 'poly') && (
              <label className="onion-toggle" title="Snap lasso points to the nearest strong edge (the art's silhouette) — the selection hugs the outline instead of your freehand path">
                <input type="checkbox" checked={magnet} onChange={(e) => setMagnet(e.target.checked)} />
                🧲 snap to edges
              </label>
            )}
            {(tool === 'brush' || tool === 'eraser') && (
              <label className="field"><span>hardness</span><input type="range" min={0} max={100} value={hardness} onChange={(e) => setHardness(+e.target.value)} /><span className="range-val">{hardness}</span></label>
            )}
            {(tool === 'brush' || tool === 'pencil' || tool === 'eraser') && (
              <label className="field" title="Per-stroke opacity — one pass erases/paints this faintly, no matter how much the stroke overlaps itself (the pen is always full-strength ink)"><span>opacity</span><input type="range" min={5} max={100} value={strokeOpacity} onChange={(e) => setStrokeOpacity(+e.target.value)} /><span className="range-val">{strokeOpacity}</span></label>
            )}
            {(tool === 'brush' || tool === 'pencil' || tool === 'pen' || tool === 'eraser') && (
              <button
                className={'mini' + (mirrorX ? ' on' : '')}
                onClick={() => setMirrorX(!mirrorX)}
                title="Symmetry: mirror every stroke across the vertical centre — great for faces and symmetrical parts. Shift+click also draws a straight line from your last stroke."
              >
                🪞 Mirror
              </button>
            )}
            {(tool === 'brush' || tool === 'pencil' || tool === 'pen' || tool === 'fill' || tool === 'gradient' || tool === 'drect' || tool === 'dellipse' || tool === 'dline' || tool === 'dstamp') && (
              <label className="field"><span>colour</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
            )}
            {tool === 'gradient' && (
              <>
                <label className="field"><span>to</span><input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} /></label>
                <span className="ie-hint">Drag from where the FOREGROUND colour starts to where the BACKGROUND colour ends (Shift snaps 45°). Fills the layer, or just the selection.</span>
              </>
            )}
            {(tool === 'drect' || tool === 'dellipse' || tool === 'dline') && (
              <span className="ie-hint">{tool === 'dline' ? 'Drag to draw a line (width = size, Shift snaps 45°).' : 'Drag to draw a filled shape (Shift = square/circle). Clips to the selection if one is active.'}</span>
            )}
            {(tool === 'magic' || tool === 'fill' || tool === 'wand') && (
              <label className="field"><span>tolerance</span><input type="range" min={0} max={120} value={tol} onChange={(e) => setTol(+e.target.value)} /><span className="range-val">{tol}</span></label>
            )}
            {tool === 'clone' && (
              <div className="ie-hint">{hasCloneSrc ? 'Source set — paint to copy. Alt-click to move source.' : 'Alt-click (or click) to set the clone source.'}</div>
            )}
            {tool === 'pathpen' && (
              <div className="ie-group">
                <button className="mini accent" disabled={penCount < 3} onClick={() => commitPen('fill')} title="Fill the closed path with the foreground colour">⬛ Fill path</button>
                <button className="mini" disabled={penCount < 2} onClick={() => commitPen('stroke')} title="Stroke along the path with the foreground colour at brush size (path stays open)">〰 Stroke path</button>
                <button className="mini" disabled={penCount < 3} onClick={() => commitPen('select')} title="Turn the closed path into a selection (Enter)">⬚ Make selection</button>
                <button className="mini" disabled={!penCount} onClick={clearPen} title="Discard the path (Esc)">✕ Clear</button>
                <span className="ie-hint">Click = corner · click-drag = curve · drag a point = move · Alt-drag a point = reshape · Backspace = remove last</span>
              </div>
            )}
            {tool === 'text' && (
              <div className="ie-group">
                <input
                  className="ie-textinput"
                  value={textStr}
                  onChange={(e) => setTextStr(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitText() } }}
                  placeholder="WILD"
                  title="The text to place — Enter commits it"
                />
                <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} title="Font">
                  {customFonts.map((f) => <option key={f} value={f}>🔡 {f}</option>)}
                  {BUILTIN_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <button className="mini" onClick={() => fontInput.current?.click()} title="Load your own font (.ttf / .otf / .woff2) — it's kept locally for future sessions">
                  ⬆ Font…
                </button>
                <label className="field tiny"><span>size</span><input type="range" min={8} max={200} value={fontSize} onChange={(e) => setFontSize(+e.target.value)} /><span className="range-val">{fontSize}</span></label>
                <button className={'mini' + (fontBold ? ' on' : '')} onClick={() => setFontBold(!fontBold)} title="Bold"><b>B</b></button>
                <button className={'mini' + (fontItalic ? ' on' : '')} onClick={() => setFontItalic(!fontItalic)} title="Italic"><i>I</i></button>
                <label className="field tiny"><span>outline</span><input type="range" min={0} max={40} value={textOutline} onChange={(e) => setTextOutline(+e.target.value)} /><span className="range-val">{textOutline}</span></label>
                <select value={textWarp} onChange={(e) => setTextWarp(e.target.value as typeof textWarp)} title="Warp the text — Photoshop-style styles; bend sets how strongly (negative flips most of them)">
                  <option value="none">Straight</option>
                  <option value="arc">⌒ Arc</option>
                  <option value="arch">◠ Arch</option>
                  <option value="bulge">◎ Bulge</option>
                  <option value="shellL">⌄ Shell lower</option>
                  <option value="shellU">⌃ Shell upper</option>
                  <option value="flag">⚑ Flag</option>
                  <option value="wave">〜 Wave</option>
                  <option value="fish">⋈ Fish</option>
                  <option value="rise">⟋ Rise</option>
                  <option value="fisheye">◉ Fish eye</option>
                  <option value="inflate">◯ Inflate</option>
                  <option value="squeeze">⧖ Squeeze</option>
                  <option value="twist">↻ Twist</option>
                </select>
                {textWarp !== 'none' && (
                  <label className="field tiny"><span>bend</span><input type="range" min={-100} max={100} value={textBend} onChange={(e) => setTextBend(+e.target.value)} /><span className="range-val">{textBend}</span></label>
                )}
                <button className={'mini' + (textVertical ? ' on' : '')} onClick={() => setTextVertical(!textVertical)} title="Vertical text — stack the letters top-to-bottom (warps bend sideways)">↕</button>
                <label className="field tiny" title="Horizontal distortion — perspective along the text: letters grow toward one end"><span>h-dist</span><input type="range" min={-100} max={100} value={textDistH} onChange={(e) => setTextDistH(+e.target.value)} /><span className="range-val">{textDistH}</span></label>
                <label className="field tiny" title="Vertical distortion — lean the letters"><span>v-dist</span><input type="range" min={-100} max={100} value={textDistV} onChange={(e) => setTextDistV(+e.target.value)} /><span className="range-val">{textDistV}</span></label>
                {layers.find((l) => l.id === activeId)?.text ? (
                  <>
                    <button className="mini" onClick={() => { textAnchor.current = { x: dims.w / 2, y: dims.h / 2 }; commitText() }} title="Start another text layer (placed at the centre — click the canvas to move it)">＋ New text</button>
                    <span className="ie-hint">✎ Editing this text layer — changes apply LIVE · click/drag the canvas to move it · painting on it with other tools turns it into plain pixels</span>
                  </>
                ) : (
                  <>
                    <button className="mini accent" onClick={commitText} title="Place as a new EDITABLE text layer (Enter) — reselect it with the Text tool any time to change the wording or style">✔ Place</button>
                    <span className="ie-hint">Click the canvas to position (drag to nudge) · fill = foreground · outline = background · Place makes an editable “T:” layer</span>
                  </>
                )}
              </div>
            )}
            {(tool === 'shape' || tool === 'dstamp') && (
              <div className="ie-group">
                <button className="mini" onClick={() => shapeInput.current?.click()} title="Upload a PNG whose silhouette (alpha) becomes the stamp — a star, heart, gear, knob template…">
                  ⬆ {customShape.current ? 'Replace shape…' : 'Load shape…'}
                </button>
                <span className="ie-hint">{tool === 'shape' ? 'Drag to stamp the shape as a selection. Shift keeps its own proportions.' : 'Drag to PAINT the shape in the foreground colour. Shift keeps its proportions.'}</span>
              </div>
            )}
            {(tool === 'lasso' || tool === 'poly' || tool === 'rect' || tool === 'ellipse' || tool === 'shape' || tool === 'wand' || tool === 'maskpaint') && (
              <div className="ie-group">
                <button className="mini" disabled={!hasSel} onClick={() => deleteSel(true)}>Delete in</button>
                <button className="mini" disabled={!hasSel} onClick={() => deleteSel(false)}>Keep only</button>
                <button className="mini" disabled={!hasSel} onClick={() => selToLayer(false)} title="Copy the selected pixels to a new layer (Ctrl+J)">⧉ Copy → layer</button>
                <button className="mini" disabled={!hasSel} onClick={() => selToLayer(true)} title="Cut the selected pixels to a new layer (Ctrl+Shift+J)">✂ Cut → layer</button>
                <button className="mini" disabled={!hasSel} onClick={selToAsset} title="Save the selected pixels (as you see them) as a NEW IMAGE in the 🖼 Images library — circle a knob and make it its own part, ready to attach to a bone">⭱ New asset</button>
                <button className="mini accent" disabled={!hasSel} onClick={enterTransform} title="Move, scale & rotate JUST the selected pixels with handles — the rest of the layer stays put (T)">⛶ Transform</button>
                <button className="mini" disabled={!hasSel} onClick={clearSel} title="Deselect (Ctrl/⌘+D)">Deselect</button>
              </div>
            )}

            <IESec id="effects" title={<>Effects <span className="muted">(active layer)</span></>}>
              <div className="ie-group">
                <button className="mini" onClick={effectOutline} title="Add a coloured outline (uses the brush colour)">▢ Outline</button>
                <button className="mini" onClick={effectShadow}>◍ Shadow</button>
                <label className="field tiny"><span>w</span><input type="range" min={1} max={40} value={fxSize} onChange={(e) => setFxSize(+e.target.value)} /><span className="range-val">{fxSize}</span></label>
              </div>
              <div className="ie-group">
                <button className="mini" onClick={cleanEdges} title="Remove a leftover anti-aliased halo: drop faint pixels and erode 'edge' px off every transparent border">✂ Clean edges</button>
                <label className="field tiny" title="Edge pixels to remove. Also how far magic-wand 'Delete in' and ✨ Magic erase eat past the edge (0 = exact).">
                  <span>edge</span>
                  <input className="ie-num" type="number" min={0} max={20} value={edgePx} onChange={(e) => setEdgePx(Math.max(0, Math.min(20, Math.round(+e.target.value) || 0)))} />
                </label>
              </div>
            </IESec>

            <IESec id="layer" title="Active layer">
              <div className="ie-group">
                <button className="mini" onClick={() => flipLayer(true)} title="Flip just this layer horizontally">⇄ Flip H</button>
                <button className="mini" onClick={() => flipLayer(false)} title="Flip just this layer vertically">⇅ Flip V</button>
                <button className="mini" onClick={fitLayer} title="Scale this layer's art to fill the canvas (scales small art up)">⤢ Fit</button>
              </div>
              <div className="ie-group">
                <button className="mini wide" onClick={splitToLayers} title="Separate the disconnected pieces in this layer into one layer each">⊞ Split into layers</button>
              </div>
            </IESec>

            <div className="ie-group">
              <button
                className={'mini wide' + (transforming ? ' on accent' : '')}
                onClick={() => (transforming ? applyTransform() : enterTransform())}
                title="Free-transform with handles: scale, rotate & move the active layer — or just the current selection when one is active (T)"
              >
                {transforming ? '✓ Apply transform' : hasSel ? '⛶ Transform selection' : '⛶ Transform layer'}
              </button>
            </div>

            <IESec id="canvas" className="ie-canvas-size" title={<>Canvas <span className="muted">(art scales to fit)</span></>}>
              <div className="ie-size-row">
                <input type="number" min={1} max={4096} value={szW || ''} onChange={(e) => setSzW(Math.round(+e.target.value) || 0)} title="Width (px)" />
                <span className="ie-size-x">×</span>
                <input type="number" min={1} max={4096} value={szH || ''} onChange={(e) => setSzH(Math.round(+e.target.value) || 0)} title="Height (px)" />
                <button className="mini" onClick={() => resizeCanvas(szW, szH)} disabled={szW < 1 || szH < 1 || (szW === dims.w && szH === dims.h)} title="Resize canvas">Resize</button>
              </div>
              <div className="ie-size-quick">
                <button className="mini" onClick={() => resizeCanvas(dims.w * 2, dims.h * 2)} title="Double the canvas">2×</button>
                <button className="mini" onClick={() => resizeCanvas(dims.w / 2, dims.h / 2)} title="Halve the canvas">½×</button>
              </div>
              <div className="ie-group">
                <button className="mini" onClick={() => flip(true)} title="Flip ALL layers horizontally">⇄ Flip H (all)</button>
                <button className="mini" onClick={() => flip(false)} title="Flip ALL layers vertically">⇅ Flip V (all)</button>
                <button className="mini" onClick={() => rotateAll(true)} title="Rotate everything 90° clockwise (canvas width/height swap)">⟳ 90°</button>
                <button className="mini" onClick={() => rotateAll(false)} title="Rotate everything 90° counter-clockwise (canvas width/height swap)">⟲ 90°</button>
                <button className="mini" onClick={trim} title="Crop transparent margins">⌑ Trim</button>
                <button className="mini" onClick={expand} title="Add a transparent margin all round so art can extend further">⤢ Expand</button>
                <input className="ie-num" type="number" min={0} max={500} value={margin} onChange={(e) => setMargin(+e.target.value)} title="Expand margin (px)" />
              </div>
            </IESec>

            <IESec id="adjust" className="ie-adjust" title={<>Adjust <span className="muted">(0 = no change)</span></>} headExtra={
              <button className="mini" onClick={() => { setBri(0); setCon(0); setSat(0) }} title="Reset to 0">↺</button>
            }>
              <label className="field"><span>bright</span><input type="range" min={-100} max={100} value={bri} onChange={(e) => setBri(+e.target.value)} /><input className="ie-adjnum" type="number" min={-100} max={100} value={bri} onChange={(e) => setBri(Math.max(-100, Math.min(100, Math.round(+e.target.value) || 0)))} /></label>
              <label className="field"><span>contrast</span><input type="range" min={-100} max={100} value={con} onChange={(e) => setCon(+e.target.value)} /><input className="ie-adjnum" type="number" min={-100} max={100} value={con} onChange={(e) => setCon(Math.max(-100, Math.min(100, Math.round(+e.target.value) || 0)))} /></label>
              <label className="field"><span>saturate</span><input type="range" min={-100} max={100} value={sat} onChange={(e) => setSat(+e.target.value)} /><input className="ie-adjnum" type="number" min={-100} max={100} value={sat} onChange={(e) => setSat(Math.max(-100, Math.min(100, Math.round(+e.target.value) || 0)))} /></label>
            </IESec>

            <IESec id="layers" defaultOpen title="Layers" headExtra={
              <span className="ie-layer-btns">
                <button className="mini" onClick={addLayer} title="Add a layer">＋</button>
                <button className="mini" onClick={duplicateLayer} title="Duplicate active layer">⧉</button>
                <button className="mini" onClick={() => moveLayer(1)} title="Move up" disabled={layers[layers.length - 1]?.id === activeId || transforming}>▲</button>
                <button className="mini" onClick={() => moveLayer(-1)} title="Move down" disabled={layers[0]?.id === activeId || transforming}>▼</button>
                <button className="mini" onClick={mergeDown} title="Merge active layer down" disabled={activeLocked || layers.findIndex((l) => l.id === activeId) <= 0 || layers[layers.findIndex(l => l.id === activeId) - 1]?.locked}>⤓</button>
                <button className="mini danger" onClick={deleteLayer} title="Delete active layer" disabled={layers.length <= 1 || activeLocked}>✕</button>
              </span>
            }>
              <div className="ie-layers">
                {layers.slice().reverse().map((L) => (
                  <div key={L.id} data-ie-layer={L.id} className={'ie-layer' + (L.id === activeId ? ' on' : '') + (layerDrop?.id === L.id ? layerDrop.above ? ' drop-above' : ' drop-below' : '')}
                    onClick={() => { if (!transforming) setActiveId(L.id) }}>
                    <button className="ie-layer-grip" title={`Drag to reorder ${L.name}`} aria-label={`Select ${L.name}`}
                      aria-pressed={L.id === activeId}
                      onPointerDown={(e) => {
                        if (transforming || e.button !== 0) return
                        e.currentTarget.setPointerCapture(e.pointerId)
                        draggedLayer.current = L.id
                        layerDragStart.current = { x: e.clientX, y: e.clientY }
                      }}
                      onPointerMove={(e) => { if (draggedLayer.current) setLayerDrop(layerAtPointer(e)) }}
                      onPointerUp={dropLayer}
                      onPointerCancel={() => { draggedLayer.current = null; layerDragStart.current = null; setLayerDrop(null) }}>⠿</button>
                    <canvas width={40} height={40} className="ie-layer-thumb" aria-label={`${L.name} preview`}
                      ref={node => { if (node) { thumbnails.current.set(L.id, node); drawThumbnail(L.id, node) } else thumbnails.current.delete(L.id) }} />
                    <button
                      className="ie-eye"
                      onClick={(e) => { e.stopPropagation(); toggleVisible(L.id) }}
                      title={`${L.visible ? 'Hide' : 'Show'} ${L.name}`}
                    >
                      {L.visible ? '👁' : '◌'}
                    </button>
                    <input
                      className="ie-layer-name"
                      aria-label={`Layer name: ${L.name}`}
                      value={L.name}
                      onFocus={() => { if (!transforming) setActiveId(L.id); snapshot(false) }}
                      onChange={(e) => renameLayer(L.id, e.target.value)}
                    />
                    {L.text && <span className="ie-layer-type" title="Editable text">T</span>}
                    <button className="ie-eye" onClick={(e) => { e.stopPropagation(); toggleLocked(L.id) }}
                      aria-pressed={!!L.locked} title={`${L.locked ? 'Unlock' : 'Lock'} ${L.name}`}>
                      {L.locked ? '🔒' : '🔓'}
                    </button>
                  </div>
                ))}
              </div>
              <p className="ie-layer-hint">{activeLocked ? 'Locked · unlock to edit pixels or text' : session.imageId ? 'Apply keeps your layers editable' : 'Apply exports a rendered image'}</p>
              <label className="field"><span>blend</span>
                <select className="ie-blend" disabled={activeLocked} value={activeMode} onChange={(e) => setActiveMode(e.target.value as GlobalCompositeOperation)}>
                  {BLEND_MODES.map(([v, label]) => (
                    <option key={v} value={v}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="field"><span>opacity</span><input type="range" disabled={activeLocked} min={0} max={1} step={0.05} value={activeOpacity} onChange={(e) => setActiveOpacity(+e.target.value)} /></label>
              <button className="mini wide" onClick={saveLayerAsImage} title="Pull the active layer out as its own image asset you can place on a bone, move and recolour">
                ⤴ Save layer as new image
              </button>
            </IESec>

            <div className="ie-group">
              <button className="mini" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">↶ Undo</button>
              <button className="mini" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z / Ctrl+Y)">↷ Redo</button>
              {hasSel && <span className="pmeta sel-on">⬚ selection</span>}
              <span className="pmeta">{dims.w}×{dims.h}</span>
            </div>
          </div>
        </div>
        {navOpen && (
          <div className="ie-navfloat">
            <div className="ie-navfloat-h">
              <span>🧭 Navigator <span className="muted">{Math.round(effScale * 100)}%</span></span>
              <button onClick={() => setNavOpen(false)} title="Close">✕</button>
            </div>
            <div className="ie-nav">
              <canvas
                ref={navRef}
                width={navW}
                height={navH}
                onPointerDown={onNavDown}
                onPointerMove={onNavMove}
                onPointerUp={onNavUp}
                title="Navigator — click or drag to pan"
              />
            </div>
            <div className="ie-group ie-navzoom">
              <button className="mini" onClick={() => zoomCentered(zoom / 1.3)} disabled={zoom <= 1} title="Zoom out">－</button>
              <button className="mini" onClick={fitView} title="Fit image to view">⤢ Fit</button>
              <button className="mini" onClick={() => zoomCentered(zoom * 1.3)} disabled={zoom >= 16} title="Zoom in">＋</button>
            </div>
            <input className="ie-navzoom-range" type="range" min={1} max={16} step={0.1} value={zoom} onChange={(e) => zoomCentered(+e.target.value)} title="Zoom" />
          </div>
        )}
        {picker && (
          <ColorPicker
            value={picker.which === 'fg' ? color : bgColor}
            anchor={{ x: picker.x, y: picker.y }}
            onChange={(hex) => (picker.which === 'fg' ? setColor(hex) : setBgColor(hex))}
            onClose={() => setPicker(null)}
          />
        )}
      </div>
  )
}
