import type { Animation, Bone, BoneTrack, Easing, Pose, SkeletonDoc, Transform } from './types'

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)

const CHANNELS: (keyof Transform)[] = ['x', 'y', 'rotation', 'scaleX', 'scaleY']

function sameTransform(a: Transform, b: Transform): boolean {
  return CHANNELS.every((c) => Math.abs((a[c] ?? 0) - (b[c] ?? 0)) < 1e-4)
}

/** Snapshot the given per-bone local transforms into a named Pose. */
export function capturePose(bones: Bone[], locals: Map<string, Transform>, name: string): Pose {
  const out: Record<string, Transform> = {}
  for (const b of bones) out[b.id] = { ...(locals.get(b.id) ?? b.setup) }
  return { id: uid(), name: name.trim() || 'pose', locals: out }
}

/** Build an animation that visits each pose in order, evenly spaced over `duration`.
 * With `loop`, it returns to the first pose at the end so it cycles seamlessly. Only
 * bones that actually change across the sequence get a track. */
export function animationFromPoses(
  doc: SkeletonDoc,
  poses: Pose[],
  opts: { name?: string; duration: number; loop: boolean; easing?: Easing },
): Animation {
  const seq = opts.loop && poses.length ? [...poses, poses[0]] : poses
  const n = seq.length
  const duration = Math.max(0.1, opts.duration)
  const easing: Easing = opts.easing ?? 'easeInOut'
  const tracks: Record<string, BoneTrack> = {}

  for (const bone of doc.bones) {
    const keys = seq.map((p, i) => ({
      time: n > 1 ? (i / (n - 1)) * duration : 0,
      value: { ...bone.setup, ...(p.locals[bone.id] ?? bone.setup) },
      easing,
    }))
    // skip bones that never move — keeps the animation clean and editable
    if (keys.some((k) => !sameTransform(k.value, bone.setup))) {
      tracks[bone.id] = { boneId: bone.id, keys }
    }
  }

  return {
    id: uid(),
    name: opts.name?.trim() || 'pose animation',
    duration,
    tracks,
  }
}

// dev-only: expose pure helpers for testing without the store
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __poser: unknown }).__poser = { capturePose, animationFromPoses }
}
