'use strict';
/* Multi-direction characters. Each view (side, front, back, three-quarters) is its own sprite and rig;
   the moves, styles and custom keys are shared, so one animation plays in every direction.
   Front and back views step in place for walks and runs. Exports can pack 4 or 8 directions. */
var VIEWS = { cur: 'side', list: {} };   // var: the one-file build may read it before this line runs
const VIEW_DIRS = [['side', 'Side', 'faces right'], ['front', 'Front', 'faces you'], ['back', 'Back', 'faces away'], ['fq', 'Front ¾', 'faces you, turned right'], ['bq', 'Back ¾', 'faces away, turned right']];
const viewName = d => (VIEW_DIRS.find(v => v[0] === d) || [d, d])[1];
/* walks and runs in front/back views use the step-in-place style */
function viewVariant(a) {
  if (!VIEWS || (VIEWS.cur !== 'front' && VIEWS.cur !== 'back') || SET.viewSteps === false) return null;
  return (a.id === 'walk' || a.id === 'run') && a.variants && a.variants.some(v => v.id === 'front') ? 'front' : null;
}
function stashView() {
  if (!APP.S) return;
  VIEWS.list[VIEWS.cur] = { S: APP.S, rig: APP.rig, mesh: APP.mesh, imgs: SRC.imgs.slice(), names: SRC.names.slice(), native: !!SRC.native, defaultJ: APP.defaultJ, isSample: APP.isSample, baseName: APP.baseName };
  // outfits and recolours belong to the character, not one view: every view shares the same lists
  for (const v of Object.values(VIEWS.list)) { v.rig.outfits = APP.rig.outfits; v.rig.recolors = APP.rig.recolors; }
}
/* every loaded view's sprite (the current one first) */
function allSprites() { stashView(); return [APP.S, ...Object.values(VIEWS.list).map(v => v.S).filter(S => S !== APP.S)]; }
function applyViewState(v) {
  APP.S = v.S; APP.rig = v.rig; APP.mesh = v.mesh; SRC.imgs = v.imgs.slice(); SRC.names = v.names.slice(); SRC.native = !!v.native; APP.defaultJ = v.defaultJ; APP.isSample = v.isSample; APP.baseName = v.baseName;
  U = v.S.body.h / GOLEM_BH; BODY_W = v.S.body.w; BODY_H = v.S.body.h;
  if (!APP.mesh) APP.mesh = buildMesh(APP.S, APP.rig);
}
/* switch the editor to another view */
function switchView(dir) {
  if (dir === VIEWS.cur) return; stashView(); const v = VIEWS.list[dir]; if (!v) return;
  VIEWS.cur = dir; applyViewState(v); APP.ver++; APP.cache.clear(); studio.ctl.cloth = null; play.ctl.cloth = null;
  relayout(); updateMeta(); buildLegend(); updateGlowUI(); buildPaintCanvas(); renderLayers(); syncRigUI(); clearHistory();
  if (typeof syncOutfitUI === 'function') syncOutfitUI();
  refreshAnims(studio.ctl.anim.id); syncViewsUI(); toast(`${viewName(dir)} view.`, 1600);
}
/* run fn with another view loaded, without touching the interface (used by exports and the arena) */
function withView(dir, fn) {
  stashView(); const cur = VIEWS.cur; if (dir === cur || !VIEWS.list[dir]) return fn();
  const ids = { s: studio.ctl.anim.id, p: play.ctl.anim && play.ctl.anim.id };
  applyViewState(VIEWS.list[dir]); VIEWS.cur = dir; useAnims(BT.id);
  const restore = () => { VIEWS.list[dir].mesh = APP.mesh; VIEWS.cur = cur; applyViewState(VIEWS.list[cur]); useAnims(BT.id); studio.ctl.anim = ANIM[ids.s] || ANIM.idle; if (ids.p && ANIM[ids.p]) play.ctl.anim = ANIM[ids.p]; APP.cache.clear(); };
  let result; try { result = fn(); } catch (error) { restore(); throw error; }
  if (result && typeof result.then === 'function') return result.finally(restore);
  restore(); return result;
}
async function addView(dir, file) {
  stashView(); const prev = VIEWS.cur, hand = APP.rig.mainHand, hadStyle = { ...VSEL }, keepRc = APP.recolor, looks = { o: APP.rig.outfits, r: APP.rig.recolors };
  VIEWS.cur = dir;
  const ok = await loadFile(file, { quiet: true });
  if (!ok) { VIEWS.cur = prev; applyViewState(VIEWS.list[prev]); APP.rig.outfits = looks.o; APP.rig.recolors = looks.r; APP.recolor = keepRc; stashView(); relayout(); renderLayers(); syncRigUI(); return; }
  APP.rig.outfits = looks.o; APP.rig.recolors = looks.r; APP.recolor = keepRc;
  APP.rig.mainHand = hand; Object.assign(VSEL, hadStyle); stashView(); if (typeof syncOutfitUI === 'function') syncOutfitUI(); refreshAnims(studio.ctl.anim.id); syncViewsUI();
  toast(`Added the ${viewName(dir).toLowerCase()} view. Check its joints in the Rig tab; moves and styles are shared.`, 4500);
}
function removeView(dir) {
  stashView(); if (Object.keys(VIEWS.list).length <= 1) return;
  const wasCur = dir === VIEWS.cur; delete VIEWS.list[dir];
  if (wasCur) { const next = Object.keys(VIEWS.list)[0]; VIEWS.cur = next; applyViewState(VIEWS.list[next]); APP.ver++; APP.cache.clear(); relayout(); updateMeta(); buildLegend(); updateGlowUI(); buildPaintCanvas(); renderLayers(); syncRigUI(); clearHistory(); refreshAnims(studio.ctl.anim.id); }
  syncViewsUI(); toast(`Removed the ${viewName(dir).toLowerCase()} view.`);
}
function relabelView(dir) {
  if (dir === VIEWS.cur || VIEWS.list[dir]) return; stashView(); VIEWS.list[dir] = VIEWS.list[VIEWS.cur]; delete VIEWS.list[VIEWS.cur]; VIEWS.cur = dir; refreshAnims(studio.ctl.anim.id); syncViewsUI();
}
/* when the body type changes, every other view gets a fresh auto-rig for the new skeleton */
function rerigOtherViews() { for (const [d, v] of Object.entries(VIEWS.list)) { if (d === VIEWS.cur) continue; v.rig.J = autoRig(v.S); initPaints(v.S, v.rig); v.defaultJ = cloneJ(v.rig.J); v.mesh = null; } }

/* ---------- directions for export (and the arena) ---------- */
const DIR4 = [['down', 'front', 1], ['up', 'back', 1], ['right', 'side', 1], ['left', 'side', -1]];
const DIR8 = [...DIR4, ['downright', 'fq', 1], ['downleft', 'fq', -1], ['upright', 'bq', 1], ['upleft', 'bq', -1]];
function viewForDir(v) { const L = VIEWS.list; if (L[v]) return v; if (v === 'fq') return L.front ? 'front' : L.side ? 'side' : null; if (v === 'bq') return L.back ? 'back' : L.side ? 'side' : null; return null; }
function dirList() { stashView(); const D = SET.dirs === '8' ? DIR8 : DIR4; return D.map(([name, v, face]) => ({ name, view: viewForDir(v), face })).filter(d => d.view); }
const baseEntries = sheetEntries;
sheetEntries = function () {
  if (!SET.dirs || SET.dirs === 'view') return baseEntries();
  const ids = (SET.which === 'all' ? ANIMS : [studio.ctl.anim]).map(A => A.id); const out = [];
  for (const d of dirList()) for (const id of ids) {
    const render = renderer => withView(d.view, () => renderer(ANIM[id] || ANIM.idle, { fx: SET.expFx, face: d.face }));
    out.push({ A: ANIM[id], tag: id + '_' + d.name, dir: d.name, render: () => render(renderAnimFrames), renderAsync: () => render(renderAnimFramesAsync) });
  }
  return out;
};

/* ---------- panel ---------- */
function syncViewsUI() {
  stashView(); const L = VIEWS.list;
  $('viewChips').innerHTML = VIEW_DIRS.filter(([d]) => L[d]).map(([d, n, hint]) => `<span class="chip2" data-v="${d}" aria-current="${d === VIEWS.cur}" title="${hint}">${n}${Object.keys(L).length > 1 ? `<button type="button" class="x" data-rm="${d}" aria-label="Remove ${n} view">✕</button>` : ''}</span>`).join('');
  const free = VIEW_DIRS.filter(([d]) => !L[d]);
  $('selAddView').innerHTML = free.map(([d, n, hint]) => `<option value="${d}">${n} (${hint})</option>`).join(''); $('bAddView').disabled = !free.length; $('selAddView').disabled = !free.length;
  $('selViewDir').innerHTML = VIEW_DIRS.filter(([d]) => d === VIEWS.cur || !L[d]).map(([d, n, hint]) => `<option value="${d}"${d === VIEWS.cur ? ' selected' : ''}>${n} (${hint})</option>`).join('');
  const nd = Object.keys(L).length; $('dirNote').textContent = nd > 1 ? `${nd} views loaded.` : 'Only one view is loaded, so exports use it for every direction that matches.';
}
$('viewChips').addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) { removeView(r.dataset.rm); return; } const c = e.target.closest('[data-v]'); if (c) switchView(c.dataset.v); });
$('bAddView').onclick = () => $('fView').click();
$('fView').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) addView($('selAddView').value, f); };
$('selViewDir').addEventListener('change', e => relabelView(e.target.value));
