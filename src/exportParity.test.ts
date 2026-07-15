import { existsSync, readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { checkDoc, dedupe } from './exportParityKit'
import { parseAtlas, spineToDoc } from './importSpine'
import { bone, doc, image, slot } from './testkit'
import type { Animation, SkeletonDoc } from './types'

describe('export parity: editor engine vs official runtime', () => {
  it('MonkeyBones example is 1:1', () => {
    const d = JSON.parse(readFileSync('public/MonkeyBones.json', 'utf8')) as SkeletonDoc
    const problems = checkDoc(d, 'monkey')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })

  it('cat example is 1:1', () => {
    const d = JSON.parse(readFileSync('public/cat.json', 'utf8')) as SkeletonDoc
    const problems = checkDoc(d, 'cat')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })

  it('noir example is 1:1', () => {
    // a donated real production rig (weighted meshes, springs, smoke, swap fades) —
    // the hardest bundled example, so it guards the most exporter behavior in CI
    const d = JSON.parse(readFileSync('public/noir.json', 'utf8')) as SkeletonDoc
    const problems = checkDoc(d, 'noir')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })

  const USER = 'C:/Users/kc-88/Downloads/blackIce_char_spine (4)'
  it.skipIf(!existsSync(`${USER}/blackIce_char.json`))('blackIce round-trip is 1:1', () => {
    const skelJson = JSON.parse(readFileSync(`${USER}/blackIce_char.json`, 'utf8'))
    const atlasText = readFileSync(`${USER}/blackIce_char.atlas`, 'utf8')
    const { doc: d } = spineToDoc(skelJson, parseAtlas(atlasText), new Map(), 'blackIce')
    const problems = checkDoc(d, 'blackIce')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })

  it('a "pop" clip (keyed from near-zero scale + fade-out) is 1:1', () => {
    // the Example-Multiplier-Pop user report: scale 0.08 -> 1.32 -> 1 with a fade-out.
    // The export DATA was always right (the bug was the test.html camera) — this locks it.
    const anim: Animation = {
      id: 'p', name: 'pop', duration: 1.3,
      tracks: {
        b1: { boneId: 'b1', keys: [
          { time: 0, easing: 'linear', value: { x: 0, y: 0, rotation: 0, scaleX: 0.08, scaleY: 0.08 } },
          { time: 0.1, easing: 'linear', value: { x: 0, y: -14, rotation: 0, scaleX: 1.32, scaleY: 1.32 } },
          { time: 0.33, easing: 'linear', value: { x: 0, y: -34, rotation: 0, scaleX: 1, scaleY: 1 } },
          { time: 1.3, easing: 'linear', value: { x: 0, y: -62, rotation: 0, scaleX: 1, scaleY: 1 } },
        ] },
      },
      colorTracks: {
        s1: { slotId: 's1', keys: [
          { time: 0, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
          { time: 0.9, r: 1, g: 1, b: 1, a: 1, easing: 'linear' },
          { time: 1.3, r: 1, g: 1, b: 1, a: 0, easing: 'linear' },
        ] },
      },
    } as unknown as Animation
    const d = doc({
      bones: [bone('root', null), bone('b1', 'root')],
      slots: [slot('s1', 'b1', 'imgA', 0)],
      images: [image('imgA', 196, 79)],
      animations: [anim],
      fps: 30,
    })
    const problems = checkDoc(d, 'pop')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })

  it('per-key swap OFFSETS survive the export', () => {
    // a swap key that places its image with its own offset (Spine imports & hand-placed
    // swaps do this) — the runtime must draw it where the editor does
    const anim: Animation = {
      id: 'a', name: 'a', duration: 1, tracks: {},
      attachmentTracks: {
        s1: { slotId: 's1', keys: [
          { time: 0.5, imageId: 'imgB', offset: { x: 40, y: -25, rotation: 30, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 } },
        ] },
      },
    } as unknown as Animation
    const d = doc({
      bones: [bone('root', null)],
      slots: [slot('s1', 'root', 'imgA', 0)],
      images: [image('imgA'), image('imgB')],
      animations: [anim],
      fps: 10,
    })
    const problems = checkDoc(d, 'swap-offset')
    if (problems.length) console.log(dedupe(problems).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })
})
