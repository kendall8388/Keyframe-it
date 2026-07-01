import { describe, expect, it } from 'vitest'
import { buildSpineSkeleton } from './spineExport'
import { buildSpineBinary } from './spineBinary'
import { bone, core, doc, image, parseBinary, parseJson, setup, slot } from './testkit'
import type { Animation, Mesh, SkeletonDoc } from './types'

// A 2×2 quad mesh in image-local space (origin at image centre).
const quadMesh = (): Mesh => ({
  vertices: [{ x: -16, y: -16 }, { x: 16, y: -16 }, { x: 16, y: 16 }, { x: -16, y: 16 }],
  uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 }],
  triangles: [0, 1, 2, 0, 2, 3],
  cols: 2,
  rows: 2,
})

/** A doc exercising every binary code path: regions, unweighted mesh + FFD deform, weighted mesh,
 *  attachment swaps, rgba + rgba2 colour, draw-order keys, events with payloads, points, springs. */
function richDoc(): SkeletonDoc {
  const weighted = quadMesh()
  weighted.weights = weighted.vertices.map((v) => [{ boneId: 'arm', weight: 1, bindX: v.x, bindY: v.y }])
  const anim: Animation = {
    id: 'a', name: 'move', duration: 1,
    tracks: {
      arm: { boneId: 'arm', keys: [
        { time: 0, value: setup({ rotation: 0 }), easing: 'linear' },
        { time: 0.5, value: setup({ rotation: 45, x: 10 }), easing: 'step' },
        { time: 1, value: setup({ rotation: 0 }), easing: 'linear' },
      ] },
    },
    deformTracks: {
      meshy: { slotId: 'meshy', keys: [
        { time: 0, vertices: quadMesh().vertices, easing: 'linear' },
        { time: 1, vertices: quadMesh().vertices.map((v) => ({ x: v.x * 1.5, y: v.y })), easing: 'linear' },
      ] },
    },
    attachmentTracks: {
      swapper: { slotId: 'swapper', keys: [
        { time: 0, imageId: 'imgA' },
        { time: 0.5, imageId: 'imgB' },
        { time: 1, imageId: null },
      ] },
    },
    colorTracks: {
      tinted: { slotId: 'tinted', keys: [
        { time: 0, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
        { time: 0.5, r: 0.8, g: 0.2, b: 0.1, a: 0.5, easing: 'step' },
        { time: 1, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
      ] },
    },
    darkColorTracks: {
      tinted: { slotId: 'tinted', keys: [
        { time: 0, r: 0.1, g: 0.2, b: 0.3, a: 1, easing: 'linear' },
        { time: 1, r: 0.4, g: 0.5, b: 0.6, a: 1, easing: 'linear' },
      ] },
    },
    drawOrderTrack: { keys: [
      { time: 0, order: ['tinted', 'swapper', 'meshy', 'skinny'] },
      { time: 0.5, order: ['skinny', 'meshy', 'swapper', 'tinted'] },
    ] },
    events: [
      { id: 'e1', time: 0.3, name: 'hit', intValue: 5, floatValue: 1.5, stringValue: 'boom', audioName: 'a/b.wav', volume: 0.9, balance: 0.3 },
      { id: 'e2', time: 0.7, name: 'step' },
    ],
  }
  return doc({
    bones: [
      bone('root', null),
      bone('arm', 'root', { x: 30 }),
      { ...bone('tail', 'arm', { x: 50 }), spring: { stiffness: 8, damping: 3, gravity: 0, wind: 0.5, motion: 1 } },
    ],
    slots: [
      slot('tinted', 'root', 'imgA', 0, { color: { r: 1, g: 1, b: 1, a: 1 }, darkColor: { r: 0, g: 0, b: 0, a: 1 } }),
      slot('swapper', 'arm', 'imgA', 1, { blend: 'additive' }),
      slot('meshy', 'arm', 'imgB', 2, { mesh: quadMesh() }),
      slot('skinny', 'arm', 'imgC', 3, { mesh: weighted }),
    ],
    images: [image('imgA'), image('imgB'), image('imgC')],
    animations: [anim],
    points: [{ id: 'p1', name: 'muzzle', boneId: 'arm', x: 15, y: -4, rotation: 60 }],
  })
}

const REGIONS = [{ name: 'imgA', w: 32, h: 32 }, { name: 'imgB', w: 32, h: 32 }, { name: 'imgC', w: 32, h: 32 }]

/** Structural summary of parsed SkeletonData for equivalence comparison. */
function summarize(d: core.SkeletonData) {
  const skin = d.defaultSkin!
  const attachments: string[] = []
  for (let i = 0; i < d.slots.length; i++) {
    for (const entry of skin.getAttachments()) {
      if (entry.slotIndex === i) attachments.push(`${d.slots[i].name}/${entry.name}:${(entry.attachment as object).constructor.name}`)
    }
  }
  return {
    bones: d.bones.map((b) => `${b.name}<${b.parent?.name ?? ''}`),
    slots: d.slots.map((s) => `${s.name}@${s.boneData.name}:${s.attachmentName ?? ''}:${s.blendMode}`),
    attachments: attachments.sort(),
    physics: d.physicsConstraints.length,
    events: d.events.map((e) => `${e.name}:${e.intValue}:${e.floatValue}:${e.stringValue ?? ''}:${e.audioPath ?? ''}`),
    animations: d.animations.map((a) => ({
      name: a.name,
      duration: Math.round(a.duration * 1000) / 1000,
      timelines: a.timelines.map((t) => t.constructor.name).sort(),
    })),
  }
}

describe('binary .skel writer vs JSON — spine-core reads both identically', () => {
  it('rich document: structure, attachments, timelines and events all match', () => {
    const skel = buildSpineSkeleton(richDoc(), '4.2') as Record<string, unknown>
    const j = summarize(parseJson(skel, REGIONS))
    const b = summarize(parseBinary(buildSpineBinary(skel), REGIONS))
    expect(b).toEqual(j)
  })

  it('rich document with live physics constraints matches too', () => {
    const skel = buildSpineSkeleton(richDoc(), '4.2', { physics: true }) as Record<string, unknown>
    const j = summarize(parseJson(skel, REGIONS))
    const b = summarize(parseBinary(buildSpineBinary(skel), REGIONS))
    expect(b.physics).toBe(1)
    expect(b).toEqual(j)
  })

  it('rotate timeline frames carry identical times and values', () => {
    const skel = buildSpineSkeleton(richDoc(), '4.2') as Record<string, unknown>
    const grab = (d: core.SkeletonData) => {
      const tl = d.animations[0].timelines.find((t) => t instanceof core.RotateTimeline) as core.RotateTimeline
      return Array.from(tl.frames).map((f) => Math.round(f * 10000) / 10000)
    }
    expect(grab(parseBinary(buildSpineBinary(skel), REGIONS))).toEqual(grab(parseJson(skel, REGIONS)))
  })

  it('two-colour (rgba2) frames decode to identical channel values', () => {
    const skel = buildSpineSkeleton(richDoc(), '4.2') as Record<string, unknown>
    const grab = (d: core.SkeletonData) => {
      const tl = d.animations[0].timelines.find((t) => t instanceof core.RGBA2Timeline) as core.RGBA2Timeline
      return Array.from(tl.frames).map((f) => Math.round(f * 1000) / 1000)
    }
    const jf = grab(parseJson(skel, REGIONS))
    expect(jf.length).toBeGreaterThan(0)
    expect(grab(parseBinary(buildSpineBinary(skel), REGIONS))).toEqual(jf)
  })

  it('binary is substantially smaller than the JSON', () => {
    const skel = buildSpineSkeleton(richDoc(), '4.2') as Record<string, unknown>
    const bin = buildSpineBinary(skel)
    expect(bin.length).toBeLessThan(JSON.stringify(skel).length * 0.6)
  })
})
