// AI configuration & pricing data the UI needs at RENDER time — deliberately free of any
// @anthropic-ai/sdk import so the modals can show the model picker / cost estimate without
// pulling the SDK into the main bundle. The generators in ai.ts / airig.ts (which do import
// the SDK) are dynamic-imported by the modals only when the user actually generates.

// Selectable models with per-1M-token pricing and whether they support the
// adaptive-thinking quality boost. `alwaysThinks`: the model reasons internally on every request
// regardless of the toggle (Fable 5) — cost estimates account for it.
export const AI_MODELS = [
  { id: 'claude-opus-4-8', label: 'Opus 4.8 — best quality', inPrice: 5, outPrice: 25, canThink: true },
  { id: 'claude-fable-5', label: 'Fable 5 — maximum quality (priciest)', inPrice: 10, outPrice: 50, canThink: true, alwaysThinks: true },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6 — balanced', inPrice: 3, outPrice: 15, canThink: true },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5 — fastest & cheapest', inPrice: 1, outPrice: 5, canThink: false },
] as const

export interface GenOptions {
  model: string
  thinking: boolean
}

/** Rough per-generation cost range ($) for a model + thinking choice.
 * `extraInput` adds fixed input tokens (e.g. an image for vision tasks). */
export function estimateCost(
  model: string,
  thinking: boolean,
  extraInput = 0,
): { low: number; high: number } {
  const m = AI_MODELS.find((x) => x.id === model) ?? AI_MODELS[0]
  const useThink = ('alwaysThinks' in m && m.alwaysThinks) || (thinking && m.canThink)
  // token assumptions: input (prompt+schema), output (JSON), thinking
  const inLow = 1000 + extraInput, inHigh = 2500 + extraInput
  const outLow = 500, outHigh = 4000
  const thinkLow = 2000, thinkHigh = 8000
  const M = 1_000_000
  const low =
    (inLow * m.inPrice + outLow * m.outPrice) / M + (useThink ? (thinkLow * m.outPrice) / M : 0)
  const high =
    (inHigh * m.inPrice + (outHigh + (useThink ? thinkHigh : 0)) * m.outPrice) / M
  return { low, high }
}

// ---- Slot-symbol animation pack -------------------------------------------
// One-click set of the standard game-symbol clips. Each entry is just a tuned
// description fed through the same generateAnimation path; `invisibleEnd` adds a
// guaranteed full fade-out so a "destroy" clip always leaves nothing on screen.
export interface PackClip { name: string; description: string; invisibleEnd?: boolean }

export const SYMBOL_PACK: PackClip[] = [
  {
    name: 'idle',
    description:
      'A subtle, seamlessly LOOPING idle for a slot-machine symbol resting on the reel. Keep it gentle and constant-playing: a slow breathing scale (about 3-5%), a soft vertical bob and/or sway driven from the core/root bone, and let any floppy secondary parts (ears, hair, tail, whiskers, cloth) sway via autosway springs rather than hand-keying. It MUST loop perfectly — every moving bone\'s pose at time=duration equals its pose at time 0. Duration about 2-3s. Understated.',
  },
  {
    name: 'win',
    description:
      'An exciting WIN celebration for a slot symbol that just paid out. Snappy and energetic, about 0.9-1.3s: a quick anticipation squash down, then a bouncy POP upward with a scale overshoot (stretch up to ~1.15-1.25x) and a happy wiggle/tilt, then settle back to the exact rest pose. Use easeOut on the pop and a slight overshoot bezier on the settle. Drive the bounce from the core/root so the WHOLE symbol moves; let secondary parts whip via springs. End back at the rest pose.',
  },
  {
    name: 'drop',
    description:
      'The symbol DROPS in from above and lands on the reel. Start raised up (core/root y about -220 to -320, i.e. well above rest) and slightly stretched vertically, fall with acceleration (easeIn on the way down), then HIT with a squash on impact (scaleY down, scaleX up), overshoot back up, and settle to the exact rest pose. About 0.7-1.0s. Classic falling squash-and-stretch landing. End at the rest pose.',
  },
  {
    name: 'destroy',
    description:
      'The symbol is DESTROYED / cleared from the reel and MUST end completely invisible. A tiny anticipation (small scale-up or shake, ~0.1s), then collapse: scale the whole symbol down toward zero from the core/root WHILE fading EVERY slot\'s color alpha from 1 to 0 so nothing remains by the end. Provide a "colors" track for every slot whose final key is alpha 0. About 0.5-0.8s, snappy. Nothing visible at the final frame.',
    invisibleEnd: true,
  },
]
