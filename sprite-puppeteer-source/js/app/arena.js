'use strict';
/* Arena: try the character in a little level.
   Training room – the classic single screen with the dummy.
   Platforms     – ledges to jump onto and walk off, so jump arcs and landings get a real test.
   Top-down      – walk in eight directions; front, back and ¾ views are used when you have them.
   Sparring partner – a tinted copy of your character that walks up and attacks. Hits use the same
   hurtboxes and hitboxes the exports carry, so what lands here lands in the game. */
var ARENA = { plats: [], bg: null, bgKey: '', jump: null, fall: false, vy: 0, prevFeet: 0, home: null, sets: {}, pView: null, rival: null, hp: 100, hitDone: new Set(), swing: 0, pBoxes: null };
const RIVAL_TINT = [236, 110, 96, 0.38];
const arenaOn = () => APP.mode === 'play' && (SET.arena !== 'room' || SET.rival);

/* ---------- views while playing ---------- */
function useView(v) {
  if (!v || v === VIEWS.cur || !VIEWS.list[v]) return;
  stashView(); applyViewState(VIEWS.list[v]); VIEWS.cur = v;
}
/* the moves as the given view plays them (front and back views step in place) */
function animsFor(v) {
  if (typeof FLIP === 'object' && FLIP.on) return ANIM;   // sheet characters: the camera set decides, not views
  const key = v === 'front' || v === 'back' ? 'fb' : 'side';
  if (ARENA.sets[key]) return ARENA.sets[key];
  const was = VIEWS.cur; useView(v); useAnims(BT.id); ARENA.sets[key] = { ...ANIM }; useView(was); useAnims(BT.id);
  return ARENA.sets[key];
}
function setActorView(ctl, v) { if (!v || !VIEWS.list[v]) return; ctl.view = v; const set = animsFor(v); if (ctl.anim && set[ctl.anim.id]) ctl.anim = set[ctl.anim.id]; }
/* back to the view you had before playing */
function arenaLeave() {
  if (typeof flipArenaLeave === 'function') flipArenaLeave();
  if (ARENA.home && ARENA.home !== VIEWS.cur && VIEWS.list[ARENA.home]) { const h = ARENA.home; ARENA.home = null; switchView(h); } else ARENA.home = null;
  ARENA.sets = {};
}

/* ---------- jumping and platforms ---------- */
function jumpInfo() {
  const A = ANIM.jump; if (!A) return null;
  const tc = makeCtl(90); tc.anim = A; tc.face = 1; tc.place = { x: 0, y: 0 }; const ys = [];
  let minY = 0, tApex = 0; const N = 80;
  for (let i = 0; i <= N; i++) { const t = A.dur * i / N, P = evalPose(tc, t, SET.I, true); ys.push([t, P.y]); if (P.y < minY) { minY = P.y; tApex = t; } }
  if (-minY < 2) return null;
  let tLand = A.dur; for (const [t, y] of ys) if (t > tApex && y > -0.5 * U) { tLand = t; break; }
  const h = -minY, td = Math.max(0.08, tLand - tApex);
  return { h, tApex, tLand, g: 2 * h / (td * td), fallT: tApex + (tLand - tApex) * 0.35 };
}
function buildPlatforms() {
  const d = APP.dims, B = APP.S.body, W = d.W; const ji = ARENA.jump = jumpInfo(); const h = ji ? ji.h : B.h * 0.35;
  const w = Math.max(B.w * 1.3, W * 0.25), y1 = Math.round(d.ground - h * 0.62), y2 = Math.round(d.ground - h * 1.22);
  ARENA.plats = [{ x0: Math.round(W * 0.03), x1: Math.round(W * 0.03 + w), y: y1 }, { x0: Math.round(W / 2 - w / 2), x1: Math.round(W / 2 + w / 2), y: y2 }, { x0: Math.round(W * 0.97 - w), x1: Math.round(W * 0.97), y: y1 }];
}
const footW = () => APP.S.body.w * 0.22;   // how far the feet reach either side of the pivot
function supportAt(x, y) {
  if (Math.abs(y - APP.dims.ground) < 0.5) return true; const f = footW();
  return ARENA.plats.some(p => Math.abs(p.y - y) < 0.5 && x >= p.x0 - f && x <= p.x1 + f);
}
function landingBetween(x, yFrom, yTo) {   // the highest surface crossed while moving down from yFrom to yTo
  let best = null; const g = APP.dims.ground, f = footW();
  for (const p of ARENA.plats) if (x >= p.x0 - f && x <= p.x1 + f && p.y > yFrom + 0.01 && p.y <= yTo) best = best == null ? p.y : Math.min(best, p.y);
  if (g > yFrom + 0.01 && g <= yTo) best = best == null ? g : Math.min(best, g);
  return best;
}
/* called from playLogic before the frame's events fire */
function platformStep(dt) {
  const c = play.ctl, ji = ARENA.jump; if (!ji || !ANIM.jump) return;
  const x = c.place.x;
  if (ARENA.fall) {
    ARENA.vy += ji.g * dt; const y1 = c.place.y + ARENA.vy * dt, land = landingBetween(x, c.place.y, y1);
    if (land != null) { c.place.y = land; ARENA.fall = false; ARENA.vy = 0; if (play.state === 'jump') { play.t = ji.tLand; } }
    else { c.place.y = y1; if (play.state === 'jump') { play.t = ji.fallT; c.lastT = ji.fallT; } }
    return;
  }
  if (play.state === 'jump') {
    const P = evalPose(c, play.t, SET.I, true), feet = c.place.y + P.y, prev = ARENA.prevFeet; ARENA.prevFeet = feet;
    if (play.t > ji.tApex && feet > prev) { const land = landingBetween(x, prev, feet); if (land != null && land < c.place.y - 0.5) { c.place.y = land; play.t = Math.max(play.t, ji.tLand); return; } }
    if (play.t >= ji.tLand && !supportAt(x, c.place.y)) { ARENA.fall = true; ARENA.vy = ji.g * (ji.tLand - ji.tApex) * 0.6; play.t = ji.fallT; c.lastT = ji.fallT; }
    return;
  }
  ARENA.prevFeet = c.place.y;
  if (!supportAt(x, c.place.y)) {   // walked off a ledge (or got knocked off one)
    ARENA.fall = true; ARENA.vy = 0;
    if (LOCO.has(play.state) || play.state === 'block') { playStart('jump', 0.06); play.t = ji.fallT; c.lastT = ji.fallT; }
  }
}

/* ---------- top-down ---------- */
const TD_DIRS = ['right', 'downright', 'down', 'downleft', 'left', 'upleft', 'up', 'upright'];
function tdBounds() { const d = APP.dims, B = APP.S.body; return { x0: B.w * 0.45, x1: d.W - B.w * 0.45, y0: Math.round(d.H * 0.4 + B.h * 0.1), y1: d.ground }; }
/* pick the view and facing for a direction of travel */
function tdFacing(ctl, dx, dy) {
  if (!dx && !dy) return;
  const a = Math.atan2(dy, dx), name = TD_DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
  if (typeof FLIP === 'object' && FLIP.on) { ctl.dir = FLIP_TD[name]; if (dx) ctl.face = dx > 0 ? 1 : -1; return; }   // drawn directions
  const D = DIR8.find(r => r[0] === name), v = D ? viewForDir(D[1]) : null;
  if (v === 'front' || v === 'back') { setActorView(ctl, v); ctl.face = 1; }   // front and back art is drawn facing the camera
  else if (v === 'fq' || v === 'bq') { setActorView(ctl, v); ctl.face = D[2]; }
  else { if (VIEWS.list.side) setActorView(ctl, 'side'); if (dx) ctl.face = dx > 0 ? 1 : -1; }
}
/* top-down: the move for a direction of travel. With the sparring partner (and a character that can back away)
   you keep facing it: toward it walks or runs, away backs off, sideways sidesteps to his left or right. */
function tdMove(c, dx, dy) {
  const loco = play.keys.run && ANIM.run ? 'run' : 'walk', R = ARENA.rival;
  if (!ANIM.walk_back || !R || ['death', 'dissolve'].includes(R.state)) { tdFacing(c, dx, dy); return loco; }
  const fx = R.ctl.place.x - c.place.x, fy = (R.ctl.place.y - c.place.y) / 0.7, fl = Math.hypot(fx, fy) || 1, ml = Math.hypot(dx, dy) || 1;
  tdFacing(c, fx, fy); const cos = (fx * dx + fy * dy) / (fl * ml);
  if (cos > 0.5) return loco; if (cos < -0.5) return 'walk_back';
  const left = (fy * dx - fx * dy) > 0;   // his left, facing (fx, fy) on a y-down screen, is (fy, −fx)
  return ANIM[left ? 'shuffle_left' : 'shuffle_right'] ? (left ? 'shuffle_left' : 'shuffle_right') : loco;
}
function topdownLogic(dt) {
  const c = play.ctl, k = play.keys, B = APP.S.body; const dx = (k.right ? 1 : 0) - (k.left ? 1 : 0), dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
  const moving = dx !== 0 || dy !== 0, st = play.state, A = c.anim;
  const done = (!A.loop && play.t >= A.dur) || loopDone(A, st, play.stateT);
  if (LOCO.has(st)) {
    if (play.queue) { const q = play.queue; play.queue = null; playStart(q, 0.1); }
    else if (moving) { const id = tdMove(c, dx, dy); if (st !== id) playStart(id, 0.12); }
    else if (st !== 'idle') playStart('idle', 0.18);
  } else if (isStun(st) && play.stateT > 2.6) playStart('idle', 0.2);
  else if (loopHold(A, st) && moving) playStart(tdMove(c, dx, dy), 0.12);
  else if (done) {
    if (st === 'death' || st === 'dissolve') playRevive(A);
    else if (play.queue) { const q = play.queue; play.queue = null; playStart(q, 0.1); }
    else playStart(moving ? tdMove(c, dx, dy) : 'idle', 0.14);
  }
  const A2 = c.anim; play.t += dt * SET.speed; play.stateT += dt;
  if (A2.loop && play.t >= A2.dur) play.t %= A2.dur; if (!A2.loop) play.t = Math.min(play.t, A2.dur);
  c.blendT += dt;
  if (LOCO.has(play.state) && play.state !== 'idle' && moving) {
    const L = Math.hypot(dx, dy), sp = moveSpeed(ANIM[play.state]), bd = tdBounds();
    c.place.x = clamp(c.place.x + dx / L * sp * dt, bd.x0, bd.x1); c.place.y = clamp(c.place.y + dy / L * sp * 0.7 * dt, bd.y0, bd.y1);
  }
  stepPlayWorld(dt);
  advanceTo(c, play.t, envPlay(), dt);
}

/* ---------- the sparring partner ---------- */
function attackList() { return ANIMS.filter(A => A.events.some(e => (e.type === 'impact' || e.dmg) && (e.at || A.flip)) && !['death', 'dissolve', 'teleport'].includes(A.id)); }
function makeRival() {
  const d = APP.dims, c = makeCtl(31); c.face = -1; c.view = VIEWS.cur;
  c.place = SET.arena === 'topdown' ? { x: Math.round(d.W * 0.75), y: Math.round((tdBounds().y0 + d.ground) / 2) } : { x: Math.round(d.W * 0.72), y: d.ground };
  c.anim = ARENA.guest?.moves.idle || ANIM.idle;
  return { ctl: c, state: 'idle', t: 0, stateT: 0, hp: 100, cd: 1.2, rng: mulberry(17), boxes: null, hitDone: new Set(), swing: 0 };
}
function rivalStart(id, blend = 0.12) {
  const R = ARENA.rival, c = R.ctl, set = ARENA.guest?.moves || animsFor(c.view);
  if (!set[id] && ARENA.guest) { if (!R.hp) R.hp = 100; id = 'idle'; }
  if (!set[id]) return;
  if (c.pose && blend > 0) { c.prevPose = { ...c.pose }; c.blendDur = blend; c.blendT = 0; } else c.prevPose = null;
  c.anim = set[id]; R.t = 0; R.stateT = 0; c.lastT = -1e-6; R.state = id; R.swing++;
}
function rivalLogic(dt) {
  const R = ARENA.rival; if (!R) return; if (ARENA.guest) return guestLogic(R, dt); const c = R.ctl, p = play.ctl, B = APP.S.body, td = SET.arena === 'topdown';
  useView(c.view);
  const A = c.anim, done = (!A.loop && R.t >= A.dur) || loopDone(A, R.state, R.stateT), dx = p.place.x - c.place.x, dy = td ? p.place.y - c.place.y : 0, dist = Math.abs(dx);
  const reach = B.w * 0.85, lined = !td || Math.abs(dy) < B.h * 0.08, playerDown = ['death', 'dissolve', 'assemble', 'knockdown'].includes(play.state);
  const above = !td && p.place.y < c.place.y - 2;
  if (LOCO.has(R.state)) {
    R.cd -= dt;
    const wantMove = !playerDown && !above && (dist > reach || !lined);
    if (wantMove) { if (td) tdFacing(c, Math.abs(dx) > reach * 0.7 ? Math.sign(dx) : 0, lined ? 0 : Math.sign(dy)); else c.face = Math.sign(dx) || c.face; if (R.state !== 'walk') rivalStart('walk', 0.14); }
    else if (!playerDown && !above && R.cd <= 0) {
      if (!td) c.face = Math.sign(dx) || c.face; else tdFacing(c, Math.sign(dx) || c.face, 0);
      const list = attackList(); if (list.length) { rivalStart(list[Math.floor(R.rng() * list.length)].id, 0.1); R.cd = 0.9 + R.rng() * 1.4; }
    } else if (R.state !== 'idle') rivalStart('idle', 0.18);
  } else if (done) {
    if (A.rootX) { const d = A.rootX * U; c.place.x = clamp(c.place.x + d * c.face, B.w * 0.45, APP.dims.W - B.w * 0.45); if (c.pose) { c.pose.x -= d; c.pose.fLx -= d; c.pose.fRx -= d; } }
    if (R.state === 'death' || R.state === 'dissolve') { if (animsFor(c.view).assemble) { rivalStart('assemble', 0); R.hp = 100; } else if (R.stateT >= A.dur / SET.speed + 1.2) { rivalStart('idle', 0.2); R.hp = 100; } }
    else rivalStart('idle', 0.16);
  } else if (isStun(R.state) && R.stateT > 2) rivalStart('idle', 0.2);
  const A2 = c.anim; R.t += dt * SET.speed; R.stateT += dt;
  if (A2.loop && R.t >= A2.dur) R.t %= A2.dur; if (!A2.loop) R.t = Math.min(R.t, A2.dur);
  c.blendT += dt;
  if (R.state === 'walk') {
    const sp = moveSpeed(A2) * 0.85;
    if (td) { const L = Math.hypot(dist > reach * 0.7 ? dx : 0, lined ? 0 : dy) || 1; const bd = tdBounds(); c.place.x = clamp(c.place.x + (dist > reach * 0.7 ? dx : 0) / L * sp * dt, bd.x0, bd.x1); c.place.y = clamp(c.place.y + (lined ? 0 : dy) / L * sp * 0.7 * dt, bd.y0, bd.y1); }
    else c.place.x = clamp(c.place.x + c.face * sp * dt, B.w * 0.45, APP.dims.W - B.w * 0.45);
  }
  advanceTo(c, R.t, { ...envPlay(), onEvent: null }, dt);
  useView(p.view);
}
/* hitboxes against hurtboxes, both ways */
const boxHit = (a, b) => a && b && a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
function resolveArenaHits() {
  const R = ARENA.rival; if (!R || !R.boxes || !ARENA.pBoxes) return; const td = SET.arena === 'topdown', B = APP.S.body;
  const P = { ctl: play.ctl, boxes: ARENA.pBoxes, swing: ARENA.swing, done: ARENA.hitDone, state: play.state, player: true };
  const Q = { ctl: R.ctl, boxes: R.boxes, swing: R.swing, done: R.hitDone, state: R.state, player: false };
  for (const [atk, def] of [[P, Q], [Q, P]]) {
    const rowOk = !td || Math.abs(atk.ctl.place.y - def.ctl.place.y) <= B.h * 0.12;
    if ((def.player && COMBAT.dodge > 0) || ['death', 'dissolve', 'assemble'].includes(def.state)) continue;
    for (const h of atk.boxes.hit) {
      if (!rowOk && h.type !== 'projectile') continue;
      const key = `${atk.swing}:${h.ev}`; if (atk.done.has(key) || !boxHit(h.box, def.boxes.hurt)) continue;
      atk.done.add(key); const [a, b] = h.damage || [10, 20], rng = play.rng; let dmg = Math.round((a + rng() * (b - a)) * SET.I);
      const dir = Math.sign(def.ctl.place.x - atk.ctl.place.x) || atk.ctl.face, blocking = def.state === 'block' && def.ctl.face === -dir;
      if (blocking) dmg = Math.round(dmg * 0.15);
      const hpKey = def.player ? ARENA : R; hpKey.hp = Math.max(0, hpKey.hp - dmg);
      play.pops.push({ x: h.box[0] + h.box[2] / 2, y: h.box[1], txt: blocking ? `${dmg} · block` : String(dmg), age: 0, big: dmg >= 30 });
      def.ctl.place.x = clamp(def.ctl.place.x + dir * B.w * (blocking ? 0.05 : 0.14) * (h.push || 1), B.w * 0.45, APP.dims.W - B.w * 0.45);
      const moves = def.player ? ANIM : ARENA.guest?.moves || ANIM;
      const react = hpKey.hp <= 0 ? (moves.death ? 'death' : 'hurt') : !blocking && dmg >= 30 && moves.knockdown ? 'knockdown' : blocking ? null : 'hurt';
      if (react) { if (def.player) playStart(react, 0.03); else rivalStart(react, 0.03); if (def.player && react === 'death') ARENA.hp = 0; }
      if (def.player && react === 'death') setTimeout(() => { ARENA.hp = 100; }, 2600);
      if (!def.player && react === 'death') { const cheer = ['celebrate', 'victory', 'cheer'].find(id => ANIM[id] && !ANIM[id].driven); if (cheer) play.queue = cheer; }
      atk.ctl.sim.shake(2 + dmg / 12, 0.2);
    }
  }
}

/* ---------- drawing ---------- */
function arenaBackdrop() {
  const d = APP.dims, key = `${SET.arena}|${SET.bg}|${d.W}x${d.H}|${ARENA.plats.map(p => p.x0 + ',' + p.y).join(';')}`;
  if (ARENA.bgKey === key && ARENA.bg) return ARENA.bg;
  const c = document.createElement('canvas'); c.width = d.W; c.height = d.H; const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
  const u = Math.max(1, Math.round(U * 2));
  if (SET.arena === 'topdown') {
    const bd = tdBounds(), wall = bd.y0 - Math.round(APP.S.body.h * 0.55), tile = Math.max(8, Math.round(APP.S.body.w * 0.34));
    x.fillStyle = '#2a2530'; x.fillRect(0, 0, d.W, d.H);
    for (let ty = 0; ty * tile < d.H; ty++) for (let tx = 0; tx * tile < d.W; tx++) { const h = hash2(tx, ty, 3); x.fillStyle = h < 0.33 ? '#4a4452' : h < 0.66 ? '#453f4d' : '#504a58'; x.fillRect(tx * tile, ty * tile, tile - u, tile - u); }
    x.fillStyle = '#231f2a'; x.fillRect(0, 0, d.W, Math.max(0, wall));
    const bh = Math.max(6, Math.round(tile * 0.5)), bw = bh * 2;
    for (let yy = 0; yy < wall; yy += bh) for (let xx = (yy / bh) % 2 ? -bw / 2 : 0; xx < d.W; xx += bw) { x.fillStyle = hash2(xx, yy, 5) < 0.5 ? '#3a3342' : '#352f3d'; x.fillRect(xx, yy, bw - u, bh - u); }
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, wall, d.W, Math.round(tile * 0.4));
  } else {
    x.drawImage(APP.bgCanvas, 0, 0);
    for (const p of ARENA.plats) {
      const th = Math.max(6, Math.round(APP.S.body.h * 0.07)), w = p.x1 - p.x0;
      x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(p.x0 + u * 2, p.y + th, w - u * 4, u * 2);
      x.fillStyle = '#2a2530'; x.fillRect(p.x0, p.y, w, th);
      x.fillStyle = '#5a5262'; x.fillRect(p.x0 + u, p.y + u, w - u * 2, th - u * 2);
      x.fillStyle = '#7d7488'; x.fillRect(p.x0 + u, p.y + u, w - u * 2, u);
      const seg = Math.max(8, Math.round(th * 1.8)); x.fillStyle = '#2a2530'; for (let sx = p.x0 + seg; sx < p.x1 - u; sx += seg) x.fillRect(sx, p.y + u * 2, u, th - u * 3);
    }
  }
  ARENA.bg = c; ARENA.bgKey = key; return c;
}
function drawBars() {
  if (!ARENA.rival) return; const d = VIEW.dpr, W = view.width, pad = 14 * d, top = 48 * d, bw = Math.min(W * 0.34, 240 * d), bh = 9 * d;   // below the HUD line
  const bar = (x, hp, col, label, right) => {
    vctx.fillStyle = 'rgba(8,8,12,.72)'; vctx.fillRect(x - 3 * d, top - 3 * d, bw + 6 * d, bh + 22 * d);
    vctx.fillStyle = '#2a2530'; vctx.fillRect(x, top, bw, bh); vctx.fillStyle = col; const w = bw * hp / 100; vctx.fillRect(right ? x + bw - w : x, top, w, bh);
    vctx.font = `600 ${11 * d}px 'Instrument Sans', sans-serif`; vctx.fillStyle = '#F1ECF7'; vctx.textAlign = right ? 'right' : 'left'; vctx.fillText(`${label} · ${Math.ceil(hp)}`, right ? x + bw : x, top + bh + 13 * d);
  };
  vctx.save(); vctx.setTransform(1, 0, 0, 1, 0, 0); bar(pad, ARENA.hp, '#6ED39A', 'You', false); bar(W - pad - bw, ARENA.rival.hp, '#EC6E60', ARENA.guest ? $('opponent').selectedOptions[0].text.slice(0,24) : 'Sparring partner', true); vctx.restore();
}
/* draw every actor, farthest first, and take each one's boxes as it is drawn */
function arenaRender() {
  const p = play.ctl, R = ARENA.rival, dm = play.dummy, td = SET.arena === 'topdown';
  const items = [{ kind: 'player', ctl: p, y: p.place.y }];
  if (R) items.push({ kind: 'rival', ctl: R.ctl, y: R.ctl.place.y });
  if (SET.dummy && dm) items.push({ kind: 'dummy', y: td ? dm.ground : -1e9 });
  items.sort((a, b) => a.y - b.y || (a.kind === 'player' ? 1 : -1));
  BUF.u32.fill(0); BUF.gn = 0;
  for (const it of items) {
    if (it.kind === 'dummy') { drawDummy(BUF, dm); continue; }
    if (it.kind === 'rival' && ARENA.guest) { drawGuest(R); continue; }
    const c = it.ctl, isP = it.kind === 'player'; useView(c.view);
    c.te = isP ? play.t : R.t; c.pose = evalPose(c, c.te, SET.I);
    renderScene(BUF, c, { ...envPlay(), keep: true, dummy: null, tint: isP ? null : RIVAL_TINT });
    const b = frameBoxes(c, c.anim, c.te); if (isP) ARENA.pBoxes = b; else R.boxes = b;
  }
  useView(p.view);
  resolveArenaHits();
  const sh = p.sim.shakeAt(); present(BUF, sh, arenaBackdrop());
  if (SET.boxes) { for (const b of [ARENA.pBoxes, R && R.boxes]) if (b) { const s = VIEW.s; vctx.save(); vctx.lineWidth = 1.5 * VIEW.dpr; if (b.hurt) { vctx.strokeStyle = 'rgba(90,190,255,.95)'; vctx.strokeRect(b.hurt[0] * s, b.hurt[1] * s, b.hurt[2] * s, b.hurt[3] * s); } for (const h of b.hit) { vctx.strokeStyle = 'rgba(255,80,70,1)'; vctx.strokeRect(h.box[0] * s, h.box[1] * s, h.box[2] * s, h.box[3] * s); } vctx.restore(); } }
  drawBars();
  return sh;
}

/* ---------- panel ---------- */
const ARENA_HINT = {
  room: 'One screen with the training dummy.',
  platforms: 'Jump onto the ledges and walk off them: a quick check that jumps reach and landings read well.',
  topdown: 'Arrow keys or WASD move in eight directions. Add front, back and ¾ views in the Sprite panel and they are used as you turn.'
};
function arenaReset() {
  const d = APP.dims; ARENA.fall = false; ARENA.vy = 0; ARENA.hp = 100; ARENA.hitDone.clear(); ARENA.sets = {}; ARENA.bg = null;
  if (typeof flipArenaSet === 'function') flipArenaSet();   // sheet characters use the camera set that suits the stage
  if (!ARENA.home) ARENA.home = VIEWS.cur;
  play.ctl.view = VIEWS.cur;
  if (SET.arena === 'platforms') buildPlatforms(); else ARENA.plats = [];
  if (SET.arena === 'topdown') { const bd = tdBounds(); play.ctl.place = { x: Math.round(d.W * 0.3), y: Math.round((bd.y0 + bd.y1) / 2) }; if (play.dummy) { play.dummy.x = Math.round(d.W * 0.55); play.dummy.ground = Math.round(bd.y0 + (bd.y1 - bd.y0) * 0.25); } }
  else if (play.dummy) play.dummy.ground = d.ground;
  ARENA.rival = SET.rival ? makeRival() : null;
  const sheetTd = typeof FLIP === 'object' && FLIP.on && SET.arena === 'topdown';
  $('arenaHint').textContent = (sheetTd ? `Arrow keys or WASD move in eight directions, drawn from the ${esc(flipCur().label.toLowerCase())} sheets.` : ARENA_HINT[SET.arena]) + (SET.arena === 'platforms' && !ARENA.jump ? ' This character has no jump, so the ledges are out of reach.' : '');
  $('segArena').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === SET.arena ? 'true' : 'false'));
  $('cRival').checked = !!SET.rival;
  if (!window.sparringOnly) resetCombat();
}
$('segArena').querySelectorAll('button').forEach(b => b.onclick = () => { if (SET.arena === b.dataset.v) return; SET.arena = b.dataset.v; saveSettings(); arenaLeave(); setMode('play'); });
$('cRival').onchange = e => { SET.rival = e.target.checked; saveSettings(); ARENA.rival = SET.rival ? makeRival() : null; ARENA.hp = 100; };
