import { describe, expect, it } from 'vitest'
import { buildSpineSkeleton } from './spineExport'
import { parseAtlas, spineToDoc } from './importSpine'
import { bone, doc, setup } from './testkit'

// Round-trips use image-less docs so spineToDoc never needs page images / canvas.
const noImages = new Map<string, HTMLImageElement>()
const emptyAtlas = parseAtlas('page.png\nsize: 4,4\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n')

describe('parseAtlas', () => {
  it('reads 3.8-style xy/size regions', () => {
    const a = parseAtlas('sheet.png\nsize: 128,64\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\npart\n  rotate: false\n  xy: 2, 4\n  size: 30, 20\n  orig: 30, 20\n  offset: 0, 0\n  index: -1\n')
    expect(a.pages[0]).toMatchObject({ name: 'sheet.png', width: 128, height: 64 })
    expect(a.regions[0]).toMatchObject({ name: 'part', x: 2, y: 4, w: 30, h: 20 })
  })

  it('reads 4.x-style bounds regions', () => {
    const a = parseAtlas('sheet.png\nsize: 128,64\npart\n  bounds: 5, 6, 40, 22\n')
    expect(a.regions[0]).toMatchObject({ name: 'part', x: 5, y: 6, w: 40, h: 22 })
  })
})

describe('export → import round-trips (lossless for supported features)', () => {
  it('bone setup: position, rotation, shear and inherit flags survive', () => {
    const d = doc({
      bones: [
        bone('root', null),
        { ...bone('arm', 'root', { x: 12, y: -7, rotation: 33, scaleX: 1.5, shearX: 10 }), inheritRotation: false },
      ],
    })
    const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
    const { doc: imported } = spineToDoc(skel, emptyAtlas, noImages, 'rt')
    const arm = imported.bones.find((b) => b.name === 'arm')!
    expect(arm.setup.x).toBeCloseTo(12)
    expect(arm.setup.y).toBeCloseTo(-7)
    expect(arm.setup.rotation).toBeCloseTo(33)
    expect(arm.setup.scaleX).toBeCloseTo(1.5)
    expect(arm.setup.shearX ?? 0).toBeCloseTo(10)
    expect(arm.inheritRotation).toBe(false)
    const parent = imported.bones.find((b) => b.id === arm.parentId)
    expect(parent?.name).toBe('root')
  })

  it('point attachments survive with exact values and no leftover empty slots', () => {
    const d = doc({
      bones: [bone('root', null), bone('arm', 'root')],
      points: [
        { id: 'p1', name: 'muzzle', boneId: 'arm', x: 80, y: 10, rotation: 45 },
        { id: 'p2', name: 'spawn', boneId: 'root', x: 0, y: 20, rotation: -90 },
      ],
    })
    const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
    const { doc: imported, warnings } = spineToDoc(skel, emptyAtlas, noImages, 'rt')
    expect(warnings).toHaveLength(0)
    expect(imported.points).toHaveLength(2)
    const muzzle = imported.points!.find((p) => p.name === 'muzzle')!
    expect(muzzle).toMatchObject({ x: 80, y: 10, rotation: 45 })
    expect(imported.bones.find((b) => b.id === muzzle.boneId)?.name).toBe('arm')
    expect(imported.slots.filter((s) => !s.imageId && !s.clip)).toHaveLength(0)
  })

  it('physics constraints round-trip back to the original spring values', () => {
    const spring = { stiffness: 9, damping: 3, gravity: 0, wind: 0.8, motion: 1 }
    const d = doc({ bones: [bone('root', null), { ...bone('tail', 'root'), spring }] })
    const skel = buildSpineSkeleton(d, '4.2', { physics: true }) as Record<string, unknown>
    const { doc: imported } = spineToDoc(skel, emptyAtlas, noImages, 'rt')
    const tail = imported.bones.find((b) => b.name === 'tail')!
    expect(tail.spring).toBeDefined()
    expect(tail.spring!.stiffness).toBeCloseTo(spring.stiffness)
    expect(tail.spring!.damping).toBeCloseTo(spring.damping)
    expect(tail.spring!.wind).toBeCloseTo(spring.wind)
    expect(tail.spring!.motion).toBeCloseTo(spring.motion)
  })

  it('events round-trip with full payloads', () => {
    const d = doc({
      bones: [bone('root', null)],
      animations: [{
        id: 'a', name: 'clip', duration: 1,
        tracks: { root: { boneId: 'root', keys: [
          { time: 0, value: setup(), easing: 'linear' },
          { time: 1, value: setup({ rotation: 10 }), easing: 'linear' },
        ] } },
        events: [{ id: 'e', time: 0.25, name: 'hit', intValue: 7, floatValue: 2.5, stringValue: 'boom', audioName: 'sfx.wav', volume: 0.8, balance: -0.2 }],
      }],
    })
    const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
    const { doc: imported } = spineToDoc(skel, emptyAtlas, noImages, 'rt')
    const ev = imported.animations[0].events![0]
    expect(ev).toMatchObject({ name: 'hit', intValue: 7, floatValue: 2.5, stringValue: 'boom', audioName: 'sfx.wav', volume: 0.8, balance: -0.2 })
    expect(ev.time).toBeCloseTo(0.25)
  })

  it('clipping masks round-trip (points, end slot)', () => {
    const d = doc({
      bones: [bone('root', null)],
      slots: [
        { id: 'm', name: 'mask', boneId: 'root', imageId: null, offset: setup(), order: 0, clip: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }], endSlotId: 's2' } },
        { id: 's2', name: 'part2', boneId: 'root', imageId: null, offset: setup(), order: 1 },
      ],
    })
    const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
    const { doc: imported, warnings } = spineToDoc(skel, emptyAtlas, noImages, 'rt')
    expect(warnings).toHaveLength(0)
    const mask = imported.slots.find((s) => s.name === 'mask')!
    expect(mask.clip).toBeTruthy()
    expect(mask.clip!.points.map((p) => [p.x, p.y])).toEqual([[0, 0], [100, 0], [100, 80]])
    expect(imported.slots.find((s) => s.id === mask.clip!.endSlotId)?.name).toBe('part2')
  })
})

describe('Spine 4.x single-axis bone timelines', () => {
  it('translatex / translatey / scaley import as motion (they used to be dropped)', () => {
    const skel = {
      skeleton: { spine: '4.2.11' },
      bones: [{ name: 'root' }, { name: 'arm', parent: 'root', x: 5, y: 3 }],
      slots: [],
      animations: {
        move: {
          bones: {
            arm: {
              translatex: [{ time: 0, value: 0 }, { time: 1, value: 40 }],
              translatey: [{ time: 0, value: 0 }, { time: 1, value: 10 }],
              scaley: [{ time: 0, value: 1 }, { time: 1, value: 2 }],
            },
          },
        },
      },
    }
    const { doc: imported } = spineToDoc(skel as Record<string, unknown>, emptyAtlas, noImages, 'ax')
    const arm = imported.bones.find((b) => b.name === 'arm')!
    const track = imported.animations[0].tracks[arm.id]
    expect(track).toBeTruthy()
    const at = (t: number) => track.keys.find((k) => Math.abs(k.time - t) < 1e-6)!.value
    expect(at(0).x).toBeCloseTo(5)
    expect(at(1).x).toBeCloseTo(45) // setup 5 + 40
    expect(at(1).y).toBeCloseTo(-3 - 10) // Spine +y up → doc setup y=-3, key delta flips too
    expect(at(1).scaleY).toBeCloseTo(2)
    expect(at(0).scaleY).toBeCloseTo(1)
  })
})
