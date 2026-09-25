'use strict';
/* Loading images: pixel-grid detection, background removal, palette, layers, glow. */
/* ================= sprite loading ================= */
function imageToRGBA(img, maxSide) {
  const cw = img.naturalWidth || img.width, ch = img.naturalHeight || img.height;
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  return { w: cw, h: ch, d: x.getImageData(0, 0, cw, ch).data, canvas: c };
}
function detectGrid(d, w, h) {
  const maxS = Math.min(32, Math.floor(Math.min(w, h) / 12));
  if (maxS < 2) return { s: 1, ox: 0, oy: 0 };
  const cx = new Float64Array(w), cy = new Float64Array(h);
  const rs = Math.max(1, Math.floor(h / 200)), cs = Math.max(1, Math.floor(w / 200));
  const diff = (i, j) => Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) + Math.abs(d[i + 3] - d[j + 3]);
  for (let y = 0; y < h; y += rs) for (let x = 1; x < w; x++) { const i = (y * w + x) * 4; if (diff(i, i - 4) > 20) cx[x]++; }
  for (let x = 0; x < w; x += cs) for (let y = 1; y < h; y++) { const i = (y * w + x) * 4; if (diff(i, i - w * 4) > 20) cy[y]++; }
  const tot = a => a.reduce((s, v) => s + v, 0);
  const TX = tot(cx), TY = tot(cy);
  if (TX < 10 || TY < 10) return { s: 1, ox: 0, oy: 0 };
  const best = (arr, T, s) => { let bp = 0, bf = 0; for (let p = 0; p < s; p++) { let c = 0; for (let i = p; i < arr.length; i += s) c += arr[i]; if (c > bf) { bf = c; bp = p; } } return { p: bp, f: bf / T }; };
  for (let s = maxS; s >= 2; s--) {
    const bx = best(cx, TX, s), by = best(cy, TY, s);
    if (bx.f > 0.9 && by.f > 0.9) return { s, ox: bx.p, oy: by.p, conf: Math.min(bx.f, by.f) };
  }
  return { s: 1, ox: 0, oy: 0 };
}
function gridFor(d, w, h, s) {
  if (s <= 1) return { s: 1, ox: 0, oy: 0 };
  const g = detectGrid(d, w, h); if (g.s === s) return g;
  // find best phase for the forced size
  const cx = new Float64Array(s), cy = new Float64Array(s);
  for (let y = 0; y < h; y += Math.max(1, h >> 7)) for (let x = 1; x < w; x++) { const i = (y * w + x) * 4; if (Math.abs(d[i] - d[i - 4]) + Math.abs(d[i + 1] - d[i - 3]) + Math.abs(d[i + 2] - d[i - 2]) > 20) cx[x % s]++; }
  for (let x = 0; x < w; x += Math.max(1, w >> 7)) for (let y = 1; y < h; y++) { const i = (y * w + x) * 4; if (Math.abs(d[i] - d[i - w * 4]) + Math.abs(d[i + 1] - d[i - w * 4 + 1]) + Math.abs(d[i + 2] - d[i - w * 4 + 2]) > 20) cy[y % s]++; }
  const am = a => a.indexOf(Math.max(...a));
  return { s, ox: am(cx), oy: am(cy) };
}

/* one source image -> native-resolution RGBA using a shared pixel grid */
function nativeRGBA(src, g, maxSide) {
  let w, h, rgba;
  if (g.s > 1) {
    w = Math.floor((src.w - g.ox) / g.s); h = Math.floor((src.h - g.oy) / g.s); rgba = new Uint8ClampedArray(w * h * 4); const off = Math.floor(g.s / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const si = ((g.oy + y * g.s + off) * src.w + g.ox + x * g.s + off) * 4, di = (y * w + x) * 4; rgba[di] = src.d[si]; rgba[di + 1] = src.d[si + 1]; rgba[di + 2] = src.d[si + 2]; rgba[di + 3] = src.d[si + 3]; }
  } else { w = src.w; h = src.h; rgba = new Uint8ClampedArray(src.d); }
  let scaled = false;
  if (Math.max(w, h) > maxSide) {
    const k = maxSide / Math.max(w, h), nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
    const c1 = document.createElement('canvas'); c1.width = w; c1.height = h; c1.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
    const c2 = document.createElement('canvas'); c2.width = nw; c2.height = nh; const x2 = c2.getContext('2d', { willReadFrequently: true });
    x2.imageSmoothingEnabled = true; x2.imageSmoothingQuality = 'high'; x2.drawImage(c1, 0, 0, nw, nh);
    rgba = new Uint8ClampedArray(x2.getImageData(0, 0, nw, nh).data); w = nw; h = nh; scaled = true;
  }
  return { w, h, rgba, scaled };
}
function baseMask(rgba, w, h, bgMode) {
  const mask = new Uint8Array(w * h); let transparent = 0;
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] < 250) transparent++;
  if (transparent > w * h * 0.02 || bgMode === 'keep') { for (let i = 0; i < w * h; i++) mask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0; return { mask, note: 'alpha kept' }; }
  const cnt = new Map();
  const addB = i => { const k = (rgba[i * 4] >> 3) << 10 | (rgba[i * 4 + 1] >> 3) << 5 | (rgba[i * 4 + 2] >> 3); cnt.set(k, (cnt.get(k) || 0) + 1); };
  for (let x = 0; x < w; x++) { addB(x); addB((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { addB(y * w); addB(y * w + w - 1); }
  let bk = 0, bc = -1; for (const [k, v] of cnt) if (v > bc) { bc = v; bk = k; }
  const br = ((bk >> 10) & 31) * 8 + 4, bgc = ((bk >> 5) & 31) * 8 + 4, bb = (bk & 31) * 8 + 4, tol = 22;
  const near = i => Math.abs(rgba[i * 4] - br) <= tol && Math.abs(rgba[i * 4 + 1] - bgc) <= tol && Math.abs(rgba[i * 4 + 2] - bb) <= tol;
  mask.fill(1);
  if (bgMode === 'all') { for (let i = 0; i < w * h; i++) if (near(i)) mask[i] = 0; }
  else {
    const q = new Int32Array(w * h); let qh = 0, qt = 0;
    const push = i => { if (mask[i] && near(i)) { mask[i] = 0; q[qt++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (qh < qt) { const i = q[qh++], x = i % w, y = (i - x) / w; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h) push(ny * w + nx); } }
  }
  for (let pass = 0; pass < 2; pass++) {
    const kill = []; const L = j => rgba[j * 4] * .3 + rgba[j * 4 + 1] * .59 + rgba[j * 4 + 2] * .11; const bgL = br * .3 + bgc * .59 + bb * .11;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!mask[i]) continue; let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h || !mask[ny * w + nx]) { edge = true; break; } }
      if (!edge) continue;
      if (Math.max(Math.abs(rgba[i * 4] - br), Math.abs(rgba[i * 4 + 1] - bgc), Math.abs(rgba[i * 4 + 2] - bb)) >= 110) continue;
      let sl = 0, n = 0; for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) { if (xx < 0 || yy < 0 || xx >= w || yy >= h || (xx === x && yy === y)) continue; const j = yy * w + xx; if (mask[j]) { sl += L(j); n++; } }
      if (!n || Math.abs(L(i) - bgL) < Math.abs(sl / n - bgL) - 40) kill.push(i);
    }
    kill.forEach(i => mask[i] = 0);
  }
  return { mask, note: 'background removed' };
}
/* reduce every layer to one shared palette (pixel-art look for painted/AI art) */
function reducePalette(layers, n) {
  const counts = new Map();
  for (const L of layers) for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { const k = (L.rgba[i * 4] << 16) | (L.rgba[i * 4 + 1] << 8) | L.rgba[i * 4 + 2]; counts.set(k, (counts.get(k) || 0) + 1); }
  if (counts.size <= n) return;
  const pal = medianCut(counts, n); const cache = new Map();
  const near = k => { let c = cache.get(k); if (c !== undefined) return c; const r = k >> 16 & 255, g = k >> 8 & 255, b = k & 255; let bi = 0, bd = 1e9; for (let i = 0; i < pal.length; i++) { const q = pal[i]; const d = (r - (q >> 16 & 255)) ** 2 * 2 + (g - (q >> 8 & 255)) ** 2 * 4 + (b - (q & 255)) ** 2 * 3; if (d < bd) { bd = d; bi = i; } } c = pal[bi]; cache.set(k, c); return c; };
  for (const L of layers) for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { const c = near((L.rgba[i * 4] << 16) | (L.rgba[i * 4 + 1] << 8) | L.rgba[i * 4 + 2]); L.rgba[i * 4] = c >> 16 & 255; L.rgba[i * 4 + 1] = c >> 8 & 255; L.rgba[i * 4 + 2] = c & 255; }
}
/* imgs[0] is the base image; any others are extra layers of the same size (with transparency) */
function buildSprite(imgs, names, opts) {
  const srcs = imgs.map(imageToRGBA);
  for (let k = 1; k < srcs.length; k++) if (srcs[k].w !== srcs[0].w || srcs[k].h !== srcs[0].h) throw new Error(`Layer “${names[k]}” is ${srcs[k].w}×${srcs[k].h}; it must match the base image (${srcs[0].w}×${srcs[0].h}).`);
  const g = opts.px === 'auto' ? detectGrid(srcs[0].d, srcs[0].w, srcs[0].h) : gridFor(srcs[0].d, srcs[0].w, srcs[0].h, +opts.px);
  const nat = srcs.map(s => nativeRGBA(s, g, opts.maxSide || 420));
  const { w, h } = nat[0];
  let note = g.s > 1 ? `${g.s} px grid → ${w}×${h}` : nat[0].scaled ? `scaled to ${w}×${h}` : `${w}×${h}, no upscaling found`;
  const bm = baseMask(nat[0].rgba, w, h, opts.bg); note += ' · ' + bm.note;
  const layers = nat.map((n, k) => ({ name: names[k] || `layer ${k + 1}`, rgba: n.rgba, mask: k ? (() => { const m = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) m[i] = n.rgba[i * 4 + 3] >= 128 ? 1 : 0; return m; })() : bm.mask, role: { mode: 0, bone: 0, layer: 0 } }));
  if (opts.colors && opts.colors !== 'keep') { reducePalette(layers, +opts.colors); note += ` · ${opts.colors} colours`; }
  if (layers.length > 1) note += ` · ${layers.length} layers`;
  return finishSprite(layers, w, h, names[0], note, g.s);
}
function finishSprite(layers, w, h, name, note, grid) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const L of layers) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (L.mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('No visible pixels found. Try “Keep (use alpha)” or another background setting.');
  const cx0 = Math.max(0, x0 - 1), cy0 = Math.max(0, y0 - 1), cx1 = Math.min(w - 1, x1 + 1), cy1 = Math.min(h - 1, y1 + 1);
  const W = cx1 - cx0 + 1, H = cy1 - cy0 + 1;
  const out = layers.map(L => {
    const rgba = new Uint8ClampedArray(W * H * 4), mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const si = (y + cy0) * w + (x + cx0), di = y * W + x; if (L.mask[si]) { mask[di] = 1; rgba[di * 4] = L.rgba[si * 4]; rgba[di * 4 + 1] = L.rgba[si * 4 + 1]; rgba[di * 4 + 2] = L.rgba[si * 4 + 2]; rgba[di * 4 + 3] = 255; } }
    return { name: L.name, rgba, mask, role: L.role };
  });
  const S = { name, w: W, h: H, layers: out, crop: { x: cx0, y: cy0 }, note, grid };
  composeSprite(S); analyseSprite(S);
  return S;
}
function layerZ(L) { return L.role.mode >= 2 ? partZ(L.role.mode, L.role.bone, L.role.layer) : 20; }
/* flatten layers (in draw order) into S.rgba / S.mask and remember the top layer per pixel */
function composeSprite(S) {
  const n = S.w * S.h; S.rgba = new Uint8ClampedArray(n * 4); S.mask = new Uint8Array(n); S.top = new Int8Array(n).fill(-1);
  const order = S.layers.map((L, k) => k).sort((a, b) => (layerZ(S.layers[a]) - layerZ(S.layers[b])) || (a - b));
  for (const k of order) { const L = S.layers[k]; if (L.role.mode === 5) continue; for (let i = 0; i < n; i++) if (L.mask[i]) { S.mask[i] = 1; S.top[i] = k; S.rgba[i * 4] = L.rgba[i * 4]; S.rgba[i * 4 + 1] = L.rgba[i * 4 + 1]; S.rgba[i * 4 + 2] = L.rgba[i * 4 + 2]; S.rgba[i * 4 + 3] = 255; } }
}
function flipSprite(S) {
  const { w, h } = S; const fl = (arr, ch) => { const o = new arr.constructor(arr.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) o[(y * w + (w - 1 - x)) * ch + c] = arr[(y * w + x) * ch + c]; return o; };
  for (const L of S.layers) { L.rgba = fl(L.rgba, 4); L.mask = fl(L.mask, 1); }
  composeSprite(S); analyseSprite(S, S.glowHue);
}

function analyseSprite(S, keepHue) {
  const { w, h, mask, rgba } = S; const n = w * h;
  const lab = new Int32Array(n).fill(-1); const comps = []; const q = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (!mask[i] || lab[i] >= 0) continue;
    const id = comps.length; let qh = 0, qt = 0; q[qt++] = i; lab[i] = id; let cnt = 0, sx = 0, sy = 0;
    while (qh < qt) {
      const j = q[qh++]; cnt++; const x = j % w, y = (j - x) / w; sx += x; sy += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const k = ny * w + nx; if (mask[k] && lab[k] < 0) { lab[k] = id; q[qt++] = k; } }
    }
    comps.push({ cnt, cx: sx / cnt, cy: sy / cnt });
  }
  let main = 0; comps.forEach((c, i) => { if (c.cnt > comps[main].cnt) main = i; });
  let total = 0; comps.forEach(c => total += c.cnt);
  const isl = new Int16Array(n).fill(-1); const islands = []; const map = new Map();
  comps.forEach((c, i) => { if (i !== main && c.cnt <= Math.max(3, total * 0.02)) { map.set(i, islands.length); islands.push({ cx: c.cx, cy: c.cy, ph: (islands.length * 2.399) % TAU, amp: 0.6 + (islands.length * 0.37 % 1) }); } });
  for (let i = 0; i < n; i++) if (lab[i] >= 0 && map.has(lab[i])) isl[i] = map.get(lab[i]);
  S.island = isl; S.islands = islands; S.opaque = total;
  let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
  for (let i = 0; i < n; i++) if (lab[i] === main) { const x = i % w, y = (i - x) / w; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  S.body = { x0: bx0, y0: by0, x1: bx1 + 1, y1: by1 + 1, w: bx1 - bx0 + 1, h: by1 - by0 + 1 };
  S.ground = by1 + 1;
  const cols = new Map();
  for (let i = 0; i < n; i++) if (mask[i]) { const k = pack(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); cols.set(k, (cols.get(k) || 0) + 1); }
  S.colorCount = cols.size;
  const lum = k => (k & 255) * .3 + ((k >> 8) & 255) * .59 + ((k >> 16) & 255) * .11;
  const sorted = [...cols.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  S.rockCols = sorted.filter(k => lum(k) < 120).slice(0, 6); if (!S.rockCols.length) S.rockCols = sorted.slice(0, 4);
  // outline colour: the colour most edge pixels share, if the art has a consistent dark outline
  const edge = new Map(); let ne = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!mask[i]) continue; if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]) continue; const k = pack(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); edge.set(k, (edge.get(k) || 0) + 1); ne++; }
  let oc = null, on = 0; for (const [k, c] of edge) if (lum(k) < 90 && c > on) { on = c; oc = k; }
  let dark = 0; for (const [k, c] of edge) if (lum(k) < 90) dark += c;
  S.outShare = ne ? on / ne : 0; S.outDark = ne ? dark / ne : 0; S.outCol = S.outDark > 0.3 ? oc : null;
  // a darkened edge tint for "add outline" on art that has none
  if (!S.outCol) { let r = 0, g = 0, b = 0, c = 0; for (const [k, n2] of edge) { r += (k & 255) * n2; g += ((k >> 8) & 255) * n2; b += ((k >> 16) & 255) * n2; c += n2; } S.outAdd = c ? pack((r / c * 0.22) | 0, (g / c * 0.22) | 0, (b / c * 0.28) | 0) : pack(20, 18, 24); }
  else S.outAdd = oc;
  detectGlow(S, keepHue ?? null);
}

function rgb2hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0; if (d) { if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; } return [hh, mx ? d / mx : 0, mx]; }
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/* glow pixels: saturated accent hue (+ near-white cores next to them), found per layer */
function glowForLayer(L, w, h, hue) {
  const n = w * h, gl = new Uint8Array(n); const hsv = new Float32Array(n * 3); let c = 0;
  for (let i = 0; i < n; i++) if (L.mask[i]) { const v = rgb2hsv(L.rgba[i * 4], L.rgba[i * 4 + 1], L.rgba[i * 4 + 2]); hsv[i * 3] = v[0]; hsv[i * 3 + 1] = v[1]; hsv[i * 3 + 2] = v[2]; }
  for (let i = 0; i < n; i++) if (L.mask[i] && hsv[i * 3 + 1] > 0.2 && hsv[i * 3 + 2] > 0.3 && hueDist(hsv[i * 3], hue) < 28) { gl[i] = 1; c++; }
  const add = [];
  for (let i = 0; i < n; i++) if (L.mask[i] && !gl[i] && hsv[i * 3 + 1] < 0.2 && hsv[i * 3 + 2] > 0.82) {
    const x = i % w, y = (i - x) / w; let hit = false;
    for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h && gl[ny * w + nx]) { hit = true; break; } }
    if (hit) add.push(i);
  }
  add.forEach(i => gl[i] = 2);
  return { gl, count: c + add.length, core: c };
}
function detectGlow(S, hue, none) {
  const { w, h, mask, rgba } = S; const n = w * h;
  S.glowCount = 0; S.glowTint = [170, 130, 240]; S.glowHue = null; S.glow = new Uint8Array(n);
  for (const L of S.layers) L.glow = new Uint8Array(n);
  if (none) return;
  if (hue == null) {
    const bins = new Float64Array(36);
    for (let i = 0; i < n; i++) if (mask[i]) { const [hh, ss, vv] = rgb2hsv(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); if (ss > 0.3 && vv > 0.45) bins[Math.floor(hh / 10) % 36] += ss * vv; }
    let bi = 0; for (let i = 1; i < 36; i++) if (bins[i] > bins[bi]) bi = i;
    if (bins[bi] <= 0) return;
    hue = bi * 10 + 5;
  }
  let total = 0, core = 0;
  for (const L of S.layers) { const r = glowForLayer(L, w, h, hue); L.glow = r.gl; total += r.count; core += r.core; }
  if (core < 4 || core > S.opaque * 0.22) { for (const L of S.layers) L.glow.fill(0); return; }
  for (let i = 0; i < n; i++) if (S.top[i] >= 0) S.glow[i] = S.layers[S.top[i]].glow[i];
  let r = 0, g2 = 0, b = 0, k = 0;
  for (let i = 0; i < n; i++) if (S.glow[i] === 1) { const v = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) / 255; r += rgba[i * 4] * v; g2 += rgba[i * 4 + 1] * v; b += rgba[i * 4 + 2] * v; k += v; }
  if (k) { const m = Math.max(r, g2, b) / k; const s = 235 / Math.max(1, m); S.glowTint = [Math.min(255, r / k * s), Math.min(255, g2 / k * s), Math.min(255, b / k * s)].map(Math.round); }
  S.glowCount = total; S.glowHue = hue;
}
