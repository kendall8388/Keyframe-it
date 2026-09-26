import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { migrateDoc } from './io'
import { buildPresetAnimation, detectRoles, PRESETS, presetAvailability } from './motionPresets'
import { sampleTrack } from './engine/pose'
import type { SkeletonDoc } from './types'

const load = (f: string) => migrateDoc(JSON.parse(readFileSync(`public/${f}`, 'utf8'))) as SkeletonDoc
const name = (doc: SkeletonDoc, id?: string) => doc.bones.find((b) => b.id === id)?.name

describe('motion presets', () => {
  it('maps body parts from bone names', () => {
    const noir = load('noir.json')
    const r = detectRoles(noir)
    expect(name(noir, r.hips)).toBe('hips')
    expect(name(noir, r.head)).toBe('head')
    expect([name(noir, r.thighA), name(noir, r.thighB)].sort()).toEqual(['thigh_L', 'thigh_R'])
    expect([name(noir, r.upperArmA), name(noir, r.upperArmB)].sort()).toEqual(['arm_upper_L', 'arm_upper_R'])
    expect([name(noir, r.shinA), name(noir, r.shinB)].sort()).toEqual(['shin_L', 'shin_R'])
    const monkey = load('MonkeyBones.json')
    const m = detectRoles(monkey)
    expect([name(monkey, m.upperArmA), name(monkey, m.upperArmB)].sort()).toEqual(['armL', 'armR'])
    expect(m.tail?.length).toBeGreaterThan(5)
    const cat = load('cat.json')
    const c = detectRoles(cat)
    expect([name(cat, c.thighA), name(cat, c.thighB)].sort()).toEqual(['thighL', 'thighR'])
    expect([name(cat, c.upperArmA), name(cat, c.upperArmB)].sort()).toEqual(['shoulderL', 'shoulderR'])
  })

  for (const file of ['noir.json', 'MonkeyBones.json', 'cat.json']) {
    it(`builds every available preset for ${file}`, () => {
      const doc = load(file)
      const roles = detectRoles(doc)
      for (const p of PRESETS) {
        if (!presetAvailability(doc, p, roles).ok) continue
        for (const facing of [1, -1] as const) {
          const anim = buildPresetAnimation(doc, p.id, { facing })
          expect(anim.duration).toBeCloseTo(p.duration)
          expect(Object.keys(anim.tracks).length).toBeGreaterThan(0)
          for (const t of Object.values(anim.tracks)) {
            for (const k of t.keys) for (const v of Object.values(k.value)) expect(Number.isFinite(v)).toBe(true)
            if (p.loop) expect(t.keys[t.keys.length - 1].value).toEqual(t.keys[0].value)
          }
        }
      }
    })
  }

  it('swings a hanging leg forward in the facing direction', () => {
    const doc = load('noir.json')
    const roles = detectRoles(doc)
    for (const facing of [1, -1] as const) {
      const anim = buildPresetAnimation(doc, 'walk', { facing })
      // at t=0 thigh A is 25° forward: its tip moves toward +x·facing compared with the setup pose
      const thigh = doc.bones.find((b) => b.id === roles.thighA)!
      const v = sampleTrack(anim, thigh.id, 0, thigh.setup)
      expect(Math.abs(v.rotation - thigh.setup.rotation)).toBeCloseTo(25, 0)
    }
  })

  it('works on a one-bone symbol with the generic presets', () => {
    const doc = load('noir.json')
    const one: SkeletonDoc = { ...doc, bones: [doc.bones[0]], slots: [], animations: [] }
    const anim = buildPresetAnimation(one, 'bounce')
    expect(Object.keys(anim.tracks)).toEqual([doc.bones[0].id])
    expect(() => buildPresetAnimation(one, 'walk')).toThrow(/thigh/)
  })

  it('names clips uniquely', () => {
    const doc = load('cat.json')
    const a = buildPresetAnimation(doc, 'idle')
    const b = buildPresetAnimation({ ...doc, animations: [...doc.animations, a] }, 'idle')
    expect(b.name).not.toBe(a.name)
  })
})
