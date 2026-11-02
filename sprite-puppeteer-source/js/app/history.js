'use strict';
/* Undo / redo. Each step stores a compact snapshot of everything the user shapes by hand:
   joints, painted parts, layer roles, styles, custom moves and touch-ups. */
const HISTORY = { undo: [], redo: [], max: 50 };
function snapshotState() {
  return {
    body: BT.id, J: cloneJ(APP.rig.J), mainHand: APP.rig.mainHand,
    paints: APP.rig.paints.map(rleEncode), roles: APP.S.layers.map(L => ({ ...L.role })),
    vsel: { ...VSEL }, custom: JSON.stringify(CUSTOM.list), touch: JSON.stringify(TOUCH),
    face: APP.rig.face ? [rleMask(APP.rig.face.eyes), rleMask(APP.rig.face.mouth)] : null, hidden: APP.S.layers.map(L => !!L.hidden),
    looks: JSON.stringify({ o: APP.rig.outfits || [], r: APP.rig.recolors || [] }), recolor: APP.recolor, pixels: JSON.stringify(APP.rig.pixels || {})
  };
}
function restoreState(s) {
  if (s.body !== BT.id) return false;
  APP.rig.J = cloneJ(s.J); APP.rig.mainHand = s.mainHand;
  s.paints.forEach((p, k) => { if (APP.rig.paints[k]) APP.rig.paints[k] = rleDecode(p, APP.S, PARTS_ENC); });
  s.roles.forEach((r, k) => { if (APP.S.layers[k]) APP.S.layers[k].role = { ...r }; });
  for (const k of Object.keys(VSEL)) delete VSEL[k]; Object.assign(VSEL, s.vsel);
  if (s.face) { const n = APP.S.w * APP.S.h; APP.rig.face = { eyes: unrleMask(s.face[0], n), mouth: unrleMask(s.face[1], n) }; }
  s.hidden.forEach((h, k) => { if (APP.S.layers[k]) APP.S.layers[k].hidden = h; });
  { const lk = JSON.parse(s.looks); APP.rig.outfits = lk.o; APP.rig.recolors = lk.r; APP.recolor = s.recolor < lk.r.length ? s.recolor : -1; }
  if (s.pixels) APP.rig.pixels = JSON.parse(s.pixels);
  CUSTOM.list = JSON.parse(s.custom); for (const k of Object.keys(TOUCH)) delete TOUCH[k]; Object.assign(TOUCH, JSON.parse(s.touch));
  composeSprite(APP.S); detectGlow(APP.S, APP.S.glowHue); updateGlowUI();
  rebuildMesh(); renderLayers(); buildPaintCanvas(); syncRigUI(); saveCustomLocal(); if (typeof syncOutfitUI === 'function') syncOutfitUI();
  const id = studio.ctl.anim.id, t = studio.t; refreshAnims(ANIM[id] || CUSTOM.list.some(c => c.id === id) ? id : 'idle');
  if (APP.mode === 'edit') { seek(Math.min(t, studio.ctl.anim.dur)); if (typeof editorSync === 'function') editorSync(); }
  return true;
}
/* call BEFORE changing something the user may want back */
function pushHistory(label) {
  if (!APP.S || !APP.rig) return;
  HISTORY.undo.push({ label, s: snapshotState() }); if (HISTORY.undo.length > HISTORY.max) HISTORY.undo.shift();
  HISTORY.redo.length = 0; updateHistoryUI();
}
function clearHistory() { HISTORY.undo.length = 0; HISTORY.redo.length = 0; updateHistoryUI(); }
function undo() {
  const e = HISTORY.undo.pop(); if (!e) return;
  const cur = snapshotState(); if (!restoreState(e.s)) { clearHistory(); return; }
  HISTORY.redo.push({ label: e.label, s: cur }); updateHistoryUI(); toast(`Undid ${e.label}.`, 1800);
}
function redo() {
  const e = HISTORY.redo.pop(); if (!e) return;
  const cur = snapshotState(); if (!restoreState(e.s)) { clearHistory(); return; }
  HISTORY.undo.push({ label: e.label, s: cur }); updateHistoryUI(); toast(`Redid ${e.label}.`, 1800);
}
function updateHistoryUI() {
  const u = HISTORY.undo[HISTORY.undo.length - 1], r = HISTORY.redo[HISTORY.redo.length - 1];
  $('bUndo').disabled = !u; $('bRedo').disabled = !r;
  $('bUndo').title = u ? `Undo ${u.label} (Ctrl+Z)` : 'Nothing to undo'; $('bRedo').title = r ? `Redo ${r.label} (Ctrl+Shift+Z)` : 'Nothing to redo';
}
$('bUndo').onclick = undo; $('bRedo').onclick = redo;
window.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const tg = e.target; if (tg && ((tg.tagName === 'INPUT' && !['range', 'checkbox'].includes(tg.type)) || tg.tagName === 'TEXTAREA')) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
});
