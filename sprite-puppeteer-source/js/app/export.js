'use strict';
/* Exports: frame rendering, sprite sheet + JSON, GIF encoder, zip writer. */
/* ================= export ================= */
function renderAnimFrames(A, o) {
  // a roomy canvas so lying-down, flipping and lunging poses never clip; frames are trimmed afterwards
  const d0 = stageDims('animate'), bh = APP.S.body.h, W = Math.max(d0.W, Math.round(bh * (A.flip && A.flip.proj ? 2 * (FLIP_THROW + 0.8) : 2.8))), H = Math.max(d0.H, Math.round(bh * 2.1));
  const d = { W, H, ground: H - (d0.H - d0.ground), px: Math.round(W / 2) }; const buf = makeBuf(d.W, d.H);
  const ctl = makeCtl(4242); ctl.anim = A; ctl.face = o.face || SET.face; ctl.place = { x: d.px, y: d.ground };
  ctl.dir = o.dir || (typeof FLIP === 'object' && FLIP.on ? FLIP.dir : null);
  const env = { I: SET.I, speed: SET.speed, glow: SET.glow, fx: o.fx, smear: SET.smear, shadow: !!o.bg, overlay: false, loopPhase: true, export: true, noProj: !o.bg };   // thrown objects are their own sprite in a game; the GIF shows them
  const fs = frameStep(A), N = frameCount(A), warm = A.loop ? N : 0; const out = [];
  for (let k = 0; k < warm + N; k++) {
    const i = k - warm; const te = A.loop ? ((((k % N) + N) % N) * fs) : Math.min(A.dur, i * fs);
    advanceTo(ctl, te, env, k ? fs / SET.speed : 0);
    ctl.te = te; ctl.pose = evalPose(ctl, te, SET.I, true);
    renderScene(buf, ctl, env);
    if (i >= 0) out.push({ rgba: new Uint8ClampedArray(buf.u8), shake: o.shake ? ctl.sim.shakeAt() : [0, 0], boxes: frameBoxes(ctl, A, te), te });
  }
  const ev = frameEvents(A, N, fs, ctl.place, ctl.face, ctl.dir); out.forEach((f, i) => f.events = ev[i]);
  return { A, frames: out, W: d.W, H: d.H, px: d.px, ground: d.ground, dur: 1000 * fs / SET.speed, face: ctl.face };
}
function unionBox(sets, pad) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (const s of sets) for (const f of s.frames) { const { W, H } = s; const u = f.rgba; for (let y = 0; y < H; y++) { const r = y * W * 4; for (let x = 0; x < W; x++) if (u[r + x * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } }
  if (x1 < 0) return { x0: 0, y0: 0, w: 1, h: 1 };
  const W = sets[0].W, H = sets[0].H;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function cropScaled(rgba, W, box, sc, bgCanvas, shake) {
  const c = document.createElement('canvas'); c.width = box.w; c.height = box.h; const x = c.getContext('2d');
  const img = new ImageData(box.w, box.h);
  for (let y = 0; y < box.h; y++) img.data.set(rgba.subarray(((y + box.y0) * W + box.x0) * 4, ((y + box.y0) * W + box.x0 + box.w) * 4), y * box.w * 4);
  x.putImageData(img, 0, 0);
  const o = document.createElement('canvas'); o.width = box.w * sc; o.height = box.h * sc; const ox = o.getContext('2d'); ox.imageSmoothingEnabled = false;
  if (bgCanvas) { ox.fillStyle = BG_FRAME[SET.bg]; ox.fillRect(0, 0, o.width, o.height); ox.drawImage(bgCanvas, (shake[0] - box.x0) * sc, (shake[1] - box.y0) * sc, bgCanvas.width * sc, bgCanvas.height * sc); }
  ox.drawImage(c, (bgCanvas ? shake[0] : 0) * sc, (bgCanvas ? shake[1] : 0) * sc, box.w * sc, box.h * sc);
  return o;
}
const canvasBytes = c => new Promise(res => c.toBlob(b => b.arrayBuffer().then(a => res(new Uint8Array(a))), 'image/png'));

/* what goes on the sheet: every animation or just this one (views.js widens this to several directions) */
function sheetEntries() { const list = SET.which === 'all' ? ANIMS : [studio.ctl.anim]; return list.map(A => ({ A, tag: A.id })); }
/* render every entry (animation × direction) */
function renderSets(entries) {
  const sets = [];
  for (const e of entries) { const s = e.render ? e.render() : renderAnimFrames(e.A, { fx: SET.expFx, face: e.face }); s.tag = e.tag; s.dir = e.dir; sets.push(s); }
  return sets;
}
/* pack rendered sets into sheet pages (at most PAGE_MAX px a side, so every engine and GPU takes them).
   Returns each page's PNG, Aseprite-style JSON and the layout the engine formats build on.
   Boxes and events are in export pixels relative to the pivot (the ground point under the feet), x right, y down. */
const PAGE_MAX = 4096;
async function packSheet(sets, base) {
  const sc = SET.scale;
  const boxes = sets.map(s => unionBox([s], 1));
  // work relative to each set's own pivot, so sets rendered from different views line up on the feet
  const rx = k => boxes[k].x0 - sets[k].px, ry = k => boxes[k].y0 - sets[k].ground;
  const gx0 = Math.min(...sets.map((_, k) => rx(k))), gy0 = Math.min(...sets.map((_, k) => ry(k)));
  const gx1 = Math.max(...sets.map((_, k) => rx(k) + boxes[k].w)), gy1 = Math.max(...sets.map((_, k) => ry(k) + boxes[k].h));
  const SW = (gx1 - gx0) * sc, SH = (gy1 - gy0) * sc;
  const area = sets.reduce((a, s, k) => a + s.frames.length * boxes[k].w * boxes[k].h * sc * sc, 0);
  const maxCW = Math.max(...boxes.map(b => b.w * sc));
  const targetW = clamp(Math.ceil(Math.sqrt(area) * 1.1), maxCW, Math.max(maxCW, PAGE_MAX));
  const layout = [], pages = [{ w: 0, h: 0 }]; let y = 0;
  sets.forEach((s, k) => {
    const b = boxes[k], cw = b.w * sc, ch = b.h * sc;
    const cols = Math.max(1, Math.min(s.frames.length, Math.floor(targetW / cw)));
    const rows = Math.ceil(s.frames.length / cols);
    if (y > 0 && y + rows * ch > PAGE_MAX) { pages.push({ w: 0, h: 0 }); y = 0; }   // this move starts a new page
    const pg = pages.length - 1;
    layout.push({ s, b, cw, ch, cols, y, page: pg, ssx: (rx(k) - gx0) * sc, ssy: (ry(k) - gy0) * sc, pvx: (s.px - b.x0) * sc, pvy: (s.ground - b.y0) * sc, cells: [] });
    y += rows * ch; pages[pg].h = y; pages[pg].w = Math.max(pages[pg].w, cols * cw);
  });
  const multi = pages.length > 1, img = k => multi ? `${base}-${k + 1}.png` : `${base}.png`;
  pages.forEach((P, k) => { P.canvas = document.createElement('canvas'); P.canvas.width = P.w; P.canvas.height = P.h; P.ctx = P.canvas.getContext('2d'); P.ctx.imageSmoothingEnabled = false; P.image = img(k); P.frames = []; P.tags = []; });
  const frames = [], tags = []; let idx = 0; const trimmed = sets.length > 1;
  for (const l of layout) {
    const from = idx, A = l.s.A, P = pages[l.page], pfrom = P.frames.length;
    l.s.frames.forEach((f, i) => {
      const cx = (i % l.cols) * l.cw, cy = l.y + Math.floor(i / l.cols) * l.ch; l.cells.push([cx, cy]);
      P.ctx.drawImage(cropScaled(f.rgba, l.s.W, l.b, sc), cx, cy);
      const rb = relBoxes(f.boxes, l.s.px, l.s.ground, sc);
      const fr = { filename: `${l.s.tag} ${i}.png`, frame: { x: cx, y: cy, w: l.cw, h: l.ch }, rotated: false, trimmed,
        spriteSourceSize: { x: l.ssx, y: l.ssy, w: l.cw, h: l.ch }, sourceSize: { w: SW, h: SH }, duration: Math.round(l.s.dur),
        hurtbox: rb.hurt, hitboxes: rb.hit, events: f.events.map(e => ({ ...e, x: e.x * sc, y: e.y * sc })), ...(multi ? { image: P.image } : {}) };
      frames.push(fr); P.frames.push(fr); idx++;
    });
    const tag = { name: l.s.tag, from, to: idx - 1, direction: 'forward', loop: A.loop, label: A.name, ...(l.s.dir ? { facing: l.s.dir } : {}), ...(A.variant ? { style: A.variant } : {}), ...(A.rootX ? { rootMotionX: Math.round(A.rootX * U * sc * (l.s.face || SET.face)) } : {}), pivot: { x: l.pvx, y: l.pvy } };
    tags.push(tag); P.tags.push({ ...tag, from: pfrom, to: P.frames.length - 1 });
  }
  const pv = { x: -gx0 * sc, y: -gy0 * sc };
  const meta = (image, w, h, frameTags) => ({ app: 'Sprite Puppeteer', version: '1.2', image, format: 'RGBA8888', size: { w, h }, scale: String(sc), fps: SET.fps, speed: SET.speed, facing: SET.face > 0 ? 'right' : 'left',
    pivot: pv, pivotNormalized: { x: +(pv.x / SW).toFixed(4), y: +(pv.y / SH).toFixed(4) }, note: 'pivot is the ground point under the feet, in sourceSize space. Each tag also carries a pivot inside its own frame rect. hurtbox, hitboxes and events are in pixels relative to that pivot (x right, y down).', frameTags });
  for (const P of pages) { P.png = await canvasBytes(P.canvas); P.json = { frames: P.frames, meta: meta(P.image, P.w, P.h, P.tags) }; delete P.ctx; }
  const json = { frames, meta: { ...meta(pages[0].image, pages[0].w, pages[0].h, tags), ...(multi ? { pages: pages.map(P => ({ image: P.image, size: { w: P.w, h: P.h } })) } : {}) } };
  return { pages, png: pages[0].png, json, count: frames.length, w: Math.max(...pages.map(P => P.w)), h: Math.max(...pages.map(P => P.h)), sets, layout, SW, SH, pv };
}
async function buildSheet(entries, base) { return packSheet(renderSets(entries), base); }
/* the files for the plain sheet format: one PNG + JSON per page, under an optional folder */
function sheetFiles(r, base, dir = '') {
  const enc = o => new TextEncoder().encode(JSON.stringify(o, null, 2));
  if (r.pages.length === 1) return [{ name: `${dir}${base}.png`, data: r.png }, { name: `${dir}${base}.json`, data: enc(r.json) }];
  return r.pages.flatMap((P, k) => [{ name: `${dir}${P.image}`, data: P.png }, { name: `${dir}${base}-${k + 1}.json`, data: enc(P.json) }]);
}
async function exportSheet() {
  const entries = sheetEntries(); const one = entries.length === 1;
  const base = `${APP.baseName}${one ? '-' + entries[0].A.id : ''}`;
  const r = await buildSheet(entries, base);
  await offerFile(`${base}-sheet.zip`, makeZip(sheetFiles(r, base)), `${r.count} frames · ${r.pages.length > 1 ? r.pages.length + ' pages' : r.w + '×' + r.h + ' px sheet'}`);
}
async function exportGif() {
  const A = studio.ctl.anim; const transparent = SET.bg === 'checker';
  const s = renderAnimFrames(A, { fx: SET.expFx, bg: !transparent, shake: !transparent });
  const box = unionBox([s], Math.round(14 * U)); const sc = SET.scale;
  const bgc = transparent ? null : buildBackdrop(SET.bg, s.W, s.H, s.ground);
  const frames = s.frames.map(f => { const c = cropScaled(f.rgba, s.W, box, sc, bgc, f.shake); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; });
  const w = box.w * sc, h = box.h * sc;
  const delays = s.frames.map((_, i) => Math.max(2, Math.round(s.dur / 10)) + (!A.loop && i === s.frames.length - 1 ? 50 : 0));
  const bytes = encodeGif(frames, w, h, delays, transparent);
  await offerFile(`${APP.baseName}-${A.id}${A.variant ? "-" + A.variant : ""}.gif`, new Blob([bytes], { type: 'image/gif' }), `${frames.length} frames · ${w}×${h} px${transparent ? ' · transparent' : ''}`);
}
async function offerFile(name, blob, detail) {
  if (window.__spCapture) return window.__spCapture(name, blob, detail);   // an agent asked for this file (agent.js): hand it back, no download
  const note = $('expNote');
  const dl = await downloadsP;
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); note.textContent = `Saved ${name}${detail ? ' — ' + detail : ''}.`; toast(`Saved ${name}`); }
    catch (e) { const m = e && e.code === 'declined' ? 'Download cancelled.' : e && e.code === 'rate_limited' ? 'A save prompt is already open.' : `Could not save: ${(e && e.message) || 'unknown error'}`; note.textContent = m; toast(m); }
    return;
  }
  if (window.top === window) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); note.textContent = `Saved ${name}${detail ? ' — ' + detail : ''}.`; return; }
  note.textContent = 'Downloads are not available in this view. Open the artifact on claude.ai to export.'; toast(note.textContent);
}
function busy(btn, fn) { return async () => { if (btn.disabled) return; const t = btn.textContent; btn.disabled = true; btn.textContent = 'Rendering…'; await new Promise(r => setTimeout(r, 30)); try { await fn(); } catch (e) { console.error(e); toast('Export failed: ' + e.message); } btn.disabled = false; btn.textContent = t; }; }
$('bSheet').onclick = busy($('bSheet'), exportSheet);
$('bGif').onclick = busy($('bGif'), exportGif);

/* ---------- zip (stored) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) {
  const parts = [], central = []; let off = 0; const enc = new TextEncoder();
  const now = new Date(); const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + sz;
  }
  const cs = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

/* ---------- GIF (median-cut palette + LZW) ---------- */
function encodeGif(frames, w, h, delays, transparent) {
  const counts = new Map();
  for (const f of frames) for (let i = 0; i < f.length; i += 4) { if (transparent && f[i + 3] < 128) continue; const k = (f[i] << 16) | (f[i + 1] << 8) | f[i + 2]; counts.set(k, (counts.get(k) || 0) + 1); }
  const maxC = transparent ? 255 : 256;
  let pal = [...counts.keys()];
  if (pal.length > maxC) pal = medianCut(counts, maxC);
  const base = transparent ? 1 : 0; const P = new Uint8Array(256 * 3);
  pal.forEach((k, i) => { P[(i + base) * 3] = k >> 16 & 255; P[(i + base) * 3 + 1] = k >> 8 & 255; P[(i + base) * 3 + 2] = k & 255; });
  const cache = new Map();
  const nearest = k => { let c = cache.get(k); if (c !== undefined) return c; const r = k >> 16 & 255, g = k >> 8 & 255, b = k & 255; let bi = 0, bd = 1e9; for (let i = 0; i < pal.length; i++) { const q = pal[i]; const dr = r - (q >> 16 & 255), dg = g - (q >> 8 & 255), db = b - (q & 255); const d = dr * dr * 2 + dg * dg * 4 + db * db * 3; if (d < bd) { bd = d; bi = i; if (!d) break; } } c = bi + base; cache.set(k, c); return c; };
  const out = []; const w8 = v => out.push(v & 255), w16 = v => { out.push(v & 255, (v >> 8) & 255); }; const str = s => { for (const ch of s) out.push(ch.charCodeAt(0)); };
  str('GIF89a'); w16(w); w16(h); w8(0xF7); w8(0); w8(0); for (let i = 0; i < 768; i++) out.push(P[i]);
  w8(0x21); w8(0xFF); w8(11); str('NETSCAPE2.0'); w8(3); w8(1); w16(0); w8(0);
  const idx = new Uint8Array(w * h);
  frames.forEach((f, fi) => {
    for (let i = 0, j = 0; i < f.length; i += 4, j++) idx[j] = (transparent && f[i + 3] < 128) ? 0 : nearest((f[i] << 16) | (f[i + 1] << 8) | f[i + 2]);
    w8(0x21); w8(0xF9); w8(4); w8(transparent ? 0x09 : 0x04); w16(delays[fi]); w8(0); w8(0);
    w8(0x2C); w16(0); w16(0); w16(w); w16(h); w8(0);
    w8(8); const data = lzw(idx, 8); for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); w8(n); for (let k = 0; k < n; k++) out.push(data[i + k]); } w8(0);
  });
  w8(0x3B); return new Uint8Array(out);
}
function lzw(ix, minCode) {
  const out = []; let cur = 0, shift = 0;
  const clear = 1 << minCode, eoi = clear + 1; let size = minCode + 1, next = eoi + 1; let table = new Map();
  const emit = c => { cur |= c << shift; shift += size; while (shift >= 8) { out.push(cur & 255); cur >>>= 8; shift -= 8; } };
  emit(clear); let ib = ix[0];
  for (let i = 1; i < ix.length; i++) {
    const k = ix[i]; const key = (ib << 8) | k; const c = table.get(key);
    if (c === undefined) {
      emit(ib);
      if (next === 4096) { emit(clear); next = eoi + 1; size = minCode + 1; table = new Map(); }
      else { if (next >= (1 << size)) size++; table.set(key, next++); }
      ib = k;
    } else ib = c;
  }
  emit(ib); emit(eoi); if (shift > 0) out.push(cur & 255);
  return out;
}
function medianCut(counts, n) {
  const cols = [...counts.entries()].map(([k, c]) => [k >> 16 & 255, k >> 8 & 255, k & 255, c]);
  let boxes = [cols];
  while (boxes.length < n) {
    let bi = -1, br = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; for (let ch = 0; ch < 3; ch++) { let mn = 255, mx = 0; for (const c of b) { if (c[ch] < mn) mn = c[ch]; if (c[ch] > mx) mx = c[ch]; } const r = (mx - mn) * Math.log2(b.length + 1); if (r > br) { br = r; bi = i; } } });
    if (bi < 0) break;
    const b = boxes[bi]; let ch = 0, rr = -1; for (let k = 0; k < 3; k++) { let mn = 255, mx = 0; for (const c of b) { mn = Math.min(mn, c[k]); mx = Math.max(mx, c[k]); } if (mx - mn > rr) { rr = mx - mn; ch = k; } }
    b.sort((p, q) => p[ch] - q[ch]); let tot = 0; for (const c of b) tot += c[3]; let acc = 0, cut = 1; for (let i = 0; i < b.length; i++) { acc += b[i][3]; if (acc >= tot / 2) { cut = clamp(i + 1, 1, b.length - 1); break; } }
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  return boxes.map(b => { let r = 0, g = 0, bl = 0, t = 0; for (const c of b) { r += c[0] * c[3]; g += c[1] * c[3]; bl += c[2] * c[3]; t += c[3]; } return (Math.round(r / t) << 16) | (Math.round(g / t) << 8) | Math.round(bl / t); });
}
