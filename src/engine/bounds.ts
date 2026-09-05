import type { Animation, SkeletonDoc } from '../types'
import { poseWorld, resolveAttachmentLayers, resolveSkinLayer } from './pose'
import { springSequence } from './physics'
import { resolveMeshDraw } from './skin'
import { applyToPoint, multiply, transformToMatrix } from '../math'

/** Bounds include both sides of crossfades, skin placements, deformed meshes and spring poses. */
export function animationBounds(doc: SkeletonDoc, anim: Animation | null, skinId: string | null, fps = 30) {
  const count = anim ? Math.max(1, Math.min(7200, Math.round(anim.duration * fps))) : 1
  const times = anim ? Array.from({length: count + 1}, (_, i) => i * anim.duration / count) : [0]
  const springs = springSequence(doc, anim, times)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  times.forEach((time, i) => {
    const world = poseWorld(doc, anim, time, springs[i])
    for (const slot of doc.slots) {
      if (slot.hidden || slot.clip) continue
      const bw = world.get(slot.boneId)
      if (!bw) continue
      const skin = resolveSkinLayer(doc, skinId, slot)
      for (const layer of resolveAttachmentLayers(anim, slot.id, time, skin.imageId)) {
        const asset = doc.images.find(a => a.id === layer.imageId)
        if (!asset) continue
        const mesh = resolveMeshDraw(doc, anim, slot, layer.imageId, skin.imageId, time, world)
        const offset = layer.offset ?? (layer.imageId === skin.imageId ? skin.offset : undefined) ?? slot.offset
        const matrix = mesh && !mesh.world ? multiply(world.get(mesh.spaceSlot.boneId) ?? bw, transformToMatrix(mesh.spaceSlot.offset)) : multiply(bw, transformToMatrix(offset))
        const vertices = mesh?.vertices ?? [{x:-asset.width/2,y:-asset.height/2},{x:asset.width/2,y:-asset.height/2},{x:asset.width/2,y:asset.height/2},{x:-asset.width/2,y:asset.height/2}]
        for (const vertex of vertices) {
          const [x,y] = mesh?.world ? [vertex.x,vertex.y] : applyToPoint(matrix, vertex.x, vertex.y)
          minX = Math.min(minX,x); minY = Math.min(minY,y); maxX = Math.max(maxX,x); maxY = Math.max(maxY,y)
        }
      }
    }
  })
  return Number.isFinite(minX) ? {x:minX,y:minY,w:maxX-minX,h:maxY-minY} : {x:-50,y:-50,w:100,h:100}
}
