import type { Mesh, SkeletonDoc, Slot, VertexWeight } from '../types'
import { computeWorldMatrices, resolveLocals } from './pose'
import { applyToPoint, invert, multiply, transformToMatrix, type Mat } from '../math'

/** Distance from point (px,py) to segment (ax,ay)-(bx,by). */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * Auto-weight a slot's mesh to the nearest bones (linear-blend skinning).
 * Each vertex is bound to its `maxInfluences` closest bones, weighted by inverse
 * distance, with the bind-pose position recorded in each bone's local space.
 */
export function computeAutoWeights(
  doc: SkeletonDoc,
  slot: Slot,
  maxInfluences = 2,
  candidateIds?: string[],
  mesh: Mesh | undefined = slot.mesh,
): VertexWeight[][] {
  if (!mesh) return []
  const setupLocals = resolveLocals(doc.bones, null, 0)
  const boneWorld = computeWorldMatrices(doc.bones, setupLocals)
  const slotBind: Mat = multiply(boneWorld.get(slot.boneId)!, transformToMatrix(slot.offset))

  // candidate bones: an explicit set, else everything except the root anchor
  const candidates = candidateIds
    ? doc.bones.filter((b) => candidateIds.includes(b.id))
    : doc.bones.filter((b) => b.parentId !== null)
  if (candidates.length === 0) candidates.push(...doc.bones)

  return mesh.vertices.map((v) => {
    const [wx, wy] = applyToPoint(slotBind, v.x, v.y)
    const ranked = candidates
      .map((b) => {
        const bw = boneWorld.get(b.id)!
        const [tx, ty] = applyToPoint(bw, b.length, 0)
        return { b, d: distToSegment(wx, wy, bw[4], bw[5], tx, ty) }
      })
      .sort((p, q) => p.d - q.d)
      .slice(0, maxInfluences)

    const eps = 1
    let total = 0
    const raw = ranked.map(({ b, d }) => {
      const w = 1 / (d + eps)
      total += w
      return { b, w }
    })
    return raw.map(({ b, w }): VertexWeight => {
      const [bx, by] = applyToPoint(invert(boneWorld.get(b.id)!), wx, wy)
      return { boneId: b.id, weight: w / total, bindX: bx, bindY: by }
    })
  })
}

/** Skin a mesh's vertices into world space using current bone matrices. */
export function skinVertices(
  weights: VertexWeight[][],
  boneWorld: Map<string, Mat>,
): { x: number; y: number }[] {
  return weights.map((infl) => {
    let x = 0
    let y = 0
    let tw = 0
    for (const w of infl) {
      const bw = boneWorld.get(w.boneId)
      if (!bw) continue
      const [px, py] = applyToPoint(bw, w.bindX, w.bindY)
      x += px * w.weight
      y += py * w.weight
      tw += w.weight
    }
    if (tw > 1e-6 && Math.abs(tw - 1) > 1e-6) {
      x /= tw
      y /= tw
    }
    return { x, y }
  })
}
