'use strict';
/* Play mode: keyboard/touch control, state machine, training dummy hits. */
/* ================= play mode ================= */
const play = { ctl: makeCtl(23), keys: {}, queue: null, state: 'idle', t: 0, stateT: 0, acc: 0, dummy: null, pops: [], stats: { hits: 0, dmg: 0, best: 0 }, rng: mulberry(9) };
let PLAY_MAP = {};
const PAD_SKIP = new Set(['I', 'W', 'Shift', 'Space', 'T', 'A']);
function buildPlayKeys() {
  PLAY_MAP = {}; const rows = [[['←', '→'], `${ANIM.walk ? ANIM.walk.name : 'Move'} (turns automatically)`]];
  if (ANIM.run) rows.push([['⇧', '← →'], ANIM.run.name]);
  if (ANIM.jump) { PLAY_MAP[' '] = PLAY_MAP.arrowup = PLAY_MAP.w = 'jump'; rows.push([['Space'], ANIM.jump.name]); }
  if (ANIM.crouch && !ANIM.block) rows.push([['↓'], `${ANIM.crouch.name} (hold)${ANIM.crouch_walk ? `, with ← → ${ANIM.crouch_walk.name.toLowerCase()}` : ''}`]);
  if (ANIM.walk_back || ANIM.shuffle_left) rows.push([['⚔'], `With the sparring partner you keep facing it: move away to ${ANIM.walk_back ? ANIM.walk_back.name.toLowerCase() : 'back off'}${ANIM.shuffle_left ? ', sideways (top-down) to sidestep' : ''}`]);
  for (const A of ANIMS) {
    if (PAD_SKIP.has(A.key) || A.projectile || A.driven || !A.key) continue;
    if (A.id === 'block') { rows.push([['S', '↓'], 'Block (hold)']); continue; }
    PLAY_MAP[A.key.toLowerCase()] = A.id;
    rows.push([[A.key], A.name + (A.id === 'cast' ? ' (fires an orb)' : A.id === 'death' || A.id === 'dissolve' ? (ANIM.assemble ? ', then reassemble' : ', then get back up') : A.id === 'teleport' ? ' forward' : '')]);
  }
  $('keys').innerHTML = rows.map(([ks, label]) => `<div class="ks">${ks.map(k => `<span class="kbd">${k}</span>`).join('')}</div><div>${esc(label)}</div>`).join('');
  const pad = $('pad'); const btns = [['left', '◀'], ['right', '▶']]; if (ANIM.run) btns.push(['run', ANIM.run.name]); if (ANIM.jump) btns.push(['jump', 'Jump']);
  for (const A of ANIMS) if (!PAD_SKIP.has(A.key) && !A.projectile && !A.driven && A.key && !['death', 'dissolve', 'teleport'].includes(A.id) && btns.length < 16) btns.push([A.id, A.name.split(' ')[0]]);
  pad.innerHTML = btns.map(([k, l]) => `<button data-k="${k}">${esc(l)}</button>`).join('');
  bindPad();
}
const INTERRUPT = new Set(['hurt', 'knockdown', 'stun', 'stunned', 'death', 'dissolve']);
const LOCO = new Set(['idle', 'walk', 'run', 'crouch_walk', 'sneak', 'walk_back', 'shuffle_left', 'shuffle_right', 'strafe_left', 'strafe_right']);   // the rest only exist on sprite-sheet characters
const isStun = st => st === 'stun' || st === 'stunned';
/* A looping move that is not movement (Hover, a spin, a cheer, a looping move of your own) has no end of its own.
   It plays twice and hands back to idle, and any other move or an arrow key takes over straight away.
   Only sprite-sheet moves used to get this, so a rigged character's Hover never ended and every key queued behind it. */
const loopHold = (A, st) => !!(A && A.loop) && !LOCO.has(st) && !isStun(st) && st !== 'block';
const loopDone = (A, st, stateT) => loopHold(A, st) && stateT >= Math.max(1.5, 2 * A.dur / SET.speed);
/* turn around: the turn move when there is one, otherwise just face the other way (sprite sheets) */
function playTurn(next, blend) { const c = play.ctl; if (ANIM.turn) return playStart('turn', blend); c.face = -c.face; c.prevPose = null; if (play.state !== next) playStart(next, 0); }
/* after dying: rise again (assemble), or hold the last frame a moment and stand back up */
function playRevive(A) { if (ANIM.assemble) playStart('assemble', 0); else if (play.stateT >= A.dur / SET.speed + 1.2) playStart('idle', 0); }
function playStart(id, blend = 0.12) {
  if (!ANIM[id]) id = 'idle';
  const c = play.ctl;
  if (c.pose && blend > 0) { c.prevPose = { ...c.pose }; c.blendDur = blend; c.blendT = 0; } else c.prevPose = null;
  c.anim = (c.view && typeof arenaOn === 'function' && arenaOn() ? animsFor(c.view) : ANIM)[id] || ANIM[id]; play.t = 0; play.stateT = 0; c.lastT = -1e-6; play.state = id;
  if (typeof ARENA === 'object') ARENA.swing++;
}
function trigger(id) {
  if (COMBAT.replay) return;
  const st = play.state, c = play.ctl; if (!ANIM[id]) return;
  if (st === 'death' || st === 'assemble' || st === 'dissolve' || st === 'knockdown') return;
  if (INTERRUPT.has(id)) return playStart(id, 0.03);
  if (LOCO.has(st) || (st === 'block' && id !== 'block') || isStun(st) || loopHold(c.anim, st)) return playStart(id, 0.1);
  if (id !== 'block' && (st === 'turn' || play.t > c.anim.dur * 0.45)) play.queue = id;
}
function moveSpeed(A) { return A && A.move ? A.move(SET.I) * U * SET.speed : 0; }
/* with the sparring partner in the arena, characters that can back away keep facing it (±1, or 0 for no lock) */
function lockFace() {
  if (!ANIM.walk_back || typeof arenaOn !== 'function' || !arenaOn() || !ARENA.rival) return 0;
  const R = ARENA.rival; if (['death', 'dissolve'].includes(R.state)) return 0; return Math.sign(R.ctl.place.x - play.ctl.place.x) || play.ctl.face;
}
/* side view: which move and facing the arrows ask for (walk, run, sneak, back away) */
function sideMove(want, blend) {
  const c = play.ctl, k = play.keys, lk = lockFace(); let id = k.run && ANIM.run ? 'run' : 'walk';
  if (k.down && !ANIM.block && ANIM.crouch_walk) id = 'crouch_walk';
  if (lk) { c.face = lk; if (want !== lk) id = ANIM.walk_back && id !== 'crouch_walk' ? 'walk_back' : id; if (want !== lk && id !== 'walk_back') c.face = want; }
  else if (want !== c.face) return playTurn(id, blend);
  if (play.state !== id) playStart(id, blend);
}
const STEP_DIR = { walk: 1, run: 1, crouch_walk: 1, sneak: 1, walk_back: -1 };
function playLogic(dt) {
  if (typeof arenaOn === 'function' && arenaOn() && SET.arena === 'topdown') return topdownLogic(dt);
  const c = play.ctl, k = play.keys; const want = (k.right ? 1 : 0) - (k.left ? 1 : 0);
  const A = c.anim, st = play.state;
  // one-shots end; a sheet character's looping move that is not movement (a spin, a cheer) plays twice, then stops
  const done = (!A.loop && play.t >= A.dur) || loopDone(A, st, play.stateT);
  const crouchHold = k.down && !ANIM.block && ANIM.crouch;
  const d = APP.dims, B = APP.S.body; const minX = B.w * 0.45, maxX = d.W - B.w * 0.45;
  if (LOCO.has(st)) {
    if (play.queue) { const q = play.queue; play.queue = null; playStart(q, 0.1); }
    else if (want !== 0) sideMove(want, 0.12);
    else if (crouchHold) { playStart('crouch', 0.08); if (st === 'crouch_walk' || st === 'sneak') { play.t = ANIM.crouch.dur; c.lastT = play.t; } }   // already low: straight to the crouched frame
    else if (st !== 'idle') playStart('idle', 0.18);
  } else if (st === 'crouch' && crouchHold) {   // hold the crouch; sneak off when an arrow is pressed
    if (want !== 0 && ANIM.crouch_walk) sideMove(want, 0.08);
  } else if (st === 'block') {
    if (!k.block && play.t >= 0.24) playStart('idle', 0.16);
    else if (k.block && play.t > 1.31) { play.t -= 0.87; c.lastT = play.t; }
  } else if (isStun(st) && play.stateT > 2.6) playStart('idle', 0.2);
  else if (loopHold(A, st) && want !== 0) sideMove(want, 0.12);
  else if (done) {
    if (st === 'turn') { c.face = -c.face; c.prevPose = null; }
    if (A.rootX) { const dx = A.rootX * U; c.place.x = clamp(c.place.x + dx * c.face, minX, maxX); if (c.pose) { c.pose.x -= dx; c.pose.fLx -= dx; c.pose.fRx -= dx; } }
    if (st === 'death' || st === 'dissolve') playRevive(A);
    else if (play.queue) { const q = play.queue; play.queue = null; playStart(q, 0.1); }
    else if (want !== 0) sideMove(want, st === 'turn' ? 0 : 0.12);
    else playStart('idle', st === 'turn' ? 0 : 0.16);
  }
  const A2 = c.anim;
  play.t += dt * SET.speed; play.stateT += dt;
  if (A2.loop && play.state !== 'block' && play.t >= A2.dur) play.t %= A2.dur;
  if (!A2.loop) play.t = Math.min(play.t, A2.dur);
  c.blendT += dt;
  if (STEP_DIR[play.state]) c.place.x = clamp(c.place.x + STEP_DIR[play.state] * c.face * moveSpeed(A2) * dt, minX, maxX);
  if (play.state === 'jump' && A2.airborne && A2.airborne(play.t)) c.place.x = clamp(c.place.x + want * moveSpeed(ANIM.walk) * 1.4 * dt, minX, maxX);
  if (typeof arenaOn === 'function' && arenaOn() && SET.arena === 'platforms') platformStep(dt);
  stepPlayWorld(dt);
  advanceTo(c, play.t, envPlay(), dt);
}
/* the dummy's wobble, damage numbers, and orbs hitting the dummy */
function stepPlayWorld(dt) {
  const dm = play.dummy, c = play.ctl;
  if (dm) { const acc = -70 * dm.ang - 6 * dm.angV; dm.angV += acc * dt; dm.ang = clamp(dm.ang + dm.angV * dt, -0.6, 0.6); dm.flash = Math.max(0, dm.flash - dt * 5); }
  for (const p of play.pops) p.age += dt; play.pops = play.pops.filter(p => p.age < 1);
  if (typeof flipProjDummy === 'function') flipProjDummy(c);
  if (dm && SET.dummy) for (const p of c.sim.p) if (p.type === 'orb' && !p.popped && Math.abs(p.x - dm.x) < dm.art.w * 0.5 + p.r && p.y > dm.ground - dm.art.h && p.y < dm.ground + 4 * U) { c.sim.pop(p, U); dummyHit(p.dmg, Math.sign(p.vx) || 1, c, 1.4); }
}
function envPlay() { return { I: SET.I, speed: SET.speed, glow: SET.glow, fx: SET.fx, smear: SET.smear, shadow: true, dummy: SET.dummy ? play.dummy : null, onEvent: onPlayEvent, loopPhase: false }; }
function onPlayEvent(e, pos, c) {
  const B = APP.S.body, dm = play.dummy;
  if (e.type === 'warp') { const d = APP.dims; c.place.x = clamp(c.place.x + c.face * B.w * 1.1, B.w * 0.45, d.W - B.w * 0.45); return; }
  if (!SET.dummy || !dm) return;
  let hit = false; const dir = Math.sign(dm.x - c.place.x) || 1;
  const sameRow = SET.arena !== 'topdown' || Math.abs(c.place.y - dm.ground) < B.h * 0.12;
  if (e.type === 'impact') hit = sameRow && Math.abs(pos[0] - dm.x) < dm.art.w * 0.5 + 24 * U && pos[1] > dm.ground - dm.art.h - 24 * U && pos[1] < dm.ground + 8 * U;
  if (e.type === 'slam') hit = sameRow && Math.abs(dm.x - c.place.x) < B.w * 1.15;
  if (e.type === 'roar' && Math.abs(dm.x - c.place.x) < B.w * 1.0) { dm.angV += dir * 1.5; }
  if (hit) dummyHit(e.dmg, dir, c, e.push || 1);
}
function dummyHit(range, dir, c, push) {
  const dm = play.dummy; const [a, b] = range || [10, 20]; const dmg = Math.round((a + play.rng() * (b - a)) * SET.I);
  dm.angV += dir * (2 + dmg / 18) * push; dm.flash = 1;
  play.pops.push({ x: dm.x + (play.rng() - .5) * 20 * U, y: dm.ground - dm.art.h - 6 * U, txt: String(dmg), age: 0, big: dmg >= 40 });
  const st = play.stats; st.hits++; st.dmg += dmg; st.best = Math.max(st.best, dmg);
  $('stHits').textContent = st.hits; $('stDmg').textContent = st.dmg.toLocaleString(); $('stBest').textContent = st.best;
  const sim = c.sim; for (let i = 0; i < 8; i++) sim.add({ type: 'rock', x: dm.x, y: dm.ground - dm.art.h * (0.3 + play.rng() * 0.5), vx: dir * (40 + play.rng() * 120) * U, vy: -(60 + play.rng() * 140) * U, s: 1 + Math.floor(play.rng() * 2), col: pack(126, 116, 102), age: 0, life: 1.1 });
}
function playTick(dt) {
  if (COMBAT.replay) return drawReplay(dt);
  const elapsed = dt;
  dt *= COMBAT.rate;
  let step = dt;
  if (SET.stepped && !play.ctl.anim?.flip) { play.acc += dt; const f = 1 / SET.fps; if (play.acc < f) return; const n = Math.min(3, Math.floor(play.acc / f)); play.acc -= Math.floor(play.acc / f) * f; step = n * f; }
  tickDodge(step);
  playLogic(step);
  const shown = play.ctl.anim, frame = frameAt(shown,play.t);
  const c = play.ctl; let sh;
  if (typeof arenaOn === 'function' && arenaOn()) { if (ARENA.rival) rivalLogic(step); sh = arenaRender(); }
  else {
    c.te = play.t; c.pose = evalPose(c, play.t, SET.I);
    renderScene(BUF, c, envPlay());
    sh = c.sim.shakeAt(); present(BUF, sh);
    if (SET.boxes && typeof drawBoxes === 'function') drawBoxes(c);
  }
  if (SET.bones) drawSkeleton(c.lastF, false);
  // damage numbers
  const s = VIEW.s, d = VIEW.dpr;
  vctx.save(); vctx.textAlign = 'center';
  for (const p of play.pops) {
    const u = p.age; const y = (p.y - u * 34 * U) * s + sh[1] * s; const sz = Math.max(12 * d, (p.big ? 22 : 16) * U * s * 0.9);
    vctx.font = `700 ${sz}px Silkscreen, monospace`; vctx.globalAlpha = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
    vctx.fillStyle = '#0B0B0F'; vctx.fillText(p.txt, p.x * s + 2 * d, y + 2 * d);
    vctx.fillStyle = p.big ? '#FFB060' : '#FFF1DA'; vctx.fillText(p.txt, p.x * s, y);
  }
  vctx.restore();
  captureMatch(elapsed,shown,frame);
}
window.addEventListener('keydown', e => {
  if (e.target?.closest('dialog') || (e.target?.closest('button') && [' ', 'Enter'].includes(e.key))) return;
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (APP.mode === 'play') {
    let used = true;
    const td = SET.arena === 'topdown';
    if (k === 'arrowleft' || k === 'a') play.keys.left = true;
    else if (k === 'arrowright' || k === 'd') play.keys.right = true;
    else if (td && (k === 'arrowup' || k === 'w')) play.keys.up = true;
    else if (td && (k === 'arrowdown' || k === 's')) play.keys.down = true;
    else if (k === 'shift') play.keys.run = true;
    else if ((k === 's' || k === 'arrowdown') && ANIM.block) { if (!play.keys.block) { play.keys.block = true; trigger('block'); } }
    else if ((k === 's' || k === 'arrowdown') && ANIM.crouch) play.keys.down = true;
    else if (PLAY_MAP[k]) { if (!e.repeat) trigger(PLAY_MAP[k]); } else used = false;
    if (used) e.preventDefault();
    return;
  }
  if (APP.mode === 'animate' || APP.mode === 'edit' || (APP.mode === 'rig' && SET.rigPreview)) {
    if (k === 'p') { $('bPlay').click(); e.preventDefault(); return; }
    if (k === 'arrowleft' || k === ',') { stepFrame(-1); e.preventDefault(); return; }
    if (k === 'arrowright' || k === '.') { stepFrame(1); e.preventDefault(); return; }
    const A = ANIMS.find(a => (a.key === 'Space' ? ' ' : a.key.toLowerCase()) === k);
    if (A && !e.repeat) { studio.next = null; selectAnim(A); e.preventDefault(); }
  }
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'a') play.keys.left = false;
  if (k === 'arrowright' || k === 'd') play.keys.right = false;
  if (k === 's' || k === 'arrowdown') { play.keys.block = false; play.keys.down = false; }
  if (k === 'w' || k === 'arrowup') play.keys.up = false;
  if (k === 'shift' && !play.padRun) play.keys.run = false;
});
window.addEventListener('blur', () => { play.keys = { run: !!play.padRun }; });
function bindPad() { document.querySelectorAll('#pad button').forEach(b => {
  const k = b.dataset.k;
  if (k === 'run') { b.addEventListener('click', () => { play.padRun = !play.padRun; play.keys.run = play.padRun; b.classList.toggle('on', play.padRun); }); return; }
  const down = e => { e.preventDefault(); b.classList.add('on'); b.setPointerCapture?.(e.pointerId); if (k === 'left' || k === 'right') play.keys[k] = true; else if (k === 'block') { play.keys.block = true; trigger('block'); } else trigger(k); };
  const up = () => { b.classList.remove('on'); if (k === 'left' || k === 'right' || k === 'block') play.keys[k] = false; };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
}); }
