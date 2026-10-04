// Free, ready-made motion: walk, run and idle cycles, and the flex test, generated for whatever rig
// is open (MeshForge's own, Meshy, Mixamo…) from its bones' roles. Every motion is an ordinary
// pose.js spec, so it can be tweaked, rebuilt or handed to the AI animator afterwards.
//
// Angles swing each bone from its OWN rest direction, so a splayed stance, an A-pose or long
// dangling arms keep their character; ground: 'auto' keeps the lowest foot on the floor, which
// also gives the hips their natural bob.
import { S } from './state.js';
import { buildClip, rigInfo, skeletonGuide } from './pose.js';

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const DEG = Math.PI / 180;
const r3 = x => Math.round(x * 1000) / 1000;

/** Rotate a character-space direction about the character's left–right axis. Positive tips a
 * downward bone forward and a forward bone up (a leg swinging forward, toes lifting). */
function swing(v, deg) {
  const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
  return [r3(v[0]), r3(v[1] * c + v[2] * s), r3(-v[1] * s + v[2] * c)];
}

function rigParts(root, clips) {
  const I = rigInfo(root, clips);
  const G = skeletonGuide(root, clips);
  const byName = new Map(G.bones.map(b => [b.name, b]));
  const role = r => { const b = I.d.byRole.get(r); return b ? byName.get(b.name) : null; };
  const side = s => ({
    upper: role(`${s}_upperarm`), fore: role(`${s}_forearm`), hand: role(`${s}_hand`),
    thigh: role(`${s}_thigh`), shin: role(`${s}_calf`), foot: role(`${s}_foot`), toe: role(`${s}_toe`),
  });
  const L = side('l'), R = side('r');
  const spine = I.d.spine.map(b => byName.get(b.name));
  // tails: a chain of bones named tail…, base first
  const tail = G.bones.filter(b => /tail/i.test(b.name) && !/end$/i.test(b.name)).sort((a, b) => depth(G, a) - depth(G, b));
  const height = G.height;
  // four legs: the front ones are the "arms", standing on the floor
  const quad = !!(L.hand && R.hand && L.thigh && R.thigh && Math.max(L.hand.joint[1], R.hand.joint[1]) < 0.25 * height);
  return { I, G, L, R, spine, neck: role('neck'), head: role('head'), hips: role('hips') || byName.get(I.hips.name), tail, quad, height };
}
function depth(G, b) { let d = 0, x = b; const m = new Map(G.bones.map(y => [y.name, y])); while (x?.parent) { d++; x = m.get(x.parent); } return d; }

const set = (k, bone, v) => { if (bone) k.bones[bone.name] = v; };
const aim = (bone, deg) => bone && { aim: swing(bone.aim, deg) };

// one leg (thigh, shin, foot, toe) at a point of its stride; φ in [0, 1), 0 = heel strike
function legAt(leg, φ, o) {
  const S = o.stride, K = o.knee;
  // hip swing, knee bend, foot, toe (degrees, from rest)
  const P = [
    [S, 4 + 2 * o.bounce, 0.35 * S, 0.25 * S],              // contact: leg forward, toes up
    [0, 6 + 10 * o.bounce, 0, 0],                            // mid-stance: under the body
    [-0.9 * S, 12 + 4 * o.bounce, -1.1 * S, 0],              // push-off: leg back, heel up
    [0.55 * S, K, -0.4 * S, -0.2 * S],                       // swing: knee up, passing
  ];
  const i = Math.round(φ * 4) % 4, [h, k, f, t] = P[i];
  const out = {};
  if (leg.thigh) out[leg.thigh.name] = aim(leg.thigh, h);
  if (leg.shin) out[leg.shin.name] = aim(leg.shin, h - k);
  if (leg.foot) out[leg.foot.name] = aim(leg.foot, f);
  if (leg.toe) out[leg.toe.name] = aim(leg.toe, t);
  return out;
}

// arm swing opposite its own side's leg; bend: elbow bend (degrees)
function armAt(arm, φ, o) {
  const a = -o.arms * Math.cos(2 * Math.PI * φ);  // back when this side's leg is forward
  const bend = o.elbow + Math.max(0, a) * 0.6;
  const out = {};
  if (arm.upper) out[arm.upper.name] = aim(arm.upper, a);
  if (arm.fore) out[arm.fore.name] = aim(arm.fore, a + bend);
  if (arm.hand) out[arm.hand.name] = aim(arm.hand, a + bend * 0.8);
  return out;
}

const KINDS = {
  walk: { label: 'Walk', duration: 1.0, stride: 24, knee: 55, arms: 18, elbow: 12, lean: 3, yaw: 5, bob: 1.5, tail: 10 },
  run: { label: 'Run', duration: 0.66, stride: 36, knee: 90, arms: 26, elbow: 50, lean: 11, yaw: 8, bob: 2.5, tail: 14 },
  idle: { label: 'Idle', duration: 3.0, tail: 6 },
};
export const PRESETS = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label]));

/**
 * The spec of a ready-made motion for the open rig.
 * opts: { kind: walk|run|idle, speed (×, 1), stride (×, 1), arms (×, 1), bounce (×, 1), tail (×, 1), name }
 */
export function presetSpec(opts = {}) {
  const root = S.currentModel;
  need(root, 'No model is open');
  const kind = opts.kind || 'walk';
  const K = KINDS[kind];
  need(K, `kind: ${Object.keys(KINDS).join(', ')}`);
  const R = rigParts(root, S.animClips);
  need(R.L.thigh || R.L.upper || R.spine.length, 'This rig has no limbs or spine MeshForge recognises; name bones like thighL, upper_armR, spine');
  const x = (k, d = 1) => Math.max(0, Math.min(3, opts[k] == null ? d : +opts[k]));
  const speed = Math.max(0.25, Math.min(4, +opts.speed || 1));
  const duration = r3(K.duration / speed);
  const name = String(opts.name || kind);
  const keys = [];
  const T = f => r3(f * duration);
  if (kind === 'idle') {
    const breath = 2.5 * x('bounce');
    for (const [f, b] of [[0, 0], [0.5, 1], [1, 0]]) {
      const k = { t: T(f), bones: {} };
      if (R.spine[0]) set(k, R.spine[0], { rot: { pitch: b * breath * 0.6 } });
      if (R.spine.at(-1)) set(k, R.spine.at(-1), { rot: { pitch: -b * breath * 0.5, roll: b * 0.6 } });
      set(k, R.head, { rot: { pitch: -b * breath * 0.3, yaw: (b - 0.5) * 3 } });
      for (const arm of [R.L, R.R]) if (!R.quad && arm.upper) { set(k, arm.upper, aim(arm.upper, b * 3 * x('arms'))); set(k, arm.fore, aim(arm.fore, b * 5 * x('arms') + 6)); }
      keys.push(k);
    }
  } else {
    const o = { stride: K.stride * x('stride'), knee: K.knee * Math.max(0.5, x('stride')), arms: K.arms * x('arms'), elbow: K.elbow, bounce: x('bounce') };
    // legs: biped R contacts at 0, L at 0.5; four legs trot in diagonal pairs
    const legs = R.quad
      ? [[{ thigh: R.R.thigh, shin: R.R.shin, foot: R.R.foot, toe: R.R.toe }, 0], [{ thigh: R.L.upper, shin: R.L.fore, foot: R.L.hand }, 0],
        [{ thigh: R.L.thigh, shin: R.L.shin, foot: R.L.foot, toe: R.L.toe }, 0.5], [{ thigh: R.R.upper, shin: R.R.fore, foot: R.R.hand }, 0.5]]
      : [[R.R, 0], [R.L, 0.5]];
    for (const f of [0, 0.25, 0.5, 0.75]) {
      const k = { t: T(f), bones: {} };
      for (const [leg, ph] of legs) Object.assign(k.bones, legAt(leg, (f + ph) % 1, o));
      if (!R.quad) { Object.assign(k.bones, armAt(R.R, f, o), armAt(R.L, (f + 0.5) % 1, o)); }
      const c = Math.cos(2 * Math.PI * f);  // +1 when the right leg leads
      const yaw = K.yaw * x('stride');
      set(k, R.hips, { rot: { yaw: r3(yaw * c), roll: r3(1.5 * Math.sin(2 * Math.PI * f) * x('bounce')) } });
      if (R.spine[0]) set(k, R.spine[0], { rot: { pitch: r3(K.lean + K.bob * x('bounce') * Math.abs(Math.sin(2 * Math.PI * f))) } });
      if (R.spine.at(-1) && R.spine.length > 1) set(k, R.spine.at(-1), { rot: { yaw: r3(-1.6 * yaw * c) } });
      set(k, R.head, { rot: { yaw: r3(0.6 * yaw * c), pitch: r3(-K.lean * 0.6) } });
      keys.push(k);
    }
  }
  // tail: a wave that runs from base to tip, opposite the hips
  if (R.tail.length) {
    const amp = K.tail * x('tail');
    for (let i = 0; i < 8; i++) {
      const f = i / 8, k = { t: T(f), ease: 'linear', bones: {} };
      R.tail.forEach((b, j) => set(k, b, { rot: { yaw: r3(-amp * (1 + 0.35 * j) * Math.cos(2 * Math.PI * (f - 0.12 * (j + 1)))), pitch: r3(kind === 'idle' ? 0 : 2 * Math.sin(4 * Math.PI * f)) } }));
      keys.push(k);
    }
  }
  return { name, duration, loop: true, keys, preset: { kind, speed, stride: x('stride'), arms: x('arms'), bounce: x('bounce'), tail: x('tail') } };
}

/** A clip that bends each limb in turn, then the spine, head and tail — bad weights show up at once. */
export function flexSpec() {
  const root = S.currentModel;
  need(root, 'No model is open');
  const R = rigParts(root, S.animClips);
  const steps = [];
  const limb = (a, poses) => poses.every(([b]) => !b) ? null : Object.fromEntries(poses.filter(([b]) => b).map(([b, v]) => [b.name, v]));
  for (const arm of [R.L, R.R]) {
    if (R.quad) steps.push(limb(arm, [[arm.upper, aim(arm.upper, 45)], [arm.fore, aim(arm.fore, -40)], [arm.hand, aim(arm.hand, -60)]]));
    else steps.push(limb(arm, [[arm.upper, aim(arm.upper, 70)], [arm.fore, aim(arm.fore, 115)], [arm.hand, aim(arm.hand, 115)]]));
  }
  for (const leg of [R.L, R.R]) steps.push(limb(leg, [[leg.thigh, aim(leg.thigh, 65)], [leg.shin, aim(leg.shin, -25)], [leg.foot, aim(leg.foot, 25)]]));
  if (R.spine.length) steps.push(Object.fromEntries(R.spine.map(b => [b.name, { rot: { yaw: r3(40 / R.spine.length), pitch: r3(30 / R.spine.length) } }])));
  if (R.head) steps.push({ [R.head.name]: { rot: { yaw: 45, pitch: 20 } }, ...(R.neck ? { [R.neck.name]: { rot: { yaw: 15 } } } : {}) });
  if (R.tail.length) steps.push(Object.fromEntries(R.tail.map((b, j) => [b.name, { rot: { yaw: 25 + 5 * j, pitch: 10 } }])));
  const list = steps.filter(Boolean);
  need(list.length, 'This rig has no limbs MeshForge recognises');
  const keys = [], seg = 1.0;
  list.forEach((pose, i) => {
    const rest = Object.fromEntries(Object.keys(pose).map(n => [n, { rest: true }]));
    keys.push({ t: r3(i * seg), bones: rest }, { t: r3(i * seg + seg * 0.5), bones: pose }, { t: r3(i * seg + seg), bones: rest });
  });
  return { name: 'Flex test', duration: r3(list.length * seg), loop: true, ground: 'none', keys };
}

/** Build a spec into a clip on the open model (helper for the UI and the agent API). */
export function clipFrom(spec, { temporary = false } = {}) {
  const { clip, warnings } = buildClip(S.currentModel, S.animClips, spec);
  if (temporary) clip.userData.temporary = true;
  if (spec.preset) clip.userData.preset = spec.preset;
  return { clip, warnings };
}
