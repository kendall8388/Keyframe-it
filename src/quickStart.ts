import type { SkeletonDoc } from './types'

/** Progress is based on usable scene content, not assets or empty clips in the library. */
export function quickStartProgress(doc: SkeletonDoc, activeAnimationId: string | null) {
  const images = new Set(doc.images.map((image) => image.id))
  const bones = new Map(doc.bones.map((bone) => [bone.id, bone]))
  const parts = doc.slots.filter((slot) => slot.imageId && images.has(slot.imageId) && bones.has(slot.boneId))
  const unrigged = parts.filter((slot) => bones.get(slot.boneId)?.parentId == null)
  const animation = doc.animations.find((clip) => clip.id === activeAnimationId) ?? doc.animations[0]
  const slots = new Set(doc.slots.map((slot) => slot.id))
  const tracks: { keys: { time: number }[] }[] = animation ? [
    ...Object.entries(animation.tracks).filter(([id]) => bones.has(id)).map(([, track]) => track),
    ...[animation.deformTracks, animation.attachmentTracks, animation.colorTracks, animation.darkColorTracks]
      .flatMap((group) => Object.entries(group ?? {}).filter(([id]) => slots.has(id)).map(([, track]) => track)),
    ...Object.entries(animation.constraintTracks ?? {}).filter(([id]) => doc.pathConstraints?.some((item) => item.id === id)).map(([, track]) => track),
    ...[animation.ikTracks, animation.ikMixTracks].flatMap((group) => Object.entries(group ?? {}).filter(([id]) => doc.ikConstraints?.some((item) => item.id === id)).map(([, track]) => track)),
    ...Object.entries(animation.sliderTracks ?? {}).filter(([id]) => doc.sliders?.some((item) => item.id === id)).map(([, track]) => track),
    ...Object.entries(animation.transformTracks ?? {}).filter(([id]) => doc.transformConstraints?.some((item) => item.id === id)).map(([, track]) => track),
    ...(animation.drawOrderTrack ? [animation.drawOrderTrack] : []),
  ] : []
  const keyTimes = tracks.map((track) => new Set(track.keys
    .map((key) => key.time)
    .filter((time) => Number.isFinite(time) && time >= 0 && time <= animation!.duration)))
  const hasKeys = keyTimes.some((times) => times.size > 0)
  const hasKeyedClip = keyTimes.some((times) => times.size >= 2)
  const hasArtwork = parts.length > 0
  const hasRig = hasArtwork && unrigged.length === 0
  const nextStep = !hasArtwork ? 0 : !hasRig ? 1 : !hasKeyedClip ? 2 : 3
  return { parts, unrigged, animation, hasArtwork, hasRig, hasKeys, hasKeyedClip, nextStep }
}
