// Builds public/cat.json from scratch (idempotent): a directional ("connected") skeleton,
// part offsets that keep the art exactly in place, a skinned tail + skinned belly (weight),
// smooth sine-based idle/wave/walk clips with follow-through, and a transform-constraint +
// slider example. Only the part IMAGES are read from the existing cat.json (matched by name).
// Run: `node tools/build-cat.mjs`.
import fs from 'node:fs'

const path = new URL('../public/cat.json', import.meta.url)
const cur = JSON.parse(fs.readFileSync(path, 'utf8'))
const imgByName = (n) => cur.images.find((i) => i.name === n)

// ---- world joints (y-down). 'belly' is a control bone for the soft belly. ----
const J = {
  root: [0, 0], hips: [0, 235], belly: [0, 120], torso: [0, 30], head: [-20, -235],
  shoulderR: [-150, -115], handR: [-330, 15], shoulderL: [140, -115], handL: [305, 15],
  thighR: [-95, 250], footR: [-195, 430], thighL: [95, 250], footL: [130, 430],
  tail1: [-180, 275], tail2: [-330, 290],
}
const P = { hips: 'root', belly: 'root', torso: 'hips', head: 'torso', shoulderR: 'torso', handR: 'shoulderR',
  shoulderL: 'torso', handL: 'shoulderL', thighR: 'hips', footR: 'thighR', thighL: 'hips',
  footL: 'thighL', tail1: 'hips', tail2: 'tail1' }
const CHILD = { hips: 'torso', torso: 'head', shoulderR: 'handR', shoulderL: 'handL',
  thighR: 'footR', thighL: 'footL', tail1: 'tail2' }
const IDS = ['root','hips','belly','torso','head','shoulderR','handR','shoulderL','handL','thighR','footR','thighL','footL','tail1','tail2']

const PARTS = [
  { name: 'tail', off: [-415, 297], bone: 'tail1', order: 1, skin: { NX: 4, NY: 3, bones: ['tail1', 'tail2'] } },
  { name: 'right_foot', off: [-200, 490], bone: 'footR', order: 2 },
  { name: 'right_thigh', off: [-179, 282], bone: 'thighR', order: 3 },
  { name: 'left_foot', off: [130, 482], bone: 'footL', order: 4 },
  { name: 'left_thigh', off: [114, 266], bone: 'thighL', order: 5 },
  // the belly/torso is skinned so the lower belly can jiggle with weight
  { name: 'Torso', off: [-11, -2], bone: 'torso', order: 6, skin: { NX: 4, NY: 5, bones: ['torso', 'belly', 'hips'] } },
  { name: 'Head', off: [-20, -475], bone: 'head', order: 7 },
  // arms drawn ABOVE the head so a raised wave reads in front of the face
  { name: 'right_shoulder', off: [-289, -100], bone: 'shoulderR', order: 8 },
  { name: 'right_hand', off: [-360, 90], bone: 'handR', order: 9 },
  { name: 'left_shoulder', off: [258, -98], bone: 'shoulderL', order: 10 },
  { name: 'left_hand', off: [330, 95], bone: 'handL', order: 11 },
]

const R2D = 180 / Math.PI, D2R = Math.PI / 180
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * R2D
const rot = (v, deg) => { const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R); return [c * v[0] - s * v[1], s * v[0] + c * v[1]] }
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const r2 = (n) => +n.toFixed(2)
const uid = () => 'id' + Math.random().toString(36).slice(2, 10)

const DIR = {}
const dirOf = (id) => (id in DIR ? DIR[id] : (DIR[id] = id === 'root' ? 0 : CHILD[id] ? ang(J[id], J[CHILD[id]]) : dirOf(P[id])))
IDS.forEach(dirOf)

const bones = IDS.map((id) => {
  const p = P[id] ?? null
  const dP = p ? dirOf(p) : 0
  const delta = p ? [J[id][0] - J[p][0], J[id][1] - J[p][1]] : [0, 0]
  const lp = rot(delta, -dP)
  const len = id === 'root' || id === 'belly' ? 0 : CHILD[id] ? dist(J[id], J[CHILD[id]]) : 110
  return { id, name: id, parentId: p, length: r2(len), setup: { x: r2(lp[0]), y: r2(lp[1]), rotation: r2(dirOf(id) - dP), scaleX: 1, scaleY: 1 } }
})

// grid mesh over a part's image, skinned to its `bones` (inverse-square distance weights)
function buildSkinnedMesh(p) {
  const img = imgByName(p.name), W = img.width, H = img.height, { NX, NY } = p.skin
  const verts = [], uvs = []
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    verts.push({ x: r2(-W / 2 + W * (i / (NX - 1))), y: r2(-H / 2 + H * (j / (NY - 1))) })
    uvs.push({ u: i / (NX - 1), v: j / (NY - 1) })
  }
  const tris = []
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i; tris.push(a, a + 1, a + NX + 1, a, a + NX + 1, a + NX) }
  const weights = verts.map((v) => {
    const vW = [p.off[0] + v.x, p.off[1] + v.y]
    const cand = p.skin.bones.map((bid) => ({ bid, r: 1 / Math.max(8, dist(vW, J[bid])) ** 2 }))
      .sort((a, b) => b.r - a.r).slice(0, 2) // keep the 2 nearest bones
    const sum = cand.reduce((a, w) => a + w.r, 0)
    return cand.map(({ bid, r }) => {
      const b = rot([vW[0] - J[bid][0], vW[1] - J[bid][1]], -dirOf(bid))
      return { boneId: bid, weight: r / sum, bindX: r2(b[0]), bindY: r2(b[1]) }
    })
  })
  return { vertices: verts, uvs, triangles: tris, cols: NX - 1, rows: NY - 1, weights }
}

const slots = PARTS.map((p) => {
  const d = dirOf(p.bone)
  const xy = rot([p.off[0] - J[p.bone][0], p.off[1] - J[p.bone][1]], -d)
  const slot = { id: uid(), name: p.name, boneId: p.bone, imageId: imgByName(p.name).id,
    offset: { x: r2(xy[0]), y: r2(xy[1]), rotation: r2(-d), scaleX: 1, scaleY: 1 }, order: p.order }
  if (p.skin) slot.mesh = buildSkinnedMesh(p)
  return slot
})

// ---- animation helpers ----
const S = Object.fromEntries(bones.map((b) => [b.id, b.setup]))
// smooth sine oscillator: N+1 samples of a cosine over the loop (seamless), linear between —
// dense samples ⇒ natural slow-at-extremes / fast-through-centre, no per-key dead stops.
const N = 8
const osc = (id, dur, chan, amp, phaseDeg = 0, cycles = 1, mid = null) => ({
  boneId: id,
  keys: Array.from({ length: N + 1 }, (_, k) => {
    const t = (k / N) * dur
    const val = (mid ?? S[id][chan]) + amp * Math.cos((k / N) * cycles * 2 * Math.PI + phaseDeg * D2R)
    return { time: r2(t), value: { ...S[id], [chan]: r2(val) }, easing: 'linear' }
  }),
})
const key = (id, times, frames) => ({ boneId: id, keys: times.map((t, i) => ({ time: t, value: { ...S[id], ...frames[i] }, easing: 'easeInOut' })) })

// ---- IDLE (3.2s) — breathing + sway with follow-through; belly jiggles softly; feet locked ----
const DI = 3.2
const idle = { id: 'idle-anim', name: 'idle', duration: DI, tracks: {
  torso: osc('torso', DI, 'scaleX', 0.02, 0, 1, 1.02),     // one slow breath (1.00–1.04)
  belly: osc('belly', DI, 'y', 9, 60, 1, S.belly.y),       // belly follows the breath, lagged ⇒ weight
  head: osc('head', DI, 'rotation', 1.5, 40),               // head nods, lagging the body
  shoulderR: osc('shoulderR', DI, 'rotation', 2, 0),
  shoulderL: osc('shoulderL', DI, 'rotation', 2, 180),      // opposite phase
  handR: osc('handR', DI, 'rotation', 3, 50),               // hands trail the arms (follow-through)
  handL: osc('handL', DI, 'rotation', 3, 230),
  tail1: osc('tail1', DI, 'rotation', 8, 0),
  tail2: osc('tail2', DI, 'rotation', 14, 60),              // tail tip whips behind the base
} }

// ---- WAVE (1.6s) — raise the right arm out & wiggle the hand ----
const Tw = [0, 0.4, 0.8, 1.2, 1.6]
// raise the upper arm high (hand up by the face, drawn in front via order) and bend the elbow
// inward so the hand comes toward the face; wave with a hand wiggle
const wave = { id: 'wave-anim', name: 'wave', duration: 1.6, tracks: {
  shoulderR: key('shoulderR', Tw, [{}, { rotation: S.shoulderR.rotation + 98 }, { rotation: S.shoulderR.rotation + 98 }, { rotation: S.shoulderR.rotation + 98 }, {}]),
  handR: key('handR', Tw, [{}, { rotation: S.handR.rotation + 62 }, { rotation: S.handR.rotation + 38 }, { rotation: S.handR.rotation + 62 }, {}]),
  head: key('head', Tw, [{}, { rotation: S.head.rotation + 4 }, { rotation: S.head.rotation + 4 }, { rotation: S.head.rotation + 4 }, {}]),
  torso: osc('torso', 1.6, 'scaleX', 0.01, 0, 1, 1.01),
  tail1: osc('tail1', 1.6, 'rotation', 6, 0),
} }

// ---- WALK (1.0s) — march in place; belly bounces on each step (weight) ----
const Tk = [0, 0.25, 0.5, 0.75, 1.0]
const walk = { id: 'walk-anim', name: 'walk', duration: 1.0, tracks: {
  thighR: key('thighR', Tk, [{}, { rotation: S.thighR.rotation + 40 }, {}, {}, {}]),
  footR: key('footR', Tk, [{}, { rotation: S.footR.rotation - 18 }, {}, {}, {}]),
  thighL: key('thighL', Tk, [{}, {}, {}, { rotation: S.thighL.rotation - 52 }, {}]),
  footL: key('footL', Tk, [{}, {}, {}, { rotation: S.footL.rotation + 22 }, {}]),
  shoulderR: osc('shoulderR', 1.0, 'rotation', 9, 0),
  shoulderL: osc('shoulderL', 1.0, 'rotation', 9, 180),
  torso: osc('torso', 1.0, 'scaleY', 0.02, 0, 2, 0.99),     // squash twice (per step)
  belly: osc('belly', 1.0, 'y', 16, 70, 2, S.belly.y),      // belly bounces each step, lagged
  tail1: osc('tail1', 1.0, 'rotation', 10, 0),
} }

const out = {
  version: 1, name: 'Cat', bones, slots, images: cur.images,
  animations: [idle, wave, walk],
  transformConstraints: [{ id: 'tc-hip-tail', name: 'Hip sway → tail', sourceId: 'hips', targetId: 'tail1', mix: 1,
    mappings: [{ from: 'x', to: 'rotation', inMin: -50, inMax: 50, outMin: -30, outMax: 30 }], sourceLocal: true, targetLocal: true, additive: true, clamp: false }],
  sliders: [{ id: 'sl-wave', name: 'Raise right arm', animationId: 'wave-anim', frame: 0.8, mix: 0 }],
}
fs.writeFileSync(path, JSON.stringify(out))
console.log('built cat:', Math.round(fs.statSync(path).size / 1024), 'KB; bones', bones.length, 'slots', slots.length, '| skinned:', slots.filter((s) => s.mesh).map((s) => s.name).join(','))
