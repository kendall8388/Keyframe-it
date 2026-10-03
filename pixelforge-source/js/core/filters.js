// Getting a picture ready before it is shrunk: colour adjustments, smoothing away photo noise
// and texture, and removing a plain background.
import { LIN, toByte, linToLab, labToLin } from './color.js';

/** Brightness / contrast / saturation / hue, done in Oklab so they don't shift hues or blow out.
 * adj: { brightness -1..1, contrast -1..1, saturation -1..1, hue degrees, gamma 0.5..2 } */
export function adjust(img, adj) {
  const br = adj.brightness || 0, ct = adj.contrast || 0, sat = adj.saturation || 0, hue = adj.hue || 0, gamma = adj.gamma || 1;
  if (!br && !ct && !sat && !hue && gamma === 1) return img;
  const cf = ct >= 0 ? 1 + ct * 2 : 1 + ct;  // -1 → flat grey, +1 → ×3
  const sf = 1 + sat;
  const ch = Math.cos(hue * Math.PI / 180), sh = Math.sin(hue * Math.PI / 180);
  const d = new Uint8ClampedArray(img.data), lab = new Float32Array(3), rgb = new Float32Array(3);
  const cache = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = cache.get(key);
    if (v === undefined) {
      linToLab(LIN[d[i]], LIN[d[i + 1]], LIN[d[i + 2]], lab);
      let L = lab[0];
      if (gamma !== 1) L = Math.pow(Math.max(0, L), 1 / gamma);
      L = (L - 0.55) * cf + 0.55 + br * 0.5;
      const a = (lab[1] * ch - lab[2] * sh) * sf, b = (lab[1] * sh + lab[2] * ch) * sf;
      labToLin(Math.max(0, Math.min(1, L)), a, b, rgb);
      v = (toByte(rgb[0]) << 16) | (toByte(rgb[1]) << 8) | toByte(rgb[2]);
      cache.set(key, v);
    }
    d[i] = v >> 16; d[i + 1] = (v >> 8) & 255; d[i + 2] = v & 255;
  }
  return { w: img.w, h: img.h, data: d };
}

/** Kuwahara filter: each pixel takes the mean of whichever of its four neighbouring squares is
 * smoothest. Flattens texture and noise into painterly patches while keeping edges sharp, which is
 * what makes photos and renders read as pixel art after shrinking. r: 1..4 */
export function kuwahara(img, r) {
  if (!r) return img;
  const { w, h, data } = img;
  // summed-area tables of luminance, luminance², and linear r, g, b (opaque pixels only) + count
  const W1 = w + 1, sz = W1 * (h + 1);
  const sL = new Float64Array(sz), sL2 = new Float64Array(sz), sR = new Float64Array(sz), sG = new Float64Array(sz), sB = new Float64Array(sz), sN = new Float64Array(sz);
  for (let y = 0; y < h; y++) {
    let aL = 0, aL2 = 0, aR = 0, aG = 0, aB = 0, aN = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] >= 128) {
        const r0 = LIN[data[i]], g0 = LIN[data[i + 1]], b0 = LIN[data[i + 2]];
        const l = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        aL += l; aL2 += l * l; aR += r0; aG += g0; aB += b0; aN++;
      }
      const o = (y + 1) * W1 + x + 1, u = y * W1 + x + 1;
      sL[o] = sL[u] + aL; sL2[o] = sL2[u] + aL2; sR[o] = sR[u] + aR; sG[o] = sG[u] + aG; sB[o] = sB[u] + aB; sN[o] = sN[u] + aN;
    }
  }
  const box = (t, x0, y0, x1, y1) => t[y1 * W1 + x1] - t[y0 * W1 + x1] - t[y1 * W1 + x0] + t[y0 * W1 + x0];
  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (data[i + 3] < 128) continue;
    let best = Infinity, br = 0, bg = 0, bb = 0;
    for (let q = 0; q < 4; q++) {
      const x0 = Math.max(0, q & 1 ? x : x - r), x1 = Math.min(w, (q & 1 ? x + r : x) + 1);
      const y0 = Math.max(0, q & 2 ? y : y - r), y1 = Math.min(h, (q & 2 ? y + r : y) + 1);
      const c = box(sN, x0, y0, x1, y1);
      if (c < 1) continue;
      const m = box(sL, x0, y0, x1, y1) / c, v = box(sL2, x0, y0, x1, y1) / c - m * m;
      if (v < best) { best = v; br = box(sR, x0, y0, x1, y1) / c; bg = box(sG, x0, y0, x1, y1) / c; bb = box(sB, x0, y0, x1, y1) / c; }
    }
    if (best < Infinity) { out[i] = toByte(br); out[i + 1] = toByte(bg); out[i + 2] = toByte(bb); }
  }
  return { w, h, data: out };
}

/** The picture's background colour: the most common colour round its border (by Oklab bucket),
 * or null when the border is already mostly transparent or too busy to be a plain background. */
export function borderColor(img) {
  const { w, h, data } = img;
  const buckets = new Map(), lab = new Float32Array(3);
  let total = 0, clear = 0;
  const visit = (x, y) => {
    const i = (y * w + x) * 4;
    total++;
    if (data[i + 3] < 128) { clear++; return; }
    linToLab(LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]], lab);
    const k = `${Math.round(lab[0] * 30)},${Math.round(lab[1] * 30)},${Math.round(lab[2] * 30)}`;
    const b = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    buckets.set(k, b);
  };
  for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { visit(0, y); visit(w - 1, y); }
  if (clear / total > 0.5) return null;
  let top = null;
  for (const b of buckets.values()) if (!top || b.n > top.n) top = b;
  if (!top || top.n / total < 0.25) return null;
  return [Math.round(top.r / top.n), Math.round(top.g / top.n), Math.round(top.b / top.n)];
}

/** Clear the background. mode 'auto': flood in from the border through anything close to the
 * border colour (so the same colour inside the subject is kept). mode 'color': clear that colour
 * everywhere. tol: Oklab distance, ~0.02 (exact) .. 0.25 (loose). */
export function removeBackground(img, { mode = 'auto', color = null, tol = 0.07 } = {}) {
  const bg = mode === 'color' && color ? color : borderColor(img);
  if (!bg) return { img, color: null };
  const { w, h, data } = img;
  const ref = new Float32Array(3), lab = new Float32Array(3);
  linToLab(LIN[bg[0]], LIN[bg[1]], LIN[bg[2]], ref);
  const t2 = tol * tol;
  const near = (p) => {
    const i = p * 4;
    if (data[i + 3] < 128) return true;
    linToLab(LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]], lab);
    const a = lab[0] - ref[0], b = lab[1] - ref[1], c = lab[2] - ref[2];
    return a * a + b * b + c * c <= t2;
  };
  const out = new Uint8ClampedArray(data);
  if (mode === 'color') {
    for (let p = 0; p < w * h; p++) if (near(p)) out[p * 4 + 3] = 0;
    return { img: { w, h, data: out }, color: bg };
  }
  // flood from the border: a pixel joins when it's near the background colour AND close to the
  // neighbour it was reached from, so a soft vignette is followed but a dark outline stops it
  // (a black dress on a navy backdrop stays put)
  const labs = new Float32Array(w * h * 3), have = new Uint8Array(w * h);
  const labAt = (p) => {
    if (!have[p]) { const i = p * 4; linToLab(LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]], lab); labs.set(lab, p * 3); have[p] = 1; }
    return p * 3;
  };
  const step2 = Math.min(tol * 0.45, 0.032) ** 2;
  const close = (p, q) => {
    if (data[p * 4 + 3] < 128 || data[q * 4 + 3] < 128) return true;
    const a = labAt(p), b = labAt(q);
    const x = labs[a] - labs[b], y = labs[a + 1] - labs[b + 1], z = labs[a + 2] - labs[b + 2];
    return x * x + y * y + z * z <= step2;
  };
  const seen = new Uint8Array(w * h), stack = [];
  const seed = (p) => { if (!seen[p] && near(p)) { seen[p] = 1; stack.push(p); } };
  const push = (p, from) => { if (!seen[p] && near(p) && close(p, from)) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p - x) / w;
    out[p * 4 + 3] = 0;
    if (x > 0) push(p - 1, p);
    if (x < w - 1) push(p + 1, p);
    if (y > 0) push(p - w, p);
    if (y < h - 1) push(p + w, p);
  }
  return { img: { w, h, data: out }, color: bg };
}

/** Soft alpha → on or off (pixel art has no half-transparent edge pixels). */
export function hardAlpha(img, threshold = 128) {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= threshold ? 255 : 0;
  return img;
}

/** Bounds of the opaque pixels, or null */
export function opaqueBounds(img) {
  const { w, h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
