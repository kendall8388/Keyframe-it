// PixelForge: the page. Holds the open pictures, the settings and the result, wires the inspector,
// the stage, touch-ups, history, export and the hand-overs to the other Keyframe.it Studio tools.
import { DEFAULTS, normalize, frameSizer, trimRects } from '../core/pipeline.js';
import { layout } from '../core/resample.js';
import { borderColor } from '../core/filters.js';
import { PALETTES, parsePaletteText, paletteFromPixels } from '../core/palettes.js';
import { parseHex, toHex, makePalette, nearest, rgbToLab } from '../core/color.js';
import { LOOKS, applyLook } from './presets.js';
import { readFiles, decodeImage, cut, guessGrid, sliceGrid, IMAGE_RE, PALETTE_RE } from './io.js';
import { Viewer } from './view.js';
import { frameCanvas, canvasPng, download, buildSheet, gifBlob, zipAll, paletteZip, slug } from './exporter.js';
import { putHandoff, takeHandoff, completeHandoff, failHandoff, openPendingTab, bundleFiles, puppeteerSheets, puppeteerImage, PUPPETEER_URL } from './handoff.js';
import { installLab, detectSheet, sliceDialog, editFrame, shiftFrame, tileFile, duration } from './lab.js';
import { initAgent } from './agent.js';
import { initProjects } from './projects.js';
let projects = null;

const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const STORE_KEY = 'pixelforge.settings';
const store = {
  get() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; } },
  set(v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------------------------------------------------------------- state
export const S = {
  doc: null,            // { name, kind, frames: [{ w, h, data, name, delay }], tags, groups, fps, from }
  settings: normalize(store.get() || {}),
  result: null,         // { palette: [[r,g,b]], frames: [{ w, h, idx }], background }
  ver: 0,               // bumps with every new result
  // touch-ups, per frame: Map(placement key → Int32Array: -1 none, -2 erased, else 0xRRGGBB). Keyed by
  // where the picture sits in the result (size, fit, trim…), so going back to a size brings them back
  editStore: [],
  editVer: [],
  cur: 0,
  playing: false, range: null,
  tool: 'move', color: [0, 0, 0], sel: -1,
  look: null,
  undo: [], redo: [],
  running: false, pending: false, runId: 0, lastError: '', runKeys: new Map(),
  waiters: [],
};

// ---------------------------------------------------------------- the worker
let worker = null, inline = null, inlineP = null;
function startWorker() {
  try {
    worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => onWorker(e.data);
    worker.onerror = (e) => {
      console.warn('PixelForge: worker failed, running on the page', e);
      worker = null;
      // whatever was posted is lost: hand the frames over again and redo the run on the page
      if (S.doc) { post({ type: 'frames', frames: S.doc.frames.map((f) => ({ w: f.w, h: f.h, data: f.data })) }); restartRun(); }
      else S.running = false;
    };
  } catch (e) { worker = null; }
}
startWorker();
const post = async (msg, transfer) => {
  if (worker) { worker.postMessage(msg, transfer || []); return; }
  // no module workers (old browser): same code on the page
  inline ||= await (inlineP ||= Promise.all([import('../core/pipeline.js'), import('../core/resample.js')])
    .then(([{ run }, { detectScale }]) => ({ run, detectScale, frames: [], cache: new Map() })));
  setTimeout(() => {
    if (msg.type === 'frames') { inline.frames = msg.frames; inline.cache.clear(); return; }
    if (msg.type === 'detect') { onWorker({ type: 'detect', id: msg.id, scale: inline.detectScale(inline.frames[msg.index || 0]) }); return; }
    try { onWorker({ type: 'result', id: msg.id, ...inline.run(inline.frames, msg.settings, { animated: msg.animated, cache: inline.cache }) }); }
    catch (err) { onWorker({ type: 'error', id: msg.id, message: err.message }); }
  }, 0);
};

let busyTimer = 0;
function onWorker(m) {
  if (m.type === 'detect') { onDetect(m.scale); return; }
  if (m.type === 'progress') { if (m.id === S.runId) showBusy(`Forging… ${Math.round(100 * m.done / m.total)}%`); return; }
  if (m.id !== S.runId) return;
  S.running = false;
  clearTimeout(busyTimer); $('busy').hidden = true;
  if (m.type === 'error') {
    S.lastError = m.message;
    toast(`Something went wrong: ${m.message}`, 6000, true);
    if (S.pending) { S.pending = false; run(); return; }
    flushWaiters();
    return;
  }
  S.lastError = '';
  const key = S.runKeys.get(m.id);
  S.runKeys.delete(m.id);
  if (S.pending) { S.pending = false; run(); }
  takeResult(m, key);
  if (!S.running) flushWaiters();
}
function showBusy(text) { const b = $('busy'); b.firstElementChild.textContent = text; b.hidden = false; }

function run() {
  if (!S.doc) return;
  if (S.running) { S.pending = true; return; }
  S.running = true;
  S.runId++;
  S.runKeys.set(S.runId, placeKey());
  clearTimeout(busyTimer);
  busyTimer = setTimeout(() => showBusy('Forging…'), 160);
  post({ type: 'run', id: S.runId, settings: S.settings, animated: S.doc.kind === 'animation' });
}
/** Start over (a new picture, a different kind): a run still in the worker is for the old one, so
 * its result is ignored (its id is stale) and a fresh run queues behind it */
function restartRun() { S.running = false; S.pending = false; S.runId++; run(); }
/** Which touch-ups apply: everything that decides where the picture lands in the result */
function placeKey() { const s = S.settings; return JSON.stringify([s.size, S.doc ? S.doc.kind : '', s.size.trim ? s.alpha : 0]); }
let runTimer = 0;
function scheduleRun(ms = 40) { clearTimeout(runTimer); runTimer = setTimeout(() => { runTimer = 0; run(); }, ms); }
/** resolves once the result matches the current settings */
export function settled() {
  if (!S.doc || (!S.running && !S.pending && !runTimer)) return Promise.resolve();
  return new Promise((res) => S.waiters.push(res));
}
function flushWaiters() { if (S.running || S.pending || runTimer) return; const w = S.waiters; S.waiters = []; w.forEach((f) => f()); }

// ---------------------------------------------------------------- the open document
/** Where frame i's source lands in its result: the trim rectangle t (source px) and the layout L
 * of that rectangle in the result (the same maths the worker uses) */
let trimCache = { key: '', rects: [] };
function placement(i) {
  const d = S.doc, s = S.settings, animated = d.kind === 'animation';
  const key = `${s.size.trim}|${s.alpha}|${animated}|${S.docVer}`;
  if (trimCache.key !== key) trimCache = { key, rects: trimRects(d.frames, s, animated) };
  const rects = trimCache.rects;
  const dims = d.frames.map((f, k) => (rects[k] ? { w: rects[k].w, h: rects[k].h } : f));
  const t = rects[i] || { x: 0, y: 0, w: d.frames[i].w, h: d.frames[i].h };
  return { t, L: layout(t.w, t.h, frameSizer(dims, s, animated)(dims[i])), pad: s.size.pad };
}

/** Put a set of frames on the stage */
export async function setDoc(doc, { keepSettings = true, note = '', remap = null, settings = null, preserveSize = false } = {}) {
  if (!doc || !doc.frames || !doc.frames.length) throw new Error('There are no frames to open');
  if (!remap && doc !== S.doc && projects) await projects.beforeReplace();
  stopPlay();
  const old = S.doc;
  S.doc = doc;
  S.docVer = (S.docVer || 0) + 1;
  S.cur = 0; S.range = null;
  S.result = null;
  if (remap && old) {
    // the same work with frames added or taken away: keep touch-ups and history, renumbered
    const store = doc.frames.map(() => new Map()), ver = doc.frames.map(() => 0);
    S.editStore.forEach((m, i) => { const j = remap(i); if (j >= 0 && m) store[j] = m; });
    S.editStore = store; S.editVer = ver;
    const fix = (list) => list.filter((e) => e.t !== 'paint' || remap(e.frame) >= 0).map((e) => (e.t === 'paint' ? { ...e, frame: remap(e.frame) } : e));
    S.undo = fix(S.undo); S.redo = fix(S.redo);
  } else {
    S.editStore = doc.frames.map(() => new Map()); S.editVer = doc.frames.map(() => 0);
    S.undo = []; S.redo = [];
  }
  lastChange = { key: null, at: 0 };
  srcCanvases = [];
  if (!keepSettings) S.settings = normalize({});
  if (settings) S.settings = normalize(settings);
  // a sensible width for this picture when it's much smaller than the setting
  const f0 = doc.frames[0];
  if (!preserveSize && S.settings.size.width > f0.w) S.settings.size.width = Math.max(8, Math.min(f0.w, 64));
  $('docName').value = doc.name || '';
  post({ type: 'frames', frames: doc.frames.map((f) => ({ w: f.w, h: f.h, data: f.data })) });
  post({ type: 'detect', id: 0, index: 0 });
  showUI();
  syncControls();
  syncHistory();
  restartRun();
  if (note) toast(note, 4200);
}

function showUI() {
  const has = !!S.doc;
  $('empty').hidden = has;
  $('cardIntro').hidden = has;
  for (const id of ['cardSource', 'cardLooks', 'cardSize', 'cardPicture', 'cardPalette', 'cardDither', 'cardFinish', 'cardExport']) $(id).hidden = !has;
  $('tabs').hidden = !has;
  if (!has) { document.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = true; }); return; }
  setTab(curTab);
  const n = S.doc.frames.length, anim = S.doc.kind === 'animation';
  $('cardAnim').hidden = !anim;
  $('transport').hidden = n < 2;
  $('kindSeg').hidden = n < 2;
  $('bDropFrame').hidden = n < 2;
  $('exGif').disabled = !anim;
  $('exSheet').disabled = n < 2;
  $('fps').value = S.doc.fps || 12;
  for (const b of $('kindSeg').children) b.setAttribute('aria-pressed', String(b.dataset.kind === S.doc.kind));
  $('exPuppeteer').textContent = anim ? '🕹 Open in Sprite Puppeteer ↗' : '🕹 Rig it in Sprite Puppeteer ↗';
  $('exPuppeteer').title = anim
    ? 'Open the animation in Sprite Puppeteer, to play-test it in the arena and export for Godot, Unity or GameMaker'
    : 'Open this sprite in Sprite Puppeteer, put a skeleton in it and animate it';
  srcInfo();
  buildTags();
  buildStrip();
}

function srcInfo() {
  const d = S.doc, f = d.frames[S.cur] || d.frames[0];
  const what = d.kind === 'animation' ? `${d.frames.length} frames` : d.kind === 'batch' ? `${d.frames.length} pictures` : 'one picture';
  $('srcInfo').textContent = `${what} · ${f.w}×${f.h}${d.from ? ` · from ${d.from}` : ''}`;
  const r = S.result && S.result.frames[S.cur];
  $('meta').textContent = r ? `${d.name || 'untitled'} · ${f.w}×${f.h} → ${r.w}×${r.h} · ${S.result.palette.length} colours` : (d.name || 'untitled');
}

function onDetect(scale) {
  const h = $('scaleHint');
  if (!S.doc || scale < 2) { h.hidden = true; return; }
  const f = S.doc.frames[0];
  h.hidden = false;
  h.textContent = `This looks like pixel art already, shown ${scale}× bigger (${Math.round(f.w / scale)}×${Math.round(f.h / scale)} real pixels). `;
  const b = document.createElement('button');
  b.className = 'mini'; b.textContent = 'Use its pixel grid';
  b.onclick = () => change((s) => { s.size.width = Math.round(f.w / scale); s.size.lock = true; s.resample = 'nearest'; s.prep.smooth = 0; }, 'pixel grid');
  h.appendChild(b);
}

// ---------------------------------------------------------------- opening things
async function openFiles(list, { add = false, keepOrder = false } = {}) {
  const files = [...list];
  if (!files.length) return false;
  // a palette file on its own: use it as the palette
  if (files.every((f) => PALETTE_RE.test(f.name) && !IMAGE_RE.test(f.name))) { await importPalette(files[0]); return; }
  showBusy('Reading…');
  try {
    const r = await readFiles(files, { keepOrder });
    if (!r.frames.length) { toast(r.warn[0] || 'Nothing in there that PixelForge can open. Try a PNG, JPG, WebP or GIF.', 5000, true); return; }
    const palette = r.palettes.length ? await readPalette(r.palettes[0]) : null;
    const settings = palette ? { ...clone(S.settings), palette: { ...S.settings.palette, mode: 'custom', custom: palette.map(toHex) } } : null;
    if (add && S.doc) {
      const d = S.doc, start = d.frames.length;
      d.frames.push(...r.frames);
      for (const t of r.tags) d.tags.push({ ...t, from: t.from + start, to: t.to + start });
      if (d.kind === 'image') d.kind = r.frames.every((f) => f.w === d.frames[0].w && f.h === d.frames[0].h) ? 'animation' : 'batch';
      await setDoc(d, { settings, note: `Added ${r.frames.length} ${r.frames.length > 1 ? 'pictures' : 'picture'}.`, remap: (k) => k });
      return true;
    }
    const doc = { name: r.name, kind: r.kind, frames: r.frames, tags: r.tags, groups: r.groups, fps: r.fps, from: '' };
    const msg = r.kind === 'animation' ? `${r.frames.length} frames, one animation.` : r.kind === 'batch' ? `${r.frames.length} separate pictures, same settings for all.` : '';
    await setDoc(doc, { settings, note: [msg, r.warn.length ? `Skipped: ${r.warn.slice(0, 2).join('; ')}` : ''].filter(Boolean).join(' ') });
    if (r.kind === 'image' && !r.groups.length) maybeSlice();
    return true;
  } catch (e) { toast(e.message || String(e), 6000, true); return false; }
  finally { if (!S.running) $('busy').hidden = true; }
}

async function readPalette(file) {
  let colors = null;
  if (IMAGE_RE.test(file.name)) { const img = await decodeImage(file); colors = paletteFromPixels(img.data); }
  else colors = parsePaletteText(await file.text());
  if (!colors || colors.length < 2) { toast('That palette has fewer than 2 colours (or, for a picture, more than 256).', 5000, true); return null; }
  return colors;
}
async function importPalette(file, quiet = false) {
  const colors = await readPalette(file); if (!colors) return;
  change((s) => { s.palette.mode = 'custom'; s.palette.custom = colors.map(toHex); }, 'palette');
  setTab('colours');
  if (!quiet) toast(`Palette: ${colors.length} colours from ${file.name}.`);
}

async function loadSample() {
  showBusy('Loading the sample…');
  try {
    const img = await decodeImage(await (await fetch('/og-image.png')).blob());
    const f = cut(img, 900, 40, 280, 560);
    const settings = applyLook(S.settings, LOOKS[0]);
    settings.size = { ...settings.size, width: 56, lock: true, pad: 1 };
    settings.background = { ...settings.background, mode: 'auto' };
    await setDoc({ name: 'noir', kind: 'image', frames: [{ ...f, name: 'noir' }], tags: [], groups: [], fps: 12, from: '' },
      { settings, note: 'The sample: Keyframe.it’s noir character, background removed. Try the Looks, or drag the split to compare.' });
    setView('split');
  } catch (e) { $('busy').hidden = true; toast(`The sample didn’t load: ${e.message}`, 5000, true); }
}

/** The sample knight's painted (HD) side-view moves from Sprite Puppeteer, as one animation */
async function loadSampleAnimation() {
  showBusy('Loading the sample animation…');
  try {
    const key = 'knight-hd-side';
    if (!window.SAMPLE_DATA || !window.SAMPLE_DATA[key]) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = '/sprite-puppeteer/js/data/knight-hd-side.js'; s.onload = res; s.onerror = () => rej(new Error('its data is missing'));
        document.head.appendChild(s);
      });
    }
    const data = window.SAMPLE_DATA[key];
    const looks = data.looks.side, frames = [], tags = [], groups = [];
    for (const move of ['idle', 'walk', 'run', 'attack']) {
      const L = looks[move];
      if (!L) continue;
      const img = await decodeImage(await (await fetch(data.images[data.paths.indexOf(L.image)])).blob());
      const [cw, ch] = L.cell, start = frames.length;
      for (const [x, y, w, h, ox, oy] of L.dirs.E) frames.push({ ...cut(img, x, y, w, h, ox, oy, cw, ch), name: `${move} ${frames.length - start + 1}` });
      tags.push({ name: `${move}_E`, from: start, to: frames.length - 1 });
      groups.push({ path: `knight/side/${move}.png`, from: start, to: frames.length - 1, pivot: { x: L.pivot[0] / cw, y: L.pivot[1] / ch }, fps: 12 });
    }
    const settings = applyLook(S.settings, LOOKS[1]);
    settings.size = { ...settings.size, width: 48, lock: true, pad: 1, trim: true };
    settings.background.mode = 'off';
    await setDoc({ name: 'knight', kind: 'animation', frames, tags, groups, fps: 12, from: '' },
      { settings, note: `The sample: ${frames.length} painted frames of Sprite Puppeteer’s knight. Press play, then try Retro 8 or Game Boy.` });
    play();
  } catch (e) { $('busy').hidden = true; toast(`The sample animation didn’t load: ${e.message}`, 5000, true); }
}

// Slicing a sheet ------------------------------------------------
function maybeSlice() {
  const f = S.doc.frames[0];
  const g = detectSheet(f);
  if (g.cols * g.rows > 1) openSlice(g, `This looks like a sprite sheet: ${g.cols}×${g.rows} cells.`);
}
function openSlice() {
  if (!S.doc) return;
  stopPlay();
  sliceDialog(S.doc.frames[S.cur], srcCanvas(S.cur), async (frames,tags) => {
    await setDoc({...S.doc, kind:'animation', frames,tags,groups:[]}, {note:'Sheet sliced. Edit holds and alignment under Finish.'});
  },toast);
}

// ---------------------------------------------------------------- settings: change, history, controls
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

let lastChange = { key: null, at: 0 };
/** Change the settings with fn(settings). key: coalesces quick repeats (a slider drag) into one undo step. */
export function change(fn, key = null, silent = false) {
  const before = clone(S.settings);
  const next = clone(S.settings);
  fn(next);
  S.settings = normalize(next);
  if (JSON.stringify(before) === JSON.stringify(S.settings)) return;
  const now = Date.now();
  const top = S.undo[S.undo.length - 1];
  if (key && top && top.t === 'settings' && lastChange.key === key && now - lastChange.at < 900) top.after = clone(S.settings);
  else S.undo.push({ t: 'settings', before, after: clone(S.settings) });
  lastChange = { key, at: now };
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
  if (!silent) { S.look = key === 'look' ? S.look : null; afterSettings(); }
}
function afterSettings() {
  store.set(S.settings);
  syncControls();
  if (S.doc) scheduleRun(40);
  syncHistory();
}

function undo() {
  lastChange = { key: null, at: 0 };
  const e = S.undo.pop();
  if (!e) return;
  S.redo.push(e);
  if (e.t === 'settings') { S.settings = clone(e.before); afterSettings(); }
  else if (e.t === 'paint') { applyPaint(e, 'before'); }
  syncHistory();
}
function redo() {
  lastChange = { key: null, at: 0 };
  const e = S.redo.pop();
  if (!e) return;
  S.undo.push(e);
  if (e.t === 'settings') { S.settings = clone(e.after); afterSettings(); }
  else if (e.t === 'paint') { applyPaint(e, 'after'); }
  syncHistory();
}
function syncHistory() { $('bUndo').disabled = !S.undo.length; $('bRedo').disabled = !S.redo.length; }

function fmt(k, v) {
  if (v == null) return '';
  if (k === 'lines') return `${(+v).toFixed(2).replace(/\.?0+$/, '')}×`;
  if (k === 'prep.hue') return `${Math.round(v)}°`;
  if (k === 'prep.smooth') return v ? String(v) : 'off';
  if (k.startsWith('prep.')) return `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
  if (k === 'dither.amount') return `${Math.round(v * 100)}%`;
  if (k === 'background.tol' || k === 'animation.stable') return (+v).toFixed(3);
  return String(Math.round(v));
}

function showRule(rule) {
  const m = /^([\w.]+)(!?=)(.*)$/.exec(rule);
  if (!m) return true;
  const v = String(getPath(S.settings, m[1]));
  const hit = m[3].split('|').includes(v);
  return m[2] === '=' ? hit : !hit;
}

// tabs ------------------------------------------------
const TABS = ['look', 'picture', 'colours', 'finish', 'file'];
// the settings each tab holds: a dot on the tab when any of them is changed from the default
const TAB_KEYS = { look: ['size', 'resample', 'lines'], picture: ['prep', 'background', 'alpha'], colours: ['palette', 'dither'], finish: ['cleanup', 'outline', 'animation'] };
const TAB_KEY = 'pixelforge.tab';
let curTab = (() => { try { const t = localStorage.getItem(TAB_KEY); return TABS.includes(t) ? t : 'look'; } catch { return 'look'; } })();
export function setTab(t, focus = false) {
  if (!TABS.includes(t)) return;
  curTab = t;
  try { localStorage.setItem(TAB_KEY, t); } catch { /* private mode */ }
  for (const b of $('tabs').children) {
    const on = b.dataset.tab === t;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  document.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = !S.doc || p.dataset.tab !== t; });
  $('inspector').scrollTop = 0;
}
function syncTabDots() {
  const d = normalize({});
  for (const b of $('tabs').children) {
    const keys = TAB_KEYS[b.dataset.tab] || [];
    // the size follows the picture, so only how it's shrunk counts for Look
    const changed = keys.some((k) => k === 'size' ? false : JSON.stringify(S.settings[k]) !== JSON.stringify(d[k]));
    b.querySelector('.dot').hidden = !changed;
  }
}

function syncControls() {
  const s = S.settings;
  syncTabDots();
  document.querySelectorAll('[data-k]').forEach((el) => {
    const k = el.dataset.k, v = getPath(s, k);
    if (el.classList.contains('seg')) { for (const b of el.children) b.setAttribute('aria-pressed', String(String(v) === b.dataset.v)); return; }
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'color') el.value = v ? toHex(parseHex(v)) : '#000000';
    else if (k === 'size.height' && s.size.lock !== false) { const r = S.result && S.result.frames[S.cur]; el.value = r ? r.h - 2 * s.size.pad : ''; }
    else if (document.activeElement !== el || el.type === 'range') el.value = v ?? '';
    const out = el.parentElement.querySelector('output');
    if (out) out.textContent = fmt(k, v);
  });
  document.querySelectorAll('[data-show]').forEach((el) => { el.hidden = !showRule(el.dataset.show); });
  $('olAuto').checked = !s.outline.color;
  $('olColor').value = s.outline.color ? toHex(parseHex(s.outline.color)) : '#000000';
  $('olColor').disabled = !s.outline.color;
  for (const b of $('quickW').children) b.setAttribute('aria-pressed', String(+b.dataset.w === s.size.width));
  for (const b of $('looks').children) b.setAttribute('aria-pressed', String(b.dataset.look === S.look));
  $('ditherWarn').hidden = !(S.doc && S.doc.kind === 'animation' && (s.dither.style === 'fs' || s.dither.style === 'atkinson'));
  if (S.doc) { for (const b of $('kindSeg').children) b.setAttribute('aria-pressed', String(b.dataset.kind === S.doc.kind)); }
}

function bindControls() {
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('[role="tab"]'); if (b) setTab(b.dataset.tab); });
  $('tabs').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(curTab);
    const go = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (go === undefined) return;
    e.preventDefault();
    setTab(TABS[(go + TABS.length) % TABS.length], true);
  });
  document.querySelectorAll('[data-k]').forEach((el) => {
    const k = el.dataset.k;
    if (el.classList.contains('seg')) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        change((s) => {
          setPath(s, k, b.dataset.v);
          // Colour mode starts from the background PixelForge found, so the swatch shows what's removed
          if (k === 'background.mode' && b.dataset.v === 'color' && !s.background.color) {
            const bg = (S.result && S.result.background) || (S.doc && borderColor(S.doc.frames[S.cur]));
            if (bg) s.background.color = toHex(bg);
          }
        }, k);
      });
      return;
    }
    const read = () => (el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? +el.value : el.value);
    el.addEventListener('input', () => {
      if (el.type === 'number') return;  // typed numbers apply on change (or Enter)
      change((s) => { setPath(s, k, read()); if (k === 'size.height') s.size.lock = false; }, k);
    });
    el.addEventListener('change', () => change((s) => { setPath(s, k, read()); if (k === 'size.height') s.size.lock = false; }, k));
  });
  $('quickW').append(...[16, 24, 32, 48, 64, 96, 128].map((w) => {
    const b = document.createElement('button');
    b.textContent = w; b.dataset.w = w; b.title = `${w} px wide`;
    b.onclick = () => change((s) => { s.size.width = w; }, 'size.width');
    return b;
  }));
  $('looks').append(...LOOKS.map((L) => {
    const b = document.createElement('button');
    b.textContent = L.name; b.title = L.hint; b.dataset.look = L.id;
    b.onclick = () => { S.look = L.id; change((s) => Object.assign(s, applyLook(s, L)), 'look'); };
    return b;
  }));
  $('palSelect').append(...PALETTES.map((p) => new Option(`${p.name} (${p.colors.length})`, p.id)));
  $('olAuto').onchange = () => change((s) => { s.outline.color = $('olAuto').checked ? null : (s.outline.color || '#000000'); }, 'outline.color');
  $('olColor').oninput = () => change((s) => { s.outline.color = $('olColor').value; }, 'outline.color');
  $('fps').onchange = () => { if (S.doc) { S.doc.fps = Math.max(1, Math.min(60, +$('fps').value || 12)); $('fps').value = S.doc.fps; S.docVer++; } };
  $('docName').onchange = () => { if (S.doc) { S.doc.name = $('docName').value.trim() || 'sprite'; srcInfo(); } };
  $('kindSeg').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || !S.doc || S.doc.kind === b.dataset.kind) return;
    S.doc.kind = b.dataset.kind;
    S.docVer++;
    showUI(); syncControls(); restartRun();
  };
}

// ---------------------------------------------------------------- results, touch-ups and display
let resCache = [], srcCanvases = [];
const palCache = { ver: -1, map: new Map(), pal: null };

function takeResult(m, key) {
  const prev = S.result;
  const map=S.settings.palette.mapColors || {};
  S.result = { base:m.palette, palette: m.palette.map(c=>parseHex(map[toHex(c)] || '') || c), frames: m.frames, background: m.background, key: key || placeKey() };
  S.ver++;
  resCache = [];
  // touch-ups belong to a placement: a new size hides them, going back brings them back
  if (prev && prev.key !== S.result.key && S.editStore.some((mp) => mp && mp.get(prev.key))) {
    toast(S.editStore.some((mp) => mp && mp.get(S.result.key))
      ? 'Back to an earlier size: your touch-ups for it are back.'
      : 'Your touch-ups are kept with the previous size and come back if you return to it.', 4200);
  }
  const palette = S.result.palette;
  if (S.sel >= palette.length) S.sel = -1;
  if (S.sel >= 0 && map[toHex(m.palette[S.sel])]) S.color = palette[S.sel];
  if (S.sel < 0 || !sameColor(palette[S.sel], S.color)) {
    const i = palette.findIndex((c) => sameColor(c, S.color));
    S.sel = i >= 0 ? i : 0;
    S.color = palette[S.sel] || [0, 0, 0];
  }
  buildSwatches();
  buildStrip();
  srcInfo();
  syncControls();
  viewer.refit();
  $('curColor').style.background = toHex(S.color);
}
const sameColor = (a, b) => a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function nearestIn(rgb) {
  if (palCache.ver !== S.ver) { palCache.ver = S.ver; palCache.map = new Map(); palCache.pal = makePalette(S.result.palette); }
  let i = palCache.map.get(rgb);
  if (i === undefined) {
    const lab = rgbToLab(rgb >> 16, (rgb >> 8) & 255, rgb & 255);
    i = nearest(palCache.pal, lab[0], lab[1], lab[2]);
    palCache.map.set(rgb, i);
  }
  return i;
}

/** The finished frame: the automatic result with your touch-ups on top */
export function finalFrame(i) {
  const f = S.result && S.result.frames[i];
  if (!f) return null;
  const e = editsOf(i);
  const src = S.doc.frames[i];
  const shifted = shiftFrame(f,src);
  if (!e) return {...shifted,delay:duration(src,S.doc.fps)};
  const idx = new Int16Array(shifted.idx);
  for (let p = 0; p < idx.length; p++) {
    const v = e[p];
    if (v === -1) continue;
    idx[p] = v === -2 ? -1 : nearestIn(v);
  }
  return { w: f.w, h: f.h, idx, delay:duration(src,S.doc.fps) };
}
export const finalFrames = () => S.result ? S.result.frames.map((_, i) => finalFrame(i)) : [];

function resCanvas(i) {
  const key = `${S.ver}:${S.editVer[i] || 0}`;
  const c = resCache[i];
  if (c && c.key === key) return c.canvas;
  const f = finalFrame(i);
  if (!f) return null;
  const canvas = frameCanvas(f, S.result.palette, 1);
  resCache[i] = { key, canvas };
  return canvas;
}
function srcCanvas(i) {
  if (srcCanvases[i]) return srcCanvases[i];
  const f = S.doc.frames[i];
  const c = document.createElement('canvas');
  c.width = f.w; c.height = f.h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.data), f.w, f.h), 0, 0);
  return (srcCanvases[i] = c);
}

function frameInfo() {
  if (!S.doc || !S.result) return null;
  const i = Math.min(S.cur, S.result.frames.length - 1);
  const r = S.result.frames[i], f = S.doc.frames[i];
  if (!r || !f) return null;
  const { t, L, pad } = placement(i);
  return { W: r.w, H: r.h, res: resCanvas(i), ghosts: !S.playing && $('pfGhost').checked && S.doc.kind==='animation' ?
    [...new Set([(i+S.doc.frames.length-1)%S.doc.frames.length,(i+1)%S.doc.frames.length])].filter(j=>j!==i).map(resCanvas) : [], src: srcCanvas(i), srcRect: { sx: t.x + L.sx, sy: t.y + L.sy, sw: L.sw, sh: L.sh }, dstRect: { x: L.dx + pad, y: L.dy + pad, w: L.dw, h: L.dh } };
}

// touch-up tools ------------------------------------------------
let stroke = null;
/** frame i's touch-ups for the result on show (null when there are none) */
function editsOf(i) {
  const f = S.result && S.result.frames[i], m = S.editStore[i];
  const e = f && m ? m.get(S.result.key) : null;
  return e && e.length === f.w * f.h ? e : null;
}
function editsFor(i) {
  const f = S.result.frames[i];
  let e = editsOf(i);
  if (!e) { e = new Int32Array(f.w * f.h).fill(-1); (S.editStore[i] ||= new Map()).set(S.result.key, e); }
  return e;
}
export const touchedFrames = () => (S.result ? S.result.frames.map((_, i) => { const e = editsOf(i); return e && e.some((v) => v !== -1) ? i : -1; }).filter((i) => i >= 0) : []);
function newStroke(extra = {}) { lastChange = { key: null, at: 0 }; return { t: 'paint', frame: S.cur, arr: editsFor(S.cur), key: S.result.key, changes: new Map(), ...extra }; }
function setPixel(x, y, v) {
  const f = S.result.frames[stroke.frame];
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const e = stroke.arr, p = y * f.w + x;
  if (e[p] === v) return;
  if (!stroke.changes.has(p)) stroke.changes.set(p, [e[p], v]); else stroke.changes.get(p)[1] = v;
  e[p] = v;
}
function line(x0, y0, x1, y1, v) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    setPixel(x0, y0, v);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
const rgbInt = (c) => (c[0] << 16) | (c[1] << 8) | c[2];
function toolValue() { return S.tool === 'eraser' ? -2 : S.tool === 'restore' ? -1 : rgbInt(S.color); }

function paint(phase, x, y) {
  if (!S.result) return;
  const t = S.tool;
  if (t === 'pick') { if (phase === 'down') pickAt(x, y); return; }
  if (phase === 'down') stopPlay();  // a stroke belongs to one frame
  if (t === 'fill') {
    if (phase !== 'down') return;
    stroke = newStroke();
    flood(x, y, rgbInt(S.color));
    endStroke();
    return;
  }
  if (phase === 'down') { stroke = newStroke({ x, y }); setPixel(x, y, toolValue()); }
  else if (phase === 'move' && stroke) { line(stroke.x, stroke.y, x, y, toolValue()); stroke.x = x; stroke.y = y; }
  else if (phase === 'up') { endStroke(); return; }
  else return;
  S.editVer[stroke.frame] = (S.editVer[stroke.frame] || 0) + 1;
  viewer.draw();
}
function endStroke() {
  if (!stroke) return;
  const fr = stroke.frame;
  if (stroke.changes.size) {
    S.undo.push({ t: 'paint', frame: fr, arr: stroke.arr, key: stroke.key, changes: stroke.changes });
    S.redo = [];
    syncHistory();
  }
  stroke = null;
  lastChange = { key: null, at: 0 };
  S.editVer[fr] = (S.editVer[fr] || 0) + 1;
  viewer.draw();
  updateStripThumb(fr);
}
/** Touch up pixels from code (the agent API): [{ x, y, color: '#rrggbb' | null (erase) | 'auto' (restore) }] */
export function paintPixels(frame, pixels) {
  const f = S.result && S.result.frames[frame];
  if (!f) throw new Error('Nothing is open (or no such frame)');
  const keep = S.cur;
  S.cur = frame;
  stroke = newStroke();
  S.cur = keep;
  let n = 0;
  for (const { x, y, color } of pixels) {
    let v;
    if (color === null) v = -2;
    else if (color === 'auto') v = -1;
    else { const c = parseHex(color); if (!c) { stroke = null; throw new Error(`Bad colour ${color}: use '#rrggbb', null (erase) or 'auto' (restore)`); } v = rgbInt(c); }
    if (x >= 0 && y >= 0 && x < f.w && y < f.h) n++;
    setPixel(x | 0, y | 0, v);
  }
  endStroke();
  return n;
}
function applyPaint(e, side) {
  const ed = e.arr || editsFor(e.frame);
  if (e.key) (S.editStore[e.frame] ||= new Map()).set(e.key, ed);
  for (const [p, [b, a]] of e.changes) ed[p] = side === 'before' ? b : a;
  S.editVer[e.frame] = (S.editVer[e.frame] || 0) + 1;
  if (S.cur !== e.frame) setFrame(e.frame); else viewer.draw();
  updateStripThumb(e.frame);
}
function flood(x, y, v) {
  const f = finalFrame(S.cur);
  if (!f || x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const target = f.idx[y * f.w + x], seen = new Uint8Array(f.w * f.h), stack = [y * f.w + x];
  while (stack.length) {
    const p = stack.pop();
    if (seen[p] || f.idx[p] !== target) continue;
    seen[p] = 1;
    const px = p % f.w, py = (p - px) / f.w;
    setPixel(px, py, v);
    if (px > 0) stack.push(p - 1);
    if (px < f.w - 1) stack.push(p + 1);
    if (py > 0) stack.push(p - f.w);
    if (py < f.h - 1) stack.push(p + f.w);
  }
}
function pickAt(x, y) {
  const f = finalFrame(S.cur);
  if (!f || x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const k = f.idx[y * f.w + x];
  if (k < 0) return;
  selectSwatch(k);
}

// picking the background colour off the original
let pickingBg = null;
function startBgPick() {
  if (!S.doc || !S.result) return;
  pickingBg = { view: viewer.mode };
  setView('source');
  $('stage').classList.add('picking');
  toast('Click the background colour on the picture.', 3000);
}
function bgPickAt(ev) {
  const fi = frameInfo();
  if (!fi) { $('stage').classList.remove('picking'); if (pickingBg) setView(pickingBg.view); pickingBg = null; return; }
  const r = viewer.canvas.getBoundingClientRect();
  const mx = (ev.clientX - r.left) * viewer.dpr, my = (ev.clientY - r.top) * viewer.dpr;
  const ox = (mx - viewer.ox) / viewer.z, oy = (my - viewer.oy) / viewer.z;
  const s = fi.srcRect, d = fi.dstRect;
  const sx = Math.floor(s.sx + (ox - d.x) / d.w * s.sw), sy = Math.floor(s.sy + (oy - d.y) / d.h * s.sh);
  const f = S.doc.frames[S.cur];
  $('stage').classList.remove('picking');
  setView(pickingBg.view);
  pickingBg = null;
  if (sx < 0 || sy < 0 || sx >= f.w || sy >= f.h) return;
  const i = (sy * f.w + sx) * 4;
  const hex = toHex([f.data[i], f.data[i + 1], f.data[i + 2]]);
  change((st) => { st.background.mode = 'color'; st.background.color = hex; }, 'background.color');
}

// swatches ------------------------------------------------
function lockedSet() { return new Set((S.settings.palette.locked || []).map((h) => toHex(parseHex(h)))); }
function buildSwatches() {
  const box = $('swatches');
  box.textContent = '';
  if (!S.result) return;
  const locked = lockedSet();
  S.result.palette.forEach((c, i) => {
    const b = document.createElement('button');
    const hex = toHex(c);
    b.style.background = hex;
    b.title = `${hex}${locked.has(hex) ? ' (kept)' : ''}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === S.sel));
    if (locked.has(hex)) b.classList.add('locked');
    b.onclick = () => selectSwatch(i);
    box.appendChild(b);
  });
  syncSwatchBar();
}
function selectSwatch(i) {
  S.sel = i; S.color = S.result.palette[i];
  $('curColor').style.background = toHex(S.color);
  for (const [k, b] of [...$('swatches').children].entries()) b.setAttribute('aria-selected', String(k === i));
  if (S.tool === 'move' || S.tool === 'pick' || S.tool === 'eraser' || S.tool === 'restore') setTool('pencil');
  syncSwatchBar();
}
function syncSwatchBar() {
  const c = S.result && S.result.palette[S.sel];
  $('swHex').textContent = c ? toHex(c) : '—';
  const kept = c && lockedSet().has(toHex(c));
  $('swLock').textContent = kept ? 'Kept ✓' : 'Keep';
  $('swLock').setAttribute('aria-pressed', String(!!kept));
  for (const id of ['swLock', 'swEdit', 'swDel']) $(id).disabled = !c;
}
function toCustom(fn) {
  change((s) => {
    const list = S.result.palette.map(toHex);
    fn(list, s);
    s.palette.mode = 'custom'; s.palette.custom = list;
  }, 'palette');
}
function bindSwatchBar() {
  $('swLock').onclick = () => {
    const c = S.result && S.result.palette[S.sel];
    if (!c) return;
    const hex = toHex(c);
    change((s) => { const L = (s.palette.locked || []).map((h) => toHex(parseHex(h))); s.palette.locked = L.includes(hex) ? L.filter((h) => h !== hex) : [...L, hex]; }, 'lock');
  };
  let pickMode = null;
  const picker = $('swPicker');
  $('swEdit').onclick = () => { pickMode = 'edit'; picker.value = toHex(S.result.palette[S.sel]); picker.click(); };
  $('swAdd').onclick = () => { pickMode = 'add'; picker.value = '#888888'; picker.click(); };
  picker.onchange = () => {
    const v = picker.value;
    if (pickMode === 'edit') { const i = S.sel; toCustom((list) => { list[i] = v; }); S.color = parseHex(v); }
    else if (pickMode === 'add') toCustom((list) => { if (!list.includes(v)) list.push(v); });
  };
  $('swDel').onclick = () => {
    if (!S.result || S.result.palette.length <= 2) { toast('A palette needs at least two colours.'); return; }
    const i = S.sel;
    toCustom((list) => { list.splice(i, 1); });
  };
}

// frames strip and playback ------------------------------------------------
function buildStrip() {
  const strip = $('strip');
  if (!S.doc || S.doc.frames.length < 2) { strip.textContent = ''; return; }
  const n = S.doc.frames.length;
  if (strip.children.length !== n || strip.dataset.ver !== String(S.docVer)) {
    strip.dataset.ver = String(S.docVer);
    strip.textContent = '';
    for (let i = 0; i < n; i++) {
      const b = document.createElement('button');
      b.setAttribute('role', 'option');
      b.title = S.doc.frames[i].name || `Frame ${i + 1}`;
      const c = document.createElement('canvas');
      b.appendChild(c);
      const t = S.doc.tags.find((t) => t.from === i);
      if (t) { const m = document.createElement('span'); m.className = 'tagmark'; m.textContent = t.name.replace(/_/g, ' '); b.appendChild(m); }
      b.onclick = () => { stopPlay(); setFrame(i); };
      b.draggable = true;
      b.ondragstart = ev => ev.dataTransfer.setData('application/x-pf-frame', String(i));
      b.ondragover = ev => ev.preventDefault();
      b.ondrop = ev => {
        ev.preventDefault();
        const from = ev.dataTransfer.getData('application/x-pf-frame');
        if (from !== '') labEdit({index:+from,to:i}).catch(err=>toast(err.message));
      };
      strip.appendChild(b);
    }
  }
  for (let i = 0; i < n; i++) updateStripThumb(i);
  markStrip();
}
function updateStripThumb(i) {
  const b = $('strip').children[i];
  if (!b) return;
  const c = b.querySelector('canvas'), src = S.result ? resCanvas(i) : srcCanvas(i);
  if (!src) return;
  c.width = src.width; c.height = src.height;
  c.style.width = `${Math.max(16, Math.round(40 * src.width / src.height))}px`;
  const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0);
}
function markStrip() {
  if (S.doc && !S.playing) showFrameValues();
  const kids = $('strip').children;
  for (let i = 0; i < kids.length; i++) kids[i].setAttribute('aria-selected', String(i === S.cur));
  const k = kids[S.cur];
  if (k && !S.playing) k.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('fcount').textContent = S.doc ? `${S.cur + 1} / ${S.doc.frames.length}` : '';
}
export function setFrame(i) {
  if (!S.doc) return;
  S.cur = Math.max(0, Math.min(S.doc.frames.length - 1, i));
  markStrip();
  srcInfo();
  viewer.refit();
}
let playT = 0, playRaf = 0;
function play() {
  if (!S.doc || S.doc.frames.length < 2) return;
  cancelAnimationFrame(playRaf);
  S.playing = true; $('bPlay').textContent = '❚❚'; $('bPlay').setAttribute('aria-label', 'Pause');
  playT = performance.now();
  const tick = (now) => {
    if (!S.playing) return;
    const step = duration(S.doc.frames[S.cur],S.doc.fps);
    if (now - playT >= step) {
      playT = Math.max(now - 250,playT + step);
      const [a, b] = S.range || [0, S.doc.frames.length - 1];
      let n = S.cur + 1;
      if (n > b || n < a) n = a;
      S.cur = n; markStrip(); viewer.draw();
      $('fcount').textContent = `${S.cur + 1} / ${S.doc.frames.length}`;
    }
    playRaf = requestAnimationFrame(tick);
  };
  playRaf = requestAnimationFrame(tick);
}
function stopPlay() { const wasPlaying = S.playing; S.playing = false; if (S.doc && wasPlaying) { showFrameValues(); viewer.draw(); } cancelAnimationFrame(playRaf); $('bPlay').textContent = '▶'; $('bPlay').setAttribute('aria-label', 'Play'); }
function buildTags() {
  const box = $('tags');
  box.textContent = '';
  if (!S.doc || !S.doc.tags.length) return;
  const all = document.createElement('button');
  all.innerHTML = `<span>All frames</span><i>${S.doc.frames.length}</i>`;
  all.onclick = () => { S.range = null; setFrame(0); play(); };
  box.appendChild(all);
  for (const t of S.doc.tags) {
    const b = document.createElement('button');
    const label = document.createElement('span'); label.textContent = t.name;
    const n = document.createElement('i'); n.textContent = `${t.from + 1}–${t.to + 1}`;
    b.append(label, n);
    b.title = 'Play just this move';
    b.onclick = () => { S.range = [t.from, t.to]; setFrame(t.from); play(); };
    box.appendChild(b);
  }
}

// view and tools ------------------------------------------------
function setView(mode) {
  viewer.mode = mode;
  for (const b of $('viewMode').children) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
  viewer.fit();
}
function setTool(t) {
  S.tool = t;
  $('stage').dataset.tool = t;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  if (t !== 'move' && viewer.mode === 'source') setView('result');
}

// ---------------------------------------------------------------- export and hand-overs
const scale = () => +$('exScale').value || 1;
const docMeta = () => ({ name: S.doc.name || 'sprite', kind: S.doc.kind, tags: S.doc.tags, fps: S.doc.fps || 12, names: S.doc.frames.map((f) => f.name) });
async function ready() {
  await settled();
  if (S.lastError) throw new Error(`The last conversion failed: ${S.lastError}`);
  if (!S.result) throw new Error('Nothing to export yet');
}

export async function exportFile(kind) {
  await ready();
  const base = slug(S.doc.name), k = scale();
  const frames = finalFrames(), pal = S.result.palette;
  if (kind === 'tile') return tileFile(frames[S.cur],pal,base);
  if (kind === 'png') { const blob = await canvasPng(frameCanvas(frames[S.cur], pal, k)); return { blob, name: `${base}${frames.length > 1 ? `_${String(S.cur).padStart(3, '0')}` : ''}${k > 1 ? `@${k}x` : ''}.png` }; }
  if (kind === 'gif') return { blob: gifBlob(frames, pal, { fps: S.doc.fps, scale: k }), name: `${base}${k > 1 ? `@${k}x` : ''}.gif` };
  if (kind === 'sheet') {
    const { canvas, json } = buildSheet(frames, pal, { name: base, tags: S.doc.tags, fps: S.doc.fps, scale: k, image: `${base}_sheet.png`, names: docMeta().names });
    return { blob: await canvasPng(canvas), name: `${base}_sheet.png`, json: new Blob([JSON.stringify(json, null, 1)], { type: 'application/json' }), jsonName: `${base}_sheet.json` };
  }
  if (kind === 'zip') return { blob: await zipAll(frames, pal, docMeta(), S.settings, k), name: `${base}_pixelforge.zip` };
  if (kind === 'palette') return { blob: await paletteZip(pal, `${base}_palette`), name: `${base}_palette.zip` };
  throw new Error(`Unknown export: ${kind}`);
}
async function saveExport(kind) {
  try {
    const r = await exportFile(kind);
    download(r.blob, r.name);
    if (r.json) setTimeout(() => download(r.json, r.jsonName), 300);
  } catch (e) { toast(e.message || String(e), 5000, true); }
}

/** Sheets grouped the way they came in (camera set + sheet name) so Sprite Puppeteer sees the same character */
function puppeteerGroups() {
  const d = S.doc;
  if (!d.groups || !d.groups.length) return [{ set: 'side', stem: d.name, from: 0, to: d.frames.length - 1, pivot: null }];
  return d.groups.map((g) => {
    const parts = g.path.split('/');
    const set = parts.length >= 3 ? parts[parts.length - 2] : 'side';
    const f = d.frames[g.from], { t, L, pad } = placement(g.from);
    // source pivot → trimmed → laid out in the result
    const map = (v, size, o, so, ss, dd, dw) => pad + dd + (v * size - o - so) / ss * dw;
    const pivot = g.pivot ? { x: map(g.pivot.x, f.w, t.x, L.sx, L.sw, L.dx, L.dw), y: map(g.pivot.y, f.h, t.y, L.sy, L.sh, L.dy, L.dh) } : null;
    return { set, stem: parts[parts.length - 1].replace(/\.[a-z]+$/i, ''), from: g.from, to: g.to, pivot, fps: g.fps };
  });
}
export async function sendToPuppeteer({ sameTab = false } = {}) {
  const own = !sameTab;
  const tab = own ? openPendingTab('Handing your sprite to Sprite Puppeteer…') : null;
  try {
    await ready();
    const frames = finalFrames(), pal = S.result.palette, name = S.doc.name || 'sprite';
    const anim = S.doc.kind === 'animation';
    const files = anim ? await puppeteerSheets(name, frames, pal, puppeteerGroups(), S.doc.tags, S.doc.fps || 12) : await puppeteerImage(name, frames[S.cur], pal);
    const transfer = await putHandoff({ kind: anim ? 'sheets' : 'image', from: 'pixelforge', name, files, createdAt: Date.now() });
    $('exPuppeteerLink').href = transfer.targetHref;
    if (sameTab) setTimeout(() => location.assign(transfer.targetHref), 50);
    else if (tab && !tab.closed) { tab.location.replace(transfer.targetHref); toast('Opened in Sprite Puppeteer (new tab).'); }
    else { $('exPuppeteerLink').hidden = false; toast('Your browser blocked the new tab. Use the link under the button.', 5000); }
    return { ok: true, kind: anim ? 'sheets' : 'image', files: files.map((f) => f.path) };
  } catch (e) {
    if (own && tab) tab.close();
    toast(`Couldn’t send it: ${e.message || e}`, 6000, true);
    throw e;
  }
}

// settings codes ------------------------------------------------
function diffFromDefaults(s) {
  const d = normalize({}), out = {};
  for (const k of Object.keys(s)) {
    if (JSON.stringify(s[k]) === JSON.stringify(d[k])) continue;
    if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) {
      const o = {};
      for (const kk of Object.keys(s[k])) if (JSON.stringify(s[k][kk]) !== JSON.stringify(d[k][kk])) o[kk] = s[k][kk];
      out[k] = o;
    } else out[k] = s[k];
  }
  return out;
}
export function settingsCode(s = S.settings) {
  const json = JSON.stringify(diffFromDefaults(s));
  return 'PF1.' + btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function readCode(code) {
  const m = /PF1\.([A-Za-z0-9_-]+)/.exec(String(code || ''));
  if (!m) throw new Error('That isn’t a PixelForge settings code (they start with PF1.)');
  const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
  return normalize(JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4))))));
}

// ---------------------------------------------------------------- little things
let toastT = 0;
export function toast(msg, ms = 3200, err = false) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false; t.classList.toggle('err', !!err);
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, ms);
}
function drawLogo() {
  // a 12×12 anvil with a spark, in the accent colour
  const c = $('logo'), x = c.getContext('2d');
  const rows = ['............', '.........#..', '..........#.', '.........#..', '#########...', '.########...', '..######....', '....##......', '....##......', '...####.....', '..######....', '............'];
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0679e';
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#ddd';
  x.clearRect(0, 0, 12, 12);
  rows.forEach((r, y) => [...r].forEach((ch, xx) => { if (ch === '#') { x.fillStyle = y < 4 ? accent : ink; x.fillRect(xx, y, 1, 1); } }));
}

// ---------------------------------------------------------------- wiring
const viewer = new Viewer($('stage'), $('view'), {
  frame: frameInfo,
  tool: () => S.tool,
  paint: (phase, x, y, ev) => { if (pickingBg) { if (phase === 'down') bgPickAt(ev); return; } paint(phase, x, y); },
  pick: pickAt,
  hover: (x, y) => { const p = $('pos'); if (x == null || !S.result) { p.hidden = true; return; } const f = finalFrame(S.cur); if (!f || x >= f.w || y >= f.h) { p.hidden = true; return; } p.hidden = false; const k = f.idx[y * f.w + x]; p.textContent = `${x}, ${y}${k >= 0 ? ' · ' + toHex(S.result.palette[k]) : ''}`; },
  changed: () => { $('zoomLabel').textContent = `${viewer.percent()}%`; },
});
// picking the background: clicks go to the picker whatever the tool
$('view').addEventListener('pointerdown', (e) => { if (pickingBg) { e.stopImmediatePropagation(); bgPickAt(e); } }, true);

function bind() {
  bindControls();
  bindSwatchBar();
  const fileIn = $('fileIn');
  let adding = false;
  const pick = (add) => { adding = add; fileIn.value = ''; fileIn.click(); };
  $('bOpen').onclick = () => pick(false);
  $('eOpen').onclick = () => pick(false);
  $('bReplace').onclick = () => pick(false);
  $('bAdd').onclick = () => pick(true);
  fileIn.onchange = () => openFiles(fileIn.files, { add: adding });
  $('eSample').onclick = loadSample;
  $('eSampleAnim').onclick = loadSampleAnimation;
  $('bPaste').onclick = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) { const b = await it.getType(type); await openFiles([new File([b], 'pasted.png', { type })]); return; }
      }
      toast('There’s no picture on the clipboard.');
    } catch { toast('The browser didn’t allow reading the clipboard. Press Ctrl+V (⌘V) instead.'); }
  };
  document.addEventListener('paste', (e) => {
    if (/input|textarea/i.test(e.target.tagName)) return;
    const f = [...(e.clipboardData?.files || [])];
    if (f.length) { e.preventDefault(); openFiles(f); return; }
    const text = e.clipboardData?.getData('text') || '';
    if (/PF1\./.test(text)) { e.preventDefault(); useCode(text); }
  });
  // drag and drop anywhere
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; $('drop').hidden = false; } });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; $('drop').hidden = true;
    if (e.dataTransfer?.files?.length) openFiles(e.dataTransfer.files, { add: e.shiftKey && !!S.doc });
  });
  $('bSlice').onclick = () => openSlice();
  $('bDropFrame').onclick = () => {
    const d = S.doc;
    if (!d || d.frames.length < 2) return;
    const i = S.cur;
    d.frames.splice(i, 1);
    d.tags = d.tags.map((t) => ({ ...t, from: t.from > i ? t.from - 1 : t.from, to: t.to >= i ? t.to - 1 : t.to })).filter((t) => t.to >= t.from);
    d.groups = (d.groups || []).map((g) => ({ ...g, from: g.from > i ? g.from - 1 : g.from, to: g.to >= i ? g.to - 1 : g.to })).filter((g) => g.to >= g.from);
    if (d.frames.length === 1) d.kind = 'image';
    setDoc(d, { note: `Removed frame ${i + 1}.`, remap: (k) => (k === i ? -1 : k > i ? k - 1 : k) }).then(() => setFrame(Math.min(i, d.frames.length - 1)));
  };
  $('bUndo').onclick = undo;
  $('bRedo').onclick = redo;
  $('viewMode').onclick = (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); };
  $('tools').onclick = (e) => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };
  $('bGrid').onclick = () => { viewer.grid = !viewer.grid; $('bGrid').setAttribute('aria-pressed', String(viewer.grid)); viewer.draw(); };
  $('bBg').onclick = () => { viewer.bg = { check: 'dark', dark: 'light', light: 'check' }[viewer.bg]; viewer.draw(); };
  $('bZoomIn').onclick = () => viewer.zoomStep(1);
  $('bZoomOut').onclick = () => viewer.zoomStep(-1);
  $('zoomLabel').onclick = () => viewer.fit();
  $('bPlay').onclick = () => (S.playing ? stopPlay() : play());
  $('bPickBg').onclick = startBgPick;
  $('bPalImport').onclick = () => { $('palIn').value = ''; $('palIn').click(); };
  $('palIn').onchange = () => { const f = $('palIn').files[0]; if (f) importPalette(f).catch((e) => toast(e.message, 5000, true)); };
  $('bPalExport').onclick = () => saveExport('palette');
  $('exPng').onclick = () => saveExport('png');
  $('exGif').onclick = () => saveExport('gif');
  $('exSheet').onclick = () => saveExport('sheet');
  $('exZip').onclick = () => saveExport('zip');
  $('exPuppeteer').onclick = () => { sendToPuppeteer().catch(() => {}); };
  $('exPuppeteerLink').onclick = () => { $('exPuppeteerLink').hidden = true; };
  $('bCopyCode').onclick = async () => {
    const code = settingsCode();
    try { await navigator.clipboard.writeText(code); toast('Settings code copied. Paste it here (or send it) to get the same look.'); }
    catch { prompt('Your settings code:', code); }
  };
  $('bPasteCode').onclick = () => { const c = prompt('Paste a PixelForge settings code (PF1.…):'); if (c) useCode(c); };
  $('bReset').onclick = () => { S.look = null; change((s) => Object.assign(s, normalize({})), 'reset'); toast('Default settings. Undo brings yours back.'); };
  $('bAI').onclick = () => { $('aiPrompt').value = aiPrompt(); $('aiDlg').showModal(); };
  $('aiClose').onclick = () => $('aiDlg').close();
  $('aiCopy').onclick = async () => { try { await navigator.clipboard.writeText($('aiPrompt').value); toast('Copied. Paste it into your agent.'); } catch { $('aiPrompt').select(); } };
  window.addEventListener('keyframe:theme', () => { drawLogo(); viewer.draw(); });

  window.addEventListener('keydown', (e) => {
    const typing = /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { if (typing) return; e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { if (typing) return; e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); pick(false); return; }
    if (typing || mod || e.altKey) return;
    const k = e.key;
    const tools = { v: 'move', b: 'pencil', e: 'eraser', g: 'fill', i: 'pick', r: 'restore' };
    if (tools[k.toLowerCase()]) { setTool(tools[k.toLowerCase()]); return; }
    if (k === '1' || k === '2' || k === '3' || k === '4') { setView(['result', 'split', 'side', 'source'][+k - 1]); return; }
    if (k === '#') { $('bGrid').click(); return; }
    if (k.toLowerCase() === 'k') { $('bBg').click(); return; }
    if (k === '+' || k === '=') { viewer.zoomStep(1); return; }
    if (k === '-') { viewer.zoomStep(-1); return; }
    if (k === '0') { viewer.fit(); return; }
    if (k === 'ArrowRight' || k === '.') { stopPlay(); setFrame(S.cur + 1); return; }
    if (k === 'ArrowLeft' || k === ',') { stopPlay(); setFrame(S.cur - 1); return; }
    if (k === ' ' && S.doc && S.doc.frames.length > 1 && !viewer.spaceDown()) { /* space pans; Enter plays */ }
    if (k === 'Enter' && S.doc && S.doc.frames.length > 1) { S.playing ? stopPlay() : play(); }
    if (k === 'Escape' && pickingBg) { $('stage').classList.remove('picking'); setView(pickingBg.view); pickingBg = null; }
  });
}

function useCode(text) {
  try { const s = readCode(text); S.look = null; change((x) => Object.assign(x, s), 'code'); toast('Settings code applied.'); }
  catch (e) { toast(e.message, 5000, true); }
}

function aiPrompt() {
  return `Open ${location.origin}/pixelforge in the browser. It is PixelForge, a free pixel-art converter (Keyframe.it Studio).
Drive it with JavaScript through window.pixelforge: start with  await pixelforge.ready()  then  pixelforge.help()  to list the commands and settings.
Load my picture (pixelforge.loadImage(url or data URL) — or ask me to drop it on the page), then try settings with pixelforge.setSettings({...}) or pixelforge.applyLook('outlined'), and LOOK at each result with pixelforge.renderPreview() (a PNG data URL) before deciding what to change.
Goal: <describe the sprite you want: size, palette, outline, mood>.
When it looks right, export with pixelforge.exportFile('zip') or send an animation to Sprite Puppeteer with pixelforge.sendToPuppeteer().`;
}

/** #from-studio: work handed over from the 2D editor, MeshForge or Sprite Puppeteer */
async function takeIncoming() {
  if (location.hash !== '#from-studio') return false;
  history.replaceState(null, '', location.pathname + location.search);
  let h = null;
  try {
    h = await takeHandoff(['pixelforge']);
    if (!h || !h.files || !h.files.length) throw new Error('Nothing was waiting to open. Check Studio → Transfers for pending work.');
    const r = await readFiles(bundleFiles(h));
    if (!r.frames.length) throw new Error(r.warn[0] || 'The transfer had no pictures in it.');
    const from = { meshforge: 'MeshForge', keyframe: 'the 2D editor', puppeteer: 'Sprite Puppeteer', studio: 'your Studio asset shelf' }[h.from] || h.from || '';
    const kind = r.frames.length > 1 ? 'animation' : 'image';
    if (S.settings.size.width > 128) S.settings.size.width = 64;
    await setDoc({ name: h.name || r.name, kind, frames: r.frames, tags: r.tags, groups: r.groups, fps: r.fps, from },
      { note: `${h.name || 'Your sprite'} is here from ${from}: ${r.frames.length} frame${r.frames.length > 1 ? 's' : ''}. Pick a look, then send it on to Sprite Puppeteer from Export.` });
    if (projects && !(await projects.save(true))) throw new Error('PixelForge could not save the imported project in this browser.');
    await completeHandoff(h, { projectId: projects?.id });
    if (kind === 'animation') play();
    return true;
  } catch (error) {
    await failHandoff(h, error).catch(() => {});
    toast(`Couldn’t open the transfer: ${error.message || error}. Your files are kept in Studio → Transfers so you can retry.`, 8000, true);
    return false;
  } finally {
    const url = new URL(location.href); url.searchParams.delete('transfer'); history.replaceState(null, '', url);
  }
}

// ---------------------------------------------------------------- start
bind();
drawLogo();
setTool('move');
syncControls();
syncHistory();
const lab = { S,setDoc,settled,setFrame,stopPlay,viewer,toast,change,finalFrame,finalFrames,ready };
const labEdit = args => editFrame(lab,args);
function showFrameValues() {
  const f=S.doc.frames[S.cur];
  if (!f) return;
  $('pfHold').value=duration(f,S.doc.fps);
  $('pfX').value=f.x||0; $('pfY').value=f.y||0;
  $('pfFrame').textContent='Frame '+(S.cur+1)+' of '+S.doc.frames.length;
}
installLab(lab,labEdit);
initAgent({ S, editFrame:labEdit, startup:async()=>{await startup;await lab.controls}, saveProject:()=>projects.save(true), run, showUI, paintPixels, touchedFrames, setDoc, change, settled, finalFrame, finalFrames, exportFile, sendToPuppeteer, setFrame, settingsCode, readCode, openFiles, toast, LOOKS, applyLook, PALETTES, DEFAULTS, normalize, frameCanvas, resCanvas, srcCanvas, frameInfo, layout, viewer, setView, play, stopPlay });
projects = initProjects({ S, setDoc, settled, toast, resCanvas, normalize, run });
const startup = (async () => {
  if (await takeIncoming()) return;
  const starter = new URL(location.href).searchParams.get('starter');
  if (starter === 'sprout') {
    await window.pixelforge.loadSheet('/starters/sprout-sheet.png', { json: '/starters/sprout-sheet.json', name: 'Studio sprout' });
    const url = new URL(location.href);
    const look = url.searchParams.get('look');
    if (LOOKS.some(l => l.id === look)) {
      await window.pixelforge.setSettings({ size: { width:32, lock:true, pad:0, trim:false } });
      await window.pixelforge.applyLook(look);
      url.searchParams.delete('look');
    }
    await projects.save(true); url.searchParams.delete('starter'); history.replaceState(null, '', url); return;
  }
  if (location.hash === '#sample' || location.hash === '#knight') {
    const hash = location.hash; history.replaceState(null, '', location.pathname + location.search);
    await (hash === '#knight' ? loadSampleAnimation : loadSample)(); return;
  }
  await projects.restore();
})().catch(e => toast(e.message || String(e), 6000, true));
