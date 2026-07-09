import type { Animation, Bone, Easing, SkeletonDoc, Slider, SliderProperty, SlotColor, TransformConstraint, TransformProp, Transform } from '../types'
import { IDENTITY_TRANSFORM } from '../types'
import {
  applyToPoint,
  clamp,
  decompose,
  invert,
  IDENTITY,
  lerp,
  lerpAngle,
  multiply,
  rotationOf,
  transformToMatrix,
  type Mat,
} from '../math'
import { samplePath, type PathSample } from './path'
import { solveFabrik, type Pt } from './ik'

/** Evaluate a CSS-style cubic-bezier easing y for a given progress x (0..1). */
export function cubicBezierEase(
  p: [number, number, number, number],
  x: number,
): number {
  const [x1, y1, x2, y2] = p
  const bx = (t: number) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3
  const by = (t: number) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3
  let lo = 0
  let hi = 1
  let t = x
  for (let i = 0; i < 24; i++) {
    const xt = bx(t)
    if (Math.abs(xt - x) < 1e-4) break
    if (xt < x) lo = t
    else hi = t
    t = (lo + hi) / 2
  }
  return by(t)
}

/** Remap a normalized time (0..1) through an easing curve. */
export function applyEasing(
  t: Easing | undefined,
  x: number,
  bezier?: [number, number, number, number],
): number {
  switch (t) {
    case 'easeIn':
      return x * x
    case 'easeOut':
      return 1 - (1 - x) * (1 - x)
    case 'easeInOut':
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
    case 'bezier':
      return cubicBezierEase(bezier ?? [0.42, 0, 0.58, 1], x)
    default:
      return x // linear (step is handled before interpolation)
  }
}

/** Sample a bone's local transform from an animation track at a given time. */
export function sampleTrack(
  anim: Animation,
  boneId: string,
  time: number,
  fallback: Transform,
): Transform {
  const track = anim.tracks[boneId]
  if (!track || track.keys.length === 0) return fallback

  const keys = track.keys
  if (time <= keys[0].time) return keys[0].value
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.value

  // find surrounding keys
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }

  if (lo.easing === 'step') return lo.value

  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  // the OUTGOING keyframe's easing shapes the segment after it
  const t = applyEasing(lo.easing, raw, lo.bezier)
  const hasShear = lo.value.shearX !== undefined || lo.value.shearY !== undefined || hi.value.shearX !== undefined || hi.value.shearY !== undefined
  return {
    x: lerp(lo.value.x, hi.value.x, t),
    y: lerp(lo.value.y, hi.value.y, t),
    rotation: lerpAngle(lo.value.rotation, hi.value.rotation, t),
    scaleX: lerp(lo.value.scaleX, hi.value.scaleX, t),
    scaleY: lerp(lo.value.scaleY, hi.value.scaleY, t),
    ...(hasShear ? {
      shearX: lerp(lo.value.shearX ?? 0, hi.value.shearX ?? 0, t),
      shearY: lerp(lo.value.shearY ?? 0, hi.value.shearY ?? 0, t),
    } : {}),
  }
}

export interface PoseInput {
  anim: Animation | null
  time: number
  weight: number
  additive?: boolean // add this anim's delta-from-setup instead of blending toward it
}

/**
 * Blend several weighted animation samples into one set of local transforms.
 * Non-additive inputs blend the result toward their pose by `weight` (crossfade);
 * additive inputs add their offset-from-setup scaled by `weight` (layering).
 */
export function resolveBlendedLocals(bones: Bone[], inputs: PoseInput[]): Map<string, Transform> {
  const result = new Map<string, Transform>()
  for (const b of bones) result.set(b.id, { ...b.setup })
  for (const input of inputs) {
    if (!input.anim || input.weight <= 0) continue
    const sampled = resolveLocals(bones, input.anim, input.time)
    const w = input.weight
    for (const b of bones) {
      const cur = result.get(b.id)!
      const s = sampled.get(b.id)!
      if (input.additive) {
        result.set(b.id, {
          x: cur.x + (s.x - b.setup.x) * w,
          y: cur.y + (s.y - b.setup.y) * w,
          rotation: cur.rotation + (s.rotation - b.setup.rotation) * w,
          scaleX: cur.scaleX + (s.scaleX - b.setup.scaleX) * w,
          scaleY: cur.scaleY + (s.scaleY - b.setup.scaleY) * w,
        })
      } else {
        result.set(b.id, {
          x: lerp(cur.x, s.x, w),
          y: lerp(cur.y, s.y, w),
          rotation: lerpAngle(cur.rotation, s.rotation, w),
          scaleX: lerp(cur.scaleX, s.scaleX, w),
          scaleY: lerp(cur.scaleY, s.scaleY, w),
        })
      }
    }
  }
  return result
}

/** Sample a slot's mesh vertices from its deform track at a given time. */
export function resolveDeform(
  anim: Animation | null,
  slotId: string,
  time: number,
  fallback: { x: number; y: number }[],
): { x: number; y: number }[] {
  const track = anim?.deformTracks?.[slotId]
  if (!track || track.keys.length === 0) return fallback
  const keys = track.keys
  if (time <= keys[0].time) return keys[0].vertices
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.vertices

  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }
  if (lo.easing === 'step') return lo.vertices
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  const t = applyEasing(lo.easing, raw, lo.bezier)
  const n = Math.min(lo.vertices.length, hi.vertices.length)
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < n; i++) {
    out.push({
      x: lerp(lo.vertices[i].x, hi.vertices[i].x, t),
      y: lerp(lo.vertices[i].y, hi.vertices[i].y, t),
    })
  }
  return out
}

/** The slot's keyed attachment (image id) at `time` — step/hold semantics: the last key at
 * or before `time` wins; before the first key (or with no track) the `fallback` is used. */
export function resolveAttachment(
  anim: Animation | null,
  slotId: string,
  time: number,
  fallback: string | null,
): string | null {
  const track = anim?.attachmentTracks?.[slotId]
  if (!track || track.keys.length === 0) return fallback
  const keys = track.keys
  if (time < keys[0].time) return fallback
  let img = keys[0].imageId
  for (const k of keys) {
    if (k.time <= time) img = k.imageId
    else break
  }
  return img
}

export const WHITE: SlotColor = { r: 1, g: 1, b: 1, a: 1 }

/** The slot's RGBA multiply tint at `time` — interpolating its colorTrack (with easing) if any,
 * else the slot's static `color`, else white. */
export function resolveColor(anim: Animation | null, slotId: string, time: number, base: SlotColor): SlotColor {
  const keys = anim?.colorTracks?.[slotId]?.keys
  if (!keys || !keys.length) return base
  if (time <= keys[0].time) return keys[0]
  if (time >= keys[keys.length - 1].time) return keys[keys.length - 1]
  let i = 0
  while (i < keys.length - 1 && keys[i + 1].time <= time) i++
  const a = keys[i], b = keys[i + 1]
  if (a.easing === 'step') return a // hold until the next key (blinks / hard flashes)
  const span = b.time - a.time || 1
  const t = applyEasing(a.easing, (time - a.time) / span, a.bezier)
  return { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t), a: lerp(a.a, b.a, t) }
}

/** The slot's "tint black" (dark) colour at `time` from its darkColorTrack, else `base`
 *  (the slot's static darkColor, or undefined when the slot has no dark tint at all). */
export function resolveDarkColor(anim: Animation | null, slotId: string, time: number, base: SlotColor | undefined): SlotColor | undefined {
  const keys = anim?.darkColorTracks?.[slotId]?.keys
  if (!keys || !keys.length) return base
  if (time <= keys[0].time) return keys[0]
  if (time >= keys[keys.length - 1].time) return keys[keys.length - 1]
  let i = 0
  while (i < keys.length - 1 && keys[i + 1].time <= time) i++
  const a = keys[i], b = keys[i + 1]
  if (a.easing === 'step') return a // hold until the next key
  const span = b.time - a.time || 1
  const t = applyEasing(a.easing, (time - a.time) / span, a.bezier)
  return { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t), a: lerp(a.a, b.a, t) }
}

/** The image a slot shows under a skin (override wins), plus the skin's per-slot placement
 * override when it carries one (imported Spine skins position each attachment per skin). */
export function resolveSkinLayer(
  doc: SkeletonDoc,
  skinId: string | null,
  slot: import('../types').Slot,
): { imageId: string | null; offset?: Transform } {
  if (skinId) {
    const skin = doc.skins?.find((sk) => sk.id === skinId)
    if (skin && Object.prototype.hasOwnProperty.call(skin.attachments, slot.id)) {
      const offset = skin.offsets?.[slot.id]
      return { imageId: skin.attachments[slot.id], ...(offset ? { offset } : {}) }
    }
  }
  return { imageId: slot.imageId }
}

/** Like {@link resolveAttachment} but returns the image(s) to draw with alpha — usually one
 * layer, or two during a key's `fade` window (a crossfade from the previous image). */
export function resolveAttachmentLayers(
  anim: Animation | null,
  slotId: string,
  time: number,
  fallback: string | null,
): { imageId: string; alpha: number; offset?: Transform }[] {
  const one = (id: string | null, offset?: Transform) => (id ? [{ imageId: id, alpha: 1, ...(offset ? { offset } : {}) }] : [])
  const track = anim?.attachmentTracks?.[slotId]
  if (!track || track.keys.length === 0) return one(fallback)
  const keys = track.keys
  if (time < keys[0].time) return one(fallback)
  let i = 0
  for (let k = 0; k < keys.length; k++) {
    if (keys[k].time <= time) i = k
    else break
  }
  const cur = keys[i]
  const fade = cur.fade ?? 0
  if (fade > 0 && time < cur.time + fade) {
    const prev = i > 0 ? keys[i - 1] : null
    const prevId = prev ? prev.imageId : fallback
    const f = (time - cur.time) / fade
    const out: { imageId: string; alpha: number; offset?: Transform }[] = []
    if (prevId) out.push({ imageId: prevId, alpha: 1 - f, ...(prev?.offset ? { offset: prev.offset } : {}) })
    if (cur.imageId) out.push({ imageId: cur.imageId, alpha: f, ...(cur.offset ? { offset: cur.offset } : {}) })
    return out
  }
  return one(cur.imageId, cur.offset)
}

/** Resolve the draw order (back-to-front) of `slots` at `time` for an animation. Without a
 * draw-order track (or before the first key) slots fall back to their setup `order`. Step-held:
 * the order from the last key at/before `time` wins. Slots missing from a key (e.g. added after
 * it was made) are appended in their setup order so nothing ever disappears. */
export function orderedSlots<T extends { id: string; order: number }>(
  slots: T[],
  anim: Animation | null,
  time: number,
): T[] {
  const base = [...slots].sort((a, b) => a.order - b.order)
  const keys = anim?.drawOrderTrack?.keys
  if (!keys || keys.length === 0 || time < keys[0].time) return base
  let key = keys[0]
  for (const k of keys) {
    if (k.time <= time) key = k
    else break
  }
  const rank = new Map(key.order.map((id, i) => [id, i]))
  // keyed slots first (in keyed order), then any un-keyed slots in setup order after them
  return base.slice().sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : key.order.length + base.indexOf(a)
    const rb = rank.has(b.id) ? rank.get(b.id)! : key.order.length + base.indexOf(b)
    return ra - rb
  })
}

/** The mesh a slot uses to draw a given image: its setup image (`imageId`) uses `mesh`; other
 * (swap) images use `meshes[imageId]`. Returns undefined when that image draws as a flat region. */
export function meshForImage(
  slot: { imageId: string | null; mesh?: import('../types').Mesh; meshes?: Record<string, import('../types').Mesh> } | undefined,
  imageId: string | null | undefined,
): import('../types').Mesh | undefined {
  if (!slot) return undefined
  if (imageId && slot.meshes && slot.meshes[imageId]) return slot.meshes[imageId]
  if (imageId == null || imageId === slot.imageId) return slot.mesh
  return undefined
}

/** Deform-track key for a slot's mesh: the setup mesh keys by slotId (back-compat); a swap-image
 * mesh keys by `${slotId}@${imageId}` so each attachment has its own deform timeline. */
export function deformTrackKey(slot: { id: string; imageId: string | null }, imageId: string | null | undefined): string {
  return imageId && imageId !== slot.imageId ? `${slot.id}@${imageId}` : slot.id
}

/** Resolve the mesh a slot should DRAW with for `imageId`, and the slot that owns that geometry.
 * For a normal meshed slot that's itself; for a LINKED mesh (`mesh.source`) it's the source slot's
 * geometry (so deform/skin is read from the source) while the caller still draws with THIS slot's
 * image. Returns null when the slot/image has no usable mesh (incl. a dangling/circular link). */
export function meshGeometry(
  doc: SkeletonDoc,
  slot: import('../types').Slot,
  imageId?: string | null,
): { mesh: import('../types').Mesh; slot: import('../types').Slot } | null {
  const mesh = meshForImage(slot, imageId === undefined ? slot.imageId : imageId)
  const src = mesh?.source
  if (src) {
    const ss = doc.slots.find((s) => s.id === src)
    if (!ss?.mesh || ss.mesh.source) return null // require a real (non-linked) source mesh
    return { mesh: ss.mesh, slot: ss }
  }
  return mesh ? { mesh, slot } : null
}

// ---- sliders (apply a frame of another animation as a constraint) ----
const sliderBoneValue = (t: Transform, p: SliderProperty): number =>
  p === 'x' ? t.x : p === 'y' ? t.y : p === 'scaleX' ? t.scaleX : p === 'scaleY' ? t.scaleY : t.rotation

/** Sample a slider's keyed frame scalar from a main animation's slider track. */
function sampleSliderTrack(anim: Animation, sliderId: string, time: number): number | null {
  const track = anim.sliderTracks?.[sliderId]
  if (!track || track.keys.length === 0) return null
  const keys = track.keys
  if (time <= keys[0].time) return keys[0].frame
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.frame
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }
  if (lo.easing === 'step') return lo.frame
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  return lerp(lo.frame, hi.frame, applyEasing(lo.easing, raw, lo.bezier))
}

/** Resolve a single slider's effective frame: keyed track > bone-driven > manual `frame`. */
export function resolveSliderFrame(
  doc: SkeletonDoc,
  slider: Slider,
  anim: Animation | null,
  time: number,
  baseLocals: Map<string, Transform>,
): number {
  if (anim) {
    const keyed = sampleSliderTrack(anim, slider.id, time)
    if (keyed != null) return keyed
  }
  if (slider.boneId && slider.property) {
    const local = baseLocals.get(slider.boneId)
    if (local) {
      const dur = doc.animations.find((a) => a.id === slider.animationId)?.duration ?? 0
      const inMin = slider.inMin ?? 0
      const inMax = slider.inMax ?? 360
      const u = inMax === inMin ? 0 : (sliderBoneValue(local, slider.property) - inMin) / (inMax - inMin)
      return Math.max(0, Math.min(1, u)) * dur
    }
  }
  return slider.frame
}

/** Resolve every slider's effective frame (Map sliderId -> frame). */
export function resolveSliderFrames(
  doc: SkeletonDoc,
  anim: Animation | null,
  time: number,
  baseLocals?: Map<string, Transform>,
): Map<string, number> {
  const out = new Map<string, number>()
  const sliders = doc.sliders
  if (!sliders || !sliders.length) return out
  const locals = baseLocals ?? resolveLocals(doc.bones, anim, time)
  for (const sl of sliders) out.set(sl.id, resolveSliderFrame(doc, sl, anim, time, locals))
  return out
}

/** Blend each slider's animation pose (its keyed bones) into `locals` by the slider's mix. */
export function applySlidersToLocals(
  doc: SkeletonDoc,
  anim: Animation | null,
  time: number,
  locals: Map<string, Transform>,
): Map<string, Transform> {
  const sliders = doc.sliders
  if (!sliders || !sliders.length) return locals
  const frames = resolveSliderFrames(doc, anim, time, locals)
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  let changed = false
  const out = new Map(locals)
  for (const sl of sliders) {
    if (sl.mix <= 0) continue
    const sAnim = doc.animations.find((a) => a.id === sl.animationId)
    if (!sAnim) continue
    const frame = frames.get(sl.id) ?? sl.frame
    for (const boneId of Object.keys(sAnim.tracks)) {
      const bone = byId.get(boneId)
      if (!bone) continue
      const s = sampleTrack(sAnim, boneId, frame, bone.setup)
      const cur = out.get(boneId) ?? bone.setup
      out.set(boneId, {
        x: lerp(cur.x, s.x, sl.mix),
        y: lerp(cur.y, s.y, sl.mix),
        rotation: lerpAngle(cur.rotation, s.rotation, sl.mix),
        scaleX: lerp(cur.scaleX, s.scaleX, sl.mix),
        scaleY: lerp(cur.scaleY, s.scaleY, sl.mix),
      })
      changed = true
    }
  }
  return changed ? out : locals
}

/** Resolve a slot's deformed vertices including any deform/blend-shape sliders. */
export function resolveDeformPosed(
  doc: SkeletonDoc,
  anim: Animation | null,
  slotId: string,
  time: number,
  fallback: { x: number; y: number }[],
): { x: number; y: number }[] {
  let verts = resolveDeform(anim, slotId, time, fallback)
  const sliders = doc.sliders
  if (!sliders || !sliders.length) return verts
  const frames = resolveSliderFrames(doc, anim, time)
  for (const sl of sliders) {
    if (sl.mix <= 0) continue
    const sAnim = doc.animations.find((a) => a.id === sl.animationId)
    if (!sAnim?.deformTracks?.[slotId]) continue
    const sv = resolveDeform(sAnim, slotId, frames.get(sl.id) ?? sl.frame, verts)
    verts = verts.map((v, i) => (sv[i] ? { x: lerp(v.x, sv[i].x, sl.mix), y: lerp(v.y, sv[i].y, sl.mix) } : v))
  }
  return verts
}

// ---- transform constraints (map a source bone's properties onto a target's) ----
const tfProp = (t: Transform, p: TransformProp): number =>
  p === 'x' ? t.x : p === 'y' ? t.y : p === 'scaleX' ? t.scaleX : p === 'scaleY' ? t.scaleY : p === 'shearX' ? (t.shearX ?? 0) : p === 'shearY' ? (t.shearY ?? 0) : t.rotation
const setTfProp = (t: Transform, p: TransformProp, v: number): Transform =>
  p === 'x' ? { ...t, x: v } : p === 'y' ? { ...t, y: v } : p === 'scaleX' ? { ...t, scaleX: v } : p === 'scaleY' ? { ...t, scaleY: v } : p === 'shearX' ? { ...t, shearX: v } : p === 'shearY' ? { ...t, shearY: v } : { ...t, rotation: v }

/** Read a transform property of a bone in world space (from its world matrix). */
const worldProp = (w: Mat, local: Transform, p: TransformProp): number => {
  switch (p) {
    case 'x': return w[4]
    case 'y': return w[5]
    case 'rotation': return rotationOf(w)
    case 'scaleX': return Math.hypot(w[0], w[1])
    case 'scaleY': {
      const sx = Math.hypot(w[0], w[1])
      return sx === 0 ? 0 : (w[0] * w[3] - w[1] * w[2]) / sx
    }
    default: return tfProp(local, p) // shear: fall back to the local field
  }
}

/** Resolve a transform constraint's effective mix: keyed track > constraint.mix. */
export function resolveTransformMix(anim: Animation | null, con: TransformConstraint, time: number): number {
  const track = anim?.transformTracks?.[con.id]
  if (!track || track.keys.length === 0) return con.mix
  const keys = track.keys
  if (time <= keys[0].time) return keys[0].mix
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.mix
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }
  if (lo.easing === 'step') return lo.mix
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  return lerp(lo.mix, hi.mix, applyEasing(lo.easing, raw, lo.bezier))
}

/** Apply every transform constraint to `locals` — property→property mapping with
 *  local/world space (per source & target), additive and clamp options, and shear.
 *  `world` are the matrices computed from the pre-constraint locals. */
export function applyTransformConstraints(
  doc: SkeletonDoc,
  anim: Animation | null,
  time: number,
  locals: Map<string, Transform>,
  world: Map<string, Mat>,
): Map<string, Transform> {
  const cons = doc.transformConstraints
  if (!cons || !cons.length) return locals
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const out = new Map(locals)
  let changed = false
  for (const con of cons) {
    const mix = resolveTransformMix(anim, con, time)
    // NEGATIVE mixes are valid (inverse-follow, e.g. a head that counter-rotates) — only 0 is a no-op
    if (mix === 0 || !con.mappings.length) continue
    const srcLocal = out.get(con.sourceId)
    const tgtLocal = out.get(con.targetId)
    if (!srcLocal || !tgtLocal) continue
    const sourceWorld = con.sourceLocal === false
    const targetWorld = con.targetLocal === false
    const additive = con.additive === true
    const sw = world.get(con.sourceId)

    // read each source property (local or world)
    const readSource = (p: TransformProp) => (sourceWorld && sw ? worldProp(sw, srcLocal, p) : tfProp(srcLocal, p))

    // working target props: local transform, or the target's world transform decomposed
    const tgtBone = byId.get(con.targetId)
    const parentW = tgtBone?.parentId ? world.get(tgtBone.parentId) ?? IDENTITY : IDENTITY
    const tw = world.get(con.targetId)
    let work: Transform = targetWorld && tw ? decompose(tw) : { ...tgtLocal }

    for (const m of con.mappings) {
      if (targetWorld && (m.to === 'shearX' || m.to === 'shearY')) continue // shear has no world form
      const sv = readSource(m.from)
      const u = m.inMax === m.inMin ? 0 : (sv - m.inMin) / (m.inMax - m.inMin)
      let mapped = m.outMin + (m.outMax - m.outMin) * u
      if (con.clamp) mapped = clamp(mapped, Math.min(m.outMin, m.outMax), Math.max(m.outMin, m.outMax))
      const cur = tfProp(work, m.to)
      const next = additive
        ? cur + mapped * mix
        : m.to === 'rotation'
          ? lerpAngle(cur, mapped, mix)
          : lerp(cur, mapped, mix)
      work = setTfProp(work, m.to, next)
    }

    if (targetWorld && tw) {
      // recompose the modified world transform and convert back to local
      const newLocal = decompose(multiply(invert(parentW), transformToMatrix(work)))
      out.set(con.targetId, { ...tgtLocal, ...newLocal })
    } else {
      out.set(con.targetId, work)
    }
    changed = true
  }
  return changed ? out : locals
}

/** Sample a path constraint's animated `position` scalar. */
export function resolveConstraintPosition(
  anim: Animation | null,
  constraintId: string,
  time: number,
  fallback: number,
): number {
  const track = anim?.constraintTracks?.[constraintId]
  if (!track || track.keys.length === 0) return fallback
  const keys = track.keys
  if (time <= keys[0].time) return keys[0].position
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.position
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }
  if (lo.easing === 'step') return lo.position
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  const t = applyEasing(lo.easing, raw, lo.bezier)
  return lerp(lo.position, hi.position, t)
}

/** Sample an animated IK target position; falls back to the constraint's own (x,y). */
export function resolveIkTarget(
  anim: Animation | null,
  ikId: string,
  time: number,
  fx: number,
  fy: number,
): { x: number; y: number } {
  const keys = anim?.ikTracks?.[ikId]?.keys
  if (!keys || keys.length === 0) return { x: fx, y: fy }
  if (time <= keys[0].time) return { x: keys[0].x, y: keys[0].y }
  const last = keys[keys.length - 1]
  if (time >= last.time) return { x: last.x, y: last.y }
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) {
      lo = keys[i]
      hi = keys[i + 1]
      break
    }
  }
  if (lo.easing === 'step') return { x: lo.x, y: lo.y }
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  const t = applyEasing(lo.easing, raw)
  return { x: lerp(lo.x, hi.x, t), y: lerp(lo.y, hi.y, t) }
}

/** Resolve an IK constraint's mix (influence, 0..1) at `time` from its mix track, else the setup mix. */
export function resolveIkMix(anim: Animation | null, ikId: string, time: number, setupMix: number): number {
  const keys = anim?.ikMixTracks?.[ikId]?.keys
  if (!keys || keys.length === 0) return setupMix
  if (time <= keys[0].time) return keys[0].mix
  const last = keys[keys.length - 1]
  if (time >= last.time) return last.mix
  let lo = keys[0]
  let hi = last
  for (let i = 0; i < keys.length - 1; i++) {
    if (time >= keys[i].time && time <= keys[i + 1].time) { lo = keys[i]; hi = keys[i + 1]; break }
  }
  if (lo.easing === 'step') return lo.mix
  const span = hi.time - lo.time
  const raw = span <= 0 ? 0 : (time - lo.time) / span
  return lerp(lo.mix, hi.mix, applyEasing(lo.easing, raw))
}

const RAD2DEG = 180 / Math.PI
const DEG2RAD = Math.PI / 180

type Pass = { curLocals: Map<string, Transform>; world: Map<string, Mat> }

/** Transform-constraint pass (maps one bone's properties onto another's). */
function applyTransformPass(doc: SkeletonDoc, anim: Animation | null, time: number, curLocals: Map<string, Transform>, world: Map<string, Mat>): Pass {
  const tc = applyTransformConstraints(doc, anim, time, curLocals, world)
  if (tc !== curLocals) return { curLocals: tc, world: computeWorldMatrices(doc.bones, tc) }
  return { curLocals, world }
}

/** A path's control points in WORLD space — each point may bind to its own bone (skinned
 *  paths from Spine imports deform as those bones move). */
export function pathWorldPoints(path: { boneId: string; points: { x: number; y: number; boneId?: string }[] }, world: Map<string, Mat>): { x: number; y: number }[] | null {
  const out: { x: number; y: number }[] = []
  for (const p of path.points) {
    const m = world.get(p.boneId ?? path.boneId)
    if (!m) return null
    const [x, y] = applyToPoint(m, p.x, p.y)
    out.push({ x, y })
  }
  return out
}

/** Path-constraint pass (snaps each constrained bone onto its path). Applies SEQUENTIALLY:
 *  chained beads are each other's children, so every constraint must convert its world target
 *  through the parent world left by the previous one. */
function applyPathPass(doc: SkeletonDoc, anim: Animation | null, time: number, curLocals: Map<string, Transform>, world: Map<string, Mat>): Pass {
  const cons = doc.pathConstraints
  if (!cons || !cons.length) return { curLocals, world }
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  let locals = curLocals
  let w = world
  let changed = false
  for (const con of cons) {
    const path = doc.paths?.find((p) => p.id === con.pathId)
    const bone = byId.get(con.boneId)
    if (!path || !bone || path.points.length < 2) continue
    // sample in WORLD space so per-point bone bindings (and the path bone's own pose) apply
    const pts = pathWorldPoints(path, w)
    if (!pts) continue
    const pos = resolveConstraintPosition(anim, con.id, time, con.position)
    const s = samplePath(pts, pos)
    const local = locals.get(bone.id) ?? IDENTITY_TRANSFORM
    // bead-chain: aim at (and optionally stretch to) the NEXT bead instead of the tangent
    let next: PathSample | null = null
    if (con.spanToNext !== undefined) next = samplePath(pts, pos + (con.spanToNext - con.position))
    let angleDeg: number
    if (con.rotateToTangent) {
      angleDeg =
        next && (Math.abs(next.x - s.x) > 1e-6 || Math.abs(next.y - s.y) > 1e-6)
          ? Math.atan2(next.y - s.y, next.x - s.x) * RAD2DEG
          : s.angle * RAD2DEG
    } else {
      angleDeg = Math.atan2(w.get(bone.id)![1], w.get(bone.id)![0]) * RAD2DEG
    }
    let scaleX = local.scaleX
    if (con.scaleToGap && next && bone.length > 1e-3) {
      scaleX = Math.hypot(next.x - s.x, next.y - s.y) / bone.length || local.scaleX
    }
    const targetWorld = transformToMatrix({ x: s.x, y: s.y, rotation: angleDeg, scaleX, scaleY: local.scaleY })
    const parentWorld = bone.parentId ? w.get(bone.parentId)! : transformToMatrix(IDENTITY_TRANSFORM)
    const newLocal = decompose(multiply(invert(parentWorld), targetWorld))
    const next2 = new Map(locals)
    next2.set(bone.id, { ...local, ...newLocal })
    locals = next2
    w = computeWorldMatrices(doc.bones, locals)
    changed = true
  }
  return changed ? { curLocals: locals, world: w } : { curLocals, world }
}

/** IK pass (skipped when this clip turns IK off). Constraints apply SEQUENTIALLY: each one
 *  solves against the world pose left by the previous, so dependent constraints (e.g. a foot
 *  aim after its leg's reach) see the already-IK'd chain — like Spine's ordered update cache. */
function applyIkPass(doc: SkeletonDoc, anim: Animation | null, time: number, curLocals: Map<string, Transform>, world: Map<string, Mat>): Pass {
  const iks = doc.ikConstraints
  if (!iks || !iks.length || anim?.ikEnabled === false) return { curLocals, world }
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const childCount = new Map<string, number>()
  for (const b of doc.bones) if (b.parentId) childCount.set(b.parentId, (childCount.get(b.parentId) ?? 0) + 1)
  let locals = curLocals
  let w = world
  let changed = false
  for (const con of iks) {
    const target = resolveIkTarget(anim, con.id, time, con.x, con.y)
    const mix = resolveIkMix(anim, con.id, time, con.mix ?? 1)
    if (mix <= 1e-3) continue // no IK influence at this time — leave the FK pose
    const next = new Map(locals)
    if (solveIkInto(byId, childCount, w, locals, next, { ...con, ...target, mix })) {
      changed = true
      locals = next
      w = computeWorldMatrices(doc.bones, locals)
    }
  }
  return changed ? { curLocals: locals, world: w } : { curLocals, world }
}

const DEFAULT_CONSTRAINT_ORDER = ['transform', 'path', 'ik'] as const

/**
 * Full world-matrix solve for a frame: forward kinematics, then the constraint passes applied in
 * the document's `constraintOrder` (default transform → path → IK), then spring overrides.
 */
export function poseWorld(doc: SkeletonDoc, anim: Animation | null, time: number, springOverride?: Map<string, number> | null, layers?: PreviewLayer[]): Map<string, Mat> {
  let curLocals = resolveLocals(doc.bones, anim, time, layers)
  // ---- sliders: blend in a frame of another animation, before the constraint passes ----
  curLocals = applySlidersToLocals(doc, anim, time, curLocals)
  let world = computeWorldMatrices(doc.bones, curLocals)

  const order = doc.constraintOrder ?? DEFAULT_CONSTRAINT_ORDER
  for (const g of order) {
    const pass = g === 'transform' ? applyTransformPass(doc, anim, time, curLocals, world)
      : g === 'path' ? applyPathPass(doc, anim, time, curLocals, world)
      : g === 'ik' ? applyIkPass(doc, anim, time, curLocals, world)
      : null
    if (pass) { curLocals = pass.curLocals; world = pass.world }
  }

  // autosway: apply spring-bone rotation overrides on TOP of the fully-constrained pose
  // (so springs add secondary motion even to IK/constraint-driven bones), then recompute.
  if (springOverride && springOverride.size) {
    const finalLocals = new Map(curLocals)
    let touched = false
    for (const [id, rot] of springOverride) {
      const l = finalLocals.get(id)
      if (l) { finalLocals.set(id, { ...l, rotation: rot }); touched = true }
    }
    if (touched) world = computeWorldMatrices(doc.bones, finalLocals)
  }

  return world
}

/** Each bone's LOCAL transform AFTER all constraints (sliders → transform → path → IK) —
 *  i.e. the pose you actually see. Derived by pulling each posed world matrix back into its
 *  parent's space. Used to bake constraint/physics output into explicit keyframes. */
export function constrainedLocals(doc: SkeletonDoc, anim: Animation | null, time: number): Map<string, Transform> {
  const world = poseWorld(doc, anim, time)
  const base = resolveLocals(doc.bones, anim, time)
  const out = new Map<string, Transform>()
  for (const b of doc.bones) {
    const bw = world.get(b.id)
    if (!bw) continue
    const pw = b.parentId ? world.get(b.parentId)! : transformToMatrix(IDENTITY_TRANSFORM)
    const local = decompose(multiply(invert(pw), bw))
    out.set(b.id, { ...(base.get(b.id) ?? b.setup), ...local })
  }
  return out
}

/** Solve one IK constraint: rotate the chain ending at con.boneId so its tip reaches
 * (con.x, con.y). Writes new local rotations into `newLocals`. Returns true if applied. */
function solveIkInto(
  byId: Map<string, Bone>,
  childCount: Map<string, number>,
  world: Map<string, Mat>,
  curLocals: Map<string, Transform>,
  newLocals: Map<string, Transform>,
  con: { boneId: string; x: number; y: number; chain?: number; flip?: boolean; stretch?: boolean; volumePreserve?: boolean; mix?: number; softness?: number },
): boolean {
  const mix = con.mix ?? 1
  const eff = byId.get(con.boneId)
  if (!eff) return false
  // an EXPLICIT chain length (imports, or a user-set count) walks exactly that many bones even
  // across hierarchy branches — Spine constraints declare their chain outright. Without one,
  // auto-build the chain but stop at branches so we don't grab unrelated limbs.
  const explicit = !!con.chain && con.chain > 0
  const maxChain = explicit ? con.chain! : 8
  const chain: Bone[] = [eff]
  let cur = eff
  while (
    cur.parentId &&
    cur.parentId !== 'root' &&
    (explicit || (childCount.get(cur.parentId) ?? 0) === 1) &&
    chain.length < maxChain
  ) {
    const par = byId.get(cur.parentId)
    if (!par) break
    chain.unshift(par)
    cur = par
  }
  const m = chain.length
  const joints: Pt[] = []
  for (const bone of chain) {
    const w = world.get(bone.id)
    if (!w) return false
    joints.push({ x: w[4], y: w[5] })
  }
  // if the end bone has a real length, its TIP is the effector; otherwise (length-0
  // bones from imports/AI rigs) the last bone's ORIGIN is the effector point
  const lastW = world.get(chain[m - 1].id)!
  const useTip = chain[m - 1].length > 1e-3
  if (useTip) {
    const [tipx, tipy] = applyToPoint(lastW, chain[m - 1].length, 0)
    joints.push({ x: tipx, y: tipy })
  }
  const segs = joints.length - 1 // bones whose rotation IK will set
  if (segs < 1) return false

  const lengths: number[] = []
  for (let i = 0; i < segs; i++) {
    lengths.push(Math.hypot(joints[i + 1].x - joints[i].x, joints[i + 1].y - joints[i].y))
  }
  if (lengths.some((l) => l < 1e-3)) return false

  const phi: number[] = []
  for (let i = 0; i < segs; i++) {
    const w = world.get(chain[i].id)!
    phi.push(
      Math.atan2(joints[i + 1].y - joints[i].y, joints[i + 1].x - joints[i].x) -
        Math.atan2(w[1], w[0]),
    )
  }

  // softness: ease the reach so the chain approaches full extension smoothly instead of snapping
  // straight. Uses Spine's IK-softness easing curve — the effective reach is smoothed across the
  // band [total-softness, total+softness] — generalised to this N-bone chain via the total length.
  let tgx = con.x, tgy = con.y
  const softness = con.softness ?? 0
  if (softness > 0) {
    const total = lengths.reduce((a, b) => a + b, 0)
    const bx = joints[0].x, by = joints[0].y
    const dx = con.x - bx, dy = con.y - by
    const td = Math.hypot(dx, dy)
    const sd = td - total + softness
    if (sd > 0 && td > 1e-6) {
      const p = Math.min(1, sd / (2 * softness)) - 1
      const eff = Math.max(0, Math.min(total - softness * p * p, td))
      tgx = bx + (dx / td) * eff
      tgy = by + (dy / td) * eff
    }
  }
  let solved = solveFabrik(joints, lengths, tgx, tgy)

  // 2-segment chains: replace FABRIK's approximation with the EXACT two-circle solution —
  // near full extension FABRIK under-bends the knee/elbow noticeably (matches Spine's apply2)
  if (segs === 2) {
    const bx = joints[0].x, by = joints[0].y
    let dx = tgx - bx, dy = tgy - by
    let d = Math.hypot(dx, dy)
    if (d < 1e-6) { dx = 1e-6; dy = 0; d = 1e-6 }
    const L1 = lengths[0], L2 = lengths[1]
    const dc = Math.max(Math.abs(L1 - L2) + 1e-6, Math.min(L1 + L2 - 1e-6, d))
    const ux = dx / d, uy = dy / d
    const a = (L1 * L1 - L2 * L2 + dc * dc) / (2 * dc)
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a))
    const s = con.flip ? -1 : 1
    const tipOnTarget = d >= Math.abs(L1 - L2) && d <= L1 + L2
    solved = [
      { x: bx, y: by },
      { x: bx + ux * a - uy * h * s, y: by + uy * a + ux * h * s },
      tipOnTarget ? { x: tgx, y: tgy } : { x: bx + ux * dc, y: by + uy * dc },
    ]
  }

  // bend-direction flip: reflect interior joints across the base→effector line
  if (segs >= 2) {
    const desired = con.flip ? -1 : 1
    const bx = solved[0].x,
      by = solved[0].y
    const lx = solved[segs].x - bx,
      ly = solved[segs].y - by
    const lenSq = lx * lx + ly * ly || 1e-6
    for (let i = 1; i < segs; i++) {
      const cx = solved[i].x - bx
      const cy = solved[i].y - by
      const crossv = lx * cy - ly * cx
      if (Math.sign(crossv) === -desired && Math.abs(crossv) > 1) {
        const t = (cx * lx + cy * ly) / lenSq
        const px = bx + t * lx
        const py = by + t * ly
        solved[i].x = 2 * px - solved[i].x
        solved[i].y = 2 * py - solved[i].y
      }
    }
  }

  const topParent = chain[0].parentId ? world.get(chain[0].parentId) : null
  let parentWorldRot = topParent ? Math.atan2(topParent[1], topParent[0]) : 0
  for (let i = 0; i < segs; i++) {
    const segAng = Math.atan2(solved[i + 1].y - solved[i].y, solved[i + 1].x - solved[i].x)
    const worldRot = segAng - phi[i]
    const ikLocal = (worldRot - parentWorldRot) * RAD2DEG
    const c = curLocals.get(chain[i].id) ?? chain[i].setup
    // blend the IK local rotation with the FK (pre-IK) rotation by `mix`; children build on the
    // BLENDED parent world rotation so a partial mix stays kinematically consistent.
    const localRot = mix >= 0.999 ? ikLocal : lerpAngle(c.rotation, ikLocal, mix)
    newLocals.set(chain[i].id, { ...c, rotation: localRot })
    parentWorldRot += localRot * DEG2RAD
  }

  // ---- stretch: when the target is beyond reach, elongate the chain to reach it. Scaling the
  // chain TOP bone's scaleX by f=D/L makes every descendant inherit world scaleX=f (no compounding),
  // so total length = f·L = D. volumePreserve shrinks scaleY by 1/f for a squash-&-stretch look. ----
  if (con.stretch) {
    const base = joints[0]
    const L = lengths.reduce((a, b) => a + b, 0)
    const D = Math.hypot(con.x - base.x, con.y - base.y)
    if (D > L && L > 1e-3) {
      // fade the stretch factor toward 1 by `mix` so a partial IK blend stretches proportionally
      const f = 1 + (D / L - 1) * mix
      const top = chain[0]
      const ik = newLocals.get(top.id) ?? curLocals.get(top.id) ?? top.setup // has the IK rotation
      const setupLike = curLocals.get(top.id) ?? top.setup // un-stretched scale to multiply from
      newLocals.set(top.id, {
        ...ik,
        scaleX: setupLike.scaleX * f,
        scaleY: con.volumePreserve ? setupLike.scaleY / f : ik.scaleY,
      })
    }
  }
  return true
}

/**
 * Resolve each bone's local transform for the current frame.
 * In setup mode (anim = null) the setup pose is used. Otherwise animated
 * bones are sampled from the active animation, others fall back to setup.
 */
/** An overlay animation layered on top of the base pose (editor multi-track preview). Each layer
 *  overrides ONLY the bones it has tracks for (implicit masking), blended by `alpha`. */
export interface PreviewLayer { anim: Animation; alpha: number }

export function resolveLocals(
  bones: Bone[],
  anim: Animation | null,
  time: number,
  layers?: PreviewLayer[],
): Map<string, Transform> {
  const locals = new Map<string, Transform>()
  // root travel: ramp the clip's total offset linearly across the duration
  const rm = anim?.rootMotion
  const f = rm && anim!.duration > 0 ? time / anim!.duration : 0
  for (const b of bones) {
    let local = anim ? sampleTrack(anim, b.id, time, b.setup) : b.setup
    if (rm && b.parentId === null) {
      local = { ...local, x: local.x + rm.x * f, y: local.y + rm.y * f }
    }
    locals.set(b.id, local)
  }
  // overlay layers: blend each layer's keyed bones onto the base by alpha (higher track wins,
  // Spine-style). A layer only touches bones it actually keyframes, so e.g. an "aim" clip over a
  // "run" clip aims the arms while the legs keep running.
  if (layers && layers.length) {
    for (const layer of layers) {
      const a = Math.min(1, Math.max(0, layer.alpha))
      if (a <= 0) continue
      for (const b of bones) {
        const track = layer.anim.tracks[b.id]
        if (!track || !track.keys.length) continue
        const cur = locals.get(b.id)!
        const lv = sampleTrack(layer.anim, b.id, time, cur)
        locals.set(b.id, {
          ...cur,
          x: lerp(cur.x, lv.x, a),
          y: lerp(cur.y, lv.y, a),
          rotation: lerpAngle(cur.rotation, lv.rotation, a),
          scaleX: lerp(cur.scaleX, lv.scaleX, a),
          scaleY: lerp(cur.scaleY, lv.scaleY, a),
        })
      }
    }
  }
  return locals
}

/**
 * Compute world matrices for every bone by walking the hierarchy.
 * Returns a map of boneId -> world matrix.
 */
export function computeWorldMatrices(
  bones: Bone[],
  locals: Map<string, Transform>,
): Map<string, Mat> {
  const world = new Map<string, Mat>()
  const byId = new Map(bones.map((b) => [b.id, b]))

  function resolve(boneId: string): Mat {
    const cached = world.get(boneId)
    if (cached) return cached
    const bone = byId.get(boneId)!
    const local = locals.get(boneId) ?? IDENTITY_TRANSFORM
    const localMat = transformToMatrix(local)
    let mat: Mat
    if (!bone.parentId) {
      mat = localMat
    } else {
      const pm = resolve(bone.parentId)
      // transform inheritance: a bone can ignore its parent's rotation and/or scale. Spine
      // semantics: the bone's POSITION always inherits the full parent transform (the local
      // x/y offset rotates/scales with the parent); only the bone's own AXES drop the
      // opted-out parts.
      if (bone.inheritRotation === false || bone.inheritScale === false) {
        const [wx, wy] = applyToPoint(pm, local.x, local.y)
        const d = decompose(pm)
        const basis = transformToMatrix({
          x: 0,
          y: 0,
          rotation: bone.inheritRotation === false ? 0 : d.rotation,
          scaleX: bone.inheritScale === false ? 1 : d.scaleX,
          scaleY: bone.inheritScale === false ? 1 : d.scaleY,
        })
        const axes = multiply(basis, transformToMatrix({ ...local, x: 0, y: 0 }))
        mat = [axes[0], axes[1], axes[2], axes[3], wx, wy] as Mat
      } else {
        mat = multiply(pm, localMat)
      }
    }
    world.set(boneId, mat)
    return mat
  }

  for (const b of bones) resolve(b.id)
  return world
}
