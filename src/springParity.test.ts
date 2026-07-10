import { existsSync, readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { springSequence, stepSprings, type SpringState } from './engine/physics'
import { constrainedLocals } from './engine/pose'
import { buildSpineSkeleton, exportImageNames } from './spineExport'
import { core, makeAtlas } from './testkit'
import type { SkeletonDoc } from './types'

// Spring (autosway) parity: the exported bake must sway exactly like the canvas's LIVE
// simulation — sampling-rate independent, amplitude-matched. Runs on the user's real rig
// when its project file is present (gitignored; skipped in CI otherwise).
describe.skipIf(!existsSync('blackIce_char_test_character.json'))('spring bake parity', () => {
  it('hair_sway amplitude at 20fps vs 60fps sampling', () => {
    const d = JSON.parse(readFileSync('blackIce_char_test_character.json', 'utf8')) as SkeletonDoc
    const anim = d.animations.find((a) => a.name === 'smoke_drag')!
    const hair = d.bones.find((b) => b.name === 'hair_sway')!
    for (const fps of [20, 60]) {
      const n = Math.round(anim.duration * fps) + 1
      const times = Array.from({ length: n }, (_, i) => Math.min(anim.duration, i / fps))
      const seq = springSequence(d, anim, times)
      const rots = seq.map((m) => m?.get(hair.id)).filter((v): v is number => v != null)
      const lo = Math.min(...rots), hi = Math.max(...rots)
      // total travel = how much it wobbles overall
      let travel = 0
      for (let i = 1; i < rots.length; i++) travel += Math.abs(rots[i] - rots[i - 1])
      console.log(`fps=${fps}: range ${lo.toFixed(1)}..${hi.toFixed(1)} (${(hi - lo).toFixed(1)}°) travel=${travel.toFixed(0)}°`)
    }
  })

  it('canvas live-loop vs fresh export in spine-core (hair_sway trace)', () => {
    const d = JSON.parse(readFileSync('blackIce_char_test_character.json', 'utf8')) as SkeletonDoc
    const anim = d.animations.find((a) => a.name === 'smoke_drag')!
    const hair = d.bones.find((b) => b.name === 'hair_sway')!

    // (a) CANVAS: live viewport loop — 60fps, persistent state, 3 loops, record loop 3
    const state = new Map<string, SpringState>()
    const live: number[] = []
    const dt = 1 / 60
    for (let loop = 0; loop < 3; loop++) {
      for (let t = 0; t < anim.duration; t += dt) {
        const ov = stepSprings(d, constrainedLocals(d, anim, t), state, dt, t)
        if (loop === 2 && Math.abs((t * 20) % 1) < dt * 20) live.push(ov.get(hair.id) ?? 0)
      }
    }

    // (b) EXPORT: fresh skeleton from current code, played in spine-core
    const exName = exportImageNames(d)
    const regions = d.images.map((i) => ({ name: exName.get(i.id) ?? i.name, w: i.width, h: i.height }))
    const skel = buildSpineSkeleton(d, '4.2') as Record<string, unknown>
    const sd = new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlas(regions))).readSkeletonData(skel)
    const skeleton = new core.Skeleton(sd)
    const st = new core.AnimationState(new core.AnimationStateData(sd))
    const baked: number[] = []
    for (let i = 0; i * 0.05 <= anim.duration; i++) {
      skeleton.setToSetupPose()
      st.clearTracks()
      st.setAnimation(0, 'smoke_drag', false)
      st.update(i * 0.05)
      st.apply(skeleton)
      const b = skeleton.bones.find((x) => x.data.name === 'hair_sway')!
      baked.push(-b.rotation) // back to editor sign
    }
    const stat = (arr: number[], label: string) => {
      const lo = Math.min(...arr), hi = Math.max(...arr)
      let travel = 0
      for (let i = 1; i < arr.length; i++) travel += Math.abs(arr[i] - arr[i - 1])
      console.log(`${label}: n=${arr.length} range ${lo.toFixed(1)}..${hi.toFixed(1)} (${(hi - lo).toFixed(1)}°) travel=${travel.toFixed(0)}°`)
    }
    const range = (arr: number[]) => Math.max(...arr) - Math.min(...arr)
    stat(live, 'canvas-live')
    stat(baked, 'export-baked')
    // the export's sway must match the live canvas sim — amplitude within 1°
    expect(Math.abs(range(live) - range(baked))).toBeLessThan(1)
  })
})
