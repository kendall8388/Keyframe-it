import type { Animation, Mesh, SkeletonDoc, Slot, VertexWeight } from '../types'
import { computeWorldMatrices, deformTrackKey, meshGeometry, resolveDeformPosed, resolveLocals } from './pose'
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

// Setup-pose world matrices, cached per doc — docs are immutable, so a WeakMap entry stays
// valid for the doc object's lifetime.
const setupWorldCache = new WeakMap<SkeletonDoc, Map<string, Mat>>()
function setupWorldOf(doc: SkeletonDoc): Map<string, Mat> {
  let m = setupWorldCache.get(doc)
  if (!m) {
    m = computeWorldMatrices(doc.bones, resolveLocals(doc.bones, null, 0))
    setupWorldCache.set(doc, m)
  }
  return m
}

/** Skin a WEIGHTED mesh whose vertices are FFD-deformed. `deformed` holds the keyed vertex
 * positions in the mesh's own (image-local) space; each vertex's delta from the setup mesh is
 * rotated into every influence bone's local frame (at the SETUP pose) and added to that
 * influence's bind position — so the deformation rides along with the bones, matching how
 * Spine applies deform timelines to weighted attachments. */
export function skinVerticesDeformed(
  doc: SkeletonDoc,
  slot: Slot,
  mesh: Mesh,
  boneWorld: Map<string, Mat>,
  deformed: { x: number; y: number }[],
): { x: number; y: number }[] {
  if (!mesh.weights) return deformed
  const setup = setupWorldOf(doc)
  const slotM = setup.get(slot.boneId)
  const off = transformToMatrix(slot.offset)
  const bind: Mat = slotM ? multiply(slotM, off) : off
  // per-bone linear map: image-space delta → that bone's local space (both at setup)
  const maps = new Map<string, [number, number, number, number]>()
  const mapFor = (boneId: string): [number, number, number, number] => {
    let lm = maps.get(boneId)
    if (!lm) {
      const bm = setup.get(boneId)
      const comp = bm ? multiply(invert(bm), bind) : bind
      lm = [comp[0], comp[1], comp[2], comp[3]]
      maps.set(boneId, lm)
    }
    return lm
  }
  return mesh.weights.map((infl, i) => {
    const dx = (deformed[i]?.x ?? mesh.vertices[i].x) - mesh.vertices[i].x
    const dy = (deformed[i]?.y ?? mesh.vertices[i].y) - mesh.vertices[i].y
    let x = 0
    let y = 0
    let tw = 0
    for (const w of infl) {
      const bw = boneWorld.get(w.boneId)
      if (!bw) continue
      const lm = mapFor(w.boneId)
      const [px, py] = applyToPoint(bw, w.bindX + lm[0] * dx + lm[2] * dy, w.bindY + lm[1] * dx + lm[3] * dy)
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

/** Everything a renderer needs to draw a slot layer's mesh: the geometry, the final vertex
 * positions (posed + deformed + skinned), and which space they're in. Returns null when the
 * layer draws as a flat region.
 *
 * `skinImageId` is the skin-resolved fallback image (resolveImageId): a skin override with no
 * mesh of its own reuses the slot's setup-mesh geometry with the override texture (the
 * linked-mesh "recolor skin" pattern) — while a swap-key image without a mesh stays flat. */
export function resolveMeshDraw(
  doc: SkeletonDoc,
  anim: Animation | null,
  slot: Slot,
  layerImageId: string | null,
  skinImageId: string | null,
  time: number,
  boneWorld: Map<string, Mat>,
): { mesh: Mesh; vertices: { x: number; y: number }[]; world: boolean; spaceSlot: Slot } | null {
  let geo = meshGeometry(doc, slot, layerImageId)
  let dKey: string
  if (geo) {
    dKey = geo.slot === slot ? deformTrackKey(slot, layerImageId) : geo.slot.id
  } else {
    const isSkinOverride = layerImageId != null && layerImageId === skinImageId && layerImageId !== slot.imageId
    if (!isSkinOverride) return null
    geo = meshGeometry(doc, slot)
    if (!geo) return null
    dKey = geo.slot.id
  }
  const mesh = geo.mesh
  if (mesh.weights) {
    const dv = resolveDeformPosed(doc, anim, dKey, time, mesh.vertices)
    const vertices = dv === mesh.vertices
      ? skinVertices(mesh.weights, boneWorld)
      : skinVerticesDeformed(doc, geo.slot, mesh, boneWorld, dv)
    return { mesh, vertices, world: true, spaceSlot: geo.slot }
  }
  return { mesh, vertices: resolveDeformPosed(doc, anim, dKey, time, mesh.vertices), world: false, spaceSlot: geo.slot }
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
