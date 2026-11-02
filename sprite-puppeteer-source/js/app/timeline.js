'use strict';
/* Timeline strip, frame stepping and the HUD chip. */
/* ================= timeline ================= */
function drawTimeline() {
  const c = $('tl'); const r = c.getBoundingClientRect(); const d = window.devicePixelRatio || 1;
  if (!r.width || !APP.S) return;
  if (c.width !== Math.round(r.width * d) || c.height !== Math.round(r.height * d)) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
  const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, r.width, r.height);
  const A = studio.ctl.anim; const N = frameCount(A); const fs = frameStep(A);
  const cur = frameAt(A, quant(A, studio.t));
  const gap = N > 60 ? 0 : 1; const cw = r.width / N; const top = 9, h = r.height - top - 3;
  const cPanel = css('--panel-2'), cLine = css('--line'), cAcc = css('--accent'), cMuted = css('--faint'), cRune = css('--rune');
  for (let i = 0; i < N; i++) {
    x.fillStyle = i === cur ? cAcc : i < cur ? cMuted : cPanel; x.globalAlpha = i < cur ? 0.45 : 1;
    x.fillRect(i * cw + gap / 2, top, Math.max(1, cw - gap), h);
    x.globalAlpha = 1;
    if (i !== cur && cw > 5) { x.strokeStyle = cLine; x.lineWidth = 1; x.strokeRect(i * cw + gap / 2 + .5, top + .5, Math.max(1, cw - gap) - 1, h - 1); }
  }
  const tx = t => A.flip ? frameAt(A, t) * cw + cw / 2 : (t / (A.loop ? A.dur : fs * (N - 1) || 1)) * (A.loop ? r.width : (r.width - cw)) + (A.loop ? 0 : cw / 2);
  x.fillStyle = cRune;
  for (const e of A.events) { const ex = tx(e.t); x.beginPath(); x.moveTo(ex - 4, 0); x.lineTo(ex + 4, 0); x.lineTo(ex, 6); x.fill(); }
  if (APP.mode === 'edit') {
    // keyframes (diamonds) on your own moves, touch-ups (dots) on built-in ones
    const mid = top + h / 2; x.lineWidth = 1.5; x.strokeStyle = css('--panel');
    if (A.custom) for (const k of A.custom.keys) { const kx = tx(forwardTime(A, k.t)); x.fillStyle = css('--ink'); x.beginPath(); x.moveTo(kx, mid - 6); x.lineTo(kx + 5, mid); x.lineTo(kx, mid + 6); x.lineTo(kx - 5, mid); x.closePath(); x.fill(); x.stroke(); }
    const T = TOUCH[touchKey(A)]; if (T) for (const k of T.keys) { const kx = tx(forwardTime(A, k.t)); x.fillStyle = cRune; x.beginPath(); x.arc(kx, mid, 4, 0, TAU); x.fill(); x.stroke(); }
  }
  if (typeof sheetFrameTick === 'function') sheetFrameTick(A, cur);
  $('fcount').textContent = `F ${String(cur + 1).padStart(2, '0')}/${String(N).padStart(2, '0')}`;
}
(() => {
  const tl = $('timeline'); let down = false;
  const go = e => { const r = tl.getBoundingClientRect(); const A = studio.ctl.anim; const N = frameCount(A); const i = clamp(Math.floor((e.clientX - r.left) / r.width * N), 0, N - 1); seek(frameTime(A, i)); };
  tl.addEventListener('pointerdown', e => { down = true; tl.setPointerCapture(e.pointerId); go(e); });
  tl.addEventListener('pointermove', e => { if (down) go(e); });
  tl.addEventListener('pointerup', () => down = false);
})();
function stepFrame(k) { const A = studio.ctl.anim; const fs = frameStep(A); const N = frameCount(A); let i = frameAt(A, quant(A, studio.t)) + k; i = A.loop ? ((i % N) + N) % N : clamp(i, 0, N - 1); seek(frameTime(A, i)); }
function updatePlayIcon() { $('playIcon').innerHTML = studio.playing ? '<path d="M3 2h3v12H3zM10 2h3v12h-3z"/>' : '<path d="M4 2l10 6-10 6z"/>'; }
$('bPlay').onclick = () => { studio.playing = !studio.playing; if (studio.playing) { studio.acc = 1; if (!studio.ctl.anim.loop && studio.t >= studio.ctl.anim.dur) { studio.t = 0; studio.ctl.lastT = -1e-6; } } updatePlayIcon(); };
$('bPrev').onclick = () => stepFrame(-1); $('bNext').onclick = () => stepFrame(1);

/* ================= HUD ================= */
function updateHud() {
  const h = $('hud'); const A = studio.ctl.anim;
  if (APP.mode === 'rig') h.innerHTML = PAINT.tool === 'paint' ? `<span class="chip"><b>Paint parts</b> · ${PAINT.mode >= 10 ? ['Eyes', 'Mouth', 'Erase face marks'][PAINT.mode - 10] : ['Erase', 'Bind', 'Prop', 'Cloth', 'Jiggle'][PAINT.mode] + (PAINT.mode ? ' → ' + BONES[PAINT.bone].label : '')}</span>` : `<span class="chip"><b>Rig</b> · drag joints · ${JOINTS.length} joints · ${NB} bones</span>${pickingGlow ? '<span class="chip hot">Click a glow pixel</span>' : ''}`;
  else if (APP.mode === 'edit') h.innerHTML = `<span class="chip"><b>Edit</b> · ${esc(A.name)}${A.variantName ? ' · ' + esc(A.variantName) : ''} · ${typeof PIXED !== 'undefined' && PIXED.on ? 'click and drag to paint pixels on this frame' : A.custom ? 'drag joints to set keys' : 'drag joints to add a touch-up'} · ← → step frames</span>`;
  else if (APP.mode === 'play') h.innerHTML = `<span class="chip"><b>Play</b> · ← → walk · ⇧ run · Space jump · keys in the panel</span>`;
  else h.innerHTML = `<span class="chip"><b>${A.name}</b>${A.variantName ? ' · ' + esc(A.variantName) : ''} · ${A.loop ? 'loop' : 'one-shot'} · ${frameCount(A)} frames @ ${frameTimingLabel(A)}${A.flip && A.desc ? ' · ' + esc(A.desc) : ''}</span>`;
}
function updateExpInfo() { const A = studio.ctl.anim; $('expInfo').textContent = `${frameCount(A)} f · ${(A.dur / SET.speed).toFixed(2)} s`; }
