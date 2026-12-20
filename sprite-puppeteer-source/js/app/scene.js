'use strict';
/* App state, settings, controller (pose evaluation, events), scene rendering, backdrops, dummy. */
/* ================= app state ================= */
const SET = { speed: 1, I: 1, glow: 1, stepped: true, smear: true, fx: true, bones: false, face: 1, bg: 'checker', fps: 12, scale: 1, which: 'one', expFx: true, weights: true, soft: 2, rigPreview: false, dummy: true, px: 'auto', bgKey: 'edge', anim: 'idle', mode: 'animate', stiff: 0.35, flutter: 1, detail: '420', colors: 'keep', hitStop: 0.08, overshoot: 0.35, follow: 0.5, rotsprite: 'auto', clean: true, outline: 'off', onion: 0, paths: true, autoFace: true, dirs: 'view', viewSteps: true, boxes: false, format: 'sheet', arena: 'room', rival: false };
const APP = { S: null, rig: null, mesh: null, ver: 0, mode: 'animate', defaultJ: null, dims: null, bgCanvas: null, cache: new Map(), isSample: false, baseName: 'golem' };
let U = 1;                 // sprite size unit (sample golem = 1)
const STORE_KEY = 'sprite-puppeteer:v1';
try { const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); if (s) for (const k of ['speed', 'I', 'glow', 'stepped', 'smear', 'fx', 'bones', 'bg', 'fps', 'scale', 'which', 'selectedMoves', 'expFx', 'weights', 'soft', 'dummy', 'anim', 'mode', 'stiff', 'flutter', 'detail', 'colors', 'hitStop', 'overshoot', 'follow', 'rotsprite', 'clean', 'outline', 'onion', 'paths', 'autoFace', 'dirs', 'viewSteps', 'boxes', 'format', 'arena', 'rival']) if (k in s) SET[k] = s[k]; if (s && s.styles) Object.assign(VSEL, s.styles); } catch (e) { }
/* Settings version 2 made the checkerboard the default stage. Settings were always saved whole, so a 'crypt'
   nobody picked looks the same as one somebody did: everyone moves to the checkerboard once, and can switch back. */
try { const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); if (s && !(s.v >= 2)) SET.bg = 'checker'; } catch (e) { }
SET.v = 2;
function syncAnimOpts() { ANIM_OPTS.hitStop = SET.hitStop; ANIM_OPTS.overshoot = SET.overshoot; }
syncAnimOpts();
function saveSettings() { if (window.sparringOnly) return; try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...SET, styles: VSEL })); } catch (e) { } }

function pivot() { const B = APP.S.body; return [Math.round((B.x0 + B.x1) / 2), APP.S.ground]; }
function stageDims(mode, cont) {
  const B = APP.S.body; const bw = B.w, bh = B.h;
  const Hmin = Math.round(bh * 1.8);
  let Wmin = mode === 'play' ? Math.round(Math.max(bw * 3.4, bh * 2.7)) : Math.round(Math.max(bw * 2.0, bh * 1.3));
  // the arena levels need room: platforms to jump onto, or floor depth to walk around in
  const ar = mode === 'play' ? SET.arena : 'room';
  const jh = ar === 'platforms' && typeof jumpInfo === 'function' ? ((jumpInfo() || {}).h || bh * 0.4) : 0;
  let HminA = ar === 'platforms' ? Math.round(bh * 1.9 + jh * 1.35) : ar === 'topdown' ? Math.round(bh * 2.7) : Hmin;
  if (ar !== 'room') Wmin = Math.round(Math.max(bw * 4.4, bh * 3.2));
  let below = Math.max(6, Math.round(bh * 0.13));
  const fe = typeof FLIP === 'object' && FLIP.on && FLIP.ext;   // sheet frames: room for the widest cell and the feet below the pivot
  if (fe) { Wmin = Math.max(Wmin, 2 * fe.x + 8, fe.proj ? Math.round(bh * 2 * (FLIP_THROW + 0.75)) : 0); below = Math.max(below, fe.down + 2); HminA = Math.max(HminA, fe.up + below + 8); }
  let W = Wmin, H = HminA, s = 1;
  if (cont && cont.w > 0 && cont.h > 0) {
    s = Math.min(cont.w / Wmin, cont.h / HminA); if (s >= 3) s = Math.floor(s);
    W = Math.max(Wmin, Math.floor(cont.w / s)); H = Math.max(HminA, Math.floor(cont.h / s));
  }
  const ground = H - below;
  return { W, H, Wmin, Hmin: HminA, ground, s, px: mode === 'play' ? Math.round(W * 0.34) : Math.round(W / 2) };
}
function frameStep(A) { if (A.flip) return A.dur / A.flip.frames; const fs = SET.speed / SET.fps; if (!A.loop) return fs; const N = Math.max(1, Math.round(A.dur / fs)); return A.dur / N; }
function frameCount(A) { if (A.flip) return A.flip.frames; const fs = SET.speed / SET.fps; return A.loop ? Math.max(1, Math.round(A.dur / fs)) : Math.floor(A.dur / fs + 1e-6) + 1; }

/* ================= controller ================= */
function makeCtl(seed) { return { anim: ANIM.idle, t: 0, te: 0, lastT: -1e-6, sim: new Sim(seed), face: 1, place: { x: 0, y: 0 }, prevPose: null, blendDur: 0, blendT: 0, pose: null, glowPts: [], lastF: null }; }
const SWAP_ARMS = [['uarmL', 'uarmR'], ['farmL', 'farmR'], ['handL', 'handR']];
const SWAP_J = { haR: 'haL', haL: 'haR', elR: 'elL', elL: 'elR', farmR: 'farmL', farmL: 'farmR', uarmR: 'uarmL', uarmL: 'uarmR' };
/* attacks are authored for a weapon in the screen-right hand; mirror arm channels when it sits in the left */
function handSwap(A) { return BT.hands && APP.rig && APP.rig.mainHand === 'L' && A.handed; }
const hj = (A, name) => (name && handSwap(A) && SWAP_J[name]) || name;
function evalPose(ctl, t, I, noBlend) {
  const A = ctl.anim; let P = Object.assign(BT.p0(), A.pose(clamp(t, 0, A.dur), I));
  if (handSwap(A)) for (const [a, b] of SWAP_ARMS) { const v = P[a]; P[a] = P[b]; P[b] = v; }
  if (BT.limits) for (const k in BT.limits) if (P[k] != null) { const [lo, hi] = BT.limits[k]; P[k] = clamp(wrapA(P[k]), lo, hi); }
  if (BT.hover) P.y += BT.hover;
  for (const k of BT.scaleKeys) P[k] *= U;
  P.face = ctl.face * P.turn;
  if (!noBlend && ctl.prevPose && ctl.blendT < ctl.blendDur) P = lerpPose(ctl.prevPose, P, Ease.io(ctl.blendT / ctl.blendDur));
  return P;
}
function fxCtx(ctl, env, F, P) {
  const S = APP.S, J = APP.rig.J; const sim = ctl.sim;
  const hip = jointPos(F, J, BT.chest[0]), neck = jointPos(F, J, BT.chest[1]);
  return {
    U, I: env.I, rng: sim.rng, face: P.face >= 0 ? 1 : -1, tint: S.glowTint, ground: ctl.place.y, pivotX: ctl.place.x + P.x * P.face * 0.5,
    chest: [(hip[0] + neck[0]) / 2, hip[1] * 0.4 + neck[1] * 0.6],
    rock: () => S.rockCols[Math.floor(sim.rng() * S.rockCols.length)],
    burst: n => { const pts = ctl.glowPts; if (!pts.length) return; for (let i = 0; i < n; i++) { const p = pts[Math.floor(sim.rng() * pts.length)]; sim.add({ type: 'spark', x: p[0], y: p[1], vx: (sim.rng() - .5) * 120 * U, vy: -(60 + sim.rng() * 160) * U, g: 40 * U, col: pack(...S.glowTint), hot: pack(255, 255, 255), s: 1, ph: sim.rng() * 9, age: 0, life: 0.5 + sim.rng() * 0.6 }); } }
  };
}
function advanceTo(ctl, te, env, dtReal) {
  if (ctl.anim?.flip && APP.mode === 'play' && !env.export) syncSheetController(ctl);
  const A = ctl.anim, from = ctl.lastT; const J = APP.rig.J, pv = pivot();
  ctl.sim.fxOn = env.fx;
  const fire = e => {
    const Pe = evalPose(ctl, e.t, env.I, true); const F = finalMats(Pe, J, pv, ctl.place);
    const pos = e.manual ? [ctl.place.x + (e.x || 0), ctl.place.y + (e.y || 0)] : A.flip ? flipEventPos(ctl, e) : e.at ? jointPos(F, J, hj(A, e.at)) : [ctl.place.x, ctl.place.y];
    const h = FX[e.type]; if (h) h(ctl.sim, e, pos, fxCtx(ctl, env, F, Pe));
    if (env.onEvent) env.onEvent(e, pos, ctl);
  };
  if (A.events.length) {
    if (A.loop && te < from) { for (const e of A.events) if (e.t > from) fire(e); for (const e of A.events) if (e.t >= 0 && e.t <= te) fire(e); }
    else for (const e of A.events) if (e.t > from && e.t <= te) fire(e);
  }
  if (A.emit && env.fx && dtReal > 0) {
    const r = A.emit(te);
    if (r > 0 && ctl.glowPts.length) {
      const sim = ctl.sim; sim.emitAcc += r * dtReal;
      while (sim.emitAcc >= 1) { sim.emitAcc--; const p = ctl.glowPts[Math.floor(sim.rng() * ctl.glowPts.length)]; sim.add({ type: 'spark', x: p[0], y: p[1], vx: (sim.rng() - .5) * 30 * U, vy: -(30 + sim.rng() * 90) * U, g: -20 * U, col: pack(...APP.S.glowTint), hot: pack(255, 255, 255), s: 1, ph: sim.rng() * 9, age: 0, life: 0.6 + sim.rng() * 0.6 }); }
    }
  }
  if (A.gather && env.fx && dtReal > 0) {
    const r = A.gather(te);
    if (r > 0) {
      const Pe = evalPose(ctl, te, env.I, true); const F = finalMats(Pe, J, pv, ctl.place); const hnd = jointPos(F, J, hj(A, A.gatherAt || 'haR'));
      const sim = ctl.sim; sim.emitAcc += r * dtReal;
      while (sim.emitAcc >= 1) { sim.emitAcc--; const a = sim.rng() * TAU, R = (28 + sim.rng() * 30) * U, life = 0.35 + sim.rng() * 0.2; sim.add({ type: 'spark', x: hnd[0] + Math.cos(a) * R, y: hnd[1] + Math.sin(a) * R, vx: -Math.cos(a) * R / life, vy: -Math.sin(a) * R / life, g: 0, col: pack(...APP.S.glowTint), hot: pack(255, 255, 255), s: 1, ph: sim.rng() * 9, age: 0, life }); }
    }
  }
  if (APP.mesh.cloth.length) { const Pe = evalPose(ctl, te, env.I); updateCloth(ctl, finalMats(Pe, J, pv, ctl.place), dtReal, APP.rig, Pe.wind * Math.sign(Pe.face || 1)); }
  if (dtReal > 0) ctl.sim.advance(dtReal, ctl.place.y, U);
  ctl.lastT = te;
}
function clothInfo(ctl, env) {
  if (!APP.mesh.cloth.length) return null;
  const A = ctl.anim; let phase;
  if (env.loopPhase && A.loop) { const n = Math.max(1, Math.round(A.dur / env.speed * 1.1)); phase = TAU * n * ctl.te / A.dur; }
  else phase = TAU * 1.1 * (ctl.clothT || 0);
  return { st: ctl.cloth, phase, amp: (APP.rig.flutter ?? 1) * 1.3 * U, floor: ctl.place.y };
}
/* patch Sim.add to respect the fx toggle */
{ const add = Sim.prototype.add; Sim.prototype.add = function (o) { if (this.fxOn === false) return; add.call(this, o); }; }

function islandBob(t, A) {
  const isl = APP.S.islands; if (!isl.length) return null;
  const per = A.loop ? A.dur / Math.max(1, Math.round(A.dur / 1.7)) : 1.7;
  const o = new Float32Array(isl.length * 2);
  for (let i = 0; i < isl.length; i++) { const a = isl[i]; o[i * 2] = Math.sin(t / per * TAU + a.ph) * 0.6 * U; o[i * 2 + 1] = Math.sin(t / per * TAU * (a.amp > 1 ? 2 : 1) + a.ph * 1.3) * 1.8 * U * a.amp; }
  return o;
}
function trailCols(mesh) {
  if (mesh.qtrail) return mesh.qtrail;
  const T = APP.S.glowTint; const out = new Uint32Array(mesh.nQ);
  for (let q = 0; q < mesh.nQ; q++) { const c = mesh.qcol[q]; const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255; out[q] = pack((r * .45 + T[0] * .55) | 0, (g * .45 + T[1] * .55) | 0, (b * .45 + T[2] * .55) | 0); }
  return (mesh.qtrail = out);
}

/* the whole frame: shadow, sim, smears, character, glow, crumble */
function renderScene(buf, ctl, env) {
  if (ctl.anim && ctl.anim.flip) return flipScene(buf, ctl, env);
  if (!env.keep) buf.u32.fill(0); buf.gn = 0;   // keep: draw over what is there (the arena draws several characters)
  const A = ctl.anim, te = ctl.te, P = ctl.pose, S = APP.S, J = APP.rig.J, mesh = APP.mesh, pv = pivot();
  if (env.dummy) drawDummy(buf, env.dummy);
  if (env.shadow && P.alpha > 0) {
    const B = S.body; const lift = Math.max(0, -P.y); const k = clamp(1 - lift / (B.h * 0.55), 0.35, 1);
    ellipse(buf, ctl.place.x + P.x * P.face * 0.5, ctl.place.y - 0.5, B.w * 0.4 * k * P.sx, Math.max(2, B.h * 0.03 * k), pack(0, 0, 0), 0.5 * k);
  }
  if (env.fx) ctl.sim.draw(buf, false, U, S.glowTint);
  let F = null;
  ctl.lastPv = null;
  if (P.alpha > 0) {
    F = finalMats(P, J, pv, ctl.place);
    const bob = islandBob(te, A); const cl = clothInfo(ctl, env);
    if (env.smear && P.trail > 0 && A.trailBones) {
      const only = new Uint8Array(NB); for (const b of A.trailBones) if (BI[hj(A, b)] != null) only[BI[hj(A, b)]] = 1;
      const tc = trailCols(mesh);
      for (const [dt, a] of [[0.06, 0.12], [0.04, 0.2], [0.02, 0.3]]) {
        const Pt = evalPose(ctl, te - dt, env.I, true); const Ft = finalMats(Pt, J, pv, ctl.place);
        rasterQuads(buf, mesh, skinVerts(mesh, Ft, bob, Pt.face, cl), tc, { only, alpha: a, hideL: hiddenLayers() });
      }
    }
    if (env.onion && !env.overlay) for (const o of env.onion) {
      let t2 = te + o.dt; if (A.loop) t2 = ((t2 % A.dur) + A.dur) % A.dur; else if (t2 < -1e-6 || t2 > A.dur + 1e-6) continue;
      const Po = evalPose(ctl, t2, env.I, true); if (Po.alpha <= 0) continue; const Fo = finalMats(Po, J, pv, ctl.place);
      rasterQuads(buf, mesh, skinVerts(mesh, Fo, null, Po.face, null), uniformCols(mesh, o.col), { alpha: o.a, hideL: hiddenLayers() });
    }
    const Pv = skinVerts(mesh, F, bob, P.face, cl, env.overlay ? null : propLag(ctl, te, env, F)); ctl.lastPv = Pv;
    const fst = faceState(A, te, P); fst.eyeArt = hasSlotArt('eyes'); fst.mouthArt = hasSlotArt('mouth');
    let cols = frameColors(mesh, S, P.glow * env.glow, P.flash, env.overlay, env.overlay ? null : fst);
    if (env.tint) cols = tintCols(cols, mesh.nQ, env.tint);
    const po = pixelOpts(), rot = po.rot ? rotSpriteData(S, mesh) : null;
    const vis = { slots: slotFlags(fst), hideL: hiddenLayers() };
    if (env.overlay || (!po.clean && po.outline === 'off')) rasterQuads(buf, mesh, Pv, cols, { alpha: P.alpha, trackGlow: !env.overlay, rot, ...vis });
    else {
      // draw the character on its own layer, tidy it, then lay it over the scene
      const ch = charLayer(buf.W, buf.H);
      rasterQuads(ch, mesh, Pv, cols, { alpha: P.alpha, trackGlow: true, rot, ...vis });
      const gm = ch._gm || (ch._gm = new Uint8Array(ch.W * ch.H)); for (let n = 0; n < ch.gn; n++) gm[ch.glist[n]] = 1;
      cleanCharacter(ch, { clean: po.clean, outline: po.outline, outCol: po.outline === 'add' ? S.outAdd : (S.outCol || S.outAdd), glow: gm });
      for (let n = 0; n < ch.gn; n++) gm[ch.glist[n]] = 0;
      compositeLayer(buf, ch);
    }
    if (!env.overlay && typeof applyPixelFixes === 'function') applyPixelFixes(buf, ctl, A, te, P);
    if (!env.overlay) drawHalo(buf, S.glowTint, 0.32 * P.glow * env.glow);
    const pts = []; const step = Math.max(1, Math.floor(buf.gn / 300));
    for (let n = 0; n < buf.gn; n += step) { const i = buf.glist[n]; pts.push([i % buf.W, Math.floor(i / buf.W)]); }
    ctl.glowPts = pts;
  }
  if (A.special === 'crumble' && te >= A.crumbleT) drawCrumble(buf, getCrumble(ctl, env, 'death'), te - A.crumbleT, ctl.place.x, ctl.place.y);
  if (A.special === 'dissolve' && te >= A.dissolveT) drawDissolve(buf, getCrumble(ctl, env, 'dissolve'), te - A.dissolveT, ctl.place.x, ctl.place.y, S.glowTint);
  if (A.overlay && P.alpha > 0 && F) A.overlay(buf, te, F, ctl);
  if (A.special === 'assemble' && te < A.doneT) { const Fa = getCrumble(ctl, env, 'assemble'); drawCrumble(buf, Fa, Fa.end * (1 - te / A.doneT), ctl.place.x, ctl.place.y); }
  if (env.fx) ctl.sim.draw(buf, true, U, S.glowTint);
  ctl.lastF = F;
}
/* shift every colour toward a tint (the arena's sparring partner) */
let TINT_BUF = new Uint32Array(0);
function tintCols(cols, n, t) {
  if (TINT_BUF.length < n) TINT_BUF = new Uint32Array(n); const [tr, tg, tb, k] = t;
  for (let q = 0; q < n; q++) { const c = cols[q], r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255, l = (r * .3 + g * .59 + b * .11) / 255;
    TINT_BUF[q] = pack(Math.min(255, r + (tr * l * 1.6 - r) * k) | 0, Math.min(255, g + (tg * l * 1.6 - g) * k) | 0, Math.min(255, b + (tb * l * 1.6 - b) * k) | 0); }
  return TINT_BUF;
}
/* layers switched off by the current outfit */
function hiddenLayers() { const L = APP.S.layers; let any = false; const h = new Uint8Array(L.length); for (let k = 0; k < L.length; k++) if (L[k].hidden) { h[k] = 1; any = true; } return any ? h : null; }
/* pixel polish settings for the current sprite */
function pixelOpts() {
  const r = SET.rotsprite === 'on' || (SET.rotsprite === 'auto' && APP.S.colorCount <= 256);
  return { rot: r, clean: !!SET.clean, outline: SET.outline || 'off' };
}
let CHAR_LAYER = null;
function charLayer(W, H) { if (!CHAR_LAYER || CHAR_LAYER.W !== W || CHAR_LAYER.H !== H) CHAR_LAYER = makeBuf(W, H); CHAR_LAYER.gn = 0; return CHAR_LAYER; }
function compositeLayer(buf, ch) {
  const bb = ch.bb; if (!bb || bb[2] < bb[0]) return;
  const x0 = Math.max(0, bb[0] - 1), x1 = Math.min(ch.W - 1, bb[2] + 1), y0 = Math.max(0, bb[1] - 1), y1 = Math.min(ch.H - 1, bb[3] + 1);
  for (let y = y0; y <= y1; y++) { const r = y * ch.W; for (let x = x0; x <= x1; x++) { const v = ch.u32[r + x]; if (v >>> 24) { buf.u32[r + x] = v; ch.u32[r + x] = 0; } } }
  const room = buf.glist.length - buf.gn, n = Math.min(ch.gn, room); if (n > 0) { buf.glist.set(ch.glist.subarray(0, n), buf.gn); buf.gn += n; }
  ch.gn = 0;
}
/* Follow-through: a held weapon trails behind fast swings of its arm, then catches up.
   Worked out from how fast the bone is turning at this instant, so exports stay deterministic. */
function propLag(ctl, te, env, F) {
  const props = APP.mesh.props; if (!props || !props.length || !(SET.follow > 0) || !BT.lagBones) return null;
  const A = ctl.anim, h = 1 / 60; let t0 = te - h; if (t0 < 0) { if (!A.loop) return null; t0 += A.dur; }
  const Fp = finalMats(evalPose(ctl, t0, env.I, true), APP.rig.J, pivot(), ctl.place);
  const out = new Float32Array(props.length * 3); let any = false;
  props.forEach((pr, i) => {
    const b = pr.bone; if (!BT.lagBones.includes(BONES[b].id)) return;
    let d = Math.atan2(F[b][1], F[b][0]) - Math.atan2(Fp[b][1], Fp[b][0]); d = ((d + PI) % TAU + TAU) % TAU - PI;
    const a = clamp(-d / h * 0.02 * SET.follow, -0.4, 0.4); if (Math.abs(a) < 0.01) return;
    const J = APP.rig.J[BONES[b].b], p = M.ap(F[b], J[0], J[1]); out[i * 3] = a; out[i * 3 + 1] = p[0]; out[i * 3 + 2] = p[1]; any = true;
  });
  return any ? out : null;
}
/* snapshot the character in a pose and turn it into a crumble field */
let SNAPBUF = null;
function getCrumble(ctl, env, kind) {
  const key = `${APP.ver}|${kind}|${env.I}|${ctl.face}|${env.glow}|${ANIM.death?.variant}|${ANIM.idle?.variant}`;
  if (APP.cache.has(key)) return APP.cache.get(key);
  const d = APP.dims; if (!SNAPBUF || SNAPBUF.W !== d.W || SNAPBUF.H !== d.H) SNAPBUF = makeBuf(d.W, d.H);
  const tmp = makeCtl(1); tmp.face = ctl.face; tmp.place = { x: d.px, y: d.ground };
  tmp.anim = kind === 'death' ? ANIM.death : kind === 'dissolve' ? ANIM.dissolve : ANIM.idle;
  tmp.te = kind === 'death' ? ANIM.death.crumbleT - 1e-4 : kind === 'dissolve' ? ANIM.dissolve.dissolveT - 1e-4 : 0;
  if (ctl.cloth) tmp.cloth = ctl.cloth.map(c => ({ ...c }));
  tmp.pose = evalPose(tmp, tmp.te, env.I, true); if (kind === 'assemble') tmp.pose.glow = 0.3;
  renderScene(SNAPBUF, tmp, { I: env.I, glow: env.glow, fx: false, smear: false, shadow: false });
  const pix = []; const { W, H, u32, u8 } = SNAPBUF;
  for (let i = 0; i < W * H; i++) if (u8[i * 4 + 3] > 200) pix.push([i % W - d.px, Math.floor(i / W) - d.ground, u32[i]]);
  const F = kind === 'dissolve' ? buildDissolve(pix, U, 55) : buildCrumble(pix, U, kind === 'death' ? 99 : 77);
  if (APP.cache.size > 12) APP.cache.clear();
  APP.cache.set(key, F); return F;
}

/* ================= backdrops ================= */
const BG_FRAME = { crypt: '#0E0D12', checker: '#2A2C31', plain: '#1B1D22', green: '#00B140' };
function hash2(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function buildBackdrop(kind, W, H, ground) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const img = x.createImageData(W, H); const u32 = new Uint32Array(img.data.buffer);
  const hex = h => pack(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
  const put = (px, py, col) => { if (px >= 0 && py >= 0 && px < W && py < H) u32[py * W + px] = col; };
  if (kind === 'green') { u32.fill(hex('#00B140')); }
  else if (kind === 'plain') { u32.fill(hex('#1B1D22')); for (let y = ground; y < H; y++) for (let i = 0; i < W; i++) u32[y * W + i] = y === ground ? hex('#30333B') : hex('#22252B'); }
  else if (kind === 'checker') { const s = Math.max(4, Math.round(8 * U)); const a = hex('#2A2C31'), b = hex('#34373E'); for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) u32[y * W + i] = ((Math.floor(i / s) + Math.floor(y / s)) & 1) ? a : b; }
  else {
    const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const wall = ['#2A2833', '#302E3A', '#27252F', '#2D2B36'].map(rgb), mortar = rgb('#18171D'), hi = rgb('#3B3846'), sh = rgb('#1F1E26');
    const floorA = rgb('#35312D'), floorB = rgb('#2C2926'), joint = rgb('#1C1A18'), edge = rgb('#4C463F');
    const warm = [150, 96, 52], dark = [12, 11, 16];
    const bh = Math.max(6, Math.round(22 * U)), bwid = Math.round(bh * 2.3); const top = ground - Math.max(4, Math.round(12 * U));
    const lights = [[W / 2 - Math.max(W * 0.3, 150 * U), top * 0.34], [W / 2 + Math.max(W * 0.3, 150 * U), top * 0.34]]; const LR = Math.max(170 * U, H * 0.42);
    const band = (v, step, x, y) => Math.max(0, Math.floor((v + (dith(x, y) - 0.5) * step * 0.45) / step) * step);
    const shade = (c, x, y, depthV) => {
      let L = 0; for (const [lx0, ly0] of lights) L = Math.max(L, 1 - Math.hypot(x - lx0, (y - ly0) * 1.25) / LR);
      const k = band(L > 0 ? L * L * 0.62 : 0, 0.1, x, y);
      let r = c[0] + (warm[0] - c[0]) * k * 0.55, g = c[1] + (warm[1] - c[1]) * k * 0.55, b = c[2] + (warm[2] - c[2]) * k * 0.55;
      const dq = band(clamp(depthV, 0, 1) * 0.75, 0.125, x, y);
      r += (dark[0] - r) * dq; g += (dark[1] - g) * dq; b += (dark[2] - b) * dq;
      return pack(r | 0, g | 0, b | 0);
    };
    for (let y = 0; y < top; y++) {
      const r = Math.floor(y / bh), ly = y - r * bh; const off = (r & 1) ? Math.floor(bwid / 2) : 0;
      for (let i = 0; i < W; i++) {
        const bx = Math.floor((i + off) / bwid), lx = (i + off) - bx * bwid;
        let col;
        if (ly === 0 || lx === 0) col = mortar;
        else {
          const hsh = hash2(bx, r, 3); col = wall[Math.floor(hsh * wall.length)];
          if (ly === 1 && hsh > 0.35) col = hi; else if (ly === bh - 1 || lx === bwid - 1) col = sh;
          const n = hash2(i, y, 9); if (n < 0.018) col = sh; else if (n > 0.992) col = hi;
        }
        const vx = Math.abs(i - W / 2) / (W / 2), vy = 1 - y / top;
        u32[y * W + i] = shade(col, i, y, Math.max(vx * vx * 1.1 - 0.25, vy * 1.2 - 0.35));
      }
    }
    for (const [lx0, ly0] of lights) {
      const cx = Math.round(lx0), cy = Math.round(ly0), s = Math.max(1, Math.round(U * 1.5));
      const iron = pack(22, 19, 24), iron2 = pack(38, 33, 38);
      for (let k = -3; k <= 3; k++) for (let j = 0; j < s; j++) for (let m = 0; m < s; m++) put(cx + k * s + m, cy + 4 * s + j, iron);
      for (let k = 0; k < 5; k++) for (let j = 0; j < s; j++) for (let m = 0; m < 2 * s; m++) put(cx - s + m, cy + k * s + j, k === 0 ? iron2 : iron);
      const fl = ['#FFF1C9', '#F9BE66', '#E3802F', '#A24B20'].map(h => pack(...rgb(h)));
      const shape = [[0, -6, 3], [0, -5, 2], [-1, -4, 3], [0, -4, 1], [1, -4, 2], [-1, -3, 2], [0, -3, 0], [1, -3, 1], [-1, -2, 1], [0, -2, 0], [1, -2, 1], [-1, -1, 2], [0, -1, 1], [1, -1, 2]];
      shape.forEach(([dx, dy, lv]) => { for (let j = 0; j < s; j++) for (let m = 0; m < s; m++) put(cx + dx * s + m, cy + dy * s + j, fl[lv]); });
    }
    const cx = W / 2; const jw = Math.max(8, Math.round(56 * U));
    for (let y = top; y < H; y++) {
      const depth = (y - top) / Math.max(1, H - top);
      const rowH = Math.max(3, Math.round((7 + depth * 16) * U));
      const rowEdge = ((y - top) % rowH) === 0; const rowI = Math.floor((y - top) / rowH);
      const spread = 1 + depth * 0.8;
      for (let i = 0; i < W; i++) {
        let col = (rowI & 1) ? floorA : floorB;
        if (y === top) col = edge; else if (y === top + 1) col = joint; else if (rowEdge) col = joint;
        const jx = cx + (i - cx) / spread + (rowI & 1) * jw / 2;
        if (y > top + 1 && (((jx % jw) + jw) % jw) < 1 / spread + 0.35) col = joint;
        if (hash2(i, y, 5) < 0.02) col = joint;
        const vx = Math.abs(i - W / 2) / (W / 2);
        u32[y * W + i] = shade(col, i, y, Math.max(vx * vx * 1.1 - 0.3, depth * 0.9 - 0.1));
      }
    }
  }
  x.putImageData(img, 0, 0); return c;
}

/* ================= training dummy ================= */
function makeDummyArt() {
  const w = Math.max(12, Math.round(46 * U)), h = Math.max(30, Math.round(128 * U)); const img = new Uint32Array(w * h); const rng = mulberry(5);
  const c = { l: pack(160, 149, 131), m: pack(126, 116, 102), d: pack(95, 87, 78), o: pack(38, 34, 33), r1: pack(140, 106, 64), r2: pack(100, 75, 45), p: pack(178, 88, 40), b: pack(218, 200, 170) };
  const s = Math.max(1, Math.round(U)); const baseH = Math.round(10 * U), capR = (w - 6 * s) / 2;
  const inside = (x, y) => {
    if (y >= h - baseH) return x >= 0 && x < w;
    const x0 = 3 * s, x1 = w - 3 * s; if (x < x0 || x >= x1) return false;
    if (y < capR) { const dx = x + .5 - w / 2, dy = y + .5 - capR; return dx * dx + dy * dy <= capR * capR; }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    const edge = !inside(x - s, y) || !inside(x + s, y) || !inside(x, y - s) || (y < h - 1 && !inside(x, y + s));
    const f = x / w; let col = f < 0.3 ? c.l : f < 0.7 ? c.m : c.d;
    if (f > 0.25 && f < 0.35 && dith(x, y) < 0.5) col = c.m; if (f > 0.65 && f < 0.75 && dith(x, y) < 0.5) col = c.d;
    if (y >= h - baseH) col = y === h - baseH ? c.l : (f < 0.5 ? c.m : c.d);
    const ry = y / h; if ((ry > 0.28 && ry < 0.33) || (ry > 0.7 && ry < 0.75)) col = (((x + y) / s | 0) % 3 === 0) ? c.r2 : c.r1;
    const tdx = x + .5 - w / 2, tdy = y + .5 - h * 0.5; const td = Math.hypot(tdx, tdy) / (w * 0.32);
    if (td < 1) col = td < 0.3 ? c.p : td < 0.6 ? c.b : td < 0.9 ? c.p : c.b;
    if (hash2(x, y, 11) < 0.04 && td >= 1) col = c.d;
    if (edge) col = c.o;
    img[y * w + x] = col;
  }
  return { w, h, img };
}
function drawDummy(buf, d) {
  const art = d.art; const ca = Math.cos(d.ang), sa = Math.sin(d.ang);
  const bx = d.x, by = d.ground; const R = Math.hypot(art.w, art.h);
  const x0 = Math.floor(bx - R), x1 = Math.ceil(bx + R), y0 = Math.floor(by - R), y1 = by;
  for (let y = Math.max(0, y0); y < Math.min(buf.H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(buf.W, x1); x++) {
    const dx = x + .5 - bx, dy = y + .5 - by;
    const ux = ca * dx + sa * dy, uy = -sa * dx + ca * dy;
    const sx = Math.floor(ux + art.w / 2), sy = Math.floor(uy + art.h);
    if (sx < 0 || sy < 0 || sx >= art.w || sy >= art.h) continue;
    let c = art.img[sy * art.w + sx]; if (!c) continue;
    if (d.flash > 0) { const f = d.flash; const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255; c = pack((r + (255 - r) * f) | 0, (g + (255 - g) * f) | 0, (b + (255 - b) * f) | 0); }
    buf.u32[y * buf.W + x] = c;
  }
}
