'use strict';
/* Projects. Each character (every view, its rig and paint, your moves, styles, outfits and fixes) saves
   itself in this browser as you work, and can be written to or read from a project file (.puppet.json).
   The library lives in IndexedDB; if the browser blocks storage, project files still work. */

const IDB = (() => {
  let dbP = null;
  const open = () => dbP || (dbP = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('sprite-puppeteer', 1);
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' }); if (!db.objectStoreNames.contains('list')) db.createObjectStore('list', { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error || new Error('Storage is blocked.'));
    } catch (e) { rej(e); }
  }));
  const run = async (stores, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction(stores, mode); const out = fn(...[].concat(stores).map(s => t.objectStore(s))); t.oncomplete = () => res(out && 'result' in out ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage write was cancelled.')); });
  };
  return {
    get: id => run('projects', 'readonly', s => s.get(id)),
    list: () => run('list', 'readonly', s => s.getAll()),
    put: (rec, entry) => run(['projects', 'list'], 'readwrite', (p, l) => { p.put(rec); l.put(entry); }),
    del: id => run(['projects', 'list'], 'readwrite', (p, l) => { p.delete(id); l.delete(id); })
  };
})();
const PROJ = { id: null, name: '', sig: null, dirty: false, saving: false, savedAt: 0, ok: true, busy: false };
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { if (window.sparringOnly) return; try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } };
const niceName = t => { const s = String(t || 'Character').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(); return (s[0] || 'C').toUpperCase() + s.slice(1, 40); };
const newProjectId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- to and from a plain record ---------- */
function imgURL(img) {
  if (img._url) return img._url;
  if (img.src && /^data:image\/png/.test(img.src)) return img._url = img.src;
  const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height; c.getContext('2d').drawImage(img, 0, 0);
  return img._url = c.toDataURL('image/png');
}
function rigRecord(S, rig) {
  const J = {}; for (const k of Object.keys(rig.J)) J[k] = [+rig.J[k][0].toFixed(2), +rig.J[k][1].toFixed(2)];
  return { joints: J, mainHand: rig.mainHand, softness: rig.soft, cloth: { stiffness: rig.stiff, flutter: rig.flutter }, glowHue: S.glowHue, sprite: { w: S.w, h: S.h }, partsEncoding: PARTS_ENC,
    layers: S.layers.map((L, k) => ({ name: L.name, role: L.role, hidden: !!L.hidden, parts: rleEncode(rig.paints[k]) })),
    face: rig.face ? { eyes: rleMask(rig.face.eyes), mouth: rleMask(rig.face.mouth) } : null, pixels: rig.pixels || {} };
}
function projectRecord() {
  if (typeof FLIP === 'object' && FLIP.on) return flipRecord();
  stashView();
  const views = {};
  for (const [d, v] of Object.entries(VIEWS.list)) views[d] = { images: v.imgs.map(imgURL), names: v.names.slice(), native: !!v.native, isSample: !!v.isSample, baseName: v.baseName, rig: rigRecord(v.S, v.rig) };
  return { app: 'Sprite Puppeteer', kind: 'project', version: 1, name: PROJ.name || niceName(APP.baseName), body: BT.id, cur: VIEWS.cur,
    settings: { px: SET.px, bgKey: SET.bgKey, colors: SET.colors, detail: SET.detail }, views,
    styles: { ...VSEL }, moves: customFor(BT.id), touchUps: Object.fromEntries(Object.entries(TOUCH).filter(([k]) => k.startsWith(BT.id + '.'))),
    frameEdits: APP.frameEdits || {}, outfits: APP.rig.outfits || [], recolors: APP.rig.recolors || [], recolor: APP.recolor };
}
/* a cheap fingerprint: the record without the image data itself */
const recordSig = rec => JSON.stringify({ ...rec, name: 0 }, (k, v) => k === 'images' ? v.map(u => u.length + ':' + u.slice(-24)) : v);
/* apply a saved rig to the sprite that is loaded now */
function applyRigRecord(o) {
  const S = APP.S, rig = APP.rig;
  rig.J = cloneJ(o.joints); rig.mainHand = o.mainHand || 'R';
  if (o.softness) rig.soft = o.softness; if (o.cloth) { if (typeof o.cloth.stiffness === 'number') rig.stiff = o.cloth.stiffness; if (typeof o.cloth.flutter === 'number') rig.flutter = o.cloth.flutter; }
  const same = o.sprite && o.sprite.w === S.w && o.sprite.h === S.h;
  (o.layers || []).forEach((Lo, k) => { const L = S.layers[k]; if (!L) return; L.hidden = !!Lo.hidden; if (same && Lo.role) L.role = { ...Lo.role }; if (same && Array.isArray(Lo.parts)) rig.paints[k] = rleDecode(Lo.parts, S, o.partsEncoding); });
  if (same && o.face && o.face.eyes) rig.face = { eyes: unrleMask(o.face.eyes, S.w * S.h), mouth: unrleMask(o.face.mouth || [], S.w * S.h) };
  rig.pixels = o.pixels || {};
  composeSprite(S); detectGlow(S, o.glowHue ?? S.glowHue); rebuildMesh();
  return same;
}
/* the stage and panels after a project is loaded */
function refreshAfterProject() {
  SET.soft = APP.rig.soft; SET.stiff = APP.rig.stiff; SET.flutter = APP.rig.flutter;
  for (const [id, key, fmt] of [['sSoft', 'soft', v => v + ' px'], ['sStiff', 'stiff'], ['sFlutter', 'flutter']]) { const el = $(id); if (el) { el.value = SET[key]; if (fmt) { const o = $('o' + id.slice(1)); if (o) o.textContent = fmt(SET[key]); } } }
  for (const [id, key] of [['selPx', 'px'], ['selBgKey', 'bgKey'], ['selColors', 'colors'], ['selDetail', 'detail']]) if ($(id)) $(id).value = String(SET[key]);
  APP.ver++; APP.cache.clear(); studio.ctl.cloth = null; play.ctl.cloth = null;
  relayout(); updateMeta(); buildLegend(); updateGlowUI(); initPaintBones(); buildPaintCanvas(); renderLayers(); syncRigUI(); clearHistory();
  useAnims(BT.id); buildAnimButtons(); buildPlayKeys(); refreshAnims(ANIM[SET.anim] ? SET.anim : 'idle');
  syncViewsUI(); syncOutfitUI(); $('selBody').value = BT.id; if (APP.mode === 'play') setMode('play');
}
async function openProjectRecord(p) {
  if (p && p.flip && Array.isArray(p.paths)) { PROJ.busy = true; try { await openFlipRecord(p); } finally { PROJ.busy = false; } return; }
  if (!p || !p.views || !Object.keys(p.views).length) throw new Error('That project has no sprites in it.');
  PROJ.busy = true;
  try {
    if (typeof flipOff === 'function') flipOff();
    APP.frameEdits = p.frameEdits || {};
    if (p.body && BODY[p.body] && p.body !== BT.id) setBodyType(p.body);
    for (const k of ['px', 'bgKey', 'colors', 'detail']) if (p.settings && p.settings[k] != null) SET[k] = p.settings[k];
    VIEWS.list = {};
    for (const [dir, v] of Object.entries(p.views)) {
      const imgs = await Promise.all(v.images.map(u => loadImage(u)));
      imgs.forEach((im, k) => im._url = v.images[k]);
      SRC.imgs = imgs; SRC.names = v.names.slice(); SRC.native = !!v.native; APP.isSample = !!v.isSample; APP.baseName = v.baseName || 'sprite';
      const S = buildSprite(imgs, SRC.names, spriteOpts()); if (APP.isSample) S.note = 'Sample golem: a 2048×2560 upscale brought back to its 256×320 native grid (8 px cells)';
      VIEWS.cur = dir; setSprite(S, cloneJ(v.rig.joints), { mainHand: v.rig.mainHand });
      applyRigRecord(v.rig); stashView();
    }
    const cur = p.views[p.cur] ? p.cur : Object.keys(p.views)[0];
    if (VIEWS.cur !== cur) { applyViewState(VIEWS.list[cur]); VIEWS.cur = cur; }
    APP.rig.outfits = p.outfits || []; APP.rig.recolors = p.recolors || [];
    stashView(); APP.recolor = typeof p.recolor === 'number' && p.recolor < APP.rig.recolors.length ? p.recolor : -1;
    if (p.styles && typeof p.styles === 'object') { for (const k of Object.keys(VSEL)) if (k.startsWith(BT.id + '.')) delete VSEL[k]; Object.assign(VSEL, p.styles); saveSettings(); }
    if (Array.isArray(p.moves)) { CUSTOM.list = CUSTOM.list.filter(c => c.type !== BT.id).concat(p.moves.filter(m => m && m.id && Array.isArray(m.keys))); }
    for (const k of Object.keys(TOUCH)) if (k.startsWith(BT.id + '.')) delete TOUCH[k];
    if (p.touchUps && typeof p.touchUps === 'object') Object.assign(TOUCH, p.touchUps);
    saveCustomLocal(); saveSettings();
    refreshAfterProject();
  } finally { PROJ.busy = false; }
}

/* ---------- saving ---------- */
function projectThumb() {
  try {
    const d = stageDims('animate'), buf = makeBuf(d.W, d.H), ctl = makeCtl(77); ctl.anim = ANIM.idle || ANIMS[0]; ctl.place = { x: d.px, y: d.ground }; ctl.te = 0;
    ctl.pose = evalPose(ctl, 0, 1, true); renderScene(buf, ctl, { I: 1, glow: 1, fx: false, smear: false, shadow: false });
    const b = unionBox([{ W: d.W, H: d.H, frames: [{ rgba: buf.u8 }] }], 2), c = document.createElement('canvas'), N = 96; c.width = N; c.height = N;
    const x = c.getContext('2d'); const s = Math.min(N / b.w, N / b.h); x.imageSmoothingEnabled = s < 1;
    x.drawImage(cropScaled(buf.u8, d.W, b, 1), (N - b.w * s) / 2, (N - b.h * s) / 2, b.w * s, b.h * s); return c.toDataURL('image/png');
  } catch (e) { return ''; }
}
async function saveProjectNow(force) {
  if (window.sparringOnly || !APP.S || PROJ.busy || EXPORT_JOB) return false;
  if (PROJ.saving) { await PROJ.pending; return saveProjectNow(force); }
  const rec = projectRecord(), sig = recordSig(rec);
  if (!force && sig === PROJ.sig) { PROJ.dirty = false; PROJ.ok = true; syncProjectChip(); return true; }
  const revision = PROJ.revision || 0;
  PROJ.saving = true; syncProjectChip();
  PROJ.pending = (async () => {
    try {
      if (!PROJ.id) { PROJ.id = newProjectId(); PROJ.name = PROJ.name || niceName(APP.baseName); rec.name = PROJ.name; }
      rec.id = PROJ.id; rec.updated = Date.now();
      const entry = { id: rec.id, name: rec.name, updated: rec.updated, thumb: projectThumb(), views: Object.keys(rec.views || {}).length, body: rec.body, sheets: rec.flip ? Object.keys(rec.flip.sets).length : 0 };
      await IDB.put(rec, entry); PROJ.sig = sig; PROJ.savedAt = rec.updated; PROJ.ok = true;
      PROJ.dirty = (PROJ.revision || 0) !== revision; lsSet('sp-last-project', PROJ.id); return true;
    } catch (_) { PROJ.ok = false; PROJ.dirty = true; PROJ.retryAt = Date.now() + 15000; return false; }
    finally { PROJ.saving = false; PROJ.pending = null; syncProjectChip(); }
  })();
  return PROJ.pending;
}
function projectReset(saveSoon) {
  Object.assign(PROJ, { id: null, name: '', savedAt: 0, ok: true, retryAt: 0, revision: 0, sig: saveSoon ? null : (APP.S ? recordSig(projectRecord()) : null), dirty: !!saveSoon });
  syncProjectChip();
}
const markDirty = () => { if (PROJ.busy || EXPORT_JOB) return; PROJ.dirty = true; PROJ.revision = (PROJ.revision || 0) + 1; syncProjectChip(); };
['pointerup', 'change', 'keyup'].forEach(t => document.addEventListener(t, markDirty, true));
setInterval(() => { if (!PROJ.dirty || PROJ.saving || PROJ.busy || EXPORT_JOB || Date.now() < (PROJ.retryAt || 0) || APP.mode === 'play' || (typeof EDIT !== 'undefined' && EDIT.drag) || (typeof PIXED !== 'undefined' && PIXED.down)) return; saveProjectNow(false); }, 2000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && PROJ.dirty) saveProjectNow(false); });
window.addEventListener('beforeunload', event => {
  if (window.sparringOnly || !APP.S) return;
  let unsaved = PROJ.saving;
  try { unsaved = unsaved || recordSig(projectRecord()) !== PROJ.sig; } catch (_) { unsaved = PROJ.dirty; }
  if (unsaved) { event.preventDefault(); event.returnValue = ''; }
});
let replaceDecision = null;
async function beforeProjectReplace() {
  if (!APP.S) return true;
  if (PROJ.busy || EXPORT_JOB || FLIP.busy) { toast('Please finish the current operation first.'); return false; }
  if (await saveProjectNow(false)) return true;
  if (PROJ.ok && !PROJ.dirty) return true;
  if (replaceDecision) return false;
  $('unsavedNote').textContent = '';
  $('dlgUnsaved').showModal();
  return new Promise(resolve => { replaceDecision = resolve; });
}
function finishReplace(allow) { const resolve = replaceDecision; replaceDecision = null; $('dlgUnsaved').close(); if (resolve) resolve(allow); }
$('bUnsavedStay').onclick = () => finishReplace(false);
$('bUnsavedDiscard').onclick = () => finishReplace(true);
$('dlgUnsaved').addEventListener('cancel', event => { event.preventDefault(); finishReplace(false); });
$('bUnsavedBackup').onclick = async () => { try { await $('bProjSaveFile').onclick(); $('unsavedNote').textContent = 'Check that your .puppet.json backup downloaded. Stay here, or explicitly discard the browser changes to continue.'; } catch (error) { $('unsavedNote').textContent = 'Backup failed: ' + (error.message || 'Please try again.'); } };

/* ---------- the Projects dialog ---------- */
function ago(ts) { const s = (Date.now() - ts) / 1000; return s < 50 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(ts).toLocaleDateString(); }
function syncProjectChip() {
  const button = $('bProjects'); if (!button) return;
  button.title = PROJ.id ? PROJ.name : 'Projects'; $('projName').textContent = PROJ.id ? PROJ.name : 'Projects';
  const state = PROJ.saving ? 'saving' : !PROJ.ok ? 'error' : PROJ.dirty ? 'pending' : PROJ.savedAt ? 'saved' : 'sample';
  const status = $('saveStatus'); status.dataset.state = state;
  status.textContent = { saving: 'Saving…', error: 'Couldn’t save in this browser — save a backup', pending: 'Changes waiting to save', saved: 'Saved in this browser', sample: 'Sample · changes save in this browser' }[state];
  $('bRetrySave').hidden = state !== 'error';
}
async function renderProjectList() {
  const box = $('projList'); let list = [];
  try { list = (await IDB.list()).sort((a, b) => b.updated - a.updated); $('projNote').textContent = 'Characters save themselves in this browser as you work. Project files move them to another browser or computer.'; }
  catch (e) { $('projNote').textContent = 'This browser is blocking storage, so nothing is saved automatically here. Use Save project file to keep your work.'; }
  box.innerHTML = list.map(p => `<div class="pcard${p.id === PROJ.id ? ' cur' : ''}" data-id="${p.id}">
      <img alt="" src="${p.thumb || ''}"><div class="pinfo"><input type="text" value="${esc(p.name)}" maxlength="40" aria-label="Project name" data-act="name"><small>${p.id === PROJ.id ? 'Open now · ' : ''}${p.sheets ? `Sprite sheets · ${p.sheets} camera set${p.sheets > 1 ? 's' : ''}` : `${p.views} view${p.views > 1 ? 's' : ''} · ${esc((BODY[p.body] || {}).name || p.body)}`} · ${ago(p.updated)}</small></div>
      <div class="pbtns">${p.id === PROJ.id ? '' : '<button class="btn" data-act="open">Open</button>'}<button class="btn" data-act="dup">Duplicate</button><button class="btn danger" data-act="del">Delete</button></div></div>`).join('')
    || '<p class="hint">No saved characters yet. Load your own sprite, or change one of the samples, and it will appear here.</p>';
}
async function openProjectById(id) {
  if (!(await beforeProjectReplace())) return;
  const p = await IDB.get(id); if (!p) { toast('That project is gone.'); return; }
  await openProjectRecord(p); PROJ.id = p.id; PROJ.name = p.name; PROJ.sig = recordSig(projectRecord()); PROJ.savedAt = p.updated; PROJ.ok = true; PROJ.dirty = false; PROJ.retryAt = 0; lsSet('sp-last-project', p.id); syncProjectChip();
  toast(`Opened ${p.name}.`);
}
$('bProjects').onclick = async () => { if (PROJ.dirty) { PROJ.dirty = false; await saveProjectNow(false); } await renderProjectList(); $('dlgProj').showModal(); };
$('bProjClose').onclick = () => $('dlgProj').close();
$('dlgProj').addEventListener('click', e => { if (e.target === $('dlgProj')) $('dlgProj').close(); });
$('projList').addEventListener('change', async e => {
  const inp = e.target.closest('[data-act="name"]'); if (!inp) return; const id = inp.closest('[data-id]').dataset.id, name = inp.value.trim() || 'Character';
  try { const p = await IDB.get(id); if (!p) return; p.name = name; const l = (await IDB.list()).find(x => x.id === id); await IDB.put(p, { ...l, name }); if (id === PROJ.id) { PROJ.name = name; syncProjectChip(); } } catch (err) { toast('Could not rename: storage is blocked.'); }
});
$('projList').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return; const id = b.closest('[data-id]').dataset.id, act = b.dataset.act;
  try {
    if (act === 'open') { $('dlgProj').close(); await openProjectById(id); }
    else if (act === 'dup') { const p = await IDB.get(id); const l = (await IDB.list()).find(x => x.id === id); const nid = newProjectId(), name = `${p.name} copy`; await IDB.put({ ...p, id: nid, name, updated: Date.now() }, { ...l, id: nid, name, updated: Date.now() }); renderProjectList(); }
    else if (act === 'del') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete'; }, 3500); return; }
      await IDB.del(id); if (id === PROJ.id) { PROJ.id = null; PROJ.sig = recordSig(projectRecord()); lsSet('sp-last-project', null); syncProjectChip(); } renderProjectList();
    }
  } catch (err) { toast('Storage error: ' + (err.message || err)); }
});
$('bProjNew').onclick = () => { $('dlgProj').close(); $('fImg').click(); };
$('bProjSample').onclick = async () => { $('dlgProj').close(); if (await loadSample()) toast('Sample golem loaded as a new character.'); };
$('bProjSaveFile').onclick = async () => {
  const rec = projectRecord(); rec.name = PROJ.name || niceName(APP.baseName);
  await offerFile(`${slugId(rec.name).replace(/_/g, '-')}.puppet.json`, new Blob([JSON.stringify(rec)], { type: 'application/json' }), rec.flip ? 'sprite-sheet character' : `${Object.keys(rec.views).length} view${Object.keys(rec.views).length > 1 ? 's' : ''}`);
  const n = $('expNote').textContent; toast(n.length < 120 ? n : 'Project file saved.');
};
$('bProjOpenFile').onclick = () => $('fProj').click();
async function openProjectFile(o) {
  if (!(await beforeProjectReplace())) return;
  await openProjectRecord(o); PROJ.id = null; PROJ.name = o.name || niceName(APP.baseName); PROJ.sig = null; PROJ.dirty = true; await saveProjectNow(true);
  toast(`Opened ${PROJ.name} from its project file.`);
}
$('fProj').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('dlgProj').close();
  try { const o = JSON.parse(await f.text()); if (o.kind !== 'project' || (!o.views && !o.flip)) throw new Error('That is not a Sprite Puppeteer project file.'); await openProjectFile(o); }
  catch (err) { toast('Could not open that project: ' + err.message); }
};
/* Sample characters that ship with the tool, as project records in js/data/<name>.js. The data is only
   read when you ask for it: from the page itself in the one-file build, otherwise by adding its script. */
const SAMPLE_INFO = { orc: { name: 'Orc', blurb: 'sprite sheets rendered in Blender: side, isometric and top-down views', view: { set: 'iso8', dir: 'S' },
  looks: ['pixel', 'hd'], lookParts: { hd: ['side', 'iso8', 'topdown8', 'topdown4'] } },
  knight: { name: 'Knight', blurb: 'sword and shield, rendered in Blender: 14 isometric moves plus side and top-down views', view: { set: 'iso8', dir: 'S' },
  looks: ['pixel', 'hd'], lookParts: { hd: ['side', 'iso8', 'topdown8', 'topdown4'] } } };   // looks[0] is in the record itself
function sampleData(name) {
  const S = window.SAMPLE_DATA || (window.SAMPLE_DATA = {}); if (S[name]) return Promise.resolve(S[name]);
  const inline = document.getElementById(`sample-${name}`);   // the one-file build keeps it as JSON in the page
  if (inline) return Promise.resolve(S[name] = JSON.parse(inline.textContent));
  const tryLoad = src => new Promise((res, rej) => { const el = document.createElement('script'); const timer = setTimeout(() => { el.remove(); rej(new Error('Loading timed out; try again.')); }, 30000); el.src = src; el.onload = () => { clearTimeout(timer); S[name] ? res(S[name]) : rej(new Error('empty')); }; el.onerror = () => { clearTimeout(timer); el.remove(); rej(new Error('missing')); }; document.head.appendChild(el); });
  return tryLoad(`js/data/${name}.js`).catch(() => tryLoad(`../js/data/${name}.js`));
}
/* open a sample as a new, unsaved character (it saves itself once you change something), like the golem */
async function loadSampleNamed(name) {
  const info = SAMPLE_INFO[name] || { name: niceName(name), blurb: '' };
  if (!(await beforeProjectReplace())) return false;
  toast(`Opening the sample ${info.name.toLowerCase()}…`, 8000);
  let rec; try { rec = await sampleData(name); } catch (e) { toast(`The sample ${info.name.toLowerCase()} is missing: js/data/${name}.js should sit next to the other scripts.`, 6000); return false; }
  if (info.view && rec.flip && rec.flip.sets && rec.flip.sets[info.view.set]) rec = { ...rec, flip: { ...rec.flip, ...info.view } };   // the camera and direction it opens in
  try { await openProjectRecord(rec); } catch (e) { toast(`Couldn't open the sample ${info.name.toLowerCase()}: ${e.message || e}`, 6000); return false; }
  projectReset(false); if (typeof puppeteerEvent === 'function') puppeteerEvent('sample_open', { sample: name }); toast(`Sample ${info.name.toLowerCase()} loaded${info.blurb ? ': ' + info.blurb : ''}.`, 4200);
  return true;
}
/* A sample's other looks live in their own data files, js/data/<name>-<look>[-<part>].js (the orc's HD look is one
   file per camera set, about 25 MB in all), and load the first time someone picks them. The sample's own look comes
   from its record, so a saved copy kept in another look can switch back. Adds the look to every move of FLIP. */
async function loadSampleLook(style, camera = FLIP.set) {
  const name = FLIP.name, sets = FLIP.sets, files = FLIP.files;
  const info = SAMPLE_INFO[FLIP.name]; if (!info || !(info.looks || []).includes(style)) return false;
  let srcs;
  if (style === info.looks[0]) {
    const r = await sampleData(FLIP.name);
    srcs = [{ paths: r.paths, images: r.images, looks: Object.fromEntries(Object.entries(r.flip.sets).map(([sid, s]) => [sid, Object.fromEntries(Object.entries(s.anims).filter(([, a]) => a.looks[style]).map(([aid, a]) => [aid, a.looks[style]]))])) }];
  } else {
    const available = (info.lookParts && info.lookParts[style]) || [''];
    const parts = available.includes(camera) ? [camera] : available.includes('') ? [''] : [];
    if (!parts.length) return false;
    srcs = await Promise.all(parts.map(pt => sampleData(`${FLIP.name}-${style}${pt ? '-' + pt : ''}`)));
  }
  if (name !== FLIP.name || sets !== FLIP.sets || files !== FLIP.files) throw new DOMException('Character changed during loading.', 'AbortError');
  for (const src of srcs) {
    for (const [sid, anims] of Object.entries(src.looks)) { const s = FLIP.sets[sid]; if (s) for (const [aid, L] of Object.entries(anims)) if (s.anims[aid]) s.anims[aid].looks[style] = L; }
    src.paths.forEach((p, k) => { if (!FLIP.files.has(p)) FLIP.files.set(p, dataBlob(src.images[k])); });
  }
  return true;
}
$('bProjOrc').onclick = async () => { $('dlgProj').close(); await loadSampleNamed('orc'); };
$('bProjKnight').onclick = async () => { $('dlgProj').close(); await loadSampleNamed('knight'); };
/* reopen the last character on start-up; false when there is none */
async function restoreLastProject() {
  const id = lsGet('sp-last-project'); if (!id) return false;
  try { const p = await IDB.get(id); if (!p) return false; await openProjectRecord(p); PROJ.id = p.id; PROJ.name = p.name; PROJ.sig = recordSig(projectRecord()); PROJ.savedAt = p.updated; syncProjectChip(); return true; }
  catch (e) { console.warn('Could not restore the last project', e); return false; }
}
