// Putting the palette on the picture: each pixel → a palette index (-1 = transparent), with
// optional dithering. Ordered dithers are tied to the pixel's position in the frame, so a still
// area dithers the same way in every frame of an animation (no shimmer). Error diffusion is
// smoother on stills but crawls when animated.
import { LIN, linToLab } from './color.js';

function bayer(n) {
  let m = [[0]];
  while (m.length < n) {
    const s = m.length, out = Array.from({ length: s * 2 }, () => new Array(s * 2));
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = m[y][x] * 4;
      out[y][x] = v; out[y][x + s] = v + 2; out[y + s][x] = v + 3; out[y + s][x + s] = v + 1;
    }
    m = out;
  }
  const t = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) t[y * n + x] = (m[y][x] + 0.5) / (n * n);
  return t;
}
const MATRICES = { bayer2: [2, bayer(2)], bayer4: [4, bayer(4)], bayer8: [8, bayer(8)],
  // two-tone checks only: the classic 50% pixel-art dither, nothing finer
  checker: [2, Float32Array.from([0.25, 0.75, 0.75, 0.25])] };
export const DITHERS = ['none', 'checker', 'bayer2', 'bayer4', 'bayer8', 'fs', 'atkinson'];

/** Oklab of every pixel, flat */
export function toLab(img) {
  const n = img.w * img.h, out = new Float32Array(n * 3), d = img.data, cache = new Map(), t = new Float32Array(3);
  for (let p = 0; p < n; p++) {
    const i = p * 4, k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = cache.get(k);
    if (!v) { linToLab(LIN[d[i]], LIN[d[i + 1]], LIN[d[i + 2]], t); v = [t[0], t[1], t[2]]; cache.set(k, v); }
    out[p * 3] = v[0]; out[p * 3 + 1] = v[1]; out[p * 3 + 2] = v[2];
  }
  return out;
}

/** Where dithering is welcome: 1 in smooth areas (gradients, skies), 0 on edges and busy texture. */
export function smoothMask(img, lab) {
  const { w, h, data } = img;
  const m = new Float32Array(w * h);
  const diff = (p, q) => { const a = lab[p * 3] - lab[q * 3], b = lab[p * 3 + 1] - lab[q * 3 + 1], c = lab[p * 3 + 2] - lab[q * 3 + 2]; return Math.sqrt(a * a + b * b + c * c); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (data[p * 4 + 3] < 128) continue;
    let c = 0;
    if (x > 0 && data[(p - 1) * 4 + 3] >= 128) c = Math.max(c, diff(p, p - 1));
    if (x < w - 1 && data[(p + 1) * 4 + 3] >= 128) c = Math.max(c, diff(p, p + 1));
    if (y > 0 && data[(p - w) * 4 + 3] >= 128) c = Math.max(c, diff(p, p - w));
    if (y < h - 1 && data[(p + w) * 4 + 3] >= 128) c = Math.max(c, diff(p, p + w));
    m[p] = c <= 0.035 ? 1 : c >= 0.1 ? 0 : (0.1 - c) / 0.065;
  }
  // shrink the smooth areas by a pixel so edges stay clean
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = m[y * w + x];
    if (x > 0) v = Math.min(v, m[y * w + x - 1]);
    if (x < w - 1) v = Math.min(v, m[y * w + x + 1]);
    if (y > 0) v = Math.min(v, m[(y - 1) * w + x]);
    if (y < h - 1) v = Math.min(v, m[(y + 1) * w + x]);
    out[y * w + x] = v;
  }
  return out;
}

/** For one colour: its nearest palette colour c1, a partner c2 and how far towards c2 it sits
 * (0..1). Mixing far-apart colours is penalised, so a skin tone isn't dithered out of black and
 * white when a closer pair exists. */
function pairFor(pal, L, a, b) {
  const lab = pal.lab, n = pal.n;
  let c1 = 0, d1 = Infinity;
  for (let i = 0; i < n; i++) {
    const x = lab[i * 3] - L, y = lab[i * 3 + 1] - a, z = lab[i * 3 + 2] - b, d = x * x + y * y + z * z;
    if (d < d1) { d1 = d; c1 = i; }
  }
  let c2 = c1, bt = 0, be = d1;
  const L1 = lab[c1 * 3], a1 = lab[c1 * 3 + 1], b1 = lab[c1 * 3 + 2];
  const px = L - L1, py = a - a1, pz = b - b1;
  for (let i = 0; i < n; i++) {
    if (i === c1) continue;
    const vx = lab[i * 3] - L1, vy = lab[i * 3 + 1] - a1, vz = lab[i * 3 + 2] - b1;
    const vv = vx * vx + vy * vy + vz * vz;
    if (vv < 1e-9) continue;
    let t = (px * vx + py * vy + pz * vz) / vv;
    if (t <= 0) continue;
    if (t > 1) t = 1;
    const ex = px - t * vx, ey = py - t * vy, ez = pz - t * vz;
    const e = ex * ex + ey * ey + ez * ez + 0.3 * t * (1 - t) * vv * (Math.sqrt(vv) / 0.15);
    if (e < be) { be = e; c2 = i; bt = t; }
  }
  return [c1, c2, bt];
}

/**
 * img → Int16Array of palette indices (-1 = transparent).
 * o: { dither, strength 0..1, mask (Float32Array | null), lab (precomputed), prev: { lab, idx } | null, stable (Oklab tolerance) }
 */
export function mapToPalette(img, pal, o = {}) {
  const { w, h, data } = img;
  const n = w * h;
  const lab = o.lab || toLab(img);
  const idx = new Int16Array(n).fill(-1);
  const dither = o.dither || 'none', s = Math.max(0.01, Math.min(1, o.strength ?? 1)), mask = o.mask || null;
  const prev = o.prev && o.prev.idx.length === n ? o.prev : null, st2 = (o.stable || 0) ** 2;
  const keep = (p) => {
    if (!prev || prev.idx[p] < 0 || !st2) return false;
    const x = lab[p * 3] - prev.lab[p * 3], y = lab[p * 3 + 1] - prev.lab[p * 3 + 1], z = lab[p * 3 + 2] - prev.lab[p * 3 + 2];
    if (x * x + y * y + z * z > st2) return false;
    idx[p] = prev.idx[p];
    return true;
  };

  if (dither === 'fs' || dither === 'atkinson') {
    // error diffusion in Oklab, serpentine
    const err = new Float32Array(n * 3);
    const spread = dither === 'fs'
      ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
      : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
    const near = (L, a, b) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < pal.n; i++) { const x = pal.lab[i * 3] - L, y = pal.lab[i * 3 + 1] - a, z = pal.lab[i * 3 + 2] - b, d = x * x + y * y + z * z; if (d < bd) { bd = d; best = i; } }
      return best;
    };
    for (let y = 0; y < h; y++) {
      const rtl = y & 1;
      for (let k = 0; k < w; k++) {
        const x = rtl ? w - 1 - k : k, p = y * w + x;
        if (data[p * 4 + 3] < 128) continue;
        if (keep(p)) continue;
        const amt = s * (mask ? mask[p] : 1);
        const cap = 0.12;
        const L = lab[p * 3] + Math.max(-cap, Math.min(cap, err[p * 3] * amt));
        const a = lab[p * 3 + 1] + Math.max(-cap, Math.min(cap, err[p * 3 + 1] * amt));
        const b = lab[p * 3 + 2] + Math.max(-cap, Math.min(cap, err[p * 3 + 2] * amt));
        const c = near(L, a, b);
        idx[p] = c;
        const eL = L - pal.lab[c * 3], ea = a - pal.lab[c * 3 + 1], eb = b - pal.lab[c * 3 + 2];
        for (const [dx, dy, f] of spread) {
          const xx = x + (rtl ? -dx : dx), yy = y + dy;
          if (xx < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (data[q * 4 + 3] < 128) continue;
          err[q * 3] += eL * f; err[q * 3 + 1] += ea * f; err[q * 3 + 2] += eb * f;
        }
      }
    }
    return idx;
  }

  const mat = MATRICES[dither] || null;
  const cache = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4;
    if (data[i + 3] < 128) continue;
    if (keep(p)) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let pr = cache.get(key);
    if (!pr) { pr = pairFor(pal, lab[p * 3], lab[p * 3 + 1], lab[p * 3 + 2]); cache.set(key, pr); }
    if (!mat || pr[1] === pr[0]) { idx[p] = pr[0]; continue; }
    const amt = s * (mask ? mask[p] : 1);
    if (amt <= 0.001) { idx[p] = pr[0]; continue; }
    const t = Math.max(0, Math.min(1, (pr[2] - 0.5) / amt + 0.5));
    const [m, tm] = mat;
    idx[p] = t > tm[(y % m) * m + (x % m)] ? pr[1] : pr[0];
  }
  return idx;
}
