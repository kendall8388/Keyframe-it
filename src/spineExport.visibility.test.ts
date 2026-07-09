import { describe, expect, it } from 'vitest'
import { buildSpineSkeleton } from './spineExport'
import { bone, core, doc, image, parseJson, slot } from './testkit'
import { resolveAttachmentLayers, resolveColor, WHITE } from './engine/pose'
import type { Animation, SkeletonDoc } from './types'

// "Parts vanish in my game" audit: for every animated visibility channel we export
// (attachment swaps incl. hide, colour alpha incl. step, draw order), load the exported
// JSON in the REAL spine-core runtime, sample through the clip, and require the runtime
// to show exactly the parts our engine shows.

const REGIONS = [
  { name: 'imgA', w: 32, h: 32 },
  { name: 'imgB', w: 32, h: 32 },
  { name: 'imgC', w: 32, h: 32 },
]

const makeDoc = (anims: Animation[]): SkeletonDoc =>
  doc({
    bones: [bone('root', null)],
    slots: [
      slot('a', 'root', 'imgA', 0),
      slot('b', 'root', 'imgB', 1),
      slot('c', 'root', 'imgC', 2),
    ],
    images: [image('imgA'), image('imgB'), image('imgC')],
    animations: anims,
  })

/** Runtime state at time t: per-slot attachment name + colour alpha, in draw order. */
const runtimeAt = (sd: core.SkeletonData, animName: string, t: number) => {
  const skeleton = new core.Skeleton(sd)
  const state = new core.AnimationState(new core.AnimationStateData(sd))
  skeleton.setToSetupPose()
  state.setAnimation(0, animName, false)
  state.update(t)
  state.apply(skeleton)
  skeleton.updateWorldTransform(core.Physics.update)
  const out = new Map<string, { att: string | null; alpha: number }>()
  for (const s of skeleton.slots) {
    out.set(s.data.name, { att: s.getAttachment()?.name ?? null, alpha: s.color.a })
  }
  return { slots: out, drawOrder: skeleton.drawOrder.map((s) => s.data.name) }
}

/** Our engine's expectation at time t. */
const oursAt = (d: SkeletonDoc, anim: Animation, slotName: string, t: number) => {
  const sl = d.slots.find((s) => s.name === slotName)!
  const layers = resolveAttachmentLayers(anim, sl.id, t, sl.imageId)
  const color = resolveColor(anim, sl.id, t, sl.color ?? WHITE)
  return { visible: layers.length > 0, alpha: color.a }
}

describe('exported visibility vs real runtime (vanishing-parts audit)', () => {
  it('attachment swaps: swap → hide → restore match the runtime at every sample', () => {
    const anim: Animation = {
      id: 'swap', name: 'swap', duration: 1, tracks: {},
      attachmentTracks: {
        a: { slotId: 'a', keys: [
          { time: 0, imageId: 'imgA' },
          { time: 0.4, imageId: 'imgB' },
          { time: 0.6, imageId: null }, // hidden
          { time: 0.8, imageId: 'imgA' },
        ] },
      },
    } as unknown as Animation
    const d = makeDoc([anim])
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    for (const t of [0, 0.2, 0.45, 0.65, 0.85, 1]) {
      const rt = runtimeAt(sd, 'swap', t)
      const ours = oursAt(d, anim, 'a', t)
      const rtSlot = rt.slots.get('a')!
      expect(!!rtSlot.att, `t=${t} visible`).toBe(ours.visible)
    }
    // the swapped-in attachment is the one we keyed
    expect(runtimeAt(sd, 'swap', 0.45).slots.get('a')!.att).toBe('imgB')
  })

  it('colour alpha fades and STEPPED blinks match the runtime', () => {
    const anim: Animation = {
      id: 'blink', name: 'blink', duration: 1, tracks: {},
      colorTracks: {
        b: { slotId: 'b', keys: [
          { time: 0, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
          { time: 0.5, r: 1, g: 1, b: 1, a: 0, easing: 'step' },
          { time: 1, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
        ] },
      },
    } as unknown as Animation
    const d = makeDoc([anim])
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    for (const t of [0, 0.25, 0.5, 0.7, 0.95, 1]) {
      const rt = runtimeAt(sd, 'blink', t).slots.get('b')!
      const ours = oursAt(d, anim, 'b', t)
      expect(rt.alpha, `alpha at t=${t}`).toBeCloseTo(ours.alpha, 1)
    }
    // stepped hold: still fully hidden just before the final key
    expect(runtimeAt(sd, 'blink', 0.95).slots.get('b')!.alpha).toBeLessThan(0.05)
  })

  it('draw order keys reorder the runtime slots the way our engine says', () => {
    const anim: Animation = {
      id: 'order', name: 'order', duration: 1, tracks: {},
      drawOrderTrack: { keys: [
        { time: 0, order: ['a', 'b', 'c'] },
        { time: 0.5, order: ['c', 'b', 'a'] },
      ] },
    } as unknown as Animation
    const d = makeDoc([anim])
    // our drawOrderTrack stores slot IDs — testkit slot() uses the name as the id
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    expect(runtimeAt(sd, 'order', 0.1).drawOrder).toEqual(['a', 'b', 'c'])
    expect(runtimeAt(sd, 'order', 0.8).drawOrder).toEqual(['c', 'b', 'a'])
  })

  it('a clip with NO visibility tracks leaves every part visible for its whole duration', () => {
    const anim: Animation = { id: 'move', name: 'move', duration: 1, tracks: {} } as unknown as Animation
    const d = makeDoc([anim])
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    for (const t of [0, 0.5, 1]) {
      const rt = runtimeAt(sd, 'move', t)
      for (const name of ['a', 'b', 'c']) {
        expect(rt.slots.get(name)!.att, `${name} at t=${t}`).not.toBeNull()
        expect(rt.slots.get(name)!.alpha).toBeCloseTo(1, 2)
      }
    }
  })
})
