// Shrinking pictures to pixel-art size. Images are { w, h, data: Uint8ClampedArray (RGBA) }.
import { LIN, toByte, linToLab } from './color.js';

export const blank = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });

/** Where the picture goes in the output.
 * size: { width, height, fit: 'fit' | 'crop' | 'stretch', lock }  — lock: height follows the picture's shape.
 * Returns { W, H, sx, sy, sw, sh, dx, dy, dw, dh }: source rect (sx, sy, sw, sh) lands on (dx, dy, dw, dh) of a W×H frame. */
export function layout(srcW, srcH, size) {
  if (size.mode === 'scale') {  // frames of different sizes in one animation: one shared scale
    const W = Math.max(1, Math.min(1024, Math.round(srcW * size.scale))), H = Math.max(1, Math.min(1024, Math.round(srcH * size.scale)));
    return { W, H, sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: W, dh: H };
  }
  const W = Math.max(1, Math.min(1024, Math.round(size.width) || 64));
  let H = Math.max(1, Math.min(1024, Math.round(size.height) || W));
  if (size.lock !== false) H = Math.max(1, Math.round(W * srcH / srcW));
  const r = { W, H, sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: W, dh: H };
  if (size.lock !== false || size.fit === 'stretch') return r;
  const k = Math.min(W / srcW, H / srcH), K = Math.max(W / srcW, H / srcH);
  if (size.fit === 'crop') {
    r.sw = Math.min(srcW, Math.round(W / K)); r.sh = Math.min(srcH, Math.round(H / K));
    r.sx = Math.floor((srcW - r.sw) / 2); r.sy = Math.floor((srcH - r.sh) / 2);
  } else {  // fit: the whole picture, centred, the rest transparent
    r.dw = Math.max(1, Math.round(srcW * k)); r.dh = Math.max(1, Math.round(srcH * k));
    r.dx = Math.floor((W - r.dw) / 2); r.dy = Math.floor((H - r.dh) / 2);
  }
  return r;
}

export function crop(img, x, y, w, h) {
  if (x === 0 && y === 0 && w === img.w && h === img.h) return img;
  const out = blank(w, h);
  for (let j = 0; j < h; j++) out.data.set(img.data.subarray(((y + j) * img.w + x) * 4, ((y + j) * img.w + x + w) * 4), j * w * 4);
  return out;
}

/** 1-D area weights: for each of m output cells, the source cells n it covers and how much. */
function weights(n, m) {
  const out = [], k = n / m;
  for (let i = 0; i < m; i++) {
    const a = i * k, b = (i + 1) * k, s = Math.floor(a), e = Math.min(n, Math.ceil(b));
    const w = [];
    for (let j = s; j < e; j++) w.push(Math.min(b, j + 1) - Math.max(a, j));
    out.push({ s, w });
  }
  return out;
}

/** Area average in linear light with premultiplied alpha (no dark fringes round transparent edges). */
export function areaDown(img, W, H) {
  const { w, h, data } = img;
  if (W === w && H === h) return img;
  const wx = weights(w, W), wy = weights(h, H);
  // horizontal: w×h → W×h, premultiplied linear
  const t = new Float32Array(W * h * 4);
  for (let y = 0; y < h; y++) {
    for (let X = 0; X < W; X++) {
      const { s, w: ws } = wx[X];
      let r = 0, g = 0, b = 0, a = 0, tw = 0;
      for (let k = 0; k < ws.length; k++) {
        const i = (y * w + s + k) * 4, al = data[i + 3] / 255 * ws[k];
        r += LIN[data[i]] * al; g += LIN[data[i + 1]] * al; b += LIN[data[i + 2]] * al; a += al; tw += ws[k];
      }
      const o = (y * W + X) * 4;
      t[o] = r / tw; t[o + 1] = g / tw; t[o + 2] = b / tw; t[o + 3] = a / tw;
    }
  }
  const out = blank(W, H), d = out.data;
  for (let Y = 0; Y < H; Y++) {
    const { s, w: ws } = wy[Y];
    for (let X = 0; X < W; X++) {
      let r = 0, g = 0, b = 0, a = 0, tw = 0;
      for (let k = 0; k < ws.length; k++) {
        const i = ((s + k) * W + X) * 4;
        r += t[i] * ws[k]; g += t[i + 1] * ws[k]; b += t[i + 2] * ws[k]; a += t[i + 3] * ws[k]; tw += ws[k];
      }
      const o = (Y * W + X) * 4;
      a /= tw;
      if (a > 1e-4) { d[o] = toByte(r / tw / a); d[o + 1] = toByte(g / tw / a); d[o + 2] = toByte(b / tw / a); }
      d[o + 3] = Math.round(a * 255);
    }
  }
  return out;
}

/** Nearest neighbour: the pixel under each output cell's centre. */
export function nearestDown(img, W, H) {
  const out = blank(W, H), d = out.data, s = img.data;
  for (let Y = 0; Y < H; Y++) {
    const y = Math.min(img.h - 1, Math.floor((Y + 0.5) * img.h / H));
    for (let X = 0; X < W; X++) {
      const x = Math.min(img.w - 1, Math.floor((X + 0.5) * img.w / W));
      const i = (y * img.w + x) * 4, o = (Y * W + X) * 4;
      d[o] = s[i]; d[o + 1] = s[i + 1]; d[o + 2] = s[i + 2]; d[o + 3] = s[i + 3];
    }
  }
  return out;
}

/** Dominant colour: each output pixel takes the biggest group of similar colours in its cell,
 * averaged, rather than a blend of everything. Keeps edges crisp and colours clean.
 * lines (0..3): extra say for pixels darker than the rest of their cell, so thin dark lines
 * (outlines, eyes, seams) survive shrinking instead of washing out. */
export function dominantDown(img, W, H, lines = 1) {
  const { w, h, data } = img;
  const out = blank(W, H), d = out.data;
  const lab = new Float32Array(3);
  // per-pixel Oklab once
  const L = new Float32Array(w * h), A = new Float32Array(w * h), B = new Float32Array(w * h);
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    linToLab(LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]], lab);
    L[p] = lab[0]; A[p] = lab[1]; B[p] = lab[2];
  }
  const keys = [], wts = [], sr = [], sg = [], sb = [], sn = [];
  for (let Y = 0; Y < H; Y++) {
    const y0 = Math.floor(Y * h / H), y1 = Math.max(y0 + 1, Math.floor((Y + 1) * h / H));
    for (let X = 0; X < W; X++) {
      const x0 = Math.floor(X * w / W), x1 = Math.max(x0 + 1, Math.floor((X + 1) * w / W));
      let opaque = 0, total = 0, meanL = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        total++;
        const p = y * w + x;
        if (data[p * 4 + 3] >= 128) { opaque++; meanL += L[p]; }
      }
      const o = (Y * W + X) * 4;
      d[o + 3] = Math.round(255 * opaque / total);
      if (!opaque) continue;
      meanL /= opaque;
      keys.length = 0; wts.length = 0; sr.length = 0; sg.length = 0; sb.length = 0; sn.length = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const p = y * w + x, i = p * 4;
        if (data[i + 3] < 128) continue;
        // coarse buckets: lightness in 12 steps, a/b in steps of ~0.045
        const key = (Math.round(L[p] * 12) << 16) | ((Math.round(A[p] * 22) + 64) << 8) | (Math.round(B[p] * 22) + 64);
        let k = keys.indexOf(key);
        if (k < 0) { k = keys.length; keys.push(key); wts.push(0); sr.push(0); sg.push(0); sb.push(0); sn.push(0); }
        const dark = meanL - L[p];
        wts[k] += dark > 0.04 ? 1 + lines * Math.min(1, dark / 0.2) : 1;
        sr[k] += LIN[data[i]]; sg[k] += LIN[data[i + 1]]; sb[k] += LIN[data[i + 2]]; sn[k]++;
      }
      let best = 0;
      for (let k = 1; k < keys.length; k++) if (wts[k] > wts[best]) best = k;
      d[o] = toByte(sr[best] / sn[best]); d[o + 1] = toByte(sg[best] / sn[best]); d[o + 2] = toByte(sb[best] / sn[best]);
    }
  }
  return out;
}

export function resample(img, W, H, mode = 'dominant', lines = 1) {
  if (W === img.w && H === img.h) return img;
  if (mode === 'nearest' || W > img.w || H > img.h) return nearestDown(img, W, H);  // growing: no detail to choose between
  if (mode === 'area') return areaDown(img, W, H);
  return dominantDown(img, W, H, lines);
}

/** Paste src into dst at (x, y) */
export function paste(dst, src, x, y) {
  for (let j = 0; j < src.h; j++) {
    const ty = y + j;
    if (ty < 0 || ty >= dst.h) continue;
    for (let i = 0; i < src.w; i++) {
      const tx = x + i;
      if (tx < 0 || tx >= dst.w) continue;
      const s = (j * src.w + i) * 4, o = (ty * dst.w + tx) * 4;
      dst.data[o] = src.data[s]; dst.data[o + 1] = src.data[s + 1]; dst.data[o + 2] = src.data[s + 2]; dst.data[o + 3] = src.data[s + 3];
    }
  }
  return dst;
}

/** Already pixel art, shown big? Finds the size of its "fat pixels" (2..32), or 1.
 * Every run of one colour along rows and columns should be a multiple of it. */
export function detectScale(img) {
  const { w, h, data } = img;
  const runs = new Map();
  const same = (i, j) => data[i] === data[j] && data[i + 1] === data[j + 1] && data[i + 2] === data[j + 2] && (data[i + 3] >= 128) === (data[j + 3] >= 128);
  const add = (n) => runs.set(n, (runs.get(n) || 0) + 1);
  const rows = Math.min(h, 64), cols = Math.min(w, 64);
  for (let r = 0; r < rows; r++) {
    const y = Math.floor((r + 0.5) * h / rows);
    let n = 1;
    for (let x = 1; x < w; x++) { if (same((y * w + x) * 4, (y * w + x - 1) * 4)) n++; else { add(n); n = 1; } }
  }
  for (let c = 0; c < cols; c++) {
    const x = Math.floor((c + 0.5) * w / cols);
    let n = 1;
    for (let y = 1; y < h; y++) { if (same((y * w + x) * 4, ((y - 1) * w + x) * 4)) n++; else { add(n); n = 1; } }
  }
  let total = 0;
  for (const v of runs.values()) total += v;
  if (total < 20) return 1;
  for (let s = 32; s >= 2; s--) {
    if (w / s < 4 || h / s < 4) continue;
    let ok = 0;
    for (const [n, v] of runs) if (n % s === 0) ok += v;
    if (ok / total > 0.9) return s;
  }
  return 1;
}
