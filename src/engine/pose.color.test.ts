import { describe, expect, it } from 'vitest'
import { resolveColor, resolveDarkColor, WHITE } from './pose'
import type { Animation } from '../types'

const animWith = (easing: 'easeInOut' | 'step' | 'linear'): Animation =>
  ({
    id: 'a',
    name: 'a',
    duration: 1,
    tracks: {},
    colorTracks: {
      dot: {
        slotId: 'dot',
        keys: [
          { time: 0, r: 1, g: 1, b: 1, a: 1, easing },
          { time: 0.5, r: 1, g: 1, b: 1, a: 0, easing },
          { time: 1, r: 1, g: 1, b: 1, a: 1, easing },
        ],
      },
    },
    darkColorTracks: {
      dot: {
        slotId: 'dot',
        keys: [
          { time: 0, r: 0, g: 0, b: 0, a: 1, easing },
          { time: 1, r: 1, g: 1, b: 1, a: 1, easing },
        ],
      },
    },
  }) as unknown as Animation

describe('colour track easing (blinking-light bug)', () => {
  it('interpolates alpha between keys by default (gradual blink)', () => {
    const anim = animWith('easeInOut')
    expect(resolveColor(anim, 'dot', 0, WHITE).a).toBe(1)
    expect(resolveColor(anim, 'dot', 0.25, WHITE).a).toBeCloseTo(0.5, 5)
    expect(resolveColor(anim, 'dot', 0.5, WHITE).a).toBe(0)
    expect(resolveColor(anim, 'dot', 0.75, WHITE).a).toBeCloseTo(0.5, 5)
    expect(resolveColor(anim, 'dot', 1, WHITE).a).toBe(1)
  })

  it('step keys HOLD until the next key (hard on/off flash)', () => {
    const anim = animWith('step')
    expect(resolveColor(anim, 'dot', 0.1, WHITE).a).toBe(1)
    expect(resolveColor(anim, 'dot', 0.49, WHITE).a).toBe(1) // still ON right up to the key
    expect(resolveColor(anim, 'dot', 0.5, WHITE).a).toBe(0) // snaps OFF at the key
    expect(resolveColor(anim, 'dot', 0.9, WHITE).a).toBe(0)
    expect(resolveColor(anim, 'dot', 1, WHITE).a).toBe(1)
  })

  it('dark colour steps too', () => {
    const anim = animWith('step')
    expect(resolveDarkColor(anim, 'dot', 0.9, undefined)!.r).toBe(0)
    expect(resolveDarkColor(anim, 'dot', 1, undefined)!.r).toBe(1)
  })

  it('falls back to the base colour without a track', () => {
    expect(resolveColor(null, 'dot', 0.3, WHITE)).toEqual(WHITE)
  })
})
