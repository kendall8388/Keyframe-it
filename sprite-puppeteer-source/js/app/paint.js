'use strict';
/* Rig tab part painting (prop / cloth / bind / erase) and part encoding. */
/* ================= part painting ================= */
const PAINT = { tool: 'joints', target: -1, mode: 2, bone: BI.farmR, layer: 0, brush: 'brush', size: 6, tol: 36, painting: false, last: null, hover: null, canvas: document.createElement('canvas'), memo: { 1: [BI.torso, 0], 2: [BI.farmR, 0], 3: [BI.torso, 0], 4: [BI.head ?? 0, 0] } };
const PAINT_HINT = {
  2: 'Prop: a solid piece that rides one bone and never bends. Swords, shields, staffs, helmets, backpacks.',
  3: 'Cloth: hangs from a bone, trails behind movement and flutters. Capes, robes, tattered hems, scarves.',
  4: 'Jiggle: keeps its drawn shape but springs and bounces with the motion. Hair, ponytails, tails, ears, chains, antennae.',
  1: 'Bind: makes pixels follow a bone but stay blended with their neighbours. Fixes areas the auto-skin gave to the wrong bone.',
  0: 'Erase: hands pixels back to automatic skinning.'
};
function paintLayerAt(i) { const S = APP.S; if (PAINT.target >= 0) return S.layers[PAINT.target] && S.layers[PAINT.target].mask[i] ? PAINT.target : -1; return S.top[i]; }
function buildPaintCanvas() {
  const S = APP.S, c = PAINT.canvas; if (c.width !== S.w || c.height !== S.h) { c.width = S.w; c.height = S.h; }
  const x = c.getContext('2d'); const img = x.createImageData(S.w, S.h); const u = new Uint32Array(img.data.buffer);
  for (let i = 0; i < S.w * S.h; i++) {
    const k = paintLayerAt(i); if (k < 0) continue; const P = APP.rig.paints[k]; const m = P.mode[i]; if (!m) continue;
    const X = i % S.w, Y = (i - X) / S.w; const col = BONES[Math.min(P.bone[i], NB - 1)].col; let kk = 1, a = 150;
    if (m === 2) { if (((X + Y) >> 1) & 1) { kk = 1.5; a = 235; } else a = 190; }
    else if (m === 3) { if (((Y + ((X >> 2) & 1)) >> 1) & 1) { kk = 0.55; a = 230; } else a = 185; }
    else if (m === 4) { if (((X + Y * 2) % 5) < 2) { kk = 1.35; a = 235; } else a = 180; }
    u[i] = pack(Math.min(255, col[0] * kk) | 0, Math.min(255, col[1] * kk) | 0, Math.min(255, col[2] * kk) | 0, a);
  }
  const F = APP.rig.face;   // eye marks cyan, mouth marks pink, on top of part colours
  if (F) for (let i = 0; i < S.w * S.h; i++) { if (!S.mask[i]) continue; const X = i % S.w, Y = (i - X) / S.w, on = (X + Y) & 1; if (F.eyes[i]) u[i] = on ? pack(80, 230, 255, 240) : pack(20, 120, 160, 220); else if (F.mouth[i]) u[i] = on ? pack(255, 110, 170, 240) : pack(150, 40, 90, 220); }
  x.putImageData(img, 0, 0); studio.dirty = true;
}
function drawPaintOverlay() {
  const s = VIEW.s, pv = pivot(), pl = studio.ctl.place, d = VIEW.dpr;
  vctx.save(); vctx.imageSmoothingEnabled = false;
  vctx.drawImage(PAINT.canvas, (pl.x - pv[0]) * s, (pl.y - pv[1]) * s, APP.S.w * s, APP.S.h * s);
  if (studio.rigF) { vctx.globalAlpha = 0.35; drawSkeleton(studio.rigF, false); vctx.globalAlpha = 1; }
  const h = PAINT.hover;
  if (h) {
    vctx.lineWidth = 1.5 * d;
    if (PAINT.brush === 'fill') { const x = h[0] * s, y = h[1] * s; vctx.strokeStyle = '#fff'; vctx.beginPath(); vctx.moveTo(x - 8 * d, y); vctx.lineTo(x + 8 * d, y); vctx.moveTo(x, y - 8 * d); vctx.lineTo(x, y + 8 * d); vctx.stroke(); }
    else { const r = Math.max(1.5, PAINT.size / 2) * s; vctx.strokeStyle = 'rgba(0,0,0,.8)'; vctx.beginPath(); vctx.arc(h[0] * s, h[1] * s, r + d, 0, TAU); vctx.stroke(); vctx.strokeStyle = PAINT.mode ? `rgb(${BONES[PAINT.bone].col})` : '#fff'; vctx.beginPath(); vctx.arc(h[0] * s, h[1] * s, r, 0, TAU); vctx.stroke(); }
  }
  vctx.restore();
}
function spriteXY(p) { const pv = pivot(), pl = studio.ctl.place; return [p[0] - pl.x + pv[0], p[1] - pl.y + pv[1]]; }
function setPaint(i) {
  if (PAINT.mode >= 10) { const F = APP.rig.face; F.eyes[i] = PAINT.mode === 10 ? 1 : 0; F.mouth[i] = PAINT.mode === 11 ? 1 : 0; return; }
  const k = paintLayerAt(i); if (k < 0) return; const P = APP.rig.paints[k]; P.mode[i] = PAINT.mode; P.bone[i] = PAINT.mode ? PAINT.bone : 0; P.layer[i] = PAINT.mode >= 2 ? PAINT.layer : 0; }
function stamp(sx, sy) {
  const S = APP.S, r = PAINT.size / 2;
  if (PAINT.size <= 1) { const x = Math.floor(sx), y = Math.floor(sy); if (x >= 0 && y >= 0 && x < S.w && y < S.h && S.mask[y * S.w + x]) setPaint(y * S.w + x); return; }
  for (let y = Math.max(0, Math.floor(sy - r)); y <= Math.min(S.h - 1, Math.ceil(sy + r)); y++) for (let x = Math.max(0, Math.floor(sx - r)); x <= Math.min(S.w - 1, Math.ceil(sx + r)); x++) {
    const dx = x + .5 - sx, dy = y + .5 - sy; if (dx * dx + dy * dy > r * r) continue; const i = y * S.w + x; if (S.mask[i]) setPaint(i);
  }
}
function fillAt(sx, sy) {
  const S = APP.S; const x0 = Math.floor(sx), y0 = Math.floor(sy); if (x0 < 0 || y0 < 0 || x0 >= S.w || y0 >= S.h || !S.mask[y0 * S.w + x0]) return false;
  const i0 = y0 * S.w + x0, TL = PAINT.target >= 0 ? S.layers[PAINT.target] : null, R = TL ? TL.rgba : S.rgba, MK = TL ? TL.mask : S.mask; if (!MK[i0]) return false; const r0 = R[i0 * 4], g0 = R[i0 * 4 + 1], b0 = R[i0 * 4 + 2], tol = PAINT.tol;
  const seen = new Uint8Array(S.w * S.h); const q = [i0]; seen[i0] = 1;
  while (q.length) {
    const i = q.pop(); setPaint(i); const x = i % S.w, y = (i - x) / S.w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= S.w || ny >= S.h) continue; const j = ny * S.w + nx; if (seen[j] || !MK[j]) continue; if (Math.max(Math.abs(R[j * 4] - r0), Math.abs(R[j * 4 + 1] - g0), Math.abs(R[j * 4 + 2] - b0)) <= tol) { seen[j] = 1; q.push(j); } }
  }
  return true;
}
function updatePartsInfo() { const m = APP.mesh; if (!m || !$('partsInfo')) return; const p = m.parts; $('partsInfo').textContent = p.painted ? `${p.props} prop${p.props === 1 ? '' : 's'} · ${p.cloth} cloth${p.jiggle ? ` · ${p.jiggle} jiggle` : ''} · ${p.painted.toLocaleString()} px` : 'none painted'; }
function setRigTool(t) { PAINT.tool = t; syncRigTool(); $('rigToolHint').textContent = t === 'paint' ? 'Paint straight onto the sprite with the settings under Parts. The rig rebuilds when you release the mouse.' : 'Drag the dots onto your character\'s joints. Skin weights recompute when you let go, so each area follows its nearest bone.'; PAINT.hover = null; hoverJoint = null; view.style.cursor = ''; studio.dirty = true; updateHud(); }
let syncRigTool = () => { };
function initPaintUI() {
  initPaintBones();
  $('selPaintTarget').onchange = e => { PAINT.target = +e.target.value; buildPaintCanvas(); setRigTool('paint'); };
  const syncMode = () => {
    $('segPaintMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === PAINT.mode ? 'true' : 'false'));
    $('segFacePaint').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false'));
    $('paintHint').textContent = PAINT_HINT[PAINT.mode] || '';
    $('selPaintBone').value = PAINT.bone; $('selPaintLayer').value = PAINT.layer;
    $('selPaintBone').disabled = PAINT.mode === 0; $('selPaintLayer').disabled = PAINT.mode < 2;
  };
  $('segPaintMode').querySelectorAll('button').forEach(b => b.onclick = () => {
    const m = +b.dataset.v; if (PAINT.mode && PAINT.mode < 10) PAINT.memo[PAINT.mode] = [PAINT.bone, PAINT.layer];
    PAINT.mode = m; if (m) [PAINT.bone, PAINT.layer] = PAINT.memo[m]; syncMode(); setRigTool('paint');
  });
  $('selPaintBone').onchange = e => { PAINT.bone = +e.target.value; setRigTool('paint'); };
  $('selPaintLayer').onchange = e => { PAINT.layer = +e.target.value; setRigTool('paint'); };
  const segB = $('segBrush'); const syncB = () => { segB.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === PAINT.brush ? 'true' : 'false')); $('rowBrush').hidden = PAINT.brush !== 'brush'; $('rowTol').hidden = PAINT.brush !== 'fill'; };
  segB.querySelectorAll('button').forEach(b => b.onclick = () => { PAINT.brush = b.dataset.v; syncB(); setRigTool('paint'); });
  $('sBrush').oninput = e => { PAINT.size = +e.target.value; $('oBrush').textContent = PAINT.size + ' px'; studio.dirty = true; };
  $('sTol').oninput = e => { PAINT.tol = +e.target.value; $('oTol').textContent = PAINT.tol; };
  const segT = $('segRigTool'); syncRigTool = () => segT.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === PAINT.tool ? 'true' : 'false'));
  segT.querySelectorAll('button').forEach(b => b.onclick = () => { if (b.dataset.v === 'paint' && SET.rigPreview) { SET.rigPreview = false; $('cRigPreview').checked = false; } setRigTool(b.dataset.v); });
  $('bClearParts').onclick = () => { pushHistory('clear parts'); for (const L of APP.S.layers) L.role = { mode: 0, bone: 0, layer: 0 }; composeSprite(APP.S); initPaints(APP.S, APP.rig); renderLayers(); buildPaintCanvas(); reskin(); toast('All parts cleared.'); };
  const bindRig = (id, out, key, fmt) => { const el = $(id); el.value = SET[key]; $(out).textContent = fmt(+el.value); el.oninput = () => { SET[key] = APP.rig[key] = +el.value; $(out).textContent = fmt(SET[key]); saveSettings(); studio.dirty = true; }; };
  bindRig('sStiff', 'oStiff', 'stiff', v => Math.round(v * 100) + '%');
  bindRig('sFlutter', 'oFlutter', 'flutter', v => Math.round(v * 100) + '%');
  syncMode(); syncB(); syncRigTool();
}
function initPaintBones() { $('selPaintBone').innerHTML = BONES.map((b, i) => `<option value="${i}">${b.label}</option>`).join(''); $('selPaintBone').value = Math.min(PAINT.bone, NB - 1); }
/* 0/1 masks (eye and mouth marks) as [value, run, value, run…] */
function rleMask(m) { const out = []; let prev = -1, cnt = 0; for (let i = 0; i < m.length; i++) { const v = m[i] ? 1 : 0; if (v === prev) cnt++; else { if (cnt) out.push(prev, cnt); prev = v; cnt = 1; } } if (cnt) out.push(prev, cnt); return out; }
function unrleMask(arr, n) { const m = new Uint8Array(n); let i = 0; for (let k = 0; k < arr.length; k += 2) for (let c = 0; c < arr[k + 1] && i < n; c++, i++) m[i] = arr[k]; return m; }
/* parts are saved run-length encoded. v2: value = mode | bone<<3 | layer<<8 (v1 packed mode in 2 bits) */
const PARTS_ENC = 'rle2: value = mode | bone<<3 | layer<<8, then run length';
function rleEncode(P) { const out = []; let prev = -1, cnt = 0; for (let i = 0; i < P.mode.length; i++) { const v = P.mode[i] | (P.bone[i] << 3) | (P.layer[i] << 8); if (v === prev) cnt++; else { if (cnt) out.push(prev, cnt); prev = v; cnt = 1; } } if (cnt) out.push(prev, cnt); return out; }
function rleDecode(arr, S, enc) {
  const v2 = !!enc && /^rle2/.test(enc); const P = newPaint(S); let i = 0;
  for (let k = 0; k < arr.length; k += 2) { const v = arr[k]; for (let c = 0; c < arr[k + 1] && i < P.mode.length; c++, i++) { if (v2) { P.mode[i] = v & 7; P.bone[i] = (v >> 3) & 31; P.layer[i] = (v >> 8) & 3; } else { P.mode[i] = v & 3; P.bone[i] = (v >> 2) & 15; P.layer[i] = (v >> 6) & 3; } } }
  return P;
}
