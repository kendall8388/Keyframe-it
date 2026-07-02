import { describe, expect, it } from 'vitest'
import { buildPrompt, buildSystemPrompt, buildTask, specToAnimation, springsFromSpec } from './ai'
import { AI_MODELS, estimateCost } from './aiConfig'
import { bone, doc, setup } from './testkit'
import type { AnimSpec } from './ai'

const rig = () => doc({
  bones: [bone('root', null), bone('spine', 'root'), bone('tail', 'spine')],
})

describe('prompt split (cacheable system prefix + per-task message)', () => {
  it('system prompt describes the rig but contains NO task', () => {
    const sys = buildSystemPrompt(rig())
    expect(sys).toContain('spine')
    expect(sys).toContain('SKELETON')
    expect(sys).not.toContain('TASK:')
  })

  it('the task carries the description; buildPrompt is their concatenation', () => {
    const d = rig()
    const task = buildTask('wave hello')
    expect(task).toContain('wave hello')
    expect(buildPrompt(d, 'wave hello')).toBe(buildSystemPrompt(d) + '\n\n' + task)
  })
})

describe('specToAnimation', () => {
  it('merges partial keys with the bone setup and clamps times', () => {
    const d = rig()
    const spec: AnimSpec = {
      name: 'test', duration: 1,
      tracks: [{ bone: 'spine', keys: [
        { time: 0, rotation: 0 },
        { time: 2.5, rotation: 30 }, // beyond duration → clamped
      ] }],
    } as AnimSpec
    const anim = specToAnimation(spec, d)
    const track = anim.tracks[d.bones[1].id]
    expect(track.keys).toHaveLength(2)
    expect(track.keys[1].time).toBeLessThanOrEqual(1)
    expect(track.keys[1].value.rotation).toBe(30)
    expect(track.keys[0].value.x).toBe(d.bones[1].setup.x) // unset channel falls back to setup
  })

  it('drops bezier easing without valid control points', () => {
    const d = rig()
    const spec = {
      name: 't', duration: 1,
      tracks: [{ bone: 'spine', keys: [{ time: 0, rotation: 5, easing: 'bezier' }] }],
    } as unknown as AnimSpec
    const anim = specToAnimation(spec, d)
    expect(anim.tracks[d.bones[1].id].keys[0].easing).toBe('easeInOut')
  })
})

describe('springsFromSpec guardrails', () => {
  it('springs floppy parts but refuses to spring core bones', () => {
    const d = rig()
    const spec = { name: 't', duration: 1, tracks: [], springs: [
      { bone: 'tail', stiffness: 8 },
      { bone: 'spine', stiffness: 8 }, // core — must be rejected
    ] } as unknown as AnimSpec
    const springs = springsFromSpec(spec, d)
    expect(springs).toHaveLength(1)
    expect(d.bones.find((b) => b.id === springs[0].boneId)?.name).toBe('tail')
  })
})

describe('model config', () => {
  it('always-thinking models estimate thinking cost even with the toggle off', () => {
    const fable = AI_MODELS.find((m) => m.id === 'claude-fable-5')!
    expect(fable.alwaysThinks).toBe(true)
    const off = estimateCost('claude-fable-5', false)
    const on = estimateCost('claude-fable-5', true)
    expect(off.high).toBeCloseTo(on.high) // toggle is irrelevant for fable
    // and a thinking-off opus estimate is genuinely cheaper than thinking-on
    expect(estimateCost('claude-opus-4-8', false).high).toBeLessThan(estimateCost('claude-opus-4-8', true).high)
  })
})

// keep setup import used even if rig() changes shape later
void setup
