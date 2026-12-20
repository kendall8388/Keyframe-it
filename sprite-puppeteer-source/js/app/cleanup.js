'use strict';
function sheetOffset(A,i,dir) {
  const s = frameEdit(A,i,dir)?.shift;
  return Array.isArray(s) && s.length === 2 && s.every(Number.isInteger) ? s : [0,0];
}
function drawSheetGhosts(buf, ctl, rd, index) {
  const A = ctl.anim, n = A.flip.frames, set = flipCur(), [px,py] = flipPivot(set,A.id);
  if (n < 2) return;
  for (const step of [-1,1]) {
    let i = index + step;
    if (A.loop) i = (i+n)%n;
    if (i < 0 || i >= n || (A.loop && n === 2 && step === 1)) continue;
    const f = flipRaw(set,A.id,rd.row,sourceFrame(A,i));
    if (!f?.bb) continue;
    const [x,y] = sheetOffset(A,i,flipWant(ctl));
    flipBlit(buf,f,ctl.place.x+x,ctl.place.y+y,px,py,rd.mirror,.4,step < 0 ? [76,162,255,.85] : [255,144,68,.85]);
  }
}
$('sheetOnion').onchange = () => seek(studio.t);
function reorderFrame(from,to) {
  if (!FLIP.on || EXPORT_JOB) return;
  const A = studio.ctl.anim, seq = A.flip.sequence.slice();
  if (from === to || ![from,to].every(i => Number.isInteger(i) && i >= 0 && i < seq.length)) return;
  seq.splice(to,0,...seq.splice(from,1));
  (flipCur().anims[A.id].edit ||= {}).sequence = seq;
  sheetChanged(to);
}
const film = $('clipFrames');
let draggedFrame;
film.ondragstart = e => {
  const b = e.target.closest('[data-frame]');
  if (!b) return;
  draggedFrame = +b.dataset.frame;
  e.dataTransfer.setData('text/plain', String(draggedFrame));
  e.dataTransfer.effectAllowed = 'move';
};
film.ondragover = e => { if (draggedFrame != null) e.preventDefault(); };
film.ondragend = () => { draggedFrame = null; };
film.ondrop = e => {
  e.preventDefault();
  reorderFrame(draggedFrame, +e.target.closest('[data-frame]')?.dataset.frame);
  draggedFrame = null;
};
for (const [id,delta] of [['frameEarlier',-1],['frameLater',1]]) $(id).onclick = () => {
  const i = frameAt(studio.ctl.anim,studio.t); reorderFrame(i,i+delta);
};
$('frameRestore').onclick = () => {
  if (!FLIP.on || EXPORT_JOB) return;
  delete flipCur().anims[studio.ctl.anim.id].edit?.sequence;
  sheetChanged();
};
function syncOffsets(A,i) {
  const [x,y] = sheetOffset(A,i);
  $('offsetX').value = x; $('offsetY').value = y;
  $('frameEarlier').disabled = !i; $('frameLater').disabled = i === A.flip.frames-1;
}
// Estimate a stable anchor from the solid torso and the lowest visible foot.
function sheetAnchor(A,i,dir) {
  const set = flipCur(), rd = flipResolveLook(set,A.id,dir);
  const f = flipRaw(set,A.id,rd.row,sourceFrame(A,i));
  if (!f?.hurt) return null;
  const [px,py] = flipPivot(set,A.id), [x,y] = sheetOffset(A,i,dir);
  return [Math.round(((f.hurt[0]+f.hurt[2]+1)/2-px)*(rd.mirror?-1:1))+x, f.low+1-py+y];
}
function loopDelta(A,dir) {
  const a = sheetAnchor(A,0,dir), b = sheetAnchor(A,A.flip.frames-1,dir);
  return a && b ? [a[0]-b[0],a[1]-b[1]] : null;
}
function setAlignment(i,shift) {
  if (!FLIP.on || EXPORT_JOB) return;
  const A = studio.ctl.anim, set = flipCur();
  if (!shift.every(v => Number.isInteger(v) && Math.abs(v) <= Math.ceil(APP.S.body.h/2))) return toast('Use whole pixels within half a body height.');
  APP.frameEdits ||= {};
  APP.frameEdits[frameEditKey(A,i)] = { ...frameEdit(A,i), shift };
  FLIP.lifts = {};
  sheetChanged(i);
}
for (const id of ['offsetX','offsetY']) $(id).onfocus = () => { if (studio.playing) seek(studio.t); };
$('alignFrame').onclick = () => setAlignment(frameAt(studio.ctl.anim,studio.t),[+$('offsetX').value,+$('offsetY').value]);
$('alignLoop').onclick = () => {
  const A = studio.ctl.anim, i = A.flip.frames-1, delta = loopDelta(A,FLIP.dir);
  if (delta) setAlignment(i,sheetOffset(A,i).map((v,k) => v+delta[k]));
};
function travelDistance(set,id) {
  const e = set.anims[id].edit, stride = e?.stride ?? FLIP_SPEED[id] * GOLEM_BH * U;
  return stride * (e?.travel ?? 100) / 100;
}
function syncAlignment(A) {
  const delta = loopDelta(A,FLIP.dir), e = flipCur().anims[A.id].edit;
  $('alignLoop').disabled = !A.loop || !delta || !delta.some(Boolean);
  $('loopHint').textContent = !A.loop ? 'Enable looping to compare the ends.' : !delta ? 'Blank frame at the seam.' :
    delta.some(Boolean) ? 'Match ends shifts the last frame by ' + delta.join(', ') + ' px (X, Y) to line up the body and feet.' : 'Body and feet line up at the seam.';
  $('stridePanel').hidden = !FLIP_SPEED[A.id];
  if (!FLIP_SPEED[A.id]) return;
  $('stridePx').value = +(e?.stride ?? FLIP_SPEED[A.id]*GOLEM_BH*U).toFixed(1);
  $('travelPct').value = e?.travel ?? 100;
  $('strideHint').textContent = (travelDistance(flipCur(),A.id)*SET.speed/A.dur).toFixed(1) + ' px/s in Play. Match the ground speed to the planted foot.';
}
$('setStride').onclick = () => {
  const A = studio.ctl.anim, stride = +$('stridePx').value, travel = +$('travelPct').value;
  if (!FLIP.on || !FLIP_SPEED[A.id] || EXPORT_JOB) return;
  if (!(stride >= 0 && stride <= 16384 && travel >= 0 && travel <= 300)) return toast('Use 0–16,384 px and 0–300%.');
  Object.assign(flipCur().anims[A.id].edit ||= {}, { stride, travel });
  sheetChanged(frameAt(A,studio.t));
};
