import type { Animation, Easing, SkeletonDoc, Transform } from './types'
import { poseWorld, resolveAttachment, resolveColor, resolveSkinLayer, WHITE } from './engine/pose'

export type ClipSpec = {
  name: string; duration: number; fps?: number; loop?: boolean; replace?: boolean
  poses: { time: number; bones: Record<string, Partial<Transform>>; easing?: Easing; bezier?: [number, number, number, number] }[]
}
const channels = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY']
export const easingNames = ['linear', 'step', 'easeIn', 'easeOut', 'easeInOut', 'bezier']
export function boundedNumber(n: unknown, name: string, min: number, max: number): asserts n is number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be between ${min} and ${max}`)
}
export function validateTransform(patch: Partial<Transform>) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length) throw new Error('A pose must contain transform values')
  for (const [k, v] of Object.entries(patch)) {
    if (!channels.includes(k) || typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Invalid transform channel: ${k}`)
  }
}

/** Pure preparation: no project mutation until every pose has passed validation. */
export function prepareAnimation(doc: SkeletonDoc, spec: ClipSpec): Animation {
  if (!spec || typeof spec.name !== 'string' || !spec.name.trim()) throw new Error('Animation name is required')
  boundedNumber(spec.duration, 'duration', .05, 120)
  if (spec.fps !== undefined) { boundedNumber(spec.fps, 'fps', 1, 60); if (!Number.isInteger(spec.fps)) throw new Error('fps must be an integer') }
  const existing = doc.animations.filter(a => a.name === spec.name.trim())
  if (existing.length > 1) throw new Error('Animation name is ambiguous')
  if (existing.length && !spec.replace) throw new Error('Animation already exists; pass replace:true to replace it')
  if (!Array.isArray(spec.poses) || !spec.poses.length || spec.poses.length > 2048) throw new Error('Provide 1–2048 poses')
  const animation: Animation = { id: existing[0]?.id ?? crypto.randomUUID(), name: spec.name.trim(), duration: spec.duration, tracks: {} }
  const previous = new Map<string, Transform>()
  const times = new Set<number>()
  for (const p of [...spec.poses].sort((a, b) => a.time - b.time)) {
    boundedNumber(p.time, 'pose time', 0, spec.duration)
    if (times.has(p.time)) throw new Error(`Duplicate pose time ${p.time}; combine its bones into one pose`)
    times.add(p.time)
    if (!p.bones || typeof p.bones !== 'object' || !Object.keys(p.bones).length) throw new Error('Each pose needs bones')
    const easing = p.easing ?? 'easeInOut'
    if (!easingNames.includes(easing)) throw new Error(`Unknown easing: ${easing}`)
    if (easing === 'bezier' && (!Array.isArray(p.bezier) || p.bezier.length !== 4 || p.bezier.some(v => !Number.isFinite(v)) || p.bezier[0] < 0 || p.bezier[0] > 1 || p.bezier[2] < 0 || p.bezier[2] > 1)) throw new Error('Bezier easing needs [x1,y1,x2,y2], with x values in 0..1')
    for (const [name, patch] of Object.entries(p.bones)) {
      const matches = doc.bones.filter(b => b.name === name)
      if (matches.length !== 1) throw new Error(`Bone ${name} is ${matches.length ? 'ambiguous' : 'missing'}`)
      const b = matches[0]
      validateTransform(patch)
      const transform = { ...(previous.get(b.id) ?? b.setup), ...patch }
      previous.set(b.id, transform)
      const track = animation.tracks[b.id] ??= { boneId: b.id, keys: [] }
      if (!track.keys.length && p.time > 0) track.keys.push({ time: 0, value: { ...b.setup }, easing })
      track.keys.push({ time: p.time, value: transform, easing, ...(p.bezier ? { bezier: [...p.bezier] as [number, number, number, number] } : {}) })
    }
  }
  if (spec.loop) for (const track of Object.values(animation.tracks)) {
    track.keys = track.keys.filter(k => k.time < spec.duration)
    // A clip with only a pose at duration also has its setup key at zero.
    track.keys.push({ ...track.keys[0], time: spec.duration, value: { ...track.keys[0].value } })
  }
  return animation
}

export function inspectAnimation(doc: SkeletonDoc, anim: Animation, opts: { samples?: number; skinId?: string | null } = {}) {
  const count = opts.samples ?? 12
  boundedNumber(count, 'samples', 2, 60)
  if (!Number.isInteger(count)) throw new Error('samples must be an integer')
  const start = poseWorld(doc, anim, 0), end = poseWorld(doc, anim, anim.duration)
  const discontinuities = doc.bones.flatMap(b => {
    const a = start.get(b.id), z = end.get(b.id)
    if (!a || !z) return []
    const position = Math.hypot(a[4] - z[4], a[5] - z[5])
    const delta = Math.atan2(a[1], a[0]) - Math.atan2(z[1], z[0])
    const angle = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) * 180 / Math.PI
    const scale = Math.max(Math.abs(Math.hypot(a[0], a[1]) - Math.hypot(z[0], z[1])), Math.abs(Math.hypot(a[2], a[3]) - Math.hypot(z[2], z[3])))
    return position > .5 || angle > .5 || scale > .01 ? [{ bone: b.name, positionPx: position, rotationDegrees: angle, scaleDelta: scale }] : []
  })
  const invisible = doc.slots.flatMap(slot => {
    const skin = resolveSkinLayer(doc, opts.skinId ?? null, slot)
    const hiddenAt = Array.from({ length: count }, (_, i) => i * anim.duration / (count - 1)).filter(t => {
      const id = resolveAttachment(anim, slot.id, t, skin.imageId)
      return slot.hidden || !doc.images.some(img => img.id === id) || resolveColor(anim, slot.id, t, slot.color ?? WHITE).a <= .01
    })
    return hiddenAt.length ? [{ part: slot.name, hiddenAt, alwaysInvisible: hiddenAt.length === count }] : []
  })
  return { animation: anim.name, duration: anim.duration, samples: count, loopDiscontinuities: discontinuities, invisibleParts: invisible,
    limitations: 'Visibility and loop warnings can be intentional. Transform comparison excludes spring simulation; inspect the rendered contact sheet and clip too.' }
}
