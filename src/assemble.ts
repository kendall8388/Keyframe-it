// Assemble loose, named character parts into a standing humanoid rig. Each part is
// classified by name (head, torso, upperArmL, thighR, …) and placed onto a canonical
// skeleton sized from the parts — a recognizable starting figure to refine, instead of
// scattered pieces. Unknown-named parts are added centred so nothing is lost.

import type { Bone, ImageAsset, Slot, Transform } from './types'
import { IDENTITY_TRANSFORM } from './types'
import { classifyBone } from './autorig'

const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)
const T = (p: Partial<Transform>): Transform => ({ ...IDENTITY_TRANSFORM, ...p })

export interface AssemblePart {
  name: string
  src: string
  width: number
  height: number
}

/** Build bones + slots + images that arrange the parts into a humanoid. */
export function assembleHumanoid(parts: AssemblePart[]): {
  bones: Bone[]
  slots: Slot[]
  images: ImageAsset[]
} {
  const images: ImageAsset[] = []
  const imgOf = new Map<AssemblePart, string>()
  const byKey = new Map<string, AssemblePart>()
  for (const p of parts) {
    const id = uid()
    images.push({ id, name: p.name, src: p.src, width: p.width, height: p.height })
    imgOf.set(p, id)
    const c = classifyBone(p.name)
    if (c) byKey.set(`${c.role}:${c.side}`, p)
  }
  const get = (role: string, side = '') => byKey.get(`${role}:${side}`)

  // proportions, sized from the parts where available
  const torso = get('chest') ?? get('spine')
  const TW = torso?.width ?? 90
  const TH = torso?.height ?? 130
  const head = get('head')
  const HH = head?.height ?? Math.round(TH * 0.6)
  const limbLen = (p: AssemblePart | undefined, def: number) =>
    p ? Math.max(p.width, p.height) : def

  const bones: Bone[] = []
  const slots: Slot[] = []
  const id: Record<string, string> = {}
  const limbOffset = (len: number) => T({ x: len / 2, rotation: -90 }) // lay vertical art along the bone

  const addBone = (key: string, name: string, parentId: string, setup: Transform, length = 0) => {
    const bid = uid()
    id[key] = bid
    bones.push({ id: bid, name, parentId, length, setup })
    return bid
  }
  const addSlot = (p: AssemblePart, boneId: string, offset: Transform, order: number) => {
    slots.push({ id: uid(), name: p.name, boneId, imageId: imgOf.get(p)!, offset, order })
  }

  // --- core column: hips → torso → head (+ hair) ---
  addBone('hips', 'hips', 'root', T({})) // pelvis at the origin
  addBone('torso', 'torso', id.hips, T({ x: 0, y: -TH / 2 }))
  if (torso) addSlot(torso, id.torso, T({}), 3)
  if (head) {
    addBone('head', 'head', id.torso, T({ x: 0, y: -(TH / 2 + HH * 0.4) }))
    addSlot(head, id.head, T({}), 4)
  }
  const hair = get('hair')
  if (hair) {
    addBone('hair', 'hair', id.head ?? id.torso, T({ x: 0, y: -HH * 0.2 }))
    addSlot(hair, id.hair, T({}), 2)
  }

  // --- arms (each side: upperArm → foreArm → hand) ---
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? -1 : 1
    const z = side === 'L' ? 2 : 5 // left arm behind torso, right arm in front
    const ua = get('upperarm', side)
    const fa = get('forearm', side)
    const hand = get('hand', side)
    if (!ua && !fa && !hand) continue
    let parent = id.torso
    let armLen = 0
    if (ua) {
      armLen = limbLen(ua, 70)
      parent = addBone(`ua:${side}`, `upperArm${side}`, id.torso, T({ x: sx * TW * 0.5, y: -TH * 0.32, rotation: sx < 0 ? 105 : 75 }), armLen)
      addSlot(ua, parent, limbOffset(armLen), z)
    }
    if (fa) {
      const faLen = limbLen(fa, 60)
      parent = addBone(`fa:${side}`, `foreArm${side}`, parent, T({ x: armLen, y: 0, rotation: sx < 0 ? 8 : -8 }), faLen)
      addSlot(fa, parent, limbOffset(faLen), z)
      armLen = faLen
    }
    if (hand) {
      const hb = addBone(`hand:${side}`, `hand${side}`, parent, T({ x: armLen, y: 0 }))
      addSlot(hand, hb, T({}), z)
    }
  }

  // --- legs (each side: thigh → shin → foot) ---
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? -1 : 1
    const thigh = get('thigh', side)
    const shin = get('shin', side)
    const foot = get('foot', side)
    if (!thigh && !shin && !foot) continue
    let parent = id.hips
    let legLen = 0
    if (thigh) {
      legLen = limbLen(thigh, 90)
      parent = addBone(`th:${side}`, `thigh${side}`, id.hips, T({ x: sx * TW * 0.26, y: 0, rotation: sx < 0 ? 95 : 85 }), legLen)
      addSlot(thigh, parent, limbOffset(legLen), 1)
    }
    if (shin) {
      const sLen = limbLen(shin, 90)
      parent = addBone(`sh:${side}`, `shin${side}`, parent, T({ x: legLen, y: 0, rotation: sx < 0 ? 4 : -4 }), sLen)
      addSlot(shin, parent, limbOffset(sLen), 1)
      legLen = sLen
    }
    if (foot) {
      const fb = addBone(`foot:${side}`, `foot${side}`, parent, T({ x: legLen, y: 0 }))
      addSlot(foot, fb, T({}), 1)
    }
  }

  // unknown-named parts → keep them, centred on root for the user to place
  for (const p of parts) {
    if (!classifyBone(p.name)) addSlot(p, 'root', T({}), 10)
  }

  return { bones, slots, images }
}

// dev-only: expose for testing
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __assemble: unknown }).__assemble = { assembleHumanoid }
}
