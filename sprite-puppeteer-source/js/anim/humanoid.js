'use strict';
/* Humanoid moves: gait engine, walks, runs, attacks, reactions, magic, death. */
/* ---------- gait engine (humanoid walks & runs) ----------
   One parameter set describes a whole cycle using classic walk mechanics:
   contact → down → passing → up, heel strike and toe-off roll, arm counter-swing
   with forearm drag, hip drop on the swing side, head that stays level.
   Distances are in sample-golem pixels and scale with leg length (legK). */
function gaitFoot(q, g, s, lift, heel, roll) {
  q = wrap1(q); const st = g.stance, reach = g.reach ?? 1, strike = g.strike ?? 0.6;
  if (q < st) {                                   // planted: slides back at body speed
    const u = q / st, ho = g.heelAt ?? 0.7; const h = u > ho ? smooth((u - ho) / (1 - ho)) : 0;
    const k = u < 0.18 ? 1 - smooth(u / 0.18) : 0;
    return [s * reach - s * (1 + reach) * u, -heel * h, roll * h - roll * strike * k];
  }
  const u = (q - st) / (1 - st);                   // swing: lift, carry forward, reach for the next contact
  const ux = g.delay ? Math.pow(u, 1 + g.delay) : u;
  const kp = Math.log(0.5) / Math.log(g.liftPeak || 0.42);
  const y = -(lift * Math.sin(PI * Math.pow(u, kp)) + heel * (1 - smooth(Math.min(1, u / 0.3))));
  return [-s + s * (1 + reach) * Ease.io(ux), y, roll - roll * (1 + strike) * smooth(u)];
}
function gaitPose(t, I, g) {
  const P = P0(); const p = wrap1(t / g.dur); const L = legK() * I;
  const s = g.stride * L, lift = g.lift * L, heel = (g.heel ?? 3) * L, roll = (g.roll ?? 12) * I;
  const fa = gaitFoot(p, g, s, lift, heel, roll), fb = gaitFoot(p + 0.5, g, s, lift, heel, roll);
  [P.fLx, P.fLy, P.toeL] = fa; [P.fRx, P.fRy, P.toeR] = fb;
  P.knee = g.front ? 0 : 1;
  const sp = wrap1(2 * p);
  const dn = Math.cos(TAU * (sp - g.downAt));             // +1 at the "down" pose, −1 at the "up" pose
  const side = Math.sin(TAU * (p - 0.05));                 // + while the right leg swings (weight on the left)
  const bounce = g.snap ? Math.sign(dn) * Math.pow(Math.abs(dn), g.snap) : dn;
  P.y = (g.crouch || 0) * L + g.bob * L * bounce;
  P.x = -(g.sway || 0) * L * side + (g.surge || 0) * L * Math.sin(TAU * (sp - g.downAt));
  P.pelvis = (g.pelvis || 0) * I * side;
  P.torso = (g.lean || 0) * I + (g.leanBob || 0) * I * dn - (g.tilt || 0) * I * side;
  P.head = -P.torso * (g.level ?? 0.5) + (g.nod || 0) * I * Math.cos(TAU * (sp - g.downAt - 0.12)) + (g.headBase || 0) * I;
  const lag = g.armLag ?? 0.04; const ac = Math.cos(TAU * (p - lag)), fc = Math.cos(TAU * (p - lag - 0.06));
  const base = (g.armBase || 0) * I, arm = g.arm * I;
  const pc = propInfo(), kL = 1 - 0.55 * pc.L, kR = 1 - 0.55 * pc.R;   // arms carrying a weapon swing less
  if (g.front) { P.uarmL = base + arm * ac * kL; P.uarmR = -base + arm * ac * kR; }
  else { P.uarmL = base + arm * ac * kL; P.uarmR = base - arm * ac * kR; }
  const fore = (g.fore ?? 10) * I, fs = (g.foreSwing || 0) * I, fL = 1 - 0.45 * pc.L, fR = 1 - 0.45 * pc.R;
  P.farmL = -(fore + fs * Math.max(0, -fc)) * fL; P.farmR = -(fore + fs * Math.max(0, fc)) * fR;
  if (g.front) { P.farmL = -(fore + fs * (0.5 - 0.5 * fc)) * fL; P.farmR = (fore + fs * (0.5 + 0.5 * fc)) * fR; }   // mirrored: both hands pump toward the chest
  const sq = (g.squash || 0) * I; P.tsy = 1 - sq * dn; P.tsx = 1 + sq * 0.5 * dn;
  if (g.bounceS) { P.sy = 1 - g.bounceS * I * dn; P.sx = 1 + g.bounceS * 0.4 * I * dn; }
  P.glow = g.glow ?? 0.95; P.wind = g.wind ?? 0.35;
  return P;
}
/* build a looping locomotion variant from gait parameters */
function gaitVariant(id, name, desc, feel, g) {
  const st = g.stance, reach = g.reach ?? 1;
  const amp = g.stomp || (st < 0.5 ? 2 : 1);
  return { id, name, desc, feel, dur: g.dur, gait: g,
    move: I => (g.speed || (1 + reach) * g.stride / (st * g.dur)) * legK() * I,
    pose: (t, I) => gaitPose(t, I, g),
    events: [{ t: 0, type: 'step', at: 'soL', amp }, { t: g.dur / 2, type: 'step', at: 'soR', amp }] };
}
def({
  id: 'walk', name: 'Walk', key: 'W', dur: 1, loop: true,
  variants: [
    gaitVariant('standard', 'Standard', 'Heel-toe stride with counter-swinging arms. The all-rounder.', ['standard', 'nimble'],
      { dur: 1.0, stance: 0.6, stride: 17, lift: 10, liftPeak: 0.45, heel: 3, roll: 12, bob: 2.4, downAt: 0.16, lean: 3, leanBob: 0.8, arm: 13, armBase: -1, fore: 10, foreSwing: 9, pelvis: 2, sway: 1, nod: 1.2, squash: 0.01 }),
    gaitVariant('heavy', 'Heavy stomp', 'Slow, wide, rocking steps that shake the ground. For golems, ogres, armour.', ['heavy'],
      { dur: 1.45, stance: 0.66, stride: 15, lift: 9, liftPeak: 0.5, heel: 1, roll: 4, bob: 4.5, downAt: 0.1, snap: 0.6, crouch: 3, lean: 6, leanBob: 2, arm: 9, armBase: -4, fore: 14, foreSwing: 6, pelvis: 4, sway: 3, tilt: 2.5, nod: 2.4, squash: 0.03, stomp: 2.6 }),
    gaitVariant('march', 'March', 'High knees, upright chest, stiff swinging arms. Soldiers and knights.', ['heroic'],
      { dur: 0.9, stance: 0.56, stride: 15, lift: 22, liftPeak: 0.5, heel: 0, roll: 0, strike: 0, bob: 1.4, downAt: 0.1, lean: -1, level: 0.3, arm: 26, armBase: -4, fore: 4, foreSwing: 2, pelvis: 1.5, nod: 0.4, squash: 0.012, stomp: 1.3 }),
    gaitVariant('sneak', 'Sneak', 'Crouched tiptoe with long careful steps and hands ready.', ['stealth'],
      { dur: 1.6, stance: 0.7, stride: 19, lift: 9, liftPeak: 0.55, heel: 5, heelAt: 0.55, roll: 16, bob: 1.6, downAt: 0.3, crouch: 16, lean: 14, level: 0.7, arm: 5, armBase: -24, fore: 42, foreSwing: 10, pelvis: 1.5, nod: 0.5, stomp: 0.4, wind: 0.2 }),
    gaitVariant('bouncy', 'Bouncy', 'Quick springy steps with squash & stretch. Made for chibi proportions.', ['bouncy'],
      { dur: 0.72, stance: 0.52, stride: 11, lift: 11, liftPeak: 0.5, heel: 2, roll: 8, bob: 5.5, downAt: 0.06, snap: 0.7, lean: 2, arm: 22, fore: 12, foreSwing: 10, pelvis: 3, sway: 1.5, nod: 3, squash: 0.03, bounceS: 0.03 }),
    gaitVariant('front', 'Front-facing', 'Steps in place facing the camera, rocking side to side. For top-down RPG sprites.', ['front'],
      { front: true, speed: 40, dur: 0.9, stance: 0.56, stride: 3, lift: 16, liftPeak: 0.5, heel: 0, roll: 0, strike: 0, bob: 2.5, downAt: 0.1, arm: 5, armBase: 4, fore: 8, foreSwing: 6, pelvis: 5, sway: 3, tilt: 3, level: 0.6, squash: 0.02, bounceS: 0.01 })
  ]
});

def({
  id: 'hook', name: 'Strike', key: 'J', dur: 0.95, loop: false, handed: true, trailBones: ['farmL'],
  variants: [
    { id: 'hook', name: 'Cross hook', desc: 'Wind back and swing the rear fist across. Unarmed brawlers.', feel: ['standard', 'heavy'] },
    { id: 'onetwo', name: 'One-two', desc: 'Snappy lead jab, then a rear straight. Quick fighters.', feel: ['nimble', 'bouncy', 'stealth'], dur: 0.85, trailBones: ['farmR', 'farmL'],
      pose(t, I) {
        const P = P0(); P.knee = 1; const g = K(t, [[0, 0], [0.08, 1], [0.7, 1], [0.85, 0]]);
        P.y = 4 * I * g; P.fLx = -4 * I * g; P.fRx = 5 * I * g;
        P.uarmR = I * K(t, [[0, 0], [0.08, -30], [0.14, -26], [0.2, -86, 'snap'], [0.3, -32, 'out'], [0.7, -30], [0.85, 0]]);
        P.farmR = I * K(t, [[0, 0], [0.08, -80], [0.14, -84], [0.2, -4, 'snap'], [0.3, -76, 'out'], [0.7, -80], [0.85, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.08, -18], [0.34, -14], [0.44, -90, 'snap'], [0.56, -84], [0.7, -20], [0.85, 0]]);
        P.farmL = I * K(t, [[0, 0], [0.08, -86], [0.34, -90], [0.44, -6, 'snap'], [0.56, -10], [0.7, -80], [0.85, 0]]);
        P.torso = I * K(t, [[0, 0], [0.08, 4], [0.2, 8, 'snap'], [0.3, 4], [0.36, 2], [0.44, 12, 'snap'], [0.56, 10], [0.85, 0]]);
        P.x = I * K(t, [[0, 0], [0.2, 5, 'snap'], [0.3, 3], [0.44, 10, 'snap'], [0.6, 9], [0.85, 0]]);
        P.head = I * K(t, [[0, 0], [0.08, -3], [0.44, -5], [0.85, 0]]);
        P.toeL = I * K(t, [[0, 0], [0.4, 0], [0.44, 14, 'snap'], [0.6, 12], [0.85, 0]]);
        P.glow = K(t, [[0, 1], [0.2, 1.4, 'snap'], [0.3, 1.1], [0.44, 1.7, 'snap'], [0.85, 1]]);
        P.trail = (t > 0.15 && t < 0.24) || (t > 0.38 && t < 0.5) ? 1 : 0;
        return P;
      },
      events: [{ t: 0.2, type: 'impact', at: 'haR', amp: 2, n: 6, dmg: [8, 12] }, { t: 0.44, type: 'impact', at: 'haL', amp: 3, n: 9, dmg: [14, 20] }] },
    { id: 'slash', name: 'Rising slash', desc: 'Low-to-high diagonal cut with the weapon hand. Swords, axes, claws.', feel: ['heroic'], dur: 0.9, trailBones: ['farmR'],
      pose(t, I) {
        const P = P0(); P.knee = 1;
        P.uarmR = I * K(t, [[0, 0], [0.26, 38], [0.32, 42], [0.4, -150, 'snap'], [0.5, -164, 'out'], [0.9, 0]]);
        P.farmR = I * K(t, [[0, 0], [0.26, -8], [0.32, -6], [0.4, -20, 'snap'], [0.5, -10], [0.9, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.26, -24], [0.4, 26, 'snap'], [0.6, 20], [0.9, 0]]);
        P.farmL = I * K(t, [[0, 0], [0.26, -30], [0.4, -20], [0.9, 0]]);
        P.torso = I * K(t, [[0, 0], [0.26, 10], [0.32, 12], [0.4, -8, 'snap'], [0.5, -10], [0.9, 0]]);
        P.head = I * K(t, [[0, 0], [0.26, 4], [0.4, -8, 'snap'], [0.9, 0]]);
        P.y = I * K(t, [[0, 0], [0.26, 9], [0.32, 10], [0.4, -3, 'snap'], [0.5, -4], [0.9, 0]]);
        P.x = I * K(t, [[0, 0], [0.26, -3], [0.4, 10, 'snap'], [0.6, 11], [0.9, 0]]);
        P.fRx = I * K(t, [[0, 0], [0.28, 0], [0.36, 9], [0.4, 12], [0.72, 12], [0.9, 0]]);
        P.fRy = I * K(t, [[0, 0], [0.28, 0], [0.34, -8, 'out'], [0.4, 0, 'in'], [0.72, 0], [0.8, -4], [0.9, 0]]);
        P.toeL = I * K(t, [[0, 0], [0.36, 0], [0.42, 12], [0.7, 10], [0.9, 0]]);
        P.tsy = K(t, [[0, 1], [0.3, 1 - 0.03 * I], [0.42, 1 + 0.04 * I, 'snap'], [0.9, 1]]);
        P.glow = K(t, [[0, 1], [0.3, 1.3], [0.4, 1.9, 'snap'], [0.9, 1]]);
        P.trail = t > 0.33 && t < 0.5 ? 1 : 0;
        return P;
      },
      events: [{ t: 0.38, type: 'impact', at: 'haR', amp: 4, n: 12, dmg: [20, 30] }, { t: 0.4, type: 'step', at: 'soR', amp: 0.6 }] }
  ],
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.uarmL = I * K(t, [[0, 0], [0.28, 40], [0.36, 44], [0.48, -88, 'snap'], [0.58, -96, 'out'], [0.95, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.28, -45], [0.36, -50], [0.48, -8, 'snap'], [0.58, -5], [0.95, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.28, -6], [0.48, -18, 'snap'], [0.95, 0]]);
    P.farmR = I * K(t, [[0, 0], [0.48, -10], [0.95, 0]]);
    P.torso = I * K(t, [[0, 0], [0.28, -7], [0.36, -8], [0.48, 9, 'snap'], [0.58, 11], [0.95, 0]]);
    P.head = I * K(t, [[0, 0], [0.28, -4], [0.48, 6, 'snap'], [0.95, 0]]);
    P.x = I * K(t, [[0, 0], [0.28, -5], [0.36, -6], [0.48, 11, 'snap'], [0.6, 12], [0.95, 0]]);
    P.y = I * K(t, [[0, 0], [0.28, 3], [0.48, 4], [0.95, 0]]);
    P.fRx = I * K(t, [[0, 0], [0.36, 0], [0.44, 4], [0.5, 7], [0.8, 7], [0.95, 0]]);
    P.fRy = I * K(t, [[0, 0], [0.36, 0], [0.43, -7, 'out'], [0.5, 0, 'in'], [0.82, 0], [0.88, -4], [0.95, 0]]);
    P.glow = K(t, [[0, 1], [0.3, 1.2], [0.48, 1.7, 'snap'], [0.95, 1]]);
    P.trail = t > 0.38 && t < 0.62 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.48, type: 'impact', at: 'haL', amp: 3.5, n: 10, dmg: [18, 26] }]
});

def({
  id: 'hammer', name: 'Hammer fist', key: 'K', dur: 1.05, loop: false, handed: true, trailBones: ['farmR'],
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.uarmR = I * K(t, [[0, 0], [0.32, -150], [0.42, -158], [0.56, -62, 'in3'], [0.64, -56, 'out'], [1.05, 0]]);
    P.farmR = I * K(t, [[0, 0], [0.32, -35], [0.42, -40], [0.56, -12, 'in'], [0.64, -10], [1.05, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.32, 18], [0.56, 10], [1.05, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.32, -10], [1.05, 0]]);
    P.torso = I * K(t, [[0, 0], [0.32, -9], [0.42, -10], [0.56, 13, 'in3'], [0.64, 15], [1.05, 0]]);
    P.head = I * K(t, [[0, 0], [0.32, -5], [0.56, 8, 'in3'], [1.05, 0]]);
    P.x = I * K(t, [[0, 0], [0.32, -6], [0.56, 10, 'in3'], [0.64, 11], [1.05, 0]]);
    P.y = I * K(t, [[0, 0], [0.32, -4], [0.42, -5], [0.56, 6, 'in3'], [0.64, 7], [1.05, 0]]);
    P.tsy = K(t, [[0, 1], [0.32, 1 + 0.03 * I], [0.56, 1 - 0.04 * I, 'in3'], [1.05, 1]]);
    P.sx = K(t, [[0, 1], [0.56, 1 + 0.03 * I, 'in3'], [0.7, 1], [1.05, 1]]);
    P.sy = K(t, [[0, 1], [0.56, 1 - 0.03 * I, 'in3'], [0.7, 1], [1.05, 1]]);
    P.glow = K(t, [[0, 1], [0.32, 1.5], [0.56, 1.9, 'in3'], [1.05, 1]]);
    P.trail = t > 0.44 && t < 0.62 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.56, type: 'impact', at: 'haR', amp: 5, n: 16, dmg: [30, 42] }]
});

def({
  id: 'slam', name: 'Ground slam', key: 'L', dur: 1.6, loop: false, trailBones: ['farmL', 'farmR'],
  pose(t, I) {
    const P = P0();
    const tr = t > 0.45 && t < 0.6 ? Math.sin(t * 90) * 1.2 : 0;
    P.uarmL = I * K(t, [[0, 0], [0.45, 160], [0.58, 166], [0.74, 28, 'in'], [0.9, 24], [1.6, 0]]) + tr;
    P.farmL = I * K(t, [[0, 0], [0.45, 38], [0.58, 40], [0.74, -6, 'in'], [1.6, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.45, -160], [0.58, -166], [0.74, -28, 'in'], [0.9, -24], [1.6, 0]]) - tr;
    P.farmR = I * K(t, [[0, 0], [0.45, -38], [0.58, -40], [0.74, 6, 'in'], [1.6, 0]]);
    P.tsy = K(t, [[0, 1], [0.45, 1 + 0.04 * I], [0.74, 1 - 0.1 * I, 'in'], [0.9, 1 - 0.08 * I], [1.6, 1]]);
    P.y = I * K(t, [[0, 0], [0.45, -6], [0.58, -8], [0.74, 22, 'in'], [0.9, 20], [1.6, 0]]);
    P.sx = K(t, [[0, 1], [0.45, 1 - 0.03 * I], [0.74, 1 + 0.07 * I, 'in'], [0.9, 1 + 0.04 * I], [1.6, 1]]);
    P.sy = K(t, [[0, 1], [0.45, 1 + 0.04 * I], [0.74, 1 - 0.07 * I, 'in'], [0.9, 1 - 0.04 * I], [1.6, 1]]);
    P.fLx = I * K(t, [[0, 0], [0.6, 0], [0.74, -6, 'in'], [1.3, -6], [1.6, 0]]);
    P.fRx = I * K(t, [[0, 0], [0.6, 0], [0.74, 6, 'in'], [1.3, 6], [1.6, 0]]);
    P.fLy = I * K(t, [[0, 0], [0.55, 0], [0.64, -8, 'out'], [0.74, 0, 'in'], [1.6, 0]]);
    P.fRy = P.fLy;
    P.head = I * K(t, [[0, 0], [0.45, 0], [0.74, 4, 'in'], [1.6, 0]]);
    P.glow = K(t, [[0, 1], [0.45, 1.6], [0.58, 1.8], [0.74, 2.3, 'in'], [1.6, 1]]);
    P.trail = t > 0.6 && t < 0.78 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.74, type: 'slam', amp: 9, dmg: [45, 60] }]
});

def({
  id: 'jump', name: 'Jump', key: 'Space', dur: 1.15, loop: false,
  variants: [
    { id: 'standard', name: 'Standard', desc: 'Crouch, spring, arms fling out, squash on landing.', feel: ['standard', 'heroic', 'bouncy', 'front'] },
    { id: 'heavy', name: 'Heavy', desc: 'Deep wind-up, a short hop and a ground-shaking landing.', feel: ['heavy'], dur: 1.5,
      pose(t, I) {
        const P = P0(); P.knee = 1; const L = legK() * I, Hh = 46 * I;
        let y;
        if (t < 0.4) y = K(t, [[0, 0], [0.4, 22 * L]]);
        else if (t < 1.0) { const u = (t - 0.4) / 0.6; y = 22 * L * (1 - u) + 18 * L * u - Hh * 4 * u * (1 - u); }
        else y = K(t, [[1.0, 18 * L], [1.08, 30 * L, 'out'], [1.5, 0]]);
        P.y = y;
        const legShort = K(t, [[0, 0], [0.4, 22 * L], [0.46, 3], [0.7, 14 * L], [0.94, 5], [1.0, 18 * L, 'in'], [1.08, 30 * L, 'out'], [1.5, 0]]);
        const fy = Math.min(0, y - legShort); P.fLy = fy; P.fRy = fy;
        P.fLx = -5 * I * K(t, [[0, 0], [0.3, 1], [1.2, 1], [1.5, 0]]); P.fRx = -P.fLx;
        P.uarmL = I * K(t, [[0, 0], [0.4, -30], [0.5, 70, 'out'], [0.8, 50], [1.0, 20], [1.08, 34], [1.5, 0]]); P.uarmR = -P.uarmL;
        P.farmL = I * K(t, [[0, 0], [0.4, -20], [0.5, 10], [1.08, 20], [1.5, 0]]); P.farmR = -P.farmL;
        P.torso = I * K(t, [[0, 0], [0.4, 12], [0.5, -4], [1.0, 2], [1.08, 10], [1.5, 0]]);
        P.head = I * K(t, [[0, 0], [0.4, 6], [0.5, -5], [1.08, 6], [1.5, 0]]);
        P.sx = K(t, [[0, 1], [0.4, 1 + 0.06 * I], [0.47, 1 - 0.05 * I, 'out'], [0.7, 1], [0.98, 1], [1.04, 1 + 0.12 * I, 'snap'], [1.2, 1 - 0.02 * I], [1.5, 1]]);
        P.sy = K(t, [[0, 1], [0.4, 1 - 0.06 * I], [0.47, 1 + 0.06 * I, 'out'], [0.7, 1], [0.98, 1], [1.04, 1 - 0.12 * I, 'snap'], [1.2, 1 + 0.02 * I], [1.5, 1]]);
        P.glow = K(t, [[0, 1], [0.4, 1.5], [1.0, 1.6], [1.08, 2.1], [1.5, 1]]);
        return P;
      },
      events: [{ t: 0.42, type: 'launch' }, { t: 1.0, type: 'land', amp: 9 }],
      airborne: t => t > 0.44 && t < 1.0 },
    { id: 'flip', name: 'Somersault', desc: 'Springy launch into a tucked forward flip. Acrobats and ninjas.', feel: ['nimble', 'stealth'], dur: 1.15,
      pose(t, I) {
        const P = P0(); P.knee = 1; const L = legK() * I, Hh = 96 * I;
        let y;
        if (t < 0.2) y = K(t, [[0, 0], [0.2, 12 * L]]);
        else if (t < 0.86) { const u = (t - 0.2) / 0.66; y = 12 * L * (1 - u) + 12 * L * u - Hh * 4 * u * (1 - u); }
        else y = K(t, [[0.86, 12 * L], [0.92, 16 * L, 'out'], [1.15, 0]]);
        P.y = y;
        const tuck = K(t, [[0, 0], [0.26, 0], [0.36, 1, 'out'], [0.66, 1], [0.76, 0, 'in'], [1.15, 0]]);
        const legShort = K(t, [[0, 0], [0.2, 12 * L], [0.25, 3], [0.8, 3], [0.86, 12 * L, 'in'], [0.92, 16 * L], [1.15, 0]]) + 42 * L * tuck;
        const fy = Math.min(0, y - legShort); P.fLy = fy; P.fRy = fy; P.fLx = P.fRx = 10 * L * tuck;
        P.spin = K(t, [[0, 0], [0.28, 0], [0.74, 360, 'io'], [1.15, 360]]) % 360;
        P.uarmL = I * K(t, [[0, 0], [0.2, 30], [0.28, -60, 'out'], [0.36, -30], [0.66, -30], [0.78, 40], [0.9, 20], [1.15, 0]]);
        P.uarmR = I * K(t, [[0, 0], [0.2, -30], [0.28, -120, 'out'], [0.36, 30], [0.66, 30], [0.78, -40], [0.9, -20], [1.15, 0]]);
        P.farmL = I * K(t, [[0, 0], [0.36, -70], [0.66, -70], [0.8, -10], [1.15, 0]]); P.farmR = I * K(t, [[0, 0], [0.36, 70], [0.66, 70], [0.8, 10], [1.15, 0]]);
        P.head = I * K(t, [[0, 0], [0.2, 4], [0.36, 10], [0.66, 10], [0.8, -4], [1.15, 0]]);
        P.sx = K(t, [[0, 1], [0.2, 1 + 0.05 * I], [0.26, 1 - 0.06 * I, 'out'], [0.4, 1], [0.84, 1], [0.88, 1 + 0.08 * I, 'snap'], [1.0, 1], [1.15, 1]]);
        P.sy = K(t, [[0, 1], [0.2, 1 - 0.05 * I], [0.26, 1 + 0.07 * I, 'out'], [0.4, 1], [0.84, 1], [0.88, 1 - 0.08 * I, 'snap'], [1.0, 1], [1.15, 1]]);
        P.glow = K(t, [[0, 1], [0.3, 1.4], [0.86, 1.5], [1.15, 1]]); P.wind = K(t, [[0, 0], [0.3, 0.8], [0.8, 0.8], [1.15, 0]]);
        return P;
      },
      events: [{ t: 0.21, type: 'launch' }, { t: 0.86, type: 'land', amp: 3 }],
      airborne: t => t > 0.22 && t < 0.86 }
  ],
  pose(t, I) {
    const P = P0(); P.knee = 1; const Hh = 70 * I;
    let y;
    if (t < 0.2) y = K(t, [[0, 0], [0.2, 14 * I]]);
    else if (t < 0.82) { const u = (t - 0.2) / 0.62; y = 14 * I * (1 - u) + 12 * I * u - Hh * 4 * u * (1 - u); }
    else y = K(t, [[0.82, 12 * I], [1.15, 0]]);
    P.y = y;
    const legShort = K(t, [[0, 0], [0.2, 14 * I], [0.26, 4], [0.5, 18 * I], [0.76, 4], [0.82, 12 * I, 'in'], [1.15, 0]]);
    const fy = Math.min(0, y - legShort);
    P.fLy = fy; P.fRy = fy;
    P.fLx = K(t, [[0, 0], [0.3, 0], [0.5, -4 * I], [0.8, 0]]); P.fRx = -P.fLx;
    P.sx = K(t, [[0, 1], [0.2, 1 + 0.06 * I], [0.27, 1 - 0.07 * I, 'out'], [0.45, 1], [0.8, 1], [0.84, 1 + 0.1 * I, 'snap'], [0.97, 1 - 0.03 * I], [1.15, 1]]);
    P.sy = K(t, [[0, 1], [0.2, 1 - 0.06 * I], [0.27, 1 + 0.08 * I, 'out'], [0.45, 1], [0.8, 1], [0.84, 1 - 0.1 * I, 'snap'], [0.97, 1 + 0.02 * I], [1.15, 1]]);
    P.uarmL = I * K(t, [[0, 0], [0.2, 22], [0.3, 75, 'out'], [0.5, 60], [0.78, 30], [0.86, 8], [1.15, 0]]);
    P.uarmR = -P.uarmL;
    P.farmL = I * K(t, [[0, 0], [0.3, 20], [0.78, 5], [1.15, 0]]); P.farmR = -P.farmL;
    P.tsy = K(t, [[0, 1], [0.2, 1 - 0.03 * I], [0.3, 1 + 0.03 * I], [0.82, 1 - 0.05 * I], [1.15, 1]]);
    P.head = I * K(t, [[0, 0], [0.2, 3], [0.35, -3], [0.84, 4], [1.15, 0]]);
    P.glow = K(t, [[0, 1], [0.3, 1.3], [0.82, 1.6], [1.15, 1]]);
    return P;
  },
  events: [{ t: 0.22, type: 'launch' }, { t: 0.82, type: 'land', amp: 5 }],
  airborne: t => t > 0.23 && t < 0.82
});

def({
  id: 'block', name: 'Block', key: 'S', dur: 1.6, loop: true, handed: true,
  variants: [
    { id: 'shield', name: 'Shield up', desc: 'Off-hand comes forward to take the hit, weapon pulled back.', feel: ['standard', 'heroic'] },
    { id: 'parry', name: 'Weapon parry', desc: 'Weapon held across the body at an angle, ready to deflect.', feel: ['nimble', 'stealth'],
      pose(t, I) {
        const P = P0(); P.knee = 1;
        const k = t < 0.16 ? Ease.out(t / 0.16) : t > 1.38 ? 1 - Ease.io((t - 1.38) / 0.22) : 1;
        const tr = (t > 0.16 && t < 1.38) ? Math.sin((t - 0.18) / 0.29 * TAU) : 0;
        P.uarmR = I * -58 * k + tr; P.farmR = I * -100 * k;
        P.uarmL = I * 26 * k; P.farmL = I * -30 * k;
        P.y = 8 * I * k + tr * 0.6; P.torso = 3 * I * k; P.head = 2 * k; P.tsy = 1 - 0.03 * I * k;
        P.fLx = -6 * I * k; P.fRx = 6 * I * k;
        P.glow = 1 + 0.7 * k + 0.12 * tr;
        return P;
      } },
    { id: 'brace', name: 'Arms crossed', desc: 'Both forearms cross in front of the face. Unarmed and big-bodied fighters.', feel: ['heavy', 'bouncy', 'front'], handed: false,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        const k = t < 0.2 ? Ease.out(t / 0.2) : t > 1.38 ? 1 - Ease.io((t - 1.38) / 0.22) : 1;
        const tr = (t > 0.2 && t < 1.38) ? Math.sin((t - 0.22) / 0.29 * TAU) : 0;
        P.uarmL = I * -34 * k + tr * 0.8; P.farmL = I * -112 * k; P.uarmR = I * 34 * k - tr * 0.8; P.farmR = I * 112 * k;
        P.y = 10 * I * k + tr * 0.6; P.tsy = 1 - 0.05 * I * k; P.hsy = 1 - 0.02 * k; P.head = 5 * k; P.torso = 2 * I * k;
        P.fLx = -6 * I * k; P.fRx = 6 * I * k;
        P.glow = 1 + 0.6 * k + 0.12 * tr;
        return P;
      } }
  ],
  pose(t, I) {
    // off arm (shield side) comes up in front, main arm pulls back ready
    const P = P0();
    const k = t < 0.2 ? Ease.out(t / 0.2) : t > 1.38 ? 1 - Ease.io((t - 1.38) / 0.22) : 1;
    const tr = (t > 0.2 && t < 1.38) ? Math.sin((t - 0.22) / 0.29 * TAU) : 0;
    P.uarmL = I * -62 * k + tr * 0.8; P.farmL = I * -58 * k;
    P.uarmR = I * 18 * k; P.farmR = I * -48 * k;
    P.y = 7 * I * k + tr * 0.6; P.tsy = 1 - 0.04 * I * k; P.hsy = 1 - 0.02 * k;
    P.torso = 4 * I * k; P.head = 3 * k;
    P.fLx = -4 * I * k; P.fRx = 5 * I * k;
    P.glow = 1 + 0.6 * k + 0.12 * tr;
    return P;
  }
});

def({
  id: 'roar', name: 'Roar', key: 'R', dur: 1.9, loop: false,
  pose(t, I) {
    const P = P0();
    const tr = t > 0.5 && t < 1.4 ? Math.sin(t * 70) : 0;
    P.uarmL = I * K(t, [[0, 0], [0.35, -18], [0.5, 105, 'snap'], [1.4, 100], [1.9, 0]]) + tr;
    P.farmL = I * K(t, [[0, 0], [0.35, -55], [0.5, 18, 'snap'], [1.4, 15], [1.9, 0]]);
    P.uarmR = -P.uarmL; P.farmR = -P.farmL;
    P.y = I * K(t, [[0, 0], [0.35, 8], [0.5, -4, 'snap'], [1.4, -3], [1.9, 0]]) + tr * 0.5;
    P.tsy = K(t, [[0, 1], [0.35, 1 - 0.05 * I], [0.5, 1 + 0.05 * I, 'snap'], [1.4, 1 + 0.045 * I], [1.9, 1]]);
    P.tsx = K(t, [[0, 1], [0.5, 1 + 0.03 * I, 'snap'], [1.4, 1 + 0.03 * I], [1.9, 1]]);
    P.hsy = K(t, [[0, 1], [0.35, 0.93], [0.5, 1.02, 'snap'], [1.4, 1.02], [1.9, 1]]);
    P.head = tr * 1.5;
    P.sx = K(t, [[0, 1], [0.5, 1 + 0.02 * I, 'snap'], [1.4, 1 + 0.02 * I], [1.9, 1]]);
    P.glow = K(t, [[0, 1], [0.35, 1.4], [0.5, 2.3, 'snap'], [1.4, 2.1], [1.9, 1]]);
    return P;
  },
  events: [{ t: 0.44, type: 'roar' }],
  emit: t => (t > 0.45 && t < 1.35) ? 70 : 0
});

def({
  id: 'hurt', name: 'Take hit', key: 'H', dur: 0.6, loop: false,
  variants: [
    { id: 'standard', name: 'Recoil', desc: 'Sharp snap back with a white flash.', feel: ['standard', 'heroic', 'bouncy', 'front'] },
    { id: 'stagger', name: 'Stagger', desc: 'Heavy body rocks back, stumbles a step and recovers.', feel: ['heavy'], dur: 0.95,
      pose(t, I) {
        const P = P0(); P.knee = 1; const tr = t > 0.04 && t < 0.3 ? Math.sin(t * 95) * (0.3 - t) * 4 : 0;
        P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.1, 0.7], [0.22, 0]]);
        P.x = I * K(t, [[0, 0], [0.08, -6, 'snap'], [0.3, -10], [0.55, -7], [0.95, 0]]) + tr;
        P.torso = I * K(t, [[0, 0], [0.08, -9, 'snap'], [0.28, -5], [0.45, 5], [0.62, -2], [0.95, 0]]);
        P.head = I * K(t, [[0, 0], [0.08, -12, 'snap'], [0.3, -3], [0.5, 6], [0.95, 0]]);
        P.y = I * K(t, [[0, 0], [0.08, 2], [0.3, 6], [0.55, 4], [0.95, 0]]);
        P.fRx = I * K(t, [[0, 0], [0.14, 0], [0.26, -10], [0.72, -10], [0.95, 0]]);
        P.fRy = I * K(t, [[0, 0], [0.14, 0], [0.2, -8, 'out'], [0.26, 0, 'in'], [0.72, 0], [0.8, -4], [0.95, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.08, 22, 'snap'], [0.3, 10], [0.5, -4], [0.95, 0]]); P.uarmR = I * K(t, [[0, 0], [0.08, 16, 'snap'], [0.35, 4], [0.95, 0]]);
        P.farmL = I * K(t, [[0, 0], [0.1, -14], [0.95, 0]]); P.farmR = I * K(t, [[0, 0], [0.1, -10], [0.95, 0]]);
        P.tsy = K(t, [[0, 1], [0.08, 1 - 0.03 * I], [0.3, 1], [0.95, 1]]);
        P.glow = K(t, [[0, 1], [0.05, 1.8], [0.95, 1]]);
        return P;
      },
      events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 0.26, type: 'step', at: 'soR', amp: 1.6 }] },
    { id: 'flinch', name: 'Flinch', desc: 'Quick light twitch that barely breaks stance. Good for combos.', feel: ['nimble', 'stealth'], dur: 0.42,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        P.flash = K(t, [[0, 0], [0.02, 0.9, 'lin'], [0.12, 0]]);
        P.x = I * K(t, [[0, 0], [0.05, -5, 'snap'], [0.42, 0]]);
        P.torso = I * K(t, [[0, 0], [0.05, -6, 'snap'], [0.2, -2], [0.42, 0]]);
        P.head = I * K(t, [[0, 0], [0.05, -10, 'snap'], [0.18, 2], [0.42, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.06, -14], [0.42, 0]]); P.farmL = I * K(t, [[0, 0], [0.06, -30], [0.42, 0]]);
        P.uarmR = I * K(t, [[0, 0], [0.06, 8], [0.42, 0]]); P.y = I * K(t, [[0, 0], [0.06, 3], [0.42, 0]]);
        P.glow = K(t, [[0, 1], [0.04, 1.6], [0.42, 1]]);
        return P;
      },
      events: [{ t: 0.02, type: 'hit', amp: 2.5 }] }
  ],
  pose(t, I) {
    const P = P0();
    P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.1, 0.85], [0.24, 0]]);
    P.x = I * K(t, [[0, 0], [0.08, -12, 'snap'], [0.6, 0]]);
    P.torso = I * K(t, [[0, 0], [0.08, -11, 'snap'], [0.25, -8], [0.6, 0]]);
    P.head = I * K(t, [[0, 0], [0.08, -14, 'snap'], [0.3, -4], [0.6, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.08, 16, 'snap'], [0.6, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.08, 10, 'snap'], [0.6, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.1, -12], [0.6, 0]]); P.farmR = I * K(t, [[0, 0], [0.1, 12], [0.6, 0]]);
    P.y = I * K(t, [[0, 0], [0.08, -3], [0.25, 3], [0.6, 0]]);
    P.sx = K(t, [[0, 1], [0.08, 1 - 0.04 * I], [0.3, 1], [0.6, 1]]); P.sy = K(t, [[0, 1], [0.08, 1 + 0.03 * I], [0.3, 1], [0.6, 1]]);
    P.glow = K(t, [[0, 1], [0.05, 1.8], [0.6, 1]]);
    return P;
  },
  events: [{ t: 0.02, type: 'hit', amp: 4 }]
});

def({
  id: 'turn', name: 'Turn', key: 'T', dur: 0.45, loop: false,
  pose(t, I) {
    const P = P0(); const u = clamp(t / 0.45, 0, 1);
    P.turn = Math.cos(PI * Ease.io(u));
    P.y = -5 * I * Math.sin(PI * u) + 3 * I * Math.sin(PI * clamp(u * 3 - 2, 0, 1));
    P.sy = 1 - 0.035 * I * Math.sin(PI * u);
    P.uarmL = 10 * I * Math.sin(PI * u); P.uarmR = -P.uarmL;
    return P;
  },
  events: [{ t: 0.45, type: 'step', at: 'soL', amp: 1.2 }]
});

def({
  id: 'death', name: 'Death', key: 'X', dur: 3.4, loop: false, crumbleT: 1.0, special: 'crumble',
  variants: [
    { id: 'crumble', name: 'Crumble', desc: 'Breaks apart into chunks of itself. Golems, statues, undead.', feel: ['standard', 'heavy'] },
    { id: 'topple', name: 'Fall back', desc: 'Knocked flat on its back, a beat of stillness, then blinks away. Classic game death.', feel: ['heroic', 'bouncy', 'front'], dur: 2.7, special: null,
      pose(t, I) {
        const P = P0(); P.rotGround = 1;
        P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]);
        P.rot = K(t, [[0, 0], [0.1, 6, 'snap'], [0.35, 10], [0.7, 86, 'in'], [0.78, 79, 'out'], [0.86, 86, 'in'], [3.0, 86]]);
        P.torso = I * K(t, [[0, 0], [0.1, -12, 'snap'], [0.4, -8], [0.7, -2], [3.0, -2]]);
        P.head = I * K(t, [[0, 0], [0.1, -16, 'snap'], [0.7, 6], [0.8, 12], [0.9, 4], [3.0, 4]]);
        P.uarmL = I * K(t, [[0, 0], [0.1, 30, 'snap'], [0.6, 40], [0.7, 4], [0.8, 14], [0.9, 6], [3.0, 6]]);
        P.uarmR = I * K(t, [[0, 0], [0.1, -25, 'snap'], [0.6, -38], [0.7, -12], [0.8, -24], [0.9, -14], [3.0, -14]]);
        P.farmL = I * K(t, [[0, 0], [0.7, -6], [3.0, -6]]); P.farmR = I * K(t, [[0, 0], [0.7, -10], [3.0, -10]]);
        P.fLy = I * K(t, [[0, 0], [0.62, 0], [0.72, -14, 'out'], [0.86, 0, 'in']]); P.fRy = I * K(t, [[0, 0], [0.66, 0], [0.76, -10, 'out'], [0.9, 0, 'in']]);
        P.glow = K(t, [[0, 1.5], [0.7, 0.6], [1.6, 0.3]]);
        P.alpha = blinkOut(t, 1.7, 2.6);
        return P;
      },
      events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 0.7, type: 'thud', amp: 7 }, { t: 1.7, type: 'blink' }] },
    { id: 'collapse', name: 'Collapse', desc: 'Knees sag, it tips forward onto its face, then fades. Somber, human deaths.', feel: ['nimble', 'stealth'], dur: 2.95, special: null,
      pose(t, I) {
        const P = P0(); P.knee = 1; P.rotPx = toePx(1); P.rotShift = 0.2; P.rotGround = 1; const L = legK() * I;
        P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]);
        P.y = K(t, [[0, 0], [0.12, 2 * L], [0.7, 18 * L, 'io'], [1.15, 6 * L], [3.2, 6 * L]]);
        P.toeL = P.toeR = I * K(t, [[0, 0], [0.5, 0], [0.8, 14], [1.15, 0]]);
        P.torso = I * K(t, [[0, 0], [0.1, -10, 'snap'], [0.3, -3], [0.7, 14, 'io'], [1.15, 8], [3.2, 8]]);
        P.head = I * K(t, [[0, 0], [0.1, -14, 'snap'], [0.4, 8], [0.8, 16], [1.2, 6], [3.2, 6]]);
        P.rot = K(t, [[0, 0], [0.72, 0], [1.15, -84, 'in'], [1.23, -77, 'out'], [1.31, -84, 'in'], [3.2, -84]]);
        P.uarmL = I * K(t, [[0, 0], [0.1, 20, 'snap'], [0.7, -6], [1.05, -30], [1.2, -14], [3.2, -14]]);
        P.uarmR = I * K(t, [[0, 0], [0.1, 12, 'snap'], [0.7, -4], [1.05, -26], [1.2, -10], [3.2, -10]]);
        P.farmL = I * K(t, [[0, 0], [0.7, -8], [3.2, -8]]); P.farmR = I * K(t, [[0, 0], [0.7, -6], [3.2, -6]]);
        P.glow = K(t, [[0, 1.5], [0.8, 0.8], [1.6, 0.3]]);
        P.alpha = blinkOut(t, 2.0, 2.9);
        return P;
      },
      events: [{ t: 0.02, type: 'hit', amp: 4 }, { t: 1.15, type: 'thud', amp: 6 }, { t: 2.0, type: 'blink' }] }
  ],
  pose(t, I) {
    const P = P0();
    P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]);
    P.x = I * K(t, [[0, 0], [0.12, -14, 'snap'], [0.5, -10], [1.0, -8]]);
    P.torso = I * K(t, [[0, 0], [0.12, -12, 'snap'], [0.5, -6], [1.0, 10, 'in']]);
    P.head = I * K(t, [[0, 0], [0.12, -16, 'snap'], [0.5, -6], [1.0, 18, 'in']]);
    P.y = I * K(t, [[0, 0], [0.5, 2], [1.0, 28, 'in']]);
    P.tsy = K(t, [[0, 1], [0.5, 1], [1.0, 1 - 0.1 * I, 'in']]);
    P.uarmL = I * K(t, [[0, 0], [0.12, 18], [0.5, 10], [1.0, 6]]); P.uarmR = I * K(t, [[0, 0], [0.12, 6], [0.5, -4], [1.0, -6]]);
    P.farmL = I * K(t, [[0, 0], [0.5, -8], [1.0, 4]]); P.farmR = I * K(t, [[0, 0], [0.5, 8], [1.0, -4]]);
    const fl = (Math.sin(t * 53) * Math.sin(t * 31 + 1) > -0.1) ? 1 : 0.35;
    P.glow = t < 0.5 ? 1.5 : K(t, [[0.5, 1.4], [1.0, 0.1]]) * fl;
    P.alpha = t < 1.0 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 1.0, type: 'crumble', amp: 8 }]
});

def({
  id: 'assemble', name: 'Spawn', key: 'A', dur: 2.3, loop: false, doneT: 1.75, special: 'assemble',
  variants: [
    { id: 'rebuild', name: 'Rebuild', desc: 'Pieces fly in and snap together. Golems and constructs.', feel: ['standard', 'heavy'] },
    { id: 'beam', name: 'Beam in', desc: 'A thin column of light widens into the character.', feel: ['heroic', 'nimble', 'stealth', 'front'], dur: 1.3, special: null,
      pose(t, I) {
        const P = P0();
        P.sx = K(t, [[0, 0.03], [0.3, 0.03], [0.52, 1.12, 'out'], [0.66, 0.95], [0.86, 1], [1.3, 1]]);
        P.sy = K(t, [[0, 2.0], [0.3, 1.8], [0.52, 0.9, 'out'], [0.66, 1.05], [0.86, 1], [1.3, 1]]);
        P.flash = K(t, [[0, 1], [0.5, 1], [0.8, 0]]); P.alpha = t < 0.08 ? 0 : 1;
        P.glow = K(t, [[0, 2.2], [0.8, 1.8], [1.3, 1]]);
        return P;
      },
      events: [{ t: 0.08, type: 'blink' }, { t: 0.52, type: 'assembled', amp: 2 }] },
    { id: 'drop', name: 'Drop in', desc: 'Falls from above and lands with a squash. Playful and punchy.', feel: ['bouncy'], dur: 1.2, special: null,
      pose(t, I) {
        const P = P0(); P.knee = 1; const L = legK() * I;
        const y = K(t, [[0, -160 * L], [0.36, 0, 'in'], [0.44, 16 * L, 'out'], [0.62, -6 * L], [0.78, 2 * L], [1.2, 0]]);
        P.y = y; const legShort = K(t, [[0, 0], [0.34, 0], [0.44, 16 * L], [0.62, 0], [0.78, 2 * L], [1.2, 0]]); P.fLy = P.fRy = Math.min(0, y - legShort);
        P.sx = K(t, [[0, 0.9], [0.34, 0.9], [0.4, 1.14, 'snap'], [0.56, 0.95], [0.72, 1.02], [1.2, 1]]);
        P.sy = K(t, [[0, 1.12], [0.34, 1.12], [0.4, 0.86, 'snap'], [0.56, 1.06], [0.72, 0.98], [1.2, 1]]);
        P.uarmL = I * K(t, [[0, 60], [0.34, 70], [0.44, 20], [0.62, 40], [1.2, 0]]); P.uarmR = -P.uarmL;
        P.alpha = t < 0.02 ? 0 : 1; P.glow = K(t, [[0, 1.2], [0.4, 2], [1.2, 1]]);
        return P;
      },
      events: [{ t: 0.36, type: 'land', amp: 6 }] }
  ],
  pose(t, I) {
    const P = P0();
    P.alpha = t < 1.75 ? 0 : 1;
    P.glow = K(t, [[0, 0], [1.74, 0.3], [1.76, 2.4, 'lin'], [2.3, 1]]);
    P.y = t < 1.75 ? 0 : I * K(t, [[1.75, 4], [1.9, -2], [2.3, 0]]);
    P.sy = t < 1.75 ? 1 : K(t, [[1.75, 1 - 0.04 * I], [1.9, 1 + 0.02 * I], [2.3, 1]]);
    return P;
  },
  events: [{ t: 1.75, type: 'assembled', amp: 6 }]
});

/* ---------- movement ---------- */
def({
  id: 'run', name: 'Run', key: 'Shift', dur: 0.62, loop: true,
  variants: [
    gaitVariant('sprint', 'Sprint', 'Forward lean, pumping bent arms, heels kicking up behind.', ['standard', 'heroic'],
      { dur: 0.62, stance: 0.36, reach: 0.6, stride: 25, lift: 24, liftPeak: 0.36, delay: 0.25, heel: 2, roll: 16, bob: 4.5, downAt: 0.36, lean: 12, leanBob: 2, level: 0.5, arm: 30, armBase: -8, fore: 70, foreSwing: 22, pelvis: 2, squash: 0.02, wind: 1, glow: 1.1 }),
    gaitVariant('charge', 'Heavy charge', 'Lumbering, ground-pounding rush with arms low and wide.', ['heavy'],
      { dur: 0.8, stance: 0.44, reach: 0.7, stride: 21, lift: 14, liftPeak: 0.45, heel: 1, roll: 6, bob: 6.5, downAt: 0.44, snap: 0.7, lean: 16, leanBob: 3, level: 0.6, arm: 16, armBase: -14, fore: 30, foreSwing: 10, pelvis: 4, sway: 2, tilt: 3, squash: 0.04, stomp: 3.2, wind: 1, glow: 1.15 }),
    gaitVariant('ninja', 'Ninja dash', 'Low and fast, torso pitched forward, arms streaming behind.', ['nimble', 'stealth'],
      { dur: 0.5, stance: 0.34, reach: 0.5, stride: 28, lift: 18, liftPeak: 0.35, delay: 0.3, heel: 2, roll: 18, bob: 2.6, downAt: 0.34, crouch: 9, lean: 22, leanBob: 1.5, level: 0.8, arm: 6, armBase: 40, fore: 14, pelvis: 1.5, wind: 1.4, glow: 1.1 }),
    gaitVariant('bouncy', 'Bouncy dash', 'Quick little steps with a big bounce and flapping arms.', ['bouncy'],
      { dur: 0.46, stance: 0.4, reach: 0.7, stride: 15, lift: 15, liftPeak: 0.42, heel: 1, roll: 10, bob: 6.5, downAt: 0.4, snap: 0.7, lean: 8, level: 0.6, arm: 34, armBase: -6, fore: 50, foreSwing: 20, nod: 3.5, squash: 0.05, bounceS: 0.035, wind: 1, glow: 1.1 }),
    gaitVariant('front', 'Front-facing', 'Fast in-place run facing the camera for top-down sprites.', ['front'],
      { front: true, speed: 95, dur: 0.56, stance: 0.42, stride: 4, lift: 22, liftPeak: 0.45, heel: 0, roll: 0, strike: 0, bob: 5, downAt: 0.42, arm: 12, armBase: 8, fore: 50, foreSwing: 14, pelvis: 6, sway: 3, tilt: 4, level: 0.6, squash: 0.03, bounceS: 0.015, wind: 0.8, glow: 1.1 })
  ]
});
def({
  id: 'dodge', name: 'Dodge back', key: 'Q', dur: 0.62, loop: false, rootX: -30,
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.x = K(t, [[0, 0], [0.08, 2], [0.3, -30, 'out'], [0.62, -30]]);
    P.y = I * K(t, [[0, 0], [0.08, 6], [0.19, -14, 'out'], [0.3, 4, 'in'], [0.42, 1], [0.62, 0]]);
    const legShort = I * K(t, [[0, 0], [0.08, 6], [0.14, 2], [0.2, 9], [0.3, 4], [0.42, 1], [0.62, 0]]);
    const fy = Math.min(0, P.y - legShort); P.fLy = fy; P.fRy = fy;
    const fx = K(t, [[0, 0], [0.1, 0], [0.3, -30, 'out'], [0.62, -30]]); P.fLx = fx; P.fRx = fx;
    P.torso = I * K(t, [[0, 0], [0.08, 6], [0.2, -4], [0.32, 8], [0.62, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.2, -25], [0.62, 0]]); P.uarmR = I * K(t, [[0, 0], [0.2, -25], [0.62, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.2, -30], [0.62, 0]]); P.farmR = P.farmL;
    P.wind = K(t, [[0, 0], [0.1, 0], [0.2, -0.9], [0.32, -0.3], [0.62, 0]]);
    P.sx = K(t, [[0, 1], [0.08, 1.04], [0.19, 0.96], [0.31, 1.06, 'snap'], [0.45, 1], [0.62, 1]]);
    P.sy = K(t, [[0, 1], [0.08, 0.96], [0.19, 1.05], [0.31, 0.94, 'snap'], [0.45, 1], [0.62, 1]]);
    return P;
  },
  events: [{ t: 0.1, type: 'launch' }, { t: 0.3, type: 'land', amp: 2 }]
});
def({
  id: 'hover', name: 'Hover', key: 'N', dur: 2, loop: true,
  pose(t, I) {
    const P = P0(); P.knee = 1; const ph = t / 2 * TAU;
    P.y = -22 * I + 5 * I * Math.sin(ph);
    P.fLy = P.y + 2 * Math.sin(ph - 0.9); P.fRy = P.y + 2 * Math.sin(ph - 1.3);
    P.fLx = -2 + 2 * Math.sin(ph - 0.9); P.fRx = 2 + 2 * Math.sin(ph - 1.3);
    P.uarmL = 12 * I + 4 * Math.sin(ph - 0.5); P.uarmR = -P.uarmL;
    P.farmL = -6 * I + 3 * Math.sin(ph - 1); P.farmR = -P.farmL;
    P.torso = 1.5 * I * Math.sin(ph); P.head = -1 * Math.sin(ph + 0.6);
    P.glow = 1.2 + 0.3 * Math.sin(ph * 2); P.wind = 0.25 + 0.15 * Math.sin(ph);
    return P;
  },
  emit: () => 22
});

/* ---------- combat ---------- */
def({
  id: 'cleave', name: 'Overhead cleave', key: 'U', dur: 1.05, loop: false, handed: true, trailBones: ['farmL', 'farmR'],
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.uarmL = I * K(t, [[0, 0], [0.34, 150], [0.44, 158], [0.58, -72, 'in3'], [0.66, -66, 'out'], [1.05, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.34, 165], [0.44, 172], [0.58, -60, 'in3'], [0.66, -55, 'out'], [1.05, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.34, -35], [0.44, -40], [0.58, -10, 'in3'], [1.05, 0]]);
    P.farmR = I * K(t, [[0, 0], [0.34, -35], [0.44, -40], [0.58, -10, 'in3'], [1.05, 0]]);
    P.torso = I * K(t, [[0, 0], [0.34, -10], [0.44, -12], [0.58, 16, 'in3'], [0.66, 18], [1.05, 0]]);
    P.head = I * K(t, [[0, 0], [0.34, -6], [0.58, 8, 'in3'], [1.05, 0]]);
    P.x = I * K(t, [[0, 0], [0.34, -6], [0.58, 14, 'in3'], [0.66, 15], [1.05, 0]]);
    P.y = I * K(t, [[0, 0], [0.34, -5], [0.44, -6], [0.58, 8, 'in3'], [0.66, 9], [1.05, 0]]);
    P.tsy = K(t, [[0, 1], [0.34, 1 + 0.04 * I], [0.58, 1 - 0.07 * I, 'in3'], [1.05, 1]]);
    P.sx = K(t, [[0, 1], [0.58, 1 + 0.04 * I, 'in3'], [0.72, 1], [1.05, 1]]); P.sy = K(t, [[0, 1], [0.58, 1 - 0.04 * I, 'in3'], [0.72, 1], [1.05, 1]]);
    P.fRx = I * K(t, [[0, 0], [0.44, 0], [0.52, 8], [0.58, 12], [0.9, 12], [1.05, 0]]);
    P.fRy = I * K(t, [[0, 0], [0.44, 0], [0.51, -8, 'out'], [0.58, 0, 'in'], [0.9, 0], [0.97, -4], [1.05, 0]]);
    P.glow = K(t, [[0, 1], [0.34, 1.4], [0.58, 2.0, 'in3'], [1.05, 1]]);
    P.trail = t > 0.46 && t < 0.64 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.58, type: 'impact', at: 'haR', amp: 6, n: 18, dmg: [40, 55] }, { t: 0.58, type: 'step', at: 'soR', amp: 0.5 }]
});
def({
  id: 'thrust', name: 'Thrust', key: 'O', dur: 0.8, loop: false, handed: true, trailBones: ['farmR'],
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.uarmR = I * K(t, [[0, 0], [0.26, 28], [0.34, 30], [0.44, -86, 'snap'], [0.56, -88], [0.8, 0]]);
    P.farmR = I * K(t, [[0, 0], [0.26, -70], [0.34, -75], [0.44, -2, 'snap'], [0.56, 0], [0.8, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.26, -10], [0.44, 22, 'snap'], [0.8, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.44, -15], [0.8, 0]]);
    P.torso = I * K(t, [[0, 0], [0.26, -6], [0.44, 10, 'snap'], [0.56, 11], [0.8, 0]]);
    P.head = I * K(t, [[0, 0], [0.26, -3], [0.44, 5, 'snap'], [0.8, 0]]);
    P.x = I * K(t, [[0, 0], [0.26, -6], [0.44, 18, 'snap'], [0.6, 18], [0.8, 0]]);
    P.y = I * K(t, [[0, 0], [0.26, 2], [0.44, 5], [0.8, 0]]);
    P.fRx = I * K(t, [[0, 0], [0.3, 0], [0.4, 10], [0.44, 14], [0.66, 14], [0.8, 0]]);
    P.fRy = I * K(t, [[0, 0], [0.3, 0], [0.38, -8, 'out'], [0.44, 0, 'in'], [0.66, 0], [0.72, -4], [0.8, 0]]);
    P.glow = K(t, [[0, 1], [0.3, 1.2], [0.44, 1.6, 'snap'], [0.8, 1]]);
    P.trail = t > 0.36 && t < 0.5 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.44, type: 'impact', at: 'haR', amp: 3, n: 8, dmg: [22, 30] }]
});
/* ---------- kicks: the foot is aimed in leg-lengths from the hip, so every rig reaches full extension ---------- */
function legGeo(sd) {
  const J = APP.rig.J, h = J['hip' + sd], k = J['kn' + sd], a = J['an' + sd];
  return { h, a, len: Math.hypot(k[0] - h[0], k[1] - h[1]) + Math.hypot(a[0] - k[0], a[1] - k[1]) };
}
/* foot offset (golem px) that puts the ankle at hip + (rx, ry) leg lengths; keys are [t, rx, ry, ease] with 'rest' allowed */
function reachTrack(P, sd, t, keys) {
  const g = legGeo(sd); const rest = [(g.a[0] - g.h[0]) / g.len, (g.a[1] - g.h[1]) / g.len];
  const kx = keys.map(k => [k[0], k[1] === 'rest' ? rest[0] : k[1], k[3]]), ky = keys.map(k => [k[0], k[2] === 'rest' ? rest[1] : k[2], k[3]]);
  const rx = K(t, kx), ry = K(t, ky);
  const hx = g.h[0] + P.x * U, hy = g.h[1] + P.y * U;
  return [(hx + rx * g.len - g.a[0]) / U, (hy + ry * g.len - g.a[1]) / U];
}
def({
  id: 'kick', name: 'Kick', key: 'Y', dur: 0.85, loop: false, trailBones: ['shinR', 'footR'],
  variants: [
    { id: 'snap', name: 'Snap kick', desc: 'Knee chambers up, the leg snaps out straight, then pulls back and plants. Side-view fighters.', feel: ['standard', 'nimble', 'stealth'], dur: 0.85,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        P.x = I * K(t, [[0, 0], [0.16, -4], [0.34, -6], [0.6, -4], [0.85, 0]]); P.y = I * K(t, [[0, 0], [0.16, 4], [0.34, 3], [0.7, 2], [0.85, 0]]);
        [P.fRx, P.fRy] = reachTrack(P, 'R', t, [[0, 'rest', 'rest'], [0.14, 'rest', 'rest'], [0.26, 0.42, 0.5, 'out'], [0.34, 1.03, 0.1, 'snap'], [0.44, 1.01, 0.12], [0.56, 0.42, 0.52, 'io'], [0.7, 'rest', 'rest', 'in'], [0.85, 'rest', 'rest']]);
        P.fRx *= I; P.fRy *= I; P.footR = K(t, [[0, 0], [0.24, 0.4], [0.34, 1], [0.46, 1], [0.62, 0.3], [0.72, 0]]);
        P.torso = I * K(t, [[0, 0], [0.16, -4], [0.34, -12, 'snap'], [0.46, -11], [0.85, 0]]);
        P.head = I * K(t, [[0, 0], [0.34, 7], [0.85, 0]]); P.pelvis = I * K(t, [[0, 0], [0.34, -4], [0.85, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.16, -24], [0.34, 30, 'snap'], [0.5, 24], [0.85, 0]]); P.farmL = I * K(t, [[0, 0], [0.16, -70], [0.34, -30], [0.85, 0]]);
        P.uarmR = I * K(t, [[0, 0], [0.16, -18], [0.34, 22, 'snap'], [0.85, 0]]); P.farmR = I * K(t, [[0, 0], [0.16, -80], [0.34, -40], [0.85, 0]]);
        P.glow = K(t, [[0, 1], [0.34, 1.7, 'snap'], [0.85, 1]]); P.trail = t > 0.26 && t < 0.38 ? 1 : 0;
        return P;
      },
      events: [{ t: 0.34, type: 'impact', at: 'soR', amp: 3.5, n: 10, dmg: [20, 32] }, { t: 0.7, type: 'step', at: 'soR', amp: 1.2 }] },
    { id: 'side', name: 'Side kick', desc: 'Leans away and drives the leg straight out to the side. Reads right on front-facing sprites.', feel: ['heroic', 'bouncy', 'front'], dur: 0.9,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        P.x = I * K(t, [[0, 0], [0.2, -7], [0.4, -9], [0.62, -6], [0.9, 0]]); P.y = I * K(t, [[0, 0], [0.2, 4], [0.4, 2], [0.75, 2], [0.9, 0]]);
        [P.fRx, P.fRy] = reachTrack(P, 'R', t, [[0, 'rest', 'rest'], [0.16, 'rest', 'rest'], [0.3, 0.5, 0.36, 'out'], [0.4, 1.05, -0.04, 'snap'], [0.5, 1.03, -0.02], [0.64, 0.5, 0.38, 'io'], [0.78, 'rest', 'rest', 'in'], [0.9, 'rest', 'rest']]);
        P.fRx *= I; P.fRy *= I; P.footR = K(t, [[0, 0], [0.3, 0.6], [0.4, 1], [0.52, 1], [0.68, 0.3], [0.78, 0]]);
        P.torso = I * K(t, [[0, 0], [0.2, -6], [0.4, -20, 'snap'], [0.52, -18], [0.9, 0]]); P.head = I * K(t, [[0, 0], [0.4, 12], [0.9, 0]]);
        P.pelvis = I * K(t, [[0, 0], [0.2, -4], [0.4, -12, 'snap'], [0.52, -10], [0.9, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.2, 20], [0.4, 48, 'snap'], [0.55, 44], [0.9, 0]]); P.farmL = I * K(t, [[0, 0], [0.4, 18], [0.9, 0]]);
        P.uarmR = I * K(t, [[0, 0], [0.2, -10], [0.4, 18, 'snap'], [0.9, 0]]); P.farmR = I * K(t, [[0, 0], [0.4, -50], [0.9, 0]]);
        P.glow = K(t, [[0, 1], [0.4, 1.7, 'snap'], [0.9, 1]]); P.trail = t > 0.32 && t < 0.44 ? 1 : 0;
        return P;
      },
      events: [{ t: 0.4, type: 'impact', at: 'soR', amp: 4, n: 12, dmg: [22, 34] }, { t: 0.78, type: 'step', at: 'soR', amp: 1.2 }] },
    { id: 'stomp', name: 'Stomp', desc: 'Knee raised high, then the foot slams down and cracks the floor. Brutes and giants.', feel: ['heavy'], dur: 1.0,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        P.y = I * K(t, [[0, 0], [0.3, -3], [0.44, 10, 'in3'], [0.56, 8], [1.0, 0]]); P.x = I * K(t, [[0, 0], [0.3, -3], [0.44, 5, 'in3'], [1.0, 0]]);
        [P.fRx, P.fRy] = reachTrack(P, 'R', t, [[0, 'rest', 'rest'], [0.08, 'rest', 'rest'], [0.32, 0.3, 0.42, 'out'], [0.44, 0.2, 'rest', 'in3'], [1.0, 0.2, 'rest']]);
        P.fRx = I * (P.fRx - K(t, [[0, 0], [0.8, 0], [1.0, 1]]) * P.fRx); P.fRy *= I;
        P.torso = I * K(t, [[0, 0], [0.3, -7], [0.44, 10, 'in3'], [0.6, 8], [1.0, 0]]); P.head = I * K(t, [[0, 0], [0.3, -5], [0.44, 7, 'in3'], [1.0, 0]]);
        P.tsy = K(t, [[0, 1], [0.3, 1 + 0.03 * I], [0.44, 1 - 0.06 * I, 'in3'], [0.62, 1], [1.0, 1]]);
        P.uarmL = I * K(t, [[0, 0], [0.3, 40], [0.44, -20, 'in3'], [1.0, 0]]); P.uarmR = I * K(t, [[0, 0], [0.3, -40], [0.44, 20, 'in3'], [1.0, 0]]);
        P.farmL = I * K(t, [[0, 0], [0.3, -30], [1.0, 0]]); P.farmR = I * K(t, [[0, 0], [0.3, -30], [1.0, 0]]);
        P.sx = K(t, [[0, 1], [0.44, 1 + 0.05 * I, 'in3'], [0.6, 1], [1.0, 1]]); P.sy = K(t, [[0, 1], [0.44, 1 - 0.05 * I, 'in3'], [0.6, 1], [1.0, 1]]);
        P.glow = K(t, [[0, 1], [0.3, 1.4], [0.44, 2.1, 'in3'], [1.0, 1]]); P.trail = t > 0.36 && t < 0.46 ? 1 : 0;
        return P;
      },
      events: [{ t: 0.44, type: 'slam', amp: 6, dmg: [28, 40] }] }
  ]
});
def({
  id: 'bash', name: 'Shield bash', key: 'E', dur: 0.85, loop: false, trailBones: ['farmL'], handed: true,
  pose(t, I) {
    const P = P0(); P.knee = 1;
    P.uarmL = I * K(t, [[0, 0], [0.26, -30], [0.4, -84, 'snap'], [0.52, -86], [0.85, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.26, -90], [0.4, -40, 'snap'], [0.52, -38], [0.85, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.26, 10], [0.4, 22, 'snap'], [0.85, 0]]); P.farmR = I * K(t, [[0, 0], [0.26, -50], [0.4, -40], [0.85, 0]]);
    P.torso = I * K(t, [[0, 0], [0.26, -7], [0.4, 12, 'snap'], [0.52, 13], [0.85, 0]]);
    P.x = I * K(t, [[0, 0], [0.26, -8], [0.4, 22, 'snap'], [0.55, 22], [0.85, 0]]);
    P.y = I * K(t, [[0, 0], [0.26, 4], [0.4, 5], [0.85, 0]]);
    P.fRx = I * K(t, [[0, 0], [0.3, 0], [0.4, 14], [0.7, 14], [0.85, 0]]);
    P.fRy = I * K(t, [[0, 0], [0.3, 0], [0.35, -8, 'out'], [0.4, 0, 'in'], [0.85, 0]]);
    P.sx = K(t, [[0, 1], [0.4, 1 + 0.05 * I, 'snap'], [0.6, 1], [0.85, 1]]); P.sy = K(t, [[0, 1], [0.4, 1 - 0.04 * I, 'snap'], [0.6, 1], [0.85, 1]]);
    P.glow = K(t, [[0, 1], [0.4, 1.7, 'snap'], [0.85, 1]]);
    P.trail = t > 0.3 && t < 0.46 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.4, type: 'impact', at: 'haL', amp: 5, n: 12, dmg: [15, 24], push: 2.2 }]
});

/* ---------- reactions ---------- */
def({
  id: 'knockdown', name: 'Knockdown', key: 'Z', dur: 2.4, loop: false,
  pose(t, I) {
    const P = P0(); P.rotGround = 1;
    P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]);
    P.rot = K(t, [[0, 0], [0.1, 6, 'snap'], [0.55, 86, 'in'], [0.62, 80, 'out'], [0.7, 86, 'in'], [1.35, 86], [1.95, 0, 'io'], [2.4, 0]]);
    P.torso = I * K(t, [[0, 0], [0.1, -12, 'snap'], [0.55, -4], [1.35, -2], [1.7, 14], [1.95, 4], [2.4, 0]]);
    P.head = I * K(t, [[0, 0], [0.1, -16, 'snap'], [0.55, 6], [1.35, 4], [1.7, 10], [2.4, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.1, 30, 'snap'], [0.45, 12], [0.55, 4], [1.35, 4], [1.6, -35], [1.95, 5], [2.4, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.1, -25, 'snap'], [0.45, -30], [0.55, -14], [0.62, -24], [0.72, -12], [1.35, -12], [1.6, -40], [1.95, -5], [2.4, 0]]);
    P.farmL = I * K(t, [[0, 0], [0.55, -6], [1.35, -6], [1.6, -30], [2.4, 0]]); P.farmR = I * K(t, [[0, 0], [0.55, -10], [1.35, -10], [1.6, -30], [2.4, 0]]);
    P.fLy = I * K(t, [[0, 0], [0.5, 0], [0.58, -14, 'out'], [0.7, 0, 'in'], [2.4, 0]]); P.fRy = I * K(t, [[0, 0], [0.52, 0], [0.6, -10, 'out'], [0.72, 0, 'in'], [2.4, 0]]);
    P.y = I * K(t, [[0, 0], [1.6, 0], [1.75, 6], [1.95, -4], [2.2, 2], [2.4, 0]]);
    P.glow = K(t, [[0, 1.4], [0.55, 0.5], [1.35, 0.5], [1.95, 1.5], [2.4, 1]]);
    return P;
  },
  events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 0.55, type: 'thud', amp: 7 }, { t: 1.95, type: 'land', amp: 3 }]
});
const STAR = pack(255, 226, 120), STAR2 = pack(255, 255, 235);
def({
  id: 'stun', name: 'Stunned', key: 'G', dur: 1.3, loop: true,
  pose(t, I) {
    const P = P0(); const ph = t / 1.3 * TAU;
    P.torso = 6 * I * Math.sin(ph); P.head = 9 * I * Math.sin(ph - 0.7); P.pelvis = -2 * I * Math.sin(ph);
    P.x = 3 * I * Math.sin(ph); P.y = 3 * I;
    P.uarmL = 6 + 6 * I * Math.sin(ph - 1.2); P.uarmR = -6 + 6 * I * Math.sin(ph - 1.2);
    P.farmL = 4 * Math.sin(ph - 1.8); P.farmR = 4 * Math.sin(ph - 1.8);
    P.hsy = 0.97; P.glow = 0.6 + 0.2 * Math.sin(ph * 3);
    return P;
  },
  overlay(buf, te, F) {
    const J = APP.rig.J; const top = jointPos(F, J, BT.headJ); const B = APP.S.body;
    const rx = Math.max(8, B.w * 0.18), ry = Math.max(3, B.h * 0.04), s = Math.max(1, Math.round(U * 1.6));
    for (let k = 0; k < 3; k++) {
      const a = te / 1.3 * TAU * 2 + k * TAU / 3; const x = top[0] + Math.cos(a) * rx, y = top[1] - 6 * U + Math.sin(a) * ry;
      const front = Math.sin(a) > 0; const c = front ? STAR : pack(190, 160, 90);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) px(buf, x + dx * s + i, y + dy * s + j, dx || dy ? c : STAR2, 1);
    }
  }
});

/* ---------- magic & show ---------- */
def({
  id: 'cast', name: 'Cast spell', key: 'F', dur: 1.6, loop: false, handed: true, gatherAt: 'haR',
  variants: [
    { id: 'push', name: 'Forward push', desc: 'Gathers power in the hands and shoves it forward.', feel: ['standard', 'nimble', 'stealth', 'bouncy'] },
    { id: 'sky', name: 'Sky summon', desc: 'Main hand rises to the sky to gather power, then hurls the bolt forward.', feel: ['heroic', 'heavy', 'front'], dur: 1.7, gatherAt: 'haR',
      pose(t, I) {
        const P = P0(); P.knee = 1; const tr = t > 0.35 && t < 0.95 ? Math.sin(t * 80) : 0;
        P.uarmR = I * K(t, [[0, 0], [0.35, -165, 'io'], [0.95, -170], [1.04, -84, 'snap'], [1.3, -80], [1.7, 0]]) + tr;
        P.farmR = I * K(t, [[0, 0], [0.35, -12], [0.95, -14], [1.04, -4, 'snap'], [1.7, 0]]);
        P.uarmL = I * K(t, [[0, 0], [0.35, -34], [0.95, -38], [1.04, 24, 'snap'], [1.3, 20], [1.7, 0]]) - tr * 0.5;
        P.farmL = I * K(t, [[0, 0], [0.35, -60], [0.95, -64], [1.04, -24, 'snap'], [1.7, 0]]);
        P.torso = I * K(t, [[0, 0], [0.35, -6], [0.95, -8], [1.04, 10, 'snap'], [1.7, 0]]);
        P.head = I * K(t, [[0, 0], [0.35, -8], [0.95, -9], [1.04, 5, 'snap'], [1.7, 0]]);
        P.y = I * K(t, [[0, 0], [0.35, -2], [0.95, -3], [1.04, 5, 'snap'], [1.3, 4], [1.7, 0]]);
        P.x = I * K(t, [[0, 0], [0.95, -3], [1.04, 7, 'snap'], [1.4, 5], [1.7, 0]]);
        P.fRx = I * K(t, [[0, 0], [0.95, 0], [1.02, 8], [1.5, 8], [1.7, 0]]); P.fRy = I * K(t, [[0, 0], [0.95, 0], [0.99, -6, 'out'], [1.04, 0, 'in'], [1.7, 0]]);
        P.tsy = K(t, [[0, 1], [0.35, 1 + 0.03 * I], [0.95, 1 + 0.035 * I], [1.04, 1 - 0.03 * I, 'snap'], [1.7, 1]]);
        P.glow = K(t, [[0, 1], [0.9, 2.4], [1.04, 2.5], [1.7, 1]]);
        P.flash = K(t, [[0, 0], [1.01, 0], [1.04, 0.14, 'lin'], [1.1, 0]]);
        P.trail = t > 0.97 && t < 1.08 ? 1 : 0;
        return P;
      },
      trailBones: ['farmR'],
      gather: t => (t > 0.3 && t < 0.95) ? 90 : 0,
      events: [{ t: 0.3, type: 'charge' }, { t: 1.04, type: 'cast', at: 'haR', dmg: [30, 44] }] }
  ],
  pose(t, I) {
    const P = P0(); const tr = t > 0.3 && t < 0.88 ? Math.sin(t * 80) : 0;
    P.uarmR = I * K(t, [[0, 0], [0.3, -70], [0.88, -74], [0.95, -92, 'snap'], [1.2, -90], [1.6, 0]]) + tr;
    P.farmR = I * K(t, [[0, 0], [0.3, -50], [0.88, -54], [0.95, -5, 'snap'], [1.6, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.3, -50], [0.88, -54], [0.95, -80, 'snap'], [1.2, -78], [1.6, 0]]) - tr;
    P.farmL = I * K(t, [[0, 0], [0.3, -70], [0.88, -72], [0.95, -10, 'snap'], [1.6, 0]]);
    P.torso = I * K(t, [[0, 0], [0.3, -4], [0.88, -5], [0.95, 8, 'snap'], [1.6, 0]]);
    P.x = I * K(t, [[0, 0], [0.88, -3], [0.95, 8, 'snap'], [1.3, 6], [1.6, 0]]);
    P.y = I * K(t, [[0, 0], [0.3, 4], [0.88, 5], [0.95, 2], [1.6, 0]]);
    P.glow = K(t, [[0, 1], [0.85, 2.3], [0.95, 2.4], [1.6, 1]]);
    P.flash = K(t, [[0, 0], [0.92, 0], [0.95, 0.14, 'lin'], [1.02, 0]]);
    return P;
  },
  gather: t => (t > 0.15 && t < 0.88) ? 90 : 0,
  events: [{ t: 0.2, type: 'charge' }, { t: 0.95, type: 'cast', at: 'haR', dmg: [28, 40] }]
});
def({
  id: 'victory', name: 'Victory', key: 'B', dur: 2.0, loop: false, handed: true,
  variants: [
    { id: 'pump', name: 'Fist pump', desc: 'Crouch, hop and punch the sky with the main hand.', feel: ['standard', 'heavy'] },
    { id: 'cheer', name: 'Cheer hops', desc: 'Both arms up in a V with two happy hops.', feel: ['bouncy', 'front'], dur: 1.8, handed: false,
      pose(t, I) {
        const P = P0(); P.knee = 1; const L = legK() * I;
        const y = I * K(t, [[0, 0], [0.16, 6], [0.28, -18, 'out'], [0.42, 0, 'in'], [0.48, 5], [0.6, -15, 'out'], [0.74, 0, 'in'], [0.82, 4], [1.05, 0], [1.8, 0]]);
        P.y = y; const legShort = I * K(t, [[0, 0], [0.16, 6], [0.22, 1], [0.36, 6], [0.42, 0], [0.48, 5], [0.54, 1], [0.68, 6], [0.74, 0], [0.82, 4], [1.05, 0]]);
        P.fLy = P.fRy = Math.min(0, y - legShort); P.fLx = -3 * I; P.fRx = 3 * I;
        const up = K(t, [[0, 0], [0.16, -0.15], [0.3, 1, 'out'], [1.5, 1], [1.8, 0]]); const wig = t > 0.3 && t < 1.5 ? Math.sin((t - 0.3) * 18) : 0;
        P.uarmL = I * (145 * up + 6 * wig); P.uarmR = -I * (145 * up - 6 * wig);
        P.farmL = I * (15 * up - 4 * wig); P.farmR = -I * (15 * up + 4 * wig);
        P.head = I * K(t, [[0, 0], [0.28, -6], [0.42, 2], [0.6, -6], [0.74, 2], [1.5, -3], [1.8, 0]]);
        P.sx = K(t, [[0, 1], [0.16, 1.05], [0.28, 0.95], [0.42, 1.07, 'snap'], [0.5, 1], [0.6, 0.96], [0.74, 1.06, 'snap'], [0.86, 1], [1.8, 1]]);
        P.sy = K(t, [[0, 1], [0.16, 0.95], [0.28, 1.06], [0.42, 0.93, 'snap'], [0.5, 1], [0.6, 1.05], [0.74, 0.94, 'snap'], [0.86, 1], [1.8, 1]]);
        P.glow = K(t, [[0, 1], [0.3, 2], [1.5, 1.6], [1.8, 1]]);
        return P;
      },
      events: [{ t: 0.28, type: 'cheer', at: 'haR' }, { t: 0.42, type: 'land', amp: 1.2 }, { t: 0.6, type: 'cheer', at: 'haL' }, { t: 0.74, type: 'land', amp: 1.2 }] },
    { id: 'raise', name: 'Blade raise', desc: 'Plants its feet and slowly lifts the weapon to the sky. Heroes and paladins.', feel: ['heroic', 'nimble', 'stealth'], dur: 2.2,
      pose(t, I) {
        const P = P0(); P.knee = 1;
        const r = K(t, [[0, 0], [0.25, -0.08], [0.8, 1, 'io'], [1.8, 1], [2.2, 0, 'io']]);
        P.uarmR = I * (-176 * r); P.farmR = I * (-6 * r);
        P.uarmL = I * K(t, [[0, 0], [0.5, 12], [1.8, 12], [2.2, 0]]); P.farmL = I * K(t, [[0, 0], [0.5, -40], [1.8, -40], [2.2, 0]]);
        P.fRx = I * K(t, [[0, 0], [0.14, 0], [0.26, 8], [1.9, 8], [2.2, 0]]); P.fRy = I * K(t, [[0, 0], [0.14, 0], [0.2, -6, 'out'], [0.26, 0, 'in'], [2.2, 0]]);
        P.torso = I * (-5 * r); P.head = I * (-7 * r); P.tsy = 1 + 0.03 * I * r; P.y = I * K(t, [[0, 0], [0.25, 4], [0.8, -2], [1.8, -2], [2.2, 0]]);
        P.glow = K(t, [[0, 1], [0.8, 2.4], [1.1, 1.9], [1.8, 1.9], [2.2, 1]]); P.wind = 0.6 * r;
        return P;
      },
      emit: t => (t > 0.8 && t < 1.8) ? 40 : 0,
      events: [{ t: 0.26, type: 'step', at: 'soR', amp: 0.8 }, { t: 0.8, type: 'cheer', at: 'haR' }] }
  ],
  pose(t, I) {
    const P = P0(); P.knee = 1;
    // crouch, hop, main arm thrust to the sky, land and hold with a small bounce
    P.y = I * K(t, [[0, 0], [0.22, 7], [0.34, -16, 'out'], [0.5, 0, 'in'], [0.58, 5], [0.72, -1], [0.9, 1], [1.2, -1], [1.6, 0], [2.0, 0]]);
    const fy = Math.min(0, P.y + I * K(t, [[0, 0], [0.22, -7], [0.3, 4], [0.44, 6], [0.5, 0]])); P.fLy = fy; P.fRy = fy;
    P.fLx = I * K(t, [[0, 0], [0.3, 0], [0.5, -5], [1.6, -5], [2.0, 0]]); P.fRx = I * K(t, [[0, 0], [0.3, 0], [0.5, 5], [1.6, 5], [2.0, 0]]);
    P.uarmR = I * K(t, [[0, 0], [0.22, 10], [0.4, -172, 'out'], [0.58, -168], [0.7, -176], [1.6, -172], [2.0, 0]]);
    P.farmR = I * K(t, [[0, 0], [0.22, -40], [0.4, -4, 'out'], [1.6, -4], [2.0, 0]]);
    P.uarmL = I * K(t, [[0, 0], [0.22, -10], [0.4, 18], [1.6, 16], [2.0, 0]]); P.farmL = I * K(t, [[0, 0], [0.22, -30], [0.4, -55], [1.6, -55], [2.0, 0]]);
    P.torso = I * K(t, [[0, 0], [0.22, 4], [0.4, -5], [0.58, -3], [1.6, -4], [2.0, 0]]); P.head = I * K(t, [[0, 0], [0.4, -6], [1.6, -5], [2.0, 0]]);
    P.tsy = K(t, [[0, 1], [0.22, 0.96], [0.4, 1.04], [0.58, 1.01], [1.6, 1.02], [2.0, 1]]);
    P.sx = K(t, [[0, 1], [0.22, 1.05], [0.34, 0.95], [0.5, 1.06, 'snap'], [0.66, 1], [2.0, 1]]); P.sy = K(t, [[0, 1], [0.22, 0.95], [0.34, 1.06], [0.5, 0.94, 'snap'], [0.66, 1], [2.0, 1]]);
    P.glow = K(t, [[0, 1], [0.4, 2.2], [0.7, 1.6], [1.6, 1.5], [2.0, 1]]);
    return P;
  },
  events: [{ t: 0.4, type: 'cheer', at: 'haR' }, { t: 0.5, type: 'land', amp: 1.5 }, { t: 0.72, type: 'cheer', at: 'haR' }]
});
def({
  id: 'teleport', name: 'Teleport', key: 'M', dur: 1.5, loop: false,
  pose(t, I) {
    const P = P0();
    P.sx = K(t, [[0, 1], [0.1, 1.08], [0.3, 0.04, 'in'], [0.9, 0.04], [1.1, 1.1, 'out'], [1.25, 0.96], [1.5, 1]]);
    P.sy = K(t, [[0, 1], [0.1, 0.92], [0.3, 1.7, 'in'], [0.9, 1.8], [1.1, 0.9, 'out'], [1.25, 1.04], [1.5, 1]]);
    P.flash = K(t, [[0, 0], [0.2, 0], [0.3, 1], [0.9, 1], [1.08, 0]]);
    P.alpha = t < 0.34 || t >= 0.9 ? 1 : 0;
    P.glow = K(t, [[0, 1], [0.3, 2.2], [1.1, 2.2], [1.5, 1]]);
    return P;
  },
  events: [{ t: 0.32, type: 'blink' }, { t: 0.6, type: 'warp' }, { t: 0.92, type: 'blink' }]
});

/* ---------- death & spawn ---------- */
def({
  id: 'dissolve', name: 'Dissolve', key: 'C', dur: 2.8, loop: false, dissolveT: 0.5, special: 'dissolve',
  pose(t, I) {
    const P = P0();
    P.flash = K(t, [[0, 0], [0.02, 0.8, 'lin'], [0.2, 0], [0.45, 0.3]]);
    P.torso = I * K(t, [[0, 0], [0.12, -8, 'snap'], [0.5, -3]]); P.head = I * K(t, [[0, 0], [0.12, -10, 'snap'], [0.5, 8]]);
    P.y = I * K(t, [[0, 0], [0.5, 3]]);
    P.uarmL = I * K(t, [[0, 0], [0.5, 14]]); P.uarmR = -P.uarmL;
    P.glow = K(t, [[0, 1], [0.5, 2.3]]);
    P.alpha = t < 0.5 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.02, type: 'hit', amp: 3 }, { t: 0.5, type: 'dissolve' }]
});
