import { describe, expect, it } from 'vitest'
import { applyFix, findProblems } from './problems'
import { bone, doc, image, slot } from '../testkit'
import type { Animation } from '../types'

const anim = (over: Partial<Animation>): Animation => ({
  id: 'a1',
  name: 'idle',
  duration: 2,
  tracks: {},
  ...over,
})

describe('export-compatibility lints', () => {
  it('only calls a clip empty when it keys nothing at all (colour/swap-only clips count)', () => {
    const base = { bones: [bone('root', null)], images: [image('i1'), image('i2')], slots: [slot('s1', 'root', 'i1', 0)] }
    const empty = (a: Animation) => findProblems(doc({ ...base, animations: [a] })).some((p) => p.id.startsWith('anim-empty-'))
    expect(empty(anim({}))).toBe(true)
    expect(empty(anim({ colorTracks: { s1: { slotId: 's1', keys: [{ time: 0, r: 1, g: 0.2, b: 0.2, a: 1, easing: 'linear' }] } } }))).toBe(false)
    expect(empty(anim({ darkColorTracks: { s1: { slotId: 's1', keys: [{ time: 0, r: 0.1, g: 0, b: 0, a: 1, easing: 'linear' }] } } }))).toBe(false)
    expect(empty(anim({ attachmentTracks: { s1: { slotId: 's1', keys: [{ time: 0, imageId: 'i2' }] } } }))).toBe(false)
    expect(empty(anim({ drawOrderTrack: { keys: [{ time: 0, order: ['s1'] }] } }))).toBe(false)
  })

  it('flags duplicate image names and fixes them by renaming', () => {
    const d = doc({
      bones: [bone('root', null)],
      images: [image('i1'), { ...image('i2'), name: 'i1' }],
      slots: [slot('s1', 'root', 'i1', 0), slot('s2', 'root', 'i2', 1)],
    })
    const dupes = findProblems(d).filter((p) => p.id.startsWith('image-dupe-'))
    expect(dupes).toHaveLength(2)
    expect(dupes[0].severity).toBe('warning')

    const fixed = applyFix(d, dupes[1].fix!)
    expect(new Set(fixed.images.map((i) => i.name)).size).toBe(2)
    expect(findProblems(fixed).filter((p) => p.id.startsWith('image-dupe-'))).toHaveLength(0)
  })

  it('flags real↔real crossfades (incl. from the setup image) but not fades to/from empty', () => {
    const d = doc({
      bones: [bone('root', null)],
      images: [image('open'), image('shut')],
      slots: [slot('eye', 'root', 'open', 0)],
      animations: [
        anim({
          attachmentTracks: {
            eye: {
              slotId: 'eye',
              keys: [
                { time: 0.5, imageId: 'shut', fade: 0.2 }, // setup(open) -> shut: REAL↔REAL
                { time: 1.0, imageId: null, fade: 0.2 }, // shut -> empty: fine
                { time: 1.5, imageId: 'open', fade: 0.2 }, // empty -> open: fine
              ],
            },
          },
        }),
      ],
    })
    const probs = findProblems(d).filter((p) => p.id.startsWith('xfade-'))
    expect(probs).toHaveLength(1)
    expect(probs[0].detail).toContain('0.50s')
    expect(probs[0].detail).not.toContain('1.00s')
    expect(probs[0].manualFix).toBe(true)

    // the fix drops ONLY the offending fade; empty-fades keep baking as alpha keys
    const fixed = applyFix(d, probs[0].fix!)
    const keys = fixed.animations[0].attachmentTracks!.eye.keys
    expect(keys.find((k) => k.time === 0.5)?.fade).toBeUndefined()
    expect(keys.find((k) => k.time === 1.0)?.fade).toBe(0.2)
    expect(keys.find((k) => k.time === 1.5)?.fade).toBe(0.2)
    expect(findProblems(fixed).filter((p) => p.id.startsWith('xfade-'))).toHaveLength(0)
  })

  it('does not flag a fade that swaps an image to itself', () => {
    const d = doc({
      bones: [bone('root', null)],
      images: [image('open')],
      slots: [slot('eye', 'root', 'open', 0)],
      animations: [
        anim({
          attachmentTracks: {
            eye: { slotId: 'eye', keys: [{ time: 0.5, imageId: 'open', fade: 0.2 }] },
          },
        }),
      ],
    })
    expect(findProblems(d).filter((p) => p.id.startsWith('xfade-'))).toHaveLength(0)
  })
})
