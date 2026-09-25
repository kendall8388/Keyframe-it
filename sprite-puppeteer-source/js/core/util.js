'use strict';
/* Math, easing, keyframes and 2D matrices shared by everything. */
/* ================= utils ================= */
const PI = Math.PI, TAU = PI * 2, D2R = PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const Ease = {
  lin: t => t, in: t => t * t, out: t => 1 - (1 - t) * (1 - t), io: t => t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t),
  in3: t => t * t * t, out3: t => 1 - (1 - t) ** 3, io3: t => t < .5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2,
  // 'snap' is the strike ease; with overshoot on it sails past the pose and settles back (follow-through)
  snap: t => 1 - (1 - t) ** 4 + (typeof ANIM_OPTS !== 'undefined' ? ANIM_OPTS.overshoot : 0) * 0.22 * Math.sin(PI * t * t), back: t => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; }, hold: t => t < 1 ? 0 : 1
};
/* keyframe track: [[time, value, ease-into-this-key], ...] */
function K(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t <= k[0]) { const p = keys[i - 1]; const u = (t - p[0]) / ((k[0] - p[0]) || 1); return p[1] + (k[1] - p[1]) * Ease[k[2] || 'io'](u); }
  }
  return keys[keys.length - 1][1];
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const dith = (x, y) => BAYER[((y & 3) << 2) | (x & 3)];
const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

/* 2D affine [a,b,c,d,e,f]: x' = a x + c y + e ; y' = b x + d y + f */
const M = {
  mul(m, n) { return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; },
  local(hx, hy, deg, sx = 1, sy = 1) {
    const r = deg * D2R, c = Math.cos(r), s = Math.sin(r);
    const a = c * sx, b = s * sx, cc = -s * sy, d = c * sy;
    return [a, b, cc, d, hx - (a * hx + cc * hy), hy - (b * hx + d * hy)];
  },
  ap(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
};
