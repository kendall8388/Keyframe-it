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
