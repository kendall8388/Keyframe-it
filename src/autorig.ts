// Infer a humanoid bone hierarchy from layer/bone NAMES, so imported PSD parts wire up
// into a real skeleton (forearm → upperarm → clavicle → chest → …) instead of a flat fan.

export type BoneRole =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'hair'
  | 'clavicle'
  | 'upperarm'
  | 'forearm'
  | 'hand'
  | 'fingers'
  | 'thigh'
  | 'shin'
  | 'foot'
  | 'toe'

// central (non-sided) roles — their side is always '' when matching
const CENTRAL = new Set<BoneRole>(['hips', 'spine', 'chest', 'neck', 'head', 'hair'])

// each role's preferred parent role; resolution climbs this chain until a bone exists
const PARENT_ROLE: Record<BoneRole, BoneRole | null> = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  hair: 'head',
  clavicle: 'chest',
  upperarm: 'clavicle',
  forearm: 'upperarm',
  hand: 'forearm',
  fingers: 'hand',
  thigh: 'hips',
  shin: 'thigh',
  foot: 'shin',
  toe: 'foot',
}

/** Classify a bone/layer name into a body role + side (L/R/'') by fuzzy keyword match. */
export function classifyBone(name: string): { role: BoneRole; side: 'L' | 'R' | '' } | null {
  const n = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2') // split camelCase: upperArmL → "upper Arm L"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const tokens = n.split(' ')
  const has = (...ks: string[]) => ks.some((k) => n.includes(k))
  const side: 'L' | 'R' | '' =
    tokens.includes('left') || tokens.includes('l')
      ? 'L'
      : tokens.includes('right') || tokens.includes('r')
        ? 'R'
        : ''
  const isArm = has('arm', 'hand', 'finger', 'thumb', 'fist', 'palm', 'glove', 'grip', 'wrist', 'clavicle', 'shoulder')
  const isLeg = has('leg', 'thigh', 'thig', 'shin', 'calf', 'knee', 'foot', 'feet', 'boot', 'toe', 'quad', 'ankle')

  let role: BoneRole | null = null
  if (has('toe')) role = 'toe'
  else if (has('foot', 'feet', 'boot', 'ankle')) role = 'foot'
  else if (has('shin', 'calf', 'knee') || (has('lower') && isLeg)) role = 'shin'
  else if (has('thigh', 'thig', 'quad') || (has('upper') && isLeg)) role = 'thigh'
  else if (has('finger', 'thumb')) role = 'fingers'
  else if (has('hand', 'fist', 'palm', 'glove', 'grip', 'wrist')) role = 'hand'
  else if (has('forearm', 'loser') || ((has('lower') || has('fore')) && isArm)) role = 'forearm'
  else if (has('upperarm', 'bicep') || (has('upper') && isArm)) role = 'upperarm'
  else if (has('clavicle', 'shoulder', 'collar')) role = 'clavicle'
  else if (has('hair', 'ponytail', 'bang', 'braid')) role = 'hair'
  else if (has('neck')) role = 'neck'
  else if (has('head', 'face', 'skull')) role = 'head'
  else if (has('chest', 'torso', 'jacket', 'body', 'breast', 'rib')) role = 'chest'
  else if (has('spine', 'waist', 'abs', 'stomach', 'belly')) role = 'spine'
  else if (has('hip', 'pelvis', 'pelvic', 'groin')) role = 'hips'

  return role ? { role, side: CENTRAL.has(role) ? '' : side } : null
}

/** Given bones (id + name), return a map boneId → parentId ('root' when unknown), built
 * by classifying each name and climbing the role chain to the nearest existing ancestor. */
export function inferParents(bones: { id: string; name: string }[]): Map<string, string> {
  const info = bones.map((b) => ({ ...b, c: classifyBone(b.name) }))
  const keyFor = (role: BoneRole, side: 'L' | 'R' | '') =>
    `${role}:${CENTRAL.has(role) ? '' : side}`
  const byRoleSide = new Map<string, string>()
  for (const b of info) if (b.c) byRoleSide.set(keyFor(b.c.role, b.c.side), b.id)

  const out = new Map<string, string>()
  for (const b of info) {
    let parent = 'root'
    if (b.c) {
      let pr = PARENT_ROLE[b.c.role]
      while (pr) {
        const id = byRoleSide.get(keyFor(pr, b.c.side))
        if (id && id !== b.id) {
          parent = id
          break
        }
        pr = PARENT_ROLE[pr]
      }
    }
    out.set(b.id, parent)
  }
  return out
}

// dev-only: expose for testing
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __autorig: unknown }).__autorig = { classifyBone, inferParents }
}
