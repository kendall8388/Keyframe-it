// Project "Problems" engine — scans a SkeletonDoc for issues and (where safe) repairs
// them. Pure: findProblems(doc) lists issues; applyFix(doc, fix) returns a new doc with
// one issue resolved. The store wires these to a panel with click-to-jump + one-click fix.

import type { Mesh, SkeletonDoc } from '../types'

export type ProblemSeverity = 'error' | 'warning' | 'info'

export type ProblemTarget =
  | { kind: 'bone'; id: string }
  | { kind: 'slot'; id: string }
  | { kind: 'animation'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'none' }

/** A repair the user can apply with one click. Each maps to a branch in {@link applyFix}. */
export type Fix =
  | { kind: 'detachImage'; slotId: string }
  | { kind: 'reparentSlotToRoot'; slotId: string }
  | { kind: 'reparentBoneToRoot'; boneId: string }
  | { kind: 'resetBoneTransform'; boneId: string }
  | { kind: 'fixBoneScale'; boneId: string }
  | { kind: 'deleteAnimation'; animationId: string }
  | { kind: 'renameUnique'; entity: 'bone' | 'slot' | 'animation' | 'image'; id: string }
  | { kind: 'clearSwapFades'; animationId: string; slotId: string }
  | { kind: 'pruneMeshWeights'; slotId: string }
  | { kind: 'removeImage'; imageId: string }
  | { kind: 'deleteSlot'; slotId: string }
  | { kind: 'cleanStaleTracks'; animationId: string }
  | { kind: 'deleteSlider'; sliderId: string }
  | { kind: 'deletePathConstraint'; id: string }
  | { kind: 'deletePath'; id: string }
  | { kind: 'deleteTransformConstraint'; id: string }
  | { kind: 'deleteIkConstraint'; id: string }

export interface Problem {
  id: string // stable key (severity + target + check) for React + de-dupe
  severity: ProblemSeverity
  title: string
  detail: string
  target: ProblemTarget
  fix?: Fix
  fixLabel?: string
  /** The fix changes artistic intent (not just integrity) — offer it per-row, never in "Fix all". */
  manualFix?: boolean
}

const isFin = (n: number | undefined) => n === undefined || Number.isFinite(n)
function transformOk(t: { x: number; y: number; rotation: number; scaleX: number; scaleY: number; shearX?: number; shearY?: number }) {
  return isFin(t.x) && isFin(t.y) && isFin(t.rotation) && isFin(t.scaleX) && isFin(t.scaleY) && isFin(t.shearX) && isFin(t.shearY)
}

/** Does an animation actually animate anything? */
function animIsEmpty(a: SkeletonDoc['animations'][number]): boolean {
  const anyKeys = (rec?: Record<string, { keys: unknown[] }>) =>
    !!rec && Object.values(rec).some((t) => t.keys && t.keys.length > 0)
  if (anyKeys(a.tracks as Record<string, { keys: unknown[] }>)) return false
  if (anyKeys(a.deformTracks)) return false
  if (anyKeys(a.constraintTracks)) return false
  if (anyKeys(a.ikTracks as Record<string, { keys: unknown[] }>)) return false
  if (anyKeys(a.sliderTracks)) return false
  if (anyKeys(a.transformTracks)) return false
  // slot-only clips (tint/fade, dark colour, image swaps, draw order, IK mix) still do something —
  // e.g. a per-mode colour clip played on its own track
  if (anyKeys(a.colorTracks)) return false
  if (anyKeys(a.darkColorTracks)) return false
  if (anyKeys(a.attachmentTracks)) return false
  if (anyKeys(a.ikMixTracks as Record<string, { keys: unknown[] }>)) return false
  if (a.drawOrderTrack?.keys.length) return false
  if (a.events && a.events.length) return false
  if (a.rootMotion && (a.rootMotion.x || a.rootMotion.y)) return false
  return true
}

/** Names that appear more than once in a list. */
function duplicateNames(items: { id: string; name: string }[]): Set<string> {
  const seen = new Map<string, number>()
  for (const it of items) seen.set(it.name, (seen.get(it.name) ?? 0) + 1)
  return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name))
}

export function findProblems(doc: SkeletonDoc): Problem[] {
  const out: Problem[] = []
  const boneIds = new Set(doc.bones.map((b) => b.id))
  const slotIds = new Set(doc.slots.map((s) => s.id))
  const imageIds = new Set(doc.images.map((i) => i.id))
  const animIds = new Set(doc.animations.map((a) => a.id))
  const pathIds = new Set((doc.paths ?? []).map((p) => p.id))
  const pathConIds = new Set((doc.pathConstraints ?? []).map((c) => c.id))
  const ikIds = new Set((doc.ikConstraints ?? []).map((c) => c.id))
  const sliderIds = new Set((doc.sliders ?? []).map((s) => s.id))
  const tcIds = new Set((doc.transformConstraints ?? []).map((c) => c.id))

  // ---- Bones ----
  const boneDupes = duplicateNames(doc.bones)
  for (const b of doc.bones) {
    if (b.parentId !== null && !boneIds.has(b.parentId)) {
      out.push({
        id: `bone-parent-${b.id}`,
        severity: 'error',
        title: `Bone “${b.name}” has a missing parent`,
        detail: 'Its parent bone no longer exists, so it can’t be posed correctly.',
        target: { kind: 'bone', id: b.id },
        fix: { kind: 'reparentBoneToRoot', boneId: b.id },
        fixLabel: 'Reparent to root',
      })
    }
    if (!transformOk(b.setup)) {
      out.push({
        id: `bone-nan-${b.id}`,
        severity: 'error',
        title: `Bone “${b.name}” has an invalid transform`,
        detail: 'Its setup pose contains NaN/Infinity and will break rendering.',
        target: { kind: 'bone', id: b.id },
        fix: { kind: 'resetBoneTransform', boneId: b.id },
        fixLabel: 'Reset transform',
      })
    } else if (b.setup.scaleX === 0 || b.setup.scaleY === 0) {
      out.push({
        id: `bone-zeroscale-${b.id}`,
        severity: 'warning',
        title: `Bone “${b.name}” has a zero scale`,
        detail: 'A zero scaleX/scaleY collapses the bone’s space (can’t be inverted for children/meshes).',
        target: { kind: 'bone', id: b.id },
        fix: { kind: 'fixBoneScale', boneId: b.id },
        fixLabel: 'Set scale to 1',
      })
    }
    if (boneDupes.has(b.name)) {
      out.push({
        id: `bone-dupe-${b.id}`,
        severity: 'warning',
        title: `Duplicate bone name “${b.name}”`,
        detail: 'More than one bone shares this name, which is confusing to reference.',
        target: { kind: 'bone', id: b.id },
        fix: { kind: 'renameUnique', entity: 'bone', id: b.id },
        fixLabel: 'Rename uniquely',
      })
    }
  }
  // parent cycles
  for (const b of doc.bones) {
    const seen = new Set<string>()
    let cur: string | null = b.id
    let cyclic = false
    while (cur) {
      if (seen.has(cur)) {
        cyclic = true
        break
      }
      seen.add(cur)
      cur = doc.bones.find((x) => x.id === cur)?.parentId ?? null
    }
    if (cyclic) {
      out.push({
        id: `bone-cycle-${b.id}`,
        severity: 'error',
        title: `Bone “${b.name}” is in a parent cycle`,
        detail: 'Its parent chain loops back on itself, which would hang the pose solver.',
        target: { kind: 'bone', id: b.id },
        fix: { kind: 'reparentBoneToRoot', boneId: b.id },
        fixLabel: 'Reparent to root',
      })
    }
  }

  // ---- Slots ----
  const slotDupes = duplicateNames(doc.slots)
  // images referenced by any skin override
  const skinAttachFor = (slotId: string) =>
    (doc.skins ?? []).some((sk) => sk.attachments[slotId] != null)
  for (const s of doc.slots) {
    if (!boneIds.has(s.boneId)) {
      out.push({
        id: `slot-bone-${s.id}`,
        severity: 'error',
        title: `Part “${s.name}” is on a missing bone`,
        detail: 'The bone it was attached to no longer exists.',
        target: { kind: 'slot', id: s.id },
        fix: { kind: 'reparentSlotToRoot', slotId: s.id },
        fixLabel: 'Reattach to root',
      })
    }
    if (s.imageId != null && !imageIds.has(s.imageId)) {
      out.push({
        id: `slot-img-${s.id}`,
        severity: 'error',
        title: `Part “${s.name}” references a deleted image`,
        detail: 'Its image asset is gone, so it renders nothing.',
        target: { kind: 'slot', id: s.id },
        fix: { kind: 'detachImage', slotId: s.id },
        fixLabel: 'Detach image',
      })
    } else if (s.imageId == null && !s.clip && !skinAttachFor(s.id)) {
      out.push({
        id: `slot-empty-${s.id}`,
        severity: 'info',
        title: `Part “${s.name}” has no image`,
        detail: 'It has no base image and no skin provides one, so it draws nothing.',
        target: { kind: 'slot', id: s.id },
        fix: { kind: 'deleteSlot', slotId: s.id },
        fixLabel: 'Delete empty part',
      })
    }
    // mesh weights pointing at a bone that no longer exists
    if (s.mesh?.weights?.some((vw) => vw.some((w) => !boneIds.has(w.boneId)))) {
      out.push({
        id: `slot-weights-${s.id}`,
        severity: 'warning',
        title: `Part “${s.name}” has weights on missing bones`,
        detail: 'Some mesh vertices are skinned to bones that no longer exist.',
        target: { kind: 'slot', id: s.id },
        fix: { kind: 'pruneMeshWeights', slotId: s.id },
        fixLabel: 'Prune weights',
      })
    }
    if (slotDupes.has(s.name)) {
      out.push({
        id: `slot-dupe-${s.id}`,
        severity: 'warning',
        title: `Duplicate part name “${s.name}”`,
        detail: 'More than one part shares this name.',
        target: { kind: 'slot', id: s.id },
        fix: { kind: 'renameUnique', entity: 'slot', id: s.id },
        fixLabel: 'Rename uniquely',
      })
    }
  }

  // ---- Animations ----
  const animDupes = duplicateNames(doc.animations)
  for (const a of doc.animations) {
    if (animIsEmpty(a)) {
      out.push({
        id: `anim-empty-${a.id}`,
        severity: 'warning',
        title: `Animation “${a.name}” is empty`,
        detail: 'It has no keyframes or events — it does nothing when played.',
        target: { kind: 'animation', id: a.id },
        fix: { kind: 'deleteAnimation', animationId: a.id },
        fixLabel: 'Delete animation',
      })
    }
    if (animDupes.has(a.name)) {
      out.push({
        id: `anim-dupe-${a.id}`,
        severity: 'warning',
        title: `Duplicate animation name “${a.name}”`,
        detail: 'Runtimes look animations up by name — duplicates make one unreachable.',
        target: { kind: 'animation', id: a.id },
        fix: { kind: 'renameUnique', entity: 'animation', id: a.id },
        fixLabel: 'Rename uniquely',
      })
    }
    // dangling tracks (keyed against something that no longer exists)
    const stale =
      Object.keys(a.tracks ?? {}).some((id) => !boneIds.has(id)) ||
      Object.keys(a.deformTracks ?? {}).some((id) => !slotIds.has(id.split('@')[0])) ||
      Object.keys(a.constraintTracks ?? {}).some((id) => !pathConIds.has(id)) ||
      Object.keys(a.ikTracks ?? {}).some((id) => !ikIds.has(id)) ||
      Object.keys(a.sliderTracks ?? {}).some((id) => !sliderIds.has(id)) ||
      Object.keys(a.transformTracks ?? {}).some((id) => !tcIds.has(id))
    if (stale) {
      out.push({
        id: `anim-stale-${a.id}`,
        severity: 'warning',
        title: `Animation “${a.name}” has orphaned tracks`,
        detail: 'It keyframes bones/parts/constraints that no longer exist.',
        target: { kind: 'animation', id: a.id },
        fix: { kind: 'cleanStaleTracks', animationId: a.id },
        fixLabel: 'Remove orphaned tracks',
      })
    }
  }

  // ---- Images ----
  const imgDupes = duplicateNames(doc.images)
  for (const img of doc.images) {
    if (imgDupes.has(img.name)) {
      out.push({
        id: `image-dupe-${img.id}`,
        severity: 'warning',
        title: `Duplicate image name “${img.name}”`,
        detail: 'Two assets share this name — exports auto-rename one (e.g. “name_2”), so your game code may reference the wrong texture. Rename to keep names stable.',
        target: { kind: 'image', id: img.id },
        fix: { kind: 'renameUnique', entity: 'image', id: img.id },
        fixLabel: 'Rename uniquely',
      })
    }
  }
  const usedImages = new Set<string>()
  for (const s of doc.slots) if (s.imageId) usedImages.add(s.imageId)
  for (const sk of doc.skins ?? [])
    for (const id of Object.values(sk.attachments)) if (id) usedImages.add(id)
  // images keyed in an attachment (image-swap) track are used too
  for (const a of doc.animations)
    for (const tr of Object.values(a.attachmentTracks ?? {}))
      for (const k of tr.keys) if (k.imageId) usedImages.add(k.imageId)
  for (const img of doc.images) {
    if (!usedImages.has(img.id)) {
      out.push({
        id: `image-unused-${img.id}`,
        severity: 'info',
        title: `Image “${img.name}” is unused`,
        detail: 'No part or skin uses this image — removing it shrinks the project.',
        target: { kind: 'image', id: img.id },
        fix: { kind: 'removeImage', imageId: img.id },
        fixLabel: 'Remove image',
      })
    }
  }

  // ---- Export compatibility ----
  // A slot can crossfade between two REAL images in the editor, but a Spine slot shows one
  // attachment at a time — exports snap that swap instantly. Fades to/from EMPTY are fine
  // (they bake as alpha keys). Warn per (animation, slot) so it's found before export day.
  for (const a of doc.animations) {
    for (const [slotId, track] of Object.entries(a.attachmentTracks ?? {})) {
      const slot = doc.slots.find((s) => s.id === slotId)
      if (!slot) continue
      const keys = [...track.keys].sort((x, y) => x.time - y.time)
      const times: number[] = []
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i]
        const prev = i > 0 ? keys[i - 1].imageId : slot.imageId
        if ((k.fade ?? 0) > 0 && k.imageId && prev && k.imageId !== prev) times.push(k.time)
      }
      if (times.length) {
        out.push({
          id: `xfade-${a.id}-${slotId}`,
          severity: 'warning',
          title: `Part “${slot.name}” crossfades between two images`,
          detail: `In “${a.name}” at ${times.map((t) => `${t.toFixed(2)}s`).join(', ')}: Spine can only fade a part in/out of EMPTY, so exports snap this swap instantly. Fade via an empty gap, or remove the fade so the canvas matches the export.`,
          target: { kind: 'slot', id: slotId },
          fix: { kind: 'clearSwapFades', animationId: a.id, slotId },
          fixLabel: 'Remove fades (snap)',
          manualFix: true,
        })
      }
    }
  }

  // ---- Constraint integrity ----
  for (const sl of doc.sliders ?? []) {
    if (!animIds.has(sl.animationId)) {
      out.push({
        id: `slider-anim-${sl.id}`,
        severity: 'warning',
        title: `Slider “${sl.name}” targets a missing animation`,
        detail: 'The animation it applies frames from no longer exists.',
        target: { kind: 'none' },
        fix: { kind: 'deleteSlider', sliderId: sl.id },
        fixLabel: 'Delete slider',
      })
    }
  }
  for (const p of doc.paths ?? []) {
    if (!boneIds.has(p.boneId)) {
      out.push({
        id: `path-bone-${p.id}`,
        severity: 'warning',
        title: `Path “${p.name}” is on a missing bone`,
        detail: 'Its owning bone no longer exists.',
        target: { kind: 'none' },
        fix: { kind: 'deletePath', id: p.id },
        fixLabel: 'Delete path',
      })
    }
  }
  for (const c of doc.pathConstraints ?? []) {
    if (!boneIds.has(c.boneId) || !pathIds.has(c.pathId)) {
      out.push({
        id: `pathcon-${c.id}`,
        severity: 'warning',
        title: `Path constraint “${c.name}” is broken`,
        detail: 'Its bone or path no longer exists.',
        target: { kind: 'none' },
        fix: { kind: 'deletePathConstraint', id: c.id },
        fixLabel: 'Delete constraint',
      })
    }
  }
  for (const c of doc.transformConstraints ?? []) {
    if (!boneIds.has(c.sourceId) || !boneIds.has(c.targetId)) {
      out.push({
        id: `tc-${c.id}`,
        severity: 'warning',
        title: `Transform constraint “${c.name}” is broken`,
        detail: 'Its source or target bone no longer exists.',
        target: { kind: 'none' },
        fix: { kind: 'deleteTransformConstraint', id: c.id },
        fixLabel: 'Delete constraint',
      })
    }
  }
  for (const c of doc.ikConstraints ?? []) {
    if (!boneIds.has(c.boneId)) {
      out.push({
        id: `ik-${c.id}`,
        severity: 'warning',
        title: `IK constraint “${c.name}” is broken`,
        detail: 'Its end bone no longer exists.',
        target: { kind: 'none' },
        fix: { kind: 'deleteIkConstraint', id: c.id },
        fixLabel: 'Delete constraint',
      })
    }
  }

  // errors first, then warnings, then info — stable within a severity
  const rank: Record<ProblemSeverity, number> = { error: 0, warning: 1, info: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}

// ---------------------------------------------------------------------------
// Fixes
// ---------------------------------------------------------------------------

const rootBoneId = (doc: SkeletonDoc, exclude?: string): string | null =>
  doc.bones.find((b) => b.parentId === null && b.id !== exclude)?.id ?? null

function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  let i = 2
  while (taken.has(`${base} ${i}`)) i++
  return `${base} ${i}`
}

/** Drop weights on missing bones; renormalize. If a vertex loses ALL influences,
 * fall back to an unweighted (FFD) mesh — safe and predictable. */
function prunedMesh(mesh: Mesh, boneIds: Set<string>): Mesh {
  if (!mesh.weights) return mesh
  const pruned = mesh.weights.map((vw) => vw.filter((w) => boneIds.has(w.boneId)))
  if (pruned.some((vw) => vw.length === 0)) {
    const { weights: _drop, ...rest } = mesh
    void _drop
    return rest
  }
  const norm = pruned.map((vw) => {
    const sum = vw.reduce((s, w) => s + w.weight, 0) || 1
    return vw.map((w) => ({ ...w, weight: w.weight / sum }))
  })
  return { ...mesh, weights: norm }
}

/** Apply one fix, returning a new document. Unknown/stale fixes return the doc unchanged. */
export function applyFix(doc: SkeletonDoc, fix: Fix): SkeletonDoc {
  const boneIds = new Set(doc.bones.map((b) => b.id))
  switch (fix.kind) {
    case 'detachImage':
      return { ...doc, slots: doc.slots.map((s) => (s.id === fix.slotId ? { ...s, imageId: null } : s)) }
    case 'reparentSlotToRoot': {
      const root = rootBoneId(doc)
      if (!root) return doc
      return { ...doc, slots: doc.slots.map((s) => (s.id === fix.slotId ? { ...s, boneId: root } : s)) }
    }
    case 'reparentBoneToRoot':
      return {
        ...doc,
        bones: doc.bones.map((b) => (b.id === fix.boneId ? { ...b, parentId: rootBoneId(doc, fix.boneId) } : b)),
      }
    case 'resetBoneTransform':
      return {
        ...doc,
        bones: doc.bones.map((b) => {
          if (b.id !== fix.boneId) return b
          const t = b.setup
          const f = (v: number, d: number) => (Number.isFinite(v) ? v : d)
          return {
            ...b,
            setup: {
              x: f(t.x, 0),
              y: f(t.y, 0),
              rotation: f(t.rotation, 0),
              scaleX: f(t.scaleX, 1) || 1,
              scaleY: f(t.scaleY, 1) || 1,
              ...(t.shearX !== undefined ? { shearX: f(t.shearX, 0) } : {}),
              ...(t.shearY !== undefined ? { shearY: f(t.shearY, 0) } : {}),
            },
          }
        }),
      }
    case 'fixBoneScale':
      return {
        ...doc,
        bones: doc.bones.map((b) =>
          b.id === fix.boneId
            ? { ...b, setup: { ...b.setup, scaleX: b.setup.scaleX || 1, scaleY: b.setup.scaleY || 1 } }
            : b,
        ),
      }
    case 'deleteAnimation':
      return { ...doc, animations: doc.animations.filter((a) => a.id !== fix.animationId) }
    case 'renameUnique': {
      const list =
        fix.entity === 'bone' ? doc.bones
        : fix.entity === 'slot' ? doc.slots
        : fix.entity === 'image' ? doc.images
        : doc.animations
      const target = list.find((x) => x.id === fix.id)
      if (!target) return doc
      const taken = new Set(list.filter((x) => x.id !== fix.id).map((x) => x.name))
      const name = uniqueName(target.name, taken)
      const rename = <T extends { id: string; name: string }>(arr: T[]) =>
        arr.map((x) => (x.id === fix.id ? { ...x, name } : x))
      if (fix.entity === 'bone') return { ...doc, bones: rename(doc.bones) }
      if (fix.entity === 'slot') return { ...doc, slots: rename(doc.slots) }
      if (fix.entity === 'image') return { ...doc, images: rename(doc.images) }
      return { ...doc, animations: rename(doc.animations) }
    }
    case 'clearSwapFades':
      // drop fades ONLY on real->real swaps (fades to/from empty export fine as alpha keys)
      return {
        ...doc,
        animations: doc.animations.map((a) => {
          if (a.id !== fix.animationId) return a
          const track = a.attachmentTracks?.[fix.slotId]
          if (!track) return a
          const setupImg = doc.slots.find((s) => s.id === fix.slotId)?.imageId ?? null
          const keys = [...track.keys].sort((x, y) => x.time - y.time)
          const cleaned = keys.map((k, i) => {
            const prev = i > 0 ? keys[i - 1].imageId : setupImg
            if ((k.fade ?? 0) > 0 && k.imageId && prev && k.imageId !== prev) {
              const { fade: _drop, ...rest } = k
              void _drop
              return rest
            }
            return k
          })
          return {
            ...a,
            attachmentTracks: { ...a.attachmentTracks, [fix.slotId]: { ...track, keys: cleaned } },
          }
        }),
      }
    case 'pruneMeshWeights':
      return {
        ...doc,
        slots: doc.slots.map((s) =>
          s.id === fix.slotId && s.mesh ? { ...s, mesh: prunedMesh(s.mesh, boneIds) } : s,
        ),
      }
    case 'removeImage': {
      // drop the asset and detach it everywhere it was referenced
      return {
        ...doc,
        images: doc.images.filter((i) => i.id !== fix.imageId),
        slots: doc.slots.map((s) => (s.imageId === fix.imageId ? { ...s, imageId: null } : s)),
        skins: doc.skins?.map((sk) => ({
          ...sk,
          attachments: Object.fromEntries(
            Object.entries(sk.attachments).filter(([, id]) => id !== fix.imageId),
          ),
        })),
      }
    }
    case 'deleteSlot':
      return {
        ...doc,
        slots: doc.slots.filter((s) => s.id !== fix.slotId),
        animations: doc.animations.map((a) => {
          if (!a.deformTracks?.[fix.slotId]) return a
          const { [fix.slotId]: _gone, ...rest } = a.deformTracks
          void _gone
          return { ...a, deformTracks: rest }
        }),
      }
    case 'cleanStaleTracks': {
      const slotIds = new Set(doc.slots.map((s) => s.id))
      const pathConIds = new Set((doc.pathConstraints ?? []).map((c) => c.id))
      const ikIds = new Set((doc.ikConstraints ?? []).map((c) => c.id))
      const sliderIds = new Set((doc.sliders ?? []).map((s) => s.id))
      const tcIds = new Set((doc.transformConstraints ?? []).map((c) => c.id))
      const keep = <V>(rec: Record<string, V> | undefined, ok: (id: string) => boolean) => {
        if (!rec) return rec
        return Object.fromEntries(Object.entries(rec).filter(([id]) => ok(id))) as Record<string, V>
      }
      return {
        ...doc,
        animations: doc.animations.map((a) =>
          a.id !== fix.animationId
            ? a
            : {
                ...a,
                tracks: keep(a.tracks, (id) => boneIds.has(id))!,
                deformTracks: keep(a.deformTracks, (id) => slotIds.has(id.split('@')[0])),
                constraintTracks: keep(a.constraintTracks, (id) => pathConIds.has(id)),
                ikTracks: keep(a.ikTracks, (id) => ikIds.has(id)),
                sliderTracks: keep(a.sliderTracks, (id) => sliderIds.has(id)),
                transformTracks: keep(a.transformTracks, (id) => tcIds.has(id)),
              },
        ),
      }
    }
    case 'deleteSlider':
      return { ...doc, sliders: doc.sliders?.filter((s) => s.id !== fix.sliderId) }
    case 'deletePath':
      return { ...doc, paths: doc.paths?.filter((p) => p.id !== fix.id) }
    case 'deletePathConstraint':
      return { ...doc, pathConstraints: doc.pathConstraints?.filter((c) => c.id !== fix.id) }
    case 'deleteTransformConstraint':
      return { ...doc, transformConstraints: doc.transformConstraints?.filter((c) => c.id !== fix.id) }
    case 'deleteIkConstraint':
      return { ...doc, ikConstraints: doc.ikConstraints?.filter((c) => c.id !== fix.id) }
    default:
      return doc
  }
}
