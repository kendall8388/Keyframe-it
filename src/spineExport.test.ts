import { describe, expect, it } from 'vitest'
import { buildSpineSkeleton } from './spineExport'
import { bone, core, doc, image, parseJson, setup, slot } from './testkit'
import type { Animation } from './types'

const clip = (over: Partial<Animation>): Animation => ({
  id: 'a', name: 'clip', duration: 1, tracks: {}, ...over,
})

describe('buildSpineSkeleton — structure', () => {
  it('exports bones with Spine coordinate conventions (y and rotation negated)', () => {
    const d = doc({ bones: [bone('root', null), bone('arm', 'root', { x: 10, y: 20, rotation: 30, shearX: 5 })] })
    const data = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>)
    const arm = data.bones.find((b) => b.name === 'arm')!
    expect(arm.x).toBeCloseTo(10)
    expect(arm.y).toBeCloseTo(-20) // Spine +y is up
    expect(arm.rotation).toBeCloseTo(-30) // Spine rotation is CCW
    expect(arm.shearX).toBeCloseTo(-5)
    expect(arm.parent?.name).toBe('root')
  })

  it('exports slots with color, dark (tint-black) color and blend mode', () => {
    const d = doc({
      bones: [bone('root', null)],
      slots: [slot('s', 'root', 'img', 0, {
        color: { r: 1, g: 0.5, b: 0, a: 1 },
        darkColor: { r: 0.1, g: 0.2, b: 0.3, a: 1 },
        blend: 'additive',
      })],
      images: [image('img')],
    })
    const data = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>, [{ name: 'img', w: 32, h: 32 }])
    const s = data.slots[0]
    expect(s.color.g).toBeCloseTo(0.5, 1)
    expect(s.darkColor).not.toBeNull()
    expect(s.darkColor!.b).toBeCloseTo(0.3, 1)
    expect(s.blendMode).toBe(core.BlendMode.Additive)
  })

  it('exports point attachments on synthetic slots, bound to the right bone', () => {
    const d = doc({
      bones: [bone('root', null), bone('arm', 'root')],
      points: [{ id: 'p1', name: 'muzzle', boneId: 'arm', x: 80, y: 10, rotation: 45 }],
    })
    const data = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>)
    const sk = new core.Skeleton(data)
    const pointSlot = sk.slots.find((s) => s.data.name === 'muzzle')!
    expect(pointSlot.bone.data.name).toBe('arm')
    const att = pointSlot.getAttachment() as core.PointAttachment
    expect(att).toBeInstanceOf(core.PointAttachment)
    expect(att.x).toBeCloseTo(80)
    expect(att.y).toBeCloseTo(-10)
    expect(att.rotation).toBeCloseTo(-45)
  })

  it('exports event definitions and per-timeline payloads', () => {
    const d = doc({
      bones: [bone('root', null)],
      animations: [clip({
        events: [{ id: 'e', time: 0.25, name: 'hit', intValue: 7, floatValue: 2.5, stringValue: 'boom', audioName: 'sfx/hit.wav', volume: 0.8, balance: -0.2 }],
      })],
    })
    const data = parseJson(buildSpineSkeleton(d, '4.2') as Record<string, unknown>)
    const def = data.events.find((e) => e.name === 'hit')!
    expect(def.intValue).toBe(7)
    expect(def.audioPath).toBe('sfx/hit.wav')
    const tl = data.animations[0].timelines.find((t) => t instanceof core.EventTimeline) as core.EventTimeline
    expect(tl).toBeDefined()
    const ev = tl.events[0]
    expect(ev.time).toBeCloseTo(0.25)
    expect(ev.floatValue).toBeCloseTo(2.5)
    expect(ev.stringValue).toBe('boom')
    expect(ev.volume).toBeCloseTo(0.8)
    expect(ev.balance).toBeCloseTo(-0.2)
  })
})

describe('buildSpineSkeleton — physics (springs → Spine 4.2)', () => {
  const springDoc = () => doc({
    bones: [
      bone('root', null),
      bone('body', 'root'),
      { ...bone('tail', 'body', { x: 50 }), spring: { stiffness: 9, damping: 3, gravity: 0, wind: 0.8, motion: 1 } },
    ],
    animations: [clip({
      tracks: {
        body: { boneId: 'body', keys: [
          { time: 0, value: setup({ rotation: 0 }), easing: 'linear' },
          { time: 0.5, value: setup({ rotation: 30 }), easing: 'linear' },
          { time: 1, value: setup({ rotation: 0 }), easing: 'linear' },
        ] },
      },
    })],
  })

  it('bakes spring sway into FK keyframes by default (no physics constraints)', () => {
    const skel = buildSpineSkeleton(springDoc(), '4.2') as Record<string, unknown>
    expect(skel.physics).toBeUndefined()
    const data = parseJson(skel)
    expect(data.physicsConstraints).toHaveLength(0)
    // the tail should have a baked rotate timeline (the spring lag)
    const tailIdx = data.bones.findIndex((b) => b.name === 'tail')
    const rotate = data.animations[0].timelines.find(
      (t) => t instanceof core.RotateTimeline && (t as core.RotateTimeline).boneIndex === tailIdx,
    )
    expect(rotate).toBeDefined()
  })

  it('with physics opt-in: emits a live constraint and does NOT double-bake the sway', () => {
    const skel = buildSpineSkeleton(springDoc(), '4.2', { physics: true }) as Record<string, unknown>
    const data = parseJson(skel)
    expect(data.physicsConstraints).toHaveLength(1)
    const pc = data.physicsConstraints[0]
    expect(pc.bone.name).toBe('tail')
    expect(pc.rotate).toBe(1)
    expect(pc.strength).toBeCloseTo(9 * 11)
    const tailIdx = data.bones.findIndex((b) => b.name === 'tail')
    const rotate = data.animations[0].timelines.find(
      (t) => t instanceof core.RotateTimeline && (t as core.RotateTimeline).boneIndex === tailIdx,
    )
    expect(rotate).toBeUndefined()
  })
})
