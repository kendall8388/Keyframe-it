import { describe, expect, it } from 'vitest'
import { quickStartProgress } from './quickStart'
import { bone, doc, image, setup, slot } from './testkit'
import type { Animation } from './types'

const rig = () => doc({ bones: [bone('root', null), bone('arm', 'root')], images: [image('art')], slots: [slot('part', 'arm', 'art', 0)] })
const clip = (times: number[]): Animation => ({ id: 'move', name: 'Move', duration: 2,
  tracks: { arm: { boneId: 'arm', keys: times.map((time) => ({ time, value: setup({ rotation: time * 20 }), easing: 'linear' })) } },
})

describe('quick start progress', () => {
  it('requires artwork in the scene, not just an unused library asset', () => {
    expect(quickStartProgress(doc({ images: [image('unused')] }), null).hasArtwork).toBe(false)
    expect(quickStartProgress(doc({ slots: [slot('broken', 'root', 'missing', 0)] }), null).nextStep).toBe(0)
  })

  it('keeps the rig step open until all image parts have their own bone', () => {
    const project = rig()
    project.slots.push(slot('loose', 'root', 'art', 1))
    const progress = quickStartProgress(project, null)
    expect(progress.parts).toHaveLength(2)
    expect(progress.unrigged.map((part) => part.id)).toEqual(['loose'])
    expect(progress.nextStep).toBe(1)
    project.slots.pop()
    expect(quickStartProgress(project, null).nextStep).toBe(2)
  })

  it('does not count an empty clip, one key, repeated times, or out-of-range keys as an animated clip', () => {
    for (const times of [[], [0], [0, 0], [-1, 0, 3, Infinity, NaN]]) {
      const project = { ...rig(), animations: [clip(times)] }
      expect(quickStartProgress(project, 'move').hasKeyedClip).toBe(false)
    }
    expect(quickStartProgress({ ...rig(), animations: [clip([0, 1])] }, 'move').nextStep).toBe(3)
  })

  it('requires two times on the same track and ignores orphaned tracks', () => {
    const animation = clip([0])
    animation.tracks.root = { boneId: 'root', keys: [{ time: 1, value: setup(), easing: 'linear' }] }
    animation.tracks.missing = { boneId: 'missing', keys: clip([0, 1]).tracks.arm.keys }
    expect(quickStartProgress({ ...rig(), animations: [animation] }, 'move').hasKeyedClip).toBe(false)
  })

  it('counts image color animation even without bone transform keys', () => {
    const animation = clip([])
    animation.colorTracks = { part: { slotId: 'part', keys: [0, 1].map((time) => ({ time, r: 1, g: 1, b: 1, a: time, easing: 'linear' })) } }
    expect(quickStartProgress({ ...rig(), animations: [animation] }, 'move').hasKeyedClip).toBe(true)
  })

  it('follows the selected clip rather than progress in another animation', () => {
    const project = { ...rig(), animations: [clip([0, 1]), { ...clip([]), id: 'new' }] }
    expect(quickStartProgress(project, 'new').hasKeyedClip).toBe(false)
    expect(quickStartProgress(project, 'move').hasKeyedClip).toBe(true)
  })
})
