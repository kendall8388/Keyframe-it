import type { Bone, SkeletonDoc } from './types'
import { IDENTITY_TRANSFORM } from './types'
import { computeWorldMatrices } from './engine/pose'
import { applyToPoint, invert } from './math'
import { classifyBone } from './autorig'

export const MAX_RIG_COORDINATE = 1_000_000
export type RigPoint = { x: number; y: number }
export type BoneBetweenOptions = { name: string; start: RigPoint; end: RigPoint }
export type RigMeasurement = {
  id: string; name: string; parent: string | null; parentId: string | null
  start: RigPoint; end: RigPoint; length: number; localLength: number; parentTipGap: number | null
}
type RigIssue = { severity: 'warning' | 'info'; code: string; bones: string[]; message: string }

function point(value: RigPoint, label: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !['x', 'y'].every(key => typeof value[key as keyof RigPoint] === 'number' && Number.isFinite(value[key as keyof RigPoint]) && Math.abs(value[key as keyof RigPoint]) <= MAX_RIG_COORDINATE)) throw new Error(`${label} needs finite WORLD setup x/y coordinates between -${MAX_RIG_COORDINATE} and ${MAX_RIG_COORDINATE}.`)
}
function setupWorld(doc: SkeletonDoc) {
  const byId = new Map(doc.bones.map(bone => [bone.id, bone]))
  if (byId.size !== doc.bones.length) throw new Error('Duplicate bone IDs: validate the project before changing its rig.')
  const visited = new Set<string>()
  for (const bone of doc.bones) {
    if (!Number.isFinite(bone.length) || bone.length < 0 || !['x', 'y', 'rotation', 'scaleX', 'scaleY'].every(key => Number.isFinite(bone.setup[key as keyof typeof bone.setup])) || !['shearX', 'shearY'].every(key => bone.setup[key as keyof typeof bone.setup] === undefined || Number.isFinite(bone.setup[key as keyof typeof bone.setup]))) throw new Error(`Bone "${bone.name}" has invalid setup geometry; validate the project first.`)
    const path = new Set<string>()
    let current: Bone | undefined = bone
    while (current && !visited.has(current.id)) {
      if (path.has(current.id)) throw new Error('Bone parent cycle: validate the project before changing its rig.')
      path.add(current.id)
      if (current.parentId && !byId.has(current.parentId)) throw new Error(`Bone "${current.name}" has a missing parent; validate the project first.`)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
    for (const id of path) visited.add(id)
  }
  const world = computeWorldMatrices(doc.bones, new Map(doc.bones.map(bone => [bone.id, bone.setup])))
  if ([...world.values()].some(matrix => matrix.some(value => !Number.isFinite(value)))) throw new Error('The setup rig has nonfinite world geometry; validate the project first.')
  return world
}

/** Prepare a new segment atomically. Existing bones, artwork and animations are never rewritten. */
export function prepareBoneBetween(doc: SkeletonDoc, parentName: string, options: BoneBetweenOptions) {
  if (typeof parentName !== 'string' || !parentName.trim()) throw new Error('Choose one existing parent bone by name.')
  const parents = doc.bones.filter(bone => bone.name === parentName)
  if (parents.length !== 1) throw new Error(`Parent bone "${parentName}" is ${parents.length ? 'ambiguous' : 'missing'}.`)
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => !['name', 'start', 'end'].includes(key))) throw new Error('Pass {name, start:{x,y}, end:{x,y}} in WORLD setup coordinates.')
  if (typeof options.name !== 'string' || !options.name.trim() || options.name.trim().length > 120) throw new Error('The new bone needs a name of 1–120 characters.')
  const name = options.name.trim()
  if (doc.bones.some(bone => bone.name === name)) throw new Error(`A bone named "${name}" already exists; choose a unique name.`)
  point(options.start, 'start'); point(options.end, 'end')
  if (Math.hypot(options.end.x - options.start.x, options.end.y - options.start.y) < .0001) throw new Error('start and end must be distinct joints; use a point/control bone for a zero-length marker.')
  const parent = parents[0], parentWorld = setupWorld(doc).get(parent.id)!
  if (Math.abs(parentWorld[0] * parentWorld[3] - parentWorld[1] * parentWorld[2]) < 1e-9) throw new Error('The parent has a collapsed or near-zero scale. Choose another parent or correct its scale first.')
  // Transform BOTH endpoints through the full inverse affine matrix. Angle subtraction
  // alone is wrong under nonuniform scale, reflection or shear.
  const inverse = invert(parentWorld)
  const [x, y] = applyToPoint(inverse, options.start.x, options.start.y)
  const [endX, endY] = applyToPoint(inverse, options.end.x, options.end.y)
  const dx = endX - x, dy = endY - y, length = Math.hypot(dx, dy), rotation = Math.atan2(dy, dx) * 180 / Math.PI
  if (![x, y, length, rotation].every(value => Number.isFinite(value) && Math.abs(value) <= 1e9) || length <= 0) throw new Error('These endpoints need an extreme local transform under this parent. Check its scale and the joint coordinates.')
  const bone: Bone = { id: crypto.randomUUID(), name, parentId: parent.id, length, setup: { ...IDENTITY_TRANSFORM, x, y, rotation } }
  const next = { ...doc, bones: [...doc.bones, bone] }
  return { doc: next, bone, geometry: { start: { ...options.start }, end: { ...options.end }, length, rotation, parentName } }
}

/** Setup measurements only. Anatomy checks are advisory and require explicit humanoid opt-in. */
export function inspectRig(doc: SkeletonDoc, options: { anatomy?: 'humanoid' | 'generic' } = {}) {
  if (!options || (options.anatomy !== undefined && !['humanoid', 'generic'].includes(options.anatomy))) throw new Error('anatomy must be "generic" or "humanoid".')
  const world = setupWorld(doc), byId = new Map(doc.bones.map(bone => [bone.id, bone]))
  const bones: RigMeasurement[] = doc.bones.map(bone => {
    const matrix = world.get(bone.id)!, [x, y] = applyToPoint(matrix, bone.length, 0)
    const parent = bone.parentId ? byId.get(bone.parentId) : undefined
    const parentEnd = parent ? applyToPoint(world.get(parent.id)!, parent.length, 0) : null
    return { id: bone.id, name: bone.name, parent: parent?.name ?? null, parentId: bone.parentId,
      start: { x: matrix[4], y: matrix[5] }, end: { x, y }, length: Math.hypot(x - matrix[4], y - matrix[5]), localLength: bone.length,
      parentTipGap: parentEnd ? Math.hypot(matrix[4] - parentEnd[0], matrix[5] - parentEnd[1]) : null }
  })
  const issues: RigIssue[] = []
  if (options.anatomy === 'humanoid') {
    const longRoles = new Set(['upperarm', 'forearm', 'thigh', 'shin'])
    const limbs = bones.filter(bone => bone.length >= 2 && longRoles.has(classifyBone(bone.name)?.role ?? ''))
    const horizontal = limbs.filter(bone => Math.abs(bone.end.y - bone.start.y) / bone.length <= Math.sin(10 * Math.PI / 180))
    if (limbs.length >= 4 && limbs.some(bone => ['thigh', 'shin'].includes(classifyBone(bone.name)!.role)) && horizontal.length / limbs.length >= .8) issues.push({
      severity: 'warning', code: 'mostly-horizontal-limbs', bones: horizontal.map(bone => bone.name),
      message: `${horizontal.length}/${limbs.length} named arm/leg segments point almost horizontally. Check each segment's joint-to-joint endpoints before animating; a horizontal pose can be intentional.`,
    })
    const expectedParent: Record<string, string> = { forearm: 'upperarm', hand: 'forearm', shin: 'thigh', foot: 'shin' }
    for (const bone of bones) {
      const role = classifyBone(bone.name), parent = bone.parentId ? bones.find(candidate => candidate.id === bone.parentId) : undefined, parentRole = parent && classifyBone(parent.name)
      if (!role || !parent || !parentRole || expectedParent[role.role] !== parentRole.role || role.side !== parentRole.side || parent.length < 2) continue
      const tolerance = Math.max(1, Math.max(bone.length, parent.length) * .02)
      if (bone.parentTipGap !== null && bone.parentTipGap > tolerance) issues.push({ severity: 'warning', code: 'limb-joint-gap', bones: [parent.name, bone.name], message: `"${parent.name}" ends ${bone.parentTipGap.toFixed(1)} px from "${bone.name}"'s start. Review this limb connection; intentional offsets are allowed.` })
    }
  }
  return { bones, issues, summary: issues.length ? `${issues.length} advisory rig check${issues.length === 1 ? '' : 's'} to review. No bones were changed.` : 'Setup geometry measured. No advisory issues found; review the rig over the artwork before animating.' }
}
