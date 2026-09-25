'use strict';
/* Moves for four-legged, serpent, winged and blob bodies. */
/* ================= animations for non-humanoid bodies ================= */
const CREATURES = ['quadruped', 'serpent', 'flyer', 'blob'];
/* teleport and assemble only use whole-body fields, so every body type shares them */
for (const id of ['teleport', 'assemble']) ALL_ANIMS.find(a => a.id === id).types = '*';

/* ---------- shared generic moves ---------- */
def({
  id: 'turn', name: 'Turn', key: 'T', dur: 0.45, loop: false, types: CREATURES,
  pose(t, I) { const u = clamp(t / 0.45, 0, 1); return { turn: Math.cos(PI * Ease.io(u)), y: -5 * I * Math.sin(PI * u), sy: 1 - 0.04 * I * Math.sin(PI * u) }; }
});
def({
  id: 'hurt', name: 'Take hit', key: 'H', dur: 0.6, loop: false, types: CREATURES,
  pose(t, I) {
    return { flash: K(t, [[0, 0], [0.02, 1, 'lin'], [0.1, 0.85], [0.24, 0]]), x: I * K(t, [[0, 0], [0.08, -12, 'snap'], [0.6, 0]]), rot: I * K(t, [[0, 0], [0.08, 7, 'snap'], [0.3, 2], [0.6, 0]]), rotPx: 0,
      sx: K(t, [[0, 1], [0.08, 0.94], [0.25, 1.03], [0.6, 1]]), sy: K(t, [[0, 1], [0.08, 1.05], [0.25, 0.97], [0.6, 1]]), glow: K(t, [[0, 1], [0.05, 1.8], [0.6, 1]]) };
  },
  events: [{ t: 0.02, type: 'hit', amp: 4 }]
});
def({
  id: 'death', name: 'Death', key: 'X', dur: 3.4, loop: false, crumbleT: 1.0, special: 'crumble', types: ['quadruped', 'serpent', 'blob'],
  variants: [
    { id: 'crumble', name: 'Crumble', desc: 'Breaks apart into chunks of itself.', feel: ['standard', 'heavy'] },
    { id: 'fade', name: 'Slump & blink', desc: 'Sags to the ground, lies still, then blinks away. Classic game death.', feel: ['heroic', 'nimble', 'bouncy', 'stealth', 'front'], dur: 2.25, special: null,
      pose(t, I) {
        return { flash: K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]), x: I * K(t, [[0, 0], [0.12, -12, 'snap'], [0.8, -8]]), rot: I * K(t, [[0, 0], [0.12, 8, 'snap'], [0.4, 3], [0.8, 10, 'in'], [0.9, 8]]), rotPx: 0,
          y: I * K(t, [[0, 0], [0.4, 2], [0.8, 8, 'in'], [0.9, 6]]), sy: K(t, [[0, 1], [0.4, 1], [0.8, 0.8, 'in'], [0.9, 0.83]]), sx: K(t, [[0, 1], [0.8, 1.12, 'in'], [0.9, 1.1]]),
          glow: K(t, [[0, 1.5], [0.8, 0.5], [1.4, 0.2]]), alpha: blinkOut(t, 1.3, 2.2) };
      },
      events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 0.8, type: 'thud', amp: 4 }, { t: 1.3, type: 'blink' }] }
  ],
  pose(t, I) {
    const fl = (Math.sin(t * 53) * Math.sin(t * 31 + 1) > -0.1) ? 1 : 0.35;
    return { flash: K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]), x: I * K(t, [[0, 0], [0.12, -14, 'snap'], [1.0, -8]]), rot: I * K(t, [[0, 0], [0.12, 8, 'snap'], [0.5, 3], [1.0, 6, 'in']]), rotPx: 0,
      y: I * K(t, [[0, 0], [0.5, 2], [1.0, 10, 'in']]), sy: K(t, [[0, 1], [0.5, 1], [1.0, 0.86, 'in']]), sx: K(t, [[0, 1], [1.0, 1.08, 'in']]),
      glow: (t < 0.5 ? 1.5 : K(t, [[0.5, 1.4], [1.0, 0.1]]) * fl), alpha: t < 1.0 ? 1 : 0 };
  },
  events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 1.0, type: 'crumble', amp: 8 }]
});
def({
  id: 'dissolve', name: 'Dissolve', key: 'C', dur: 2.8, loop: false, dissolveT: 0.5, special: 'dissolve', types: CREATURES,
  pose(t, I) { return { flash: K(t, [[0, 0], [0.02, 0.8, 'lin'], [0.2, 0], [0.45, 0.3]]), x: I * K(t, [[0, 0], [0.12, -6, 'snap'], [0.5, -3]]), glow: K(t, [[0, 1], [0.5, 2.3]]), alpha: t < 0.5 ? 1 : 0 }; },
  events: [{ t: 0.02, type: 'hit', amp: 3 }, { t: 0.5, type: 'dissolve' }]
});

/* ---------- four-legged ---------- */
const Q0 = () => BODY.quadruped.p0();
const QLEGS = ['hn', 'fn', 'hf', 'ff'];
function gait(P, p, phases, s, lift, sw) { QLEGS.forEach((l, i) => { const [x, y] = footCycle(p + phases[i], s, lift, sw); P[l + 'X'] = x; P[l + 'Y'] = y; }); }
def({
  id: 'idle', name: 'Idle', key: 'I', dur: 2.4, loop: true, types: ['quadruped'],
  pose(t, I) {
    const P = Q0(); const ph = t / 2.4 * TAU;
    P.spine = 1.2 * I * Math.sin(ph); P.y = 1.2 * I * (0.5 - 0.5 * Math.sin(ph)); P.pitch = 0.4 * I * Math.sin(ph);
    P.neck = 2.5 * I * Math.sin(ph + 1); P.head = -2 * I * Math.sin(ph + 1.6);
    P.tail1 = 5 * I + 6 * I * Math.sin(ph * 2); P.tail2 = 10 * I * Math.sin(ph * 2 - 0.9);
    P.glow = 0.75 + 0.25 * Math.sin(ph * 2);
    return P;
  }
});
def({
  id: 'walk', name: 'Walk', key: 'W', dur: 1.1, loop: true, types: ['quadruped'], move: I => 2 * 13 * I / (0.7 * 1.1),
  variants: [
    { id: 'walk', name: 'Walk', desc: 'Four-beat walk, one foot at a time.', feel: ['standard', 'heavy', 'heroic', 'front'] },
    { id: 'trot', name: 'Trot', desc: 'Diagonal pairs of legs move together with a springy bounce. Dogs, horses.', feel: ['nimble', 'bouncy'], dur: 0.7, move: I => 2 * 17 * I / (0.5 * 0.7),
      pose(t, I) {
        const P = Q0(); const p = t / 0.7;
        gait(P, p, [0, 0.5, 0.5, 0], 17 * I, 13 * I, 0.5);
        P.y = I * (1 + 2.5 * Math.cos(TAU * 2 * p - 0.6)); P.spine = 1 * I * Math.sin(TAU * 2 * p); P.pitch = 0.6 * I * Math.sin(TAU * 2 * p + 1);
        P.neck = 4 * I + 3 * I * Math.sin(TAU * 2 * p - 0.9); P.head = -3 * I * Math.sin(TAU * 2 * p - 0.3);
        P.tail1 = 10 * I + 6 * I * Math.sin(TAU * 2 * p); P.tail2 = 10 * I * Math.sin(TAU * 2 * p - 0.8);
        P.glow = 1; P.wind = 0.6;
        return P;
      },
      events: [{ t: 0.02, type: 'step', at: 'fnP', amp: 0.8 }, { t: 0.37, type: 'step', at: 'ffP', amp: 0.8 }] },
    { id: 'prowl', name: 'Prowl', desc: 'Low, slow stalking steps with the head down. Cats and predators.', feel: ['stealth'], dur: 1.7, move: I => 2 * 12 * I / (0.75 * 1.7),
      pose(t, I) {
        const P = Q0(); const p = t / 1.7;
        gait(P, p, [0, 0.75, 0.5, 0.25], 12 * I, 9 * I, 0.25);
        P.y = I * (9 + 1 * Math.cos(TAU * 2 * p)); P.pitch = I * (2 + 0.6 * Math.sin(TAU * 2 * p)); P.spine = 1.2 * I * Math.sin(TAU * p);
        P.neck = -10 * I + 1.5 * I * Math.sin(TAU * 2 * p); P.head = 6 * I - 1 * I * Math.sin(TAU * 2 * p + 0.5);
        P.tail1 = -6 * I + 3 * I * Math.sin(TAU * p); P.tail2 = 10 * I * Math.sin(TAU * p - 1.2);
        P.glow = 0.8; P.wind = 0.15;
        return P;
      },
      events: [{ t: 0.1, type: 'step', at: 'fnP', amp: 0.3 }, { t: 0.95, type: 'step', at: 'ffP', amp: 0.3 }] }
  ],
  pose(t, I) {
    const P = Q0(); const p = t / 1.1;
    gait(P, p, [0, 0.75, 0.5, 0.25], 13 * I, 10 * I, 0.3);
    P.y = 1.5 * I * Math.cos(TAU * 2 * p); P.spine = 1.5 * I * Math.sin(TAU * p); P.pitch = 0.8 * I * Math.sin(TAU * 2 * p + 1);
    P.neck = 3 * I * Math.sin(TAU * 2 * p - 0.5); P.head = -2 * I * Math.sin(TAU * 2 * p);
    P.tail1 = 6 * I + 5 * I * Math.sin(TAU * p); P.tail2 = 8 * I * Math.sin(TAU * p - 0.8);
    P.glow = 0.9; P.wind = 0.3;
    return P;
  },
  events: [{ t: 0.33, type: 'step', at: 'hnP', amp: 0.6 }, { t: 0.06, type: 'step', at: 'fnP', amp: 0.6 }, { t: 0.88, type: 'step', at: 'hfP', amp: 0.6 }, { t: 0.61, type: 'step', at: 'ffP', amp: 0.6 }]
});
def({
  id: 'run', name: 'Gallop', key: 'Shift', dur: 0.56, loop: true, types: ['quadruped'], move: I => 2 * 26 * I / (0.38 * 0.56),
  pose(t, I) {
    const P = Q0(); const p = t / 0.56;
    gait(P, p, [0.1, 0.6, 0, 0.5], 26 * I, 16 * I, 0.62);
    P.spine = 5 * I * Math.sin(TAU * p + 0.4); P.pitch = 3 * I * Math.sin(TAU * p + 1.4);
    P.y = I * (1 + 4 * Math.cos(TAU * p + 0.6));
    P.neck = 8 * I + 5 * I * Math.sin(TAU * p + 2); P.head = -4 * I * Math.sin(TAU * p + 2.5);
    P.tail1 = -12 * I + 6 * I * Math.sin(TAU * p); P.tail2 = -8 * I + 8 * I * Math.sin(TAU * p - 1);
    P.glow = 1.1; P.wind = 1;
    return P;
  },
  events: [{ t: 0.22, type: 'step', at: 'hfP', amp: 1.8 }, { t: 0.5, type: 'step', at: 'ffP', amp: 1.8 }]
});
function quadAir(P, t, y, tuckF, tuckH) { const air = Math.min(0, y); P.fnY = air - tuckF; P.ffY = air - tuckF * 0.8; P.hnY = air - tuckH; P.hfY = air - tuckH * 0.8; }
def({
  id: 'jump', name: 'Leap', key: 'Space', dur: 1.15, loop: false, types: ['quadruped'],
  pose(t, I) {
    const P = Q0(); const H = 55 * I;
    let y; if (t < 0.22) y = K(t, [[0, 0], [0.22, 10 * I]]); else if (t < 0.82) { const u = (t - 0.22) / 0.6; y = 10 * I * (1 - u) + 8 * I * u - H * 4 * u * (1 - u); } else y = K(t, [[0.82, 8 * I], [1.15, 0]]);
    P.y = y; P.spine = I * K(t, [[0, 0], [0.22, 10], [0.35, -10], [0.6, -6], [0.8, 4], [1.15, 0]]);
    P.pitch = I * K(t, [[0, 0], [0.22, 3], [0.32, -14], [0.55, 0], [0.78, 10], [0.9, 2], [1.15, 0]]);
    const air = t > 0.23 && t < 0.82;
    quadAir(P, t, air ? y : 0, air ? K(t, [[0.23, 0], [0.5, 12 * I], [0.8, 2]]) : 0, air ? K(t, [[0.23, 0], [0.5, 10 * I], [0.8, 4]]) : 0);
    const fx = air ? K(t, [[0.23, 0], [0.45, 14 * I], [0.8, 8 * I]]) : 0; P.fnX = fx; P.ffX = fx * 0.8; const hx = air ? K(t, [[0.23, 0], [0.45, -12 * I], [0.8, -4 * I]]) : 0; P.hnX = hx; P.hfX = hx;
    P.neck = I * K(t, [[0, 0], [0.22, 6], [0.35, -8], [0.8, 6], [1.15, 0]]); P.tail1 = I * K(t, [[0, 0], [0.3, -10], [0.8, 8], [1.15, 0]]);
    P.sx = K(t, [[0, 1], [0.22, 1.05], [0.3, 0.95], [0.5, 1], [0.82, 1], [0.86, 1.07, 'snap'], [1.0, 1], [1.15, 1]]); P.sy = K(t, [[0, 1], [0.22, 0.95], [0.3, 1.05], [0.5, 1], [0.82, 1], [0.86, 0.93, 'snap'], [1.0, 1], [1.15, 1]]);
    P.wind = air ? 0.6 : 0;
    return P;
  },
  events: [{ t: 0.22, type: 'launch' }, { t: 0.82, type: 'land', amp: 3 }],
  airborne: t => t > 0.23 && t < 0.82
});
def({
  id: 'bite', name: 'Bite', key: 'J', dur: 0.75, loop: false, types: ['quadruped'], trailBones: ['head'],
  pose(t, I) {
    const P = Q0();
    P.x = I * K(t, [[0, 0], [0.3, -6], [0.42, 16, 'snap'], [0.5, 16], [0.75, 0]]);
    P.neck = I * K(t, [[0, 0], [0.3, -18], [0.42, 22, 'snap'], [0.5, 20], [0.75, 0]]); P.head = I * K(t, [[0, 0], [0.3, -10], [0.42, 12, 'snap'], [0.75, 0]]);
    P.spine = I * K(t, [[0, 0], [0.3, 5], [0.42, -5, 'snap'], [0.75, 0]]); P.pitch = I * K(t, [[0, 0], [0.3, -3], [0.42, 5, 'snap'], [0.75, 0]]);
    P.fnX = I * K(t, [[0, 0], [0.42, 8], [0.75, 0]]); P.tail1 = I * K(t, [[0, 0], [0.3, 10], [0.42, -6], [0.75, 0]]);
    P.glow = K(t, [[0, 1], [0.42, 1.8, 'snap'], [0.75, 1]]); P.trail = t > 0.34 && t < 0.46 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.42, type: 'impact', at: 'nose', amp: 3, n: 8, dmg: [18, 26] }]
});
def({
  id: 'claw', name: 'Claw swipe', key: 'K', dur: 0.85, loop: false, types: ['quadruped'], trailBones: ['fn2'],
  pose(t, I) {
    const P = Q0(); P.rotPx = -0.25;
    P.rot = I * K(t, [[0, 0], [0.3, 12], [0.44, 8], [0.85, 0]]);
    P.fnX = I * K(t, [[0, 0], [0.3, 18], [0.44, 36, 'snap'], [0.6, 20], [0.85, 0]]); P.fnY = I * K(t, [[0, 0], [0.3, -40], [0.44, -8, 'snap'], [0.6, -6], [0.85, 0]]);
    P.ffY = I * K(t, [[0, 0], [0.3, -12], [0.6, -4], [0.85, 0]]);
    P.neck = I * K(t, [[0, 0], [0.3, -10], [0.44, 6], [0.85, 0]]); P.tail1 = I * K(t, [[0, 0], [0.3, 12], [0.85, 0]]);
    P.glow = K(t, [[0, 1], [0.44, 1.8, 'snap'], [0.85, 1]]); P.trail = t > 0.36 && t < 0.5 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.44, type: 'impact', at: 'fnP', amp: 3.5, n: 10, dmg: [20, 30] }]
});
def({
  id: 'pounce', name: 'Pounce', key: 'L', dur: 1.25, loop: false, types: ['quadruped'], rootX: 42,
  pose(t, I) {
    const P = Q0();
    P.x = K(t, [[0, 0], [0.3, -4], [0.8, 42, 'out'], [1.25, 42]]);
    let y; if (t < 0.3) y = K(t, [[0, 0], [0.3, 12 * I]]); else if (t < 0.8) { const u = (t - 0.3) / 0.5; y = 12 * I * (1 - u) + 10 * I * u - 45 * I * 4 * u * (1 - u); } else y = K(t, [[0.8, 10 * I], [1.25, 0]]);
    P.y = y; const air = t > 0.31 && t < 0.8;
    const fx = K(t, [[0, 0], [0.3, 0], [0.8, 42, 'out'], [1.25, 42]]); P.fnX = P.ffX = P.hnX = P.hfX = fx;
    if (air) quadAir(P, t, y, K(t, [[0.31, 0], [0.55, 6 * I], [0.8, 0]]), K(t, [[0.31, 0], [0.55, 12 * I], [0.8, 4]]));
    P.fnX += air ? K(t, [[0.31, 0], [0.6, 16 * I], [0.8, 10 * I]]) : 0; P.ffX += air ? K(t, [[0.31, 0], [0.6, 14 * I], [0.8, 8 * I]]) : 0;
    P.pitch = I * K(t, [[0, 0], [0.3, 5], [0.42, -14], [0.72, 12], [0.84, 4], [1.25, 0]]); P.spine = I * K(t, [[0, 0], [0.3, 10], [0.45, -10], [0.8, 4], [1.25, 0]]);
    P.neck = I * K(t, [[0, 0], [0.3, 8], [0.5, -6], [0.8, 12], [1.25, 0]]); P.tail1 = I * K(t, [[0, 0], [0.4, -12], [0.8, 10], [1.25, 0]]);
    P.sx = K(t, [[0, 1], [0.8, 1], [0.84, 1.08, 'snap'], [1.0, 1]]); P.sy = K(t, [[0, 1], [0.8, 1], [0.84, 0.92, 'snap'], [1.0, 1]]);
    P.glow = K(t, [[0, 1], [0.8, 1.9], [1.25, 1]]); P.wind = air ? 1 : 0;
    return P;
  },
  events: [{ t: 0.3, type: 'launch' }, { t: 0.8, type: 'slam', amp: 5, dmg: [30, 45] }],
  airborne: t => t > 0.31 && t < 0.8
});
def({
  id: 'rear', name: 'Rear up', key: 'U', dur: 1.5, loop: false, types: ['quadruped'],
  pose(t, I) {
    const P = Q0(); P.rotPx = -0.25;
    P.rot = I * K(t, [[0, 0], [0.35, 36, 'out'], [0.9, 34], [1.1, 0, 'in'], [1.5, 0]]);
    const pad = t > 0.3 && t < 1.0 ? Math.sin((t - 0.3) * 18) : 0;
    P.fnY = I * K(t, [[0, 0], [0.35, -18], [0.9, -18], [1.1, 0]]) + pad * 8 * I; P.ffY = I * K(t, [[0, 0], [0.35, -14], [0.9, -14], [1.1, 0]]) - pad * 8 * I;
    P.fnX = I * K(t, [[0, 0], [0.35, 10], [0.9, 10], [1.1, 0]]) + pad * 4 * I; P.ffX = I * K(t, [[0, 0], [0.35, 8], [0.9, 8], [1.1, 0]]) - pad * 4 * I;
    P.neck = I * K(t, [[0, 0], [0.35, -14], [0.9, -12], [1.1, 4], [1.5, 0]]); P.head = I * K(t, [[0, 0], [0.35, -12], [1.1, 0]]);
    P.tail1 = I * K(t, [[0, 0], [0.35, -18], [1.1, 6], [1.5, 0]]);
    P.glow = K(t, [[0, 1], [0.35, 1.8], [0.9, 1.6], [1.5, 1]]);
    return P;
  },
  events: [{ t: 0.4, type: 'roar' }, { t: 1.1, type: 'land', amp: 5 }]
});
def({
  id: 'howl', name: 'Howl', key: 'R', dur: 1.9, loop: false, types: ['quadruped'],
  pose(t, I) {
    const P = Q0(); const tr = t > 0.5 && t < 1.4 ? Math.sin(t * 70) : 0;
    P.neck = I * K(t, [[0, 0], [0.35, 8], [0.5, -38, 'snap'], [1.4, -36], [1.9, 0]]) + tr; P.head = I * K(t, [[0, 0], [0.35, 6], [0.5, -24, 'snap'], [1.4, -22], [1.9, 0]]);
    P.pitch = I * K(t, [[0, 0], [0.35, 2], [0.5, -6, 'snap'], [1.4, -5], [1.9, 0]]); P.spine = I * K(t, [[0, 0], [0.35, 6], [0.5, -4], [1.9, 0]]);
    P.hnX = I * K(t, [[0, 0], [0.5, 4], [1.4, 4], [1.9, 0]]); P.y = I * K(t, [[0, 0], [0.35, 4], [0.5, 2], [1.9, 0]]);
    P.tail1 = I * K(t, [[0, 0], [0.5, 14], [1.4, 12], [1.9, 0]]);
    P.glow = K(t, [[0, 1], [0.35, 1.4], [0.5, 2.3, 'snap'], [1.4, 2.1], [1.9, 1]]);
    return P;
  },
  events: [{ t: 0.48, type: 'roar' }], emit: t => (t > 0.5 && t < 1.35) ? 60 : 0
});

/* ---------- serpent: lift = curl of the front in degrees, amp = wave in degrees ---------- */
const S0 = () => BODY.serpent.p0();
def({
  id: 'idle', name: 'Idle', key: 'I', dur: 2.4, loop: true, types: ['serpent'],
  pose(t, I) { const P = S0(); const ph = t / 2.4 * TAU; P.amp = 4 * I; P.phase = ph; P.waves = 1; P.lift = 14 * I + 4 * I * Math.sin(ph); P.head = 6 * I * Math.sin(ph + 1) + 8 * I; P.glow = 0.75 + 0.25 * Math.sin(ph * 2); return P; }
});
def({
  id: 'walk', name: 'Slither', key: 'W', dur: 1.0, loop: true, types: ['serpent'], move: I => 34 * I,
  variants: [
    { id: 'slither', name: 'Slither', desc: 'Low S-wave along the ground.', feel: ['standard', 'heavy', 'stealth', 'nimble', 'bouncy'] },
    { id: 'hooded', name: 'Head high', desc: 'Front third reared up like a cobra while the tail waves. Menacing.', feel: ['heroic', 'front'], dur: 1.3,
      pose(t, I) { const P = S0(); const ph = t / 1.3 * TAU; P.amp = 9 * I; P.phase = ph; P.waves = 1.2; P.lift = 44 * I + 3 * I * Math.sin(ph * 2); P.head = 20 * I + 4 * Math.sin(ph + 1); P.glow = 1; P.wind = 0.3; return P; } }
  ],
  pose(t, I) { const P = S0(); P.amp = 13 * I; P.phase = t / 1.0 * TAU; P.waves = 1.4; P.lift = 10 * I; P.head = 8 * I + 4 * Math.sin(t / 1.0 * TAU + 1); P.glow = 0.9; P.wind = 0.3; return P; }
});
def({
  id: 'run', name: 'Dash', key: 'Shift', dur: 0.6, loop: true, types: ['serpent'], move: I => 90 * I,
  pose(t, I) { const P = S0(); P.amp = 18 * I; P.phase = t / 0.6 * TAU; P.waves = 1.5; P.lift = 4 * I; P.head = 12 * I; P.lunge = 3 * I * Math.sin(t / 0.6 * TAU * 2); P.glow = 1.1; P.wind = 1; return P; }
});
def({
  id: 'strike', name: 'Strike', key: 'J', dur: 0.8, loop: false, types: ['serpent'], trailBones: ['seg0', 'seg1'],
  pose(t, I) {
    const P = S0();
    P.lift = I * K(t, [[0, 14], [0.3, 48], [0.42, 4, 'snap'], [0.55, 6], [0.8, 14]]); P.lunge = I * K(t, [[0, 0], [0.3, -10], [0.42, 30, 'snap'], [0.55, 26], [0.8, 0]]);
    P.head = I * K(t, [[0, 8], [0.3, 12], [0.42, 26, 'snap'], [0.8, 8]]); P.amp = I * K(t, [[0, 4], [0.3, 6], [0.42, 0], [0.8, 4]]); P.phase = t * 6;
    P.glow = K(t, [[0, 1], [0.42, 1.9, 'snap'], [0.8, 1]]); P.trail = t > 0.34 && t < 0.46 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.42, type: 'impact', at: 'h0', amp: 3, n: 8, dmg: [20, 28] }]
});
def({
  id: 'cast', name: 'Spit', key: 'F', dur: 1.3, loop: false, types: ['serpent'], gatherAt: 'h0',
  pose(t, I) { const P = S0(); P.lift = I * K(t, [[0, 14], [0.4, 36], [0.8, 32], [0.9, 22], [1.3, 14]]); P.lunge = I * K(t, [[0, 0], [0.7, -8], [0.82, 10, 'snap'], [1.3, 0]]); P.head = I * K(t, [[0, 8], [0.7, 0], [0.82, 16, 'snap'], [1.3, 8]]); P.amp = 4 * I; P.phase = t * 5; P.glow = K(t, [[0, 1], [0.8, 2.2], [1.3, 1]]); return P; },
  gather: t => (t > 0.2 && t < 0.78) ? 70 : 0, events: [{ t: 0.82, type: 'cast', at: 'h0', dmg: [24, 34] }]
});
def({
  id: 'rear', name: 'Rear up', key: 'U', dur: 1.8, loop: false, types: ['serpent'],
  pose(t, I) {
    const P = S0(); const sw = t > 0.5 && t < 1.4 ? Math.sin((t - 0.5) * 8) : 0;
    P.lift = I * K(t, [[0, 14], [0.45, 78, 'out'], [1.4, 74], [1.8, 14]]); P.liftLen = 0.6; P.head = I * (K(t, [[0, 8], [0.45, 30], [1.4, 28], [1.8, 8]]) + sw * 5);
    P.amp = 4 * I + sw * 3; P.phase = t * 4; P.glow = K(t, [[0, 1], [0.45, 2.2], [1.4, 2], [1.8, 1]]);
    return P;
  },
  events: [{ t: 0.45, type: 'roar' }], emit: t => (t > 0.5 && t < 1.3) ? 40 : 0
});

/* ---------- winged (poses are relative to the hover height) ---------- */
const W0 = () => BODY.flyer.p0();
function flap(P, ph, amp, I, base = 6) { const s = Math.sin(ph); P.wL1 = base + amp * I * s; P.wR1 = -P.wL1; P.wL2 = 0.55 * amp * I * Math.sin(ph - 0.7); P.wR2 = -P.wL2; P.wsx = 1 - 0.1 * Math.max(0, s); P.y += -5 * I * Math.sin(ph + PI); }
def({
  id: 'idle', name: 'Hover', key: 'I', dur: 0.8, loop: true, types: ['flyer'],
  variants: [
    { id: 'flutter', name: 'Flutter', desc: 'Quick small flaps. Bats, birds, fairies.', feel: ['standard', 'nimble', 'bouncy', 'stealth', 'front'] },
    { id: 'heavy', name: 'Heavy flap', desc: 'Slow, powerful wingbeats with a big rise and fall. Dragons, gargoyles.', feel: ['heavy', 'heroic'], dur: 1.4,
      pose(t, I) { const P = W0(); const ph = t / 1.4 * TAU; flap(P, ph, 40, I, 10); P.y += -4 * I * Math.sin(ph + PI); P.legL = 7 * Math.sin(ph - 1); P.legR = -7 * Math.sin(ph - 1.2); P.tail = 9 * Math.sin(ph - 1.5); P.head = 3 * Math.sin(ph - 0.5); P.body = 3 * Math.sin(ph - 0.3); P.glow = 0.85 + 0.25 * Math.sin(ph); P.wind = 0.4 + 0.3 * Math.sin(ph); return P; } }
  ],
  pose(t, I) { const P = W0(); const ph = t / 0.8 * TAU; flap(P, ph, 26, I); P.legL = 5 * Math.sin(ph - 1); P.legR = -5 * Math.sin(ph - 1.2); P.tail = 6 * Math.sin(ph - 1.5); P.head = 2 * Math.sin(ph - 0.5); P.glow = 0.8 + 0.2 * Math.sin(ph); return P; }
});
def({
  id: 'walk', name: 'Fly', key: 'W', dur: 0.6, loop: true, types: ['flyer'], move: I => 70 * I,
  pose(t, I) { const P = W0(); const ph = t / 0.6 * TAU; flap(P, ph, 30, I); P.body = 12 * I; P.head = -8 * I; P.legL = 18 * I; P.legR = 14 * I; P.tail = 16 * I + 6 * Math.sin(ph - 1.5); P.glow = 1; P.wind = 0.6; return P; }
});
def({
  id: 'run', name: 'Glide', key: 'Shift', dur: 1.2, loop: true, types: ['flyer'], move: I => 150 * I,
  pose(t, I) { const P = W0(); const ph = t / 1.2 * TAU; P.wL1 = 4 + 3 * Math.sin(ph); P.wR1 = -P.wL1; P.wL2 = -6; P.wR2 = 6; P.body = 20 * I; P.head = -14 * I; P.y = 6 * I + 3 * Math.sin(ph); P.legL = 30 * I; P.legR = 26 * I; P.tail = 22 * I; P.glow = 1.1; P.wind = 1; return P; }
});
def({
  id: 'dive', name: 'Dive attack', key: 'J', dur: 1.3, loop: false, types: ['flyer'], trailBones: ['legL', 'legR'],
  pose(t, I) {
    const P = W0(); const ph = t / 0.3 * TAU;
    P.y = I * K(t, [[0, 0], [0.3, -22], [0.62, 22, 'in'], [0.72, 20], [1.3, 0]]); P.x = I * K(t, [[0, 0], [0.3, -8], [0.62, 30, 'in'], [1.0, 12], [1.3, 0]]);
    const fold = K(t, [[0, 0], [0.25, 0], [0.35, 1], [0.62, 1], [0.75, 0]]);
    const f = t < 0.3 || t > 0.72 ? Math.sin(ph) : 0;
    P.wL1 = lerp(6 + 28 * I * f, 70 * I, fold); P.wR1 = -P.wL1; P.wL2 = lerp(14 * I * f, 55 * I, fold); P.wR2 = -P.wL2;
    P.body = I * K(t, [[0, 0], [0.3, -8], [0.62, 28, 'in'], [0.8, 4], [1.3, 0]]); P.head = I * K(t, [[0, 0], [0.62, -12], [1.3, 0]]);
    P.legL = I * K(t, [[0, 0], [0.5, 10], [0.62, -40, 'snap'], [0.9, 0]]); P.legR = I * K(t, [[0, 0], [0.5, 10], [0.62, -36, 'snap'], [0.9, 0]]);
    P.glow = K(t, [[0, 1], [0.62, 2, 'in'], [1.3, 1]]); P.wind = K(t, [[0, 0], [0.4, 0.4], [0.62, 1.2], [0.8, 0]]); P.trail = t > 0.5 && t < 0.66 ? 1 : 0;
    return P;
  },
  events: [{ t: 0.62, type: 'impact', at: 'ftR', amp: 5, n: 14, dmg: [30, 42] }]
});
def({
  id: 'claw', name: 'Talon strike', key: 'K', dur: 0.9, loop: false, types: ['flyer'], trailBones: ['legL', 'legR'],
  pose(t, I) { const P = W0(); flap(P, t / 0.45 * TAU, 22, I, K(t, [[0, 6], [0.3, 30], [0.5, 10]])); P.body = I * K(t, [[0, 0], [0.3, -14], [0.45, 6, 'snap'], [0.9, 0]]); P.legL = I * K(t, [[0, 0], [0.3, 20], [0.45, -50, 'snap'], [0.9, 0]]); P.legR = I * K(t, [[0, 0], [0.3, 16], [0.45, -46, 'snap'], [0.9, 0]]); P.x = I * K(t, [[0, 0], [0.45, 10, 'snap'], [0.9, 0]]); P.glow = K(t, [[0, 1], [0.45, 1.8], [0.9, 1]]); P.trail = t > 0.36 && t < 0.5 ? 1 : 0; return P; },
  events: [{ t: 0.45, type: 'impact', at: 'ftR', amp: 3, n: 8, dmg: [18, 26] }]
});
def({
  id: 'cast', name: 'Breath bolt', key: 'F', dur: 1.2, loop: false, types: ['flyer'], gatherAt: 'headTop',
  pose(t, I) { const P = W0(); flap(P, t / 0.6 * TAU, 18, I); P.body = I * K(t, [[0, 0], [0.6, -10], [0.72, 8, 'snap'], [1.2, 0]]); P.head = I * K(t, [[0, 0], [0.6, -10], [0.72, 10, 'snap'], [1.2, 0]]); P.glow = K(t, [[0, 1], [0.7, 2.2], [1.2, 1]]); return P; },
  gather: t => (t > 0.15 && t < 0.68) ? 70 : 0, events: [{ t: 0.72, type: 'cast', at: 'headTop', dmg: [24, 34] }]
});
def({
  id: 'screech', name: 'Screech', key: 'R', dur: 1.7, loop: false, types: ['flyer'],
  pose(t, I) { const P = W0(); const tr = t > 0.45 && t < 1.3 ? Math.sin(t * 70) : 0; P.wL1 = I * K(t, [[0, 6], [0.35, -10], [0.45, 40, 'snap'], [1.3, 38], [1.7, 6]]) + tr; P.wR1 = -P.wL1; P.wL2 = I * K(t, [[0, 0], [0.45, 20, 'snap'], [1.3, 18], [1.7, 0]]); P.wR2 = -P.wL2; P.head = I * K(t, [[0, 0], [0.35, 6], [0.45, -14, 'snap'], [1.3, -12], [1.7, 0]]); P.body = I * K(t, [[0, 0], [0.45, -6], [1.7, 0]]); P.y = I * K(t, [[0, 0], [0.45, -8], [1.7, 0]]); P.glow = K(t, [[0, 1], [0.45, 2.3, 'snap'], [1.3, 2.1], [1.7, 1]]); return P; },
  events: [{ t: 0.45, type: 'roar' }], emit: t => (t > 0.5 && t < 1.25) ? 60 : 0
});
def({
  id: 'death', name: 'Fall', key: 'X', dur: 3.4, loop: false, crumbleT: 1.1, special: 'crumble', types: ['flyer'],
  pose(t, I) { const P = W0(); const f = t < 0.3 ? Math.sin(t * 30) : 0; P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]); P.y = I * K(t, [[0, 0], [0.3, -6], [1.05, 26, 'in'], [1.1, 24]]); P.rot = I * K(t, [[0, 0], [1.05, 20, 'in']]); P.rotPx = 0; P.wL1 = I * K(t, [[0, 6], [0.3, 20 * (1 + f)], [1.05, -40, 'in']]); P.wR1 = -P.wL1; P.wL2 = I * K(t, [[0, 0], [1.05, -30]]); P.wR2 = -P.wL2; P.glow = K(t, [[0, 1.5], [1.1, 0.1]]); P.alpha = t < 1.1 ? 1 : 0; return P; },
  events: [{ t: 0.02, type: 'hit', amp: 5 }, { t: 1.1, type: 'crumble', amp: 7 }]
});

/* ---------- blob ---------- */
const B0 = () => BODY.blob.p0();
function hop(P, t, dur, H, I) {
  const u = t / dur; let k, air = false;
  if (u < 0.25) k = Ease.io(u / 0.25);
  else if (u < 0.8) { air = true; const a = (u - 0.25) / 0.55; P.y = -H * I * 4 * a * (1 - a); k = a < 0.15 ? lerp(1, -0.7, a / 0.15) : -0.7 * (1 - (a - 0.15) / 0.85); }
  else k = Math.sin((u - 0.8) / 0.2 * PI);
  P.bsy = 1 - 0.16 * I * k; P.bsx = 1 + 0.14 * I * k; return air;
}
def({
  id: 'idle', name: 'Idle', key: 'I', dur: 1.6, loop: true, types: ['blob'],
  pose(t, I) { const P = B0(); const ph = t / 1.6 * TAU; P.bsy = 1 + 0.04 * I * Math.sin(ph); P.bsx = 1 - 0.035 * I * Math.sin(ph); P.wob = 3 * I * Math.sin(ph + 1); P.tsy = 1 + 0.03 * I * Math.sin(ph + 0.6); P.sideL = 3 * I * Math.sin(ph + 0.4); P.sideR = -P.sideL; P.glow = 0.8 + 0.2 * Math.sin(ph); return P; }
});
def({
  id: 'walk', name: 'Hop', key: 'W', dur: 0.9, loop: true, types: ['blob'], move: I => 40 * I,
  variants: [
    { id: 'hop', name: 'Hop', desc: 'Squash, spring and splat forward.', feel: ['standard', 'bouncy', 'nimble', 'heroic', 'front'] },
    { id: 'ooze', name: 'Ooze', desc: 'Stays on the ground and slides forward in rippling waves.', feel: ['heavy', 'stealth'], dur: 1.2, move: I => 30 * I,
      pose(t, I) { const P = B0(); const ph = t / 1.2 * TAU; const s = Math.sin(ph);
        P.bsx = 1 + 0.1 * I * s; P.bsy = 1 - 0.09 * I * s; P.lean = 5 * I * Math.sin(ph - 0.8); P.wob = 4 * I * Math.sin(ph - 1.6); P.tsy = 1 + 0.04 * I * Math.sin(ph - 1.2);
        P.sideL = 4 * I * Math.sin(ph + 0.5); P.sideR = -4 * I * Math.sin(ph + 1.1); P.glow = 0.9 + 0.1 * s; P.wind = 0.2; return P; },
      events: [{ t: 0.15, type: 'step', at: 'base', amp: 0.4 }] }
  ],
  pose(t, I) { const P = B0(); const air = hop(P, t, 0.9, 16, I); P.lean = air ? 6 * I : 0; P.wob = air ? -6 * I : 3 * Math.sin(t * 20) * (t / 0.9 > 0.8 ? 1 : 0); P.sideL = air ? 10 * I : 0; P.sideR = -P.sideL; P.wind = 0.3; return P; },
  events: [{ t: 0.72, type: 'step', at: 'base', amp: 1 }]
});
def({
  id: 'run', name: 'Bounce', key: 'Shift', dur: 0.6, loop: true, types: ['blob'], move: I => 95 * I,
  pose(t, I) { const P = B0(); const air = hop(P, t, 0.6, 26, I); P.lean = air ? 10 * I : 0; P.wob = air ? -10 * I : 0; P.sideL = air ? 16 * I : 0; P.sideR = -P.sideL; P.wind = 1; return P; },
  events: [{ t: 0.48, type: 'step', at: 'base', amp: 1.6 }]
});
def({
  id: 'jump', name: 'Big jump', key: 'Space', dur: 1.2, loop: false, types: ['blob'], airborne: t => t > 0.3 && t < 0.96,
  pose(t, I) { const P = B0(); hop(P, t, 1.2, 64, I); P.wob = I * K(t, [[0, 0], [0.4, -10], [0.9, 8], [1.2, 0]]); P.sideL = I * K(t, [[0, 0], [0.4, 20], [0.9, -10], [1.2, 0]]); P.sideR = -P.sideL; return P; },
  events: [{ t: 0.3, type: 'launch' }, { t: 0.96, type: 'land', amp: 4 }]
});
def({
  id: 'slam', name: 'Body slam', key: 'L', dur: 1.3, loop: false, types: ['blob'],
  pose(t, I) {
    const P = B0();
    P.y = I * K(t, [[0, 0], [0.25, 4], [0.6, -60, 'out'], [0.8, 0, 'in3'], [1.3, 0]]);
    P.bsy = K(t, [[0, 1], [0.25, 1 - 0.2 * I], [0.4, 1 + 0.15 * I], [0.6, 1], [0.8, 1 + 0.1 * I], [0.84, 1 - 0.42 * I, 'snap'], [1.0, 1 + 0.08 * I], [1.3, 1]]);
    P.bsx = K(t, [[0, 1], [0.25, 1 + 0.18 * I], [0.4, 1 - 0.1 * I], [0.6, 1], [0.8, 1 - 0.05 * I], [0.84, 1 + 0.45 * I, 'snap'], [1.0, 1 - 0.05 * I], [1.3, 1]]);
    P.sideL = I * K(t, [[0, 0], [0.6, 20], [0.84, -10], [1.3, 0]]); P.sideR = -P.sideL; P.glow = K(t, [[0, 1], [0.84, 2.2, 'snap'], [1.3, 1]]);
    return P;
  },
  events: [{ t: 0.25, type: 'launch' }, { t: 0.84, type: 'slam', amp: 7, dmg: [35, 50] }]
});
def({
  id: 'lunge', name: 'Lunge', key: 'J', dur: 0.8, loop: false, types: ['blob'],
  pose(t, I) { const P = B0(); P.x = I * K(t, [[0, 0], [0.3, -6], [0.42, 18, 'snap'], [0.8, 0]]); P.lean = I * K(t, [[0, 0], [0.3, -8], [0.42, 16, 'snap'], [0.8, 0]]); P.bsx = K(t, [[0, 1], [0.3, 0.9], [0.42, 1.2, 'snap'], [0.8, 1]]); P.bsy = K(t, [[0, 1], [0.3, 1.08], [0.42, 0.88, 'snap'], [0.8, 1]]); P.sideR = I * K(t, [[0, 0], [0.42, -18, 'snap'], [0.8, 0]]); P.glow = K(t, [[0, 1], [0.42, 1.8], [0.8, 1]]); return P; },
  events: [{ t: 0.42, type: 'impact', at: 'right', amp: 3, n: 8, dmg: [16, 24] }]
});
def({
  id: 'cast', name: 'Spit', key: 'F', dur: 1.1, loop: false, types: ['blob'], gatherAt: 'top',
  pose(t, I) { const P = B0(); P.tsx = K(t, [[0, 1], [0.6, 1.2], [0.7, 0.9, 'snap'], [1.1, 1]]); P.tsy = K(t, [[0, 1], [0.6, 1.22], [0.7, 0.85, 'snap'], [1.1, 1]]); P.wob = I * K(t, [[0, 0], [0.6, -8], [0.7, 12, 'snap'], [1.1, 0]]); P.bsy = K(t, [[0, 1], [0.7, 0.9, 'snap'], [1.1, 1]]); P.glow = K(t, [[0, 1], [0.65, 2.2], [1.1, 1]]); return P; },
  gather: t => (t > 0.1 && t < 0.65) ? 60 : 0, events: [{ t: 0.7, type: 'cast', at: 'top', dmg: [20, 30] }]
});
def({
  id: 'death', name: 'Splat', key: 'X', dur: 3.2, loop: false, crumbleT: 0.9, special: 'crumble', types: ['blob'],
  pose(t, I) { const P = B0(); P.flash = K(t, [[0, 0], [0.02, 1, 'lin'], [0.2, 0]]); P.bsy = K(t, [[0, 1], [0.15, 1.15], [0.85, 0.3, 'in']]); P.bsx = K(t, [[0, 1], [0.15, 0.9], [0.85, 1.6, 'in']]); P.glow = K(t, [[0, 1.5], [0.9, 0.1]]); P.alpha = t < 0.9 ? 1 : 0; return P; },
  events: [{ t: 0.02, type: 'hit', amp: 4 }, { t: 0.9, type: 'crumble', amp: 6 }]
});

ANIMS_READY = true; setBodyType('humanoid');
