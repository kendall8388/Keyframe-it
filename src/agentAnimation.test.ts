import { describe, expect, it } from 'vitest'
import { prepareAnimation, inspectAnimation, type ClipSpec } from './agentAnimation'
import { bone, doc, image, slot } from './testkit'

const spec = (): ClipSpec => ({ name: 'idle', duration: 2, fps: 24, loop: true, poses: [{ time: 0, bones: { root: { x: 5 } } }, { time: 1, bones: { root: { rotation: 20 } } }] })
describe('agent clip preparation', () => {
  it('carries partial transforms forward and closes a loop without mutating the source', () => {
    const source = doc(), before = JSON.stringify(source), clip = prepareAnimation(source, spec())
    expect(clip.tracks.root.keys.map(k => [k.time, k.value.x, k.value.rotation])).toEqual([[0, 5, 0], [1, 5, 20], [2, 5, 0]])
    expect(JSON.stringify(source)).toBe(before)
    expect(inspectAnimation(source, clip).loopDiscontinuities).toEqual([])
  })
  it('rejects a late bad bone instead of leaving a partial clip', () => {
    const source = doc(), input = spec()
    input.poses.push({ time: 1.5, bones: { missing: { x: 5 } } })
    expect(() => prepareAnimation(source, input)).toThrow('missing')
    expect(source.animations).toEqual([])
  })
  it('rejects duplicate times, nonfinite channels and ambiguous names', () => {
    const input = spec()
    expect(() => prepareAnimation(doc(), { ...input, poses: [input.poses[0], input.poses[0]] })).toThrow('Duplicate')
    expect(() => prepareAnimation(doc(), { ...input, poses: [{ time: 0, bones: { root: { x: NaN } } }] })).toThrow('Invalid transform')
    expect(() => prepareAnimation(doc({ bones: [bone('root', null), { ...bone('other', null), name: 'root' }] }), input)).toThrow('ambiguous')
  })
  it('requires explicit replacement and retains the clip ID', () => {
    const clip = prepareAnimation(doc(), spec()), source = doc({ animations: [clip] })
    expect(() => prepareAnimation(source, spec())).toThrow('replace:true')
    expect(prepareAnimation(source, { ...spec(), replace: true }).id).toBe(clip.id)
  })
  it('adds setup at zero if the first keyed pose comes later', () => {
    const clip = prepareAnimation(doc(), { ...spec(), poses: [{ time: 1, bones: { root: { y: 20 } } }] })
    expect(clip.tracks.root.keys.map(k => [k.time, k.value.y])).toEqual([[0, 0], [1, 20], [2, 0]])
  })
  it('reports open loops and invisible parts with sample times', () => {
    const source = doc({ images: [image('art')], slots: [slot('hidden', 'root', 'art', 0, { hidden: true }), slot('visible', 'root', 'art', 1)] })
    const clip = prepareAnimation(source, { ...spec(), loop: false })
    const result = inspectAnimation(source, clip, { samples: 3 })
    expect(result.loopDiscontinuities[0].bone).toBe('root')
    expect(result.invisibleParts).toEqual([{ part: 'hidden', hiddenAt: [0, 1, 2], alwaysInvisible: true }])
  })
})
