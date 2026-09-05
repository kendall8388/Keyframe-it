import { describe, expect, it } from 'vitest'
import { applyFx, applyFxRecipe, clearFx, FX_PACKS, FX_RECIPES, removeFx } from './fx'
import { bone, doc, image, setup, slot } from './testkit'
import { sampleTrack } from './engine/pose'

// Seed textures so these tests exercise real animation math without mocking Canvas.
const fixture = () => doc({
  bones: [bone('root', null), bone('symbol', 'root')],
  slots: [slot('body', 'symbol', 'body-image', 1)],
  images: ['body-image', 'fx-coin', 'fx-confetti', 'fx-sparkle', 'fx-star', 'fx-glow', 'fx-rays', 'fx-ring', 'fx-sheen', 'fx-streak', 'fx-bolt'].map((id) => image(id, 160, 180)),
  animations: [{ id: 'custom-win', name: 'win', duration: 2, colorTracks: {}, tracks: { symbol: { boneId: 'symbol', keys: [{ time: 0, easing: 'linear', value: setup({ x: 12 }) }, { time: 2, easing: 'linear', value: setup({ y: -20 }) }] } } }],
})

describe('premade animation effects', () => {
  it.each(FX_PACKS)('$id creates finite ordered keyframes, is repeatable and leaves its source untouched', ({ id }) => {
    const original = fixture(), snapshot = structuredClone(original)
    const first = applyFx(original, id).doc
    const again = applyFx(first, id).doc
    expect(original).toEqual(snapshot)
    expect(again).toEqual(first)
    for (const anim of first.animations) for (const track of [...Object.values(anim.tracks), ...Object.values(anim.colorTracks ?? {})]) {
      track.keys.forEach((key, i) => {
        expect(key.time).toBeGreaterThanOrEqual(0)
        expect(key.time).toBeLessThanOrEqual(anim.duration)
        if (i) expect(key.time).toBeGreaterThan(track.keys[i - 1].time)
        const values = 'value' in key ? Object.values(key.value) : [key.r, key.g, key.b, key.a]
        expect(values.every(Number.isFinite)).toBe(true)
      })
    }
  })

  it('orbits through every quadrant instead of interpolating 360 degrees as zero', () => {
    const result = applyFx(fixture(), 'orbit').doc
    const anim = result.animations[0]
    for (const fraction of [0.125, 0.25, 0.5, 0.75, 0.875, 1])
      expect(sampleTrack(anim, 'fx-orbit-rot', anim.duration * fraction, setup()).rotation).toBeCloseTo(360 * fraction)
    const reduced = applyFx(result, 'orbit', { count: 2 }).doc
    expect(reduced.bones.find((b) => b.id === 'fx-orbit2-bone')!.setup.x).toBeCloseTo(-106)
    expect(reduced.bones.some((b) => b.id === 'fx-orbit3-bone')).toBe(false)
  })

  it('coins accelerate, turn edge-on and rotate continuously through more than 180 degrees', () => {
    const anim = applyFx(fixture(), 'coinShower').doc.animations[0]
    const pose = (u: number) => sampleTrack(anim, 'fx-coin1-bone', anim.duration * (0.04 + 0.5 * u), setup())
    expect(pose(0.75).y - pose(0.5).y).toBeGreaterThan(pose(0.5).y - pose(0.25).y)
    expect(pose(0.25).scaleX).toBeLessThan(0.3)
    expect(pose(0.9).rotation).toBeCloseTo(-216)
  })

  it('confetti rises then falls, flutters, and completes its full spin', () => {
    const anim = applyFx(fixture(), 'confetti').doc.animations[0]
    const keys = anim.tracks['fx-conf1-bone'].keys
    expect(Math.min(...keys.map((k) => k.value.y))).toBeLessThan(-20)
    expect(keys[keys.length - 1].value.y).toBeCloseTo(150)
    expect(keys[keys.length - 1].value.rotation).toBe(-360)
    expect(new Set(keys.map((k) => k.value.scaleX)).size).toBeGreaterThan(10)
  })

  it('shockwaves expand quickly then settle, and pulse rings have matching speeds', () => {
    const anim = applyFx(fixture(), 'shockwave').doc.animations[0]
    expect(sampleTrack(anim, 'fx-ring-bone', anim.duration * 0.39, setup()).scaleX).toBeGreaterThan(1.7)
    const pulse = applyFx(fixture(), 'pulseRing').doc.animations[0]
    const radii = [0, 1, 2].map((i) => sampleTrack(pulse, `fx-pulse${i + 1}-bone`, pulse.duration * (0.08 + i * 0.2 + 0.25), setup()).scaleX)
    expect(radii[0]).toBeCloseTo(radii[1]); expect(radii[1]).toBeCloseTo(radii[2])
  })

  it.each(FX_RECIPES)('$id preserves authored motion, re-applies cleanly, and clears its generated artwork', ({ id }) => {
    const original = fixture()
    const result = applyFxRecipe(original, id).doc
    expect(result.animations[0].tracks.symbol).toEqual(original.animations[0].tracks.symbol)
    expect(applyFxRecipe(result, id).doc).toEqual(result)
    const cleaned = clearFx(result)
    expect(cleaned.bones).toEqual(original.bones)
    expect(cleaned.slots).toEqual(original.slots)
    expect(cleaned.animations).toEqual(original.animations)
  })

  it('fades glow and rays to invisible at both ends and hides shine outside its clip', () => {
    for (const id of ['winGlow', 'rays', 'shineSweep'] as const) {
      const result = applyFx(fixture(), id).doc
      for (const track of Object.values(result.animations[0].colorTracks!)) {
        expect(track.keys[0].a).toBe(0); expect(track.keys[track.keys.length - 1].a).toBe(0)
        expect(result.slots.find((s) => s.id === track.slotId)!.color!.a).toBe(0)
      }
    }
  })

  it('lowering a particle count removes deleted entities from duplicated clips too', () => {
    const result = applyFx(fixture(), 'confetti', { count: 18 }).doc
    result.animations.push({ ...structuredClone(result.animations[0]), id: 'copy', name: 'reward-copy' })
    const smaller = applyFx(result, 'confetti', { count: 4 }).doc
    for (const anim of smaller.animations) {
      expect(anim.tracks['fx-conf5-bone']).toBeUndefined()
      expect(anim.colorTracks?.['fx-conf5-slot']).toBeUndefined()
    }
  })

  it('removes an effect from duplicated clips without leaving dangling bone or colour tracks', () => {
    const result = applyFx(fixture(), 'confetti').doc
    result.animations.push({ ...structuredClone(result.animations[0]), id: 'copy', name: 'reward-copy' })
    const removed = removeFx(result, 'confetti')
    for (const anim of removed.animations) {
      expect(Object.keys(anim.tracks).some((id) => id.startsWith('fx-conf'))).toBe(false)
      expect(Object.keys(anim.colorTracks ?? {}).some((id) => id.startsWith('fx-conf'))).toBe(false)
    }
  })
})
