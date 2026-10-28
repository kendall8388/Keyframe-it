// Export the document as a Spine-runtime bundle (.json + .atlas + .png) so the animations
// load directly in pixi-spine (and other official Spine runtimes). Strategy: BAKE every clip
// to dense per-frame FK bone keyframes — so IK, springs, transform/path/slider constraints all
// transfer faithfully without translating each into Spine's own constraint format — plus native
// Spine slot color / attachment timelines. Coordinates are flipped to Spine's space (+y UP,
// counter-clockwise rotation). Weighted and unweighted meshes preserve FFD deformation. Bundled as a ZIP via the dependency-free zip writer.
import type { Animation, Mesh, SkeletonDoc, SlotColor, Transform } from './types'
import { packImagesMultiPage, extrudeTile } from './engine/atlas'
import { applyToPoint, transformToMatrix, multiply, invert } from './math'
import { applyEasing, computeWorldMatrices, resolveLocals, resolveDeformPosed, constrainedLocals, meshForImage, deformTrackKey, orderedSlots, sampleTrack } from './engine/pose'
import { springSequence } from './engine/physics'
import { zipSync, dataUrlToBytes } from './zip'
import { buildSpineBinary } from './spineBinary'

const r3 = (n: number) => Math.round(n * 1000) / 1000
// key TIMES keep 4 decimals: the bake grid lands on repeating decimals (i/30 = 0.2333…),
// and rounding those to 3 places shifts the runtime's sampling ~0.5ms — visible px drift
// on fast motion. 4 places keeps the grid within 0.1ms of the editor's frames.
const rt4 = (n: number) => Math.round(n * 10000) / 10000
// Wrap a rotation delta to the shortest equivalent angle in (-180, 180], so a bone whose setup
// angle sits near the ±180° wrap doesn't bake a ~360° delta (which Spine would spin the long way).
const normDeg = (d: number) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d }
const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')
const hex8 = (c: SlotColor) => hex2(c.r) + hex2(c.g) + hex2(c.b) + hex2(c.a)
const hex6 = (c: { r: number; g: number; b: number }) => hex2(c.r) + hex2(c.g) + hex2(c.b)

/** A weighted (bone-skinned) mesh → Spine `mesh` attachment. The studio stores each vertex's bind
 *  position in bone-local space (bindX/bindY) — which is exactly Spine's weighted format, per bone:
 *  `boneCount, [boneIndex, x, y, weight]…`. Y is flipped to Spine's +y-up space; uvs pass through. */
function weightedMeshAttachment(mesh: Mesh, asset: { width: number; height: number }, boneIndex: Map<string, number>): Record<string, unknown> {
  // clamp: auto-mesh padding can push uvs past [0,1]; in a packed atlas that would bleed
  // neighbouring regions, so exports pin them to the region edge
  const uvs: number[] = []
  for (const uv of mesh.uvs) uvs.push(r3(Math.max(0, Math.min(1, uv.u))), r3(Math.max(0, Math.min(1, uv.v))))
  const vertices: number[] = []
  for (let i = 0; i < mesh.vertices.length; i++) {
    const raw = mesh.weights![i] ?? []
    // influences whose bone no longer exists (deleted during editing) are SKIPPED and the
    // rest renormalized — exactly what the editor renders. Binding them to index 0 (root)
    // instead dragged vertices hundreds of px toward root space.
    const valid = raw.filter((w) => boneIndex.has(w.boneId))
    const tw = valid.reduce((a, w) => a + w.weight, 0)
    if (!valid.length || tw <= 1e-6) {
      vertices.push(1, 0, 0, 0, 1) // fully orphaned vertex: pin to root
      continue
    }
    vertices.push(valid.length)
    for (const w of valid) vertices.push(boneIndex.get(w.boneId)!, r3(w.bindX), r3(-w.bindY), r3(w.weight / tw))
  }
  return { type: 'mesh', uvs, triangles: [...mesh.triangles], vertices, hull: 0, width: asset.width, height: asset.height }
}

/** An UNWEIGHTED mesh → Spine `mesh` attachment (so a `deform`/FFD timeline can target it). Spine
 *  mesh vertices are bone-local with no separate attachment transform, so the slot offset is baked
 *  into the positions (Y-flipped). Same flip used by `deformTimeline` for the per-frame deltas. */
function unweightedMeshAttachment(mesh: Mesh, asset: { width: number; height: number }, offset: Transform): Record<string, unknown> {
  const M = transformToMatrix(offset)
  // clamp: see weightedMeshAttachment — padded uvs must not bleed atlas neighbours
  const uvs: number[] = []
  for (const uv of mesh.uvs) uvs.push(r3(Math.max(0, Math.min(1, uv.u))), r3(Math.max(0, Math.min(1, uv.v))))
  const vertices: number[] = []
  for (const v of mesh.vertices) {
    const [px, py] = applyToPoint(M, v.x, v.y)
    vertices.push(r3(px), r3(-py))
  }
  return { type: 'mesh', uvs, triangles: [...mesh.triangles], vertices, hull: 0, width: asset.width, height: asset.height }
}

/** Unique export name per image asset. Editor assets can share a display name (two parts
 * both called "hair") — but Spine resolves atlas regions BY NAME and always returns the
 * first match, so duplicates make one part draw the other's texture and its own art never
 * render. Dedupes deterministically (doc order): hair, hair_2, hair_3… The skeleton AND
 * the atlas both use this map, so references always agree. */
export function exportImageNames(doc: SkeletonDoc): Map<string, string> {
  const names = new Map<string, string>()
  const taken = new Set<string>()
  for (const img of doc.images) {
    const base = (img.name || 'image').trim() || 'image'
    let n = base
    let i = 2
    while (taken.has(n)) n = `${base}_${i++}`
    taken.add(n)
    names.set(img.id, n)
  }
  return names
}

/** Every image id the skeleton can actually reference: slot setup images, per-attachment
 * (swap) meshes, attachment-timeline keys, and skin overrides. Anything else in the library
 * (source art, references, working copies) must NOT be packed into the atlas — it bloats
 * the texture pages and creates name-collision hazards. */
export function referencedImageIds(doc: SkeletonDoc): Set<string> {
  const used = new Set<string>()
  for (const sl of doc.slots) {
    if (sl.imageId) used.add(sl.imageId)
    for (const id of Object.keys(sl.meshes ?? {})) used.add(id)
  }
  for (const anim of doc.animations)
    for (const track of Object.values(anim.attachmentTracks ?? {}))
      for (const k of track.keys) if (k.imageId) used.add(k.imageId)
  for (const sk of doc.skins ?? [])
    for (const id of Object.values(sk.attachments)) if (id) used.add(id)
  return used
}

/** Swap keys can carry their OWN placement (`offset`) — Spine imports do, and hand-placed
 * swaps too. A Spine attachment's placement is fixed, so each distinct (image, offset) a
 * slot swaps to needs its own attachment VARIANT in the skin (named `img@o2`, `path`ed at
 * the same atlas region); the swap timeline then keys the variant. Deterministic order. */
export function swapVariants(doc: SkeletonDoc): Map<string, { slotId: string; imageId: string; offset: Transform; name: string }> {
  const exName = exportImageNames(doc)
  const out = new Map<string, { slotId: string; imageId: string; offset: Transform; name: string }>()
  const counters = new Map<string, number>()
  for (const anim of doc.animations) {
    for (const [slotId, track] of Object.entries(anim.attachmentTracks ?? {})) {
      for (const k of track.keys) {
        if (!k.imageId || !k.offset) continue
        const key = swapVariantKey(slotId, k.imageId, k.offset)
        if (out.has(key)) continue
        const ck = `${slotId}|${k.imageId}`
        const n = (counters.get(ck) ?? 1) + 1
        counters.set(ck, n)
        out.set(key, { slotId, imageId: k.imageId, offset: k.offset, name: `${exName.get(k.imageId) ?? 'image'}@o${n}` })
      }
    }
  }
  return out
}
function swapVariantKey(slotId: string, imageId: string, o: Transform): string {
  const r = (n: number) => Math.round((n ?? 0) * 1000) / 1000
  return `${slotId}|${imageId}|${r(o.x)},${r(o.y)},${r(o.rotation)},${r(o.scaleX)},${r(o.scaleY)},${r(o.shearX ?? 0)},${r(o.shearY ?? 0)}`
}

/** True when a mesh's setup vertices deviate from the identity image mapping — the user
 * reshaped the art with the mesh editor, so a plain region cannot represent the look. */
export function isMeshReshaped(mesh: Mesh, asset: { width: number; height: number }): boolean {
  for (let i = 0; i < mesh.vertices.length; i++) {
    const v = mesh.vertices[i]
    const uv = mesh.uvs[i]
    if (!uv) continue
    const ex = (uv.u - 0.5) * asset.width
    const ey = (uv.v - 0.5) * asset.height
    if (Math.hypot(v.x - ex, v.y - ey) > 0.75) return true
  }
  return false
}

/** Target Spine runtime format. 3.8 → pixi-spine 3.x; 4.2 → @esotericsoftware/spine-pixi-v8. */
export type SpineVersion = '3.8' | '4.2'

/** Build the Spine skeleton JSON object (bones, slots, default skin, baked animations). */
export function buildSpineSkeleton(doc: SkeletonDoc, version: SpineVersion = '3.8', opts?: { physics?: boolean }): Record<string, unknown> {
  const v42 = version === '4.2'
  // Physics export (4.2 only, opt-in): emit each spring bone as a live Spine PhysicsConstraint and
  // DON'T bake its sway — Spine re-simulates it at runtime. Approximate (Spine's solver differs from
  // ours), so it's off by default; the baked export matches the editor exactly.
  const usePhysics = !!opts?.physics && v42
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const boneName = (id: string | null | undefined) => (id ? byId.get(id)?.name ?? 'root' : 'root')
  const variants = swapVariants(doc)
  // PARENTS-FIRST bone order. The editor doesn't care about array order (bones reference by
  // id), but Spine's readers resolve `parent` against only the bones parsed SO FAR — a child
  // appearing before its parent silently loses it and re-roots (the whole subtree drifts).
  // Reparenting / bone-splitting during editing produces exactly such orders.
  const sortedBones: typeof doc.bones = []
  {
    const seen = new Set<string>()
    const visit = (b: (typeof doc.bones)[number]) => {
      if (seen.has(b.id)) return
      seen.add(b.id)
      const p = b.parentId ? byId.get(b.parentId) : undefined
      if (p) visit(p)
      sortedBones.push(b)
    }
    for (const b of doc.bones) visit(b)
  }
  const boneIndex = new Map(sortedBones.map((b, i) => [b.id, i])) // for weighted-mesh bone refs

  const bones = sortedBones.map((b) => {
    const o: Record<string, unknown> = { name: b.name }
    if (b.parentId) o.parent = boneName(b.parentId)
    if (b.length) o.length = r3(b.length)
    const s = b.setup
    if (s.x) o.x = r3(s.x)
    if (s.y) o.y = r3(-s.y) // Spine +y is UP
    if (s.rotation) o.rotation = r3(-s.rotation) // Spine rotation is counter-clockwise
    if (s.scaleX !== 1) o.scaleX = r3(s.scaleX)
    if (s.scaleY !== 1) o.scaleY = r3(s.scaleY)
    if (s.shearX) o.shearX = r3(-s.shearX) // Spine shear is CCW, like rotation
    if (s.shearY) o.shearY = r3(-s.shearY)
    // Inheritance is encoded via an enum: `transform` in 3.8, renamed to `inherit` in 4.2.
    const noRot = b.inheritRotation === false, noScl = b.inheritScale === false
    const inheritKey = v42 ? 'inherit' : 'transform'
    if (noRot && noScl) o[inheritKey] = 'onlyTranslation'
    else if (noRot) o[inheritKey] = 'noRotationOrReflection'
    else if (noScl) o[inheritKey] = 'noScale'
    return o
  })

  // slots in draw order (back→front). Clip-mask slots are exported as Spine `clipping` attachments.
  const orderedSlots = [...doc.slots].sort((a, b) => a.order - b.order)
  const drawSlots = orderedSlots.filter((sl) => !sl.clip) // image-bearing slots
  const clipName = (sl: { name: string }) => sl.name + '_clip'
  const exName = exportImageNames(doc)
  const slots = orderedSlots.map((sl) => {
    const o: Record<string, unknown> = { name: sl.name, bone: boneName(sl.boneId) }
    if (sl.clip) { o.attachment = clipName(sl); return o }
    const imgName = sl.imageId ? exName.get(sl.imageId) ?? null : null
    // a hidden slot shows nothing by default (but its attachment still lives in the skin, so an
    // animation's attachment timeline can switch it on) — matches the editor's per-slot hide.
    if (imgName && !sl.hidden) o.attachment = imgName
    if (sl.color) o.color = hex8(sl.color)
    if (sl.darkColor) o.dark = hex6(sl.darkColor) // tint-black second colour
    if (sl.blend && sl.blend !== 'normal') o.blend = sl.blend
    return o
  })

  // Every image a slot can show = its setup image + every image its attachment (swap) timelines
  // key to, across all clips. They must ALL be attachments in the skin, otherwise Spine has nothing
  // to switch to and image swaps (blinks, look-around, lip-sync) silently do nothing.
  const slotImageIds = new Map<string, Set<string>>()
  for (const sl of drawSlots) {
    const set = new Set(sl.imageId ? [sl.imageId] : [])
    for (const id of Object.keys(sl.meshes ?? {})) set.add(id) // per-attachment meshes are showable
    slotImageIds.set(sl.id, set)
  }
  for (const anim of doc.animations) {
    for (const [slotId, track] of Object.entries(anim.attachmentTracks ?? {})) {
      const set = slotImageIds.get(slotId)
      if (!set) continue
      for (const k of track.keys) if (k.imageId) set.add(k.imageId)
    }
  }

  // deform-track keys present anywhere (composite: slotId, or `slotId@imageId` for a swap mesh) —
  // an FFD-animated unweighted mesh must export as a Spine mesh so the deform timeline has geometry.
  const deformKeys = new Set<string>()
  for (const anim of doc.animations) for (const id of Object.keys(anim.deformTracks ?? {})) deformKeys.add(id)

  // default skin — an attachment per image each slot can show: a Spine mesh when that image has a
  // mesh (weighted, deformed, or a deliberate per-attachment mesh), else a region by the slot offset.
  const attachments: Record<string, Record<string, unknown>> = {}
  for (const sl of drawSlots) {
    const ids = slotImageIds.get(sl.id)
    if (!ids || !ids.size) continue
    const off = sl.offset
    const region: Record<string, unknown> = {}
    for (const imgId of ids) {
      const asset = doc.images.find((i) => i.id === imgId)
      if (!asset) continue
      const attName = exName.get(imgId) ?? asset.name
      const mesh = meshForImage(sl, imgId)
      // weighted (skinned) mesh → Spine weighted mesh
      if (mesh?.weights) {
        region[attName] = weightedMeshAttachment(mesh, asset, boneIndex)
        continue
      }
      // unweighted mesh → export as a Spine mesh when it's FFD-animated, a non-setup (swap) image,
      // the slot has per-attachment meshes (a mesh-swap sequence), OR the setup vertices were
      // RESHAPED in the mesh editor (the sculpt IS the look — demoting to a region would ship
      // the raw unshaped art, which renders fine in the editor but wrong in every runtime).
      // Only a lone untouched setup grid stays a region (smaller).
      const isSetup = imgId === sl.imageId
      const hasDeform = deformKeys.has(deformTrackKey(sl, imgId))
      const slotHasSwapMeshes = !!(sl.meshes && Object.keys(sl.meshes).length)
      if (mesh && (hasDeform || !isSetup || slotHasSwapMeshes || isMeshReshaped(mesh, asset))) {
        region[attName] = unweightedMeshAttachment(mesh, asset, sl.offset)
        continue
      }
      const att: Record<string, unknown> = { width: asset.width, height: asset.height }
      if (off.x) att.x = r3(off.x)
      if (off.y) att.y = r3(-off.y)
      if (off.rotation) att.rotation = r3(-off.rotation)
      if (off.scaleX !== 1) att.scaleX = r3(off.scaleX)
      if (off.scaleY !== 1) att.scaleY = r3(off.scaleY)
      region[attName] = att
    }
    // per-key swap-offset VARIANTS: same art, its own placement, path'ed at the base region
    for (const v of variants.values()) {
      if (v.slotId !== sl.id) continue
      const asset = doc.images.find((i) => i.id === v.imageId)
      if (!asset) continue
      const base = exName.get(v.imageId) ?? asset.name
      const mesh = meshForImage(sl, v.imageId)
      if (mesh && !mesh.weights) {
        region[v.name] = { ...unweightedMeshAttachment(mesh, asset, v.offset), path: base }
        continue
      }
      const o = v.offset
      const att: Record<string, unknown> = { path: base, width: asset.width, height: asset.height }
      if (o.x) att.x = r3(o.x)
      if (o.y) att.y = r3(-o.y)
      if (o.rotation) att.rotation = r3(-o.rotation)
      if (o.scaleX !== 1) att.scaleX = r3(o.scaleX)
      if (o.scaleY !== 1) att.scaleY = r3(o.scaleY)
      region[v.name] = att
    }
    if (Object.keys(region).length) attachments[sl.name] = region
  }

  // clipping (mask) attachments — clip from this slot up to its end slot (or the last drawn slot).
  // Spine clipping vertices are bone-local (Y-flipped to Spine space); it has no inverse mode.
  const lastDrawName = drawSlots.length ? drawSlots[drawSlots.length - 1].name : null
  for (const sl of orderedSlots) {
    const clip = sl.clip
    if (!clip || clip.inverse || !clip.points || clip.points.length < 3) continue
    const endName = (clip.endSlotId && doc.slots.find((s) => s.id === clip.endSlotId)?.name) || lastDrawName
    const vertices: number[] = []
    for (const p of clip.points) vertices.push(r3(p.x), r3(-p.y)) // Spine +y is UP
    attachments[sl.name] = {
      [clipName(sl)]: { type: 'clipping', end: endName, vertexCount: clip.points.length, vertices },
    }
  }

  // point attachments — Spine keeps every attachment in a slot, so emit a synthetic (image-less)
  // slot per point, bound to its bone, carrying a `point` attachment. Runtimes read the point's
  // world transform (muzzle flash / spawn / trail origin). +y flips up; rotation is CCW like bones.
  const pointSlots: Record<string, unknown>[] = []
  for (const pt of doc.points ?? []) {
    pointSlots.push({ name: pt.name, bone: boneName(pt.boneId), attachment: pt.name })
    const a: Record<string, unknown> = { type: 'point' }
    if (pt.x) a.x = r3(pt.x)
    if (pt.y) a.y = r3(-pt.y)
    if (pt.rotation) a.rotation = r3(-pt.rotation)
    attachments[pt.name] = { [pt.name]: a }
  }

  // physics constraints (4.2, opt-in) — map each spring bone to a Spine PhysicsConstraint. The bone's
  // sway is then left OUT of the bake (physicsBones) so it isn't double-applied.
  const physicsBones = new Set<string>()
  const physics: Record<string, unknown>[] = []
  if (usePhysics) {
    let order = (doc.transformConstraints?.length ?? 0) + (doc.pathConstraints?.length ?? 0) + (doc.ikConstraints?.length ?? 0)
    for (const b of doc.bones) {
      const sp = b.spring
      if (!sp) continue
      physicsBones.add(b.id)
      const p: Record<string, unknown> = {
        name: `${b.name}-physics`,
        order: order++,
        bone: b.name,
        rotate: 1, // our springs act on rotation
        strength: r3(Math.max(20, Math.min(400, sp.stiffness * 11))),
        damping: r3(Math.max(0.1, Math.min(1, sp.damping / 5))),
        inertia: r3(Math.max(0, Math.min(1, sp.motion ?? 1))),
      }
      if (sp.wind) p.wind = r3(sp.wind * 100)
      if (sp.gravity) p.gravity = r3(sp.gravity)
      physics.push(p)
    }
  }

  const animations: Record<string, unknown> = {}
  for (const anim of doc.animations) animations[anim.name || 'animation'] = bakeAnimation(doc, anim, byId, version, physicsBones)

  // variant (mix-and-match) skins: each editor skin overrides specific slots' images. In Spine a
  // variant skin re-points the slot's DEFAULT attachment NAME to a different texture. For a plain
  // (region) slot that's a `path` override; for a MESHED slot we emit a LINKED MESH that shares the
  // default mesh's geometry, weights & deform and only swaps the texture (recolor-skin pattern).
  const extraSkins: { name: string; attachments: Record<string, Record<string, unknown>> }[] = []
  for (const sk of doc.skins ?? []) {
    const skAtt: Record<string, Record<string, unknown>> = {}
    for (const [slotId, imgId] of Object.entries(sk.attachments ?? {})) {
      if (!imgId) continue
      const slot = doc.slots.find((s) => s.id === slotId)
      if (!slot || slot.clip || slot.hidden) continue
      const defImg = slot.imageId ? doc.images.find((i) => i.id === slot.imageId) : null
      const ovImg = doc.images.find((i) => i.id === imgId)
      if (!defImg || !ovImg) continue // need a base attachment name to override
      // did the slot's setup image export as a MESH in the default skin? (mirrors the attachment loop)
      const setupIsMesh = !!slot.mesh && (!!slot.mesh.weights || deformKeys.has(deformTrackKey(slot, slot.imageId)) || !!(slot.meshes && Object.keys(slot.meshes).length) || isMeshReshaped(slot.mesh, defImg))
      const defName = exName.get(defImg.id) ?? defImg.name
      const ovName = exName.get(ovImg.id) ?? ovImg.name
      if (setupIsMesh) {
        skAtt[slot.name] = { [defName]: {
          type: 'linkedmesh', skin: 'default', parent: defName,
          path: ovName, width: ovImg.width, height: ovImg.height, deform: false,
        } }
        continue
      }
      const off = sk.offsets?.[slotId] ?? slot.offset // a skin can carry its own placement (Spine imports do)
      const att: Record<string, unknown> = { path: ovName, width: ovImg.width, height: ovImg.height }
      if (off.x) att.x = r3(off.x)
      if (off.y) att.y = r3(-off.y)
      if (off.rotation) att.rotation = r3(-off.rotation)
      if (off.scaleX !== 1) att.scaleX = r3(off.scaleX)
      if (off.scaleY !== 1) att.scaleY = r3(off.scaleY)
      skAtt[slot.name] = { [defName]: att }
    }
    if (Object.keys(skAtt).length) extraSkins.push({ name: sk.name, attachments: skAtt })
  }

  // event TYPE registry: one entry per distinct event name, holding its default payload (the
  // first occurrence's values) — required by the Spine format alongside each timeline instance.
  const events: Record<string, Record<string, unknown>> = {}
  for (const a of doc.animations) {
    for (const ev of a.events ?? []) {
      if (events[ev.name]) continue
      const d: Record<string, unknown> = {}
      if (ev.intValue) d.int = ev.intValue
      if (ev.floatValue) d.float = ev.floatValue
      if (ev.stringValue) d.string = ev.stringValue
      if (ev.audioName) {
        d.audio = ev.audioName
        if (ev.volume !== undefined && ev.volume !== 1) d.volume = r3(ev.volume)
        if (ev.balance) d.balance = r3(ev.balance)
      }
      events[ev.name] = d
    }
  }

  return {
    skeleton: { spine: v42 ? '4.2.0' : '3.8.99', images: './', audio: '' },
    bones,
    slots: [...slots, ...pointSlots],
    ...(Object.keys(events).length ? { events } : {}),
    skins: [{ name: 'default', attachments }, ...extraSkins],
    ...(physics.length ? { physics } : {}),
    animations,
  }
}

/** Bake one clip into Spine bone timelines (relative to setup) + slot color/attachment timelines. */
function bakeAnimation(doc: SkeletonDoc, anim: Animation, byId: Map<string, { setup: Transform }>, version: SpineVersion = '3.8', physicsBones?: Set<string>): Record<string, unknown> {
  const v42 = version === '4.2'
  const fps = doc.fps && doc.fps > 0 ? doc.fps : 30
  const frames = Math.max(2, Math.round(anim.duration * fps) + 1)
  const times = Array.from({ length: frames }, (_, i) => Math.min(anim.duration, i / fps))
  const springs = springSequence(doc, anim, times)
  const samples = times.map((t, i) => {
    const locals = constrainedLocals(doc, anim, t)
    const ov = springs[i]
    // skip bones exported as live physics constraints — Spine re-simulates their sway at runtime,
    // so baking it here too would double the motion
    if (ov) for (const [id, rot] of ov) { if (physicsBones?.has(id)) continue; const l = locals.get(id); if (l) locals.set(id, { ...l, rotation: rot }) }
    return locals
  })

  const bonesOut: Record<string, unknown> = {}
  for (const b of doc.bones) {
    const setup = byId.get(b.id)!.setup
    // the RAW keyed transform per frame (constrainedLocals decomposes the world matrix, which can't
    // recover shear or which axis a mirror was keyed on)
    const rawSeq = times.map((t) => (anim.tracks[b.id] ? sampleTrack(anim, b.id, t, setup) : setup))
    // decompose() always returns a positive scaleX, so a bone keyed scaleX -1 comes back as rotation+180
    // with a negative scaleY. Both forms are the same pose, but when a sway crosses 0° that angle crosses
    // ±180 and the runtime would sweep the bone through 0° between two keys (children flip upside down).
    // Put the mirror back on the keyed axis: negating both scales is exactly a 180° turn.
    const seq = samples.map((s, i) => {
      const l = s.get(b.id) ?? setup, raw = rawSeq[i]
      return l.scaleX * raw.scaleX < 0 && l.scaleY * raw.scaleY < 0 ? { ...l, rotation: l.rotation + 180, scaleX: -l.scaleX, scaleY: -l.scaleY } : l
    })
    // Spine timeline values are RELATIVE to setup: rotate/translate are deltas, scale is a ratio.
    // Rotation is unwrapped frame to frame: the runtime interpolates key values literally, so wrapping
    // at ±180 would spin a bone the long way round between two keys (full turns ran backwards).
    let prevAngle = 0
    const rotate = seq.map((l, i) => {
      let angle = normDeg(-(l.rotation - setup.rotation))
      if (i > 0) angle += 360 * Math.round((prevAngle - angle) / 360)
      prevAngle = angle
      return { time: rt4(times[i]), angle: r3(angle) }
    })
    const translate = seq.map((l, i) => ({ time: rt4(times[i]), x: r3(l.x - setup.x), y: r3(-(l.y - setup.y)) }))
    const scale = seq.map((l, i) => ({ time: rt4(times[i]), x: r3(setup.scaleX ? l.scaleX / setup.scaleX : l.scaleX), y: r3(setup.scaleY ? l.scaleY / setup.scaleY : l.scaleY) }))
    // shear comes from the raw keyframe values; Spine shear is a CCW delta from setup, like rotate.
    const shear = rawSeq.map((l, i) => ({ time: rt4(times[i]), x: r3(-((l.shearX ?? 0) - (setup.shearX ?? 0))), y: r3(-((l.shearY ?? 0) - (setup.shearY ?? 0))) }))
    const out: Record<string, unknown> = {}
    // 4.2 renamed the rotate keyframe field from `angle` to `value`.
    if (varies(rotate, (k) => k.angle)) {
      const r = trim(rotate)
      out.rotate = v42 ? r.map(({ angle, ...rest }) => ({ ...rest, value: angle })) : r
    }
    if (varies(translate, (k) => k.x + k.y * 1.7)) out.translate = trim(translate)
    if (varies(scale, (k) => k.x + k.y * 1.7, 1e-4)) out.scale = trim(scale)
    if (varies(shear, (k) => k.x + k.y * 1.7)) out.shear = trim(shear)
    if (Object.keys(out).length) bonesOut[b.name] = out
  }

  const slotsOut: Record<string, unknown> = {}
  const slotName = new Map(doc.slots.map((s) => [s.id, s.name]))
  const exName = exportImageNames(doc) // deduped attachment names (must match the skin + atlas)
  // colour timelines. A slot with a dark (tint-black) colour exports a TWO-COLOUR timeline
  // (`rgba2` in 4.2 / `twoColor` in 3.8) carrying both light + dark per key; otherwise single colour.
  const WHITE_C = { r: 1, g: 1, b: 1, a: 1 }, BLACK_C = { r: 0, g: 0, b: 0, a: 1 }
  type ColKey = { time: number; r: number; g: number; b: number; a: number; easing?: string }
  const sampleCol = (keys: ColKey[], t: number, base: { r: number; g: number; b: number; a: number }) => {
    if (!keys.length) return base
    if (t <= keys[0].time) return keys[0]
    if (t >= keys[keys.length - 1].time) return keys[keys.length - 1]
    let i = 0; while (i < keys.length - 1 && keys[i + 1].time <= t) i++
    const a = keys[i], b = keys[i + 1], u = (t - a.time) / ((b.time - a.time) || 1)
    return { r: a.r + (b.r - a.r) * u, g: a.g + (b.g - a.g) * u, b: a.b + (b.b - a.b) * u, a: a.a + (b.a - a.a) * u }
  }
  // swap-key FADES: the editor crossfades attachments over `fade` seconds, but the Spine
  // format has no swap fades. When the fade is against NOTHING (blinks / pop-ins:
  // null→image or image→null) the SAME look IS expressible as slot alpha — bake it:
  // fade-in ramps alpha 0→1 after the swap; fade-out DELAYS the null key by the fade and
  // ramps 1→0 so the art still exists while fading. A crossfade between two real images
  // can't be represented (one slot = one attachment) and stays a snap.
  type FadeSeg = { t0: number; t1: number; a0: number; a1: number }
  const fadeSegs = new Map<string, FadeSeg[]>()
  const swapKeysOut = new Map<string, { time: number; name: string | null }[]>()
  const variants = swapVariants(doc)
  const imgName = (id: string | null) => (id ? exName.get(id) ?? null : null)
  // a key with its own placement references its attachment VARIANT (see swapVariants)
  const keyAttName = (slotId: string, k: { imageId: string | null; offset?: Transform }) =>
    k.imageId && k.offset ? variants.get(swapVariantKey(slotId, k.imageId, k.offset))?.name ?? imgName(k.imageId) : imgName(k.imageId)
  for (const [slotId, track] of Object.entries(anim.attachmentTracks ?? {})) {
    if (!slotName.get(slotId) || !track.keys.length) continue
    const slot = doc.slots.find((s) => s.id === slotId)
    const setupId = slot && !slot.hidden ? slot.imageId : null
    const keys = [...track.keys].sort((a, b) => a.time - b.time)
    const out: { time: number; name: string | null }[] = []
    const segs: FadeSeg[] = []
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      const prevId = i > 0 ? keys[i - 1].imageId : setupId
      const nextT = i + 1 < keys.length ? keys[i + 1].time : anim.duration
      const fade = Math.max(0, Math.min(k.fade ?? 0, (nextT - k.time) * 0.999))
      let t = k.time
      if (fade > 0.001) {
        if (k.imageId && !prevId) segs.push({ t0: k.time, t1: k.time + fade, a0: 0, a1: 1 })
        else if (!k.imageId && prevId) {
          t = k.time + fade
          segs.push({ t0: k.time, t1: t, a0: 1, a1: 0 })
        }
      }
      out.push({ time: t, name: keyAttName(slotId, k) })
    }
    swapKeysOut.set(slotId, out)
    if (segs.length) fadeSegs.set(slotId, segs)
  }
  const fadeAlphaAt = (slotId: string, t: number) => {
    for (const s of fadeSegs.get(slotId) ?? []) {
      if (t >= s.t0 && t <= s.t1) return s.a0 + ((s.a1 - s.a0) * (t - s.t0)) / (s.t1 - s.t0 || 1)
    }
    return 1
  }

  // EASED colour ramps: Spine colour keys interpolate linearly (we only emit `stepped`),
  // so an easeIn/easeOut fade would change shape in the export. Subdivide eased segments
  // at the bake grid — the runtime's linear steps then trace the editor's curve.
  const bakeFps = doc.fps && doc.fps > 0 ? doc.fps : 30
  const expandEased = (keys: ColKey[]): ColKey[] => {
    if (keys.length < 2) return keys
    const out: ColKey[] = []
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      out.push(k)
      const n = keys[i + 1]
      if (!n) break
      const e = k.easing
      if (!e || e === 'linear' || e === 'step') continue
      for (let t = Math.floor(k.time * bakeFps + 1) / bakeFps; t < n.time - 1e-6; t += 1 / bakeFps) {
        if (t <= k.time + 1e-6) continue
        const u = applyEasing(e as never, (t - k.time) / (n.time - k.time), (k as { bezier?: [number, number, number, number] }).bezier)
        out.push({
          time: rt4(t),
          r: k.r + (n.r - k.r) * u, g: k.g + (n.g - k.g) * u,
          b: k.b + (n.b - k.b) * u, a: k.a + (n.a - k.a) * u,
          easing: 'linear',
        })
      }
    }
    return out
  }

  const colorSlotIds = new Set([
    ...Object.keys(anim.colorTracks ?? {}),
    ...Object.keys(anim.darkColorTracks ?? {}),
    ...fadeSegs.keys(),
  ])
  for (const slotId of colorSlotIds) {
    const name = slotName.get(slotId)
    const slot = doc.slots.find((s) => s.id === slotId)
    if (!name || !slot) continue
    const lightKeys = expandEased((anim.colorTracks?.[slotId]?.keys ?? []) as ColKey[])
    const darkKeys = expandEased((anim.darkColorTracks?.[slotId]?.keys ?? []) as ColKey[])
    const segTimes = (fadeSegs.get(slotId) ?? []).flatMap((s) => [s.t0, s.t1])
    if (slot.darkColor || darkKeys.length) {
      const times = [...new Set([...lightKeys.map((k) => k.time), ...darkKeys.map((k) => k.time), ...segTimes])].sort((a, b) => a - b)
      if (!times.length) continue
      const setupLight = slot.color ?? WHITE_C, setupDark = slot.darkColor ?? BLACK_C
      const keys = times.map((t) => {
        const lk = lightKeys.find((k) => Math.abs(k.time - t) < 1e-4)
        const c = sampleCol(lightKeys, t, setupLight)
        return { time: r3(t), light: hex8({ ...c, a: c.a * fadeAlphaAt(slotId, t) }), dark: hex6(sampleCol(darkKeys, t, setupDark)), ...(lk?.easing === 'step' ? { curve: 'stepped' as const } : {}) }
      })
      slotsOut[name] = { ...(slotsOut[name] as object), [v42 ? 'rgba2' : 'twoColor']: keys }
    } else if (lightKeys.length || segTimes.length) {
      const setupLight = slot.color ?? WHITE_C
      const times = [...new Set([...lightKeys.map((k) => k.time), ...segTimes])].sort((a, b) => a - b)
      const keys = times.map((t) => {
        const lk = lightKeys.find((k) => Math.abs(k.time - t) < 1e-4)
        const c = sampleCol(lightKeys, t, setupLight)
        return { time: r3(t), color: hex8({ ...c, a: c.a * fadeAlphaAt(slotId, t) }), ...(lk?.easing === 'step' ? { curve: 'stepped' as const } : {}) }
      })
      slotsOut[name] = { ...(slotsOut[name] as object), [v42 ? 'rgba' : 'color']: keys }
    }
  }
  // attachment (image-swap) timelines (fade-out null keys already delayed above)
  for (const [slotId, keys] of swapKeysOut) {
    const name = slotName.get(slotId)!
    slotsOut[name] = { ...(slotsOut[name] as object), attachment: keys.map((k) => ({ time: r3(k.time), name: k.name })) }
  }

  // FFD (free-form deform) timelines → Spine `deform`. Per key, store each vertex's offset from the
  // setup mesh, in the same bone-local/Y-flipped space the unweighted mesh attachment uses.
  const deformOut: Record<string, Record<string, unknown>> = {}
  for (const [key, track] of Object.entries(anim.deformTracks ?? {})) {
    // key is `slotId` (setup mesh) or `slotId@imageId` (a swap-image mesh)
    const at = key.indexOf('@')
    const slotId = at >= 0 ? key.slice(0, at) : key
    const imgId = (at >= 0 ? key.slice(at + 1) : null) ?? track.imageId ?? null
    const slot = doc.slots.find((s) => s.id === slotId)
    if (!slot || !track.keys.length) continue
    const targetImg = imgId ?? slot.imageId
    const mesh = meshForImage(slot, targetImg)
    if (!mesh) continue
    const name = slotName.get(slotId)
    const asset = targetImg ? doc.images.find((i) => i.id === targetImg) : null
    if (!name || !asset) continue
    const M = transformToMatrix(slot.offset)
    const setup = mesh.vertices
    const setupWorld = computeWorldMatrices(doc.bones, resolveLocals(doc.bones, null, 0))
    const bind = multiply(setupWorld.get(slot.boneId)!, M)
    // Bake easing through the same deform sampler as the editor. Preserve exact key
    // times and stepped segments so sharp attachment changes do not drift.
    const deformTimes = [...new Set([...times, ...track.keys.map(k => k.time)])].sort((a,b) => a-b)
    const keys = deformTimes.map(time => {
      const previous = [...track.keys].reverse().find(k => k.time <= time)
      const k = {time, vertices: resolveDeformPosed(doc, anim, key, time, setup), easing: previous?.easing}
      const verts: number[] = []
      for (let i = 0; i < setup.length; i++) {
        const kv = k.vertices[i] ?? setup[i]
        const dx = kv.x - setup[i].x, dy = kv.y - setup[i].y
        if (mesh.weights) {
          const valid = (mesh.weights[i] ?? []).filter(w => setupWorld.has(w.boneId))
          if (!valid.length || valid.reduce((n,w) => n+w.weight,0) <= 1e-6) verts.push(0,0)
          else for (const influence of valid) {
            const map = multiply(invert(setupWorld.get(influence.boneId)!), bind)
            verts.push(r3(map[0]*dx + map[2]*dy), r3(-(map[1]*dx + map[3]*dy)))
          }
        } else verts.push(r3(M[0]*dx + M[2]*dy), r3(-(M[1]*dx + M[3]*dy)))
      }
      const o: Record<string, unknown> = { time: r3(k.time), vertices: verts }
      if (k.easing === 'step') o.curve = 'stepped'
      return o
    })
    deformOut[name] = { ...(deformOut[name] as object), [exName.get(asset.id) ?? asset.name]: keys }
  }

  const result: Record<string, unknown> = {}
  if (Object.keys(bonesOut).length) result.bones = bonesOut
  if (Object.keys(slotsOut).length) result.slots = slotsOut
  // FFD timelines: Spine 4.x renamed the animation section from `deform` to `attachments` and
  // nests each frame list under a `deform` timeline key — the 4.2 reader silently IGNORES the old
  // 3.8-style `deform` section, so emitting the right shape per version is load-bearing.
  if (Object.keys(deformOut).length) {
    if (v42) {
      const att: Record<string, Record<string, { deform: unknown }>> = {}
      for (const [slotName, perAtt] of Object.entries(deformOut)) {
        att[slotName] = {}
        for (const [attName, keys] of Object.entries(perAtt)) att[slotName][attName] = { deform: keys }
      }
      result.attachments = { default: att }
    } else {
      result.deform = { default: deformOut }
    }
  }

  // draw-order timeline → Spine `draworder`. Spine stores per-frame OFFSETS relative to the setup
  // slot order; for each slot that moved, offset = (its index in the keyed order) − (its setup index),
  // emitted in ascending setup-index order (which Spine's reconstruction algorithm requires).
  const dot = anim.drawOrderTrack
  if (dot?.keys?.length) {
    const setupIds = [...doc.slots].sort((a, b) => a.order - b.order).map((s) => s.id)
    const setupIdx = new Map(setupIds.map((id, i) => [id, i]))
    const draworder = dot.keys.map((k) => {
      // the desired order comes from the ENGINE's own resolver at this key, and EVERY slot
      // gets an explicit offset entry: Spine's reader reconstructs partial offset lists via
      // an unchanged-slot fill heuristic that scrambles multi-slot permutations — a full
      // entry list pins every position exactly. (Entries must ascend by setup index.)
      const desiredIdx = new Map(orderedSlots(doc.slots, anim, k.time + 1e-4).map((s, i) => [s.id, i]))
      const offsets: { slot: string; offset: number }[] = []
      let changed = false
      for (const id of setupIds) {
        const ti = desiredIdx.get(id)
        if (ti == null) continue
        const off = ti - setupIdx.get(id)!
        if (off !== 0) changed = true
        offsets.push({ slot: slotName.get(id) ?? id, offset: off })
      }
      return changed ? { time: r3(k.time), offsets } : { time: r3(k.time) }
    })
    // 4.2 uses camelCase `drawOrder`; 3.8 used lowercase `draworder`.
    if (draworder.length) result[v42 ? 'drawOrder' : 'draworder'] = draworder
  }

  // named events → Spine `events` timeline. Each instance carries its own payload values (rather
  // than relying on the skeleton-level event default + per-instance diff) so any runtime reads the
  // right int/float/string/audio straight off the timeline entry.
  if (anim.events?.length) {
    result.events = anim.events.map((ev) => {
      const e: Record<string, unknown> = { time: r3(ev.time), name: ev.name }
      if (ev.intValue) e.int = ev.intValue
      if (ev.floatValue) e.float = ev.floatValue
      if (ev.stringValue) e.string = ev.stringValue
      if (ev.audioName) {
        e.audio = ev.audioName
        if (ev.volume !== undefined && ev.volume !== 1) e.volume = r3(ev.volume)
        if (ev.balance) e.balance = r3(ev.balance)
      }
      return e
    })
  }

  return result
}

/** Does the timeline actually change? (else we omit it to keep the file small). */
function varies<T>(keys: T[], val: (k: T) => number, eps = 1e-3): boolean {
  let lo = Infinity, hi = -Infinity
  for (const k of keys) { const v = val(k); if (v < lo) lo = v; if (v > hi) hi = v }
  return hi - lo > eps
}
/** Drop interior keys the runtime's linear interpolation reproduces anyway, shrinking dense
 * bakes. The chord test runs from the last KEPT key over EVERY skipped sample — a per-triplet
 * test cascade-deletes slow eased curves (each step looks locally linear, the whole span
 * doesn't), which flattened eases into straight lines in exports. Total deviation ≤ 1e-3. */
function trim<T extends { time: number }>(keys: T[]): T[] {
  if (keys.length <= 2) return keys
  const props = Object.keys(keys[0]).filter((p) => p !== 'time' && p !== 'curve')
  const out: T[] = [keys[0]]
  let ai = 0 // index of the last kept key
  for (let i = 1; i < keys.length - 1; i++) {
    const a = keys[ai] as Record<string, number>
    const c = keys[i + 1] as Record<string, number>
    let allOnChord = true
    for (let j = ai + 1; j <= i && allOnChord; j++) {
      const b = keys[j] as Record<string, number>
      const tt = (b.time - a.time) / (c.time - a.time || 1)
      allOnChord = props.every((p) => {
        const bv = b[p]
        return typeof bv !== 'number' || Math.abs(bv - (a[p] + (c[p] - a[p]) * tt)) < 1e-3
      })
    }
    if (!allOnChord) {
      out.push(keys[i])
      ai = i
    }
  }
  out.push(keys[keys.length - 1])
  return out
}

export interface AtlasPage {
  name: string
  pngBlob: Blob
  pngDataUrl: string
}

/**
 * Build the packed atlas: one or more PNG pages (blob + data URL each, capped at
 * `maxPageSize` so a single texture never exceeds the safe GPU baseline) + the Spine
 * `.atlas` text describing every page. `scale` supersamples the texture (the PNG and the
 * `.atlas` region coords grow ×scale) while the skeleton .json keeps logical attachment
 * sizes — so the runtime samples a higher-res texture and draws it at logical size: a
 * high-DPI / retina texture.
 */
export async function buildSpineAtlas(
  doc: SkeletonDoc,
  baseName: string,
  scale = 1,
  maxPageSize = 2048,
): Promise<{ pages: AtlasPage[]; atlas: string }> {
  const pad = 2
  const S = Math.max(1, Math.round(scale))
  // pack ONLY images the skeleton references — library source/reference art would bloat
  // the pages and re-introduce name-collision hazards — and name regions from the same
  // deduped map the skeleton uses, so every attachment resolves to ITS OWN texture.
  const used = referencedImageIds(doc)
  const exName = exportImageNames(doc)
  const layouts = packImagesMultiPage(doc.images.filter((i) => used.has(i.id)), pad, maxPageSize, maxPageSize)
  const loadImg = (src: string) =>
    new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src })

  let atlas = ''
  const pages: AtlasPage[] = []
  for (let pi = 0; pi < layouts.length; pi++) {
    const layout = layouts[pi]
    const pageName = pi === 0 ? `${baseName}.png` : `${baseName}_${pi + 1}.png`
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, layout.width * S)
    canvas.height = Math.max(1, layout.height * S)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    // a blank line is what the official Spine atlas reader uses to detect a new page — it
    // does NOT sniff the ".png" suffix the way our own lenient importer does, so without
    // this separator every page after the first gets mis-parsed as more regions of page 1.
    if (pi > 0) atlas += '\n'
    atlas += `${pageName}\nsize: ${layout.width * S},${layout.height * S}\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n`
    for (const p of layout.placements) {
      const asset = doc.images.find((i) => i.id === p.id)
      if (!asset) continue
      const img = await loadImg(asset.src)
      // bleed each part's edge colour into its padding ring so linear filtering in the
      // runtime doesn't sample transparent black at the seams (the "fuzzy edge" halo).
      const tile = extrudeTile(img, asset.width, asset.height, pad)
      ctx.drawImage(tile, p.x * S, p.y * S, tile.width * S, tile.height * S)
      atlas += `${exName.get(asset.id) ?? asset.name}\n  rotate: false\n  xy: ${(p.x + pad) * S}, ${(p.y + pad) * S}\n  size: ${asset.width * S}, ${asset.height * S}\n  orig: ${asset.width * S}, ${asset.height * S}\n  offset: 0, 0\n  index: -1\n`
    }
    const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'))
    const pngDataUrl = canvas.toDataURL('image/png')
    pages.push({ name: pageName, pngBlob, pngDataUrl })
  }
  return { pages, atlas }
}

/** A self-contained test page (Pixi + pixi-spine from a CDN, all data embedded inline) so the
 *  user can double-click and SEE the export render — no server, no fetch (browsers block
 *  file:// fetches). Has clip buttons + a fit-to-view camera + a visible error area. */
type Mix = { default: number; pairs: { from: string; to: string; duration: number }[] }

export function buildTestHtml(
  name: string,
  skel: Record<string, unknown>,
  atlas: string,
  pages: { name: string; pngDataUrl: string }[],
  mix?: Mix,
  version: SpineVersion = '3.8',
): string {
  if (version === '4.2') return buildTestHtmlV8(name, skel, atlas, pages, mix)
  const safe = (s: string) => s.replace(/<\//g, '<\\/')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${name} — Spine test</title>
<style>
  body{margin:0;background:#15151f;color:#cdd6e0;font:14px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:18px}
  h3{margin:0;font-weight:600}
  #stage canvas{background:repeating-conic-gradient(#23232f 0 25%,#1b1b26 0 50%) 50%/24px 24px;border:1px solid #333a48;border-radius:10px}
  #bar{display:flex;gap:7px;flex-wrap:wrap;justify-content:center;max-width:620px}
  button{background:#222c3a;color:#cdd6e0;border:1px solid #344056;border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit}
  button:hover{background:#2c3950}
  #err{color:#ff8a7a;font-size:13px;max-width:600px;text-align:center;white-space:pre-wrap}
  .muted{color:#6a7585;font-size:12px}
</style></head><body>
<h3>${name} — pixi-spine test</h3>
<div id="stage"></div>
<div id="bar"></div>
<div class="muted">Embedded preview · if a part looks flipped or offset, tell the exporter author.</div>
<div class="muted">Made with <a href="https://www.keyframe.it.com" style="color:#5aa9e6">Keyframe.it</a> — free 2D skeletal animation in your browser.</div>
<div id="err"></div>
<!-- Pixi 6 + pixi-spine 3.x. Loaded through Pixi's own loader so the bundle's Spine version is
     auto-detected (the right runtime parser is picked) and atlas+texture are supplied inline. -->
<script src="https://pixijs.download/v6.5.10/pixi.min.js"></script>
<script src="https://unpkg.com/pixi-spine@3.1.2/dist/pixi-spine.umd.js"></script>
<script>
const SKEL = ${safe(JSON.stringify(skel))};
const ATLAS = ${safe(JSON.stringify(atlas))};
const PAGES = ${safe(JSON.stringify(pages))};
const MIX = ${safe(JSON.stringify(mix ?? { default: 0, pairs: [] }))};
function fail(m){ document.getElementById('err').textContent = m; }
function applyMix(spine){
  // Spine crossfade times live at runtime (AnimationStateData), not in the .json
  try { var sd = spine.state.data;
    if (MIX.default) sd.defaultMix = MIX.default;
    (MIX.pairs || []).forEach(function(p){ try { sd.setMix(p.from, p.to, p.duration); } catch(e){} });
  } catch(e){}
}
function show(spine, data, app){
  applyMix(spine);
  app.stage.addChild(spine);
  // Fit the camera to the WHOLE clip, not one frame — a clip keyed from a tiny scale
  // (a "pop") must not zoom the camera into its first frame. Union of sampled bounds.
  function measureClip(n){
    try {
      var st = spine.state;
      var anim = spine.skeleton.data.findAnimation(n);
      if (!anim || !(anim.duration > 0)) return null;
      var steps = 30, minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      st.clearTracks(); spine.skeleton.setToSetupPose(); st.setAnimation(0, n, false);
      for (var i = 0; i <= steps; i++){
        spine.update(i ? anim.duration/steps : 0); // advances state + syncs the pixi children
        var b = spine.getLocalBounds();
        if (b.width > 0 && b.height > 0){ minX = Math.min(minX, b.x); minY = Math.min(minY, b.y); maxX = Math.max(maxX, b.x + b.width); maxY = Math.max(maxY, b.y + b.height); }
      }
      st.clearTracks(); spine.skeleton.setToSetupPose();
      if (maxX <= minX) return null;
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }; // already pixi coords
    } catch(e){ window.__kfFitErr = String(e); return null; }
  }
  function fit(b){
    b = b || spine.getLocalBounds();
    var w = b.width || 1, h = b.height || 1;
    var sc = Math.min(460/w, 460/h, 2.5); // cap upscale so tiny art doesn't blur to fill
    window.__kfFit = { x: b.x, y: b.y, w: w, h: h, scale: sc }; // debug aid for bug reports
    spine.scale.set(sc);
    spine.position.set(310 - (b.x + w/2)*sc, 285 - (b.y + h/2)*sc);
  }
  var bar = document.getElementById('bar');
  var names = data.animations.map(function(a){ return a.name; });
  function play(n){ var u = measureClip(n); spine.state.setAnimation(0, n, true);
    Array.prototype.forEach.call(bar.children, function(c){ c.style.background = c.textContent===n ? '#4f93f7' : '#222c3a'; c.style.color = c.textContent===n ? '#08111f' : '#cdd6e0'; });
    if (u) fit(u); else requestAnimationFrame(function(){ fit(); }); }
  names.forEach(function(n){ var btn=document.createElement('button'); btn.textContent=n; btn.onclick=function(){play(n);}; bar.appendChild(btn); });
  if(names.length) play(names[0]); else { bar.innerHTML='<span class="muted">No animations (rig only — setup pose).</span>'; fit(); }
}
function loadImg(src){ return new Promise(function(res, rej){ var im = new Image(); im.onload = function(){ res(im); }; im.onerror = rej; im.src = src; }); }
window.addEventListener('load', function(){
  (async function(){
  try{
    if(!window.PIXI){ return fail('Pixi failed to load from the CDN (are you online?).'); }
    if(!PIXI.spine || !PIXI.spine.Spine){ return fail('pixi-spine failed to load from the CDN (are you online?).'); }
    var app = new PIXI.Application({width:620,height:560,backgroundAlpha:0,antialias:true});
    document.getElementById('stage').appendChild(app.view);
    // load every atlas page's texture, then hand the runtime its own low-level
    // TextureAtlas(text, textureLoader) loader so N pages resolve uniformly
    var pageTex = {};
    for (var i = 0; i < PAGES.length; i++) {
      var p = PAGES[i];
      var im = await loadImg(p.pngDataUrl);
      pageTex[p.name] = PIXI.Texture.from(im).baseTexture;
    }
    var spineAtlas = new PIXI.spine.TextureAtlas(ATLAS, function(line, cb){ cb(pageTex[line]); });
    var parser = new PIXI.spine.SpineParser().createJsonParser();
    var spineData = parser.readSkeletonData(spineAtlas, SKEL);
    show(new PIXI.spine.Spine(spineData), spineData, app);
  }catch(e){ fail('Error: ' + (e && e.message || e)); }
  })();
});
</script></body></html>`
}

// Pinned, verified-together CDN pair for the generated 4.2 test page. Floating versions
// ("pixi.js@8" + "spine-pixi-v8@4.2" via esm.sh import maps) broke in the wild: esm.sh
// served two pixi instances and extension registration collided ("Extension type batcher
// already has a handler"). The IIFE builds + one global PIXI can't double-register —
// spine's iife resolves pixi via require("pixi.js"), which the inline shim provides.
const TEST42_PIXI = '8.19.0'
const TEST42_SPINE = '4.2.119'

/** Self-contained preview for the 4.2 export: Pixi v8 + @esotericsoftware/spine-pixi-v8
 *  (pinned IIFE builds from jsDelivr), all data embedded inline. Builds the SkeletonData
 *  from the inline atlas + texture (no fetch) — the same loader path verified against the
 *  runtime. */
function buildTestHtmlV8(
  name: string,
  skel: Record<string, unknown>,
  atlas: string,
  pages: { name: string; pngDataUrl: string }[],
  mix?: Mix,
): string {
  const safe = (s: string) => s.replace(/<\//g, '<\\/')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${name} — Spine 4.2 (Pixi v8) test</title>
<style>
  body{margin:0;background:#15151f;color:#cdd6e0;font:14px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;gap:12px;padding:18px}
  h3{margin:0;font-weight:600}
  #stage canvas{background:repeating-conic-gradient(#23232f 0 25%,#1b1b26 0 50%) 50%/24px 24px;border:1px solid #333a48;border-radius:10px}
  #bar{display:flex;gap:7px;flex-wrap:wrap;justify-content:center;max-width:620px}
  button{background:#222c3a;color:#cdd6e0;border:1px solid #344056;border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit}
  button:hover{background:#2c3950}
  #err{color:#ff8a7a;font-size:13px;max-width:600px;text-align:center;white-space:pre-wrap}
  .muted{color:#6a7585;font-size:12px}
</style></head><body>
<h3>${name} — Spine 4.2 · Pixi v8 test</h3>
<div id="stage"></div>
<div id="bar"></div>
<div class="muted">Embedded preview · Pixi v8 + spine-pixi-v8 loaded from a CDN (needs internet).</div>
<div class="muted">Made with <a href="https://www.keyframe.it.com" style="color:#5aa9e6">Keyframe.it</a> — free 2D skeletal animation in your browser.</div>
<div id="err"></div>
<script crossorigin="anonymous" src="https://cdn.jsdelivr.net/npm/pixi.js@${TEST42_PIXI}/dist/pixi.min.js"></script>
<script>/* the spine iife build resolves pixi via require("pixi.js") — hand it the global */
window.require = function(m){ if (m === 'pixi.js') return window.PIXI; throw new Error('module ' + m); };</script>
<script crossorigin="anonymous" src="https://cdn.jsdelivr.net/npm/@esotericsoftware/spine-pixi-v8@${TEST42_SPINE}/dist/iife/spine-pixi-v8.js"></script>
<script type="module">
const SKEL = ${safe(JSON.stringify(skel))};
const ATLAS = ${safe(JSON.stringify(atlas))};
const PAGES = ${safe(JSON.stringify(pages))};
const MIX = ${safe(JSON.stringify(mix ?? { default: 0, pairs: [] }))};
const fail = (m) => { document.getElementById('err').textContent = m; };
try {
  if (!window.PIXI) throw new Error('Pixi failed to load from the CDN (are you online?)');
  if (!window.spine) throw new Error('spine-pixi-v8 failed to load from the CDN (are you online?)');
  const { Application, Texture, Container } = window.PIXI;
  const { Spine, SpineTexture, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } = window.spine;

  const app = new Application();
  await app.init({ width: 620, height: 560, backgroundAlpha: 0, antialias: true });
  document.getElementById('stage').appendChild(app.canvas);

  // load every atlas page's texture, then map it onto its matching parsed page by name —
  // supports any number of pages, not just one
  const pageTex = {};
  for (const p of PAGES) {
    const img = new Image();
    // onload, not decode(): Image.decode() can stall indefinitely in some embedded /
    // headless contexts, and a loaded data-URL image is already texture-ready
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = p.pngDataUrl; });
    pageTex[p.name] = SpineTexture.from(Texture.from(img).source);
  }
  const atlasObj = new TextureAtlas(ATLAS);
  for (const page of atlasObj.pages) { const t = pageTex[page.name]; if (t) page.setTexture(t); }
  const data = new SkeletonJson(new AtlasAttachmentLoader(atlasObj)).readSkeletonData(SKEL);

  const spine = new Spine(data);
  // crossfade times live at runtime (AnimationStateData), not in the .json
  try { if (MIX.default) spine.state.data.defaultMix = MIX.default;
    (MIX.pairs||[]).forEach(p => { try { spine.state.data.setMix(p.from, p.to, p.duration); } catch(e){} }); } catch(e){}

  const wrap = new Container();
  wrap.addChild(spine);
  app.stage.addChild(wrap);
  window.__kfApp = app; window.__kfSpine = spine; // debug aids for bug reports

  // Fit the camera to the WHOLE clip, not a single frame: a clip that starts tiny (a
  // "pop" keyed from scale 0.08) used to be measured at its first frame, so the camera
  // zoomed ~70x and the animation played gigantic. Sample skeleton bounds across the
  // clip and fit the union.
  const measureClip = (name) => {
    try {
      const sk = spine.skeleton, st = spine.state;
      const anim = sk.data.findAnimation(name);
      if (!anim || !(anim.duration > 0)) return null;
      const off = new window.spine.Vector2(), size = new window.spine.Vector2();
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      const steps = 30;
      st.clearTracks(); sk.setToSetupPose(); st.setAnimation(0, name, false);
      for (let i = 0; i <= steps; i++) {
        st.update(i ? anim.duration / steps : 0);
        st.apply(sk);
        sk.updateWorldTransform(window.spine.Physics.update);
        sk.getBounds(off, size);
        if (size.x > 0 && size.y > 0) {
          minX = Math.min(minX, off.x); minY = Math.min(minY, off.y);
          maxX = Math.max(maxX, off.x + size.x); maxY = Math.max(maxY, off.y + size.y);
        }
      }
      st.clearTracks(); sk.setToSetupPose();
      if (maxX <= minX) return null;
      // spine-pixi-v8 runs the skeleton y-down already, so its bounds ARE pixi-space
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    } catch (e) { window.__kfFitErr = String(e); return null; }
  };

  const fit = (b) => {
    b = b || spine.getLocalBounds();
    const w = b.width || 1, h = b.height || 1;
    const sc = Math.min(460/w, 460/h, 2.5); // cap upscale so tiny art doesn't blur to fill
    window.__kfFit = { x: b.x, y: b.y, w, h, scale: sc }; // debug aid for bug reports
    wrap.scale.set(sc);
    wrap.position.set(310 - (b.x + w/2)*sc, 285 - (b.y + h/2)*sc);
  };

  const bar = document.getElementById('bar');
  const names = data.animations.map(a => a.name);
  const play = (n) => { const u = measureClip(n);
    spine.state.setAnimation(0, n, true);
    Array.prototype.forEach.call(bar.children, c => { const on = c.textContent===n; c.style.background = on?'#4f93f7':'#222c3a'; c.style.color = on?'#08111f':'#cdd6e0'; });
    if (u) fit(u); else requestAnimationFrame(() => fit()); };
  names.forEach(n => { const btn=document.createElement('button'); btn.textContent=n; btn.onclick=()=>play(n); bar.appendChild(btn); });
  // skins beyond "default": expose a picker — a game must call setSkinByName the same way,
  // or skin-only attachments render as MISSING parts
  const skinNames = data.skins.map(s => s.name).filter(n => n !== 'default');
  if (skinNames.length) {
    const row = document.createElement('div'); row.id = 'skins'; row.style.cssText = 'display:flex;gap:7px;flex-wrap:wrap;justify-content:center';
    const setSkin = (n) => { spine.skeleton.setSkinByName(n); spine.skeleton.setSlotsToSetupPose();
      Array.prototype.forEach.call(row.children, c => { const on = c.textContent==='🎭 '+n; c.style.background = on?'#7a5af5':'#222c3a'; });
      requestAnimationFrame(() => fit()); };
    skinNames.forEach(n => { const b=document.createElement('button'); b.textContent='🎭 '+n; b.onclick=()=>setSkin(n); row.appendChild(b); });
    bar.parentNode.insertBefore(row, bar.nextSibling);
    setSkin(skinNames[0]);
  }
  if (names.length) play(names[0]); else { bar.innerHTML='<span class="muted">No animations (rig only).</span>'; requestAnimationFrame(() => fit()); }
} catch (e) { fail('Error: ' + (e && e.message || e)); }
</script></body></html>`
}

/** Build just the test.html string for a doc (no zip, no download) — lets tests load the
 *  generated preview page in a real browser and assert the runtime actually renders. */
export async function buildTestHtmlForDoc(doc: SkeletonDoc, version: SpineVersion = '4.2', scale = 1): Promise<string> {
  const name = (doc.name || 'skeleton').replace(/[^a-z0-9_.-]+/gi, '_') || 'skeleton'
  const skel = buildSpineSkeleton(doc, version)
  const { pages, atlas } = await buildSpineAtlas(doc, name, scale)
  const animName = (id: string) => doc.animations.find((a) => a.id === id)?.name
  const mixPairs = (doc.mixes ?? [])
    .map((m) => ({ from: animName(m.from), to: animName(m.to), duration: m.duration }))
    .filter((p): p is { from: string; to: string; duration: number } => !!p.from && !!p.to)
  const mix = { default: doc.mixDefault ?? 0, pairs: mixPairs }
  return buildTestHtml(name, skel, atlas, pages.map((p) => ({ name: p.name, pngDataUrl: p.pngDataUrl })), mix, version)
}

/** Export the document as a pixi-spine bundle (.json + .atlas + .png) inside a ZIP download.
 *  `version` picks the Spine format: '3.8' (pixi-spine 3.x) or '4.2' (@esotericsoftware/spine-pixi-v8). */
export async function buildSpineBundle(doc: SkeletonDoc, scale = 1, version: SpineVersion = '3.8', opts?: { physics?: boolean; binary?: boolean }): Promise<{ blob: Blob; filename: string; stats: { bones: number; slots: number; animations: number; bytes: number; pages: number; binary: boolean } }> {
  const name = (doc.name || 'skeleton').replace(/[^a-z0-9_.-]+/gi, '_') || 'skeleton'
  const skel = buildSpineSkeleton(doc, version, opts)
  // binary .skel is a 4.2-only format (the 3.8 binary layout differs and isn't supported here)
  const binary = !!opts?.binary && version === '4.2'
  const { pages, atlas } = await buildSpineAtlas(doc, name, scale)
  const enc = new TextEncoder()
  const pageFiles = await Promise.all(
    pages.map(async (p) => ({ name: p.name, data: new Uint8Array(await p.pngBlob.arrayBuffer()) })),
  )

  // crossfade (mix) config, resolved from animation ids to NAMES for the Spine runtime
  const animName = (id: string) => doc.animations.find((a) => a.id === id)?.name
  const mixPairs = (doc.mixes ?? [])
    .map((m) => ({ from: animName(m.from), to: animName(m.to), duration: m.duration }))
    .filter((p): p is { from: string; to: string; duration: number } => !!p.from && !!p.to)
  const mix = { default: doc.mixDefault ?? 0, pairs: mixPairs }
  const mixSnippet =
    mix.default || mix.pairs.length
      ? '\nTRANSITIONS (crossfade times) — Spine keeps these at RUNTIME, not in the .json:\n' +
        (mix.default ? `  spine.state.data.defaultMix = ${mix.default};\n` : '') +
        mix.pairs.map((p) => `  spine.state.data.setMix("${p.from}", "${p.to}", ${p.duration});\n`).join('') +
        '(test.html already applies these.)\n'
      : ''

  const pageNote = pages.length > 1
    ? `This export uses ${pages.length} texture pages (${pages.map((p) => p.name).join(', ')}) — keep them all together with the .atlas and .json.\n\n`
    : ''

  const readme = version === '4.2'
    ? `Spine 4.2 export for @esotericsoftware/spine-pixi-v8 (Pixi v8).\n\n` +
      pageNote +
      'QUICK CHECK: double-click test.html to preview it (Pixi v8 + spine-pixi-v8 from a CDN; needs internet).\n\n' +
      `IN YOUR GAME (Pixi v8):\n` +
      `  import { Assets } from "pixi.js";\n` +
      `  import { Spine } from "@esotericsoftware/spine-pixi-v8";\n` +
      `  Assets.add({ alias: "skel", src: "${name}.${binary ? 'skel' : 'json'}" });\n` +
      `  Assets.add({ alias: "atlas", src: "${name}.atlas" });\n` +
      `  await Assets.load(["skel", "atlas"]);\n` +
      `  const spine = Spine.from({ skeleton: "skel", atlas: "atlas" });\n` +
      '  spine.state.setAnimation(0, "<clipName>", true);\n' +
      mixSnippet +
      (binary ? `This is the BINARY skeleton (${name}.skel) — smaller & faster to load than JSON.\n` : '') +
      `Keep the .${binary ? 'skel' : 'json'}, .atlas and .png(s) together in the same folder.\n\n` +
      'PARTS MISSING IN YOUR GAME?\n' +
      '  1. Skins: if the project uses skins, attachments live inside them — call\n' +
      '     spine.skeleton.setSkinByName("<skin>") then spine.skeleton.setSlotsToSetupPose()\n' +
      '     (test.html shows a 🎭 skin picker when the export has skins).\n' +
      '  2. Runtime match: this is a Spine 4.2 export — load it with\n' +
      '     @esotericsoftware/spine-pixi-v8, NOT the old pixi-spine 3.x package\n' +
      '     (re-export as 3.8 from Keyframe.it if your game uses that).\n' +
      '  3. Additive/screen-blend glow parts are invisible on pure-black backgrounds.\n' +
      '  4. Keep ALL .png pages next to the .atlas — a missing page drops its parts.\n\n' +
      'Made with Keyframe.it — free 2D skeletal animation in your browser: https://www.keyframe.it.com\n'
    : 'Spine 3.8 export for pixi-spine 3.x (Pixi v6/v7).\n\n' +
      pageNote +
      'QUICK CHECK: double-click test.html to preview it (self-contained — Pixi + pixi-spine from a CDN, all data embedded; needs internet for the CDN).\n\n' +
      `IN YOUR GAME: serve this folder and load ${name}.json (it pulls in ${name}.atlas + the page PNG(s)):\n` +
      `  const res = await PIXI.Assets.load("${name}.json");\n` +
      '  const spine = new Spine(res.spineData);\n' +
      '  spine.state.setAnimation(0, "<clipName>", true);\n' +
      mixSnippet +
      'Keep the .json, .atlas and .png(s) together in the same folder.\n\n' +
      'Made with Keyframe.it — free 2D skeletal animation in your browser: https://www.keyframe.it.com\n'
  // the runtime skeleton file: binary .skel (4.2, compact) or JSON. test.html always embeds the JSON
  // object for preview regardless, so a binary export still previews.
  const skelFile = binary
    ? { name: `${name}.skel`, data: buildSpineBinary(skel) }
    : { name: `${name}.json`, data: enc.encode(JSON.stringify(skel)) }
  const zip = zipSync([
    skelFile,
    { name: `${name}.atlas`, data: enc.encode(atlas) },
    ...pageFiles,
    { name: 'test.html', data: enc.encode(buildTestHtml(name, skel, atlas, pages.map((p) => ({ name: p.name, pngDataUrl: p.pngDataUrl })), mix, version)) },
    { name: 'README.txt', data: enc.encode(readme) },
  ])
  void dataUrlToBytes
  const blob = new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' })
  return { blob, filename: name + '_spine.zip', stats: { bones: doc.bones.length, slots: doc.slots.length, animations: doc.animations.length, bytes: zip.length, pages: pages.length, binary } }
}

export async function exportSpineBundle(doc: SkeletonDoc, scale = 1, version: SpineVersion = '3.8', opts?: { physics?: boolean; binary?: boolean }) {
  const { blob, filename, stats } = await buildSpineBundle(doc, scale, version, opts)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return stats
}
