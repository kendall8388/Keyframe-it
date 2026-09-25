'use strict';
/* Effects: particle sim, event handlers (dust, sparks, orbs), crumble and dissolve fields. */
/* effects for the new events */
Object.assign(FX_EXTRA, {
  charge(sim, e, pos, ctx) { sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 60 * U, r1: 16 * U, flat: 0.16, col: pack(...ctx.tint), a: 0.8, age: 0, life: 0.6 }); },
  cast(sim, e, pos, ctx) {
    const { U, face, tint, rng } = ctx;
    sim.add({ type: 'orb', x: pos[0], y: pos[1], vx: face * 380 * U, vy: 0, r: 6 * U, col: pack(...tint), hot: pack(255, 255, 255), age: 0, life: 1.6, dmg: e.dmg });
    for (let i = 0; i < 14; i++) sim.add({ type: 'spark', x: pos[0], y: pos[1], vx: face * (80 + rng() * 200) * U, vy: (rng() - .5) * 180 * U, g: 60 * U, col: pack(...tint), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.3 + rng() * 0.3 });
    sim.shake(3 * ctx.I, 0.25);
  },
  cheer(sim, e, pos, ctx) { const { rng, tint } = ctx; for (let i = 0; i < 18; i++) sim.add({ type: 'spark', x: pos[0], y: pos[1], vx: (rng() - .5) * 200 * U, vy: -(60 + rng() * 200) * U, g: 300 * U, col: rng() < .5 ? pack(...tint) : pack(255, 226, 120), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.5 + rng() * 0.4 }); },
  blink(sim, e, pos, ctx) {
    const { rng, tint } = ctx; const B = APP.S.body;
    sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 8 * U, r1: 90 * U, flat: 0.16, col: pack(...tint), a: 1, age: 0, life: 0.45 });
    for (let i = 0; i < 30; i++) sim.add({ type: 'spark', x: ctx.pivotX + (rng() - .5) * 10 * U, y: ctx.ground - rng() * B.h * 1.2, vx: (rng() - .5) * 60 * U, vy: -(40 + rng() * 120) * U, g: -40 * U, col: pack(...tint), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.4 + rng() * 0.4 });
    sim.shake(2.5 * ctx.I, 0.2);
  },
  thud(sim, e, pos, ctx) {
    const { rng } = ctx; const B = APP.S.body; const back = -ctx.face;
    for (let i = 0; i < 16; i++) { const d = rng() * B.h * 0.9; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: ctx.pivotX + back * (d + B.w * 0.2), y: ctx.ground - 3 * U, vx: (rng() - .5) * 80 * U, vy: -rng() * 25 * U, r0: 3 * U, r1: (8 + rng() * 7) * U, a: 0.6, col: DUST, age: 0, life: 0.6 + rng() * 0.4 }); }
    for (let i = 0; i < 10; i++) sim.add({ type: 'rock', x: ctx.pivotX + back * rng() * B.h * 0.8, y: ctx.ground - 2, vx: (rng() - .5) * 120 * U, vy: -(100 + rng() * 150) * U, s: 1 + Math.floor(rng() * 2), col: ctx.rock(), age: 0, life: 1.2 });
    sim.shake((e.amp || 7) * ctx.I, 0.45);
  },
  dissolve(sim, e, pos, ctx) { sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 20 * U, r1: 130 * U, flat: 0.16, col: pack(...ctx.tint), a: 0.9, age: 0, life: 0.6 }); ctx.burst(50); }
});

/* dissolve field: pixels drift upward and fade, top first */
function buildDissolve(pixels, U, seed) {
  const rng = mulberry(seed); const n = pixels.length; let y0 = 1e9, y1 = -1e9;
  for (const p of pixels) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  const bh = Math.max(1, y1 - y0);
  const F = { n, x0: new Float32Array(n), y0: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), d: new Float32Array(n), life: new Float32Array(n), ph: new Float32Array(n), col: new Uint32Array(n), end: 0 };
  for (let i = 0; i < n; i++) {
    const p = pixels[i]; F.x0[i] = p[0]; F.y0[i] = p[1]; F.col[i] = p[2];
    F.d[i] = ((p[1] - y0) / bh) * 0.9 + rng() * 0.25; F.vx[i] = (rng() - .5) * 24 * U; F.vy[i] = -(25 + rng() * 55) * U; F.life[i] = 0.6 + rng() * 0.7; F.ph[i] = rng() * TAU;
    F.end = Math.max(F.end, F.d[i] + F.life[i]);
  }
  return F;
}
function drawDissolve(buf, F, tau, ox, oy, tint) {
  const hot = pack(Math.min(255, tint[0] + 60), Math.min(255, tint[1] + 60), Math.min(255, tint[2] + 60)), tc = pack(...tint);
  for (let i = 0; i < F.n; i++) {
    const t = tau - F.d[i];
    if (t < -0.12) { px(buf, F.x0[i] + ox, F.y0[i] + oy, F.col[i], 1); continue; }
    if (t < 0) { px(buf, F.x0[i] + ox, F.y0[i] + oy, hot, 1); continue; }
    const u = t / F.life[i]; if (u >= 1) continue;
    const x = F.x0[i] + F.vx[i] * t + Math.sin(t * 7 + F.ph[i]) * 3 * U, y = F.y0[i] + F.vy[i] * t - 12 * U * t * t;
    px(buf, x + ox, y + oy, u < 0.3 ? hot : tc, 1 - u);
  }
}



/* ================= particle sim ================= */
class Sim {
  constructor(seed) { this.seed = seed; this.reset(); }
  reset() { this.rng = mulberry(this.seed); this.p = []; this.shakes = []; this.time = 0; this.emitAcc = 0; }
  shake(amp, dur) { this.shakes.push({ t0: this.time, amp, dur, ph: this.rng() * 10 }); }
  shakeAt() {
    let x = 0, y = 0;
    for (const s of this.shakes) { const u = (this.time - s.t0) / s.dur; if (u < 0 || u > 1) continue; const k = s.amp * (1 - u) * (1 - u); const tt = this.time - s.t0; x += k * Math.sin(tt * 71 + s.ph); y += k * Math.sin(tt * 97 + s.ph * 1.7); }
    return [Math.round(x), Math.round(y)];
  }
  add(o) { if (this.p.length < 1500) this.p.push(o); }
  pop(p, U) { p.popped = true; p.age = p.life; for (let i = 0; i < 18; i++) { const a = this.rng() * TAU, v = (60 + this.rng() * 160) * U; this.add({ type: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 120 * U, col: p.col, hot: p.hot, s: 1, ph: this.rng() * 9, age: 0, life: 0.3 + this.rng() * 0.3 }); } this.shake(2, 0.15); }
  advance(dt, ground, U) {
    const n = Math.ceil(dt / (1 / 120) - 1e-6); if (n <= 0) return; const h = dt / n;
    for (let s = 0; s < n; s++) this.step(h, ground, U);
  }
  step(dt, ground, U) {
    this.time += dt;
    const g = 900 * U;
    for (const p of this.p) {
      p.age += dt;
      if (p.type === 'rock') {
        if (!p.rest) {
          p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.y >= ground - 0.5) { p.y = ground - 0.5; if (Math.abs(p.vy) < 60 * U) { p.rest = true; p.vy = 0; } else { p.vy = -p.vy * 0.32; p.vx *= 0.55; } }
        }
      } else if (p.type === 'dust') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.max(0, 1 - 2.4 * dt); p.vy *= Math.max(0, 1 - 1.5 * dt);
      } else if (p.type === 'spark') {
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.max(0, 1 - 1.2 * dt);
      } else if (p.type === 'orb') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (this.rng() < 0.6) this.add({ type: 'spark', x: p.x - p.vx * dt * this.rng(), y: p.y + (this.rng() - .5) * p.r, vx: -p.vx * 0.1 + (this.rng() - .5) * 40 * U, vy: (this.rng() - .5) * 40 * U, g: 0, col: p.col, hot: p.hot, s: 1, ph: this.rng() * 9, age: 0, life: 0.25 + this.rng() * 0.2 });
        if (!p.popped && p.age >= p.life - dt * 1.01) this.pop(p, U);
      }
    }
    this.p = this.p.filter(p => p.age < p.life);
    if (this.shakes.length > 8) this.shakes = this.shakes.filter(s => this.time - s.t0 < s.dur);
  }
  draw(buf, front, U, tint) {
    for (const p of this.p) {
      const u = p.age / p.life;
      if (p.type === 'ring') {
        const r = p.r0 + (p.r1 - p.r0) * Ease.out(u); const a = (1 - u) * p.a;
        ringArc(buf, p.x, p.y, r, r * p.flat, p.col, a, front, Math.max(1, Math.round(2 * U)));
        continue;
      }
      if (!front) continue;
      if (p.type === 'rock') { const a = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1; const s = p.s; for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) px(buf, p.x - s / 2 + xx, p.y - s + yy + 0.5, p.col, a); }
      else if (p.type === 'dust') {
        const r = 0.75 * p.r1 * Math.pow(Math.sin(PI * Math.min(1, 0.22 + u * 0.9)), 0.7); if (r < 0.6) continue;
        const a = u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45;
        disc(buf, p.x, p.y, r, u < 0.2 ? p.hi : u < 0.5 ? p.col : p.col2, a);
      }
      else if (p.type === 'orb') { const r = p.r * (1 + 0.12 * Math.sin(p.age * 40)); disc(buf, p.x, p.y, r, p.col, 1); disc(buf, p.x, p.y, r * 0.55, p.hot, 1); }
      else if (p.type === 'spark') { if (((p.age * 30 + p.ph) | 0) % 3 === 0 && u > 0.5) continue; px(buf, p.x, p.y, u < 0.3 ? p.hot : p.col, 1 - u * 0.6); if (p.s > 1) px(buf, p.x, p.y + 1, p.col, 0.8 - u); }
    }
  }
}

/* event handlers: spawn particles into ctl.sim at stage position */
const DUST = pack(104, 97, 92), DUST2 = pack(78, 73, 71), DUSTHI = pack(136, 128, 120);
const FX = {
  step(sim, e, pos, ctx) {
    const { U, I, rng } = ctx; const gy = ctx.ground;
    for (let i = 0; i < 5; i++) sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: pos[0] + (rng() - 0.5) * 30 * U, y: gy - 2 * U, vx: (rng() - 0.5) * 80 * U, vy: -rng() * 18 * U, r0: 2 * U, r1: (6 + rng() * 5) * U, a: 0.55, col: rng() < .5 ? DUST : DUST2, age: 0, life: 0.5 + rng() * 0.35 });
    for (let i = 0; i < 2; i++) sim.add({ type: 'rock', x: pos[0] + (rng() - 0.5) * 24 * U, y: gy - 2, vx: (rng() - 0.5) * 90 * U, vy: -(90 + rng() * 90) * U, s: 1 + (rng() < .3 ? 1 : 0), col: ctx.rock(), age: 0, life: 1.1 });
    sim.shake((e.amp || 1.6) * I, 0.2);
  },
  impact(sim, e, pos, ctx) {
    const { U, I, rng, face, tint } = ctx; const n = Math.round((e.n || 10) * (0.6 + 0.4 * I));
    for (let i = 0; i < n; i++) sim.add({ type: 'rock', x: pos[0], y: pos[1], vx: face * (60 + rng() * 170) * U + (rng() - .5) * 60 * U, vy: -(80 + rng() * 200) * U, s: 1 + Math.floor(rng() * 3 * Math.max(1, U)), col: ctx.rock(), age: 0, life: 1.2 + rng() * 0.8 });
    for (let i = 0; i < n; i++) sim.add({ type: 'spark', x: pos[0], y: pos[1], vx: face * (40 + rng() * 220) * U + (rng() - .5) * 120 * U, vy: (rng() - 0.7) * 220 * U, g: 300 * U, col: pack(...tint), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.25 + rng() * 0.35 });
    sim.shake((e.amp || 3) * I, 0.3);
  },
  slam(sim, e, pos, ctx) {
    const { U, I, rng, tint } = ctx; const gy = ctx.ground; const cx = ctx.pivotX;
    sim.add({ type: 'ring', x: cx, y: gy - 1, r0: 10 * U, r1: 190 * U * I, flat: 0.16, col: pack(...tint), a: 1, age: 0, life: 0.55 });
    sim.add({ type: 'ring', x: cx, y: gy - 1, r0: 6 * U, r1: 120 * U * I, flat: 0.16, col: pack(235, 225, 255), a: 0.8, age: 0, life: 0.4 });
    for (let i = 0; i < 16; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: cx + s * (20 + rng() * 90) * U, y: gy - 3 * U, vx: s * (60 + rng() * 160) * U, vy: -rng() * 30 * U, r0: 4 * U, r1: (10 + rng() * 10) * U, a: 0.6, col: rng() < .5 ? DUST : DUST2, age: 0, life: 0.7 + rng() * 0.5 }); }
    for (let i = 0; i < Math.round(30 * I); i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'rock', x: cx + s * (30 + rng() * 80) * U, y: gy - 2, vx: s * (30 + rng() * 150) * U, vy: -(150 + rng() * 280) * U, s: 1 + Math.floor(rng() * 3 * Math.max(1, U)), col: ctx.rock(), age: 0, life: 1.6 + rng() * 0.8 }); }
    for (let i = 0; i < 24; i++) sim.add({ type: 'spark', x: cx + (rng() - .5) * 160 * U, y: gy - 2, vx: (rng() - .5) * 90 * U, vy: -(80 + rng() * 200) * U, g: 60 * U, col: pack(...tint), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.5 + rng() * 0.6 });
    sim.shake((e.amp || 9) * I, 0.55);
  },
  launch(sim, e, pos, ctx) {
    const { U, rng } = ctx;
    for (let i = 0; i < 8; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: ctx.pivotX + s * (10 + rng() * 50) * U, y: ctx.ground - 2 * U, vx: s * (30 + rng() * 60) * U, vy: -rng() * 20 * U, r0: 3 * U, r1: (7 + rng() * 5) * U, a: 0.5, col: DUST, age: 0, life: 0.5 }); }
  },
  land(sim, e, pos, ctx) {
    const { U, I, rng, tint } = ctx;
    sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 20 * U, r1: 110 * U, flat: 0.16, col: pack(...tint), a: 0.7, age: 0, life: 0.4 });
    for (let i = 0; i < 12; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: ctx.pivotX + s * (20 + rng() * 70) * U, y: ctx.ground - 3 * U, vx: s * (50 + rng() * 120) * U, vy: -rng() * 25 * U, r0: 3 * U, r1: (9 + rng() * 7) * U, a: 0.6, col: rng() < .5 ? DUST : DUST2, age: 0, life: 0.6 + rng() * 0.4 }); }
    for (let i = 0; i < 8; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'rock', x: ctx.pivotX + s * (20 + rng() * 60) * U, y: ctx.ground - 2, vx: s * (40 + rng() * 100) * U, vy: -(120 + rng() * 160) * U, s: 1 + Math.floor(rng() * 2), col: ctx.rock(), age: 0, life: 1.3 }); }
    sim.shake((e.amp || 5) * I, 0.35);
  },
  hit(sim, e, pos, ctx) {
    const { U, I, rng, face, tint } = ctx; const c = ctx.chest;
    for (let i = 0; i < 9; i++) sim.add({ type: 'rock', x: c[0] + (rng() - .5) * 30 * U, y: c[1] + (rng() - .5) * 30 * U, vx: -face * (60 + rng() * 140) * U, vy: -(60 + rng() * 150) * U, s: 1 + Math.floor(rng() * 2), col: ctx.rock(), age: 0, life: 1.2 });
    for (let i = 0; i < 10; i++) sim.add({ type: 'spark', x: c[0] + face * 20 * U, y: c[1], vx: -face * (60 + rng() * 200) * U, vy: (rng() - .6) * 160 * U, g: 200 * U, col: pack(255, 240, 220), hot: pack(255, 255, 255), s: 1, ph: rng() * 9, age: 0, life: 0.25 + rng() * 0.2 });
    sim.shake((e.amp || 4) * I, 0.25);
  },
  roar(sim, e, pos, ctx) {
    const { U, I, rng, tint } = ctx; const c = ctx.chest;
    sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 20 * U, r1: 160 * U, flat: 0.16, col: pack(...tint), a: 0.8, age: 0, life: 0.7 });
    ctx.burst(40);
    for (let i = 0; i < 10; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: ctx.pivotX + s * (30 + rng() * 60) * U, y: ctx.ground - 2 * U, vx: s * (40 + rng() * 80) * U, vy: -rng() * 20 * U, r0: 3 * U, r1: (8 + rng() * 6) * U, a: 0.5, col: DUST, age: 0, life: 0.7 }); }
    sim.shake(2.5 * I, 0.95);
  },
  crumble(sim, e, pos, ctx) {
    const { U, I, rng } = ctx;
    for (let i = 0; i < 26; i++) { const s = rng() < .5 ? -1 : 1; sim.add({ type: 'dust', col2: DUST2, hi: DUSTHI, x: ctx.pivotX + (rng() - .5) * 180 * U, y: ctx.ground - rng() * 120 * U, vx: s * (20 + rng() * 90) * U, vy: -(10 + rng() * 30) * U, r0: 5 * U, r1: (12 + rng() * 12) * U, a: 0.55, col: rng() < .5 ? DUST : DUST2, age: 0, life: 1.1 + rng() * 0.8 }); }
    sim.shake((e.amp || 8) * I, 0.7);
  },
  assembled(sim, e, pos, ctx) {
    const { U, tint } = ctx;
    sim.add({ type: 'ring', x: ctx.pivotX, y: ctx.ground - 1, r0: 30 * U, r1: 150 * U, flat: 0.16, col: pack(...tint), a: 1, age: 0, life: 0.6 });
    ctx.burst(60);
    sim.shake((e.amp || 6) * ctx.I, 0.4);
  }
};
Object.assign(FX, FX_EXTRA);

/* ================= crumble field (pure function of time) ================= */
function buildCrumble(pixels, U, seed) {
  // pixels: array of [x, y, col] relative to pivot (ground at y = 0)
  const rng = mulberry(seed); const n = pixels.length;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of pixels) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0), midX = (x0 + x1) / 2;
  const KC = clamp(Math.round(n / 320), 12, 170);
  const cs = []; for (let k = 0; k < KC; k++) { const p = pixels[Math.floor(rng() * n)]; cs.push({ x: p[0], y: p[1], vx: ((p[0] - midX) / bw) * 150 * U + (rng() - .5) * 70 * U, vy: -(30 + rng() * 110) * U * (0.4 + 0.6 * (1 - (p[1] - y0) / bh)), d: rng() * 0.12 + (1 - (p[1] - y0) / bh) * 0.05 }); }
  const g = 900 * U;
  const F = { n, x0: new Float32Array(n), y0: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), d: new Float32Array(n), tl: new Float32Array(n), lx: new Float32Array(n), ly: new Float32Array(n), keep: new Uint8Array(n), col: new Uint32Array(n), dim: new Uint32Array(n), end: 0 };
  const idx = [];
  for (let i = 0; i < n; i++) {
    const p = pixels[i]; let best = 0, bd = 1e18;
    for (let k = 0; k < KC; k++) { const dx = p[0] - cs[k].x, dy = p[1] - cs[k].y; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k; } }
    const c = cs[best];
    F.x0[i] = p[0]; F.y0[i] = p[1]; F.vx[i] = c.vx + (rng() - .5) * 14 * U; F.vy[i] = c.vy + (rng() - .5) * 14 * U; F.d[i] = c.d;
    F.col[i] = p[2]; const r = p[2] & 255, gg = (p[2] >> 8) & 255, b = (p[2] >> 16) & 255; const l = (r * .3 + gg * .59 + b * .11);
    F.dim[i] = pack((l * 0.55 + r * 0.2) | 0, (l * 0.52 + gg * 0.2) | 0, (l * 0.5 + b * 0.2) | 0);
    F.keep[i] = rng() < (0.13 + 0.12 * (1 - (p[1] - y0) / bh)) ? 1 : 0;
    const tl = (-F.vy[i] + Math.sqrt(F.vy[i] * F.vy[i] + 2 * g * Math.max(0, -1 - p[1]))) / g;
    F.tl[i] = tl; idx.push(i);
  }
  idx.sort((a, b) => (F.tl[a] + F.d[a]) - (F.tl[b] + F.d[b]));
  const hm = new Map();
  for (const i of idx) {
    const lx = Math.round(F.x0[i] + F.vx[i] * F.tl[i]); const h = hm.get(lx) || 0;
    const ly = -1 - h; F.lx[i] = lx; F.ly[i] = ly;
    if (F.keep[i]) hm.set(lx, h + 1);
    const tl = (-F.vy[i] + Math.sqrt(F.vy[i] * F.vy[i] + 2 * g * Math.max(0, ly - F.y0[i]))) / g;
    F.tl[i] = tl; F.lx[i] = F.x0[i] + F.vx[i] * tl;
    F.end = Math.max(F.end, F.d[i] + tl + (F.keep[i] ? 0.3 : 1.1));
  }
  F.g = g; return F;
}
function drawCrumble(buf, F, tau, ox, oy) {
  const g = F.g;
  for (let i = 0; i < F.n; i++) {
    const t = tau - F.d[i]; let x, y, col = F.col[i], a = 1;
    if (t <= 0) { x = F.x0[i]; y = F.y0[i]; }
    else if (t < F.tl[i]) { x = F.x0[i] + F.vx[i] * t; y = F.y0[i] + F.vy[i] * t + 0.5 * g * t * t; if (t > 0.15) col = F.dim[i]; }
    else { x = F.lx[i]; y = F.ly[i]; col = F.dim[i]; if (!F.keep[i]) { const u = (t - F.tl[i] - 0.1) / 0.9; if (u > 0) a = 1 - u; if (a <= 0) continue; } }
    px(buf, x + ox, y + oy, col, a);
  }
}
