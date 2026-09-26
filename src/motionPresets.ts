import type { Animation, BoneTrack, ColorTrack, Easing, SkeletonDoc, Transform } from './types'
import { classifyBone } from './autorig'
import { poseWorld, WHITE } from './engine/pose'
import { animationBounds } from './engine/bounds'
import type { Mat } from './math'

// Motion presets: ready-made moves (walk, run, jump, attack…) applied to ANY rig.
//
// A preset is written in body terms ("left thigh swings 25° forward, hips drop 1.5% of the
// height"), not in bone numbers. To apply it we
//  1. find which bone plays which body part (names first: thigh_L, upperArmR, pelvis…),
//  2. work out, per bone, which rotation direction is "forward" for this rig and facing, and how a
//     world-space "up"/"forward" move reads in the bone's parent space,
//  3. write ordinary keyframes: setup pose + the preset's offsets, so every key stays editable.

/* ---------------- body parts ---------------- */

export type Part =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'upperArmA' | 'forearmA' | 'handA' | 'upperArmB' | 'forearmB' | 'handB'
  | 'thighA' | 'shinA' | 'footA' | 'thighB' | 'shinB' | 'footB'

/** part → bone id; `tail` is a chain, base first. A = the near side (drawn on top), B = the far side. */
export type RoleMap = Partial<Record<Part, string>> & { tail?: string[] }

export const PART_LABELS: Record<Part, string> = {
  hips: 'Hips / pelvis', spine: 'Spine / waist', chest: 'Chest / torso', neck: 'Neck', head: 'Head',
  upperArmA: 'Near upper arm', forearmA: 'Near forearm', handA: 'Near hand',
  upperArmB: 'Far upper arm', forearmB: 'Far forearm', handB: 'Far hand',
  thighA: 'Near thigh', shinA: 'Near shin', footA: 'Near foot',
  thighB: 'Far thigh', shinB: 'Far shin', footB: 'Far foot',
}
export const PARTS = Object.keys(PART_LABELS) as Part[]

type Level = 'upper' | 'lower' | 'end'
type LimbInfo = { limb: 'arm' | 'leg'; level: Level } | null

function limbOf(name: string): LimbInfo | 'clavicle' | null {
  const c = classifyBone(name)
  const n = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  const role = c?.role
  if (role === 'upperarm') return { limb: 'arm', level: 'upper' }
  if (role === 'forearm') return { limb: 'arm', level: 'lower' }
  if (role === 'hand') return { limb: 'arm', level: 'end' }
  if (role === 'thigh') return { limb: 'leg', level: 'upper' }
  if (role === 'shin') return { limb: 'leg', level: 'lower' }
  if (role === 'foot') return { limb: 'leg', level: 'end' }
  if (role === 'clavicle') return 'clavicle'
  if (!role) {
    // plain "arm_L" / "leg front": the upper segment
    if (/\barms?\b/.test(n) || /arm\s?\d*$/.test(n.replace(/[^a-z0-9 ]/g, ' ').trim().split(' ')[0] ?? '')) return { limb: 'arm', level: 'upper' }
    if (/\blegs?\b/.test(n) || /^leg/.test(n)) return { limb: 'leg', level: 'upper' }
  }
  return null
}

/** L/R from the name, or front/back ("near"/"far") for side-view rigs. */
function sideOf(name: string): string {
  const n = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const t = n.split(' ')
  if (t.some((x) => ['front', 'near', 'fore'].includes(x)) && !/forearm/.test(n.replace(/ /g, ''))) return 'F'
  if (t.some((x) => ['back', 'far', 'rear', 'behind'].includes(x))) return 'K'
  const c = classifyBone(name)
  if (c?.side) return c.side
  if (t.includes('l') || t.includes('left')) return 'L'
  if (t.includes('r') || t.includes('right')) return 'R'
  return ''
}

function depths(doc: SkeletonDoc): Map<string, number> {
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const out = new Map<string, number>()
  const depth = (id: string, guard = 0): number => {
    if (out.has(id)) return out.get(id)!
    const b = byId.get(id)
    const d = !b || b.parentId === null || guard > 256 ? 0 : depth(b.parentId, guard + 1) + 1
    out.set(id, d)
    return d
  }
  for (const b of doc.bones) depth(b.id)
  return out
}

function isAncestor(doc: SkeletonDoc, anc: string, id: string): boolean {
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  let cur = byId.get(id)?.parentId ?? null
  for (let i = 0; cur && i < 256; i++) {
    if (cur === anc) return true
    cur = byId.get(cur)?.parentId ?? null
  }
  return false
}

/** Top draw order of the slots on a bone and everything below it: the near limb draws on top. */
function drawDepth(doc: SkeletonDoc, boneId: string): number {
  let best = -Infinity
  for (const s of doc.slots) if (s.boneId === boneId || isAncestor(doc, boneId, s.boneId)) best = Math.max(best, s.order)
  return best
}

// bones a preset should leave alone (they keep following their parent)
const SKIP = ['finger', 'thumb', 'toe', 'hair', 'ear', 'eye', 'brow', 'mouth', 'jaw', 'weapon', 'sword', 'gun', 'glow', 'shadow', 'smoke', 'fx', 'iris', 'pupil', 'bust']

/** Guess the body part of every bone from its name. Anything it can't place is left out. */
export function detectRoles(doc: SkeletonDoc): RoleMap {
  const depth = depths(doc)
  const shallow = (ids: string[]) => ids.sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0))[0]
  const map: RoleMap = {}
  const central: Record<'hips' | 'spine' | 'chest' | 'neck' | 'head', string[]> = { hips: [], spine: [], chest: [], neck: [], head: [] }
  // limb candidates by side key and limb/level
  const limbs = new Map<string, Record<string, string[]>>()
  const tail: string[] = []
  for (const b of doc.bones) {
    if (b.parentId === null) continue
    const n = b.name.toLowerCase()
    if (/tail/.test(n)) { tail.push(b.id); continue }
    const words = b.name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean)
    if (words.some((w) => SKIP.some((k) => w.startsWith(k)))) continue
    const c = classifyBone(b.name)
    if (c && (c.role in central)) { central[c.role as keyof typeof central].push(b.id); continue }
    const l = limbOf(b.name)
    if (!l) continue
    const side = sideOf(b.name)
    const key = l === 'clavicle' ? 'arm:clavicle' : `${l.limb}:${l.level}`
    const rec = limbs.get(side) ?? {}
    ;(rec[key] ??= []).push(b.id)
    limbs.set(side, rec)
  }
  for (const k of Object.keys(central) as (keyof typeof central)[]) if (central[k].length) map[k] = shallow(central[k])

  // Pair up sides. Front/back names win; otherwise the side drawn on top is the near one (A).
  const sides = [...limbs.keys()]
  const order = (side: string) => {
    const rec = limbs.get(side)!
    return Math.max(...Object.values(rec).flat().map((id) => drawDepth(doc, id)))
  }
  let pairs: [string, 'A' | 'B'][] = []
  if (sides.includes('F') || sides.includes('K')) pairs = [['F', 'A'], ['K', 'B']]
  else if (sides.includes('L') || sides.includes('R')) {
    const a = order('L') >= order('R') ? 'L' : 'R'
    pairs = [[a, 'A'], [a === 'L' ? 'R' : 'L', 'B']]
  }
  const assign = (side: string, ab: 'A' | 'B') => {
    const rec = limbs.get(side)
    if (!rec) return
    const pick = (key: string) => (rec[key]?.length ? shallow(rec[key]) : undefined)
    const upper = pick('arm:upper') ?? pick('arm:clavicle')
    const set = (part: Part, id?: string) => { if (id && !map[part]) map[part] = id }
    set(`upperArm${ab}` as Part, upper)
    set(`forearm${ab}` as Part, pick('arm:lower'))
    set(`hand${ab}` as Part, pick('arm:end'))
    set(`thigh${ab}` as Part, pick('leg:upper'))
    set(`shin${ab}` as Part, pick('leg:lower'))
    set(`foot${ab}` as Part, pick('leg:end'))
  }
  for (const [side, ab] of pairs) assign(side, ab)
  // unnamed sides ("arm", "leg" twice): the one drawn on top is near
  const loose = limbs.get('')
  if (loose) {
    for (const [limb, upper] of [['arm', 'upperArm'], ['leg', 'thigh']] as const) {
      const ids = (loose[`${limb}:upper`] ?? []).slice().sort((a, b) => drawDepth(doc, b) - drawDepth(doc, a))
      if (ids[0] && !map[`${upper}A` as Part]) map[`${upper}A` as Part] = ids[0]
      if (ids[1] && !map[`${upper}B` as Part]) map[`${upper}B` as Part] = ids[1]
    }
  }
  if (tail.length) map.tail = tail.sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0))
  return map
}

/* ---------------- presets ---------------- */

/** A channel of one body part at one key. r = degrees (+ = forward / lean forward), up and fwd in
 * fractions of the character's height, sx/sy scale multipliers, level = keep a foot flat (0..1),
 * flash = red hit tint (0..1). */
type Ch = { r?: number; up?: number; fwd?: number; sx?: number; sy?: number; level?: number; flash?: number }
type Target = Part | 'body' | 'lean' | 'root' | 'all'
type PKey = { t: number; e?: Easing; p: Partial<Record<Target, Ch>> }

export interface Preset {
  id: string
  name: string
  icon: string
  description: string
  duration: number
  loop: boolean
  /** body parts it can't do without (any one of each inner list) */
  needs: Part[][]
  kind: 'character' | 'any'
  keys: PKey[]
  tail?: { amp: number; cycles: number }
}

const cyc = (a: number, b: number, c: number, d: number) => [a, b, c, d, a] // 5 keys of a loop

function loopKeys(times: number[], parts: Partial<Record<Target, Ch[]>>, e: Easing = 'easeInOut'): PKey[] {
  return times.map((t, i) => ({ t, e, p: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v![i]])) }))
}
const R = (...v: number[]) => v.map((r) => ({ r }))
const LEG = (thigh: number[], shin: number[]) => ({ thigh: R(...thigh), shin: R(...shin) })

function gait(o: { thigh: number; knee: number[]; arm: number; fore: number[]; bob: number; lean: number; head: number }): PKey[] {
  const t = [0, 0.25, 0.5, 0.75, 1]
  const A = LEG(cyc(o.thigh, 0, -o.thigh, 0), [...o.knee, o.knee[0]])
  const B = LEG(cyc(-o.thigh, 0, o.thigh, 0), [o.knee[2], o.knee[3], o.knee[0], o.knee[1], o.knee[2]])
  return loopKeys(t, {
    thighA: A.thigh, shinA: A.shin, thighB: B.thigh, shinB: B.shin,
    footA: t.map(() => ({ level: 0.8 })), footB: t.map(() => ({ level: 0.8 })),
    upperArmA: R(...cyc(-o.arm, 0, o.arm, 0)), upperArmB: R(...cyc(o.arm, 0, -o.arm, 0)),
    forearmA: R(...o.fore, o.fore[0]), forearmB: R(o.fore[2], o.fore[3], o.fore[0], o.fore[1], o.fore[2]),
    body: cyc(-o.bob, o.bob * 0.8, -o.bob, o.bob * 0.8).map((up) => ({ up })),
    lean: R(o.lean, o.lean * 0.8, o.lean, o.lean * 0.8, o.lean),
    head: R(-o.head, -o.head * 0.5, -o.head, -o.head * 0.5, -o.head),
  })
}

export const PRESETS: Preset[] = [
  {
    id: 'idle', name: 'Idle', icon: '🫁', description: 'A gentle breathing loop', duration: 2, loop: true, needs: [], kind: 'any',
    keys: loopKeys([0, 0.5, 1], {
      body: [{}, { up: -0.006, sx: 0.99, sy: 1.02 }, {}],
      lean: R(0, 1.5, 0), head: R(0, -1.2, 0),
      upperArmA: R(0, 2.5, 0), upperArmB: R(0, -2, 0), forearmA: R(0, 2, 0), forearmB: R(0, 2, 0),
    }),
    tail: { amp: 5, cycles: 1 },
  },
  {
    id: 'walk', name: 'Walk', icon: '🚶', description: 'One stride, both feet, looping', duration: 1, loop: true, needs: [['thighA'], ['thighB']], kind: 'character',
    keys: gait({ thigh: 25, knee: [-5, -12, -18, -50], arm: 18, fore: [12, 8, 20, 8], bob: 0.015, lean: 4, head: 2 }),
    tail: { amp: 8, cycles: 1 },
  },
  {
    id: 'run', name: 'Run', icon: '🏃', description: 'A fast, leaning run cycle', duration: 0.62, loop: true, needs: [['thighA'], ['thighB']], kind: 'character',
    keys: gait({ thigh: 40, knee: [-10, -30, -25, -95], arm: 35, fore: [70, 60, 80, 60], bob: 0.03, lean: 12, head: 6 }),
    tail: { amp: 14, cycles: 1 },
  },
  {
    id: 'jump', name: 'Jump', icon: '🦘', description: 'Crouch, take off, tuck and land', duration: 1, loop: false, needs: [], kind: 'any',
    keys: [
      { t: 0, e: 'easeOut', p: {} },
      { t: 0.22, e: 'easeIn', p: { body: { up: -0.07, sx: 1.1, sy: 0.86 }, thighA: { r: 30 }, thighB: { r: 25 }, shinA: { r: -60 }, shinB: { r: -55 }, footA: { level: 0.9 }, footB: { level: 0.9 }, lean: { r: 14 }, head: { r: -6 }, upperArmA: { r: -35 }, upperArmB: { r: -30 }, forearmA: { r: 20 }, forearmB: { r: 20 } } },
      { t: 0.34, e: 'easeOut', p: { body: { up: 0.1, sx: 0.92, sy: 1.14 }, thighA: { r: -8 }, thighB: { r: -5 }, shinA: { r: -5 }, shinB: { r: -5 }, lean: { r: -2 }, upperArmA: { r: 150 }, upperArmB: { r: 140 }, forearmA: { r: 10 }, forearmB: { r: 10 } } },
      { t: 0.55, e: 'easeIn', p: { body: { up: 0.24 }, thighA: { r: 45 }, thighB: { r: 40 }, shinA: { r: -80 }, shinB: { r: -75 }, lean: { r: 6 }, upperArmA: { r: 90 }, upperArmB: { r: 80 }, forearmA: { r: 30 }, forearmB: { r: 30 } } },
      { t: 0.74, e: 'easeOut', p: { body: { up: -0.05, sx: 1.12, sy: 0.86 }, thighA: { r: 28 }, thighB: { r: 24 }, shinA: { r: -55 }, shinB: { r: -50 }, footA: { level: 0.9 }, footB: { level: 0.9 }, lean: { r: 12 }, upperArmA: { r: -10 }, upperArmB: { r: -15 } } },
      { t: 1, p: {} },
    ],
  },
  {
    id: 'attack', name: 'Attack', icon: '⚔️', description: 'Wind up, swing the near arm, recover', duration: 0.7, loop: false, needs: [['upperArmA', 'upperArmB']], kind: 'character',
    keys: [
      { t: 0, e: 'easeOut', p: {} },
      { t: 0.32, e: 'easeIn', p: { upperArmA: { r: -80 }, forearmA: { r: 40 }, upperArmB: { r: 20 }, lean: { r: -10 }, head: { r: -4 }, body: { fwd: -0.03 }, thighA: { r: 8 }, thighB: { r: -8 } } },
      { t: 0.45, e: 'easeOut', p: { upperArmA: { r: 100 }, forearmA: { r: 5 }, upperArmB: { r: -25 }, lean: { r: 16 }, head: { r: 6 }, body: { fwd: 0.06 }, thighA: { r: 20 }, thighB: { r: -15 } } },
      { t: 0.62, e: 'easeInOut', p: { upperArmA: { r: 85 }, forearmA: { r: 10 }, upperArmB: { r: -20 }, lean: { r: 12 }, head: { r: 4 }, body: { fwd: 0.05 }, thighA: { r: 18 }, thighB: { r: -12 } } },
      { t: 1, p: {} },
    ],
  },
  {
    id: 'hit', name: 'Hit', icon: '💥', description: 'Recoil from a blow, with a red flash', duration: 0.5, loop: false, needs: [], kind: 'any',
    keys: [
      { t: 0, e: 'easeOut', p: {} },
      { t: 0.12, e: 'easeInOut', p: { lean: { r: -16 }, head: { r: -18 }, body: { fwd: -0.05, up: 0.01, sx: 0.94, sy: 1.06 }, upperArmA: { r: -30 }, upperArmB: { r: -35 }, forearmA: { r: 25 }, forearmB: { r: 25 }, all: { flash: 1 } } },
      { t: 0.35, e: 'easeInOut', p: { lean: { r: -6 }, head: { r: -5 }, body: { fwd: -0.015 }, upperArmA: { r: -8 }, upperArmB: { r: -8 }, all: { flash: 0 } } },
      { t: 1, p: { all: { flash: 0 } } },
    ],
  },
  {
    id: 'knockout', name: 'Knock-out', icon: '😵', description: 'Reel back and fall flat', duration: 1.3, loop: false, needs: [['chest', 'spine', 'hips']], kind: 'character',
    keys: [
      { t: 0, e: 'easeOut', p: {} },
      { t: 0.18, e: 'easeIn', p: { lean: { r: -20 }, head: { r: -20 }, upperArmA: { r: -40 }, upperArmB: { r: -45 } } },
      { t: 0.62, e: 'easeOut', p: { root: { r: -88 }, lean: { r: -10 }, head: { r: 10 }, upperArmA: { r: -120 }, upperArmB: { r: -100 }, thighA: { r: 20 }, thighB: { r: 35 }, shinA: { r: -20 } } },
      { t: 0.75, e: 'easeInOut', p: { root: { r: -83 }, lean: { r: -8 }, head: { r: 4 }, upperArmA: { r: -110 }, upperArmB: { r: -95 }, thighA: { r: 22 }, thighB: { r: 30 }, shinA: { r: -15 } } },
      { t: 1, p: { root: { r: -88 }, lean: { r: -5 }, head: { r: 8 }, upperArmA: { r: -95 }, upperArmB: { r: -80 }, thighA: { r: 15 }, thighB: { r: 25 }, shinA: { r: -10 } } },
    ],
  },
  {
    id: 'bounce', name: 'Bounce', icon: '⚽', description: 'Squash, hop and stretch, looping', duration: 0.8, loop: true, needs: [], kind: 'any',
    keys: [
      { t: 0, e: 'easeOut', p: { body: { sx: 1.12, sy: 0.88 } } },
      { t: 0.12, e: 'easeOut', p: { body: { up: 0.03, sx: 0.94, sy: 1.08 } } },
      { t: 0.5, e: 'easeIn', p: { body: { up: 0.16 } } },
      { t: 0.88, e: 'easeIn', p: { body: { up: 0.03, sx: 0.95, sy: 1.06 } } },
      { t: 1, p: { body: { sx: 1.12, sy: 0.88 } } },
    ],
  },
  {
    id: 'pulse', name: 'Pulse', icon: '💓', description: 'Grow and settle, looping', duration: 1, loop: true, needs: [], kind: 'any',
    keys: loopKeys([0, 0.5, 1], { body: [{}, { sx: 1.08, sy: 1.08 }, {}] }),
  },
  {
    id: 'float', name: 'Float', icon: '🎈', description: 'Hover up and down, looping', duration: 2.4, loop: true, needs: [], kind: 'any',
    keys: loopKeys([0, 0.5, 1], { body: [{ r: -1.5 }, { up: 0.05, r: 1.5 }, { r: -1.5 }] }),
    tail: { amp: 6, cycles: 1 },
  },
  {
    id: 'wobble', name: 'Wobble', icon: '🍮', description: 'A jelly wobble that settles', duration: 0.9, loop: false, needs: [], kind: 'any',
    keys: [
      { t: 0, e: 'easeOut', p: {} },
      { t: 0.15, e: 'easeInOut', p: { body: { r: 10, sx: 0.95, sy: 1.05 } } },
      { t: 0.35, e: 'easeInOut', p: { body: { r: -8, sx: 1.04, sy: 0.96 } } },
      { t: 0.55, e: 'easeInOut', p: { body: { r: 5 } } },
      { t: 0.75, e: 'easeInOut', p: { body: { r: -2 } } },
      { t: 1, p: {} },
    ],
  },
  {
    id: 'spin', name: 'Spin win', icon: '🌀', description: 'Anticipate, spin and pop', duration: 1.2, loop: false, needs: [], kind: 'any',
    keys: [
      { t: 0, e: 'easeInOut', p: {} },
      { t: 0.15, e: 'easeIn', p: { body: { r: -10, sx: 0.9, sy: 0.9 } } },
      { t: 0.6, e: 'easeOut', p: { body: { r: 360, sx: 1.25, sy: 1.25, up: 0.06 } } },
      { t: 0.8, e: 'easeInOut', p: { body: { r: 360, sx: 0.95, sy: 0.95 } } },
      { t: 1, p: { body: { r: 360 } } },
    ],
  },
]

/* ---------------- geometry ---------------- */

const I: Mat = [1, 0, 0, 1, 0, 0]
const det = (m: Mat) => m[0] * m[3] - m[1] * m[2]

type Rig = {
  doc: SkeletonDoc
  world: Map<string, Mat>
  parentOf: Map<string, string | null>
  height: number
  facing: 1 | -1
}

const parentMat = (rig: Rig, id: string): Mat => {
  const p = rig.parentOf.get(id)
  return (p && rig.world.get(p)) || I
}

/** +1 or -1: the local rotation that moves this bone's tip forward. Limbs use their own direction
 * (a hanging arm swings forward the other way from a raised one); bones with no clear direction
 * and torso parts lean like an upright body. */
function forwardSign(rig: Rig, id: string, limb: boolean): 1 | -1 {
  const s = Math.sign(det(parentMat(rig, id))) || 1
  const m = rig.world.get(id) ?? I
  const ax = m[0], ay = m[1]
  const len = Math.hypot(ax, ay) || 1
  if (limb && Math.abs(ay) / len > 0.3) {
    // tip velocity for +θ in y-down space is s·(-ay, ax); forward is +x·facing
    return (Math.sign(s * -ay * rig.facing) || 1) as 1 | -1
  }
  if (limb) return (-s * rig.facing) as 1 | -1 // treat as hanging
  return (s * rig.facing) as 1 | -1 // upright: the part above the pivot moves forward
}

/** A world-space move (px, y down) in the bone's parent space. */
function toParent(rig: Rig, id: string, wx: number, wy: number): [number, number] {
  const m = parentMat(rig, id)
  const d = det(m)
  if (Math.abs(d) < 1e-9) return [wx, wy]
  return [(m[3] * wx - m[2] * wy) / d, (-m[1] * wx + m[0] * wy) / d]
}

/* ---------------- building ---------------- */

export interface PresetOptions {
  facing?: 1 | -1
  /** 0.25–2: amplitude multiplier */
  strength?: number
  /** 0.25–3: playback speed multiplier (duration / speed) */
  speed?: number
  /** clip name (default: the preset name, made unique) */
  name?: string
  /** bone mapping (default: detectRoles) */
  roles?: RoleMap
}

/** Bones that carry the whole-body moves (bob, lean-in, squash): the top torso bones, or for a
 * rig with no torso names, the root's child with the most artwork under it. */
export function bodyBones(doc: SkeletonDoc, roles: RoleMap): string[] {
  const torso = (['hips', 'spine', 'chest'] as const).map((k) => roles[k]).filter((x): x is string => !!x)
  const tops = torso.filter((id) => !torso.some((o) => o !== id && isAncestor(doc, o, id)))
  if (tops.length) return tops
  const root = doc.bones.find((b) => b.parentId === null)
  if (!root) return []
  const kids = doc.bones.filter((b) => b.parentId === root.id)
  const weight = (id: string) => doc.slots.filter((s) => s.boneId === id || isAncestor(doc, id, s.boneId)).length
  const best = kids.map((b) => ({ id: b.id, w: weight(b.id) })).sort((a, b) => b.w - a.w)[0]
  const rootSlots = doc.slots.filter((s) => s.boneId === root.id).length
  return best && best.w > 0 && best.w >= rootSlots ? [best.id] : [root.id]
}

export function presetAvailability(doc: SkeletonDoc, preset: Preset, roles: RoleMap): { ok: boolean; reason?: string } {
  if (doc.bones.length === 0) return { ok: false, reason: 'Add a bone first' }
  for (const group of preset.needs) {
    if (!group.some((p) => roles[p])) return { ok: false, reason: `Needs a ${group.map((p) => PART_LABELS[p].toLowerCase()).join(' or ')} bone` }
  }
  return { ok: true }
}

function uniqueName(doc: SkeletonDoc, base: string): string {
  const names = new Set(doc.animations.map((a) => a.name))
  if (!names.has(base)) return base
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`
}

const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'a' + Math.random().toString(36).slice(2))

/** Build the preset as a new animation clip for this rig (the document is not changed). */
export function buildPresetAnimation(doc: SkeletonDoc, presetId: string, opts: PresetOptions = {}): Animation {
  const preset = PRESETS.find((p) => p.id === presetId)
  if (!preset) throw new Error(`Unknown preset "${presetId}". Presets: ${PRESETS.map((p) => p.id).join(', ')}`)
  const roles = opts.roles ?? detectRoles(doc)
  const avail = presetAvailability(doc, preset, roles)
  if (!avail.ok) throw new Error(`${preset.name}: ${avail.reason}`)
  const strength = Math.min(2, Math.max(0.25, opts.strength ?? 1))
  const speed = Math.min(3, Math.max(0.25, opts.speed ?? 1))
  const duration = Math.round((preset.duration / speed) * 1000) / 1000
  const b = animationBounds(doc, null, null)
  const rig: Rig = {
    doc,
    world: poseWorld(doc, null, 0),
    parentOf: new Map(doc.bones.map((x) => [x.id, x.parentId])),
    height: Math.max(20, b.h || 100),
    facing: opts.facing ?? 1,
  }
  const bone = new Map(doc.bones.map((x) => [x.id, x]))
  const body = bodyBones(doc, roles)
  const lean = roles.chest ?? roles.spine
  const root = doc.bones.find((x) => x.parentId === null)?.id
  const limbParts = new Set<Part>(['upperArmA', 'forearmA', 'handA', 'upperArmB', 'forearmB', 'handB', 'thighA', 'shinA', 'footA', 'thighB', 'shinB', 'footB'])

  // which bones a target drives
  const bonesFor = (t: Target): string[] => {
    if (t === 'body') return body
    if (t === 'lean') return lean ? [lean] : []
    if (t === 'root') return root ? [root] : []
    if (t === 'all') return []
    const id = roles[t]
    if (!id) return []
    // a knee or elbow only bends when the lower segment has art of its own; on a rigid one-piece
    // leg (the image sits on the thigh) bending it would just pull the shoe away from the leg
    if (/^(shin|forearm)/.test(t) && !carriesArt(id)) return []
    return [id]
  }
  function carriesArt(id: string): boolean {
    return doc.slots.some((sl) => (sl.boneId === id && sl.imageId) ||
      [sl.mesh, ...Object.values(sl.meshes ?? {})].some((m) => m?.weights?.some((vw) => vw.some((w) => w.boneId === id && w.weight > 0.05))))
  }
  const allTargets = new Set<Target>()
  for (const k of preset.keys) for (const t of Object.keys(k.p) as Target[]) allTargets.add(t)

  // per bone, per key: accumulated raw offsets
  type Acc = { r: number; x: number; y: number; sx: number; sy: number }
  const accs = new Map<string, Acc[]>()
  const accFor = (id: string) => {
    let a = accs.get(id)
    if (!a) { a = preset.keys.map(() => ({ r: 0, x: 0, y: 0, sx: 1, sy: 1 })); accs.set(id, a) }
    return a
  }
  const H = rig.height
  const scaleBone = body.length === 1 ? body[0] : root
  preset.keys.forEach((key, ki) => {
    for (const t of allTargets) {
      if (t === 'all') continue
      const ch: Ch = key.p[t] ?? {}
      for (const id of bonesFor(t)) {
        const a = accFor(id)[ki]
        const isLimb = limbParts.has(t as Part)
        if (ch.r) a.r += ch.r * strength * forwardSign(rig, id, isLimb) * (t === 'body' && preset.kind === 'any' ? rig.facing : 1)
        if (ch.up || ch.fwd) {
          const [lx, ly] = toParent(rig, id, (ch.fwd ?? 0) * rig.facing * H * strength, -(ch.up ?? 0) * H * strength)
          a.x += lx
          a.y += ly
        }
        if (t !== 'body') {
          if (ch.sx) a.sx *= 1 + (ch.sx - 1) * strength
          if (ch.sy) a.sy *= 1 + (ch.sy - 1) * strength
        }
      }
      // squash & stretch: one bone for the whole body (several torso tops would scale apart)
      if (t === 'body' && (ch.sx || ch.sy) && scaleBone) {
        const a = accFor(scaleBone)[ki]
        if (ch.sx) a.sx *= 1 + (ch.sx - 1) * strength
        if (ch.sy) a.sy *= 1 + (ch.sy - 1) * strength
      }
    }
    // keep feet level: undo the thigh + shin turn above them
    for (const side of ['A', 'B'] as const) {
      const foot = roles[`foot${side}`]
      const level = key.p[`foot${side}`]?.level
      if (!foot || !level) continue
      let undo = 0
      for (const p of [`thigh${side}`, `shin${side}`] as const) {
        const id = roles[p]
        if (id && isAncestor(doc, id, foot)) undo += accs.get(id)?.[ki].r ?? 0
      }
      accFor(foot)[ki].r -= undo * level
    }
  })
  // tail: a travelling wave down the chain
  if (preset.tail && roles.tail?.length) {
    roles.tail.forEach((id, i) => {
      const acc = accFor(id)
      preset.keys.forEach((key, ki) => {
        acc[ki].r += preset.tail!.amp * strength * Math.sin(2 * Math.PI * (key.t * preset.tail!.cycles - i * 0.09))
      })
    })
  }

  const tracks: Record<string, BoneTrack> = {}
  for (const [id, acc] of accs) {
    const b0 = bone.get(id)
    if (!b0) continue
    if (acc.every((a) => !a.r && !a.x && !a.y && a.sx === 1 && a.sy === 1)) continue
    const s: Transform = b0.setup
    tracks[id] = {
      boneId: id,
      keys: preset.keys.map((key, ki) => ({
        time: Math.round(key.t * duration * 1e4) / 1e4,
        easing: key.e ?? 'easeInOut',
        value: {
          ...s,
          rotation: s.rotation + acc[ki].r,
          x: s.x + acc[ki].x,
          y: s.y + acc[ki].y,
          scaleX: s.scaleX * acc[ki].sx,
          scaleY: s.scaleY * acc[ki].sy,
        },
      })),
    }
  }
  if (preset.loop) for (const t of Object.values(tracks)) {
    // close the loop exactly (the last key repeats the first)
    const k = t.keys
    k[k.length - 1] = { ...k[k.length - 1], value: { ...k[0].value } }
  }

  const anim: Animation = { id: uid(), name: opts.name?.trim() || uniqueName(doc, preset.id), duration, tracks }
  // hit flash: a red multiply on every visible part
  if (preset.keys.some((k) => k.p.all?.flash !== undefined)) {
    const colorTracks: Record<string, ColorTrack> = {}
    for (const slot of doc.slots) {
      if (slot.clip) continue
      const c = slot.color ?? WHITE
      colorTracks[slot.id] = {
        slotId: slot.id,
        keys: preset.keys.map((key) => {
          const f = Math.min(1, (key.p.all?.flash ?? 0) * strength)
          return { time: Math.round(key.t * duration * 1e4) / 1e4, r: c.r, g: c.g * (1 - 0.45 * f), b: c.b * (1 - 0.45 * f), a: c.a, easing: key.e ?? 'easeInOut' }
        }),
      }
    }
    anim.colorTracks = colorTracks
  }
  if (!Object.keys(anim.tracks).length) throw new Error(`${preset.name}: none of this rig's bones could be matched. Pick the bones under “Bones used”.`)
  return anim
}

/** Is this clip name a loop? (Used when handing clips to Sprite Puppeteer, which has no loop flag in Keyframe clips.) */
export function presetLoops(name: string): boolean | undefined {
  const p = PRESETS.find((x) => x.id === name.replace(/\s+\d+$/, ''))
  return p?.loop
}
