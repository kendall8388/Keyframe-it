'use strict';
const COMBAT = { rate:1, frames:[], replay:null, dodge:0, sample:0 };
$('opponent').onchange = chooseOpponent;
function resetCombat() {
  Object.assign(COMBAT,{ frames:[], replay:null, dodge:0, sample:0, anim:null, timing:null });
  $('instantReplay').textContent = 'Instant replay';
  $('matchNote').textContent = 'Replay captures the last 4 seconds. Dodge steps back with 0.25s of invulnerability.';
  listOpponents();
  const moves = ANIMS.filter(a => !a.projectile && !a.driven && !LOCO.has(a.id) && !INTERRUPT.has(a.id) && !['block','turn','assemble'].includes(a.id));
  moves.sort((a,b) => Number(ATTACKY.test(b.id))-Number(ATTACKY.test(a.id)));
  for (const id of ['comboFirst','comboNext']) $(id).replaceChildren(...moves.map(a => new Option(a.name,a.id)));
  if (moves.length > 1) $('comboNext').selectedIndex = 1;
  $('tryCombo').disabled = !moves.length;
}
$('matchSpeed').onclick = e => {
  if (!e.target.dataset.rate) return;
  COMBAT.rate = +e.target.dataset.rate;
  for (const b of $('matchSpeed').children) b.setAttribute('aria-pressed',b===e.target);
};
$('tryCombo').onclick = () => {
  if (COMBAT.replay || !ANIM[$('comboFirst').value]) return;
  playStart($('comboFirst').value); play.queue = $('comboNext').value;
  $('matchNote').textContent = 'Queued · ' + ANIM[play.queue].name + ' after recovery';
};
$('tryDodge').onclick = () => {
  if (COMBAT.replay || COMBAT.dodge > 0 || INTERRUPT.has(play.state)) return;
  COMBAT.dodge = .25; play.queue = null;
  playStart(['dodge','roll','walk_back','idle'].find(id => ANIM[id]));
  $('matchNote').textContent = 'Dodging · immune for 0.25s';
};
function tickDodge(dt) {
  if (COMBAT.dodge <= 0) return;
  const c = play.ctl, b = APP.S.body;
  c.place.x = clamp(c.place.x - c.face*b.h*2*Math.min(COMBAT.dodge,dt),b.w*.45,APP.dims.W-b.w*.45);
  COMBAT.dodge -= dt;
  if (COMBAT.dodge <= 0) $('matchNote').textContent = 'Dodge complete';
}
function combatTiming(A,dir) {
  const n = frameCount(A), active = new Uint8Array(n);
  const fs = frameStep(A);
  for (let i = 0; i < n; i++) {
    const edit = frameEdit(A,i,dir);
    if (edit?.hit !== undefined) { active[i] = +!!edit.hit.length; continue; }
    if (A.flip) {
      const p = A.flip.proj;
      active[i] = +(!!p && i >= p.rel && i < (p.back ?? n) || A.events.some(e => e.type === 'impact' && i >= e.f && i <= (e.fEnd ?? e.f+1)));
    } else active[i] = +A.events.some(e => {
      if (!isHit(e)) return false;
      let d = frameTime(A,i)-e.t;
      if (A.loop) d = ((d % A.dur)+A.dur*1.5)%A.dur - A.dur*.5;
      return d >= -Math.max(.05,fs*.6) && d <= Math.max(.08,fs*.6);
    });
  }
  return { active, first:active.indexOf(1), last:active.lastIndexOf(1) };
}
function updateCombat(A,i) {
  const bar = $('combatTimeline');
  if (COMBAT.anim !== A) {
    COMBAT.anim = A;
    const t = COMBAT.timing = combatTiming(A,A.flip ? flipWant(play.ctl) : undefined);
    bar.replaceChildren();
    let run;
    for (let f = 0; f < t.active.length; f++) {
      const phase = t.first < 0 ? 'Motion' : t.active[f] ? 'Active' : f < t.first ? 'Startup' : f > t.last ? 'Recovery' : 'Gap';
      if (run?.title !== phase) { run = document.createElement('span'); run.title = phase; bar.append(run); }
      run.style.flexGrow = (+run.style.flexGrow || 0)+1;
    }
  }
  if (COMBAT.timing.index === i) return;
  COMBAT.timing.index = i;
  const {active,first,last} = COMBAT.timing;
  const phase = first < 0 ? 'Motion' : active[i] ? 'Active' : i < first ? 'Startup' : i > last ? 'Recovery' : 'Gap';
  bar.style.setProperty('--frame', (i+.5)/active.length*100+'%');
  $('combatNote').textContent = A.name+' · '+phase+' · frame '+(i+1)+'/'+active.length +
    (first < 0 ? '' : ' · Startup '+first+' / Active '+active.reduce((a,b)=>a+b,0)+' / Recovery '+(active.length-last-1));
}
function captureMatch(dt,A,i) {
  updateCombat(A,i);
  COMBAT.sample += dt;
  if (COMBAT.sample < 1/12 || !view.width) return;
  COMBAT.sample %= 1/12;
  // Bound replay memory even on high-DPI screens. No project data or recordings are saved.
  const image = COMBAT.frames.length === 48 ? COMBAT.frames.shift().image : document.createElement('canvas');
  const scale = Math.min(1,512/view.width,320/view.height);
  image.width = Math.ceil(view.width*scale); image.height = Math.ceil(view.height*scale);
  image.getContext('2d').drawImage(view,0,0,image.width,image.height);
  COMBAT.frames.push({image,A,i});
}
function stopReplay() {
  COMBAT.replay = null; COMBAT.anim = null;
  $('instantReplay').textContent = 'Instant replay'; $('matchNote').textContent = 'Live';
}
$('instantReplay').onclick = () => {
  if (COMBAT.replay) return stopReplay();
  if (!COMBAT.frames.length) return;
  COMBAT.replay = {t:0}; $('instantReplay').textContent = 'Back to live';
};
function drawReplay(dt) {
  const n = Math.floor(COMBAT.replay.t*12), frame = COMBAT.frames[n];
  if (!frame) return stopReplay();
  vctx.save(); vctx.resetTransform(); vctx.imageSmoothingEnabled = false;
  vctx.clearRect(0,0,view.width,view.height); vctx.drawImage(frame.image,0,0,view.width,view.height); vctx.restore();
  updateCombat(frame.A,frame.i);
  $('matchNote').textContent = 'Replay · '+(n/12).toFixed(1)+'s';
  COMBAT.replay.t += dt*COMBAT.rate;
}
