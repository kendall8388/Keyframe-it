import type { SkeletonDoc } from './types'
export type ExportFormat = 'gif' | 'sheet' | 'webm' | 'atlas' | 'html' | 'psd' | 'spine'
export interface ExportIssue { severity: 'error' | 'warning'; message: string }
export function exportChecks(doc: SkeletonDoc, format: ExportFormat, fps: number, size: number, animationId: string | null): ExportIssue[] {
  const issues: ExportIssue[] = []
  const images = new Set(doc.images.map(a => a.id)), bones = new Set(doc.bones.map(b => b.id))
  const used = new Set(doc.slots.flatMap(s => [s.imageId, ...Object.keys(s.meshes ?? {})]))
  for (const a of doc.animations) for (const t of Object.values(a.attachmentTracks ?? {})) for (const k of t.keys) used.add(k.imageId)
  for (const skin of doc.skins ?? []) for (const id of Object.values(skin.attachments)) used.add(id)
  if ([...used].some(id => id && !images.has(id))) issues.push({severity:'error',message:'Some parts, skins or swap keys reference missing artwork. Replace the missing images before exporting.'})
  if (doc.slots.some(s => !bones.has(s.boneId))) issues.push({severity:'error',message:'A part has no matching bone. Reattach it before exporting.'})
  if (!doc.slots.some(s => !s.hidden && !s.clip)) issues.push({severity:'warning',message:'There are no visible artwork parts in this project.'})
  if (!Number.isFinite(fps) || fps < 1 || fps > 60) issues.push({severity:'error',message:'Choose a frame rate between 1 and 60.'})
  const anim = doc.animations.find(a => a.id === animationId) ?? doc.animations[0]
  if (['gif','sheet','webm'].includes(format)) {
    if (!anim) issues.push({severity:'error',message:'Create an animation before exporting motion.'})
    if (!(size >= 32 && size <= 1024)) issues.push({severity:'error',message:'Choose a size between 32 and 1024 pixels.'})
    const frames = Math.round((anim?.duration ?? 0) * fps)
    if (format === 'sheet' && Math.ceil(Math.sqrt(frames)) * size > 8192) issues.push({severity:'error',message:'This sheet may exceed 8192 pixels. Reduce frame rate, size or clip length.'})
    if (frames * size * size > 180e6 && format === 'gif') issues.push({severity:'error',message:'This GIF needs too much frame memory. Reduce size, frame rate or clip length; HTML is another option.'})
  }
  if (format === 'spine') {
    if (doc.slots.some(s => s.clip?.inverse)) issues.push({severity:'warning',message:'Spine cannot represent inverse clipping masks. Use a sprite sheet or HTML to preserve them.'})
    if (new Set(doc.bones.map(b => b.name)).size !== doc.bones.length || new Set(doc.slots.map(s => s.name)).size !== doc.slots.length) issues.push({severity:'error',message:'Spine needs unique bone names and unique part names. Rename duplicates first.'})
    if (doc.animations.some(a => Object.values(a.attachmentTracks ?? {}).some(t => t.keys.some(k => k.fade && k.fade > 0)))) issues.push({severity:'warning',message:'Attachment crossfades are approximated in Spine. Compare the included runtime preview.'})
  }
  return issues
}
