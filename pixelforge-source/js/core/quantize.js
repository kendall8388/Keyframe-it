// Choosing the palette. One palette for every frame of an animation (or every picture in a
// batch), so colours don't shift from frame to frame.
import { LIN, linToLab, labToRgb, rng } from './color.js';

/** Colour histogram of the opaque pixels of every image: 15-bit buckets, each with its count and
 * mean Oklab colour. */
export function histogram(images) {
  const N = 1 << 15;
  const cnt = new Float64Array(N), sL = new Float64Array(N), sA = new Float64Array(N), sB = new Float64Array(N);
  const lab = new Float32Array(3), seen = new Map();
  for (const img of images) {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      const rgb = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      let v = seen.get(rgb);
      if (!v) { linToLab(LIN[d[i]], LIN[d[i + 1]], LIN[d[i + 2]], lab); v = [lab[0], lab[1], lab[2]]; if (seen.size < 200000) seen.set(rgb, v); }
      cnt[k]++; sL[k] += v[0]; sA[k] += v[1]; sB[k] += v[2];
    }
  }
  const bins = [];
  for (let k = 0; k < N; k++) if (cnt[k]) bins.push({ n: cnt[k], L: sL[k] / cnt[k], a: sA[k] / cnt[k], b: sB[k] / cnt[k] });
  return bins;
}

const d2 = (p, L, a, b) => { const x = p.L - L, y = p.a - a, z = p.b - b; return x * x + y * y + z * z; };

/** k-means in Oklab. bins from histogram(); count colours; locked: Oklab triples that must be in it.
 * accents: rare colours count for more than their pixel share, so a small red gem in a grey
 * picture still gets its red. Returns Oklab centres. */
export function kmeans(bins, count, { locked = [], accents = true, seed = 7, iterations = 16 } = {}) {
  if (!bins.length) return locked.slice();
  const k = Math.max(locked.length, Math.min(count, bins.length + locked.length));
  const pts = bins.map((b) => ({ ...b, w: accents ? Math.pow(b.n, 0.62) : b.n }));
  const C = locked.map((c) => ({ L: c[0], a: c[1], b: c[2], fixed: true }));
  const rand = rng(seed);
  // k-means++ start: the heaviest colour, then colours far from what's chosen
  if (!C.length) { let h = pts[0]; for (const p of pts) if (p.w > h.w) h = p; C.push({ L: h.L, a: h.a, b: h.b }); }
  const dist = new Float64Array(pts.length);
  const refresh = () => pts.forEach((p, i) => { let m = Infinity; for (const c of C) m = Math.min(m, d2(p, c.L, c.a, c.b)); dist[i] = m; });
  refresh();
  while (C.length < k) {
    let total = 0;
    for (let i = 0; i < pts.length; i++) total += pts[i].w * dist[i];
    if (total <= 0) break;
    let r = rand() * total, pick = pts.length - 1;
    for (let i = 0; i < pts.length; i++) { r -= pts[i].w * dist[i]; if (r <= 0) { pick = i; break; } }
    const p = pts[pick];
    C.push({ L: p.L, a: p.a, b: p.b });
    pts.forEach((q, i) => { dist[i] = Math.min(dist[i], d2(q, p.L, p.a, p.b)); });
  }
  const own = new Int32Array(pts.length);
  for (let it = 0; it < iterations; it++) {
    const acc = C.map(() => ({ w: 0, L: 0, a: 0, b: 0 }));
    let worst = -1, worstD = -1;
    pts.forEach((p, i) => {
      let best = 0, bd = Infinity;
      for (let j = 0; j < C.length; j++) { const d = d2(p, C[j].L, C[j].a, C[j].b); if (d < bd) { bd = d; best = j; } }
      own[i] = best; dist[i] = bd;
      const s = acc[best]; s.w += p.w; s.L += p.L * p.w; s.a += p.a * p.w; s.b += p.b * p.w;
      if (bd * p.w > worstD) { worstD = bd * p.w; worst = i; }
    });
    let moved = 0;
    C.forEach((c, j) => {
      if (c.fixed) return;
      const s = acc[j];
      if (!s.w) {  // an empty cluster takes over the worst-served colour
        if (worst >= 0) { const p = pts[worst]; c.L = p.L; c.a = p.a; c.b = p.b; moved += 1; worstD = -1; }
        return;
      }
      const L = s.L / s.w, a = s.a / s.w, b = s.b / s.w;
      moved += Math.abs(L - c.L) + Math.abs(a - c.a) + Math.abs(b - c.b);
      c.L = L; c.a = a; c.b = b;
    });
    if (moved < 1e-4) break;
  }
  // merge near-identical centres (k larger than the picture needs)
  const out = [];
  for (const c of C) if (c.fixed || !out.some((o) => d2(o, c.L, c.a, c.b) < 0.00004)) out.push(c);
  return out.map((c) => [c.L, c.a, c.b]);
}

/** Pick `count` colours from a fixed palette that best cover the picture (greedy: each step adds
 * the palette colour that lowers the total error most). pal: makePalette() result. Returns indices. */
export function pickFromPalette(bins, pal, count) {
  if (count >= pal.n) return [...Array(pal.n).keys()];
  const pts = bins.map((b) => ({ ...b, w: Math.pow(b.n, 0.62) }));
  const cur = new Float64Array(pts.length).fill(Infinity);
  const chosen = [];
  const dc = pal.lab;
  for (let step = 0; step < count; step++) {
    let best = -1, bestE = Infinity;
    for (let c = 0; c < pal.n; c++) {
      if (chosen.includes(c)) continue;
      let e = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], d = d2(p, dc[c * 3], dc[c * 3 + 1], dc[c * 3 + 2]);
        e += p.w * Math.min(cur[i], d);
      }
      if (e < bestE) { bestE = e; best = c; }
    }
    if (best < 0) break;
    chosen.push(best);
    for (let i = 0; i < pts.length; i++) cur[i] = Math.min(cur[i], d2(pts[i], dc[best * 3], dc[best * 3 + 1], dc[best * 3 + 2]));
  }
  return chosen.sort((a, b) => a - b);
}

/** Oklab centres → [r, g, b] colours, darkest first, duplicates dropped */
export function labsToColors(labs, sort = true) {
  const list = labs.map((c) => ({ L: c[0], rgb: labToRgb(c[0], c[1], c[2]) }));
  if (sort) list.sort((p, q) => p.L - q.L);
  const seen = new Set(), out = [];
  for (const c of list) { const k = c.rgb.join(','); if (!seen.has(k)) { seen.add(k); out.push(c.rgb); } }
  return out;
}
