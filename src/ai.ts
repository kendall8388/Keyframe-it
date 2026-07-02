import Anthropic from '@anthropic-ai/sdk'
import type { Animation, SkeletonDoc, SpringConfig } from './types'
import { IDENTITY_TRANSFORM } from './types'
import { secondarySpring } from './engine/physics'

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)

// What the model returns: per-bone keyframes. Each key lists only the channels
// that change from the bone's setup pose; the rest default to setup.
export interface AnimSpec {
  name: string
  duration: number
  tracks: {
    bone: string
    keys: {
      time: number
      rotation?: number
      x?: number
      y?: number
      scaleX?: number
      scaleY?: number
      easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'step' | 'bezier'
      bezier?: [number, number, number, number] // custom cubic-bezier control pts when easing==='bezier'
    }[]
  }[]
  // optional autosway: secondary bones to drive with spring physics instead of hand-keying
  springs?: { bone: string; stiffness?: number; damping?: number; wind?: number }[]
  // optional keyed draw order (occlusion): at each time, slot NAMES back-to-front
  drawOrder?: { time: number; order: string[] }[]
  // optional image swaps (blinks, lip-sync, expression changes): per slot, image NAME over time
  swaps?: { slot: string; keys: { time: number; image: string | null; fade?: number }[] }[]
  // optional RGBA tint over time (fades, hit-flashes, colour shifts): per slot, 0..1 channels
  colors?: { slot: string; keys: { time: number; r: number; g: number; b: number; a: number }[] }[]
  // optional IK: animate a leg/arm's target so the foot/hand PLANTS (walks, grounded poses)
  ikTargets?: { ik: string; keys: { time: number; x: number; y: number }[] }[]
  // whether this clip honors the rig's IK targets (default: on only when ikTargets are given)
  useIk?: boolean
}

const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'bezier'] as const

// Model list / pricing / the symbol-pack prompts live in aiConfig.ts (no SDK import) so the
// UI can render pickers & cost estimates without pulling this module — and the SDK — into the
// main bundle. Re-exported here so existing importers keep working.
import { AI_MODELS, SYMBOL_PACK, type GenOptions, type PackClip } from './aiConfig'
export { AI_MODELS, estimateCost, SYMBOL_PACK } from './aiConfig'
export type { GenOptions, PackClip } from './aiConfig'

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string' },
    duration: { type: 'number' },
    tracks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          bone: { type: 'string' },
          keys: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                time: { type: 'number' },
                rotation: { type: 'number' },
                x: { type: 'number' },
                y: { type: 'number' },
                scaleX: { type: 'number' },
                scaleY: { type: 'number' },
                easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step', 'bezier'] },
                // structured-output schemas only allow minItems/maxItems of 0 or 1, so the exact
                // count (4) is described rather than constrained; specToAnimation validates length.
                bezier: { type: 'array', items: { type: 'number' }, description: 'Exactly 4 numbers: cubic-bezier control points [x1,y1,x2,y2].' },
              },
              required: ['time'],
            },
          },
        },
        required: ['bone', 'keys'],
      },
    },
    springs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          bone: { type: 'string' },
          stiffness: { type: 'number' },
          damping: { type: 'number' },
          wind: { type: 'number' },
        },
        required: ['bone'],
      },
    },
    drawOrder: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          time: { type: 'number' },
          order: { type: 'array', items: { type: 'string' } },
        },
        required: ['time', 'order'],
      },
    },
    swaps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          slot: { type: 'string' },
          keys: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                time: { type: 'number' },
                image: { type: ['string', 'null'] },
                fade: { type: 'number' },
              },
              required: ['time', 'image'],
            },
          },
        },
        required: ['slot', 'keys'],
      },
    },
    ikTargets: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ik: { type: 'string' },
          keys: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { time: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' } },
              required: ['time', 'x', 'y'],
            },
          },
        },
        required: ['ik', 'keys'],
      },
    },
    useIk: { type: 'boolean' },
    colors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          slot: { type: 'string' },
          keys: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { time: { type: 'number' }, r: { type: 'number' }, g: { type: 'number' }, b: { type: 'number' }, a: { type: 'number' } },
              required: ['time', 'r', 'g', 'b', 'a'],
            },
          },
        },
        required: ['slot', 'keys'],
      },
    },
  },
  required: ['name', 'duration', 'tracks'],
}

// classify a bone by name so the model can apply the right kind of motion to it
function boneRole(name: string): 'core' | 'secondary' | 'limb' {
  const n = name.toLowerCase()
  if (/(hair|cloth|cape|scarf|skirt|tail|ponytail|braid|ear|strap|antenna|tassel)/.test(n))
    return 'secondary'
  if (/(hip|pelvis|spine|chest|torso|neck|head|root)/.test(n)) return 'core'
  return 'limb'
}

/** The per-request task line. Kept separate from the big rig/conventions prompt so the latter can
 *  be sent as a CACHED system prefix — repeat generations (the symbol pack, refinements) then pay
 *  ~10% of the input price for everything except this line. */
export function buildTask(description: string): string {
  return `TASK: Create an animation for: "${description}"

Return JSON matching the schema. Pick a sensible duration (typically 0.8–3s; slower for idle/breathing, faster for snappy actions).`
}

/** Describe the rig + animation conventions — everything EXCEPT the task itself. Sent as a
 *  cache-controlled system prefix so repeat generations against the same rig hit the prompt cache. */
export function buildSystemPrompt(doc: SkeletonDoc): string {
  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const bones = doc.bones
    .map((b) => {
      const parent = b.parentId ? byId.get(b.parentId)?.name ?? 'root' : '(none)'
      const s = b.setup
      return `- ${b.name} [${boneRole(b.name)}]: parent=${parent}, length=${b.length}, setup{ x:${s.x}, y:${s.y}, rotation:${s.rotation}, scaleX:${s.scaleX}, scaleY:${s.scaleY} }`
    })
    .join('\n')
  const secondary = doc.bones.filter((b) => boneRole(b.name) === 'secondary').map((b) => b.name)
  const slotsInOrder = [...doc.slots].sort((a, b) => a.order - b.order)
  const slotList = slotsInOrder
    .map((sl) => `- ${sl.name}${sl.imageId ? ` (showing "${doc.images.find((i) => i.id === sl.imageId)?.name ?? '?'}")` : ''}`)
    .join('\n')
  const imageList = doc.images.map((i) => i.name).join(', ') || '(none)'
  const ikList = (doc.ikConstraints ?? [])
    .map((c) => `- "${c.name}" controls the ${byId.get(c.boneId)?.name ?? c.boneId} limb; rest target at world (x:${Math.round(c.x)}, y:${Math.round(c.y)})`)
    .join('\n')

  return `You are an expert character animator working in a 2D skeletal animation tool. Generate keyframes for a skeleton.

CONVENTIONS:
- Coordinates are screen-space: +x is right, +y is DOWN. Rotation is in DEGREES, 0 = pointing right (+x), positive = clockwise.
- Each bone's transform is relative to its PARENT. Rotating a bone rotates all its children around its origin (forward kinematics) — so a small rotation high in the chain (hips/spine) moves the whole upper body.
- For each keyframe include ONLY the channels that change from setup; omit the rest (they default to setup). Always include "time" (seconds).
- Each key may set "easing" (how it eases INTO the next key): "easeInOut" (smooth, default), "easeOut" (fast start, settle — good for impacts/lands), "easeIn" (slow start, accelerate — good for anticipation/wind-ups), "linear" (constant, mechanical), "step" (snap/hold). USE THESE deliberately — uniform easeInOut is what makes amateur animation look floaty.
- For precise timing, set easing:"bezier" and "bezier":[x1,y1,x2,y2] — a CSS-style cubic-bezier (x in 0..1, y may overshoot below 0 / above 1). Use it for character: a snappy ease-out like [0.2,0.8,0.2,1], an anticipatory back-ease/overshoot like [0.5,-0.4,0.3,1.4] (great for a wind-up or a part that overshoots its pose then settles), or a sharp "whip" [0.9,0,0.1,1]. Reach for bezier when a named easing can't capture the accent you want.

MAKE IT FEEL ALIVE — apply real animation principles, don't just lerp between two poses:
- ANTICIPATION: wind up opposite to the main action first (crouch before a jump, pull back before a punch).
- FOLLOW-THROUGH & OVERLAP: LIMBS lag the body — offset their keys ~0.08–0.2s later than the body's and let them overshoot then settle. For floppy SECONDARY parts (hair, cloth, tail, ears), prefer the AUTOSWAY springs below over hand-keyed lag. ${secondary.length ? `Secondary bones here: ${secondary.join(', ')}.` : 'No secondary bones in this rig.'}
- WEIGHT & ARCS: drive motion from the core (hips/spine) — a weight shift or bob on the hips reads as the whole body moving. Move limbs along curved arcs, not straight lines.
- EASE & HOLD: accelerate out of and settle into key poses; hold a beat on important poses instead of constantly drifting.
- Use ROTATION for limb/joint motion (arms swing by rotating at the shoulder); use small x/y translation mostly on hips/torso for bobs and weight shifts.

AUTOSWAY — let the tool animate floppy parts for you (this is the best way to handle secondary motion):
- This tool has per-bone SPRING physics: a spring bone's rotation automatically LAGS toward its posed value, giving free, natural follow-through, overshoot and settle (and it responds to ambient wind).
- For dangling/flowing SECONDARY parts (hair, cloth, cape, scarf, skirt, tail, ears, antennae, tassels), add them to the "springs" array INSTEAD of hand-keying them — then DO NOT also put them in "tracks". The spring produces better, more organic motion than hand-keyed lag, and keeps your keyframes focused on the primary action. The body's motion you DO key will automatically whip these springs.
- Spring fields (all optional, sensible per-name defaults applied if omitted): stiffness (1–30, higher = snappier; a tail ≈ 6, an ear ≈ 14), damping (0–10, higher = less bouncy), wind (0–1). For a CHAIN, make tips floppier (lower stiffness) than their base, e.g. hair1 stiffer than hair2.
- ONLY spring genuinely floppy parts; never spring limbs, hands, feet, head, or the core.${secondary.length ? ` Good spring candidates here: ${secondary.join(', ')}.` : ''}

OCCLUSION (draw order) — OPTIONAL, only when parts cross depth:
- When a part should pass IN FRONT OF or BEHIND another during the motion (a hand crossing the face, an arm swinging across the torso, a head turn bringing the far ear forward), add a "drawOrder" key at that time. "order" lists slot names BACK-TO-FRONT; you only need to list the slots whose depth changes, in their new relative order. Most animations need none — use sparingly.

EXPRESSION / LIP-SYNC (image swaps) — OPTIONAL:
- A slot can swap its image over time for blinks, talking, or expression changes. Add a "swaps" entry { slot, keys:[{time, image, fade}] } using a SLOT name and an IMAGE name from the lists below (image: null shows nothing). e.g. a blink = swap the eyes slot to a closed-eyes image for ~0.1s then back; talking = alternate mouth images. Use a small "fade" (~0.05) for a soft change or 0 for a hard cut. ONLY swap when suitable images exist in the IMAGES list.

COLOR / TINT (fades, flashes, glows) — OPTIONAL:
- Any slot can be tinted with an animated RGBA multiply. Add a "colors" entry { slot, keys:[{time, r, g, b, a}] } — each channel 0..1, where {1,1,1,1} = normal. Use it for: a fade in/out (animate a from 1→0), a HIT FLASH (a quick key to {1,1,1,1} bright/white or red then back), a tint (poison green {0.5,1,0.5,1}, frozen blue, power-up glow), or a colour shift. Tint the relevant slots only; most animations need none.

${ikList
    ? `IK / PLANTED LIMBS — this rig HAS inverse-kinematics on its feet/hands:
${ikList}
- An IK constraint keeps a foot/hand at a WORLD target while the body moves over it — ESSENTIAL for believable WALKS and any grounded, leaning, or pushing pose. To use it, set "useIk": true and animate "ikTargets": [{ ik: <IK name>, keys:[{time, x, y}] }] in WORLD coords (+x right, +y DOWN). A planting foot keeps the SAME x,y through its stance, then lifts (smaller y) and moves forward (x) on the swing; drive the hips/spine to carry the body OVER the planted feet.
- CRITICAL: if you drive a limb via ikTargets, do NOT also keyframe that limb's own bones (thigh/shin/foot, upperArm/foreArm/hand) — IK controls them.
- For FREE limbs in the air (waves, kicks, gestures) leave useIk off and FK-animate the limb bones normally.`
    : ''}

RULES:
- Use 4-8 keys for primary movers, 2-4 for subtle ones. Only include bones that actually move. Keep angles sensible (don't fling a limb past anatomical range).
- If the motion is cyclic (idle, walk, wave, breathing), it MUST loop seamlessly: the key at time=duration must exactly equal the key at time=0 for every moving bone.

SKELETON (bones tagged [core] / [limb] / [secondary]):
${bones}

SLOTS (image parts, in back-to-front draw order — names for "drawOrder" / "swaps"):
${slotList}

IMAGES available (names for "swaps"): ${imageList}`
}

/** Full single-string prompt (system + task) — kept for tests/dev tooling. */
export function buildPrompt(doc: SkeletonDoc, description: string): string {
  return buildSystemPrompt(doc) + '\n\n' + buildTask(description)
}

/** Convert the model's spec into a doc Animation (merging each key with setup). */
export function specToAnimation(spec: AnimSpec, doc: SkeletonDoc): Animation {
  const byName = new Map(doc.bones.map((b) => [b.name, b]))
  const duration = Math.max(0.1, spec.duration || 2)
  const tracks: Animation['tracks'] = {}
  for (const t of spec.tracks ?? []) {
    const bone = byName.get(t.bone)
    if (!bone) continue
    const keys = (t.keys ?? [])
      .map((k) => {
        let easing = EASINGS.includes(k.easing as (typeof EASINGS)[number])
          ? (k.easing as (typeof EASINGS)[number])
          : ('easeInOut' as const)
        const bez = Array.isArray(k.bezier) && k.bezier.length === 4 && k.bezier.every((n) => typeof n === 'number')
          ? (k.bezier.map(Number) as [number, number, number, number])
          : undefined
        if (easing === 'bezier' && !bez) easing = 'easeInOut' // bezier without valid points → safe fallback
        return {
        time: Math.max(0, Math.min(duration, k.time ?? 0)),
        easing,
        ...(easing === 'bezier' && bez ? { bezier: bez } : {}),
        value: {
          x: k.x ?? bone.setup.x,
          y: k.y ?? bone.setup.y,
          rotation: k.rotation ?? bone.setup.rotation,
          scaleX: k.scaleX ?? bone.setup.scaleX,
          scaleY: k.scaleY ?? bone.setup.scaleY,
        },
        }
      })
      .sort((a, b) => a.time - b.time)
    if (keys.length) tracks[bone.id] = { boneId: bone.id, keys }
  }
  void IDENTITY_TRANSFORM

  const anim: Animation = { id: uid(), name: spec.name || 'ai animation', duration, tracks }
  const ct = (t: number) => Math.max(0, Math.min(duration, t ?? 0))

  // keyed draw order (occlusion): the model gives a RELATIVE back-to-front ordering of SOME
  // slots; keep every slot in its base depth slot and just shuffle the mentioned ones among
  // the positions they already occupy (so "head, hand" only swaps those two, not the whole rig).
  if (spec.drawOrder?.length) {
    const idByName = new Map(doc.slots.map((s) => [s.name, s.id]))
    const baseOrder = [...doc.slots].sort((a, b) => a.order - b.order).map((s) => s.id)
    const keys = spec.drawOrder
      .map((k) => {
        const named: string[] = []
        for (const n of k.order ?? []) { const id = idByName.get(n); if (id && !named.includes(id)) named.push(id) }
        const namedSet = new Set(named)
        const order = [...baseOrder]
        const positions: number[] = []
        for (let i = 0; i < order.length; i++) if (namedSet.has(order[i])) positions.push(i)
        positions.forEach((pos, idx) => { if (idx < named.length) order[pos] = named[idx] })
        return { time: ct(k.time), order }
      })
      .sort((a, b) => a.time - b.time)
    if (keys.length) anim.drawOrderTrack = { keys }
  }

  // keyed image swaps (blinks / lip-sync / expression)
  if (spec.swaps?.length) {
    const slotByName = new Map(doc.slots.map((s) => [s.name, s]))
    const imgIdByName = new Map(doc.images.map((i) => [i.name, i.id]))
    const tracksA: NonNullable<Animation['attachmentTracks']> = {}
    for (const sw of spec.swaps) {
      const slot = slotByName.get(sw.slot)
      if (!slot) continue
      const keys = (sw.keys ?? [])
        .map((k) => ({ time: ct(k.time), imageId: k.image == null ? null : imgIdByName.get(k.image) ?? null, fade: k.fade }))
        .sort((a, b) => a.time - b.time)
      if (keys.length) tracksA[slot.id] = { slotId: slot.id, keys }
    }
    if (Object.keys(tracksA).length) anim.attachmentTracks = tracksA
  }

  // keyed RGBA tint (fades / flashes / colour shifts)
  if (spec.colors?.length) {
    const slotByName = new Map(doc.slots.map((s) => [s.name, s]))
    const cl = (v: number) => Math.max(0, Math.min(1, v))
    const tracksC: NonNullable<Animation['colorTracks']> = {}
    for (const cs of spec.colors) {
      const slot = slotByName.get(cs.slot)
      if (!slot) continue
      const keys = (cs.keys ?? [])
        .map((k) => ({ time: ct(k.time), r: cl(k.r), g: cl(k.g), b: cl(k.b), a: cl(k.a), easing: 'easeInOut' as const }))
        .sort((a, b) => a.time - b.time)
      if (keys.length) tracksC[slot.id] = { slotId: slot.id, keys }
    }
    if (Object.keys(tracksC).length) anim.colorTracks = tracksC
  }

  // keyed IK targets (planted feet / hands). IK is honored only when the clip drives a target
  // (or useIk is explicit) — otherwise off, so FK limb animation isn't clobbered.
  if (spec.ikTargets?.length && doc.ikConstraints?.length) {
    const ikIdByKey = new Map<string, string>()
    for (const c of doc.ikConstraints) { ikIdByKey.set(c.name, c.id); ikIdByKey.set(c.id, c.id) }
    const ikTracks: NonNullable<Animation['ikTracks']> = {}
    for (const t of spec.ikTargets) {
      const ikId = ikIdByKey.get(t.ik)
      if (!ikId) continue
      const keys = (t.keys ?? [])
        .map((k) => ({ time: ct(k.time), x: k.x, y: k.y, easing: 'easeInOut' as const }))
        .sort((a, b) => a.time - b.time)
      if (keys.length) ikTracks[ikId] = { ikId, keys }
    }
    if (Object.keys(ikTracks).length) anim.ikTracks = ikTracks
  }
  anim.ikEnabled = spec.useIk ?? !!spec.ikTargets?.length

  return anim
}

// (Slot-symbol pack prompts live in aiConfig.ts — see the re-export at the top.)

/** Guarantee a clip ends fully transparent: every slot gets a color track whose
 *  final key (at duration) is alpha 0, preserving any fade the model already authored. */
export function enforceInvisibleEnd(spec: AnimSpec, doc: SkeletonDoc): AnimSpec {
  const dur = Math.max(0.1, spec.duration || 1)
  const fadeStart = dur * 0.55
  const colors = (spec.colors ?? []).map((c) => ({ ...c, keys: [...c.keys] }))
  const byName = new Map(colors.map((c) => [c.slot, c]))
  for (const slot of doc.slots) {
    const existing = byName.get(slot.name)
    if (!existing) {
      colors.push({ slot: slot.name, keys: [
        { time: fadeStart, r: 1, g: 1, b: 1, a: 1 },
        { time: dur, r: 1, g: 1, b: 1, a: 0 },
      ] })
    } else {
      existing.keys.sort((a, b) => a.time - b.time)
      const last = existing.keys[existing.keys.length - 1]
      if (last && Math.abs(last.time - dur) < 1e-3) last.a = 0
      else existing.keys.push({ time: dur, r: last?.r ?? 1, g: last?.g ?? 1, b: last?.b ?? 1, a: 0 })
    }
  }
  return { ...spec, colors }
}

export interface PackItem { name: string; spec?: AnimSpec; error?: string }

/** Generate the full slot-symbol pack (idle/win/drop/destroy). The FIRST clip runs alone — its
 *  request writes the big rig prompt into the prompt cache — then the remaining clips run in
 *  PARALLEL, reading that cache (~10% input price) — roughly half the wall-clock of sequential.
 *  Resilient: a failed clip is reported but doesn't abort the rest.
 *  `onProgress(done, total, label)` fires as clips start/finish. */
export async function generateAnimationPack(
  apiKey: string,
  doc: SkeletonDoc,
  opts: GenOptions = { model: 'claude-opus-4-8', thinking: true },
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<PackItem[]> {
  const total = SYMBOL_PACK.length
  let done = 0
  const gen = async (clip: PackClip): Promise<PackItem> => {
    try {
      let spec = await generateAnimation(apiKey, doc, clip.description, opts)
      spec.name = clip.name
      if (clip.invisibleEnd) spec = enforceInvisibleEnd(spec, doc)
      done++
      onProgress?.(done, total, clip.name)
      return { name: clip.name, spec }
    } catch (e) {
      done++
      onProgress?.(done, total, clip.name)
      return { name: clip.name, error: (e as Error).message || String(e) }
    }
  }
  const [first, ...rest] = SYMBOL_PACK
  onProgress?.(0, total, first.name)
  const firstItem = await gen(first) // warms the prompt cache with the shared rig prefix
  onProgress?.(done, total, rest.map((c) => c.name).join(', '))
  const restItems = await Promise.all(rest.map((c) => gen(c)))
  return [firstItem, ...restItems]
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Resolve the spec's `springs` into per-bone configs to apply to the doc (autosway).
 *  Uses the model's values where given, else a sensible name-based default, all clamped. */
export function springsFromSpec(spec: AnimSpec, doc: SkeletonDoc): { boneId: string; spring: SpringConfig }[] {
  const byName = new Map(doc.bones.map((b) => [b.name, b]))
  const out: { boneId: string; spring: SpringConfig }[] = []
  for (const s of spec.springs ?? []) {
    const bone = byName.get(s.bone)
    if (!bone || bone.id === 'root') continue
    // only spring genuinely floppy parts (guards against the model springing a head/limb)
    const def = secondarySpring(bone.name)
    if (!def) continue
    out.push({
      boneId: bone.id,
      spring: {
        stiffness: clamp(s.stiffness ?? def.stiffness, 1, 30),
        damping: clamp(s.damping ?? def.damping, 0, 12),
        gravity: 0,
        wind: clamp(s.wind ?? def.wind, 0, 1),
      },
    })
  }
  return out
}

// dev-only: expose the pure helpers for testing without a live API call
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __ai: unknown }).__ai = { specToAnimation, buildPrompt, buildSystemPrompt, buildTask, springsFromSpec, enforceInvisibleEnd, SYMBOL_PACK }
}

type ChatMessage = { role: 'user' | 'assistant'; content: string }

/** One structured-output request: cached system prefix + messages → parsed JSON.
 *  - The system prompt carries cache_control, so repeat calls against the same rig (symbol pack,
 *    refinements) read it from the prompt cache at ~10% of the input price.
 *  - The SDK client retries transient failures (429/5xx/overloaded) itself (maxRetries).
 *  - If the response is cut off or unparseable WITH thinking on, we retry once WITHOUT thinking
 *    automatically (more room for output) instead of telling the user to flip the toggle. */
async function requestJson(
  apiKey: string,
  opts: GenOptions,
  system: string,
  messages: ChatMessage[],
  schema: unknown,
  maxTokens: number,
): Promise<unknown> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 3 })
  const model = AI_MODELS.find((m) => m.id === opts.model) ?? AI_MODELS[0]

  const attempt = async (useThinking: boolean) => {
    const params: Record<string, unknown> = {
      model: model.id,
      max_tokens: maxTokens,
      output_config: { format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
    }
    if (useThinking) params.thinking = { type: 'adaptive' }
    // stream so a long thinking + output pass doesn't hit the request timeout
    const response = await client.messages
      .stream(params as unknown as Anthropic.MessageCreateParamsStreaming)
      .finalMessage()
    if (response.stop_reason === 'refusal') {
      throw new Error('The request was declined by the safety system.')
    }
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
    return { text, cutoff: response.stop_reason === 'max_tokens' }
  }
  const tryParse = (text: string): unknown => {
    try { return JSON.parse(text) } catch { return undefined }
  }

  const useThink = opts.thinking && model.canThink
  let r = await attempt(useThink)
  let parsed = r.text ? tryParse(r.text) : undefined
  if (parsed === undefined && useThink) {
    // cut off / unreadable with thinking on → one automatic no-thinking retry
    r = await attempt(false)
    parsed = r.text ? tryParse(r.text) : undefined
  }
  if (parsed === undefined) {
    throw new Error(
      r.cutoff
        ? 'Ran out of room before finishing — try a simpler description.'
        : 'Could not read the result returned — try again.',
    )
  }
  return parsed
}

/** Call Claude to generate an animation spec for the given description. */
export async function generateAnimation(
  apiKey: string,
  doc: SkeletonDoc,
  description: string,
  opts: GenOptions = { model: 'claude-opus-4-8', thinking: true },
): Promise<AnimSpec> {
  const spec = await requestJson(
    apiKey,
    opts,
    buildSystemPrompt(doc),
    [{ role: 'user', content: buildTask(description) }],
    SCHEMA,
    24000,
  )
  return spec as AnimSpec
}

/** Refine a previously generated animation conversationally ("make it bouncier"). Sends the
 *  original task + the previous spec as an assistant turn + the adjustment; the (cached) system
 *  prompt provides the rig, so refinements are fast and cheap. Returns the FULL updated spec. */
export async function refineAnimation(
  apiKey: string,
  doc: SkeletonDoc,
  previous: { description: string; spec: AnimSpec },
  instruction: string,
  opts: GenOptions = { model: 'claude-opus-4-8', thinking: true },
): Promise<AnimSpec> {
  const spec = await requestJson(
    apiKey,
    opts,
    buildSystemPrompt(doc),
    [
      { role: 'user', content: buildTask(previous.description) },
      { role: 'assistant', content: JSON.stringify(previous.spec) },
      {
        role: 'user',
        content: `Adjust the animation you produced above: ${instruction}

Keep everything that wasn't asked to change. Return the FULL updated JSON (not a diff), matching the schema.`,
      },
    ],
    SCHEMA,
    24000,
  )
  return spec as AnimSpec
}
