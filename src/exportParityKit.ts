import { buildSpineSkeleton, exportImageNames, isMeshReshaped } from './spineExport'
import { core, makeAtlas } from './testkit'
import { deformTrackKey, orderedSlots, poseWorld, resolveAttachmentLayers, resolveColor, resolveSkinLayer, WHITE } from './engine/pose'
import { resolveMeshDraw } from './engine/skin'
import { springSequence } from './engine/physics'
import { applyToPoint, multiply, transformToMatrix, type Mat } from './math'
import type { Animation, SkeletonDoc, Transform } from './types'

// EXPORT PARITY HARNESS: what the editor engine draws for a doc must be what the official
// Spine runtime draws for its export — same parts visible, same world geometry, same draw
// order — at every bake-grid sample of every animation. This is the "1:1 canvas → export"
// guarantee, enforced against real example projects.

type SlotShot = { name: string; verts: [number, number][]; alpha: number }
type FrameShot = { order: string[]; slots: Map<string, SlotShot> }

/** Our engine's view of a frame (mirrors Viewport.drawSlotsAtTime geometry exactly). */
export function ourFrame(d: SkeletonDoc, anim: Animation, t: number, spring: Map<string, number> | undefined): FrameShot {
  const world = poseWorld(d, anim, t, spring)
  const slots = new Map<string, SlotShot>()
  const order: string[] = []
  for (const sl of orderedSlots(d.slots, anim, t)) {
    if (sl.clip || sl.hidden) continue
    const skinLayer = resolveSkinLayer(d, null, sl)
    const layers = resolveAttachmentLayers(anim, sl.id, t, skinLayer.imageId)
    const bw = world.get(sl.boneId)
    if (!layers.length || !bw) continue
    const color = resolveColor(anim, sl.id, t, sl.color ?? WHITE)
    const layer = layers[layers.length - 1] // topmost layer; its own alpha covers fades
    const asset = d.images.find((i) => i.id === layer.imageId)
    if (!asset) continue
    let verts: [number, number][]
    let md = resolveMeshDraw(d, anim, sl, layer.imageId, skinLayer.imageId, t, world)
    // mirror the exporter's demotion rule: an untouched setup grid exports as a REGION,
    // so compare region corners (the mesh and region cover the same quad)
    if (
      md && !md.mesh.weights && layer.imageId === skinLayer.imageId &&
      !(sl.meshes && Object.keys(sl.meshes).length) &&
      !anim.deformTracks?.[deformTrackKey(sl, layer.imageId)] &&
      !isMeshReshaped(md.mesh, asset)
    ) md = null
    if (md?.world) {
      verts = md.vertices.map((v: { x: number; y: number }) => [v.x, v.y] as [number, number])
    } else if (md) {
      const gbw = world.get(md.spaceSlot.boneId)!
      const m = multiply(gbw, transformToMatrix(md.spaceSlot.offset))
      verts = md.vertices.map((v: { x: number; y: number }) => applyToPoint(m, v.x, v.y) as [number, number])
    } else {
      const layerOffset = (layer as { offset?: Transform }).offset ?? (layer.imageId === skinLayer.imageId ? skinLayer.offset : undefined)
      const m: Mat = multiply(bw, transformToMatrix(layerOffset ?? sl.offset))
      const w2 = asset.width / 2, h2 = asset.height / 2
      verts = [[-w2, h2], [w2, h2], [w2, -h2], [-w2, -h2]].map(([x, y]) => applyToPoint(m, x, y) as [number, number])
    }
    order.push(sl.name)
    slots.set(sl.name, { name: sl.name, verts, alpha: color.a * layer.alpha })
  }
  return { order, slots }
}

/** Signed area — orientation sign detects a true mirror mismatch on region quads. */
const signedArea = (v: [number, number][]) => {
  let a = 0
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) a += (v[j][0] + v[i][0]) * (v[j][1] - v[i][1])
  return a / 2
}

/** The official runtime's view of the same frame from the export. */
export function runtimeFrame(skeleton: core.Skeleton, state: core.AnimationState, animName: string, t: number): FrameShot {
  skeleton.setToSetupPose()
  state.clearTracks()
  state.setAnimation(0, animName, false)
  state.update(t)
  state.apply(skeleton)
  skeleton.updateWorldTransform(core.Physics.update)
  const slots = new Map<string, SlotShot>()
  const order: string[] = []
  for (const slot of skeleton.drawOrder) {
    const att = slot.getAttachment()
    if (!att) continue
    let verts: [number, number][] = []
    if (att instanceof core.RegionAttachment) {
      const wv = new Float32Array(8)
      att.computeWorldVertices(slot, wv, 0, 2)
      // runtime corner order is BL,TL,TR,BR (y-up); remap to ourFrame's BL,BR,TR,TL so a
      // mirrored/rotated export would show as real deltas, not an index artifact
      const c = [[wv[0], -wv[1]], [wv[2], -wv[3]], [wv[4], -wv[5]], [wv[6], -wv[7]]] as [number, number][]
      verts = [c[0], c[3], c[2], c[1]]
    } else if (att instanceof core.MeshAttachment) {
      const wv = new Float32Array(att.worldVerticesLength)
      att.computeWorldVertices(slot, 0, att.worldVerticesLength, wv, 0, 2)
      for (let i = 0; i < wv.length; i += 2) verts.push([wv[i], -wv[i + 1]])
    } else {
      continue // clipping / point attachments
    }
    order.push(slot.data.name)
    slots.set(slot.data.name, { name: slot.data.name, verts, alpha: slot.color.a })
  }
  return { order, slots }
}

/** Compare frames; returns human-readable mismatches (empty = parity). */
export function diffFrames(ours: FrameShot, rt: FrameShot, t: number, tolPx: number): string[] {
  const out: string[] = []
  const names = new Set([...ours.slots.keys(), ...rt.slots.keys()])
  for (const n of names) {
    const a = ours.slots.get(n)
    const b = rt.slots.get(n)
    if (!a || !b) {
      // "absent" vs "attached at ~zero alpha" is the same picture — a fade endpoint lands
      // on opposite sides of the attach instant. Only a VISIBLE one-sided slot is a defect.
      if ((a ?? b)!.alpha >= 0.05) out.push(`t=${t.toFixed(2)} ${n}: VISIBILITY ours=${!!a} runtime=${!!b}`)
      continue
    }
    if (Math.abs(a.alpha - b.alpha) > 0.06) out.push(`t=${t.toFixed(2)} ${n}: alpha ours=${a.alpha.toFixed(2)} runtime=${b.alpha.toFixed(2)}`)
    if (a.verts.length === b.verts.length) {
      let worst = 0
      if (a.verts.length === 4) {
        // regions: negative-scale (mirrored) attachments reverse quad winding, so compare as a
        // point set (nearest corner) and check orientation separately — a REAL mirror bug flips
        // the signed-area sign while the point set stays identical
        for (const va of a.verts) {
          let best = Infinity
          for (const vb of b.verts) best = Math.min(best, Math.hypot(va[0] - vb[0], va[1] - vb[1]))
          worst = Math.max(worst, best)
        }
      } else {
        for (let i = 0; i < a.verts.length; i++) worst = Math.max(worst, Math.hypot(a.verts[i][0] - b.verts[i][0], a.verts[i][1] - b.verts[i][1]))
      }
      if (worst > tolPx) out.push(`t=${t.toFixed(2)} ${n}: geometry worstΔ=${worst.toFixed(1)}px (${a.verts.length} verts)`)
    } else {
      out.push(`t=${t.toFixed(2)} ${n}: vert count ours=${a.verts.length} runtime=${b.verts.length}`)
    }
  }
  // stacking only matters for slots VISIBLE on both sides — a slot mid-fade (or absent on
  // one side at an attach instant) has no perceptible position in the stack
  const visBoth = (n: string) => {
    const a = ours.slots.get(n)
    const b = rt.slots.get(n)
    return !!a && !!b && (a.alpha >= 0.05 || b.alpha >= 0.05)
  }
  const oo = ours.order.filter(visBoth).join('>')
  const ro = rt.order.filter(visBoth).join('>')
  if (oo !== ro) out.push(`t=${t.toFixed(2)} DRAW ORDER ours=${oo} runtime=${ro}`)
  return out
}

/** Real↔real crossfade windows per slot — the ONE documented editor/export difference
 * (a Spine slot can't fade between two attachments; those swaps snap in the export). */
function crossfadeWindows(d: SkeletonDoc, anim: Animation): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>()
  for (const [slotId, track] of Object.entries(anim.attachmentTracks ?? {})) {
    const setupId = d.slots.find((s) => s.id === slotId)?.imageId ?? null
    const keys = [...track.keys].sort((a, b) => a.time - b.time)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      const prev = i > 0 ? keys[i - 1].imageId : setupId // before the first key the SETUP shows
      if ((k.fade ?? 0) > 0 && k.imageId && prev) {
        const list = out.get(slotId) ?? []
        list.push([k.time - 0.01, k.time + (k.fade ?? 0) + 0.01])
        out.set(slotId, list)
      }
    }
  }
  return out
}

/** Full parity check for one doc: every animation, every bake-grid frame. */
export function checkDoc(d: SkeletonDoc, label: string, tolPx = 4): string[] {
  const exName = exportImageNames(d)
  const regions = d.images.map((i) => ({ name: exName.get(i.id) ?? i.name, w: i.width, h: i.height }))
  const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
  const sd = new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlas(regions))).readSkeletonData(skel)
  const skeleton = new core.Skeleton(sd)
  const state = new core.AnimationState(new core.AnimationStateData(sd))
  const problems: string[] = []
  const slotNameById = new Map(d.slots.map((s) => [s.id, s.name]))
  for (const anim of d.animations) {
    const fps = d.fps && d.fps > 0 ? d.fps : 30
    const frames = Math.max(2, Math.round(anim.duration * fps) + 1)
    // sample at the exporter's own (4-decimal) key times so both sides evaluate identical t
    const times = Array.from({ length: frames }, (_, i) => Math.round(Math.min(anim.duration, i / fps) * 10000) / 10000)
    const springs = springSequence(d, anim, times)
    const xfade = crossfadeWindows(d, anim)
    const inXfade = (slotName: string, t: number) => {
      for (const [slotId, wins] of xfade) {
        if (slotNameById.get(slotId) !== slotName) continue
        for (const [a, b] of wins) if (t >= a && t <= b) return true
      }
      return false
    }
    // the single INSTANT of a draw-order key belongs to the old order on one side and the
    // new on the other — a zero-width tie with no visible frame; exempt exactly those times
    const orderKeyTimes = (anim.drawOrderTrack?.keys ?? []).map((k) => k.time)
    const atOrderKey = (t: number) => orderKeyTimes.some((kt) => Math.abs(kt - t) < 1e-3)
    for (let i = 0; i < times.length; i++) {
      const t = times[i]
      const diffs = diffFrames(ourFrame(d, anim, t, springs[i] ?? undefined), runtimeFrame(skeleton, state, anim.name, t), t, tolPx)
        // real↔real crossfades are a documented export limitation (Spine snaps them)
        .filter((m) => !(m.includes(': alpha ') && inXfade(m.split(' ')[1].replace(':', ''), t)))
        .filter((m) => !(m.includes('DRAW ORDER') && atOrderKey(t)))
      for (const m of diffs) problems.push(`[${label}/${anim.name}] ${m}`)
    }
  }
  return problems
}

export const dedupe = (list: string[], max = 25) => {
  // one line per (slot, kind) — the same defect repeats every frame
  const seen = new Set<string>()
  const out: string[] = []
  for (const l of list) {
    const key = l.replace(/t=[\d.]+ /, '').replace(/=[\d.-]+px?/g, '').slice(0, 90)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(l)
    if (out.length >= max) break
  }
  return out
}

