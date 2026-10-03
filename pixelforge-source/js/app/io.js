// Reading what people drop in: pictures, animated GIFs, sprite sheets with their JSON, numbered
// frames, palette files, and hand-overs from the other Keyframe.it Studio tools.
import { decodeGif } from './gif.js';

export const IMAGE_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
export const PALETTE_RE = /\.(hex|gpl|txt|pal)$/i;
const stem = (n) => String(n || '').replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, '');
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function canvas(w, h) {
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

/** RGBA pixels of an image file or blob */
export async function decodeImage(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
  catch {
    // older Safari: go through an <img>
    const url = URL.createObjectURL(blob);
    try {
      bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That picture could not be read')); i.src = url; });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  if (!w || !h) throw new Error('That picture is empty');
  if (w * h > 64e6) throw new Error(`That picture is ${w}×${h}: too big to work with in a browser tab. Shrink it below 8000×8000 first.`);
  const [c, x] = canvas(w, h);
  x.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return { w, h, data: x.getImageData(0, 0, w, h).data };
}

/** Everything opened at once stays under this many pixels (RGBA, kept twice: page and worker) */
export const MAX_PIXELS = 64e6;

/** All frames of a GIF (one frame for a still), stopping at maxPixels in all */
export async function decodeGifFile(blob, maxPixels = MAX_PIXELS) {
  const g = decodeGif(new Uint8Array(await blob.arrayBuffer()), { maxPixels });
  const out = g.frames.map((f) => ({ w: g.w, h: g.h, data: f.data, delay: f.delay }));
  out.truncated = g.truncated;
  return out;
}

/** A cut-out of an image */
export function cut(img, x, y, w, h, ox = 0, oy = 0, cw = w, ch = h) {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let j = 0; j < h; j++) {
    const sy = y + j, ty = oy + j;
    if (sy < 0 || sy >= img.h || ty < 0 || ty >= ch) continue;
    for (let i = 0; i < w; i++) {
      const sx = x + i, tx = ox + i;
      if (sx < 0 || sx >= img.w || tx < 0 || tx >= cw) continue;
      const s = (sy * img.w + sx) * 4, t = (ty * cw + tx) * 4;
      out[t] = img.data[s]; out[t + 1] = img.data[s + 1]; out[t + 2] = img.data[s + 2]; out[t + 3] = img.data[s + 3];
    }
  }
  return { w: cw, h: ch, data: out };
}

/** Aseprite / TexturePacker style sheet JSON (hash or array) → cells, tags, fps, pivot. Null if it isn't one. */
export function parseSheetJson(js) {
  if (!js || !js.frames) return null;
  const list = Array.isArray(js.frames) ? js.frames.map((f) => [f.filename || '', f]) : Object.entries(js.frames);
  if (!list.length) return null;
  const cells = list.map(([name, f]) => {
    if (f.rotated) throw new Error('rotated frames aren’t supported: export the sheet without rotation');
    const r = f.frame || f;
    const ss = f.spriteSourceSize || { x: 0, y: 0 }, so = f.sourceSize || { w: r.w, h: r.h };
    return { name, x: r.x, y: r.y, w: r.w, h: r.h, ox: ss.x || 0, oy: ss.y || 0, cw: so.w || r.w, ch: so.h || r.h, dur: f.duration || 0 };
  });
  const meta = js.meta || {};
  const tags = (meta.frameTags || []).map((t) => ({ name: String(t.name), from: Math.max(0, t.from | 0), to: Math.min(cells.length - 1, t.to | 0) })).filter((t) => t.to >= t.from);
  const durs = cells.map((c) => c.dur).filter(Boolean);
  const fps = meta.fps || (durs.length ? Math.round(1000 / (durs.reduce((a, b) => a + b, 0) / durs.length)) : 0);
  return { cells, tags, fps, pivot: meta.pivot_px || null, image: meta.image || null };
}

/** Frames out of a sheet image with its parsed JSON: every frame back to its full cell size */
export function sliceByJson(img, sheet) {
  return sheet.cells.map((c) => ({ ...cut(img, c.x, c.y, c.w, c.h, c.ox, c.oy, c.cw, c.ch), name: c.name, delay: c.dur || 0 }));
}

/** Frames out of a sheet laid out as an even grid. count: stop after this many (0 = all non-empty). */
export function sliceGrid(img, cols, rows, count = 0) {
  const cw = Math.floor(img.w / cols), ch = Math.floor(img.h / rows), out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (count && out.length >= count) return out;
    const f = cut(img, c * cw, r * ch, cw, ch);
    if (!count && isEmpty(f)) continue;  // trailing empty cells
    out.push({ ...f, name: `frame ${out.length + 1}` });
  }
  return out;
}

const isEmpty = (f) => { for (let i = 3; i < f.data.length; i += 4) if (f.data[i] > 8) return false; return true; };

/** Guess an even grid from a sheet with a transparent background: the most cells whose borders
 * run through clear pixels only. Returns { cols, rows } (1×1 when there's no telling). */
export function guessGrid(img) {
  const { w, h, data } = img;
  const colClear = (x) => { let n = 0; for (let y = 0; y < h; y++) if (data[(y * w + x) * 4 + 3] <= 8) n++; return n / h; };
  const rowClear = (y) => { let n = 0; for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] <= 8) n++; return n / w; };
  let clearPx = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] <= 8) clearPx++;
  if (clearPx / (w * h) < 0.2) return { cols: 1, rows: 1 };
  const best = (n, clear) => {
    let pick = 1;
    for (let k = 2; k <= Math.min(64, Math.floor(n / 8)); k++) {
      if (n % k) continue;
      const step = n / k;
      let ok = true;
      for (let i = 1; i < k && ok; i++) ok = clear(i * step) > 0.97 && clear(i * step - 1) > 0.97;
      if (ok) pick = k;
    }
    return pick;
  };
  return { cols: best(w, colClear), rows: best(h, rowClear) };
}

/**
 * Turn a list of files into something to work on.
 * Returns { name, kind: 'image'|'animation'|'batch', frames: [{ w, h, data, name, delay }], tags, fps,
 *           groups (sheets, for sending back out the same way), palettes: [File], warn: [] }
 */
export async function readFiles(fileList, { relPath = (f) => f.relPath || f.webkitRelativePath || f.name, keepOrder = false } = {}) {
  const files = [...fileList];
  const palettes = files.filter((f) => PALETTE_RE.test(f.name) && !IMAGE_RE.test(f.name));
  const jsons = files.filter((f) => /\.json$/i.test(f.name));
  const images = files.filter((f) => IMAGE_RE.test(f.name) || /^image\//.test(f.type));
  const warn = [];
  const byPath = new Map(images.map((f) => [relPath(f), f]));
  const used = new Set();
  const frames = [], tags = [], groups = [];
  let fps = 0;
  // sheets with JSON first
  for (const jf of jsons.sort((a, b) => natural(relPath(a), relPath(b)))) {
    let sheet = null;
    try { sheet = parseSheetJson(JSON.parse(await jf.text())); } catch (e) { warn.push(`${jf.name}: ${e.message}`); continue; }
    if (!sheet) continue;
    const p = relPath(jf), dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
    const imgFile = (sheet.image && byPath.get(dir + sheet.image)) || byPath.get(p.replace(/\.json$/i, '.png')) || [...byPath.values()].find((f) => stem(f.name) === stem(jf.name));
    if (!imgFile) { warn.push(`${jf.name}: its picture is missing`); continue; }
    used.add(imgFile);
    const img = await decodeImage(imgFile);
    const start = frames.length;
    frames.push(...sliceByJson(img, sheet));
    for (const t of sheet.tags) tags.push({ name: t.name, from: start + t.from, to: start + t.to });
    if (!sheet.tags.length) tags.push({ name: stem(jf.name), from: start, to: frames.length - 1 });
    fps ||= sheet.fps;
    const cell = sheet.cells[0];
    groups.push({ path: relPath(imgFile), from: start, to: frames.length - 1,
      pivot: sheet.pivot ? { x: sheet.pivot.x / cell.cw, y: sheet.pivot.y / cell.ch } : null, fps: sheet.fps || 0 });
  }
  const rest = images.filter((f) => !used.has(f));
  if (!keepOrder) rest.sort((a, b) => natural(relPath(a), relPath(b)));
  let total = frames.reduce((n, f) => n + f.w * f.h, 0);
  for (const f of rest) {
    if (total >= MAX_PIXELS) { warn.push(`${f.name} and the rest: that's more than a browser tab can hold at once`); break; }
    try {
      if (/\.gif$/i.test(f.name) || f.type === 'image/gif') {
        const g = await decodeGifFile(f, MAX_PIXELS - total);
        if (g.truncated) warn.push(`${f.name}: only its first ${g.length} frames fit in memory`);
        total += g.reduce((n, fr) => n + fr.w * fr.h, 0);
        const start = frames.length;
        g.forEach((fr, i) => frames.push({ ...fr, name: g.length > 1 ? `${stem(f.name)} ${i + 1}` : stem(f.name) }));
        if (g.length > 1) {
          tags.push({ name: stem(f.name), from: start, to: frames.length - 1 });
          fps ||= Math.round(1000 / (g.reduce((n, fr) => n + fr.delay, 0) / g.length));
        }
      } else { const im = await decodeImage(f); total += im.w * im.h; frames.push({ ...im, name: stem(f.name) }); }
    } catch (e) { warn.push(`${f.name}: ${e.message || e}`); }
  }
  if (!frames.length) return { frames, palettes, warn, kind: 'image', tags: [], groups: [], fps: 0, name: '' };
  const same = frames.every((f) => f.w === frames[0].w && f.h === frames[0].h);
  const kind = frames.length === 1 ? 'image' : (groups.length || (same && (tags.length || rest.length > 1))) ? 'animation' : 'batch';
  const first = groups[0] ? groups[0].path.split('/')[0] : stem((rest[0] || jsons[0] || files[0]).name);
  return { name: first || 'sprite', kind, frames, tags, groups, fps: fps || 12, palettes, warn };
}
