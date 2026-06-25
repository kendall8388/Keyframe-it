import type { Animation, SkeletonDoc, SpringConfig, Transform } from '../types'
import { constrainedLocals } from './pose'

export interface SpringState { angle: number; vel: number }

/** A gentle, lively default — visible sway that settles in ~1s. */
export const DEFAULT_SPRING: SpringConfig = { stiffness: 9, damping: 3, gravity: 0, wind: 1 }
export const DEFAULT_WIND = { strength: 6, speed: 0.6 }

const SECONDARY_RE = /(hair|cloth|cape|scarf|skirt|tail|ponytail|braid|\bear|antenna|tassel|ribbon|fabric|cloak|sash|drape|fur|feather|wing|strap)/i

/** A sensible spring for a "secondary" bone (hair / cloth / tail / ears) by name, or
 *  undefined if it isn't a swaying part. Chain tips (higher trailing index → e.g. hair2)
 *  are floppier than their base; ears are quick & subtle. Used by the AI rig/animate flows. */
export function secondarySpring(name: string): SpringConfig | undefined {
  if (!SECONDARY_RE.test(name)) return undefined
  if (/ear/i.test(name)) return { stiffness: 14, damping: 4.6, gravity: 0, wind: 0.6 }
  const idx = parseInt(name.match(/(\d+)\s*$/)?.[1] ?? '1', 10) || 1
  return { stiffness: Math.max(5, 9 - (idx - 1) * 1.5), damping: Math.max(2.2, 3.4 - (idx - 1) * 0.4), gravity: 0, wind: 1 }
}

/** Step spring-bone physics one frame. Mutates `state` (per-bone angle + angular velocity)
 *  and returns an override map of boneId → local rotation (deg) for every spring bone.
 *  Each spring lags toward the bone's posed rotation, so parents whip the children. */
export function stepSprings(
  doc: SkeletonDoc,
  baseLocals: Map<string, Transform>,
  state: Map<string, SpringState>,
  dt: number,
  time: number,
): Map<string, number> {
  const out = new Map<string, number>()
  // sub-step for stability when frames are long (clamped to ~120fps minimum granularity)
  const total = Math.min(Math.max(dt, 0), 1 / 15)
  const steps = Math.max(1, Math.ceil(total / (1 / 120)))
  const h = total / steps
  const wind = doc.wind
  const windVal = wind && wind.strength ? wind.strength * Math.sin(time * (wind.speed || 0.6) * Math.PI * 2) : 0

  for (const b of doc.bones) {
    const sp = b.spring
    if (!sp) { state.delete(b.id); continue }
    const base = baseLocals.get(b.id)
    if (!base) continue
    const target = base.rotation + (sp.gravity || 0) + windVal * (sp.wind ?? 1)
    let st = state.get(b.id)
    if (!st) { st = { angle: target, vel: 0 }; state.set(b.id, st) } // seed at rest → no snap
    const k = Math.max(0.1, sp.stiffness)
    const c = Math.max(0, sp.damping)
    for (let i = 0; i < steps; i++) {
      st.vel += (k * (target - st.angle) - c * st.vel) * h
      st.angle += st.vel * h
    }
    out.set(b.id, st.angle)
  }
  return out
}

/** Deterministically simulate spring physics across an ordered list of frame times (e.g. an
 *  export loop). Pre-rolls one pass to settle, then returns one override map per time. Null
 *  entries when the doc has no spring bones. */
export function springSequence(doc: SkeletonDoc, anim: Animation | null, times: number[]): (Map<string, number> | null)[] {
  if (!times.length || !doc.bones.some((b) => b.spring)) return times.map(() => null)
  const state = new Map<string, SpringState>()
  const interval = (i: number) => (i > 0 ? times[i] - times[i - 1] : (times[1] ?? times[0] + 1 / 30) - times[0])
  const stepAt = (i: number) => stepSprings(doc, constrainedLocals(doc, anim, times[i]), state, Math.max(interval(i), 1e-3), times[i])
  for (let i = 0; i < times.length; i++) stepAt(i) // pre-roll to settle
  return times.map((_, i) => stepAt(i))
}
