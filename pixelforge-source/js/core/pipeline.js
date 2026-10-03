// The whole conversion: source frames + settings → one palette and an indexed image per frame.
//   1. prepare each frame: crop/fit, shrink in two steps (to ≤4× the target, where the clean-up
//      filters run, then to the target), clear the background, hard alpha
//   2. one palette for all frames
//   3. map each frame onto it (dither), tidy strays and the silhouette, outline
// Pure functions on plain arrays: runs in the worker, on the page, or in Node for tests.
import { makePalette, parseHex, rgbToLab } from './color.js';
import { paletteById } from './palettes.js';
import { layout, crop, areaDown, resample, blank, paste } from './resample.js';
import { adjust, kuwahara, removeBackground, hardAlpha } from './filters.js';
import { histogram, kmeans, pickFromPalette, labsToColors } from './quantize.js';
import { mapToPalette, toLab, smoothMask } from './dither.js';
import { findStrays, applyFixes, smoothSilhouette, outline, darkest } from './cleanup.js';

export const DEFAULTS = Object.freeze({
  size: { width: 64, height: 64, lock: true, fit: 'fit', pad: 0, trim: false },   // trim: cut away empty (transparent) space first
  resample: 'dominant',     // dominant | area | nearest
  lines: 1,                 // 0..3: how hard thin dark lines fight to survive shrinking
  prep: { brightness: 0, contrast: 0, saturation: 0, hue: 0, gamma: 1, smooth: 0 },
  background: { mode: 'off', color: null, tol: 0.07 },   // off | auto | color
  alpha: 128,               // alpha threshold, 1..255
  palette: { mode: 'auto', count: 16, id: 'pico8', custom: null, locked: [], accents: true },  // auto | fixed | fit | custom
  dither: { style: 'none', amount: 0.6, smoothOnly: false },
  cleanup: { strays: true, silhouette: true },
  outline: { style: 'none', corners: false, color: null },  // none | outside | inside | selout; color null = darkest
  animation: { stable: 0.03 },   // frames of one animation: keep a pixel's colour when it barely changed
});

const clone = (o) => JSON.parse(JSON.stringify(o));
/** settings with every missing value filled from DEFAULTS */
export function normalize(s = {}) {
  const out = clone(DEFAULTS);
  for (const k of Object.keys(out)) {
    if (s[k] === undefined) continue;
    if (out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) Object.assign(out[k], s[k]);
    else out[k] = s[k];
  }
  out.size.width = Math.max(1, Math.min(1024, Math.round(+out.size.width || 64)));
  out.size.height = Math.max(1, Math.min(1024, Math.round(+out.size.height || out.size.width)));
  out.size.pad = Math.max(0, Math.min(16, Math.round(+out.size.pad || 0)));
  out.palette.count = Math.max(2, Math.min(256, Math.round(+out.palette.count || 16)));
  out.alpha = Math.max(1, Math.min(255, Math.round(+out.alpha || 128)));
  return out;
}

/** Keys of the settings each stage depends on (so a palette tweak doesn't redo the shrinking) */
export const prepKey = (s) => JSON.stringify([s.size, s.resample, s.lines, s.prep, s.background, s.alpha]);

/** Step 1 for one frame → { img (W×H, hard alpha), bg (removed colour or null) } */
export function prepare(src, s) {
  const L = layout(src.w, src.h, s.size);
  let img = crop(src, L.sx, L.sy, L.sw, L.sh);
  // the background comes off at up to 1024 px (finer edges than the working size below)
  let bg = null;
  if (s.background.mode !== 'off') {
    const k = Math.min(1, 1024 / Math.max(img.w, img.h));
    if (k < 1) img = areaDown(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k)));
    const r = removeBackground(img, { mode: s.background.mode, color: s.background.color && parseHex(s.background.color), tol: s.background.tol });
    img = r.img; bg = r.color;
  }
  // big pictures: area-shrink to 4× the target; the clean-up filters work at that size
  const iw = Math.min(img.w, L.dw * 4), ih = Math.min(img.h, L.dh * 4);
  if (iw < img.w || ih < img.h) img = areaDown(img, iw, ih);
  img = adjust(img, s.prep);
  if (s.prep.smooth) img = kuwahara(img, Math.round(s.prep.smooth * Math.max(1, img.w / L.dw / 2)));
  img = resample(img, L.dw, L.dh, s.resample, s.lines);
  const pad = s.size.pad;
  const out = blank(L.W + pad * 2, L.H + pad * 2);
  paste(out, img, L.dx + pad, L.dy + pad);
  hardAlpha(out, s.alpha);
  return { img: out, bg };
}

/** Step 2: the palette (makePalette result) for these prepared images */
export function choosePalette(images, s) {
  const P = s.palette;
  const locked = (P.locked || []).map((c) => (typeof c === 'string' ? parseHex(c) : c)).filter(Boolean);
  let colors;
  if (P.mode === 'fixed' || P.mode === 'custom') {
    const base = P.mode === 'custom' ? (P.custom || []).map((c) => (typeof c === 'string' ? parseHex(c) : c)).filter(Boolean) : (paletteById(P.id) || paletteById('pico8')).colors;
    colors = base.slice();
  } else if (P.mode === 'fit') {
    const full = makePalette((paletteById(P.id) || paletteById('pico8')).colors);
    const bins = histogram(images);
    const want = Math.max(1, P.count - locked.length);
    colors = pickFromPalette(bins, full, want).map((i) => full.colors[i]);
  } else {
    const bins = histogram(images);
    const lockedLab = locked.map((c) => Array.from(rgbToLab(c[0], c[1], c[2])));
    colors = labsToColors(kmeans(bins, P.count, { locked: lockedLab, accents: P.accents !== false }));
  }
  for (const c of locked) if (!colors.some((d) => d[0] === c[0] && d[1] === c[1] && d[2] === c[2])) colors.push(c);
  const oc = s.outline.style !== 'none' && s.outline.color ? parseHex(s.outline.color) : null;
  if (oc && !colors.some((d) => d[0] === oc[0] && d[1] === oc[1] && d[2] === oc[2])) colors.push(oc);
  if (!colors.length) colors = [[0, 0, 0]];
  return makePalette(colors.slice(0, 256));
}

/** Step 3 for one frame → Int16Array of palette indices. prev: the previous frame's { lab, idx }
 * (an animation), so still parts keep their colours. Returns { idx, lab, base }. */
export function finish(img, pal, s, prev = null) {
  const lab = toLab(img);
  const st = s.dither.style;
  const mask = st !== 'none' && s.dither.smoothOnly ? smoothMask(img, lab) : null;
  const plainOpts = { lab, prev, stable: s.animation.stable };
  let idx = mapToPalette(img, pal, st === 'none' ? plainOpts : { ...plainOpts, dither: st, strength: s.dither.amount, mask });
  const base = new Int16Array(idx);  // what the next frame compares against (before outlines)
  if (s.cleanup.strays) {
    // look for noise on the undithered result, so dither dots aren't "fixed" away
    const plain = st === 'none' ? idx : mapToPalette(img, pal, plainOpts);
    applyFixes(idx, findStrays(plain, img.w, img.h));
  }
  if (s.cleanup.silhouette) idx = smoothSilhouette(idx, img.w, img.h);
  if (s.outline.style !== 'none') {
    const oc = s.outline.color ? parseHex(s.outline.color) : null;
    let color = darkest(pal);
    if (oc) for (let i = 0; i < pal.n; i++) if (pal.rgb[i * 3] === oc[0] && pal.rgb[i * 3 + 1] === oc[1] && pal.rgb[i * 3 + 2] === oc[2]) color = i;
    idx = outline(idx, img.w, img.h, { style: s.outline.style, corners: s.outline.corners, color, pal });
  }
  return { idx, lab, base };
}

/** With size.trim: the part of each frame that has something in it (alpha ≥ the threshold), plus
 * a small margin. An animation's frames of one size share one rectangle (the union), so the
 * character doesn't jump about; separate pictures are trimmed one by one. null = whole frame. */
export function trimRects(frames, s, animated) {
  if (!s.size.trim) return frames.map(() => null);
  const bounds = (f) => {
    const { w, h, data } = f;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (data[row + x * 4 + 3] < s.alpha) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return x1 < 0 ? null : [x0, y0, x1, y1];
  };
  const pad = (b, f) => {
    if (!b) return null;
    const m = Math.max(1, Math.round(Math.max(b[2] - b[0], b[3] - b[1]) * 0.02));
    const x = Math.max(0, b[0] - m), y = Math.max(0, b[1] - m);
    return { x, y, w: Math.min(f.w, b[2] + m + 1) - x, h: Math.min(f.h, b[3] + m + 1) - y };
  };
  if (!animated) return frames.map((f) => pad(bounds(f), f));
  const groups = new Map();
  frames.forEach((f, i) => {
    const k = `${f.w}x${f.h}`, b = bounds(f);
    const g = groups.get(k) || { u: null, list: [] };
    g.list.push(i);
    if (b) g.u = g.u ? [Math.min(g.u[0], b[0]), Math.min(g.u[1], b[1]), Math.max(g.u[2], b[2]), Math.max(g.u[3], b[3])] : b;
    groups.set(k, g);
  });
  const out = frames.map(() => null);
  for (const g of groups.values()) for (const i of g.list) out[i] = pad(g.u, frames[i]);
  return out;
}

/** The size setting for each frame. An animation whose frames differ in size (sheets from
 * several camera views) is scaled by one factor, set by its widest frame, so a pixel is the same
 * size everywhere. */
export function frameSizer(frames, s, animated) {
  const same = frames.every((f) => f.w === frames[0].w && f.h === frames[0].h);
  if (!animated || same || s.size.mode === 'scale') return () => s.size;
  const rw = Math.max(...frames.map((f) => f.w)), rh = Math.max(...frames.map((f) => f.h));
  const scale = s.size.lock !== false ? s.size.width / rw : Math.min(s.size.width / rw, s.size.height / rh);
  return () => ({ ...s.size, mode: 'scale', scale });
}

/**
 * Run everything. frames: [{ w, h, data }]; opts: { animated (share stillness between frames),
 * cache (a Map kept between runs), onProgress(done, total, stage) }.
 * Returns { palette: [[r,g,b]…], frames: [{ w, h, idx }], background: [r,g,b] | null }.
 */
export function run(frames, settings, opts = {}) {
  const s = normalize(settings);
  const cache = opts.cache || new Map();
  const key = prepKey(s) + (opts.animated ? '|anim' : '');
  const total = frames.length * 2 + 1;
  let done = 0;
  const tick = (stage) => opts.onProgress && opts.onProgress(++done, total, stage);
  const rects = trimRects(frames, s, opts.animated);
  const dims = frames.map((f, i) => (rects[i] ? { w: rects[i].w, h: rects[i].h } : f));
  const sizeFor = frameSizer(dims, s, opts.animated);
  const prepared = frames.map((f, i) => {
    const k = `${i}|${key}`;
    let r = cache.get(k);
    if (!r || r.src !== f) {
      const t = rects[i], src = t ? crop(f, t.x, t.y, t.w, t.h) : f;
      r = { src: f, ...prepare(src, { ...s, size: sizeFor(dims[i]) }) };
      cache.set(k, r);
    }
    tick('shrink');
    return r;
  });
  // drop cache entries from older settings
  for (const k of cache.keys()) if (!k.endsWith(key)) cache.delete(k);
  const pal = choosePalette(prepared.map((p) => p.img), s);
  tick('palette');
  let prev = null;
  const out = prepared.map((p) => {
    const r = finish(p.img, pal, s, opts.animated && prev && prev.w === p.img.w && prev.h === p.img.h ? prev : null);
    prev = { w: p.img.w, h: p.img.h, lab: r.lab, idx: r.base };
    tick('map');
    return { w: p.img.w, h: p.img.h, idx: r.idx };
  });
  return { palette: pal.colors, frames: out, background: prepared.find((p) => p.bg)?.bg || null };
}

/** Indexed frame → RGBA bytes */
export function toRGBA(frame, palette) {
  const { w, h, idx } = frame, d = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const c = idx[p];
    if (c < 0) continue;
    const rgb = palette[c];
    d[p * 4] = rgb[0]; d[p * 4 + 1] = rgb[1]; d[p * 4 + 2] = rgb[2]; d[p * 4 + 3] = 255;
  }
  return d;
}
