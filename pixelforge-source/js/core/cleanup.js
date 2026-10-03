// Tidying the indexed result: lone stray pixels, nubs and notches on the silhouette, and outlines.
// Works on idx (Int16Array, -1 = transparent) of a w×h frame.

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

/** Lone pixels whose colour none of their 8 neighbours share. Returns [[p, newIndex], …] so the
 * fixes found on the plain (undithered) result can be applied to a dithered one too, without
 * mistaking dither dots for noise. */
export function findStrays(idx, w, h) {
  const fixes = [], votes = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, c = idx[p];
    let same = 0, clear = 0, around = 0;
    votes.clear();
    for (const [dx, dy] of N8) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      around++;
      const q = idx[yy * w + xx];
      if (q === c) { same++; break; }
      if (q < 0) clear++;
      else votes.set(q, (votes.get(q) || 0) + 1);
    }
    if (same || around < 3) continue;
    if (c < 0) {
      // a pin-hole: fill it when it's walled in
      if (clear) continue;
      let best = -1, bn = 0;
      for (const [k, v] of votes) if (v > bn) { bn = v; best = k; }
      if (best >= 0 && bn >= 3) fixes.push([p, best]);
      continue;
    }
    if (clear >= around - 1) { fixes.push([p, -1]); continue; }  // a speck floating off the edge
    let best = -1, bn = 0;
    for (const [k, v] of votes) if (v > bn) { bn = v; best = k; }
    if (best >= 0 && bn >= Math.max(3, Math.ceil(around / 2))) fixes.push([p, best]);
  }
  return fixes;
}

export function applyFixes(idx, fixes) { for (const [p, c] of fixes) idx[p] = c; return idx; }

/** Silhouette: shave one-pixel nubs stuck on a solid edge and fill one-pixel notches.
 * Thin lines (a 1 px sword, a tail) are left alone. */
export function smoothSilhouette(idx, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : idx[y * w + x]);
  const solid = (x, y) => { let n = 0; for (const [dx, dy] of N4) if (at(x + dx, y + dy) >= 0) n++; return n; };
  const out = new Int16Array(idx);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    let n = 0, nx = 0, ny = 0;
    for (const [dx, dy] of N4) if (at(x + dx, y + dy) >= 0) { n++; nx = x + dx; ny = y + dy; }
    if (idx[p] >= 0) {
      if (n === 0) { if (!N8.some(([dx, dy]) => at(x + dx, y + dy) >= 0)) out[p] = -1; continue; }  // a lone dot
      if (n === 1 && solid(nx, ny) >= 3) out[p] = -1;  // a nub on a solid edge
    } else if (n >= 3) {
      // a notch: take the most common neighbour colour
      const v = new Map();
      for (const [dx, dy] of N4) { const c = at(x + dx, y + dy); if (c >= 0) v.set(c, (v.get(c) || 0) + 1); }
      let best = -1, bn = 0;
      for (const [k, c] of v) if (c > bn) { bn = c; best = k; }
      out[p] = best;
    }
  }
  return out;
}

/**
 * Outline the shape. style: 'outside' (a new ring round the sprite), 'inside' (its own edge pixels
 * recoloured), 'selout' (edge pixels shaded darker from their own colour, lighter where they face
 * the light at the top left). corners: include diagonal neighbours (a rounder, heavier line).
 * pal: makePalette() result. color: palette index for outside/inside.
 */
export function outline(idx, w, h, { style = 'outside', corners = false, color = 0, pal = null } = {}) {
  if (!style || style === 'none') return idx;
  const out = new Int16Array(idx);
  const nb = corners ? N8 : N4;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : idx[y * w + x]);
  if (style === 'outside') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (idx[y * w + x] >= 0) continue;
      if (nb.some(([dx, dy]) => at(x + dx, y + dy) >= 0)) out[y * w + x] = color;
    }
    return out;
  }
  const shadeCache = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, c = idx[p];
    if (c < 0) continue;
    let fx = 0, fy = 0, edge = false;
    for (const [dx, dy] of nb) if (at(x + dx, y + dy) < 0) { edge = true; fx += dx; fy += dy; }
    if (!edge) continue;
    if (style === 'inside' || !pal) { out[p] = color; continue; }
    // selout: 0 = facing the light (top left) .. 1 = facing away
    const len = Math.hypot(fx, fy) || 1;
    const away = Math.max(0, Math.min(1, 0.5 + 0.5 * (fx + fy) / (len * Math.SQRT2)));
    const key = c * 8 + Math.round(away * 4);
    let s = shadeCache.get(key);
    if (s === undefined) { s = darker(pal, c, 0.07 + 0.13 * Math.round(away * 4) / 4); shadeCache.set(key, s); }
    out[p] = s;
  }
  return out;
}

/** A palette colour like colour c but `by` darker (Oklab L), or the darkest colour there is */
function darker(pal, c, by) {
  const L = pal.lab[c * 3] - by, a = pal.lab[c * 3 + 1] * 0.85, b = pal.lab[c * 3 + 2] * 0.85;
  let best = -1, bd = Infinity;
  for (let i = 0; i < pal.n; i++) {
    if (i === c || pal.lab[i * 3] > pal.lab[c * 3] - 0.03) continue;  // must be darker
    const x = (pal.lab[i * 3] - L) * 1.5, y = pal.lab[i * 3 + 1] - a, z = pal.lab[i * 3 + 2] - b, d = x * x + y * y + z * z;
    if (d < bd) { bd = d; best = i; }
  }
  return best < 0 ? c : best;
}

/** Index of the darkest palette colour */
export function darkest(pal) {
  let best = 0;
  for (let i = 1; i < pal.n; i++) if (pal.lab[i * 3] < pal.lab[best * 3]) best = i;
  return best;
}
