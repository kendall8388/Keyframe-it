'use strict';
/* DOM handles, toasts, loading sprites and layers, rig setup, layout. */
/* ================= DOM ================= */
const $ = id => document.getElementById(id);
const stageEl = $('stage'), view = $('view'), vctx = view.getContext('2d');
const spriteCanvas = document.createElement('canvas'), sctx = spriteCanvas.getContext('2d');
let BUF = null; const VIEW = { s: 1, dpr: 1 };
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const downloadsP = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
let toastTimer = 0;
function toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms); }

/* logo: a tiny stone head with a rune visor */
(function drawLogo() {
  const L = ['...######...', '..#dddddd#..', '.#dmmmmmmd#.', '.#dmmwwmmd#.', '.#dmmppmmd#.', '.#dppppppd#.', '.#dmmppmmd#.', '.#ddmppmdd#.', '..#ddppdd#..', '..#dddddd#..', '...#dddd#...', '....####....'];
  const C = { '#': '#15131A', d: '#3B3746', m: '#575166', p: '#9776E0', w: '#F1E9FF' };
  const x = $('logo').getContext('2d');
  L.forEach((row, y) => [...row].forEach((ch, i) => { if (C[ch]) { x.fillStyle = C[ch]; x.fillRect(i, y, 1, 1); } }));
})();

/* ================= sprite / rig setup ================= */
function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file could not be read as an image.')); i.src = src; }); }
const SRC = { imgs: [], names: [], native: false };   // native: already at the art's own pixel size (parts files)
function spriteOpts() { if (SRC.native) return { px: '1', bg: 'keep', maxSide: 8192, colors: 'keep' }; return APP.isSample ? { px: 'auto', bg: 'edge', maxSide: 420, colors: 'keep' } : { px: SET.px, bg: SET.bgKey, maxSide: +SET.detail, colors: SET.colors }; }
function golemJ(S) { const J = {}; for (const k of BODY.humanoid.joints) J[k] = [GOLEM_J[k][0] - S.crop.x, GOLEM_J[k][1] - S.crop.y]; return J; }
async function loadSample() {
  if (typeof beforeProjectReplace === 'function' && !(await beforeProjectReplace())) return false;
  APP.frameEdits = {};
  if (typeof flipOff === 'function') flipOff();   // leaving a sprite-sheet character
  const img = await loadImage(GOLEM_SRC); SRC.imgs = [img]; SRC.names = ['golem.png']; SRC.native = false; APP.isSample = true; APP.baseName = 'golem';
  if (BT.id !== 'humanoid') setBodyType('humanoid');
  const S = buildSprite(SRC.imgs, SRC.names, spriteOpts());
  S.note = 'Sample golem: a 2048×2560 upscale brought back to its 256×320 native grid (8 px cells)';
  if (typeof VIEWS === 'object' && VIEWS) { VIEWS.list = {}; VIEWS.cur = 'side'; }   // the sample is a new character
  setSprite(S, golemJ(S), { mainHand: 'R' });
  if (typeof syncViewsUI === 'function') syncViewsUI();
  if (typeof projectReset === 'function') projectReset(false);
  if (typeof puppeteerEvent === 'function') puppeteerEvent('sample_open', { sample: 'golem' });
  return true;
}
const okImage = f => /^image\//.test(f.type) || /\.(png|gif|webp|jpe?g)$/i.test(f.name);
async function loadFile(file, o = {}) {
  if (!file) return false;
  if (!o.quiet && typeof beforeProjectReplace === 'function' && !(await beforeProjectReplace())) return false;
  const pre = file.imgs ? file : null, layered = !pre && typeof isLayeredFile === 'function' && isLayeredFile(file);
  if (!pre && !layered && !okImage(file)) { toast('Choose a PNG, GIF, WebP or JPEG image, an Aseprite file or a PSD.'); return false; }
  try {
    let imgs, names, extra = null;
    if (pre) { imgs = pre.imgs; names = pre.names; }
    else if (layered) { extra = await importLayered(file); const v = extra.views; const main = v ? (v.side || Object.values(v)[0]) : extra; imgs = main.imgs; names = main.names; }
    else { imgs = [await loadImage(URL.createObjectURL(file))]; names = [file.name]; }
    if (!o.quiet) APP.frameEdits = {};
    if (!o.quiet && typeof flipOff === 'function') flipOff();
    APP.isSample = false; APP.baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-').slice(0, 40) || 'sprite';
    SRC.imgs = imgs; SRC.names = names; SRC.native = !!(extra && extra.parts);
    const S = buildSprite(SRC.imgs, SRC.names, spriteOpts()); if (extra) S.note += ' · ' + extra.note;
    if (!o.quiet && typeof VIEWS === 'object' && VIEWS) { VIEWS.list = {}; VIEWS.cur = extra && extra.views && !extra.views.side ? Object.keys(extra.views)[0] : 'side'; }   // a new sprite starts a new character
    setSprite(S, autoRig(S), { mainHand: 'R' });
    if (imgs.length > 1) guessRoles(extra && extra.parts ? 0 : 1);
    if (typeof syncViewsUI === 'function') syncViewsUI();
    if (o.quiet) return true;
    if (typeof projectReset === 'function') projectReset(true);   // your own sprite is saved as a new project right away
    if (extra && extra.views) { const main = VIEWS.cur; for (const [dir, v] of Object.entries(extra.views)) if (dir !== main) await addView(dir, { name: file.name, imgs: v.imgs, names: v.names }); if (VIEWS.cur !== main) switchView(main); }
    const wide = S.body.w > S.body.h * 1.35, nv = extra && extra.views ? Object.keys(extra.views).length : 1;
    toast(nv > 1 ? `Loaded ${file.name}: ${nv} views from its tags. Check the joints in Rig mode.` : wide && BT.id === 'humanoid' ? `Loaded ${file.name}. It's wide: try Four-legged or Serpent under Body type.` : `Loaded ${file.name}${imgs.length > 1 ? ` with ${imgs.length} layers` : ''}. Check the joints in Rig mode.`, 4500);
    if (APP.mode === 'animate') setMode('rig');
    if (typeof puppeteerEvent === 'function') puppeteerEvent('import_complete', { kind: layered ? 'layered' : 'image' });
    return true;
  } catch (e) { toast(e.message || 'Could not load that image.'); return false; }
}
async function addLayers(files) {
  files = [...files].filter(okImage); if (!files.length) return;
  if (APP.isSample) { toast('Load your own base image first, then add layers to it.'); return; }
  try {
    const first = SRC.imgs.length;
    for (const f of files) { SRC.imgs.push(await loadImage(URL.createObjectURL(f))); SRC.names.push(f.name); }
    reprocess(true); guessRoles(first);
    const n = files.length; toast(`Added ${n} layer${n > 1 ? 's' : ''}. Set each one's role in the Sprite panel.`);
  } catch (e) { SRC.imgs.length = SRC.names.length = APP.S.layers.length; toast(e.message); }
}
/* rebuild from sources, keeping layer roles, joints (shifted by any crop change) and paint when the size is unchanged */
/* guess a new layer's role from its file name and where it sits */
function guessRoles(from) {
  const S = APP.S; let changed = false;
  for (let k = from; k < S.layers.length; k++) {
    const L = S.layers[k], n = L.name.toLowerCase(); let sx = 0, c = 0; for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { sx += i % S.w; c++; }
    const left = c && sx / c < (S.body.x0 + S.body.x1) / 2;
    const toks = n.split(/[^a-z]+/), tok = re => toks.some(t => re.test(t));
    const tagged = typeof partRoleFromName === 'function' ? partRoleFromName(L.name) : null;   // "Forearm L", "sword [prop Forearm R]"…
    if (tagged) { L.role = tagged; if (tagged.mode === 2 && !/shield/.test(n) && BT.hands && (tagged.bone === BI.farmL || tagged.bone === BI.farmR)) { APP.rig.mainHand = tagged.bone === BI.farmL ? 'L' : 'R'; syncRigUI(); } }
    else if (tok(/^(blink|blinking|closed|shut)$/) || (tok(/^(eyes?)$/) && tok(/^(closed|shut)$/))) { L.role = { mode: 5, bone: BI.head ?? 0, layer: 1, slot: 'eyes' }; }
    else if (tok(/^(mouth|shout|yell|open)$/) && !tok(/^hands?$/)) { L.role = { mode: 5, bone: BI.head ?? 0, layer: 1, slot: 'mouth' }; }
    else if (tok(/^hands?$/) && tok(/^open$/)) { L.role = { mode: 5, bone: (left ? BI.farmL : BI.farmR) ?? 0, layer: 1, slot: left ? 'handL' : 'handR' }; }
    else if (tok(/^(alt|alternate)$/)) { L.role = { mode: 5, bone: BI.torso ?? 0, layer: 1, slot: 'alt' }; }
    else
    if (tok(/^(hair|ponytail|braid|pigtail|tail|ear|antenna|antennae|tentacle|chain|feather|plume|whisker|mane|tassel)s?$/)) {
      const onHead = tok(/^(hair|ponytail|braid|pigtail|ear|antenna|antennae|feather|plume|whisker|mane)s?$/);
      L.role = { mode: 4, bone: onHead ? (BI.head ?? BI.neck ?? 0) : /tail/.test(n) ? (BI.pelvis ?? BI.tail1 ?? BI.tail ?? BI.body ?? 0) : (BI.torso ?? BI.body ?? 0), layer: /tail|ponytail|braid/.test(n) ? 2 : 0 };
    }
    else if (/cape|cloak|robe|scarf|skirt|cloth|banner|tabard|coat|ribbon/.test(n)) { L.role = { mode: 3, bone: BI.torso ?? BI.body ?? 0, layer: /tabard|skirt|banner/.test(n) ? 0 : /scarf|ribbon/.test(n) ? 1 : 2 }; if (/tabard|skirt/.test(n) && BI.pelvis != null) L.role.bone = BI.pelvis; }
    else if (/sword|shield|staff|axe|bow|spear|weapon|hammer|mace|gun|blade|dagger|wand|lance/.test(n)) { L.role = { mode: 2, bone: (left ? BI.farmL : BI.farmR) ?? 0, layer: 1 }; if (!/shield/.test(n) && BT.hands) { APP.rig.mainHand = left ? 'L' : 'R'; syncRigUI(); } }
    else continue;
    const P = newPaint(S); for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { P.mode[i] = L.role.mode; P.bone[i] = L.role.bone; P.layer[i] = L.role.layer; }
    APP.rig.paints[k] = P; changed = true;
  }
  if (changed) { composeSprite(S); detectGlow(S, S.glowHue); renderLayers(); buildPaintCanvas(); reskin(); }
}
function reprocess(keepRig) {
  if (!SRC.imgs.length) return;
  try {
    const old = APP.S, oldRig = APP.rig;
    const S = buildSprite(SRC.imgs, SRC.names, spriteOpts());
    S.layers.forEach((L, k) => { if (old.layers[k]) { L.role = { ...old.layers[k].role }; L.hidden = old.layers[k].hidden; } });
    composeSprite(S); analyseSprite(S, old.glowHue);
    if (APP.isSample) S.note = old.note;
    const dx = old.crop.x - S.crop.x, dy = old.crop.y - S.crop.y;
    const J = {}; for (const k of JOINTS) J[k] = [oldRig.J[k][0] + dx, oldRig.J[k][1] + dy];
    const samePaint = S.w === old.w && S.h === old.h && dx === 0 && dy === 0;
    setSprite(S, keepRig === false ? autoRig(S) : J, { mainHand: oldRig.mainHand, paints: samePaint ? oldRig.paints : null, face: samePaint ? oldRig.face : null, outfits: oldRig.outfits, recolors: oldRig.recolors, pixels: oldRig.pixels });
  } catch (e) { toast(e.message); }
}
function setSprite(S, J, keep = {}) {
  APP.S = S; APP.rig = { J, soft: SET.soft, stiff: SET.stiff, flutter: SET.flutter, mainHand: keep.mainHand || 'R' }; APP.defaultJ = cloneJ(J);
  if (typeof clearHistory === 'function') clearHistory();
  if (keep.paints && keep.paints.length) { initPaints(S, APP.rig); keep.paints.forEach((P, k) => { if (APP.rig.paints[k]) APP.rig.paints[k] = P; }); } else initPaints(S, APP.rig);
  initFace(S, APP.rig, keep.face); APP.rig.outfits = keep.outfits || []; APP.rig.recolors = keep.recolors || []; APP.recolor = -1; APP.rig.pixels = keep.pixels || {};
  U = S.body.h / GOLEM_BH; BODY_W = S.body.w; BODY_H = S.body.h;
  studio.ctl.cloth = null; play.ctl.cloth = null;
  rebuildMesh(); relayout(); updateMeta(); buildLegend(); updateGlowUI(); buildPaintCanvas(); renderLayers(); syncRigUI();
  studio.ctl.sim.reset(); play.ctl.sim.reset(); studio.dirty = true;
  if (typeof scheduleCharacterFrame === 'function') scheduleCharacterFrame();
  selectAnim(ANIM[SET.anim] || ANIM.idle, true);
  if (typeof syncOutfitUI === 'function') syncOutfitUI();
}
function changeBodyType(id) {
  if (!BODY[id] || id === BT.id) return; clearHistory();
  setBodyType(id); if (typeof rerigOtherViews === 'function') rerigOtherViews();
  for (const L of APP.S.layers) if (L.role.bone >= NB) L.role.bone = 0;
  APP.rig.J = autoRig(APP.S); APP.defaultJ = cloneJ(APP.rig.J); initPaints(APP.S, APP.rig);
  PAINT.memo = { 1: [0, 0], 2: [Math.min(NB - 1, BI.farmR ?? 1), 0], 3: [0, 0] }; PAINT.bone = PAINT.memo[PAINT.mode || 2][0];
  studio.ctl.cloth = null; play.ctl.cloth = null; APP.cache.clear();
  rebuildMesh(); buildLegend(); buildAnimButtons(); buildPlayKeys(); initPaintBones(); buildPaintCanvas(); renderLayers(); syncRigUI();
  selectAnim(ANIM[SET.anim] || ANIM.idle); if (APP.mode === 'play') setMode('play');
  toast(`${BT.name} skeleton placed from the sprite's shape. Drag joints to fine-tune.`);
}
function syncRigUI() {
  $('selBody').value = BT.id; $('fieldHand').hidden = !BT.hands; $('bMirror').hidden = !BT.mirror;
  $('segHand').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === (APP.rig.mainHand || 'R') ? 'true' : 'false'));
  const multi = APP.S.layers.length > 1; $('fieldTarget').hidden = !multi;
  if (multi) { $('selPaintTarget').innerHTML = `<option value="-1">Top visible layer</option>` + APP.S.layers.map((L, k) => `<option value="${k}">${esc(L.name)}</option>`).join(''); $('selPaintTarget').value = String(PAINT.target); }
  else PAINT.target = -1;
}
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function renderLayers() {
  const S = APP.S, box = $('layers'); const multi = S.layers.length > 1; box.hidden = !multi; $('layerHint').hidden = multi;
  if (!multi) { box.innerHTML = ''; return; }
  const boneOpts = sel => BONES.map((b, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${b.label}</option>`).join('');
  box.innerHTML = S.layers.map((L, k) => `<div class="lrow${L.hidden ? ' off' : ''}" data-k="${k}"><span class="ln" title="${esc(L.name)}">${k === 0 ? 'Base · ' : ''}${esc(L.name)}</span><span class="lbtns"><button class="x" data-act="vis" aria-pressed="${!L.hidden}" title="${L.hidden ? 'Show' : 'Hide'} this layer" aria-label="${L.hidden ? 'Show' : 'Hide'} layer">${L.hidden ? '◌' : '●'}</button>${k ? '<button class="x" data-act="rm" aria-label="Remove layer">✕</button>' : ''}</span>
    <div class="lsel"><select data-act="mode" aria-label="Role"><option value="0"${L.role.mode === 0 ? ' selected' : ''}>Body</option><option value="6"${L.role.part ? ' selected' : ''}>Rigid part</option><option value="2"${L.role.mode === 2 && !L.role.part ? ' selected' : ''}>Prop</option><option value="3"${L.role.mode === 3 ? ' selected' : ''}>Cloth</option><option value="4"${L.role.mode === 4 ? ' selected' : ''}>Jiggle</option>${k ? `<option value="5"${L.role.mode === 5 ? ' selected' : ''}>Swap art</option>` : ''}</select>
    <select data-act="bone" aria-label="Attach to"${L.role.mode ? '' : ' disabled'}>${boneOpts(L.role.bone)}</select>
    ${L.role.mode === 5 ? `<select data-act="slot" aria-label="Shows when">${SWAP_SLOTS.slice(1).map(([v, n]) => `<option value="${v}"${L.role.slot === v ? ' selected' : ''}>${n}</option>`).join('')}</select>` : `<select data-act="layer" aria-label="Draw order"${L.role.mode && !L.role.part ? '' : ' disabled'}><option value="0"${L.role.layer === 0 ? ' selected' : ''}>With bone</option><option value="1"${L.role.layer === 1 ? ' selected' : ''}>In front</option><option value="2"${L.role.layer === 2 ? ' selected' : ''}>Behind</option></select>`}</div></div>`).join('');
}
$('layers').addEventListener('change', e => {
  const row = e.target.closest('.lrow'); if (!row) return; const k = +row.dataset.k, L = APP.S.layers[k]; const act = e.target.dataset.act; pushHistory('layer role');
  if (act === 'mode' && e.target.value === '6') { L.role = { mode: 1, bone: L.role.mode ? L.role.bone : (BI.torso ?? BI.body ?? 0), layer: 0, part: true }; }   // a solid piece on one bone, stacked in layer order
  else if (act === 'mode') { delete L.role.part; L.role.mode = +e.target.value; if (L.role.mode && !L.role.bone) L.role.bone = L.role.mode === 2 ? (BI.farmR ?? 0) : L.role.mode === 4 ? (BI.head ?? 0) : (BI.torso ?? 0); if (L.role.mode === 3 && L.role.layer === 0) L.role.layer = 2; if (L.role.mode === 5) { L.role.slot = L.role.slot || 'eyes'; L.role.bone = BI.head ?? L.role.bone; L.role.layer = 1; } }
  if (act === 'slot') { L.role.slot = e.target.value; if (BI.head != null) L.role.bone = /hand/.test(L.role.slot) ? (L.role.slot === 'handL' ? BI.farmL : BI.farmR) : L.role.slot === 'alt' ? BI.torso : BI.head; }
  if (act === 'bone') L.role.bone = +e.target.value; if (act === 'layer') L.role.layer = +e.target.value;
  composeSprite(APP.S); detectGlow(APP.S, APP.S.glowHue);
  const P = newPaint(APP.S); if (L.role.mode) for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { P.mode[i] = L.role.mode; P.bone[i] = L.role.bone; P.layer[i] = L.role.layer; }
  APP.rig.paints[k] = P; renderLayers(); buildPaintCanvas(); reskin();
});
$('layers').addEventListener('click', e => {
  const v = e.target.closest('[data-act="vis"]'); if (v) { const L = APP.S.layers[+v.closest('.lrow').dataset.k]; pushHistory(L.hidden ? 'show layer' : 'hide layer'); L.hidden = !L.hidden; renderLayers(); APP.cache.clear(); studio.dirty = true; if (typeof syncOutfitUI === 'function') syncOutfitUI(); return; }
  const b = e.target.closest('[data-act="rm"]'); if (!b) return; const k = +b.closest('.lrow').dataset.k; SRC.imgs.splice(k, 1); SRC.names.splice(k, 1); APP.rig.paints.splice(k, 1); const roles = APP.S.layers.map(L => L.role); roles.splice(k, 1); APP.S.layers.splice(k, 1); reprocess(true); toast('Layer removed.'); });
function rebuildMesh() { APP.mesh = buildMesh(APP.S, APP.rig); APP.ver++; APP.cache.clear(); studio.dirty = true; studio.ctl.cloth = null; play.ctl.cloth = null; updatePartsInfo(); }
function updateMeta() {
  const S = APP.S;
  $('meta').textContent = `${S.name} · ${S.w}×${S.h} · ${S.colorCount} colours · ${S.opaque.toLocaleString()} px`;
  $('spriteInfo').textContent = `${S.note}. ${S.islands.length ? S.islands.length + ' floating bits will bob on their own.' : ''}`;
}
function relayout() {
  const r = stageEl.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; VIEW.dpr = dpr;
  const prev = APP.dims;
  const d = stageDims(APP.mode, { w: r.width * dpr, h: r.height * dpr }); APP.dims = d;
  BUF = makeBuf(d.W, d.H); spriteCanvas.width = d.W; spriteCanvas.height = d.H;
  APP.bgCanvas = buildBackdrop(SET.bg, d.W, d.H, d.ground);
  studio.ctl.place = { x: d.px, y: d.ground };
  if (APP.mode === 'play') {
    const B = APP.S.body; const keep = play.dummy && prev && prev.W ? play.ctl.place.x / prev.W : null;
    play.ctl.place = { x: keep != null ? clamp(keep * d.W, B.w * 0.45, d.W - B.w * 0.45) : d.px, y: d.ground };
    play.dummy = { art: play.dummy && play.dummy.U === U ? play.dummy.art : makeDummyArt(), U, x: Math.round(d.W * 0.78), ground: d.ground, ang: 0, angV: 0, flash: 0 };
    if (keep == null) play.ctl.sim.reset();
    if (typeof arenaReset === 'function') arenaReset();
  }
  stageEl.style.setProperty('--ar', `${d.Wmin}/${d.Hmin}`);
  VIEW.s = d.s; view.width = Math.max(1, Math.round(d.W * d.s)); view.height = Math.max(1, Math.round(d.H * d.s));
  view.style.width = view.width / dpr + 'px'; view.style.height = view.height / dpr + 'px';
  view.style.left = Math.round((r.width - view.width / dpr) / 2) + 'px'; view.style.top = Math.round((r.height - view.height / dpr) / 2) + 'px';
  if (typeof zoomAfterLayout === 'function') zoomAfterLayout(); else VIEW.base = VIEW.s;
  studio.dirty = true; drawTimeline();
}
let relayoutPending = false;
function sizeView() { if (!APP.S || relayoutPending) return; relayoutPending = true; requestAnimationFrame(() => { relayoutPending = false; relayout(); }); }
new ResizeObserver(sizeView).observe(stageEl);
