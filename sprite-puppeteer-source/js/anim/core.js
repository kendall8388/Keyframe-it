'use strict';
/* Animation registry, styles (variants), feel presets and shared helpers. */
/* ================= animations =================
   angles in degrees. +rotation = clockwise on screen.
   For a hanging limb, negative swings it toward the facing direction (+x). */
const ALL_ANIMS = [], ANIMS = [], ANIM = {};
let GROUPS = [];
const FX_EXTRA = {};
const P0 = () => BODY.humanoid.p0();
/* Styles: an animation can carry `variants` — alternative takes on the same move
   (e.g. Walk: standard / heavy / march…). Each variant overrides pose, dur, events, etc.
   `feel` tags let one "feel preset" pick a matching style for every move at once. */
const VSEL = {};           // chosen style per `${bodyType}.${animId}`
const FEELS = [['standard', 'Standard'], ['heavy', 'Heavy / brute'], ['heroic', 'Heroic'], ['nimble', 'Nimble'], ['bouncy', 'Bouncy / chibi'], ['stealth', 'Stealth'], ['front', 'Front-facing (RPG)']];
function def(a) { a.events = a.events || []; a.types = a.types || ['humanoid']; if (a.variants) for (const v of a.variants) v.feel = v.feel || []; ALL_ANIMS.push(a); return a; }
const vkey = id => `${BT ? BT.id : 'humanoid'}.${id}`;
function resolveAnim(a) {
  if (!a.variants) return a;
  const pick = (typeof viewVariant === 'function' && viewVariant(a)) || VSEL[vkey(a.id)];
  const v = a.variants.find(x => x.id === pick) || a.variants[0];
  const o = Object.assign({}, a, v, { id: a.id, name: a.name, key: a.key, base: a, variant: v.id, variantName: v.name, desc: v.desc || '' });
  o.events = v.events || a.events || []; delete o.feel;
  return o;
}
/* global motion polish, mirrored from the settings once they load */
const ANIM_OPTS = { hitStop: 0.08, overshoot: 0.35 };
/* Hit-stop: freeze the pose for a moment when a blow lands. Done as a time remap of the whole
   animation so the studio, play mode and every export see exactly the same frames. */
const STOP_EVENTS = { impact: 1, slam: 1.6 };
function withHitStop(A) {
  const hs = ANIM_OPTS.hitStop; if (!(hs > 0) || A.loop) return A;
  const holds = A.events.filter(e => STOP_EVENTS[e.type]).map(e => ({ t: e.t, d: hs * STOP_EVENTS[e.type] * (e.amp ? clamp(e.amp / 4, 0.75, 1.5) : 1) })).sort((a, b) => a.t - b.t);
  if (!holds.length) return A;
  const back = t => { let off = 0; for (const h of holds) { const s = h.t + off; if (t < s) return t - off; if (t < s + h.d) return h.t; off += h.d; } return t - off; };
  const fwd = t => { let off = 0; for (const h of holds) if (h.t < t) off += h.d; return t + off; };
  const o = Object.assign({}, A, { dur: A.dur + holds.reduce((a, h) => a + h.d, 0), holds, timeMap: back, pose: (t, I) => A.pose(back(t), I),
    events: A.events.map(e => ({ ...e, t: fwd(e.t) })) });
  for (const k of ['airborne', 'emit', 'gather']) if (A[k]) o[k] = t => A[k](back(t));
  if (A.overlay) o.overlay = (buf, te, F, ctl) => A.overlay(buf, back(te), F, ctl);
  for (const k of ['crumbleT', 'dissolveT', 'doneT']) if (A[k] != null) o[k] = fwd(A[k]);
  return o;
}
/* every layer that turns a definition into the animation actually played */
function finalizeAnim(a) { let A = resolveAnim(a); if (typeof applyTouchUps === 'function') A = applyTouchUps(A); return withHitStop(A); }
function useAnims(type) {
  if (typeof FLIP === 'object' && FLIP && FLIP.on) return useFlipAnims();   // a sprite-sheet character plays its own frames
  ANIMS.length = 0; for (const k of Object.keys(ANIM)) delete ANIM[k];
  for (const a of ALL_ANIMS) if ((a.types === '*' || a.types.includes(type)) && !ANIM[a.id]) ANIM[a.id] = finalizeAnim(a);
  GROUPS = BODY[type].groups.map(([g, ids]) => [g, ids.filter(id => ANIM[id])]);
  if (typeof customFor === 'function') { const cs = customFor(type); if (cs.length) { for (const c of cs) ANIM[c.id] = finalizeAnim(customDef(c)); GROUPS.push(['My moves', cs.map(c => c.id)]); } }
  for (const [g, ids] of GROUPS) for (const id of ids) { ANIM[id].group = g; ANIMS.push(ANIM[id]); }
}
/* the style a feel preset picks for one move: first variant tagged with it, else the default */
function feelPick(A, feel) { const b = A.base || A; if (!b.variants) return null; return (b.variants.find(v => v.feel.includes(feel)) || b.variants[0]).id; }
function currentFeel() {
  const withV = ANIMS.filter(A => A.base); if (!withV.length) return null;
  return (FEELS.find(([f]) => withV.every(A => A.variant === feelPick(A, f))) || [null])[0];
}

/* ---------- shared helpers ---------- */
const smooth = u => u * u * (3 - 2 * u);
const wrap1 = q => ((q % 1) + 1) % 1;
const wrapA = a => ((a + 180) % 360 + 360) % 360 - 180;   // same rotation, in −180…180
/* toes (+1) or heels (−1) as a fraction of body width from the centre: a natural pivot for tipping over */
function toePx(dir) {
  const J = APP.rig && APP.rig.J; if (!J || !J.soL) return 0.5 * dir; const B = APP.S.body, cx = (B.x0 + B.x1) / 2;
  const x = dir > 0 ? Math.max(J.soL[0], J.soR[0]) : Math.min(J.soL[0], J.soR[0]);
  return (x - cx) / B.w + dir * 0.06;
}
/* alpha that flickers out between t0 and t1 (classic game death / despawn) */
function blinkOut(t, t0, t1) { if (t < t0) return 1; if (t >= t1) return 0; const u = (t - t0) / (t1 - t0); return wrap1((t - t0) / 0.17) < 0.78 - 0.56 * u ? 1 : 0; }
/* leg length relative to the sample golem, so strides and lifts fit short (chibi) and long legs alike */
function legK() {
  const J = APP.rig && APP.rig.J; if (!J || !J.soL || !J.hipL) return 1;
  const l = ((J.soL[1] - J.hipL[1]) + (J.soR[1] - J.hipR[1])) / 2;
  return clamp(l / (163 * U), 0.35, 1.5);
}

def({
  id: 'idle', name: 'Idle', key: 'I', dur: 2.6, loop: true,
  variants: [
    { id: 'breathe', name: 'Breathing', desc: 'Slow chest rise and fall. Works for almost anyone.', feel: ['standard', 'front'],
      pose(t, I) {
        const P = P0(); const ph = t / 2.6 * TAU, b = Math.sin(ph);
        P.tsy = 1 + 0.014 * b * I; P.tsx = 1 - 0.004 * b * I; P.y = 1.6 * I * (0.5 - 0.5 * b);
        P.uarmL = 2.4 * I * Math.sin(ph - 0.6); P.uarmR = -2.4 * I * Math.sin(ph - 0.6);
        P.farmL = -1.8 * I * Math.sin(ph - 1.2); P.farmR = 1.8 * I * Math.sin(ph - 1.2);
        P.head = 1.4 * I * Math.sin(ph + 0.9);
        P.glow = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(ph * 2 - 1));
        return P;
      } },
    { id: 'heavy', name: 'Heavy', desc: 'Big slow heaves, shoulders rolling. For brutes and golems.', feel: ['heavy'], dur: 3.4,
      pose(t, I) {
        const P = P0(); const ph = t / 3.4 * TAU; const b = Math.sin(ph), b2 = Math.sin(ph - 0.5);
        P.knee = 1; P.y = I * (3 + 2.6 * (0.5 - 0.5 * b)); P.tsy = 1 + 0.024 * b * I; P.tsx = 1 + 0.01 * b * I;
        P.torso = I * (3 + 1.2 * b2); P.head = I * (-2 + 2.2 * Math.sin(ph + 1.1));
        P.uarmL = I * (7 + 5 * b2); P.uarmR = -I * (7 + 5 * b2); P.farmL = -I * (10 + 3 * b); P.farmR = -I * (10 + 3 * b);
        P.fLx = -3 * I; P.fRx = 3 * I;
        P.glow = 0.7 + 0.35 * (0.5 + 0.5 * b);
        return P;
      } },
    { id: 'ready', name: 'Combat-ready', desc: 'Knees bent, guard up, bouncing on the balls of the feet.', feel: ['heroic', 'nimble', 'stealth'], dur: 1.2, handed: true,
      pose(t, I) {
        const P = P0(); const ph = t / 1.2 * TAU; const b = 0.5 - 0.5 * Math.cos(2 * ph), s = Math.sin(ph);
        P.knee = 1; P.y = I * (7 + 3 * b); P.fLx = -6 * I; P.fRx = 7 * I; P.toeL = P.toeR = 4 * I * b;
        P.torso = I * (6 + 1 * s); P.head = I * (-3 - 1.5 * b); P.tsy = 1 - 0.012 * I * b;
        P.uarmL = I * (-34 + 3 * Math.sin(2 * ph - 0.6)); P.farmL = -I * (52 + 4 * Math.sin(2 * ph - 1));
        P.uarmR = I * (14 + 3 * Math.sin(2 * ph - 0.8)); P.farmR = -I * (56 + 4 * Math.sin(2 * ph - 1.2));
        P.glow = 1 + 0.2 * b; P.wind = 0.15;
        return P;
      } },
    { id: 'relaxed', name: 'Relaxed sway', desc: 'Weight shifts from foot to foot with a lazy head tilt.', dur: 3.6,
      pose(t, I) {
        const P = P0(); const ph = t / 3.6 * TAU; const s = Math.sin(ph), s2 = Math.sin(ph - 0.7);
        P.x = 2.6 * I * s; P.pelvis = -2.8 * I * s; P.torso = 1.8 * I * s2; P.head = -2.4 * I * Math.sin(ph - 1.3);
        P.fLy = -1.6 * I * Math.max(0, s) * Math.max(0, s); P.fRy = -1.6 * I * Math.max(0, -s) * Math.max(0, -s);
        P.y = 0.8 * I * (1 - Math.abs(s)); P.tsy = 1 + 0.01 * I * Math.sin(2 * ph);
        P.uarmL = I * (2 + 3 * s2); P.uarmR = I * (-2 + 3 * s2); P.farmL = -I * 6; P.farmR = -I * 6;
        P.glow = 0.8 + 0.15 * Math.sin(2 * ph);
        return P;
      } },
    { id: 'bouncy', name: 'Bouncy', desc: 'Springy squash-and-stretch bob. Great for chibi and cute sprites.', feel: ['bouncy'], dur: 0.9,
      pose(t, I) {
        const P = P0(); const u = wrap1(t / 0.9); const c = Math.cos(TAU * u);
        P.knee = 1; P.y = I * (2.5 + 2.5 * c); P.sy = 1 - 0.035 * I * c; P.sx = 1 + 0.025 * I * c;
        P.head = I * 2.5 * Math.sin(TAU * u - 0.9); P.hsy = 1 + 0.02 * I * Math.cos(TAU * u - 1.2);
        P.uarmL = I * (5 + 5 * Math.sin(TAU * u - 1)); P.uarmR = -P.uarmL; P.farmL = -I * (8 + 4 * c); P.farmR = P.farmL;
        P.glow = 0.9 + 0.2 * (0.5 - 0.5 * c);
        return P;
      } }
  ]
});

const WALK_DUR = 1.1, WALK_STRIDE = 12;
/* foot target over a gait cycle: swing forward (lifted) then stance (planted, sliding back) */
function footCycle(q, s, lift, sw) { q = ((q % 1) + 1) % 1; if (q < sw) { const u = q / sw; return [-s + 2 * s * Ease.io(u), -lift * Math.pow(Math.sin(PI * u), 0.8)]; } const u = (q - sw) / (1 - sw); return [s - 2 * s * u, 0]; }
