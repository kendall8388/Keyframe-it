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
})
