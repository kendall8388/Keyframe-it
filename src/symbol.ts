// ---- Procedural slot-machine SYMBOLS ----
// Self-contained demos built like the example characters (no external art): each symbol generates
// its own body image on a canvas, then shares ONE rig + four reel clips (idle / land / anticipation
// / win). Only the body image and its silhouette outline (used for the shine-sweep clip) differ per
// symbol — the warm glow, shine streak, sparkles, bones and animations are identical. The clips show
// off the toolkit a stake-engine symbol needs: scale squash-&-stretch, additive glow, a body-clipped
// shine sweep, and staggered sparkle bursts.
import type { ColorKeyframe, ImageAsset, Keyframe, SkeletonDoc, Slot, Transform } from './types'
import { IDENTITY_TRANSFORM } from './types'

const T = (p: Partial<Transform> = {}): Transform => ({ ...IDENTITY_TRANSFORM, ...p })
type Pt = { x: number; y: number }

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}
function asset(id: string, name: string, c: HTMLCanvasElement): ImageAsset {
  return { id, name, src: c.toDataURL('image/png'), width: c.width, height: c.height }
}
function polyPath(ctx: CanvasRenderingContext2D, ps: Pt[], dx = 0, dy = 0) {
  ctx.beginPath()
  ps.forEach((p, i) => (i ? ctx.lineTo(p.x + dx, p.y + dy) : ctx.moveTo(p.x + dx, p.y + dy)))
  ctx.closePath()
}
/** A centered circle as N points (for round silhouettes). */
function circlePoly(r: number, n = 20): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    return { x: Math.cos(a) * r, y: Math.sin(a) * r }
  })
}

// ---- shared art: glow halo, shine streak, sparkle star ----

function drawGlow(): ImageAsset {
  const S = 280, h = S / 2
  const { c, ctx } = makeCanvas(S, S)
  const g = ctx.createRadialGradient(h, h, 8, h, h, h)
  g.addColorStop(0, 'rgba(255,244,190,0.95)')
  g.addColorStop(0.35, 'rgba(255,212,96,0.55)')
  g.addColorStop(1, 'rgba(255,200,80,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  return asset('sym-glow', 'glow', c)
}
function drawSheen(): ImageAsset {
  const W = 56, H = 240
  const { c, ctx } = makeCanvas(W, H)
  const g = ctx.createLinearGradient(0, 0, W, 0)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.9)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  return asset('sym-sheen', 'sheen', c)
}
function drawSparkle(): ImageAsset {
  const S = 48, h = S / 2
  const { c, ctx } = makeCanvas(S, S)
  const g = ctx.createRadialGradient(h, h, 0, h, h, h)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.45, 'rgba(255,248,200,0.6)')
  g.addColorStop(1, 'rgba(255,238,150,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(h, h, h, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.95)'
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    const ox = h + Math.cos(a) * h, oy = h + Math.sin(a) * h
    const ix = h + Math.cos(a + Math.PI / 4) * h * 0.2, iy = h + Math.sin(a + Math.PI / 4) * h * 0.2
    if (i) ctx.lineTo(ox, oy)
    else ctx.moveTo(ox, oy)
    ctx.lineTo(ix, iy)
  }
  ctx.closePath()
  ctx.fill()
  return asset('sym-sparkle', 'sparkle', c)
}

// ---- per-symbol bodies (each returns the image + its centered silhouette outline) ----

type SymbolSpec = { label: string; body: () => ImageAsset; outline: Pt[] }

const GEM_OUTLINE: Pt[] = [
  { x: 0, y: -88 }, { x: 66, y: -44 }, { x: 66, y: 44 },
  { x: 0, y: 88 }, { x: -66, y: 44 }, { x: -66, y: -44 },
]
function drawGem(): ImageAsset {
  const W = 160, H = 200, cx = W / 2, cy = H / 2
  const { c, ctx } = makeCanvas(W, H)
  const pts = GEM_OUTLINE.map((p) => ({ x: p.x + cx, y: p.y + cy }))
  polyPath(ctx, pts)
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#3ef0c0')
  g.addColorStop(1, '#0a8f76')
  ctx.fillStyle = g
  ctx.fill()
  const inner = GEM_OUTLINE.map((p) => ({ x: p.x * 0.42 + cx, y: p.y * 0.42 + cy }))
  const shades = ['#6cffd8', '#1fb893', '#46e8c0', '#13a585', '#5cf2cc', '#179c7e']
  for (let i = 0; i < pts.length; i++) {
    polyPath(ctx, [pts[i], pts[(i + 1) % pts.length], inner[(i + 1) % inner.length], inner[i]])
    ctx.fillStyle = shades[i % shades.length]
    ctx.fill()
  }
  polyPath(ctx, inner)
  ctx.fillStyle = '#9bffe8'
  ctx.fill()
  polyPath(ctx, pts)
  ctx.lineWidth = 4
  ctx.strokeStyle = '#0c6b58'
  ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  polyPath(ctx, [{ x: cx - 30, y: cy - 60 }, { x: cx - 6, y: cy - 62 }, { x: cx - 22, y: cy - 20 }, { x: cx - 40, y: cy - 22 }])
  ctx.fill()
  return asset('sym-body', 'gem', c)
}

function drawCoin(): ImageAsset {
  const W = 180, H = 180, cx = 90, cy = 90, R = 80
  const { c, ctx } = makeCanvas(W, H)
  // rim
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  const rim = ctx.createLinearGradient(0, 0, 0, H)
  rim.addColorStop(0, '#ffe07a')
  rim.addColorStop(1, '#c8881a')
  ctx.fillStyle = rim
  ctx.fill()
  // inner disc
  ctx.beginPath()
  ctx.arc(cx, cy, R - 14, 0, Math.PI * 2)
  const face = ctx.createRadialGradient(cx - 18, cy - 18, 10, cx, cy, R)
  face.addColorStop(0, '#fff3bf')
  face.addColorStop(1, '#e0a52a')
  ctx.fillStyle = face
  ctx.fill()
  // embossed star
  ctx.fillStyle = 'rgba(170,110,10,0.5)'
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const r = i % 2 ? 18 : 42
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
  // top highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(cx, cy, R - 8, Math.PI * 1.15, Math.PI * 1.6)
  ctx.stroke()
  return asset('sym-body', 'coin', c)
}

function drawSeven(): ImageAsset {
  const W = 160, H = 200, cx = W / 2
  const { c, ctx } = makeCanvas(W, H)
  const g = ctx.createLinearGradient(0, 30, 0, 175)
  g.addColorStop(0, '#ff5b6e')
  g.addColorStop(1, '#c10f2e')
  ctx.strokeStyle = g
  ctx.lineWidth = 30
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(cx - 45, 44)
  ctx.lineTo(cx + 48, 44) // top bar
  ctx.lineTo(cx - 8, 168) // diagonal stem
  ctx.stroke()
  // white inner highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'
  ctx.lineWidth = 8
  ctx.beginPath()
  ctx.moveTo(cx - 40, 40)
  ctx.lineTo(cx + 40, 40)
  ctx.stroke()
  return asset('sym-body', 'seven', c)
}
// a rounded bounding silhouette for the 7 (octagon)
const SEVEN_OUTLINE: Pt[] = [
  { x: -58, y: -86 }, { x: 58, y: -86 }, { x: 70, y: -64 }, { x: 22, y: 88 },
  { x: -22, y: 88 }, { x: -70, y: -64 },
]

function drawBell(): ImageAsset {
  const W = 170, H = 180, cx = 85
  const { c, ctx } = makeCanvas(W, H)
  const g = ctx.createLinearGradient(0, 20, 0, 150)
  g.addColorStop(0, '#ffe98a')
  g.addColorStop(1, '#d99514')
  ctx.fillStyle = g
  ctx.strokeStyle = '#a86c0c'
  ctx.lineWidth = 4
  // body
  ctx.beginPath()
  ctx.moveTo(cx - 12, 34)
  ctx.bezierCurveTo(cx - 18, 36, cx - 58, 70, cx - 58, 128)
  ctx.lineTo(cx + 58, 128)
  ctx.bezierCurveTo(cx + 58, 70, cx + 18, 36, cx + 12, 34)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // rim
  ctx.fillStyle = '#f4c24a'
  ctx.beginPath()
  ctx.ellipse(cx, 130, 60, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  // knob + clapper
  ctx.fillStyle = '#caa11e'
  ctx.beginPath()
  ctx.arc(cx, 28, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, 150, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  // highlight
  ctx.fillStyle = 'rgba(255,255,255,0.45)'
  ctx.beginPath()
  ctx.ellipse(cx - 22, 78, 9, 30, -0.2, 0, Math.PI * 2)
  ctx.fill()
  return asset('sym-body', 'bell', c)
}
const BELL_OUTLINE: Pt[] = [
  { x: 0, y: -64 }, { x: 28, y: -52 }, { x: 60, y: 28 }, { x: 64, y: 50 },
  { x: -64, y: 50 }, { x: -60, y: 28 }, { x: -28, y: -52 },
]

function drawCherry(): ImageAsset {
  const W = 180, H = 180, cx = 90
  const { c, ctx } = makeCanvas(W, H)
  // stems
  ctx.strokeStyle = '#4f9c2e'
  ctx.lineWidth = 7
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(cx + 4, 36)
  ctx.bezierCurveTo(cx - 30, 70, cx - 44, 96, cx - 44, 118)
  ctx.moveTo(cx + 4, 36)
  ctx.bezierCurveTo(cx + 34, 72, cx + 40, 100, cx + 40, 120)
  ctx.stroke()
  // leaf
  ctx.fillStyle = '#5fb637'
  ctx.beginPath()
  ctx.ellipse(cx + 30, 30, 22, 11, -0.5, 0, Math.PI * 2)
  ctx.fill()
  // two cherries
  const cherry = (x: number, y: number, r: number) => {
    const grd = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.2, x, y, r)
    grd.addColorStop(0, '#ff5b6e')
    grd.addColorStop(1, '#b00f28')
    ctx.fillStyle = grd
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.beginPath()
    ctx.arc(x - r * 0.34, y - r * 0.34, r * 0.22, 0, Math.PI * 2)
    ctx.fill()
  }
  cherry(cx - 44, 124, 36)
  cherry(cx + 40, 128, 34)
  return asset('sym-body', 'cherry', c)
}

const SYMBOLS: Record<string, SymbolSpec> = {
  gem: { label: 'Gem', body: drawGem, outline: GEM_OUTLINE },
  coin: { label: 'Coin', body: drawCoin, outline: circlePoly(78, 22) },
  seven: { label: 'Lucky 7', body: drawSeven, outline: SEVEN_OUTLINE },
  bell: { label: 'Bell', body: drawBell, outline: BELL_OUTLINE },
  cherry: { label: 'Cherry', body: drawCherry, outline: circlePoly(84, 22) },
}
export const SYMBOL_KINDS = Object.keys(SYMBOLS).map((k) => ({ kind: k, label: SYMBOLS[k].label }))

// keyframe + color-key helpers
const K = (time: number, value: Transform, easing: Keyframe['easing'] = 'easeInOut'): Keyframe => ({ time, value, easing })
const C = (time: number, a: number, easing: ColorKeyframe['easing'] = 'easeInOut'): ColorKeyframe => ({ time, r: 1, g: 1, b: 1, a, easing })

/** The four reel clips, shared by every symbol (they reference only bone/slot names, not art). */
function symbolAnimations(): SkeletonDoc['animations'] {
  return [
    {
      id: 'idle', name: 'idle', duration: 2.4,
      tracks: { symbol: { boneId: 'symbol', keys: [K(0, T()), K(1.2, T({ y: -5 })), K(2.4, T())] } },
      colorTracks: { 's-glow': { slotId: 's-glow', keys: [C(0, 0.24), C(1.2, 0.44), C(2.4, 0.24)] } },
    },
    {
      id: 'land', name: 'land', duration: 0.6,
      tracks: {
        symbol: {
          boneId: 'symbol',
          keys: [
            K(0, T({ y: -210 }), 'easeIn'),
            K(0.32, T({ y: 0, scaleX: 1.3, scaleY: 0.66 }), 'easeOut'),
            K(0.46, T({ y: -12, scaleX: 0.92, scaleY: 1.1 })),
            K(0.6, T()),
          ],
        },
      },
      colorTracks: { 's-glow': { slotId: 's-glow', keys: [C(0, 0.2), C(0.32, 0.6), C(0.6, 0.32)] } },
    },
    {
      id: 'anticipation', name: 'anticipation', duration: 0.9,
      tracks: { symbol: { boneId: 'symbol', keys: [K(0, T()), K(0.45, T({ scaleX: 1.07, scaleY: 1.07, rotation: 3 })), K(0.9, T())] } },
      colorTracks: { 's-glow': { slotId: 's-glow', keys: [C(0, 0.4), C(0.45, 0.72), C(0.9, 0.4)] } },
    },
    {
      id: 'win', name: 'win', duration: 1.4,
      tracks: {
        symbol: {
          boneId: 'symbol',
          keys: [
            K(0, T()),
            K(0.1, T({ scaleX: 0.78, scaleY: 1.26, y: -4 })),
            K(0.28, T({ scaleX: 1.34, scaleY: 1.34, rotation: 10 })),
            K(0.5, T({ scaleX: 0.96, scaleY: 1.04, rotation: -5 })),
            K(0.72, T({ scaleX: 1.1, scaleY: 1.1, rotation: 2 })),
            K(1.0, T()),
            K(1.4, T()),
          ],
        },
        sheen: { boneId: 'sheen', keys: [K(0, T({ x: -90 }), 'step'), K(0.12, T({ x: -90 })), K(0.52, T({ x: 90 }), 'easeOut'), K(1.4, T({ x: 90 }))] },
      },
      colorTracks: {
        's-glow': { slotId: 's-glow', keys: [C(0, 0.32), C(0.28, 1), C(0.7, 0.55), C(1.4, 0.4)] },
        's-spk1': { slotId: 's-spk1', keys: [C(0, 0, 'step'), C(0.22, 0), C(0.34, 1), C(0.72, 0)] },
        's-spk2': { slotId: 's-spk2', keys: [C(0, 0, 'step'), C(0.36, 0), C(0.48, 1), C(0.86, 0)] },
        's-spk3': { slotId: 's-spk3', keys: [C(0, 0, 'step'), C(0.5, 0), C(0.62, 1), C(1.0, 0)] },
      },
    },
  ]
}

/**
 * A ready-to-animate slot SYMBOL with four reel clips (idle / land / anticipation / win). `kind`
 * picks the body art + silhouette; everything else (glow, shine sweep, sparkles, rig, clips) is
 * shared. Drop in your own art by replacing the `body` slot's image.
 */
export function buildSlotSymbolDoc(kind = 'gem'): SkeletonDoc {
  const spec = SYMBOLS[kind] ?? SYMBOLS.gem
  const body = spec.body(), glow = drawGlow(), sheen = drawSheen(), sparkle = drawSparkle()
  // each symbol's body needs a UNIQUE image id — the decoded-image cache keys by id, so sharing
  // 'sym-body' across symbols would show a stale body when switching between them.
  body.id = `sym-body-${kind}`

  const slots: Slot[] = [
    { id: 's-glow', name: 'glow', boneId: 'glow', imageId: 'sym-glow', offset: T(), order: 0, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0.32 } },
    { id: 's-body', name: 'body', boneId: 'symbol', imageId: body.id, offset: T(), order: 1 },
    { id: 's-bodyclip', name: 'bodyClip', boneId: 'symbol', imageId: null, offset: T(), order: 1.5, clip: { points: spec.outline, endSlotId: 's-sheen' } },
    { id: 's-sheen', name: 'sheen', boneId: 'sheen', imageId: 'sym-sheen', offset: T(), order: 2, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0.9 } },
    { id: 's-spk1', name: 'sparkle1', boneId: 'spk1', imageId: 'sym-sparkle', offset: T(), order: 3, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } },
    { id: 's-spk2', name: 'sparkle2', boneId: 'spk2', imageId: 'sym-sparkle', offset: T({ scaleX: 0.7, scaleY: 0.7 }), order: 4, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } },
    { id: 's-spk3', name: 'sparkle3', boneId: 'spk3', imageId: 'sym-sparkle', offset: T({ scaleX: 0.85, scaleY: 0.85 }), order: 5, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } },
  ]

  return {
    version: 1,
    name: `Slot Symbol — ${spec.label}`,
    fps: 30,
    images: [glow, body, sheen, sparkle],
    bones: [
      { id: 'root', name: 'root', parentId: null, length: 0, setup: T() },
      { id: 'symbol', name: 'symbol', parentId: 'root', length: 0, setup: T() },
      { id: 'glow', name: 'glow', parentId: 'root', length: 0, setup: T() },
      { id: 'sheen', name: 'sheen', parentId: 'symbol', length: 0, setup: T({ x: -90 }) },
      { id: 'spk1', name: 'spk1', parentId: 'root', length: 0, setup: T({ x: -52, y: -60 }) },
      { id: 'spk2', name: 'spk2', parentId: 'root', length: 0, setup: T({ x: 56, y: -28 }) },
      { id: 'spk3', name: 'spk3', parentId: 'root', length: 0, setup: T({ x: 8, y: 70 }) },
    ],
    slots,
    animations: symbolAnimations(),
  }
}

// ---- blank symbol templates (a standard-size cell to drop your own art into) ----

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
function drawPlaceholder(size: number): ImageAsset {
  const { c, ctx } = makeCanvas(size, size)
  const m = 4, r = Math.round(size * 0.12)
  ctx.fillStyle = 'rgba(120,160,210,0.10)'
  roundRect(ctx, m, m, size - 2 * m, size - 2 * m, r)
  ctx.fill()
  ctx.setLineDash([10, 8])
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(140,180,230,0.7)'
  ctx.stroke()
  ctx.setLineDash([])
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(170,200,235,0.85)'
  ctx.font = `bold ${Math.round(size * 0.18)}px system-ui, sans-serif`
  ctx.fillText('◆', size / 2, size / 2 - size * 0.06)
  ctx.fillStyle = 'rgba(150,180,220,0.7)'
  ctx.font = `${Math.round(size * 0.07)}px system-ui, sans-serif`
  ctx.fillText('your art', size / 2, size / 2 + size * 0.13)
  return { id: 'sym-placeholder', name: 'symbol', src: c.toDataURL('image/png'), width: size, height: size }
}

/** Standard slot-symbol cell sizes (square). Authoring large and exporting smaller
 *  keeps edges crisp, so the bigger sizes are first-class options here. */
export const SYMBOL_SIZES = [256, 512, 768, 1024]
/** Clamp a user-typed custom cell size to a sane, power-of-two-friendly range. */
export const MIN_SYMBOL_SIZE = 64
export const MAX_SYMBOL_SIZE = 2048

/**
 * A blank symbol at a standard square cell size: just a `symbol` bone + a placeholder body slot,
 * with idle (bob) and win (pop) stubs. Replace the placeholder image with your art, then stack the
 * ✨ Win FX packs (glow / sparkles / shine) on top.
 */
export function buildBlankSymbol(size = 256): SkeletonDoc {
  const art = Math.round(size * 0.78)
  const ph = drawPlaceholder(art) // placeholder fills the art-safe region, not the whole cell
  const pop = (s: Transform): Keyframe[] => [
    K(0, T({ ...s })),
    K(0.1, T({ ...s, scaleX: 0.8, scaleY: 1.24, y: -4 })),
    K(0.28, T({ ...s, scaleX: 1.3, scaleY: 1.3 })),
    K(0.5, T({ ...s, scaleX: 0.97, scaleY: 1.03 })),
    K(0.72, T({ ...s, scaleX: 1.08, scaleY: 1.08 })),
    K(1.0, T({ ...s })),
    K(1.4, T({ ...s })),
  ]
  return {
    version: 1,
    name: `Slot Symbol — Blank ${size}²`,
    fps: 30,
    images: [ph],
    // show the cell guide by default: art-safe region ~78% of the cell, leaving FX margin
    cellGuide: { size, art },
    bones: [
      { id: 'root', name: 'root', parentId: null, length: 0, setup: T() },
      { id: 'symbol', name: 'symbol', parentId: 'root', length: 0, setup: T() },
    ],
    slots: [{ id: 's-body', name: 'body', boneId: 'symbol', imageId: ph.id, offset: T(), order: 1 }],
    animations: [
      { id: 'idle', name: 'idle', duration: 2.4, tracks: { symbol: { boneId: 'symbol', keys: [K(0, T()), K(1.2, T({ y: -5 })), K(2.4, T())] } } },
      { id: 'win', name: 'win', duration: 1.4, tracks: { symbol: { boneId: 'symbol', keys: pop(T()) } } },
    ],
  }
}
