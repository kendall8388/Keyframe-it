// ---- Win-FX action packs ----
// One-click "juice" you can drop onto ANY symbol (the demo gems, or your own imported art): a warm
// win glow, a sparkle burst, and a squash-&-stretch pop. Each adds the bones/slots/images it needs
// and keys them into a `win` clip (created if absent). Self-contained procedural art, so no assets.
import type { Animation, Bone, ColorKeyframe, ImageAsset, Keyframe, SkeletonDoc, Slot, Transform } from './types'
import { IDENTITY_TRANSFORM } from './types'

const T = (p: Partial<Transform> = {}): Transform => ({ ...IDENTITY_TRANSFORM, ...p })
const K = (time: number, value: Transform, easing: Keyframe['easing'] = 'easeInOut'): Keyframe => ({ time, value, easing })
const C = (time: number, a: number, easing: ColorKeyframe['easing'] = 'easeInOut'): ColorKeyframe => ({ time, r: 1, g: 1, b: 1, a, easing })

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}
function fxGlowImage(): ImageAsset {
  const S = 280, h = S / 2
  const { c, ctx } = makeCanvas(S, S)
  const g = ctx.createRadialGradient(h, h, 8, h, h, h)
  g.addColorStop(0, 'rgba(255,255,255,0.95)') // neutral white — the slot's tint colours it
  g.addColorStop(0.38, 'rgba(255,255,255,0.45)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  return { id: 'fx-glow', name: 'fxGlow', src: c.toDataURL('image/png'), width: S, height: S }
}
function fxSparkleImage(): ImageAsset {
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
  return { id: 'fx-sparkle', name: 'fxSparkle', src: c.toDataURL('image/png'), width: S, height: S }
}
function fxSheenImage(): ImageAsset {
  const W = 56, H = 260
  const { c, ctx } = makeCanvas(W, H)
  const g = ctx.createLinearGradient(0, 0, W, 0)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.9)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  return { id: 'fx-sheen', name: 'fxSheen', src: c.toDataURL('image/png'), width: W, height: H }
}
function fxRaysImage(): ImageAsset {
  const S = 320, h = S / 2, n = 12, R = h
  const { c, ctx } = makeCanvas(S, S)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, w = 0.12
    ctx.beginPath()
    ctx.moveTo(h, h)
    ctx.lineTo(h + Math.cos(a - w) * R, h + Math.sin(a - w) * R)
    ctx.lineTo(h + Math.cos(a + w) * R, h + Math.sin(a + w) * R)
    ctx.closePath()
    const g = ctx.createRadialGradient(h, h, 12, h, h, R)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.3, 'rgba(255,255,255,0.55)') // neutral white — the slot's tint colours it
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fill()
  }
  return { id: 'fx-rays', name: 'fxRays', src: c.toDataURL('image/png'), width: S, height: S }
}
function fxRingImage(): ImageAsset {
  const S = 240, h = S / 2
  const { c, ctx } = makeCanvas(S, S)
  ctx.strokeStyle = 'rgba(255,250,220,0.92)'
  ctx.lineWidth = 14
  ctx.beginPath()
  ctx.arc(h, h, h - 14, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(h, h, h - 30, 0, Math.PI * 2)
  ctx.stroke()
  return { id: 'fx-ring', name: 'fxRing', src: c.toDataURL('image/png'), width: S, height: S }
}

function fxCoinImage(): ImageAsset {
  const S = 40, h = S / 2
  const { c, ctx } = makeCanvas(S, S)
  const g = ctx.createRadialGradient(h - 4, h - 5, 2, h, h, h)
  g.addColorStop(0, '#fff6c0')
  g.addColorStop(0.5, '#ffd24d')
  g.addColorStop(1, '#d08e12')
  ctx.fillStyle = g
  ctx.beginPath(); ctx.arc(h, h, h - 2, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = 'rgba(150,100,8,0.7)'; ctx.lineWidth = 2; ctx.stroke()
  ctx.strokeStyle = 'rgba(190,130,15,0.6)'; ctx.lineWidth = 1.5
  ctx.beginPath(); ctx.arc(h, h, h - 7, 0, Math.PI * 2); ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.beginPath(); ctx.ellipse(h - 4, h - 6, 4, 2.2, -0.5, 0, Math.PI * 2); ctx.fill()
  return { id: 'fx-coin', name: 'fxCoin', src: c.toDataURL('image/png'), width: S, height: S }
}
function fxConfettiImage(): ImageAsset {
  const W = 14, H = 18
  const { c, ctx } = makeCanvas(W, H)
  ctx.fillStyle = '#fff' // white — each confetti slot tints itself a different colour
  ctx.beginPath()
  ctx.moveTo(2, 1); ctx.lineTo(W - 1, 3); ctx.lineTo(W - 2, H - 1); ctx.lineTo(1, H - 3); ctx.closePath()
  ctx.fill()
  return { id: 'fx-confetti', name: 'fxConfetti', src: c.toDataURL('image/png'), width: W, height: H }
}

function fxStreakImage(): ImageAsset {
  // a hot horizontal beam: soft white core fading out along x and y — the payline-hit streak
  const W = 260, H = 56
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const gx = ctx.createLinearGradient(0, 0, W, 0)
  gx.addColorStop(0, 'rgba(255,255,255,0)')
  gx.addColorStop(0.35, 'rgba(255,255,255,0.9)')
  gx.addColorStop(0.5, 'rgba(255,255,255,1)')
  gx.addColorStop(0.65, 'rgba(255,255,255,0.9)')
  gx.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gx
  ctx.fillRect(0, 0, W, H)
  // vertical falloff: punch the band into a lens shape
  const gy = ctx.createLinearGradient(0, 0, 0, H)
  gy.addColorStop(0, 'rgba(0,0,0,1)')
  gy.addColorStop(0.5, 'rgba(0,0,0,0)')
  gy.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = gy
  ctx.fillRect(0, 0, W, H)
  ctx.globalCompositeOperation = 'source-over'
  return { id: 'fx-streak', name: 'fxStreak', src: c.toDataURL('image/png'), width: W, height: H }
}

function fxBoltImage(): ImageAsset {
  // a jagged lightning bolt segment with a soft glow
  const W = 96, H = 30
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const pts = [[2, 15], [18, 8], [30, 20], [46, 6], [60, 22], [76, 10], [94, 16]]
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'
  ctx.lineWidth = 2.4
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.shadowColor = 'rgba(255,255,255,0.9)'
  ctx.shadowBlur = 7
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.stroke()
  ctx.stroke() // second pass thickens the glow
  return { id: 'fx-bolt', name: 'fxBolt', src: c.toDataURL('image/png'), width: W, height: H }
}

function fxStarImage(): ImageAsset {
  // a 4-point star with a soft core — bigger, showier sibling of the sparkle
  const S = 96
  const c = document.createElement('canvas')
  c.width = S; c.height = S
  const ctx = c.getContext('2d')!
  const m = S / 2
  const R = m - 4, r = R * 0.18
  ctx.fillStyle = 'rgba(255,255,255,0.95)'
  ctx.shadowColor = 'rgba(255,255,255,0.85)'
  ctx.shadowBlur = 10
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2
    const rad = i % 2 === 0 ? R : r
    const x = m + Math.cos(a) * rad
    const y = m + Math.sin(a) * rad
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
  const g = ctx.createRadialGradient(m, m, 0, m, m, R * 0.5)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(m, m, R * 0.5, 0, Math.PI * 2)
  ctx.fill()
  return { id: 'fx-star', name: 'fxStar', src: c.toDataURL('image/png'), width: S, height: S }
}

const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a))

// Sample trajectories so gravity and tumbling survive the engine's shortest-angle interpolation.
function motionKeys(duration: number, start: number, end: number, pose: (u: number) => Transform): Keyframe[] {
  return [K(0, pose(0), 'step'), ...Array.from({ length: 25 }, (_, i) =>
    K(duration * (start + (end - start) * i / 24), pose(i / 24), 'linear')), K(duration, pose(1))]
}

/** Coins rain down past the symbol on win. Each coin is its own bone (no track conflicts). */
function addCoinShower(doc: SkeletonDoc, o: FxOptions): string {
  const count = clampN(Math.round(o.count ?? 6), 2, 12)
  if (!doc.images.some((i) => i.id === 'fx-coin')) doc.images.push(fxCoinImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  for (let i = count; i < 12; i++) { // drop extras when lowering the count
    const bId = `fx-coin${i + 1}-bone`, sId = `fx-coin${i + 1}-slot`
    doc.bones = doc.bones.filter((b) => b.id !== bId); doc.slots = doc.slots.filter((s) => s.id !== sId)
    delete win.tracks![bId]; delete win.colorTracks![sId]
  }
  for (let i = 0; i < count; i++) {
    const bId = `fx-coin${i + 1}-bone`, sId = `fx-coin${i + 1}-slot`
    const x = -120 + (count > 1 ? (i / (count - 1)) * 240 : 0) + (i % 2 ? 12 : -12)
    const drift = (i % 2 ? 1 : -1) * 16
    const sc = 0.7 + 0.5 * (((i * 7) % 10) / 10)
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxCoin${i + 1}`, parentId: root.id, length: 0, setup: T() })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxCoin${i + 1}`, boneId: bId, imageId: 'fx-coin', offset: T({ scaleX: sc, scaleY: sc }), order: maxOrder(doc) + 1, blend: 'normal', color: { r: 1, g: 1, b: 1, a: 0 } })
    const t0 = 0.04 + (i / count) * 0.4 // start staggered but never at exactly 0 (avoids a duplicate key at t=0)
    const tEnd = Math.min(0.99, t0 + 0.5)
    win.tracks![bId] = { boneId: bId, keys: motionKeys(d, t0, tEnd, (u) => T({
      x: x + drift * u + Math.sin(u * Math.PI) * (i % 2 ? 18 : -18),
      y: -200 + 420 * (0.25 * u + 0.75 * u * u),
      rotation: (i % 2 ? 1 : -1) * (240 + i * 24) * u,
      scaleX: 0.22 + 0.78 * Math.abs(Math.cos(u * Math.PI * (2 + i % 2))),
    })) }
    win.colorTracks![sId] = { slotId: sId, keys: [C(0, 0, 'step'), C(d * t0, 0), C(d * (t0 + 0.05), 1), C(d * Math.min(0.95, t0 + 0.42), 1), C(d * tEnd, 0)] }
  }
  return `coin shower ×${count}`
}

/** Concentric rings pulse outward in sequence on win (vs the single-burst shockwave). */
function addPulseRing(doc: SkeletonDoc): string {
  if (!doc.images.some((i) => i.id === 'fx-ring')) doc.images.push(fxRingImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  const N = 3
  for (let i = 0; i < N; i++) {
    const bId = `fx-pulse${i + 1}-bone`, sId = `fx-pulse${i + 1}-slot`
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxPulse${i + 1}`, parentId: root.id, length: 0, setup: T() })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxPulse${i + 1}`, boneId: bId, imageId: 'fx-ring', offset: T(), order: minOrder(doc) - 1, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } })
    const t = 0.08 + i * 0.2
    win.tracks![bId] = { boneId: bId, keys: [K(0, T({ scaleX: 0.25, scaleY: 0.25 }), 'step'), K(d * t, T({ scaleX: 0.25, scaleY: 0.25 }), 'easeOut'), K(d * (t + 0.5), T({ scaleX: 1.9, scaleY: 1.9 }), 'easeOut'), K(d, T({ scaleX: 1.9, scaleY: 1.9 }))] }
    win.colorTracks![sId] = { slotId: sId, keys: [C(0, 0, 'step'), C(d * t, 0), C(d * (t + 0.03), 0.65), C(d * Math.min(0.97, t + 0.42), 0)] }
  }
  return 'pulse rings ×3'
}

/** Colourful confetti bursts out and flutters down on win. */
function addConfetti(doc: SkeletonDoc, o: FxOptions): string {
  const count = clampN(Math.round(o.count ?? 10), 4, 18)
  if (!doc.images.some((i) => i.id === 'fx-confetti')) doc.images.push(fxConfettiImage())
  const cols = [{ r: 1, g: 0.32, b: 0.42 }, { r: 0.3, g: 0.72, b: 1 }, { r: 1, g: 0.85, b: 0.32 }, { r: 0.5, g: 0.9, b: 0.5 }, { r: 0.78, g: 0.5, b: 1 }]
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  for (let i = count; i < 18; i++) {
    const bId = `fx-conf${i + 1}-bone`, sId = `fx-conf${i + 1}-slot`
    doc.bones = doc.bones.filter((b) => b.id !== bId); doc.slots = doc.slots.filter((s) => s.id !== sId)
    delete win.tracks![bId]; delete win.colorTracks![sId]
  }
  for (let i = 0; i < count; i++) {
    const bId = `fx-conf${i + 1}-bone`, sId = `fx-conf${i + 1}-slot`
    const vx = (i / (count - 1) - 0.5) * 300
    const lift = 170 + ((i * 7) % 5) * 22
    const spin = (i % 2 ? 1 : -1) * (360 + (i % 4) * 90)
    const col = cols[i % cols.length]
    const sc = 0.8 + ((i * 3) % 6) / 10
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxConf${i + 1}`, parentId: root.id, length: 0, setup: T() })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxConf${i + 1}`, boneId: bId, imageId: 'fx-confetti', offset: T({ scaleX: sc, scaleY: sc }), order: maxOrder(doc) + 1, blend: 'normal', color: { ...col, a: 0 } })
    const t0 = 0.035 + (i % 4) * 0.012
    win.tracks![bId] = { boneId: bId, keys: motionKeys(d, t0, 0.96, (u) => T({
      x: vx * u + Math.sin(u * Math.PI * 4 + i) * 12 * u,
      y: -lift * u + (lift + 150) * u * u,
      rotation: spin * u,
      scaleX: (0.6 + Math.min(1, u * 10) * 0.4) * (0.25 + 0.75 * Math.abs(Math.cos(u * Math.PI * 3 + i))),
      scaleY: 0.6 + Math.min(1, u * 10) * 0.4,
    })) }
    win.colorTracks![sId] = { slotId: sId, keys: [TC(0, 0, col, 'step'), TC(d * 0.04, 0, col), TC(d * 0.1, 1, col), TC(d * 0.8, 1, col), TC(d * 0.96, 0, col)] }
  }
  return `confetti ×${count}`
}

/** The classic payline hit: a hot beam sweeps across the symbol, with a fainter echo behind. */
function addLightStreak(doc: SkeletonDoc, o: FxOptions): string {
  const tint = o.tint ?? { r: 1, g: 0.95, b: 0.75 }
  if (!doc.images.some((i) => i.id === 'fx-streak')) doc.images.push(fxStreakImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  const layers = [
    { suffix: 'a', t0: 0.06, alpha: 1, scale: 1 },
    { suffix: 'b', t0: 0.14, alpha: 0.45, scale: 0.7 }, // the echo
  ]
  for (const L of layers) {
    const bId = `fx-streak-${L.suffix}-bone`, sId = `fx-streak-${L.suffix}-slot`
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxStreak${L.suffix.toUpperCase()}`, parentId: root.id, length: 0, setup: T({ rotation: -18 }) })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxStreak${L.suffix.toUpperCase()}`, boneId: bId, imageId: 'fx-streak', offset: T({ scaleY: L.scale }), order: maxOrder(doc) + 1, blend: 'additive', color: { ...tint, a: 0 } })
    const t1 = L.t0 + 0.3
    win.tracks![bId] = { boneId: bId, keys: [K(0, T({ x: -240, rotation: -18 }), 'step'), K(d * L.t0, T({ x: -240, rotation: -18 })), K(d * t1, T({ x: 240, rotation: -18 }), 'easeInOut'), K(d, T({ x: 240, rotation: -18 }))] }
    win.colorTracks![sId] = { slotId: sId, keys: [TC(0, 0, tint, 'step'), TC(d * L.t0, 0, tint), TC(d * (L.t0 + 0.08), L.alpha, tint), TC(d * (t1 - 0.06), L.alpha, tint), TC(d * t1, 0, tint)] }
  }
  return 'payline streak'
}

/** Electric arcs crackle around the symbol — deterministic flicker, no two bolts in sync. */
function addElectric(doc: SkeletonDoc, o: FxOptions): string {
  const count = clampN(Math.round(o.count ?? 5), 3, 8)
  const tint = o.tint ?? { r: 0.55, g: 0.8, b: 1 }
  if (!doc.images.some((i) => i.id === 'fx-bolt')) doc.images.push(fxBoltImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  for (let i = count; i < 8; i++) {
    const bId = `fx-bolt${i + 1}-bone`, sId = `fx-bolt${i + 1}-slot`
    doc.bones = doc.bones.filter((b) => b.id !== bId); doc.slots = doc.slots.filter((s) => s.id !== sId)
    delete win.tracks![bId]; delete win.colorTracks![sId]
  }
  const spots = ringSpots(count)
  for (let i = 0; i < count; i++) {
    const bId = `fx-bolt${i + 1}-bone`, sId = `fx-bolt${i + 1}-slot`
    const p = spots[i]
    const tangent = (Math.atan2(p.y, p.x) * 180) / Math.PI + 90 + ((i % 3) - 1) * 14
    const sc = 0.8 + ((i * 3) % 5) / 10
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxBolt${i + 1}`, parentId: root.id, length: 0, setup: T({ x: p.x, y: p.y, rotation: tangent }) })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxBolt${i + 1}`, boneId: bId, imageId: 'fx-bolt', offset: T({ scaleX: sc, scaleY: sc }), order: maxOrder(doc) + 1, blend: 'additive', color: { ...tint, a: 0 } })
    // strobe: each bolt flashes on/off at its own deterministic beat within 0.08..0.85 of the clip
    const beat = 0.09 + ((i * 5) % 7) / 60
    const start = 0.08 + (i / count) * 0.1
    const keys: ColorKeyframe[] = [TC(0, 0, tint, 'step')]
    for (let t = start; t < 0.85; t += beat) {
      keys.push(TC(d * t, 0, tint, 'step'), TC(d * Math.min(0.86, t + beat * 0.35), 0.9, tint, 'step'), TC(d * Math.min(0.87, t + beat * 0.7), 0, tint, 'step'))
    }
    keys.push(TC(d * 0.9, 0, tint, 'step'))
    win.colorTracks![sId] = { slotId: sId, keys }
    // a tiny scale jitter so the arcs feel alive
    win.tracks![bId] = { boneId: bId, keys: [K(0, T({ x: p.x, y: p.y, rotation: tangent, scaleX: 1, scaleY: 1 }), 'step'), K(d * 0.45, T({ x: p.x, y: p.y, rotation: tangent + ((i % 2) * 2 - 1) * 6, scaleX: 1.12, scaleY: 1.12 })), K(d * 0.9, T({ x: p.x, y: p.y, rotation: tangent, scaleX: 1, scaleY: 1 }))] }
  }
  return `electric arcs ×${count}`
}

/** Big four-point stars shoot outward from the symbol, spin, and fade — showier than sparkles. */
function addStarBurst(doc: SkeletonDoc, o: FxOptions): string {
  const count = clampN(Math.round(o.count ?? 5), 3, 10)
  const tint = o.tint ?? GOLD
  if (!doc.images.some((i) => i.id === 'fx-star')) doc.images.push(fxStarImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  for (let i = count; i < 10; i++) {
    const bId = `fx-star${i + 1}-bone`, sId = `fx-star${i + 1}-slot`
    doc.bones = doc.bones.filter((b) => b.id !== bId); doc.slots = doc.slots.filter((s) => s.id !== sId)
    delete win.tracks![bId]; delete win.colorTracks![sId]
  }
  for (let i = 0; i < count; i++) {
    const bId = `fx-star${i + 1}-bone`, sId = `fx-star${i + 1}-slot`
    const ang = -Math.PI / 2 + (i / count) * Math.PI * 2 + (i % 2 ? 0.22 : 0)
    const dist = 95 + (i % 3) * 30
    const ex = Math.cos(ang) * dist, ey = Math.sin(ang) * dist * 0.9
    const spin = ((i % 2) * 2 - 1) * (60 + (i % 3) * 25)
    const t0 = 0.05 + (i / count) * 0.22
    const t1 = Math.min(0.95, t0 + 0.55)
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxStar${i + 1}`, parentId: root.id, length: 0, setup: T() })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxStar${i + 1}`, boneId: bId, imageId: 'fx-star', offset: T(), order: maxOrder(doc) + 1, blend: 'additive', color: { ...tint, a: 0 } })
    win.tracks![bId] = { boneId: bId, keys: [K(0, T({ scaleX: 0.2, scaleY: 0.2 }), 'step'), K(d * t0, T({ scaleX: 0.2, scaleY: 0.2 }), 'easeOut'), K(d * (t0 + 0.28), T({ x: ex * 0.8, y: ey * 0.8, rotation: spin * 0.6, scaleX: 1.05, scaleY: 1.05 }), 'easeOut'), K(d * t1, T({ x: ex, y: ey, rotation: spin, scaleX: 0.7, scaleY: 0.7 }), 'easeInOut'), K(d, T({ x: ex, y: ey, rotation: spin, scaleX: 0.7, scaleY: 0.7 }))] }
    win.colorTracks![sId] = { slotId: sId, keys: [TC(0, 0, tint, 'step'), TC(d * t0, 0, tint), TC(d * (t0 + 0.07), 1, tint), TC(d * (t1 - 0.14), 0.85, tint), TC(d * t1, 0, tint)] }
  }
  return `star burst ×${count}`
}

/** Sparkles orbit the symbol for the whole win clip — spins exactly 360°, so it loops clean. */
function addOrbit(doc: SkeletonDoc, o: FxOptions): string {
  const count = clampN(Math.round(o.count ?? 4), 2, 8)
  const tint = o.tint ?? GOLD
  if (!doc.images.some((i) => i.id === 'fx-sparkle')) doc.images.push(fxSparkleImage())
  const root = doc.bones[0]
  const win = ensureWin(doc); const d = win.duration
  win.tracks = win.tracks ?? {}; win.colorTracks = win.colorTracks ?? {}
  const rotId = 'fx-orbit-rot'
  if (!doc.bones.some((b) => b.id === rotId)) doc.bones.push({ id: rotId, name: 'fxOrbit', parentId: root.id, length: 0, setup: T() })
  // one full revolution across the clip (linear) — first and last frames match, so it loops
  win.tracks![rotId] = { boneId: rotId, keys: [0, 90, 180, 270, 360].map((rotation) => K(d * rotation / 360, T({ rotation }), 'linear')) }
  for (let i = count; i < 8; i++) {
    const bId = `fx-orbit${i + 1}-bone`, sId = `fx-orbit${i + 1}-slot`
    doc.bones = doc.bones.filter((b) => b.id !== bId); doc.slots = doc.slots.filter((s) => s.id !== sId)
    delete win.colorTracks![sId]
  }
  for (let i = 0; i < count; i++) {
    const bId = `fx-orbit${i + 1}-bone`, sId = `fx-orbit${i + 1}-slot`
    const a = (i / count) * Math.PI * 2
    const R = 92 + (i % 2) * 14
    const sc = 0.55 + ((i * 3) % 4) / 10
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxOrbitSpk${i + 1}`, parentId: rotId, length: 0, setup: T({ x: Math.cos(a) * R, y: Math.sin(a) * R * 0.85 }) })
    if (!doc.slots.some((s) => s.id === sId)) doc.slots.push({ id: sId, name: `fxOrbitSpk${i + 1}`, boneId: bId, imageId: 'fx-sparkle', offset: T({ scaleX: sc, scaleY: sc }), order: maxOrder(doc) + 1, blend: 'additive', color: { ...tint, a: 0 } })
    // Re-spacing also updates existing particles when the count changes.
    doc.bones.find((b) => b.id === bId)!.setup = T({ x: Math.cos(a) * R, y: Math.sin(a) * R * 0.85 })
    // twinkle with a phase offset per sparkle; ends where it starts for a clean loop
    const ph = i / count
    win.colorTracks![sId] = { slotId: sId, keys: [TC(0, 0.35 + 0.5 * Math.abs(Math.sin(ph * Math.PI)), tint), TC(d * ((ph + 0.25) % 1 * 0.5 + 0.25), 1, tint), TC(d * 0.75, 0.5, tint), TC(d, 0.35 + 0.5 * Math.abs(Math.sin(ph * Math.PI)), tint)] }
  }
  return `orbiting sparkles ×${count}`
}

/** Tunable knobs for the FX packs (all optional, sensible defaults). */
export interface FxOptions {
  intensity?: number // glow peak alpha / sparkle brightness (default 1)
  count?: number // number of sparkles (default 3)
  strength?: number // pop overshoot, e.g. 0.34 → scale 1.34 (default 0.34)
  tint?: { r: number; g: number; b: number } // glow / rays / anticipation colour (0..1; default warm gold)
}
function ringSpots(n: number): { x: number; y: number }[] {
  const R = 68
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2
    return { x: Math.cos(a) * R, y: Math.sin(a) * R * 0.9 }
  })
}

/** Find (or create) a named clip. */
function ensureAnim(doc: SkeletonDoc, name: string, duration: number): Animation {
  let a = doc.animations.find((an) => an.name === name)
  if (!a) {
    a = { id: `fx-${name}`, name, duration, tracks: {} }
    doc.animations.push(a)
  }
  return a
}
const ensureWin = (doc: SkeletonDoc) => ensureAnim(doc, 'win', 1.4)

const GOLD = { r: 1, g: 0.82, b: 0.36 } // default warm tint for glow / rays / anticipation

/** Strip every FX-added bone/slot/image and their keyframes from a copy of `doc` (for quick
 *  iteration). Drops FX-created clips that end up empty; leaves the symbol's own clips intact. */
export function clearFx(doc: SkeletonDoc): SkeletonDoc {
  const d = structuredClone(doc) as SkeletonDoc
  const isFx = (id: string) => id.startsWith('fx-')
  d.slots = d.slots.filter((s) => !isFx(s.id))
  d.bones = d.bones.filter((b) => !isFx(b.id))
  d.images = d.images.filter((i) => !isFx(i.id))
  for (const a of d.animations) {
    if (a.tracks) for (const k of Object.keys(a.tracks)) if (isFx(k)) delete a.tracks[k]
    if (a.colorTracks) for (const k of Object.keys(a.colorTracks)) if (isFx(k)) delete a.colorTracks[k]
  }
  d.animations = d.animations.filter((a) => !(isFx(a.id) && !Object.keys(a.tracks ?? {}).length && !Object.keys(a.colorTracks ?? {}).length))
  return d
}
/** Remove a SINGLE FX pack's bones/slots/images/keys (the per-effect ✕), leaving the others intact. */
export function removeFx(doc: SkeletonDoc, id: FxId): SkeletonDoc {
  const d = structuredClone(doc) as SkeletonDoc
  const win = d.animations.find((a) => a.name === 'win')
  const ant = d.animations.find((a) => a.name === 'anticipation')
  const dropTrack = (a: Animation | undefined, key: string) => { if (a?.tracks) delete a.tracks[key]; if (a?.colorTracks) delete a.colorTracks[key] }
  const dropByPrefix = (prefix: string) => {
    const ids = new Set<string>()
    d.bones = d.bones.filter((b) => (b.id.startsWith(prefix) ? (ids.add(b.id), false) : true))
    d.slots = d.slots.filter((s) => (s.id.startsWith(prefix) ? (ids.add(s.id), false) : true))
    for (const a of d.animations) for (const k of ids) dropTrack(a, k)
  }
  switch (id) {
    case 'winGlow':
      if (win?.colorTracks) delete win.colorTracks['fx-glow-slot']
      if (!ant?.colorTracks?.['fx-glow-slot']) dropByPrefix('fx-glow') // glow is shared with anticipation
      break
    case 'anticipation':
      if (ant?.tracks) delete ant.tracks[mainBone(d, null).id]
      if (ant?.colorTracks) delete ant.colorTracks['fx-glow-slot']
      if (!win?.colorTracks?.['fx-glow-slot']) dropByPrefix('fx-glow')
      break
    case 'pop':
      if (win?.tracks) delete win.tracks[mainBone(d, null).id]
      break
    case 'rays': dropByPrefix('fx-rays'); break
    case 'sparkleBurst': dropByPrefix('fx-spk'); break
    case 'shockwave': dropByPrefix('fx-ring-'); break
    case 'pulseRing': dropByPrefix('fx-pulse'); break
    case 'shineSweep': dropByPrefix('fx-sheen'); break
    case 'hitFlash': dropByPrefix('fx-flash'); break
    case 'coinShower': dropByPrefix('fx-coin'); break
    case 'confetti': dropByPrefix('fx-conf'); break
    case 'lightStreak': dropByPrefix('fx-streak'); break
    case 'electric': dropByPrefix('fx-bolt'); break
    case 'starBurst': dropByPrefix('fx-star'); break
    case 'orbit': dropByPrefix('fx-orbit'); break
  }
  // prune fx- images no remaining slot references (handles images shared across packs, e.g. fx-ring)
  const used = new Set(d.slots.map((s) => s.imageId).filter(Boolean) as string[])
  d.images = d.images.filter((i) => !i.id.startsWith('fx-') || used.has(i.id))
  // drop fx-* clips that ended up empty
  d.animations = d.animations.filter((a) => !(a.id.startsWith('fx-') && !Object.keys(a.tracks ?? {}).length && !Object.keys(a.colorTracks ?? {}).length))
  return d
}

/** The bone the FX should pop/anchor to: the conventional `symbol` bone, else the selection, else
 *  the first real (non-root) bone, else root. */
function mainBone(doc: SkeletonDoc, selId: string | null): Bone {
  const sym = doc.bones.find((b) => b.name === 'symbol')
  if (sym) return sym
  if (selId) {
    const b = doc.bones.find((x) => x.id === selId)
    if (b && b.parentId) return b
  }
  return doc.bones.find((b) => b.parentId && !b.id.startsWith('fx-')) ?? doc.bones[0]
}
const minOrder = (doc: SkeletonDoc) => doc.slots.reduce((m, s) => Math.min(m, s.order), 1)
const maxOrder = (doc: SkeletonDoc) => doc.slots.reduce((m, s) => Math.max(m, s.order), 0)

/** A tinted colour keyframe (white-multiply slot tint coloured by `t`). */
const TC = (time: number, a: number, t: { r: number; g: number; b: number }, easing: ColorKeyframe['easing'] = 'easeInOut'): ColorKeyframe => ({ time, r: t.r, g: t.g, b: t.b, a, easing })

function addWinGlow(doc: SkeletonDoc, o: FxOptions): string {
  const peak = Math.max(0.2, Math.min(2, o.intensity ?? 1))
  const tint = o.tint ?? GOLD
  if (!doc.images.some((i) => i.id === 'fx-glow')) doc.images.push(fxGlowImage())
  const root = doc.bones[0]
  if (!doc.bones.some((b) => b.id === 'fx-glow-bone')) doc.bones.push({ id: 'fx-glow-bone', name: 'fxGlow', parentId: root.id, length: 0, setup: T() })
  let slot = doc.slots.find((s) => s.id === 'fx-glow-slot')
  if (!slot) {
    slot = { id: 'fx-glow-slot', name: 'fxGlow', boneId: 'fx-glow-bone', imageId: 'fx-glow', offset: T(), order: minOrder(doc) - 1, blend: 'additive', color: { ...tint, a: 0 } }
    doc.slots.push(slot)
  } else slot.color = { ...tint, a: 0 } // re-tint on re-apply
  const win = ensureWin(doc)
  const d = win.duration
  win.colorTracks = { ...(win.colorTracks ?? {}), [slot.id]: { slotId: slot.id, keys: [TC(0, 0, tint), TC(d * 0.18, peak, tint), TC(d * 0.48, 0.55 * peak, tint), TC(d * 0.86, 0, tint), TC(d, 0, tint)] } }
  return `win glow ×${peak.toFixed(1)}`
}

function addSparkleBurst(doc: SkeletonDoc, o: FxOptions): string {
  const count = Math.max(1, Math.min(8, Math.round(o.count ?? 3)))
  const peak = Math.max(0.2, Math.min(2, o.intensity ?? 1))
  if (!doc.images.some((i) => i.id === 'fx-sparkle')) doc.images.push(fxSparkleImage())
  const tint = o.tint ?? GOLD
  const root = doc.bones[0]
  const win = ensureWin(doc)
  const d = win.duration
  win.colorTracks = win.colorTracks ?? {}
  win.tracks = win.tracks ?? {}
  // drop any sparkles beyond the new count, so lowering the count cleans up
  for (let i = count; i < 8; i++) {
    const sId = `fx-spk${i + 1}-slot`, bId = `fx-spk${i + 1}-bone`
    doc.slots = doc.slots.filter((s) => s.id !== sId)
    doc.bones = doc.bones.filter((b) => b.id !== bId)
    delete win.colorTracks[sId]
    delete win.tracks[bId]
  }
  ringSpots(count).forEach((p, i) => {
    const bId = `fx-spk${i + 1}-bone`, sId = `fx-spk${i + 1}-slot`
    if (!doc.bones.some((b) => b.id === bId)) doc.bones.push({ id: bId, name: `fxSpark${i + 1}`, parentId: root.id, length: 0, setup: T(p) })
    if (!doc.slots.some((s) => s.id === sId)) {
      const sc = 0.7 + 0.25 * ((i % 3) / 2)
      doc.slots.push({ id: sId, name: `fxSparkle${i + 1}`, boneId: bId, imageId: 'fx-sparkle', offset: T({ scaleX: sc, scaleY: sc }), order: maxOrder(doc) + 1, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } })
    }
    const start = 0.2 + (i / count) * 0.5
    const t1 = d * (start + 0.08), t2 = d * Math.min(0.98, start + 0.3)
    win.colorTracks![sId] = { slotId: sId, keys: [TC(0, 0, tint, 'step'), TC(d * start, 0, tint), TC(t1, peak, tint), TC(t2, 0, tint)] }
    // a quick scale pop on each sparkle, synced to its twinkle, for extra life
    win.tracks![bId] = { boneId: bId, keys: [K(0, T(p), 'step'), K(d * start, T({ ...p, scaleX: 0.4, scaleY: 0.4 })), K(t1, T({ ...p, scaleX: 1.35, scaleY: 1.35 })), K(t2, T({ ...p, scaleX: 0.8, scaleY: 0.8 }))] }
  })
  return `sparkle burst ×${count}`
}

function addPop(doc: SkeletonDoc, o: FxOptions): string {
  const over = Math.max(0.1, Math.min(0.8, o.strength ?? 0.34))
  const b = mainBone(doc, null)
  const s = b.setup
  const win = ensureWin(doc)
  const d = win.duration
  const big = 1 + over, sq = 1 - over * 0.65, st = 1 + over * 0.78
  win.tracks = {
    ...win.tracks,
    [b.id]: {
      boneId: b.id,
      keys: [
        K(0, T({ ...s })),
        K(d * 0.07, T({ ...s, scaleX: s.scaleX * sq, scaleY: s.scaleY * st, y: s.y - 4 })),
        K(d * 0.2, T({ ...s, scaleX: s.scaleX * big, scaleY: s.scaleY * big, rotation: s.rotation + 10 })),
        K(d * 0.36, T({ ...s, scaleX: s.scaleX * (1 - over * 0.12), scaleY: s.scaleY * (1 + over * 0.12), rotation: s.rotation - 5 })),
        K(d * 0.52, T({ ...s, scaleX: s.scaleX * (1 + over * 0.3), scaleY: s.scaleY * (1 + over * 0.3), rotation: s.rotation + 2 })),
        K(d * 0.72, T({ ...s })),
        K(d, T({ ...s })),
      ],
    },
  }
  return `pop on “${b.name}” ×${big.toFixed(2)}`
}

function addShineSweep(doc: SkeletonDoc): string {
  const b = mainBone(doc, null)
  // a primary image slot on the main bone → its bounds become the clip box
  const slot = doc.slots.find((s) => s.boneId === b.id && s.imageId && !s.clip)
  const img = slot ? doc.images.find((i) => i.id === slot.imageId) : null
  const hw = img ? img.width / 2 : 80, hh = img ? img.height / 2 : 100
  const park = -(hw + 34)
  if (!doc.images.some((i) => i.id === 'fx-sheen')) doc.images.push(fxSheenImage())
  if (!doc.bones.some((bn) => bn.id === 'fx-sheen-bone')) doc.bones.push({ id: 'fx-sheen-bone', name: 'fxSheen', parentId: b.id, length: 0, setup: T({ x: park }) })
  const top = maxOrder(doc)
  if (!doc.slots.some((s) => s.id === 'fx-sheen-clip')) {
    doc.slots.push({ id: 'fx-sheen-clip', name: 'fxSheenClip', boneId: b.id, imageId: null, offset: T(), order: top + 0.5, clip: { points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }], endSlotId: 'fx-sheen-slot' } })
  }
  if (!doc.slots.some((s) => s.id === 'fx-sheen-slot')) {
    doc.slots.push({ id: 'fx-sheen-slot', name: 'fxSheen', boneId: 'fx-sheen-bone', imageId: 'fx-sheen', offset: T(), order: top + 1, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } })
  }
  const win = ensureWin(doc)
  const d = win.duration
  win.tracks = { ...win.tracks, 'fx-sheen-bone': { boneId: 'fx-sheen-bone', keys: [K(0, T({ x: park }), 'step'), K(d * 0.1, T({ x: park })), K(d * 0.5, T({ x: -park }), 'easeOut'), K(d, T({ x: -park }))] } }
  win.colorTracks = { ...win.colorTracks, 'fx-sheen-slot': { slotId: 'fx-sheen-slot', keys: [C(0, 0, 'step'), C(d * 0.1, 0), C(d * 0.18, 0.9), C(d * 0.42, 0.9), C(d * 0.5, 0)] } }
  doc.slots.find((s) => s.id === 'fx-sheen-slot')!.color = { r: 1, g: 1, b: 1, a: 0 }
  return 'shine sweep'
}

function addRays(doc: SkeletonDoc, o: FxOptions): string {
  const peak = Math.max(0.2, Math.min(2, o.intensity ?? 1))
  const tint = o.tint ?? GOLD
  if (!doc.images.some((i) => i.id === 'fx-rays')) doc.images.push(fxRaysImage())
  const root = doc.bones[0]
  if (!doc.bones.some((b) => b.id === 'fx-rays-bone')) doc.bones.push({ id: 'fx-rays-bone', name: 'fxRays', parentId: root.id, length: 0, setup: T() })
  let slot = doc.slots.find((s) => s.id === 'fx-rays-slot')
  if (!slot) {
    slot = { id: 'fx-rays-slot', name: 'fxRays', boneId: 'fx-rays-bone', imageId: 'fx-rays', offset: T(), order: minOrder(doc) - 1, blend: 'additive', color: { ...tint, a: 0 } }
    doc.slots.push(slot)
  } else slot.color = { ...tint, a: 0 }
  const win = ensureWin(doc)
  const d = win.duration
  win.colorTracks = { ...(win.colorTracks ?? {}), 'fx-rays-slot': { slotId: 'fx-rays-slot', keys: [TC(0, 0, tint, 'step'), TC(d * 0.1, 0, tint), TC(d * 0.3, 0.7 * peak, tint), TC(d * 0.82, 0, tint), TC(d, 0, tint)] } }
  win.tracks = { ...win.tracks, 'fx-rays-bone': { boneId: 'fx-rays-bone', keys: [K(0, T()), K(d, T({ rotation: 34 }))] } }
  return `rays ×${peak.toFixed(1)}`
}

function addAnticipation(doc: SkeletonDoc, o: FxOptions): string {
  const peak = Math.max(0.2, Math.min(2, o.intensity ?? 1))
  const tint = o.tint ?? GOLD
  // shares the win-glow slot so glow theming stays consistent
  if (!doc.images.some((i) => i.id === 'fx-glow')) doc.images.push(fxGlowImage())
  const root = doc.bones[0]
  if (!doc.bones.some((b) => b.id === 'fx-glow-bone')) doc.bones.push({ id: 'fx-glow-bone', name: 'fxGlow', parentId: root.id, length: 0, setup: T() })
  let glow = doc.slots.find((s) => s.id === 'fx-glow-slot')
  if (!glow) {
    glow = { id: 'fx-glow-slot', name: 'fxGlow', boneId: 'fx-glow-bone', imageId: 'fx-glow', offset: T(), order: minOrder(doc) - 1, blend: 'additive', color: { ...tint, a: 0 } }
    doc.slots.push(glow)
  }
  glow.color = { ...tint, a: 0 }
  const b = mainBone(doc, null), s = b.setup
  const a = ensureAnim(doc, 'anticipation', 0.9)
  const d = a.duration
  // a nervous shimmy that grows — builds tension on a loop
  a.tracks = {
    ...a.tracks,
    [b.id]: {
      boneId: b.id,
      keys: [
        K(0, T({ ...s })),
        K(d * 0.25, T({ ...s, x: s.x + 3, scaleX: s.scaleX * 1.03, scaleY: s.scaleY * 1.03 })),
        K(d * 0.5, T({ ...s, x: s.x - 3, scaleX: s.scaleX * 1.05, scaleY: s.scaleY * 1.05 })),
        K(d * 0.75, T({ ...s, x: s.x + 2, scaleX: s.scaleX * 1.03, scaleY: s.scaleY * 1.03 })),
        K(d, T({ ...s })),
      ],
    },
  }
  a.colorTracks = { ...(a.colorTracks ?? {}), [glow.id]: { slotId: glow.id, keys: [TC(0, 0.35 * peak, tint), TC(d * 0.5, 0.85 * peak, tint), TC(d, 0.35 * peak, tint)] } }
  return 'anticipation build-up'
}

function addShockwave(doc: SkeletonDoc): string {
  if (!doc.images.some((i) => i.id === 'fx-ring')) doc.images.push(fxRingImage())
  const root = doc.bones[0]
  if (!doc.bones.some((b) => b.id === 'fx-ring-bone')) doc.bones.push({ id: 'fx-ring-bone', name: 'fxRing', parentId: root.id, length: 0, setup: T() })
  if (!doc.slots.some((s) => s.id === 'fx-ring-slot')) {
    doc.slots.push({ id: 'fx-ring-slot', name: 'fxRing', boneId: 'fx-ring-bone', imageId: 'fx-ring', offset: T(), order: maxOrder(doc) + 1, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } })
  }
  const win = ensureWin(doc)
  const d = win.duration
  // a ring that bursts out from the centre and fades
  win.tracks = { ...win.tracks, 'fx-ring-bone': { boneId: 'fx-ring-bone', keys: [K(0, T({ scaleX: 0.3, scaleY: 0.3 }), 'step'), K(d * 0.18, T({ scaleX: 0.3, scaleY: 0.3 }), 'easeOut'), K(d * 0.6, T({ scaleX: 2.2, scaleY: 2.2 }), 'easeOut'), K(d, T({ scaleX: 2.2, scaleY: 2.2 }))] } }
  win.colorTracks = { ...(win.colorTracks ?? {}), 'fx-ring-slot': { slotId: 'fx-ring-slot', keys: [C(0, 0, 'step'), C(d * 0.18, 0), C(d * 0.28, 0.9), C(d * 0.62, 0)] } }
  return 'shockwave'
}

function addHitFlash(doc: SkeletonDoc, o: FxOptions): string {
  const peak = Math.max(0.2, Math.min(1.5, o.intensity ?? 1))
  const b = mainBone(doc, null)
  // the symbol's main image slot — an additive white copy of it flashes on win
  const body = doc.slots.find((s) => s.boneId === b.id && s.imageId && !s.clip && !s.id.startsWith('fx-'))
  if (!body) throw new Error('Hit flash needs an image on the main symbol bone.')
  let flash = doc.slots.find((s) => s.id === 'fx-flash-slot')
  if (!flash) {
    flash = { id: 'fx-flash-slot', name: 'fxFlash', boneId: body.boneId, imageId: body.imageId, offset: { ...body.offset }, order: body.order + 0.1, blend: 'additive', color: { r: 1, g: 1, b: 1, a: 0 } }
    if (body.mesh) flash.mesh = structuredClone(body.mesh) // match a meshed body's shape
    doc.slots.push(flash)
  } else {
    flash.imageId = body.imageId // keep it tracking the current body image
    flash.boneId = body.boneId
    flash.offset = { ...body.offset }
    flash.mesh = body.mesh ? structuredClone(body.mesh) : undefined
  }
  const win = ensureWin(doc)
  const d = win.duration
  win.colorTracks = { ...(win.colorTracks ?? {}), 'fx-flash-slot': { slotId: 'fx-flash-slot', keys: [C(0, 0, 'step'), C(d * 0.04, 0), C(d * 0.16, peak), C(d * 0.4, 0)] } }
  return 'hit flash'
}

export type FxId = 'winGlow' | 'rays' | 'sparkleBurst' | 'shockwave' | 'shineSweep' | 'hitFlash' | 'pop' | 'anticipation' | 'coinShower' | 'pulseRing' | 'confetti' | 'lightStreak' | 'electric' | 'starBurst' | 'orbit'
export const FX_PACKS: { id: FxId; label: string; desc: string }[] = [
  { id: 'winGlow', label: '✨ Win glow', desc: 'A warm additive glow behind the symbol that flares on win' },
  { id: 'rays', label: '🔆 Light rays', desc: 'Radiating light rays behind the symbol that flare & rotate on win' },
  { id: 'sparkleBurst', label: '💫 Sparkle burst', desc: 'Sparkles that pop & twinkle in sequence on win' },
  { id: 'shockwave', label: '⭕ Shockwave', desc: 'A ring that bursts outward from the symbol on win' },
  { id: 'pulseRing', label: '🎯 Pulse rings', desc: 'Concentric rings that pulse outward in sequence on win' },
  { id: 'coinShower', label: '🪙 Coin shower', desc: 'Gold coins rain down past the symbol on win' },
  { id: 'confetti', label: '🎊 Confetti', desc: 'Colourful confetti bursts out and flutters down on win' },
  { id: 'shineSweep', label: '🌟 Shine sweep', desc: 'A highlight that sweeps across the symbol (clipped to its bounds)' },
  { id: 'hitFlash', label: '⚡ Hit flash', desc: 'A bright additive flash of the symbol at the moment it wins' },
  { id: 'pop', label: '🎉 Pop', desc: 'A squash-&-stretch scale pop on the main bone in the win clip' },
  { id: 'anticipation', label: '😬 Anticipation', desc: 'A nervous shimmy + building glow on the anticipation clip (near-win tension)' },
  { id: 'lightStreak', label: '💥 Payline streak', desc: 'The classic payline hit: a hot beam sweeps across the symbol, with an echo behind it' },
  { id: 'electric', label: '⚡ Electric arcs', desc: 'Lightning bolts crackle & strobe around the symbol on win' },
  { id: 'starBurst', label: '🌠 Star burst', desc: 'Big four-point stars shoot outward, spin and fade — showier than sparkles' },
  { id: 'orbit', label: '🪐 Orbiting sparkles', desc: 'Sparkles circle the symbol for the whole win clip (spins exactly 360°, loops clean)' },
]

/** Apply an FX pack to a copy of `doc`, returning the new doc + a short label + the clip it touched
 *  (win, or anticipation). Idempotent: re-applying re-keys rather than duplicating. */
export function applyFx(doc: SkeletonDoc, id: FxId, opts: FxOptions = {}): { doc: SkeletonDoc; added: string; animId: string } {
  if (!doc.bones.length) throw new Error('Add artwork or a bone before applying an effect.')
  const d = structuredClone(doc) as SkeletonDoc
  const added =
    id === 'winGlow' ? addWinGlow(d, opts)
    : id === 'rays' ? addRays(d, opts)
    : id === 'sparkleBurst' ? addSparkleBurst(d, opts)
    : id === 'shockwave' ? addShockwave(d)
    : id === 'shineSweep' ? addShineSweep(d)
    : id === 'hitFlash' ? addHitFlash(d, opts)
    : id === 'anticipation' ? addAnticipation(d, opts)
    : id === 'coinShower' ? addCoinShower(d, opts)
    : id === 'pulseRing' ? addPulseRing(d)
    : id === 'confetti' ? addConfetti(d, opts)
    : id === 'lightStreak' ? addLightStreak(d, opts)
    : id === 'electric' ? addElectric(d, opts)
    : id === 'starBurst' ? addStarBurst(d, opts)
    : id === 'orbit' ? addOrbit(d, opts)
    : addPop(d, opts)
  // Lowering a particle count removes entities globally, including keys in copied clips.
  const remaining = new Set([...d.bones, ...d.slots].map((item) => item.id))
  const removed = [...doc.bones, ...doc.slots].filter((item) => item.id.startsWith('fx-') && !remaining.has(item.id))
  for (const anim of d.animations) for (const item of removed) {
    delete anim.tracks[item.id]
    if (anim.colorTracks) delete anim.colorTracks[item.id]
  }
  const clip = id === 'anticipation' ? 'anticipation' : 'win'
  const anim = d.animations.find((a) => a.name === clip) ?? d.animations.find((a) => a.name === 'win')
  return { doc: d, added, animId: anim!.id }
}


export type FxRecipeId = 'softSparkle' | 'celebration' | 'powerUp'
export const FX_RECIPES: { id: FxRecipeId; label: string; desc: string; effects: { id: FxId; options?: FxOptions }[] }[] = [
  { id: 'softSparkle', label: '✨ Soft sparkle', desc: 'A gentle glow and five staggered twinkles. A subtle finish for icons and rewards.', effects: [
    { id: 'winGlow', options: { intensity: 0.65 } }, { id: 'sparkleBurst', options: { count: 5, intensity: 0.8 } },
  ] },
  { id: 'celebration', label: '🎊 Celebration', desc: 'Confetti, shooting stars and an expanding ring for a bigger reward moment.', effects: [
    { id: 'confetti', options: { count: 14 } }, { id: 'starBurst', options: { count: 5 } }, { id: 'shockwave' },
  ] },
  { id: 'powerUp', label: '🔆 Power up', desc: 'Rotating rays, orbiting sparkles and a sweeping beam for a magical charge.', effects: [
    { id: 'rays', options: { intensity: 0.85 } }, { id: 'orbit', options: { count: 4 } }, { id: 'lightStreak' },
  ] },
]

/** Compose the same editable effects as the individual tools; callers commit once for one Undo. */
export function applyFxRecipe(doc: SkeletonDoc, id: FxRecipeId, tint?: FxOptions['tint']) {
  const recipe = FX_RECIPES.find((r) => r.id === id)
  if (!recipe) throw new Error('Unknown effect combination.')
  let result = { doc, added: '', animId: '' }
  for (const effect of recipe.effects) result = applyFx(result.doc, effect.id, { ...effect.options, ...(tint ? { tint } : {}) })
  return { ...result, added: recipe.label }
}
