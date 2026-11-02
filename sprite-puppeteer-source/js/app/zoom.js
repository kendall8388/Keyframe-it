'use strict';
/* Zoom and pan for the stage. VIEW.base is the scale that fits the whole stage; VIEW.s = base × zoom.
   The stage is drawn shifted by ZOOM.tx / ZOOM.ty (canvas pixels), and every overlay and click goes
   through the same numbers, so joints, boxes and pixel fixes stay under the pointer at any zoom.
   Wheel or +/− zooms (at the pointer), 0 or the label fits. Drag to pan: any drag in Animate, the
   middle button anywhere, or a drag on empty stage in Rig and Edit. Play follows your character. */
var ZOOM = { z: 1, tx: 0, ty: 0, acc: 0, pan: null };
function zoomLevels() { const b = VIEW.base || 1, out = [b]; for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64]) if (n > b * 1.15 && n <= b * 16) out.push(n); return out; }
function zoomClamp() {
  const d = APP.dims; if (!d) return; const s = VIEW.s, cw = view.width, ch = view.height, ww = d.W * s, wh = d.H * s;
  ZOOM.tx = Math.round(ww <= cw ? (cw - ww) / 2 : clamp(ZOOM.tx, cw - ww, 0)) + 0;
  ZOOM.ty = Math.round(wh <= ch ? (ch - wh) / 2 : clamp(ZOOM.ty, ch - wh, 0)) + 0;
}
/* the point zooming keeps in view: your character */
function zoomFocus() { const c = APP.mode === 'play' ? play.ctl : studio.ctl, h = APP.S ? APP.S.body.h : 0; return [c.place.x, c.place.y - h * 0.5]; }
function zoomCenter(w) { ZOOM.tx = view.width / 2 - w[0] * VIEW.s; ZOOM.ty = view.height / 2 - w[1] * VIEW.s; zoomClamp(); }
function zoomSync() {
  const zoomed = ZOOM.z > 1.001; $('zoomLbl').textContent = zoomed ? `${Math.round(ZOOM.z * 100)}%` : 'Fit';
  $('bZoomFit').title = zoomed ? 'Back to the whole stage (0)' : 'The whole stage fits';
  $('bZoomOut').disabled = !zoomed; $('bZoomIn').disabled = VIEW.s >= (VIEW.base || 1) * 16 - 1e-6;
  stageEl.classList.toggle('pannable', zoomed && APP.mode !== 'play'); studio.dirty = true;
}
/* zoom to a scale; anchor = a canvas point that stays put (the pointer), else the character is centred */
function zoomTo(s1, anchor) {
  const b = VIEW.base || 1, s0 = VIEW.s; s1 = clamp(s1, b, b * 16);
  if (anchor) { const wx = (anchor[0] - ZOOM.tx) / s0, wy = (anchor[1] - ZOOM.ty) / s0; VIEW.s = s1; ZOOM.z = s1 / b; ZOOM.tx = anchor[0] - wx * s1; ZOOM.ty = anchor[1] - wy * s1; zoomClamp(); }
  else { VIEW.s = s1; ZOOM.z = s1 / b; zoomCenter(zoomFocus()); }
  zoomSync();
}
function zoomStep(dir, anchor) {
  const L = zoomLevels(), s = VIEW.s;
  const next = dir > 0 ? L.find(v => v > s * 1.01) : [...L].reverse().find(v => v < s * 0.99);
  if (next != null) zoomTo(next, anchor);
}
function zoomFit() { zoomTo(VIEW.base || 1); }
/* called by relayout: the fit scale may have changed, the zoom factor stays */
function zoomAfterLayout() {
  VIEW.base = VIEW.s;
  if (ZOOM.z > 1.001) {   // snap to the nearest level, so pixels stay even after the stage size changes
    const L = zoomLevels(), want = VIEW.base * ZOOM.z; VIEW.s = L.reduce((a, v) => Math.abs(v - want) < Math.abs(a - want) ? v : a, L[0]); ZOOM.z = VIEW.s / VIEW.base;
  }
  if (ZOOM.z > 1.001) zoomCenter(zoomFocus()); else { ZOOM.z = 1; VIEW.s = VIEW.base; ZOOM.tx = 0; ZOOM.ty = 0; }
  zoomSync();
}
/* Play: the camera follows your character while zoomed */
function zoomFollow() {
  if (ZOOM.z <= 1.001) return; const f = zoomFocus(), tx = view.width / 2 - f[0] * VIEW.s, ty = view.height / 2 - f[1] * VIEW.s;
  const x0 = ZOOM.tx, y0 = ZOOM.ty; ZOOM.tx += (tx - ZOOM.tx) * 0.25; ZOOM.ty += (ty - ZOOM.ty) * 0.25; zoomClamp();
  if (Math.abs(ZOOM.tx - tx) < 1) ZOOM.tx = Math.round(tx); if (Math.abs(ZOOM.ty - ty) < 1) ZOOM.ty = Math.round(ty); zoomClamp();
  return x0 !== ZOOM.tx || y0 !== ZOOM.ty;
}
const canvasXY = e => { const r = view.getBoundingClientRect(), k = view.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
/* two fingers on a touch screen: pan, and pinch to step the zoom (one finger keeps the tools) */
let pinchAt = null;
if (window.touchGestures) touchGestures(view, {
  start: g => { pinchAt = { ...g, tx: ZOOM.tx, ty: ZOOM.ty }; },
  move: g => {
    const p = pinchAt; if (!p || !APP.S || !APP.dims) return;
    const k = view.width / view.getBoundingClientRect().width, ratio = g.d / p.d;
    if (ratio > 1.25 || ratio < 0.8) { zoomStep(ratio > 1 ? 1 : -1, APP.mode === 'play' ? null : canvasXY({ clientX: g.x, clientY: g.y })); pinchAt = { ...g, tx: ZOOM.tx, ty: ZOOM.ty }; return; }
    if (ZOOM.z <= 1.001 || APP.mode === 'play') return;
    ZOOM.tx = p.tx + (g.x - p.x) * k; ZOOM.ty = p.ty + (g.y - p.y) * k; zoomClamp(); studio.dirty = true;
  },
  end: () => { pinchAt = null; },
});
/* can this press pan the view? (joints, painting and pixel fixes keep their drags) */
function panAllowed(e) {
  if (typeof BOX_TOOL === 'object' && BOX_TOOL.armed) return false;
  if (ZOOM.z <= 1.001 || APP.mode === 'play') return false;
  if (e.button === 1) return true; if (e.button !== 0) return false;
  if (APP.mode === 'animate') return true;
  const p = toStage(e);
  if (APP.mode === 'rig') return SET.rigPreview || (PAINT.tool !== 'paint' && !pickingGlow && !jointAtPoint(p));
  if (APP.mode === 'edit') return !PIXED.on && !(typeof editJointAt === 'function' && editJointAt(p));
  return false;
}
view.addEventListener('pointerdown', e => {
  if (!panAllowed(e)) return;
  e.preventDefault(); e.stopImmediatePropagation(); stageEl.focus({ preventScroll: true });
  ZOOM.pan = { x: e.clientX, y: e.clientY, tx: ZOOM.tx, ty: ZOOM.ty }; view.setPointerCapture(e.pointerId); stageEl.classList.add('panning');
}, true);
view.addEventListener('pointermove', e => {
  const P = ZOOM.pan; if (!P) return; e.stopImmediatePropagation();
  const k = view.width / view.getBoundingClientRect().width; ZOOM.tx = P.tx + (e.clientX - P.x) * k; ZOOM.ty = P.ty + (e.clientY - P.y) * k; zoomClamp(); studio.dirty = true;
}, true);
const zoomEndPan = e => { if (!ZOOM.pan) return; e.stopImmediatePropagation(); ZOOM.pan = null; stageEl.classList.remove('panning'); };
view.addEventListener('pointerup', zoomEndPan, true); view.addEventListener('pointercancel', zoomEndPan, true);
view.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });   // no autoscroll on middle-drag
stageEl.addEventListener('wheel', e => {
  if (!APP.S || !APP.dims) return; e.preventDefault();
  ZOOM.acc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
  if (Math.abs(ZOOM.acc) < 40) return; const dir = ZOOM.acc < 0 ? 1 : -1; ZOOM.acc = 0;
  zoomStep(dir, APP.mode === 'play' ? null : canvasXY(e));
}, { passive: false });
$('bZoomIn').onclick = () => zoomStep(1);
$('bZoomOut').onclick = () => zoomStep(-1);
$('bZoomFit').onclick = () => zoomFit();
window.addEventListener('keydown', e => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.metaKey || e.ctrlKey || e.altKey || !APP.dims) return;
  if (e.key === '+' || e.key === '=') { zoomStep(1); e.preventDefault(); }
  else if (e.key === '-' || e.key === '_') { zoomStep(-1); e.preventDefault(); }
  else if (e.key === '0' && !ANIMS.some(A => A.key === '0')) { zoomFit(); e.preventDefault(); }
});
