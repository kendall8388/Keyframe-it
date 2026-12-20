'use strict';
/* Mode tabs, animation buttons, inspector controls, rig file save/load. */
/* ================= modes & controls ================= */
function setMode(m) {
  if (typeof BOX_TOOL === 'object') { BOX_TOOL.armed = false; BOX_TOOL.drag = null; $('bDrawBox').setAttribute('aria-pressed', 'false'); }
  if (APP.mode === 'play' && m !== 'play' && typeof arenaLeave === 'function') arenaLeave();
  if (m !== 'play' && typeof COMBAT === 'object') {
    COMBAT.frames = []; COMBAT.replay = null;
    if (rivalFrame || $('opponent').value) {
      ++rivalLoad; rivalFrame?.remove(); rivalFrame = null;
      $('opponent').value = ''; ARENA.guest = null; ARENA.rival = null;
    }
  }
  APP.mode = m; SET.mode = m; saveSettings(); document.body.dataset.mode = m;
  document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === m ? 'true' : 'false'));
  $('panel-animate').hidden = m !== 'animate'; $('panel-rig').hidden = m !== 'rig'; $('panel-play').hidden = m !== 'play'; $('panel-edit').hidden = m !== 'edit';
  if (m === 'edit' && APP.S) { studio.playing = false; updatePlayIcon(); seek(studio.t); editorSync(); }
  stageEl.classList.toggle('rigging', m === 'rig');
  pickingGlow = false; hoverJoint = null;
  if (m !== 'edit' && typeof setPixOn === 'function' && PIXED.on) setPixOn(false);
  if (m === 'play') { play.keys = {}; play.queue = null; play.ctl.face = 1; play.ctl.prevPose = null; playStart('idle', 0); play.ctl.pose = null; }
  if (APP.S) relayout();
  if (m === 'play') { if (typeof zoomFit === 'function') zoomFit(); if (typeof puppeteerEvent === 'function') puppeteerEvent('play_test', { kind: typeof FLIP === 'object' && FLIP.on ? 'sheet' : 'rigged' }); stageEl.focus({ preventScroll: true }); }
  updateHud();
}
document.querySelectorAll('.modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));

function buildAnimButtons() {
  const box = $('anims'); box.innerHTML = '';
  for (const [g, ids] of GROUPS) {
    const h = document.createElement('div'); h.className = 'agroup'; h.textContent = g; box.appendChild(h);
    for (const id of ids) {
      const A = ANIM[id]; const b = document.createElement('button'); b.className = 'anim'; b.dataset.id = A.id; b.type = 'button';
      const key = A.key === 'Space' ? 'Spc' : A.key === 'Shift' ? '⇧' : A.key;
      const nv = A.base ? A.base.variants.length : 0;
      b.innerHTML = `<span class="kbd">${key}</span><span class="nm">${A.name}</span>${nv ? `<span class="vc" title="${nv} styles · now: ${esc(A.variantName)}"><svg viewBox="0 0 10 10"><path d="M1 1h3v3H1zM6 1h3v3H6zM1 6h3v3H1zM6 6h3v3H6z"/></svg>${nv}</span>` : ''}${A.loop ? '<span class="dur">loop</span>' : ''}`;
      b.onclick = () => { studio.next = null; selectAnim(A); };
      box.appendChild(b);
    }
  }
  $('animCount').textContent = `${ANIMS.length}`;
}
function buildLegend() { $('legend').innerHTML = BONES.map(b => `<span><i style="background:rgb(${b.col})"></i>${b.label}</span>`).join(''); }
function bindSlider(id, out, key, fmt, after) {
  const el = $(id); el.value = SET[key]; $(out).textContent = fmt(+el.value);
  el.addEventListener('input', () => { SET[key] = +el.value; $(out).textContent = fmt(SET[key]); saveSettings(); studio.dirty = true; after && after(); });
}
bindSlider('sSpeed', 'oSpeed', 'speed', v => v.toFixed(2) + '×', () => { updateHud(); updateExpInfo(); drawTimeline(); });
bindSlider('sInt', 'oInt', 'I', v => Math.round(v * 100) + '%', () => APP.cache.clear());
bindSlider('sGlow', 'oGlow', 'glow', v => Math.round(v * 100) + '%', () => APP.cache.clear());
bindSlider('sSoft', 'oSoft', 'soft', v => (v % 1 ? v.toFixed(1) : v) + ' px');
$('sSoft').addEventListener('change', () => { APP.rig.soft = SET.soft; reskin(); });
function bindCheck(id, key, after) { const el = $(id); el.checked = !!SET[key]; el.addEventListener('change', () => { SET[key] = el.checked; saveSettings(); studio.dirty = true; after && after(); }); }
bindCheck('cStep', 'stepped', () => { studio.acc = 1; });
bindCheck('cSmear', 'smear'); bindCheck('cFx', 'fx'); bindCheck('cBones', 'bones');
bindCheck('cWeights', 'weights'); bindCheck('cRigPreview', 'rigPreview', () => { hoverJoint = null; });
bindCheck('cExpFx', 'expFx'); bindCheck('cDummy', 'dummy');
bindSlider('sHit', 'oHit', 'hitStop', v => Math.round(v * 1000) + ' ms', () => { syncAnimOpts(); refreshAnims(); });
bindSlider('sOver', 'oOver', 'overshoot', v => Math.round(v * 100) + '%', () => syncAnimOpts());
bindSlider('sFollow', 'oFollow', 'follow', v => Math.round(v * 100) + '%');
bindCheck('cClean', 'clean');
function bindSeg(id, key, parse, after) {
  const seg = $(id);
  const sync = () => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', parse(b.dataset.v) === SET[key] ? 'true' : 'false'));
  seg.querySelectorAll('button').forEach(b => b.onclick = e => { e.preventDefault(); SET[key] = parse(b.dataset.v); sync(); saveSettings(); after && after(); });
  sync(); return sync;
}
const syncFaceSeg = bindSeg('segFace', 'face', v => +v, () => { studio.ctl.face = SET.face; studio.dirty = true; });
bindSeg('segWhich', 'which', v => v);
function bindSelect(id, key, parse, after) { const el = $(id); el.value = String(SET[key]); el.addEventListener('change', () => { SET[key] = parse(el.value); saveSettings(); after && after(); }); }
bindSelect('selBg', 'bg', v => v, () => { if (APP.S) { APP.bgCanvas = buildBackdrop(SET.bg, APP.dims.W, APP.dims.H, APP.dims.ground); studio.dirty = true; } });
bindSelect('selFps', 'fps', v => +v, () => { studio.acc = 1; updateHud(); updateExpInfo(); drawTimeline(); });
bindSelect('selScale', 'scale', v => +v);
bindSelect('selDirs', 'dirs', v => v);
bindSelect('selRot', 'rotsprite', v => v, () => { studio.dirty = true; APP.cache.clear(); });
bindSelect('selOutline', 'outline', v => v, () => { studio.dirty = true; APP.cache.clear(); });
bindSelect('selPx', 'px', v => v, () => { if (!APP.isSample) reprocess(); else toast('Pixel size applies to sprites you load.'); });
bindSelect('selBgKey', 'bgKey', v => v, () => { if (!APP.isSample) reprocess(); else toast('Background removal applies to sprites you load.'); });
bindSelect('selDetail', 'detail', v => v, () => { if (!APP.isSample) reprocess(); else toast('Detail applies to sprites you load.'); });
bindSelect('selColors', 'colors', v => v, () => { if (!APP.isSample) reprocess(); else toast('Colour reduction applies to sprites you load.'); });

$('bLoad').onclick = () => $('fImg').click();
$('bAddLayer').onclick = () => $('fLayer').click();
$('fLayer').onchange = e => { addLayers(e.target.files); e.target.value = ''; };
$('bFlip').onclick = () => { flipSprite(APP.S); const J = APP.rig.J; const w = APP.S.w; for (const k of JOINTS) J[k] = [w - J[k][0], J[k][1]]; if (BT.mirror) for (const [l, r] of BT.mirror) { const t = J[l]; J[l] = J[r]; J[r] = t; } APP.rig.paints.forEach(P => { for (const key of ['mode', 'bone', 'layer']) { const a = P[key], o = new Uint8Array(a.length); for (let y = 0; y < APP.S.h; y++) for (let x = 0; x < w; x++) o[y * w + (w - 1 - x)] = a[y * w + x]; P[key] = o; } }); buildPaintCanvas(); reskin(); toast('Image mirrored. Side-view creatures should face right.'); };
$('selBody').onchange = e => changeBodyType(e.target.value);
$('segHand').querySelectorAll('button').forEach(b => b.onclick = () => { pushHistory('weapon hand'); APP.rig.mainHand = b.dataset.v; syncRigUI(); APP.cache.clear(); studio.dirty = true; toast(`Attacks now swing the ${b.dataset.v === 'L' ? 'left' : 'right'}-side arm.`); });
$('fImg').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
$('bSample').onclick = () => loadSample().then(() => toast('Sample golem loaded.'));
$('bOrc').onclick = () => loadSampleNamed('orc');   // projects.js
$('bKnight').onclick = () => loadSampleNamed('knight');
['dragenter', 'dragover'].forEach(t => stageEl.addEventListener(t, e => { e.preventDefault(); $('drop').hidden = false; }));
['dragleave', 'drop'].forEach(t => stageEl.addEventListener(t, e => { e.preventDefault(); if (t === 'dragleave' && stageEl.contains(e.relatedTarget)) return; $('drop').hidden = true; }));
stageEl.addEventListener('drop', e => { const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });
document.addEventListener('paste', e => { const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/')); if (it) loadFile(it.getAsFile()); });

$('bAutoFit').onclick = () => { pushHistory('auto-fit'); APP.rig.J = autoRig(APP.S); reskin(); toast('Joints placed from body proportions.'); };
$('bResetRig').onclick = () => { pushHistory('reset rig'); APP.rig.J = cloneJ(APP.defaultJ); reskin(); };
$('bMirror').onclick = () => {
  const J = APP.rig.J; if (!BT.mirror) return; pushHistory('mirror joints'); const cx = (J[BT.chest[0]][0] + J[BT.chest[1]][0]) / 2;
  for (const [l, r] of BT.mirror) J[r] = [2 * cx - J[l][0], J[l][1]];
  reskin(); toast('Right side mirrored from the left.');
};
$('bPickGlow').onclick = () => { pickingGlow = !pickingGlow; $('bPickGlow').textContent = pickingGlow ? 'Click the sprite…' : 'Pick glow colour'; if (pickingGlow && SET.rigPreview) { SET.rigPreview = false; $('cRigPreview').checked = false; } studio.dirty = true; updateHud(); };
$('bAutoGlow').onclick = () => { detectGlow(APP.S, null); afterGlowChange(); toast(APP.S.glowCount ? `Found ${APP.S.glowCount} glow pixels.` : 'No strong accent colour found.'); };
$('bNoGlow').onclick = () => { detectGlow(APP.S, null, true); afterGlowChange(); };
$('bSaveRig').onclick = () => {
  const J = {}; for (const k of JOINTS) J[k] = [+APP.rig.J[k][0].toFixed(2), +APP.rig.J[k][1].toFixed(2)];
  const data = JSON.stringify({ app: 'Sprite Puppeteer', version: 4, bodyType: BT.id, mainHand: APP.rig.mainHand, sprite: { name: APP.S.name, w: APP.S.w, h: APP.S.h }, softness: APP.rig.soft, glowHue: APP.S.glowHue, cloth: { stiffness: APP.rig.stiff, flutter: APP.rig.flutter }, joints: J,
    layers: APP.S.layers.map((L, k) => ({ name: L.name, role: L.role, hidden: !!L.hidden, parts: rleEncode(APP.rig.paints[k]) })),
    face: APP.rig.face ? { eyes: rleMask(APP.rig.face.eyes), mouth: rleMask(APP.rig.face.mouth) } : null, outfits: APP.rig.outfits, recolors: APP.rig.recolors, view: VIEWS.cur, partsEncoding: PARTS_ENC, bones: BONES.map(b => b.id),
    styles: Object.fromEntries(ANIMS.filter(A => A.base).map(A => [A.id, A.variant])),
    moves: customFor(BT.id), touchUps: Object.fromEntries(Object.entries(TOUCH).filter(([k]) => k.startsWith(BT.id + '.'))), pixels: APP.rig.pixels || {} });
  offerFile(`${APP.baseName}-rig.json`, new Blob([data], { type: 'application/json' }));
};
$('bLoadRig').onclick = () => $('fRig').click();
$('fRig').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (o.kind === 'project' && o.views && typeof openProjectFile === 'function') { await openProjectFile(o); return; }   // a whole project, not just a rig
    if (!o.joints) throw new Error('No joints in that file.');
    if (o.bodyType && BODY[o.bodyType] && o.bodyType !== BT.id) { setBodyType(o.bodyType); buildLegend(); buildAnimButtons(); buildPlayKeys(); initPaintBones(); }
    for (const k of JOINTS) if (!Array.isArray(o.joints[k])) throw new Error(`Missing joint “${k}”.`);
    APP.rig.J = cloneJ(o.joints); APP.rig.mainHand = o.mainHand || 'R';
    if (o.softness) { APP.rig.soft = SET.soft = o.softness; $('sSoft').value = o.softness; $('oSoft').textContent = o.softness + ' px'; }
    if (o.glowHue != null) detectGlow(APP.S, o.glowHue);
    const sameSize = o.sprite && o.sprite.w === APP.S.w && o.sprite.h === APP.S.h;
    const layers = o.layers || (o.parts ? [{ parts: o.parts.data }] : []);
    if (sameSize && o.face && o.face.eyes) APP.rig.face = { eyes: unrleMask(o.face.eyes, APP.S.w * APP.S.h), mouth: unrleMask(o.face.mouth || [], APP.S.w * APP.S.h) };
    if (Array.isArray(o.outfits)) APP.rig.outfits = o.outfits; if (Array.isArray(o.recolors)) { APP.rig.recolors = o.recolors; APP.recolor = -1; }
    layers.forEach((Lo, k) => { const L = APP.S.layers[k]; if (L && typeof Lo.hidden === 'boolean') L.hidden = Lo.hidden; });
    if (sameSize) layers.forEach((Lo, k) => { const L = APP.S.layers[k]; if (!L) return; if (Lo.role) L.role = { ...Lo.role }; if (Array.isArray(Lo.parts)) APP.rig.paints[k] = rleDecode(Lo.parts, APP.S, o.partsEncoding); });
    composeSprite(APP.S); detectGlow(APP.S, APP.S.glowHue); updateGlowUI();
    if (o.cloth) { for (const [k, id, key] of [['stiffness', 'sStiff', 'stiff'], ['flutter', 'sFlutter', 'flutter']]) if (typeof o.cloth[k] === 'number') { SET[key] = APP.rig[key] = o.cloth[k]; $(id).value = o.cloth[k]; $(id).dispatchEvent(new Event('input')); } }
    if (Array.isArray(o.moves)) { for (const m of o.moves) { if (!m || !Array.isArray(m.keys) || !m.id) continue; const i = CUSTOM.list.findIndex(c => c.id === m.id && c.type === m.type); if (i >= 0) CUSTOM.list[i] = m; else { if (CUSTOM.list.some(c => c.id === m.id)) m.id = newCustomId(); CUSTOM.list.push(m); } } }
    if (o.touchUps && typeof o.touchUps === 'object') Object.assign(TOUCH, o.touchUps);
    if (o.pixels && typeof o.pixels === 'object') APP.rig.pixels = o.pixels;
    if (o.moves || o.touchUps) { saveCustomLocal(); useAnims(BT.id); buildAnimButtons(); buildPlayKeys(); }
    if (o.styles && typeof o.styles === 'object') { for (const [id, v] of Object.entries(o.styles)) if (typeof v === 'string') VSEL[vkey(id)] = v; useAnims(BT.id); saveSettings(); buildAnimButtons(); buildPlayKeys(); }
    renderLayers(); buildPaintCanvas(); syncRigUI(); reskin(); selectAnim(ANIM[SET.anim] || ANIM.idle); syncOutfitUI();
    toast(sameSize ? 'Rig loaded.' : 'Joints loaded. Parts were skipped because the rig was made for a different sprite size.');
  } catch (err) { toast('Could not read that rig: ' + err.message); }
};
