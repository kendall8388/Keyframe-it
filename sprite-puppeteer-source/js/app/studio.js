'use strict';
/* Studio: animation preview loop, styles picker, drawing the skeleton and joint dragging. */
/* ================= studio (Animate + Rig) ================= */
const studio = { ctl: makeCtl(11), t: 0, playing: true, hold: 0, acc: 0, dirty: true, next: null };
function envStudio() { return { I: SET.I, speed: SET.speed, glow: SET.glow, fx: SET.fx, smear: SET.smear, shadow: true, overlay: false, loopPhase: true }; }
function selectAnim(A, quiet) {
  const c = studio.ctl; c.anim = A; c.prevPose = null; c.lastT = -1e-6; c.face = SET.face;
  studio.t = 0; studio.hold = 0; studio.acc = 1; studio.dirty = true; studio.playing = true;
  if (A.id !== 'assemble' || !studio.next) { SET.anim = A.id; saveSettings(); }
  document.querySelectorAll('.anim').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === A.id ? 'true' : 'false'));
  if (APP.mode === 'edit') { studio.playing = false; }
  updatePlayIcon(); updateHud(); updateExpInfo(); drawTimeline(); buildStyleUI();
  if (typeof syncSheetTools === 'function') syncSheetTools();
  if (APP.mode === 'edit' && typeof editorSync === 'function') editorSync();
}
/* ---------- styles & feel presets ---------- */
function buildStyleUI() {
  const A = studio.ctl.anim, b = A.base, box = $('styles'); if (!box) return;
  $('styleFor').textContent = A.name;
  if (!b) { box.innerHTML = '<span class="sdesc">One style — Exaggeration and Speed still reshape it.</span>'; $('styleDesc').textContent = ''; }
  else { box.innerHTML = b.variants.map(v => `<button type="button" class="sty" role="radio" aria-checked="${v.id === A.variant}" data-v="${v.id}" title="${esc(v.desc || '')}">${esc(v.name)}</button>`).join(''); $('styleDesc').textContent = A.desc; $('styleDesc').title = A.desc; }
  const f = currentFeel(), sel = $('selFeel');
  sel.innerHTML = (f ? '' : '<option value="">Custom mix</option>') + FEELS.map(([k, n]) => `<option value="${k}">${n}</option>`).join(''); sel.value = f || '';
}
/* rebuild every animation (after a style, hit-stop or touch-up change) and keep the current selection */
function refreshAnims(id) { afterStyleChange(id || studio.ctl.anim.id); }
function afterStyleChange(id) {
  useAnims(BT.id); saveSettings(); APP.cache.clear();
  buildAnimButtons(); buildPlayKeys();
  const pid = play.ctl.anim && play.ctl.anim.id; if (pid && ANIM[pid]) play.ctl.anim = ANIM[pid];
  studio.next = null; selectAnim(ANIM[id] || ANIM.idle);
}
function setVariant(id, vid) { pushHistory('style'); VSEL[vkey(id)] = vid; afterStyleChange(id); }
function applyFeel(f) {
  pushHistory('feel preset'); let n = 0; for (const A of ANIMS) if (A.base) { VSEL[vkey(A.id)] = feelPick(A, f); n++; }
  afterStyleChange(studio.ctl.anim.id); toast(`${(FEELS.find(x => x[0] === f) || [0, f])[1]} feel applied to ${n} moves.`);
}
$('styles').addEventListener('click', e => { const b = e.target.closest('.sty'); if (b) setVariant(studio.ctl.anim.id, b.dataset.v); });
$('styles').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const A = studio.ctl.anim; if (!A.base) return;
  const vs = A.base.variants, i = vs.findIndex(v => v.id === A.variant); const n = vs[(i + (e.key === 'ArrowRight' ? 1 : vs.length - 1)) % vs.length];
  e.preventDefault(); e.stopPropagation(); setVariant(A.id, n.id); $('styles').querySelector(`[data-v="${n.id}"]`)?.focus();
});
$('selFeel').addEventListener('change', e => { if (e.target.value) applyFeel(e.target.value); });
function quant(A, t) { if (A.flip) return frameTime(A, frameAt(A, t)); if (!SET.stepped) return t; const fs = frameStep(A); return Math.min(A.dur, Math.floor(t / fs + 1e-6) * fs); }
function studioTick(dt) {
  const ctl = studio.ctl, A = ctl.anim;
  if (APP.mode === 'rig' && !SET.rigPreview) { if (studio.dirty) { renderRig(); studio.dirty = false; } return; }
  let step = dt;
  if (SET.stepped && !A.flip) { studio.acc += dt; const f = 1 / SET.fps; if (studio.acc < f) { if (!studio.dirty) return; step = 0; } else { const n = Math.min(3, Math.floor(studio.acc / f)); studio.acc -= Math.floor(studio.acc / f) * f; step = n * f; } }
  const env = envStudio();
  if (studio.playing && step > 0) {
    if (studio.hold > 0) {
      studio.hold -= step; ctl.sim.advance(step, ctl.place.y, U);
      if (ctl.pose && APP.mesh.cloth.length) updateCloth(ctl, finalMats(ctl.pose, APP.rig.J, pivot(), ctl.place), step, APP.rig, 0);
      if (studio.hold <= 0) {
        if (studio.next) { const n = studio.next; studio.next = null; selectAnim(n); return; }
        if (A.id === 'turn') { ctl.face = -ctl.face; SET.face = ctl.face; syncFaceSeg(); }
        studio.t = 0; ctl.lastT = -1e-6;
      }
    } else {
      studio.t += step * SET.speed;
      if (A.loop) { if (studio.t >= A.dur) studio.t %= A.dur; }
      else if (studio.t >= A.dur) { studio.t = A.dur; studio.hold = A.id === 'death' ? 1.3 : A.id === 'assemble' && studio.next ? 0.05 : 0.6; }
      advanceTo(ctl, quant(A, studio.t), env, step);
    }
  }
  ctl.te = quant(A, studio.t); ctl.pose = evalPose(ctl, ctl.te, SET.I);
  const guides = APP.mode === 'edit' || (APP.mode === 'animate' && !studio.playing);
  if (guides && !PIXED.on) env.onion = onionFor(A);
  renderScene(BUF, ctl, env);
  present(BUF, ctl.sim.shakeAt());
  if (SET.boxes && typeof drawBoxes === 'function') drawBoxes(ctl);
  const sheet = !!A.flip;   // sprite-sheet frames have no skeleton to show
  if (guides && SET.paths !== false && !PIXED.on && !sheet) drawMotionPaths();
  if (APP.mode === 'edit') { if (PIXED.on) drawPixelCursor(); else if (!sheet) drawEditSkeleton(ctl.lastF); }
  else if ((SET.bones || APP.mode === 'rig') && !sheet) drawSkeleton(ctl.lastF, APP.mode === 'rig');
  drawTimeline(); studio.dirty = false;
}
function seek(t) {
  const ctl = studio.ctl, A = ctl.anim; studio.playing = false; updatePlayIcon(); studio.hold = 0;
  const env = envStudio(); const fs = frameStep(A); const target = quant(A, clamp(t, 0, A.dur));
  ctl.sim.reset(); ctl.lastT = -1e-6; ctl.prevPose = null; ctl.cloth = null; ctl.clothT = 0;
  if (A.flip) { const end = frameAt(A, target); for (let i = 0; i <= end; i++) advanceTo(ctl, frameTime(A, i), env, i ? frameDuration(A, i - 1) / SET.speed : 0); studio.t = target; studio.dirty = true; studio.acc = 1; return; }
  const pre = A.loop ? Math.round(A.dur / fs) : 0; const steps = pre + Math.round(target / fs);
  for (let k = 0; k <= steps; k++) {
    const te = A.loop ? ((k * fs) % A.dur) : Math.min(A.dur, k * fs);
    advanceTo(ctl, te, env, k ? fs / SET.speed : 0);
    if (A.emit) { ctl.te = te; ctl.pose = evalPose(ctl, te, SET.I); renderScene(BUF, ctl, env); }
  }
  studio.t = target; studio.dirty = true; studio.acc = 1;
}
function renderRig() {
  const ctl = studio.ctl; const tmp = makeCtl(3); tmp.place = ctl.place; tmp.face = 1; tmp.anim = ANIM.idle; tmp.te = 0;
  tmp.pose = BT.p0(); if (BT.hover) tmp.pose.y = BT.hover * U; tmp.pose.glow = 1;
  const painting = PAINT.tool === 'paint';
  renderScene(BUF, tmp, { I: SET.I, glow: SET.glow, fx: false, smear: false, shadow: true, overlay: SET.weights && !painting });
  present(BUF, [0, 0]);
  studio.rigF = tmp.lastF;
  if (painting) drawPaintOverlay(); else drawSkeleton(tmp.lastF, true);
}

/* ================= present & overlays ================= */
function present(buf, shake, bg = APP.bgCanvas) {
  sctx.putImageData(buf.img, 0, 0);
  const s = VIEW.s, W = buf.W, H = buf.H;
  vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.imageSmoothingEnabled = false;
  vctx.fillStyle = BG_FRAME[SET.bg]; vctx.fillRect(0, 0, view.width, view.height);
  if (APP.mode === 'play') zoomFollow();
  vctx.setTransform(1, 0, 0, 1, ZOOM.tx, ZOOM.ty);   // zoom.js: overlays drawn after this share the shift
  const ox = Math.round(shake[0] * s), oy = Math.round(shake[1] * s);
  vctx.drawImage(bg, ox, oy, W * s, H * s);
  vctx.drawImage(spriteCanvas, ox, oy, W * s, H * s);
}
let hoverJoint = null, dragJoint = null;
function drawSkeleton(F, interactive) {
  if (!F) return; const J = APP.rig.J, s = VIEW.s, d = VIEW.dpr;
  vctx.save(); vctx.lineCap = 'round';
  for (const b of BONES) {
    const m = F[BI[b.id]]; const a = M.ap(m, J[b.a][0], J[b.a][1]), c = M.ap(m, J[b.b][0], J[b.b][1]);
    vctx.strokeStyle = 'rgba(8,8,12,.75)'; vctx.lineWidth = 5 * d; vctx.beginPath(); vctx.moveTo(a[0] * s, a[1] * s); vctx.lineTo(c[0] * s, c[1] * s); vctx.stroke();
    vctx.strokeStyle = `rgb(${b.col})`; vctx.lineWidth = 2.5 * d; vctx.beginPath(); vctx.moveTo(a[0] * s, a[1] * s); vctx.lineTo(c[0] * s, c[1] * s); vctx.stroke();
  }
  if (interactive) {
    for (const j of JOINTS) {
      const p = jointPos(F, J, j); const b = BONES[BI[JOINT_BONE[j]]]; const hot = j === hoverJoint || j === dragJoint;
      const r = (hot ? 8 : 6) * d;
      vctx.fillStyle = '#0B0B0F'; vctx.beginPath(); vctx.arc(p[0] * s, p[1] * s, r + 2 * d, 0, TAU); vctx.fill();
      vctx.fillStyle = `rgb(${b.col})`; vctx.beginPath(); vctx.arc(p[0] * s, p[1] * s, r, 0, TAU); vctx.fill();
      vctx.fillStyle = '#fff'; vctx.beginPath(); vctx.arc(p[0] * s, p[1] * s, r * 0.35, 0, TAU); vctx.fill();
      if (hot) {
        vctx.font = `${11 * d}px "JetBrains Mono", monospace`; const txt = JOINT_LABEL[j]; const tw = vctx.measureText(txt).width;
        const tx = p[0] * s + 12 * d, ty = p[1] * s - 12 * d;
        vctx.fillStyle = 'rgba(10,11,14,.85)'; vctx.fillRect(tx - 4 * d, ty - 12 * d, tw + 8 * d, 17 * d);
        vctx.fillStyle = '#fff'; vctx.fillText(txt, tx, ty);
      }
    }
  }
  vctx.restore();
}
function toStage(e) { const r = view.getBoundingClientRect(), k = view.width / r.width; return [((e.clientX - r.left) * k - ZOOM.tx) / VIEW.s, ((e.clientY - r.top) * k - ZOOM.ty) / VIEW.s]; }
function jointAtPoint(p) {
  const F = studio.rigF; if (!F) return null; const J = APP.rig.J; let best = null, bd = 1e9;
  const lim = 14 * VIEW.dpr / VIEW.s;
  for (const j of JOINTS) { const q = jointPos(F, J, j); const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd && d < lim) { bd = d; best = j; } }
  return best;
}
let pickingGlow = false;
view.addEventListener('pointerdown', e => {
  if (APP.mode !== 'rig') { stageEl.focus({ preventScroll: true }); return; }
  const p = toStage(e);
  if (pickingGlow) {
    pickingGlow = false; $('bPickGlow').textContent = 'Pick glow colour';
    const pv = pivot(), pl = studio.ctl.place; const x = Math.floor(p[0] - pl.x + pv[0]), y = Math.floor(p[1] - pl.y + pv[1]); const S = APP.S;
    if (x >= 0 && y >= 0 && x < S.w && y < S.h && S.mask[y * S.w + x]) {
      const i = y * S.w + x; const [hh, ss] = rgb2hsv(S.rgba[i * 4], S.rgba[i * 4 + 1], S.rgba[i * 4 + 2]);
      if (ss < 0.15) toast('That pixel is nearly grey. Pick a coloured rune or energy pixel.');
      else { detectGlow(S, hh); afterGlowChange(); toast(S.glowCount ? `${S.glowCount} glow pixels selected.` : 'No matching pixels found.'); }
    } else toast('Click a pixel on the character.');
    return;
  }
  if (SET.rigPreview) { toast('Turn off “Preview motion” to edit the rig.'); return; }
  if (PAINT.tool === 'paint') {
    const [sx, sy] = spriteXY(p);
    if (PAINT.brush === 'fill') { pushHistory('fill'); if (fillAt(sx, sy)) { buildPaintCanvas(); reskin(); } else { HISTORY.undo.pop(); updateHistoryUI(); toast('Click a pixel on the character.'); } return; }
    pushHistory('paint stroke'); PAINT.painting = true; PAINT.last = [sx, sy]; stamp(sx, sy); buildPaintCanvas(); view.setPointerCapture(e.pointerId); studio.dirty = true; e.preventDefault(); return;
  }
  const j = jointAtPoint(p); if (!j) return;
  pushHistory('joint move'); dragJoint = j; view.setPointerCapture(e.pointerId); studio.dirty = true; e.preventDefault();
});
view.addEventListener('pointermove', e => {
  if (APP.mode !== 'rig') return; const p = toStage(e);
  if (PAINT.tool === 'paint' && !SET.rigPreview) {
    PAINT.hover = p; studio.dirty = true; view.style.cursor = 'none';
    if (PAINT.painting) {
      const [sx, sy] = spriteXY(p), [lx, ly] = PAINT.last; const d = Math.hypot(sx - lx, sy - ly); const n = Math.max(1, Math.ceil(d / Math.max(0.7, PAINT.size / 3)));
      for (let i = 1; i <= n; i++) stamp(lx + (sx - lx) * i / n, ly + (sy - ly) * i / n);
      PAINT.last = [sx, sy]; buildPaintCanvas();
    }
    return;
  }
  if (dragJoint) {
    const pv = pivot(), pl = studio.ctl.place, S = APP.S;
    APP.rig.J[dragJoint] = [clamp(p[0] - pl.x + pv[0], -20, S.w + 20), clamp(p[1] - pl.y + pv[1], -20, S.h + 20)];
    studio.dirty = true; return;
  }
  const h = SET.rigPreview ? null : jointAtPoint(p); if (h !== hoverJoint) { hoverJoint = h; studio.dirty = true; view.style.cursor = h ? 'grab' : (pickingGlow ? 'crosshair' : ''); }
});
const endDrag = () => { if (PAINT.painting) { PAINT.painting = false; reskin(); return; } if (!dragJoint) return; dragJoint = null; reskin(); };
view.addEventListener('pointerleave', () => { if (PAINT.hover) { PAINT.hover = null; studio.dirty = true; } });
view.addEventListener('pointerup', endDrag); view.addEventListener('pointercancel', endDrag);
function reskin() { const h = $('hud'); h.insertAdjacentHTML('beforeend', '<span class="chip hot" id="skinChip">Skinning…</span>'); setTimeout(() => { rebuildMesh(); $('skinChip')?.remove(); updateHud(); }, 20); }
function afterGlowChange() { refreshGlowFlags(APP.mesh, APP.S); APP.mesh.qtrail = null; APP.ver++; APP.cache.clear(); updateGlowUI(); studio.dirty = true; }
function updateGlowUI() {
  const S = APP.S; $('glowInfo').textContent = S.glowCount ? `${S.glowCount.toLocaleString()} px` : 'none';
  $('glowSwatch').style.background = S.glowCount ? `rgb(${S.glowTint})` : 'transparent';
}
