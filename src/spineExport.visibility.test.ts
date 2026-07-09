import { describe, expect, it } from 'vitest'
import { buildSpineSkeleton, exportImageNames, referencedImageIds } from './spineExport'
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

  it('duplicate image names get UNIQUE atlas/attachment names — each part gets its own texture', () => {
    // the reported bug: hair art and eyes art both named "hair" → one atlas region name
    // used twice → Spine returns the first region for both slots (eyes drawn as hair,
    // real hair never renders)
    const d = doc({
      bones: [bone('root', null)],
      slots: [slot('eyes', 'root', 'i1', 0), slot('hairSlot', 'root', 'i2', 1)],
      images: [
        { ...image('i1', 374, 418), name: 'hair' }, // eyes art, misnamed "hair"
        { ...image('i2', 373, 337), name: 'hair' }, // the actual hair bob
      ],
    })
    const names = exportImageNames(d)
    expect(new Set(names.values()).size).toBe(2)
    expect(names.get('i1')).toBe('hair')
    expect(names.get('i2')).toBe('hair_2')
    // load with the real runtime against an atlas built from the SAME names (as the
    // exporter now writes) — each slot must bind to its own distinctly-sized region
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, [
      { name: 'hair', w: 374, h: 418 },
      { name: 'hair_2', w: 373, h: 337 },
    ])
    const skeleton = new core.Skeleton(sd)
    skeleton.setToSetupPose()
    const region = (slotName: string) => {
      const att = skeleton.slots.find((s) => s.data.name === slotName)!.getAttachment() as core.RegionAttachment
      return att.region!
    }
    expect(region('eyes').width).toBe(374)
    expect(region('eyes').height).toBe(418)
    expect(region('hairSlot').width).toBe(373)
    expect(region('hairSlot').height).toBe(337)
  })

  it('attachment-swap timelines use the deduped names too', () => {
    const anim: Animation = {
      id: 'swap', name: 'swap', duration: 1, tracks: {},
      attachmentTracks: { eyes: { slotId: 'eyes', keys: [{ time: 0.5, imageId: 'i2' }] } },
    } as unknown as Animation
    const d = doc({
      bones: [bone('root', null)],
      slots: [slot('eyes', 'root', 'i1', 0)],
      images: [{ ...image('i1', 374, 418), name: 'hair' }, { ...image('i2', 373, 337), name: 'hair' }],
      animations: [anim],
    })
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, [
      { name: 'hair', w: 374, h: 418 },
      { name: 'hair_2', w: 373, h: 337 },
    ])
    const skeleton = new core.Skeleton(sd)
    const state = new core.AnimationState(new core.AnimationStateData(sd))
    skeleton.setToSetupPose()
    state.setAnimation(0, 'swap', false)
    state.update(0.7)
    state.apply(skeleton)
    const att = skeleton.slots.find((s) => s.data.name === 'eyes')!.getAttachment() as core.RegionAttachment
    expect(att.region!.width).toBe(373) // swapped to the SECOND "hair" — its own region
  })

  it('only referenced images are considered for atlas packing', () => {
    const anim: Animation = {
      id: 'a', name: 'a', duration: 1, tracks: {},
      attachmentTracks: { s1: { slotId: 's1', keys: [{ time: 0, imageId: 'swapImg' }] } },
    } as unknown as Animation
    const d = doc({
      bones: [bone('root', null)],
      slots: [
        { ...slot('s1', 'root', 'setupImg', 0), meshes: { meshImg: { vertices: [], uvs: [], triangles: [], cols: 0, rows: 0 } } } as unknown as ReturnType<typeof slot>,
      ],
      images: [image('setupImg'), image('swapImg'), image('meshImg'), image('Gemini_Generated_Image'), image('reference_photo')],
      animations: [anim],
      skins: [{ id: 'sk', name: 'alt', attachments: { s1: 'skinImg' } }] as unknown as SkeletonDoc['skins'],
    })
    d.images.push(image('skinImg'))
    const used = referencedImageIds(d)
    expect(used).toEqual(new Set(['setupImg', 'swapImg', 'meshImg', 'skinImg']))
    expect(used.has('Gemini_Generated_Image')).toBe(false)
    expect(used.has('reference_photo')).toBe(false)
  })

  it('blink FADES bake into alpha keys — the export fades like the editor instead of flashing', () => {
    // eyelid blink: hidden → lid fades IN over 0.1s at t=1 → fades OUT over 0.2s at t=2
    const anim: Animation = {
      id: 'idle', name: 'idle', duration: 3, tracks: {},
      attachmentTracks: {
        lid: { slotId: 'lid', keys: [
          { time: 0, imageId: null },
          { time: 1, imageId: 'imgA', fade: 0.1 },
          { time: 2, imageId: null, fade: 0.2 },
        ] },
      },
    } as unknown as Animation
    const d = makeDoc([anim])
    d.slots = [slot('lid', 'root', 'imgA', 0)]
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    const at = (t: number) => runtimeAt(sd, 'idle', t).slots.get('lid')!
    // fade IN: attachment appears at t=1 with alpha ramping 0 → 1 (like the editor's crossfade)
    expect(at(0.5).att).toBeNull()
    expect(at(1.0).alpha).toBeCloseTo(0, 1)
    expect(at(1.05).att).toBe('imgA')
    expect(at(1.05).alpha).toBeCloseTo(0.5, 1)
    expect(at(1.2).alpha).toBeCloseTo(1, 1)
    // fade OUT: the null key is DELAYED to t=2.2 so the lid still exists while alpha ramps 1 → 0
    expect(at(2.1).att).toBe('imgA')
    expect(at(2.1).alpha).toBeCloseTo(0.5, 1)
    expect(at(2.19).alpha).toBeLessThan(0.1)
    expect(at(2.3).att).toBeNull()
  })

  it('a crossfade between two REAL images still snaps (not representable in Spine)', () => {
    const anim: Animation = {
      id: 'x', name: 'x', duration: 2, tracks: {},
      attachmentTracks: { a: { slotId: 'a', keys: [{ time: 1, imageId: 'imgB', fade: 0.3 }] } },
    } as unknown as Animation
    const d = makeDoc([anim])
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    const at = (t: number) => runtimeAt(sd, 'x', t).slots.get('a')!
    expect(at(0.9).att).toBe('imgA')
    expect(at(1.1).att).toBe('imgB')
    expect(at(1.1).alpha).toBeCloseTo(1, 2) // no alpha dip on a real-to-real swap
  })

  it('a RESHAPED setup mesh exports as a mesh (the sculpt is the look), an untouched grid stays a region', () => {
    // identity 2x2 grid for a 32x32 image: vertices exactly match the uv mapping
    const grid = {
      vertices: [
        { x: -16, y: -16 }, { x: 16, y: -16 },
        { x: -16, y: 16 }, { x: 16, y: 16 },
      ],
      uvs: [
        { u: 0, v: 0 }, { u: 1, v: 0 },
        { u: 0, v: 1 }, { u: 1, v: 1 },
      ],
      triangles: [0, 1, 2, 1, 3, 2],
      cols: 2, rows: 2,
    }
    const reshaped = { ...grid, vertices: [{ x: -16, y: -16 }, { x: 16, y: -16 }, { x: -16, y: 16 }, { x: 40, y: 52 }] }
    const d = doc({
      bones: [bone('root', null)],
      slots: [
        { ...slot('plain', 'root', 'imgA', 0), mesh: grid } as unknown as ReturnType<typeof slot>,
        { ...slot('sculpted', 'root', 'imgB', 1), mesh: reshaped } as unknown as ReturnType<typeof slot>,
      ],
      images: [image('imgA'), image('imgB')],
    })
    const sd = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, REGIONS)
    const skeleton = new core.Skeleton(sd)
    skeleton.setToSetupPose()
    skeleton.updateWorldTransform(core.Physics.update)
    const att = (n: string) => skeleton.slots.find((s) => s.data.name === n)!.getAttachment()!
    expect(att('plain')).toBeInstanceOf(core.RegionAttachment) // untouched grid → smaller region
    const sc = att('sculpted')
    expect(sc).toBeInstanceOf(core.MeshAttachment) // sculpt preserved
    // the dragged vertex (40, 52 editor = y-down) must be in the runtime's world vertices
    const mesh = sc as core.MeshAttachment
    const wv = new Float32Array(mesh.worldVerticesLength)
    mesh.computeWorldVertices(skeleton.slots.find((s) => s.data.name === 'sculpted')!, 0, mesh.worldVerticesLength, wv, 0, 2)
    const pts = []
    for (let i = 0; i < wv.length; i += 2) pts.push([wv[i], -wv[i + 1]]) // back to y-down
    expect(pts.some(([x, y]) => Math.hypot(x - 40, y - 52) < 0.5)).toBe(true)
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
