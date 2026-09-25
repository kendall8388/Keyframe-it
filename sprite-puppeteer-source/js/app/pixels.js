'use strict';
/* Pixel fixes: paint straight onto single frames (a stray pixel, a sharper sword tip).
   Fixes are stored per move, style and frame time, relative to the feet and facing right,
   so they land on the same frame in the preview and in every pixel export (sheet, GIF, engines). */
var PIXED = { on: false, tool: 'pen', col: 0x000000, down: false, last: null, hover: null };   // var: read by studio.js in the one-file build
const pixStore = () => APP.rig.pixels || (APP.rig.pixels = {});
const pixKey = te => String(Math.round(te * 1000));

/* the renderer calls this after drawing the character (scene.js) */
function applyPixelFixes(buf, ctl, A, te, P) {
  const all = APP.rig && APP.rig.pixels; if (!all) return; const fr = all[touchKey(A)]; if (!fr) return;
  const list = fr[pixKey(te)]; if (!list || !list.length) return;
  const flip = (P.face || 1) < 0, ox = Math.round(ctl.place.x), oy = Math.round(ctl.place.y), W = buf.W, H = buf.H;
  for (const [dx, dy, c] of list) {
    const x = ox + (flip ? -dx - 1 : dx), y = oy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
    buf.u32[y * W + x] = c < 0 ? 0 : pack((c >> 16) & 255, (c >> 8) & 255, c & 255);
  }
}
/* stage position → stored offset for the current frame */
function pixAt(e) {
  const p = toStage(e), ctl = studio.ctl, X = Math.floor(p[0]), Y = Math.floor(p[1]);
  const flip = ((ctl.pose && ctl.pose.face) || 1) < 0, dx = X - Math.round(ctl.place.x);
  return { X, Y, dx: flip ? -dx - 1 : dx, dy: Y - Math.round(ctl.place.y) };
}
function setPix(q) {
  const A = studio.ctl.anim, st = pixStore(), k = touchKey(A), fk = pixKey(editTime());
  const fr = st[k] || (st[k] = {}); const list = fr[fk] || (fr[fk] = []);
  const c = PIXED.tool === 'erase' ? -1 : PIXED.col; const i = list.findIndex(v => v[0] === q.dx && v[1] === q.dy);
  if (i >= 0) list[i][2] = c; else list.push([q.dx, q.dy, c]);
}
function pickPix(q) {
  const u = BUF.u32[q.Y * BUF.W + q.X]; if (!(u >>> 24)) return;
  PIXED.col = ((u & 255) << 16) | (u & 0xFF00) | ((u >> 16) & 255); $('pixCol').value = hex((PIXED.col >> 16) & 255, (PIXED.col >> 8) & 255, PIXED.col & 255);
  setPixTool('pen'); toast('Colour picked.', 1200);
}
view.addEventListener('pointerdown', e => {
  if (APP.mode !== 'edit' || !PIXED.on || e.button > 0) return;
  if (studio.playing) { studio.playing = false; updatePlayIcon(); seek(studio.t); }
  const q = pixAt(e); if (q.X < 0 || q.Y < 0 || q.X >= BUF.W || q.Y >= BUF.H) return;
  if (PIXED.tool === 'pick') { pickPix(q); return; }
  pushHistory('pixel fix'); PIXED.down = true; PIXED.last = q; setPix(q); view.setPointerCapture(e.pointerId); studio.dirty = true; e.preventDefault();
});
view.addEventListener('pointermove', e => {
  if (APP.mode !== 'edit' || !PIXED.on) return; const q = pixAt(e);
  PIXED.hover = q; studio.dirty = true;
  if (PIXED.down && PIXED.last) { const a = PIXED.last; if (a.X !== q.X || a.Y !== q.Y) { const flip = ((studio.ctl.pose && studio.ctl.pose.face) || 1) < 0; const n = Math.max(Math.abs(q.X - a.X), Math.abs(q.Y - a.Y)); for (let i = 1; i <= n; i++) { const X = Math.round(a.X + (q.X - a.X) * i / n), Y = Math.round(a.Y + (q.Y - a.Y) * i / n), dx = X - Math.round(studio.ctl.place.x); setPix({ X, Y, dx: flip ? -dx - 1 : dx, dy: Y - Math.round(studio.ctl.place.y) }); } PIXED.last = q; } }
});
const endPix = () => { if (!PIXED.down) return; PIXED.down = false; PIXED.last = null; APP.cache.clear(); syncPixelUI(); };
view.addEventListener('pointerup', endPix); view.addEventListener('pointercancel', endPix);
view.addEventListener('pointerleave', () => { if (PIXED.hover) { PIXED.hover = null; studio.dirty = true; } });

/* the pixel under the pointer, drawn over the stage */
function drawPixelCursor() {
  if (!PIXED.on || !PIXED.hover) return; const q = PIXED.hover, s = VIEW.s, d = VIEW.dpr;
  vctx.save(); vctx.lineWidth = 1 * d; vctx.strokeStyle = 'rgba(0,0,0,.85)'; vctx.strokeRect(q.X * s - 0.5, q.Y * s - 0.5, s + 1, s + 1);
  vctx.strokeStyle = 'rgba(255,255,255,.95)'; vctx.strokeRect(q.X * s + 0.5, q.Y * s + 0.5, s - 1, s - 1); vctx.restore();
}

/* ---------- Edit tab › Pixel fixes ---------- */
function setPixTool(t) { PIXED.tool = t; $('segPixTool').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === t ? 'true' : 'false')); }
function setPixOn(on) {
  PIXED.on = on; $('bPix').setAttribute('aria-pressed', on ? 'true' : 'false'); $('bPix').textContent = on ? 'Stop painting' : 'Paint pixels';
  view.style.cursor = on ? 'crosshair' : ''; if (typeof updateHud === 'function') updateHud(); if (on && studio.playing) { studio.playing = false; updatePlayIcon(); seek(studio.t); } PIXED.hover = null; studio.dirty = true;
}
function syncPixelUI() {
  if (!APP.rig || !$('pixCard')) return;
  const A = studio.ctl.anim, fr = (APP.rig.pixels || {})[touchKey(A)] || {}, fs = frameStep(A), cur = pixKey(editTime());
  const keys = Object.keys(fr).filter(k => fr[k].length).sort((a, b) => a - b);
  $('pixFrames').innerHTML = keys.map(k => `<span class="chip2" data-t="${k}" aria-current="${k === cur}">frame ${Math.round(k / 1000 / fs)}<button type="button" class="x" data-rm="${k}" aria-label="Remove fixes on this frame">✕</button></span>`).join('') || '<span class="hint">None yet</span>';
  $('pixInfo').textContent = keys.length ? `${keys.length} frame${keys.length > 1 ? 's' : ''}` : '';
  $('bPixClear').disabled = !(fr[cur] && fr[cur].length);
  if (PIXED.palFor !== APP.S && APP.S) {   // the sprite's own most-used colours
    PIXED.palFor = APP.S; const cnt = new Map(), S = APP.S;
    for (let i = 0; i < S.w * S.h; i++) if (S.mask[i]) { const k = (S.rgba[i * 4] << 16) | (S.rgba[i * 4 + 1] << 8) | S.rgba[i * 4 + 2]; cnt.set(k, (cnt.get(k) || 0) + 1); }
    const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k]) => hex(k >> 16 & 255, k >> 8 & 255, k & 255));
    $('pixPal').innerHTML = top.map(c => `<button type="button" class="pixsw" data-c="${c}" style="background:${c}" aria-label="Use colour ${c}"></button>`).join('');
  }
}
function clearPixFrame(k) {
  const fr = (APP.rig.pixels || {})[touchKey(studio.ctl.anim)]; if (!fr || !fr[k]) return; pushHistory('clear pixel fixes'); delete fr[k];
  APP.cache.clear(); studio.dirty = true; syncPixelUI();
}
$('bPix').onclick = () => setPixOn(!PIXED.on);
$('segPixTool').querySelectorAll('button').forEach(b => b.onclick = () => setPixTool(b.dataset.v));
$('pixCol').addEventListener('input', e => { PIXED.col = parseInt(e.target.value.slice(1), 16); setPixTool('pen'); });
$('pixPal').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; $('pixCol').value = b.dataset.c; PIXED.col = parseInt(b.dataset.c.slice(1), 16); setPixTool('pen'); });
$('bPixClear').onclick = () => clearPixFrame(pixKey(editTime()));
$('pixFrames').addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) { clearPixFrame(r.dataset.rm); return; } const c = e.target.closest('[data-t]'); if (c) { seek(+c.dataset.t / 1000); syncPixelUI(); } });
