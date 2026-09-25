'use strict';
/* Edit tab: pose any frame by dragging joints. On a custom move that sets keyframes;
   on a built-in move it records a touch-up that blends into nearby frames.
   Also draws onion skins and motion paths, and runs the pose tools (copy, mirror…). */
const EDIT = { clip: null, drag: null, hover: null, paths: null, pathsKey: '', tmp: makeCtl(5), chanBuilt: '' };
const round3 = v => Math.round(v * 1000) / 1000;
const SWAP_CH = { uarmL: 'uarmR', uarmR: 'uarmL', farmL: 'farmR', farmR: 'farmL' };
const editTime = () => { const A = studio.ctl.anim; return quant(A, studio.t); };
const frameTol = A => frameStep(A) * 0.5 + 1e-4;

/* ---------- rebuilding after an edit ---------- */
function defFor(id) {
  const c = CUSTOM.list.find(x => x.id === id); if (c) return customDef(c);
  return ALL_ANIMS.find(a => a.id === id && (a.types === '*' || a.types.includes(BT.id)));
}
function rebuildOne(id) {
  const d = defFor(id); if (!d) return; const A = finalizeAnim(d); A.group = ANIM[id] ? ANIM[id].group : 'My moves'; ANIM[id] = A;
  const i = ANIMS.findIndex(x => x.id === id); if (i >= 0) ANIMS[i] = A;
  if (studio.ctl.anim.id === id) studio.ctl.anim = A; if (play.ctl.anim && play.ctl.anim.id === id) play.ctl.anim = A;
  APP.cache.clear(); EDIT.pathsKey = ''; studio.dirty = true; drawTimeline(); updateExpInfo(); updateHud();
}
/* structural changes (new/deleted moves, names, hotkeys): rebuild everything, keep the current frame */
function refreshKeep(id) {
  id = id || studio.ctl.anim.id; const t = studio.t;
  useAnims(BT.id); APP.cache.clear(); buildAnimButtons(); buildPlayKeys();
  const A = ANIM[id] || ANIM.idle; const pid = play.ctl.anim && play.ctl.anim.id; if (pid && ANIM[pid]) play.ctl.anim = ANIM[pid];
  studio.next = null; selectAnim(A, true); seek(Math.min(t, A.dur)); EDIT.pathsKey = ''; editorSync();
}
function afterEdit() { saveCustomLocal(); rebuildOne(studio.ctl.anim.id); editorSync(); }

/* ---------- reading and writing the pose at the current frame ---------- */
function currentPose() { const A = studio.ctl.anim; return A.pose(editTime(), SET.I); }   // displayed values, before hand swap
function setPoseAt(vals) {
  const A = studio.ctl.anim, te = editTime(), tb = baseTime(A, te), tol = frameTol(A);
  if (A.custom) {
    const c = A.custom; let key = c.keys.find(k => Math.abs(k.t - tb) <= tol);
    if (!key) {
      const P = customPoseAt(c, tb), pose = {}; for (const k of Object.keys(channelsFor(c.type))) if (typeof P[k] === 'number') pose[k] = round3(P[k]);
      key = { t: round3(tb), ease: 'io', pose }; c.keys.push(key); c.keys.sort((a, b) => a.t - b.t);
    }
    const rest = BODY[c.type].p0(), I = SET.I || 1;
    for (const k in vals) {
      const kind = CHANNELS_KIND(c.type, k); let v = vals[k];
      if (I !== 1) { if (kind === 'deg' || kind === 'px') v = rest[k] + (v - rest[k]) / I; else if (kind === 'scale') v = 1 + (v - 1) / I; }
      key.pose[k] = round3(v);
    }
  } else {
    const tk0 = touchKey(A); const T = TOUCH[tk0] || (TOUCH[tk0] = { blend: +$('sBlend').value || 0.12, keys: [] });
    let key = T.keys.find(k => Math.abs(k.t - tb) <= tol);
    if (!key) { key = { t: round3(tb), d: {} }; T.keys.push(key); T.keys.sort((a, b) => a.t - b.t); }
    const P = A.pose(te, SET.I);
    for (const k in vals) { const d = round3((key.d[k] || 0) + vals[k] - (P[k] ?? 0)); if (Math.abs(d) < 1e-3) delete key.d[k]; else key.d[k] = d; }
    if (!Object.keys(key.d).length) T.keys.splice(T.keys.indexOf(key), 1);
    if (!T.keys.length) delete TOUCH[tk0];
  }
}

/* ---------- dragging a joint: solve the pose values that put it under the pointer ---------- */
function solveDrag(joint, target) {
  const A = studio.ctl.anim, te = editTime(); const map = DRAG_MAP[BT.id] || {}; const ch0 = map[joint]; if (!ch0) return null;
  const sw = handSwap(A); const chans = ch0.map(c => sw && SWAP_CH[c] ? SWAP_CH[c] : c);
  const base = A.pose(te, SET.I); const v = chans.map(c => base[c] ?? 0);
  const tc = EDIT.tmp; tc.face = studio.ctl.face; tc.place = studio.ctl.place; tc.prevPose = null;
  const kinds = chans.map(c => CHANNELS_KIND(BT.id, c) || 'deg');
  const posAt = vv => {
    const ov = {}; chans.forEach((c, i) => ov[c] = vv[i]);
    tc.anim = Object.assign({}, A, { pose: (t, I) => Object.assign(A.pose(t, I), ov) });
    return jointPos(finalMats(evalPose(tc, te, SET.I, true), APP.rig.J, pivot(), tc.place), APP.rig.J, joint);
  };
  for (let it = 0; it < 12; it++) {
    const p = posAt(v), ex = target[0] - p[0], ey = target[1] - p[1]; if (ex * ex + ey * ey < 0.05) break;
    const Jc = chans.map((c, i) => { const h = kinds[i] === 'scale' ? 0.01 : 0.5; const vv = v.slice(); vv[i] += h; const q = posAt(vv); return [(q[0] - p[0]) / h, (q[1] - p[1]) / h]; });
    const cap = i => kinds[i] === 'deg' ? 25 : kinds[i] === 'scale' ? 0.05 : 40;
    if (chans.length === 1) { const [a, b] = Jc[0]; v[0] += clamp((a * ex + b * ey) / (a * a + b * b + 1e-6), -cap(0), cap(0)); }
    else {
      const [a1, b1] = Jc[0], [a2, b2] = Jc[1]; const lam = 1e-3 * (a1 * a1 + b1 * b1 + a2 * a2 + b2 * b2) + 1e-6;
      const m11 = a1 * a1 + b1 * b1 + lam, m12 = a1 * a2 + b1 * b2, m22 = a2 * a2 + b2 * b2 + lam, r1 = a1 * ex + b1 * ey, r2 = a2 * ex + b2 * ey, det = m11 * m22 - m12 * m12 || 1e-9;
      v[0] += clamp((m22 * r1 - m12 * r2) / det, -cap(0), cap(0)); v[1] += clamp((m11 * r2 - m12 * r1) / det, -cap(1), cap(1));
    }
  }
  const out = {}; chans.forEach((c, i) => out[c] = v[i]); return out;
}
function editJointAt(p) {
  const F = studio.ctl.lastF; if (!F) return null; const J = APP.rig.J, lim = 16 * VIEW.dpr / VIEW.s; let best = null, bd = 1e9;
  for (const j of Object.keys(DRAG_MAP[BT.id] || {})) { if (!J[j]) continue; const q = jointPos(F, J, j), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd && d < lim) { bd = d; best = j; } }
  return best;
}
view.addEventListener('pointerdown', e => {
  if (APP.mode !== 'edit' || PIXED.on) return; const p = toStage(e); const j = editJointAt(p); if (!j) return;
  if (studio.playing) { studio.playing = false; updatePlayIcon(); seek(studio.t); }
  pushHistory(studio.ctl.anim.custom ? 'pose key' : 'touch-up');
  EDIT.drag = j; view.setPointerCapture(e.pointerId); studio.dirty = true; e.preventDefault();
});
view.addEventListener('pointermove', e => {
  if (APP.mode !== 'edit' || PIXED.on) return; const p = toStage(e);
  if (EDIT.drag) { const vals = solveDrag(EDIT.drag, p); if (vals) { setPoseAt(vals); rebuildOne(studio.ctl.anim.id); } return; }
  const h = editJointAt(p); if (h !== EDIT.hover) { EDIT.hover = h; studio.dirty = true; view.style.cursor = h ? 'grab' : ''; }
});
const endEditDrag = () => { if (!EDIT.drag) return; EDIT.drag = null; saveCustomLocal(); editorSync(); studio.dirty = true; };
view.addEventListener('pointerup', endEditDrag); view.addEventListener('pointercancel', endEditDrag);

/* ---------- skeleton with pose handles ---------- */
function drawEditSkeleton(F) {
  if (!F) return; drawSkeleton(F, false);
  const J = APP.rig.J, s = VIEW.s, d = VIEW.dpr; vctx.save();
  for (const j of Object.keys(DRAG_MAP[BT.id] || {})) {
    if (!J[j]) continue; const p = jointPos(F, J, j), b = BONES[BI[JOINT_BONE[j]]], hot = j === EDIT.hover || j === EDIT.drag, r = (hot ? 8 : 6) * d;
    vctx.fillStyle = '#0B0B0F'; vctx.beginPath(); vctx.arc(p[0] * s, p[1] * s, r + 2 * d, 0, TAU); vctx.fill();
    vctx.fillStyle = `rgb(${b.col})`; vctx.beginPath(); vctx.arc(p[0] * s, p[1] * s, r, 0, TAU); vctx.fill();
    if (hot) { const txt = JOINT_LABEL[j]; vctx.font = `${11 * d}px "JetBrains Mono", monospace`; const tw = vctx.measureText(txt).width, tx = p[0] * s + 12 * d, ty = p[1] * s - 12 * d; vctx.fillStyle = 'rgba(10,11,14,.85)'; vctx.fillRect(tx - 4 * d, ty - 12 * d, tw + 8 * d, 17 * d); vctx.fillStyle = '#fff'; vctx.fillText(txt, tx, ty); }
  }
  vctx.restore();
}

/* ---------- guides: onion skin and motion paths ---------- */
const ONION_PREV = pack(232, 92, 84), ONION_NEXT = pack(84, 156, 240);
function onionFor(A) {
  if (!(SET.onion > 0)) return null; const fs = frameStep(A), out = [];
  for (let k = SET.onion; k >= 1; k--) { out.push({ dt: -k * fs, col: ONION_PREV, a: 0.34 / k }); out.push({ dt: k * fs, col: ONION_NEXT, a: 0.34 / k }); }
  return out;
}
function uniformCols(mesh, col) { const c = mesh._uc || (mesh._uc = {}); if (!c[col]) c[col] = new Uint32Array(mesh.nQ).fill(col); return c[col]; }
const PATH_JOINTS = { humanoid: ['haL', 'haR', 'soL', 'soR', 'headTop'], quadruped: ['nose', 'fnP', 'ffP', 'hnP', 'hfP', 'tail2'], flyer: ['headTop', 'wLt', 'wRt', 'ftL', 'ftR'], serpent: ['h0', 'tt'], blob: ['top', 'left', 'right'] };
function drawMotionPaths() {
  const A = studio.ctl.anim, ctl = studio.ctl; const key = `${APP.ver}|${ANIMS.indexOf(A)}|${A.dur}|${ctl.face}|${SET.I}|${SET.fps}|${SET.speed}|${ctl.place.x}|${ctl.place.y}`;
  if (EDIT.pathsKey !== key || EDIT.pathsAnim !== A) {
    const N = frameCount(A), fs = frameStep(A), tc = EDIT.tmp; tc.anim = A; tc.face = ctl.face; tc.place = ctl.place; tc.prevPose = null;
    const js = (PATH_JOINTS[BT.id] || []).filter(j => APP.rig.J[j]); const pts = js.map(() => []);
    for (let i = 0; i < N; i++) { const F = finalMats(evalPose(tc, Math.min(A.dur, i * fs), SET.I, true), APP.rig.J, pivot(), tc.place); js.forEach((j, k) => pts[k].push(jointPos(F, APP.rig.J, j))); }
    EDIT.paths = { js, pts }; EDIT.pathsKey = key; EDIT.pathsAnim = A;
  }
  const { js, pts } = EDIT.paths, s = VIEW.s, d = VIEW.dpr, cur = Math.round(quant(A, studio.t) / frameStep(A));
  vctx.save(); vctx.lineJoin = 'round';
  js.forEach((j, k) => {
    const col = BONES[BI[JOINT_BONE[j]]].col, P = pts[k]; if (P.length < 2) return;
    vctx.strokeStyle = 'rgba(8,8,12,.6)'; vctx.lineWidth = 3.5 * d; vctx.beginPath(); P.forEach((q, i) => i ? vctx.lineTo(q[0] * s, q[1] * s) : vctx.moveTo(q[0] * s, q[1] * s)); if (A.loop) vctx.closePath(); vctx.stroke();
    vctx.strokeStyle = `rgba(${col},.9)`; vctx.lineWidth = 1.5 * d; vctx.stroke();
    P.forEach((q, i) => { vctx.fillStyle = i === cur ? '#fff' : `rgb(${col})`; vctx.beginPath(); vctx.arc(q[0] * s, q[1] * s, (i === cur ? 3.5 : 2) * d, 0, TAU); vctx.fill(); });
  });
  vctx.restore();
}

/* ---------- the Edit panel ---------- */
const EVENT_TYPES = [
  ['impact:haR', 'Hit with main hand', { type: 'impact', at: 'haR', amp: 3.5, n: 10, dmg: [18, 28] }],
  ['impact:haL', 'Hit with other hand', { type: 'impact', at: 'haL', amp: 3, n: 8, dmg: [14, 22] }],
  ['impact:soR', 'Hit with foot', { type: 'impact', at: 'soR', amp: 3.5, n: 10, dmg: [20, 30] }],
  ['slam', 'Ground slam', { type: 'slam', amp: 7, dmg: [35, 50] }],
  ['cast:haR', 'Cast an orb', { type: 'cast', at: 'haR', dmg: [24, 36] }],
  ['step:soL', 'Footstep (left)', { type: 'step', at: 'soL', amp: 1 }], ['step:soR', 'Footstep (right)', { type: 'step', at: 'soR', amp: 1 }],
  ['launch', 'Take off', { type: 'launch' }], ['land', 'Land', { type: 'land', amp: 4 }], ['cheer:haR', 'Sparkle burst', { type: 'cheer', at: 'haR' }]
];
function buildEditSelect() {
  const sel = $('selEdit'); const cur = studio.ctl.anim.id;
  sel.innerHTML = GROUPS.map(([g, ids]) => `<optgroup label="${esc(g)}">${ids.map(id => `<option value="${id}">${esc(ANIM[id].name)}${ANIM[id].variantName ? ' · ' + esc(ANIM[id].variantName) : ''}</option>`).join('')}</optgroup>`).join('');
  sel.value = cur;
}
function editorSync() {
  if (!$('panel-edit') || !APP.S) return;
  if (typeof syncPixelUI === 'function') syncPixelUI();
  const A = studio.ctl.anim, c = A.custom, te = editTime(), tb = baseTime(A, te), tol = frameTol(A);
  buildEditSelect();
  $('edKind').textContent = c ? 'your move' : 'built-in';
  $('edHint').textContent = c ? 'Pause on a frame and drag the coloured joints on the stage. A key is added at that frame automatically.' : 'Built-in moves take touch-ups: drag a joint to fix the current frame, and the fix blends into its neighbours. To change a built-in move freely, copy it as a new move.';
  $('edKeysCard').hidden = !c; $('edTouchCard').hidden = !!c;
  if (c) {
    $('inEdName').value = c.name;
    const used = new Set(Object.values(ANIM).filter(x => x.id !== c.id).map(x => x.key));
    $('selEdKey').innerHTML = '<option value="">None</option>' + [...'123456789DPV'].filter(k => !used.has(k) || k === c.key).map(k => `<option${k === c.key ? ' selected' : ''}>${k}</option>`).join('');
    $('sEdDur').value = c.dur; $('oEdDur').textContent = c.dur.toFixed(2) + ' s'; $('cEdLoop').checked = !!c.loop;
    const ki = c.keys.findIndex(k => Math.abs(k.t - tb) <= tol);
    $('edKeyInfo').textContent = `${c.keys.length} key${c.keys.length === 1 ? '' : 's'}`;
    $('edKeys').innerHTML = c.keys.map((k, i) => `<button type="button" class="chip2 solo" data-t="${k.t}" aria-current="${i === ki}">${k.t.toFixed(2)}s</button>`).join('');
    $('bKeyDel').disabled = ki < 0 || c.keys.length <= 1; $('selKeyEase').disabled = ki < 0;
    $('selKeyEase').innerHTML = EDIT_EASES.map(([v, n]) => `<option value="${v}">${n}</option>`).join(''); if (ki >= 0) $('selKeyEase').value = c.keys[ki].ease || 'io';
    $('bKeyAdd').disabled = ki >= 0;
    $('selEvType').innerHTML = EVENT_TYPES.filter(([, , e]) => !e.at || APP.rig.J[e.at]).map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    $('edEvents').innerHTML = (c.events || []).map((e, i) => `<span class="chip2" data-t="${e.t}">${esc((EVENT_TYPES.find(x => x[2].type === e.type && (x[2].at || '') === (e.at || '')) || [0, e.type])[1])} ${e.t.toFixed(2)}s<button type="button" class="x" data-ev="${i}" aria-label="Remove event">✕</button></span>`).join('') || '<span class="hint">None yet</span>';
  } else {
    const T = TOUCH[touchKey(A)];
    $('edTouchInfo').textContent = T ? `${T.keys.length} fix${T.keys.length === 1 ? '' : 'es'}` : 'none';
    if (T) { $('sBlend').value = T.blend; $('oBlend').textContent = Math.round(T.blend * 1000) + ' ms'; }
    $('edTouches').innerHTML = T ? T.keys.map((k, i) => `<span class="chip2" data-t="${k.t}" aria-current="${Math.abs(k.t - tb) <= tol}">${k.t.toFixed(2)}s<button type="button" class="x" data-tk="${i}" aria-label="Remove fix">✕</button></span>`).join('') : '<span class="hint">No fixes yet</span>';
    $('bTouchClear').disabled = !T;
  }
  syncChannelSliders();
  studio.dirty = true;
}
function syncChannelSliders() {
  const box = $('edChans'), chans = channelsFor(BT.id), P = currentPose(), sig = BT.id + '|' + Object.keys(chans).join();
  if (EDIT.chanBuilt !== sig) {
    box.innerHTML = Object.entries(chans).filter(([, m]) => m[1] !== 'flag').map(([k, m]) => { const step = m[1] === 'scale' || m[1] === 'amount' ? 0.01 : 0.5; return `<div class="slider"><label for="ch_${k}">${esc(m[0])}</label><input type="range" id="ch_${k}" data-ch="${k}" min="${m[2]}" max="${m[3]}" step="${step}"><output id="cho_${k}"></output></div>`; }).join('');
    EDIT.chanBuilt = sig;
    box.querySelectorAll('input').forEach(inp => {
      inp.addEventListener('pointerdown', () => pushHistory('pose value'));
      inp.addEventListener('keydown', e => { if (/Arrow|Page|Home|End/.test(e.key)) pushHistory('pose value'); });
      inp.addEventListener('input', () => { if (studio.playing) { studio.playing = false; updatePlayIcon(); } setPoseAt({ [inp.dataset.ch]: +inp.value }); rebuildOne(studio.ctl.anim.id); $('cho_' + inp.dataset.ch).textContent = fmtCh(inp.dataset.ch, +inp.value); });
      inp.addEventListener('change', () => { saveCustomLocal(); editorSync(); });
    });
  }
  for (const [k, m] of Object.entries(chans)) { const el = $('ch_' + k); if (!el) continue; const v = P[k] ?? 0; el.value = v; $('cho_' + k).textContent = fmtCh(k, v); }
}
function fmtCh(k, v) { const kind = CHANNELS_KIND(BT.id, k); return kind === 'deg' ? Math.round(v) + '°' : kind === 'px' ? Math.round(v) + ' px' : v.toFixed(2); }
function jumpToBase(tb) { const A = studio.ctl.anim; seek(forwardTime(A, tb)); editorSync(); }

$('selEdit').addEventListener('change', e => { const A = ANIM[e.target.value]; if (!A) return; studio.next = null; selectAnim(A); seek(0); editorSync(); });
$('bEdNew').onclick = () => { pushHistory('new move'); const c = makeCustom({ name: 'New move', dur: 1 }); saveCustomLocal(); refreshKeep(c.id); seek(0); toast('New move added under “My moves”. Drag joints to pose each key.'); };
$('bEdCopy').onclick = () => { const A = studio.ctl.anim; pushHistory('copy move'); const c = bakeAnim(A); saveCustomLocal(); refreshKeep(c.id); seek(0); toast(`Copied ${A.name} into “My moves” with ${c.keys.length} keys.`); };
$('bEdDelete').onclick = () => {
  const c = studio.ctl.anim.custom; if (!c) return;
  if (!EDIT.confirmDel) { EDIT.confirmDel = true; $('bEdDelete').textContent = 'Click again to delete'; setTimeout(() => { EDIT.confirmDel = false; $('bEdDelete').textContent = 'Delete this move'; }, 2600); return; }
  EDIT.confirmDel = false; $('bEdDelete').textContent = 'Delete this move';
  pushHistory('delete move'); CUSTOM.list.splice(CUSTOM.list.indexOf(c), 1); for (const k of Object.keys(TOUCH)) if (k.split('.')[1] === c.id) delete TOUCH[k]; saveCustomLocal(); refreshKeep('idle'); toast(`Deleted ${c.name}.`);
};
$('inEdName').addEventListener('change', e => { const c = studio.ctl.anim.custom; if (!c) return; pushHistory('rename'); c.name = e.target.value.trim() || 'Move'; saveCustomLocal(); refreshKeep(); });
$('selEdKey').addEventListener('change', e => { const c = studio.ctl.anim.custom; if (!c) return; pushHistory('hotkey'); c.key = e.target.value; saveCustomLocal(); refreshKeep(); });
$('sEdDur').addEventListener('pointerdown', () => pushHistory('length'));
$('sEdDur').addEventListener('input', e => {
  const c = studio.ctl.anim.custom; if (!c) return; const nd = +e.target.value, k = nd / c.dur;
  for (const key of c.keys) key.t = round3(key.t * k); for (const ev of c.events || []) ev.t = round3(ev.t * k); c.dur = nd;
  $('oEdDur').textContent = nd.toFixed(2) + ' s'; rebuildOne(c.id);
});
$('sEdDur').addEventListener('change', () => { saveCustomLocal(); seek(Math.min(studio.t, studio.ctl.anim.dur)); editorSync(); });
$('cEdLoop').addEventListener('change', e => { const c = studio.ctl.anim.custom; if (!c) return; pushHistory('loop'); c.loop = e.target.checked; saveCustomLocal(); refreshKeep(); });
$('edKeys').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) jumpToBase(+b.dataset.t); });
$('bKeyAdd').onclick = () => { pushHistory('add key'); setPoseAt({}); afterEdit(); };
$('bKeyDel').onclick = () => {
  const A = studio.ctl.anim, c = A.custom; if (!c || c.keys.length <= 1) return; const tb = baseTime(A, editTime()), i = c.keys.findIndex(k => Math.abs(k.t - tb) <= frameTol(A)); if (i < 0) return;
  pushHistory('delete key'); c.keys.splice(i, 1); afterEdit();
};
$('selKeyEase').addEventListener('change', e => { const A = studio.ctl.anim, c = A.custom; if (!c) return; const tb = baseTime(A, editTime()), key = c.keys.find(k => Math.abs(k.t - tb) <= frameTol(A)); if (!key) return; pushHistory('ease'); key.ease = e.target.value; afterEdit(); });
$('bEvAdd').onclick = () => {
  const A = studio.ctl.anim, c = A.custom; if (!c) return; const def = EVENT_TYPES.find(x => x[0] === $('selEvType').value); if (!def) return;
  pushHistory('add event'); (c.events || (c.events = [])).push({ ...def[2], t: round3(baseTime(A, editTime())) }); c.events.sort((a, b) => a.t - b.t); afterEdit();
};
$('edEvents').addEventListener('click', e => { const x = e.target.closest('[data-ev]'); const c = studio.ctl.anim.custom; if (x && c) { pushHistory('remove event'); c.events.splice(+x.dataset.ev, 1); afterEdit(); return; } const b = e.target.closest('[data-t]'); if (b) jumpToBase(+b.dataset.t); });
$('edTouches').addEventListener('click', e => {
  const A = studio.ctl.anim, T = TOUCH[touchKey(A)]; const x = e.target.closest('[data-tk]');
  if (x && T) { pushHistory('remove fix'); T.keys.splice(+x.dataset.tk, 1); if (!T.keys.length) delete TOUCH[touchKey(A)]; afterEdit(); return; }
  const b = e.target.closest('[data-t]'); if (b) jumpToBase(+b.dataset.t);
});
$('sBlend').addEventListener('input', e => { const v = +e.target.value; $('oBlend').textContent = Math.round(v * 1000) + ' ms'; const T = TOUCH[touchKey(studio.ctl.anim)]; if (T) { T.blend = v; rebuildOne(studio.ctl.anim.id); } });
$('sBlend').addEventListener('change', () => saveCustomLocal());
$('bTouchClear').onclick = () => { const k = touchKey(studio.ctl.anim); if (!TOUCH[k]) return; pushHistory('clear fixes'); delete TOUCH[k]; afterEdit(); toast('Fixes cleared.'); };

/* pose tools */
function poseValues() { const P = currentPose(), out = {}; for (const k of Object.keys(channelsFor(BT.id))) if (typeof P[k] === 'number') out[k] = P[k]; return out; }
function mirroredPose(P, negate) {
  const out = { ...P }, chans = channelsFor(BT.id);
  const neg = k => negate && (CHANNELS_KIND(BT.id, k) === 'deg' || /^(x|f[LR]x|[fh][nf]X)$/.test(k)) ? -1 : 1;
  for (const [a, b] of MIRROR_PAIRS) if (a in chans && b in chans) { out[a] = P[b] * neg(b); out[b] = P[a] * neg(a); }
  if (negate) for (const k of ['pelvis', 'torso', 'head', 'x', 'rot', 'spin', 'lean', 'wob', 'body', 'tail', 'spine', 'neck']) if (k in chans && !MIRROR_PAIRS.some(p => p.includes(k))) out[k] = -P[k];
  return out;
}
$('bPoseCopy').onclick = () => { EDIT.clip = poseValues(); toast('Pose copied. Move to another frame and paste.'); };
$('bPosePaste').onclick = () => { if (!EDIT.clip) { toast('Copy a pose first.'); return; } pushHistory('paste pose'); setPoseAt(EDIT.clip); afterEdit(); };
$('bPoseMirror').onclick = () => { pushHistory('mirror pose'); setPoseAt(mirroredPose(poseValues(), true)); afterEdit(); };
$('bPoseSwap').onclick = () => { pushHistory('swap sides'); setPoseAt(mirroredPose(poseValues(), false)); afterEdit(); };
$('bPoseRest').onclick = () => { pushHistory('rest pose'); const r = BT.p0(), out = {}; for (const k of Object.keys(channelsFor(BT.id))) if (typeof r[k] === 'number') out[k] = r[k]; setPoseAt(out); afterEdit(); };
/* guides */
(() => {
  const seg = $('segOnion'); const sync = () => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === (SET.onion || 0) ? 'true' : 'false'));
  seg.querySelectorAll('button').forEach(b => b.onclick = () => { SET.onion = +b.dataset.v; saveSettings(); sync(); studio.dirty = true; }); sync();
  const cp = $('cPaths'); cp.checked = SET.paths !== false; cp.onchange = () => { SET.paths = cp.checked; saveSettings(); studio.dirty = true; };
})();
