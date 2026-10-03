// Passing work between PixelForge and the other Keyframe.it Studio tools. They share an origin, so
// one page writes a bundle of files into IndexedDB and opens the other, which takes it (read once,
// then deleted). Same database, store and record shape as the 2D editor (src/handoff.ts), Sprite
// Puppeteer (js/app/bridge.js) and MeshForge (js/web/puppeteer.js):
//   { kind, from, name, files: [{ path, type, data: Blob }], createdAt }
//   kind 'pixelforge' → /pixelforge#from-studio : pictures or sheets (PNG + JSON) to convert here
//   kind 'sheets'     → /sprite-puppeteer#from-keyframe : an animated sprite-sheet character
//   kind 'image'      → /sprite-puppeteer#from-keyframe : one sprite to rig
import { buildSheet, canvasPng, frameCanvas, slug } from './exporter.js';

const DB = 'keyframe-handoff', STORE = 'bundles', KEY = 'next', MAX_AGE = 30 * 60000;
export const PUPPETEER_URL = '/sprite-puppeteer#from-keyframe';

function open() {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE); };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error || new Error('Storage is not available'));
  });
}

export async function putHandoff(h) {
  const db = await open();
  try {
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(h, KEY);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('Could not hand it over (storage full?)'));
    });
  } finally { db.close(); }
}

/** The waiting bundle if it's one of `kinds` (and fresh); it is deleted either way once it's ours */
export async function takeHandoff(kinds) {
  const db = await open();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE), g = st.get(KEY);
      let out = null;
      g.onsuccess = () => {
        const h = g.result;
        if (h && kinds.includes(h.kind)) { out = Date.now() - h.createdAt < MAX_AGE ? h : null; st.delete(KEY); }
      };
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
    });
  } finally { db.close(); }
}

/** A tab opened inside the click (later it would be a blocked pop-up), with a note while we work */
export function openPendingTab(message) {
  const w = window.open('', '_blank');
  if (!w) return null;
  try {
    w.document.title = 'Opening…';
    const light = document.documentElement.dataset.theme === 'light';
    w.document.body.style.cssText = `margin:0;display:grid;place-items:center;height:100vh;background:${light ? '#e4e3ea' : '#111015'};color:${light ? '#1c1b22' : '#e5e3ec'};font:16px system-ui,sans-serif`;
    w.document.body.textContent = message;
  } catch { /* still usable */ }
  return w;
}

/** The bundle as Files with their folder paths (what io.readFiles takes) */
export function bundleFiles(h) {
  return h.files.map((f) => {
    const file = new File([f.data], f.path.slice(f.path.lastIndexOf('/') + 1), { type: f.type });
    file.relPath = f.path;
    return file;
  });
}

const DIRS = /_(N|NE|E|SE|S|SW|W|NW)$/;

/**
 * Sheets for Sprite Puppeteer: one PNG + JSON per group under "<name>/pixel/<set>/", tags named
 * "<move>_<compass>" (a tag without a direction faces east: Sprite Puppeteer mirrors it for west).
 * groups: [{ set, stem, from, to, pivot: {x, y} frame px | null }], frames: indexed results.
 */
export async function puppeteerSheets(name, frames, palette, groups, tags, fps) {
  const files = [];
  const base = slug(name);
  for (const g of groups) {
    const list = frames.slice(g.from, g.to + 1);
    const local = tags.filter((t) => t.from >= g.from && t.to <= g.to).map((t) => ({ name: DIRS.test(t.name) ? t.name : `${slug(t.name)}_E`, from: t.from - g.from, to: t.to - g.from }));
    if (!local.length) local.push({ name: `${slug(g.stem || name)}_E`, from: 0, to: list.length - 1 });
    const cw = Math.max(...list.map((f) => f.w)), ch = Math.max(...list.map((f) => f.h));
    const pivot = g.pivot || { x: cw / 2, y: floorOf(list, cw, ch) };
    const stem = slug(g.stem || base);
    const { canvas, json } = buildSheet(list, palette, { name: stem, tags: local, fps: g.fps || fps, image: `${stem}.png`, pivot });
    files.push({ path: `${base}/pixel/${g.set || 'side'}/${stem}.png`, type: 'image/png', data: await canvasPng(canvas) });
    files.push({ path: `${base}/pixel/${g.set || 'side'}/${stem}.json`, type: 'application/json', data: new Blob([JSON.stringify(json)], { type: 'application/json' }) });
  }
  return files;
}

/** The lowest opaque row (+1) over all frames, as placed on a cw×ch cell (feet on the floor) */
function floorOf(list, cw, ch) {
  let low = 0;
  for (const f of list) {
    const oy = ch - f.h;
    for (let y = f.h - 1; y >= 0; y--) {
      let hit = false;
      for (let x = 0; x < f.w; x++) if (f.idx[y * f.w + x] >= 0) { hit = true; break; }
      if (hit) { low = Math.max(low, oy + y + 1); break; }
    }
  }
  return low || ch;
}

/** One frame as a PNG file for Sprite Puppeteer to rig */
export async function puppeteerImage(name, frame, palette) {
  return [{ path: `${slug(name)}.png`, type: 'image/png', data: await canvasPng(frameCanvas(frame, palette, 1)) }];
}
