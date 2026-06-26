import type { Animation, SkeletonDoc, SpringConfig, Transform } from '../types'
import { constrainedLocals, computeWorldMatrices } from './pose'

export interface SpringState {
  angle: number
  vel: number
  // previous-frame pivot world position + pivot velocity, for parent-motion jiggle
  px?: number
  py?: number
  vx?: number
  vy?: number
}

// scales lateral pivot acceleration (world units/s²) into the spring's angular forcing (deg/s²)
const MOTION_GAIN = 0.55

/** A gentle, lively default — visible sway that settles in ~1s. */
export const DEFAULT_SPRING: SpringConfig = { stiffness: 9, damping: 3, gravity: 0, wind: 1, motion: 1 }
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

  // world matrices of the POSED (pre-spring) skeleton — used to drive jiggle from the parent's motion
  const hasMotion = doc.bones.some((b) => b.spring && (b.spring.motion ?? 1) > 0)
  const world = hasMotion ? computeWorldMatrices(doc.bones, baseLocals) : null

  for (const b of doc.bones) {
    const sp = b.spring
    if (!sp) { state.delete(b.id); continue }
    const base = baseLocals.get(b.id)
    if (!base) continue
    let st = state.get(b.id)

    // parent-motion forcing: the pivot's lateral acceleration acts as an inertial (pseudo) force on
    // the bob, kicking the spring so it RINGS at its own frequency — a bouncing/swinging parent makes
    // this bone jiggle with no keyed rotation. Injected as angular acceleration (not a target shift),
    // so high-frequency body motion still excites the spring instead of being low-passed away.
    let forcing = 0
    const m = world?.get(b.id)
    if (m && (sp.motion ?? 1) > 0 && total > 1e-4 && st && st.px !== undefined) {
      const len = Math.hypot(m[0], m[1]) || 1
      const perpx = -m[1] / len, perpy = m[0] / len // perpendicular to the bone's x-axis (world)
      const vx = (m[4] - st.px) / total, vy = (m[5] - st.py!) / total
      const ax = (vx - (st.vx ?? 0)) / total, ay = (vy - (st.vy ?? 0)) / total
      const lateralAccel = ax * perpx + ay * perpy
      forcing = Math.max(-10000, Math.min(10000, -lateralAccel * MOTION_GAIN * (sp.motion ?? 1)))
      st.vx = vx; st.vy = vy
    }

    const target = base.rotation + (sp.gravity || 0) + windVal * (sp.wind ?? 1)
    if (!st) { st = { angle: target, vel: 0 }; state.set(b.id, st) } // seed at rest → no snap
    const k = Math.max(0.1, sp.stiffness)
    const c = Math.max(0, sp.damping)
    for (let i = 0; i < steps; i++) {
      st.vel += (k * (target - st.angle) - c * st.vel + forcing) * h
      st.angle += st.vel * h
    }
    out.set(b.id, st.angle)
    // record this frame's pivot for the next frame's acceleration estimate
    if (m) { st.px = m[4]; st.py = m[5]; if (st.vx === undefined) { st.vx = 0; st.vy = 0 } }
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
