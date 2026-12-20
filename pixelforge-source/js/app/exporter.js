// Turning results into files: PNGs at any whole-number scale, sprite sheets with Aseprite-style
// JSON, animated GIFs, palettes, and a ZIP of everything.
import { encodeGif } from './gif.js';
import { makeZip } from './zip.js';
import { toHexFile, toGpl } from '../core/palettes.js';

export const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'sprite';

/** Indexed frame → canvas, scaled up by a whole number with hard edges */
export function frameCanvas(f, palette, scale = 1) {
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(f.w * scale, f.h * scale) : Object.assign(document.createElement('canvas'), { width: f.w * scale, height: f.h * scale });
  const x = c.getContext('2d');
  const img = new ImageData(f.w * scale, f.h * scale), d = img.data;
  for (let y = 0; y < f.h * scale; y++) {
    const sy = (y / scale) | 0;
    for (let xx = 0; xx < f.w * scale; xx++) {
      const k = f.idx[sy * f.w + ((xx / scale) | 0)];
      if (k < 0) continue;
      const c3 = palette[k], o = (y * f.w * scale + xx) * 4;
      d[o] = c3[0]; d[o + 1] = c3[1]; d[o + 2] = c3[2]; d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

export async function canvasPng(c) {
  const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/png' }) : await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The browser could not make the PNG');
  return blob;
}
export const blobBytes = async (b) => new Uint8Array(await b.arrayBuffer());

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Frames on one canvas, padded to the same cell: centred, feet on the floor */
export function padTo(f, W, H) {
  if (f.w === W && f.h === H) return f;
  const idx = new Int16Array(W * H).fill(-1), ox = Math.floor((W - f.w) / 2), oy = H - f.h;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) idx[(y + oy) * W + x + ox] = f.idx[y * f.w + x];
  return { w: W, h: H, idx };
}

/**
 * A sprite sheet: frames in rows (each tag its own row when there are tags) + Aseprite-style JSON
 * (hash of frames with durations, meta.frameTags, meta.fps). Returns { canvas, json }.
 * opts: { name, tags: [{name, from, to}], fps, scale, image (file name in the JSON), pivot: {x,y} in frame px }
 */
export function buildSheet(frames, palette, { name = 'sprite', tags = [], fps = 12, scale = 1, image, pivot = null, names = [] } = {}) {
  const cw = Math.max(...frames.map((f) => f.w)), ch = Math.max(...frames.map((f) => f.h));
  // rows: one per tag (frames not in any tag go on their own rows), wrapped at 16 columns
  const rows = [];
  const covered = new Set();
  const sorted = tags.slice().sort((a, b) => a.from - b.from);
  for (const t of sorted) { const r = []; for (let i = t.from; i <= t.to; i++) { r.push(i); covered.add(i); } rows.push(r); }
  const loose = frames.map((_, i) => i).filter((i) => !covered.has(i));
  if (!tags.length) {
    const cols = Math.min(16, Math.ceil(Math.sqrt(frames.length * ch / cw)) || 1);
    for (let i = 0; i < loose.length; i += cols) rows.push(loose.slice(i, i + cols));
  } else if (loose.length) rows.push(loose);
  const wrapped = [];
  for (const r of rows) for (let i = 0; i < r.length; i += 16) wrapped.push(r.slice(i, i + 16));
  const cols = Math.max(...wrapped.map((r) => r.length));
  const W = cols * cw * scale, H = wrapped.length * ch * scale;
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  const json = { frames: {}, meta: { app: 'PixelForge (keyframe.it.com/pixelforge)', version: '1', image: image || `${slug(name)}.png`, format: 'RGBA8888', size: { w: W, h: H }, scale: String(scale), fps, frameTags: [] } };
  const keyOf = [];
  const dur = Math.round(1000 / (fps || 12));
  wrapped.forEach((r, row) => r.forEach((i, col) => {
    const f = frames[i];
    const fc = frameCanvas(f, palette, scale);
    const ox = Math.floor((cw - f.w) / 2), oy = ch - f.h;  // same placement as padTo
    x.drawImage(fc, (col * cw + ox) * scale, (row * ch + oy) * scale);
    const t = sorted.find((t) => i >= t.from && i <= t.to);
    let key = t ? `${t.name}_${String(i - t.from).padStart(3, '0')}` : (names[i] ? slug(names[i]) : `${slug(name)}_${String(i).padStart(3, '0')}`);
    if (json.frames[key]) key += `_${i}`;
    keyOf[i] = key;
    json.frames[key] = {
      frame: { x: col * cw * scale, y: row * ch * scale, w: cw * scale, h: ch * scale }, rotated: false, trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: cw * scale, h: ch * scale }, sourceSize: { w: cw * scale, h: ch * scale }, duration: f.delay || dur,
    };
  }));
  // JSON frames in frame order (tags count frames by their order in the hash)
  const ordered = {};
  frames.forEach((_, i) => { ordered[keyOf[i]] = json.frames[keyOf[i]]; });
  json.frames = ordered;
  json.meta.frameTags = sorted.map((t) => ({ name: t.name, from: t.from, to: t.to, direction: 'forward' }));
  if (pivot) json.meta.pivot_px = { x: +(pivot.x * scale).toFixed(2), y: +(pivot.y * scale).toFixed(2) };
  return { canvas: c, json };
}

/** Palette as a PNG strip (one pixel per colour, scaled ×8) */
export function paletteCanvas(palette, scale = 8) {
  const f = { w: palette.length, h: 1, idx: Int16Array.from(palette.map((_, i) => i)) };
  return frameCanvas(f, palette, scale);
}

export function gifBlob(frames, palette, { fps = 12, scale = 1 } = {}) {
  const W = Math.max(...frames.map((f) => f.w)), H = Math.max(...frames.map((f) => f.h));
  const bytes = encodeGif(frames.map((f) => padTo(f, W, H)), palette, { delays: frames.map(f => f.delay || 1000 / (fps || 12)), scale });
  return new Blob([bytes], { type: 'image/gif' });
}

/** Everything in one ZIP. doc: { name, kind, tags, fps, names }, settings: saved alongside */
export async function zipAll(frames, palette, doc, settings, scale = 1) {
  const base = slug(doc.name);
  const files = [], taken = new Set();
  for (let i = 0; i < frames.length; i++) {
    let n = doc.kind === 'batch' ? slug(doc.names[i] || `${base}_${i + 1}`) : `${base}_${String(i).padStart(3, '0')}`;
    if (taken.has(n)) n += `_${i + 1}`;
    taken.add(n);
    files.push({ name: `frames/${n}.png`, data: await blobBytes(await canvasPng(frameCanvas(frames[i], palette, scale))) });
  }
  if (frames.length > 1) {
    const { canvas, json } = buildSheet(frames, palette, { name: base, tags: doc.tags, fps: doc.fps, scale, names: doc.names });
    files.push({ name: `${base}_sheet.png`, data: await blobBytes(await canvasPng(canvas)) });
    json.meta.image = `${base}_sheet.png`;
    files.push({ name: `${base}_sheet.json`, data: JSON.stringify(json, null, 1) });
    if (doc.kind === 'animation') files.push({ name: `${base}.gif`, data: await blobBytes(gifBlob(frames, palette, { fps: doc.fps, scale })) });
  }
  files.push({ name: 'palette/palette.hex', data: toHexFile(palette) });
  files.push({ name: 'palette/palette.gpl', data: toGpl(palette, doc.name || 'PixelForge') });
  files.push({ name: 'palette/palette.png', data: await blobBytes(await canvasPng(paletteCanvas(palette, 1))) });
  files.push({ name: 'pixelforge-settings.json', data: JSON.stringify({ app: 'PixelForge', url: 'https://www.keyframe.it.com/pixelforge', settings }, null, 1) });
  return makeZip(files);
}

export async function paletteZip(palette, name = 'palette') {
  return makeZip([
    { name: `${slug(name)}.hex`, data: toHexFile(palette) },
    { name: `${slug(name)}.gpl`, data: toGpl(palette, name) },
    { name: `${slug(name)}.png`, data: await blobBytes(await canvasPng(paletteCanvas(palette, 1))) },
  ]);
}
