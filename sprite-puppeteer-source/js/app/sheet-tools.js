'use strict';
/* Source-frame edits are portable project data, shared by preview, Play and exports. */
const BOX_TOOL = { armed: false, drag: null, frame: -1, anim: null };
const originalFrameBoxes = frameBoxes;
frameBoxes = function (ctl, A, te) {
  const out = originalFrameBoxes(ctl, A, te), data = frameEdit(A, frameAt(A, te), A.flip ? flipWant(ctl) : undefined);
  if (ctl === studio.ctl && BOX_TOOL.drag?.box) { const kind = $('boxKind').value, b = BOX_TOOL.drag.box, box = [ctl.place.x + b[0], ctl.place.y + b[1], b[2], b[3]]; if (kind === 'hurt') out.hurt = box; else out.hit = [{ box, type: 'impact', ev: 0 }]; return out; }
  if (!data) return out;
  const [dx,dy] = data.shift || [0,0];
  const abs = b => [ctl.place.x + dx + (!A.flip && ctl.face < 0 ? -b[0] - b[2] : b[0]), ctl.place.y + dy + b[1], b[2], b[3]];
  if (data.hurt !== undefined) out.hurt = data.hurt ? abs(data.hurt) : null;
  if (data.hit !== undefined) out.hit = data.hit.map((box, i) => ({ box: abs(box), type: 'impact', damage: [16, 26], ev: 100000 + i + 1000 * (ctl._pn || 0) }));
  return out;
};
const originalUseAnims = useAnims;
useAnims = function (type) { originalUseAnims(type); for (const A of ANIMS) if (!A.flip) applyAnimationEvents(A); };
function sheetChanged(index = 0) {
  const id = studio.ctl.anim.id;
  useAnims(BT.id); buildAnimButtons(); buildPlayKeys(); selectAnim(ANIM[id] || ANIM.idle);
  for (const c of [play.ctl, typeof ARENA === 'object' && ARENA.rival?.ctl]) if (c) c.anim = ANIM[c.anim?.id] || ANIM.idle;
  seek(frameTime(studio.ctl.anim, clamp(index, 0, frameCount(studio.ctl.anim) - 1)));
  markDirty(); syncExportEstimate();
}
function syncSheetTools() {
  if (!APP.S || !studio.ctl.anim) return;
  BOX_TOOL.frame = -1; BOX_TOOL.armed = false; $('bDrawBox').setAttribute('aria-pressed', 'false');
  const A = studio.ctl.anim;
  if (A.flip) {
    const set = flipCur(), L = lookOf(set, A.id), p = sheetPlan(set, A.id, flipResolveLook(set, A.id, FLIP.dir).row);
    $('clipStart').value = p.start + 1; $('clipEnd').value = p.end + 1;
    $('clipStart').max = $('clipEnd').max = p.n; $('clipOrder').value = p.order; $('clipLoop').checked = A.loop;
    $('clipDescription').textContent = `${p.n} source frames · ${A.flip.frames} playback frames · ${A.dur.toFixed(2)} seconds. Edits keep your original artwork.`;
    const strip = $('clipFrames'); strip.replaceChildren();
    const max = Math.min(A.flip.frames, 256);
    for (let i = 0; i < max; i++) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.frame = i; button.draggable = true; button.title = `Playback ${i + 1} · source ${sourceFrame(A, i) + 1} · ${Math.round(frameDuration(A, i) * 1000)} ms`;
      button.setAttribute('aria-label', button.title);
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 56;
      const rd = flipResolveLook(set, A.id, FLIP.dir), f = flipRaw(set, A.id, rd.row, sourceFrame(A, i));
      if (f?.bb) { const src = document.createElement('canvas'); src.width = f.w; src.height = f.h; const im = new ImageData(new Uint8ClampedArray(f.u32.buffer), f.w, f.h); src.getContext('2d').putImageData(im, 0, 0); const x = canvas.getContext('2d'), sc = Math.min(52 / f.w, 52 / f.h); x.imageSmoothingEnabled = false; if (rd.mirror) { x.translate(56, 0); x.scale(-1, 1); } x.drawImage(src, (56 - f.w * sc) / 2, (56 - f.h * sc) / 2, f.w * sc, f.h * sc); }
      const text = document.createElement('span'); text.textContent = `${i + 1} · ${Math.round(frameDuration(A, i) * 1000)}ms`; button.append(canvas, text); strip.append(button);
    }
    $('clipThumbNote').textContent = max < A.flip.frames ? `Showing the first ${max} thumbnails. The timeline still reaches all ${A.flip.frames} frames.` : 'Drag to reorder or select a frame and use Earlier or Later.';
    syncAlignment(A);
  }
  syncExportChoices(); sheetFrameTick(A, frameAt(A, studio.t));
}
function sheetFrameTick(A, index) {
  if (BOX_TOOL.anim === A && BOX_TOOL.frame === index) return;
  BOX_TOOL.anim = A; BOX_TOOL.frame = index;
  if (!$('boxFrameLabel')) return;
  $('boxFrameLabel').textContent = `${A.name} · frame ${index + 1}/${frameCount(A)}`;
  $('boxFrom').max = $('boxTo').max = frameCount(A);
  if (document.activeElement !== $('boxFrom') && document.activeElement !== $('boxTo')) $('boxFrom').value = $('boxTo').value = index + 1;
  if (A.flip) {
    syncOffsets(A, index);
    $('clipCurrent').textContent = `Playback frame ${index + 1} · source ${sourceFrame(A, index) + 1}`;
    if (document.activeElement !== $('clipHold')) $('clipHold').value = Math.round(frameDuration(A, index) * 1000);
    for (const b of $('clipFrames').children) b.setAttribute('aria-current', +b.dataset.frame === index ? 'true' : 'false');
  }
  const events = A.events.filter(e => frameAt(A, e.t) === index);
  $('frameEventList').replaceChildren();
  for (const e of events) { const row = document.createElement('li'); row.textContent = e.type === 'throw' ? 'Projectile release' : e.type === 'step' ? 'Footstep' : niceName(e.type); $('frameEventList').append(row); }
  $('frameEventNote').textContent = events.length ? 'Replacing events affects this frame only.' : 'No events on this frame.';
  $('frameEventType').querySelector('[value="throw"]').disabled = !A.flip?.proj;
}
$('clipFrames').onclick = e => { const b = e.target.closest('[data-frame]'); if (b) seek(frameTime(studio.ctl.anim, +b.dataset.frame)); };
$('bClipApply').onclick = () => {
  if (!FLIP.on || EXPORT_JOB) return;
  const a = flipCur().anims[studio.ctl.anim.id], n = studio.ctl.anim.flip.n, start = +$('clipStart').value - 1, end = +$('clipEnd').value - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= n) return toast('Choose a valid first and last source frame.');
  const p = studio.ctl.anim.flip;
  if (a.edit && (p.start !== start || p.end !== end || p.order !== $('clipOrder').value)) delete a.edit.sequence;
  a.edit = { ...a.edit, start, end, order: $('clipOrder').value, loop: $('clipLoop').checked }; sheetChanged();
};
$('bClipHold').onclick = () => {
  if (!FLIP.on || EXPORT_JOB) return;
  const A = studio.ctl.anim, i = frameAt(A, studio.t), ms = +$('clipHold').value;
  if (!Number.isFinite(ms) || ms < 10 || ms > 60000) return toast('A frame hold must be between 10 and 60,000 milliseconds.');
  const a = flipCur().anims[A.id]; a.edit ||= {}; a.edit.holds ||= {}; a.edit.holds[sourceFrame(A, i)] = ms; sheetChanged(i);
};
$('bClipReset').onclick = () => { if (FLIP.on && !EXPORT_JOB) { delete flipCur().anims[studio.ctl.anim.id].edit; sheetChanged(); } };
function editFrameRange(change) {
  if (EXPORT_JOB || !APP.S) return;
  const A = studio.ctl.anim, from = +$('boxFrom').value - 1, to = +$('boxTo').value - 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= frameCount(A)) return toast('Choose a valid range of playback frames.');
  APP.frameEdits ||= {};
  for (let i = from; i <= to; i++) { const key = frameEditKey(A, i); const data = APP.frameEdits[key] ||= {}; change(data, i); if (!Object.keys(data).length) delete APP.frameEdits[key]; }
  sheetChanged(frameAt(A, studio.t)); SET.boxes = true; $('cBoxes').checked = true;
}
function applyBox(box) { if (!studio.ctl.anim.flip && studio.ctl.face < 0) box = [-box[0] - box[2], box[1], box[2], box[3]]; const kind = $('boxKind').value; editFrameRange(data => { const b = box.slice(); if (data.shift) { b[0] -= data.shift[0]; b[1] -= data.shift[1]; } data[kind] = kind === 'hurt' ? b : [b]; }); }
$('bBoxPick').onclick = () => {
  seek(studio.t); requestAnimationFrame(() => { const c = studio.ctl, boxes = frameBoxes(c, c.anim, c.te), box = $('boxKind').value === 'hurt' ? boxes.hurt : boxes.hit[0]?.box;
    if (!box) return toast('There is no box of this kind on the current frame. Draw one or enter its coordinates.');
    const values = [box[0] - c.place.x, box[1] - c.place.y, box[2], box[3]]; ['boxX', 'boxY', 'boxW', 'boxH'].forEach((id, i) => $(id).value = Math.round(values[i]));
  });
};
$('bBoxApply').onclick = () => {
  const box = ['boxX', 'boxY', 'boxW', 'boxH'].map(id => +$(id).value);
  if (!box.every(Number.isFinite) || box[2] < 1 || box[3] < 1 || box.some(v => Math.abs(v) > 16384)) return toast('Use finite coordinates and positive box dimensions up to 16,384 pixels.');
  applyBox(box);
};
$('bBoxNone').onclick = () => { const kind = $('boxKind').value; editFrameRange(data => { data[kind] = kind === 'hurt' ? null : []; }); };
$('bBoxAuto').onclick = () => { const kind = $('boxKind').value; editFrameRange(data => { delete data[kind]; }); };
$('bDrawBox').onclick = () => { seek(studio.t); BOX_TOOL.armed = !BOX_TOOL.armed; $('bDrawBox').setAttribute('aria-pressed', String(BOX_TOOL.armed)); SET.boxes = true; $('cBoxes').checked = true; toast(BOX_TOOL.armed ? 'Drag a rectangle on the stage. Coordinates are relative to the feet.' : 'Box drawing off.'); };
view.addEventListener('pointerdown', e => {
  if (!BOX_TOOL.armed || APP.mode !== 'animate' || EXPORT_JOB || e.button !== 0) return;
  e.preventDefault(); e.stopImmediatePropagation(); const p = toStage(e); BOX_TOOL.drag = { p, id: e.pointerId }; view.setPointerCapture(e.pointerId);
}, true);
view.addEventListener('pointermove', e => {
  if (!BOX_TOOL.drag) return; e.preventDefault(); e.stopImmediatePropagation();
  const p = toStage(e), a = BOX_TOOL.drag.p, c = studio.ctl.place;
  const box = [Math.round(Math.min(p[0], a[0]) - c.x), Math.round(Math.min(p[1], a[1]) - c.y), Math.max(1, Math.round(Math.abs(p[0] - a[0]))), Math.max(1, Math.round(Math.abs(p[1] - a[1])))];
  ['boxX', 'boxY', 'boxW', 'boxH'].forEach((id, i) => $(id).value = box[i]); BOX_TOOL.drag.box = box; studio.dirty = true;
});
view.addEventListener('pointerup', e => { if (!BOX_TOOL.drag) return; e.preventDefault(); e.stopImmediatePropagation(); const box = BOX_TOOL.drag.box; BOX_TOOL.drag = null; if (box) applyBox(box); }, true);
view.addEventListener('pointercancel', () => { BOX_TOOL.drag = null; }, true);
$('bEventAdd').onclick = () => {
  const type = $('frameEventType').value, A = studio.ctl.anim;
  if (type === 'throw' && !A.flip?.proj) return toast('This move has no configured projectile.');
  if (type === 'throw') {
    const from = +$('boxFrom').value, to = +$('boxTo').value;
    if (from !== to || !Number.isInteger(from) || from < 1 || from > frameCount(A)) return toast('Choose one playback frame for the projectile release.');
    APP.frameEdits ||= {};
    for (let i = 0; i < frameCount(A); i++) if (A.events.some(e => e.type === 'throw' && frameAt(A, e.t) === i)) {
      const data = APP.frameEdits[frameEditKey(A, i)] ||= {};
      data.events = A.events.filter(e => e.type !== 'throw' && frameAt(A, e.t) === i).map(e => ({ ...e, manual: e.manual === true }));
    }
  }
  editFrameRange((data, i) => { const current = (data.events || A.events.filter(e => frameAt(A, e.t) === i)).filter(e => type !== 'throw' || e.type !== 'throw').map(e => ({ ...e, manual: e.manual === true })); data.events = [...current, { type, x: 0, y: 0, ...(type === 'throw' ? { proj: A.flip.proj.id } : {}) }]; });
};
$('bEventClear').onclick = () => editFrameRange(data => { data.events = []; });
$('bEventAuto').onclick = () => editFrameRange(data => { delete data.events; });
function syncExportChoices() {
  const list = $('exportChoices'), signature = ANIMS.map(A => A.id + ':' + A.name).join('|');
  if (list.dataset.signature !== signature) {
    list.dataset.signature = signature; list.replaceChildren();
    for (const A of ANIMS) { const label = document.createElement('label'); label.className = 'check'; const input = document.createElement('input'); input.type = 'checkbox'; input.value = A.id; input.checked = (SET.selectedMoves || []).includes(A.id); label.append(input, document.createTextNode(A.name)); list.append(label); }
  }
  $('exportSelection').hidden = SET.which !== 'selected';
}
$('exportChoices').onchange = () => { SET.selectedMoves = [...$('exportChoices').querySelectorAll('input:checked')].map(el => el.value); saveSettings(); syncExportEstimate(); };
$('bSelectAllMoves').onclick = () => { SET.selectedMoves = ANIMS.map(A => A.id); $('exportChoices').dataset.signature = ''; syncExportChoices(); saveSettings(); syncExportEstimate(); };
$('bSelectNoMoves').onclick = () => { SET.selectedMoves = []; $('exportChoices').dataset.signature = ''; syncExportChoices(); saveSettings(); syncExportEstimate(); };
$('segWhich').addEventListener('click', syncExportChoices);
