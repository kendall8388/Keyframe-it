'use strict';
/* Body types: skeletons, pose-to-bone math, auto-rigging, IK. */
/* ================= body types =================
   Each type defines joints, bones, how a pose becomes bone matrices,
   how to auto-place joints on a sprite, and how its animations are grouped. */
const BODY = {};
let BT = null, JOINTS = [], JOINT_LABEL = {}, BONES = [], NB = 0, BI = {}, JOINT_BONE = {}, TEMPLATE = {};
function G0() { return { x: 0, y: 0, sx: 1, sy: 1, turn: 1, face: 1, glow: 1, flash: 0, alpha: 1, trail: 0, rot: 0, rotPx: -0.5, rotGround: 0, spin: 0, wind: 0, blink: 0, mouth: 0, alt: 0 }; }
const mixP = (P, Q, t) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
function setBodyType(id) {
  BT = BODY[id] || BODY.humanoid; JOINTS = BT.joints; JOINT_LABEL = BT.labels; BONES = BT.bones; NB = BONES.length;
  BI = Object.fromEntries(BONES.map((b, i) => [b.id, i])); JOINT_BONE = BT.jointBone; TEMPLATE = BT.template;
  if (ANIMS_READY) useAnims(BT.id);
}
let ANIMS_READY = false;
function cloneJ(J) { const o = {}; for (const k of Object.keys(J)) o[k] = [J[k][0], J[k][1]]; return o; }
function defaultInfluence(bi, J) { const b = BONES[bi]; return [[J[b.a], J[b.b]]]; }

/* 2-bone IK. mode 'fwd' bends the middle joint toward +x (facing), 'back' toward -x, 'rest' keeps the drawn bend. */
function ik2(parent, J, hN, kN, aN, fx, fy, mode, side) {
  const hip = J[hN], kn = J[kN], an = J[aN];
  const Hp = M.ap(parent, hip[0], hip[1]); const pr = Math.atan2(parent[1], parent[0]);
  const Tx = an[0] + fx, Ty = an[1] + fy;
  const a = Math.hypot(kn[0] - hip[0], kn[1] - hip[1]) || 1, b = Math.hypot(an[0] - kn[0], an[1] - kn[1]) || 1;
  const dx = Tx - Hp[0], dy = Ty - Hp[1]; const d = Math.hypot(dx, dy) || 1e-6;
  // joint limit: the knee never folds tighter than ~30° between thigh and shin
  const dmin = Math.max(Math.abs(a - b), Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(30 * D2R)));
  const dd = clamp(d, dmin + 1e-3, a + b - 1e-3); const ux = dx / d, uy = dy / d;
  const al = Math.acos(clamp((a * a + dd * dd - b * b) / (2 * a * dd), -1, 1));
  const cand = sg => { const c = Math.cos(sg * al), s = Math.sin(sg * al); return [Hp[0] + a * (ux * c - uy * s), Hp[1] + a * (ux * s + uy * c)]; };
  let sg;
  // 'fwd' keeps the knee on the facing side of the hip→foot line whichever way the leg points,
  // so a raised or kicking leg never snaps its knee backwards
  if (mode === 'fwd' || mode === 'back') { const p1 = cand(1); const side = (p1[0] - Hp[0]) * uy - (p1[1] - Hp[1]) * ux; sg = ((side >= 0) === (mode === 'fwd')) ? 1 : -1; }
  else { const rc = (an[0] - hip[0]) * (kn[1] - hip[1]) - (an[1] - hip[1]) * (kn[0] - hip[0]); const rn = rc / ((Math.hypot(an[0] - hip[0], an[1] - hip[1]) * a) || 1); sg = Math.abs(rn) > 0.12 ? Math.sign(rn) : side; }
  const [kx, ky] = cand(sg);
  const restT = Math.atan2(kn[1] - hip[1], kn[0] - hip[0]), restS = Math.atan2(an[1] - kn[1], an[0] - kn[0]);
  const thT = Math.atan2(ky - Hp[1], kx - Hp[0]) - restT - pr, thS = Math.atan2(Ty - ky, Tx - kx) - restS - (pr + thT);
  return [thT / D2R, thS / D2R, (pr + thT + thS) / D2R];
}
/* matrix that carries rest segment a->b onto a'->b' (rotate + stretch along the segment) */
function segMat(a, b, a2, b2) {
  const t0 = Math.atan2(b[1] - a[1], b[0] - a[0]), t1 = Math.atan2(b2[1] - a2[1], b2[0] - a2[0]);
  const k = (Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) || 1) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  const c0 = Math.cos(-t0), s0 = Math.sin(-t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
  let m = [c0, s0, -s0, c0, 0, 0]; m = M.mul([k, 0, 0, 1, 0, 0], m); m = M.mul([c1, s1, -s1, c1, 0, 0], m);
  const o = M.ap(m, a[0], a[1]); m[4] = a2[0] - o[0]; m[5] = a2[1] - o[1]; return m;
}
/* width of the opaque run through column x at row y */
function runAt(S, x, y) {
  x = Math.round(x); y = Math.round(y); if (y < 0 || y >= S.h) return [x, x];
  let x0 = x; if (!S.mask[y * S.w + x0]) { let f = -1; for (let d = 1; d < 6 && f < 0; d++) { if (x0 - d >= 0 && S.mask[y * S.w + x0 - d]) f = x0 - d; else if (x0 + d < S.w && S.mask[y * S.w + x0 + d]) f = x0 + d; } if (f < 0) return [x, x]; x0 = f; }
  let l = x0, r = x0; while (l > 0 && S.mask[y * S.w + l - 1]) l--; while (r < S.w - 1 && S.mask[y * S.w + r + 1]) r++;
  return [l, r + 1];
}
function bodyCenterX(S, y0, y1) {
  const B = S.body; let sx = 0, c = 0;
  for (let y = Math.max(B.y0, Math.floor(y0)); y < Math.min(B.y1, Math.ceil(y1)); y++) for (let x = B.x0; x < B.x1; x++) if (S.mask[y * S.w + x] && S.island[y * S.w + x] < 0) { sx += x; c++; }
  return c ? sx / c + 0.5 : (B.x0 + B.x1) / 2;
}
/* extreme points of the rigid props on each bone (cached per mesh build).
   Used to keep swords and staffs out of the floor, and to calm arm swing when carrying something. */
let PROPC = { ver: -1 };
function propInfo() {
  if (PROPC.ver === APP.ver && PROPC.S === APP.S) return PROPC;
  const S = APP.S, W = S.w, per = {}, cnt = {}, D = 16;
  const dirs = []; for (let k = 0; k < D; k++) dirs.push([Math.cos(k * TAU / D), Math.sin(k * TAU / D)]);
  S.layers.forEach((Lr, k) => {
    const P = APP.rig.paints && APP.rig.paints[k]; if (!P) return;
    for (let i = 0; i < Lr.mask.length; i++) if (Lr.mask[i] && P.mode[i] === 2) {
      const b = P.bone[i], x = i % W + 0.5, y = ((i / W) | 0) + 0.5; let e = per[b];
      if (!e) { e = per[b] = dirs.map(() => [x, y, -1e9]); cnt[b] = 0; }
      cnt[b]++; for (let d = 0; d < D; d++) { const v = x * dirs[d][0] + y * dirs[d][1]; if (v > e[d][2]) { e[d][0] = x; e[d][1] = y; e[d][2] = v; } }
    }
  });
  const hull = {}; for (const b in per) hull[b] = per[b].map(p => [p[0], p[1]]);
  const carry = bs => clamp(bs.reduce((a, b) => a + (cnt[b] || 0), 0) / Math.max(1, S.opaque * 0.02), 0, 1);
  PROPC = { ver: APP.ver, S, hull, L: BI.farmL != null ? carry([BI.farmL, BI.uarmL]) : 0, R: BI.farmR != null ? carry([BI.farmR, BI.uarmR]) : 0 };
  return PROPC;
}
/* if a prop on a leaf bone dips below the floor, turn that bone about its joint until it rests on it */
function keepPropsUp(m, J, list) {
  const pi = propInfo(); const gy = APP.S.ground + 0.5;
  for (const [bi, jn] of list) {
    const pts = pi.hull[bi]; if (!pts) continue;
    const low = mm => { let v = -1e9; for (const p of pts) { const y = mm[1] * p[0] + mm[3] * p[1] + mm[5]; if (y > v) v = y; } return v; };
    if (low(m[bi]) <= gy) continue;
    const E = M.ap(m[bi], J[jn][0], J[jn][1]);
    const rot = th => { const c = Math.cos(th), s = Math.sin(th); return M.mul([c, s, -s, c, E[0] - c * E[0] + s * E[1], E[1] - s * E[0] - c * E[1]], m[bi]); };
    const sg = low(rot(0.04)) < low(rot(-0.04)) ? 1 : -1;
    let lo = 0, hi = 1.3;
    if (low(rot(sg * hi)) <= gy) { for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (low(rot(sg * mid)) > gy) lo = mid; else hi = mid; } }
    m[bi] = rot(sg * hi);
  }
}
function fitBBox(S) { const B = S.body, J = {}; for (const j of JOINTS) { const t = TEMPLATE[j]; J[j] = [B.x0 + t[0] * B.w, B.y0 + t[1] * B.h]; } return J; }
function autoRig(S) { return BT.autoFit ? BT.autoFit(S) : fitBBox(S); }

/* ---------------- humanoid ---------------- */
{
  const joints = ['headTop', 'neck', 'hip', 'crotch', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'soL', 'hipR', 'knR', 'anR', 'soR'];
  const bones = [
    { id: 'pelvis', a: 'hip', b: 'crotch', z: 3, label: 'Hips', col: [224, 160, 64] },
    { id: 'torso', a: 'hip', b: 'neck', z: 2, label: 'Torso', col: [214, 84, 79] },
    { id: 'head', a: 'neck', b: 'headTop', z: 4, label: 'Head', col: [240, 208, 92] },
    { id: 'uarmL', a: 'shL', b: 'elL', z: 5, label: 'Upper arm L', col: [86, 166, 226] },
    { id: 'farmL', a: 'elL', b: 'haL', z: 6, label: 'Forearm L', col: [46, 104, 186] },
    { id: 'uarmR', a: 'shR', b: 'elR', z: 5, label: 'Upper arm R', col: [94, 204, 142] },
    { id: 'farmR', a: 'elR', b: 'haR', z: 6, label: 'Forearm R', col: [40, 140, 90] },
    { id: 'thighL', a: 'hipL', b: 'knL', z: 1, label: 'Thigh L', col: [186, 128, 230] },
    { id: 'shinL', a: 'knL', b: 'anL', z: 0, label: 'Shin L', col: [132, 84, 196] },
    { id: 'footL', a: 'anL', b: 'soL', z: 0, label: 'Foot L', col: [96, 60, 150] },
    { id: 'thighR', a: 'hipR', b: 'knR', z: 1, label: 'Thigh R', col: [230, 126, 178] },
    { id: 'shinR', a: 'knR', b: 'anR', z: 0, label: 'Shin R', col: [196, 80, 136] },
    { id: 'footR', a: 'anR', b: 'soR', z: 0, label: 'Foot R', col: [150, 52, 104] }
  ];
  BODY.humanoid = {
    id: 'humanoid', name: 'Humanoid', joints, bones,
    labels: { headTop: 'Head top', neck: 'Neck', hip: 'Hips', crotch: 'Hips (low)', shL: 'Shoulder L', elL: 'Elbow L', haL: 'Fist L', shR: 'Shoulder R', elR: 'Elbow R', haR: 'Fist R', hipL: 'Hip L', knL: 'Knee L', anL: 'Ankle L', soL: 'Sole L', hipR: 'Hip R', knR: 'Knee R', anR: 'Ankle R', soR: 'Sole R' },
    jointBone: { headTop: 'head', neck: 'torso', hip: 'pelvis', crotch: 'pelvis', shL: 'uarmL', elL: 'farmL', haL: 'farmL', shR: 'uarmR', elR: 'farmR', haR: 'farmR', hipL: 'thighL', knL: 'shinL', anL: 'footL', soL: 'footL', hipR: 'thighR', knR: 'shinR', anR: 'footR', soR: 'footR' },
    template: GOLEM_TEMPLATE,
    mirror: [['shL', 'shR'], ['elL', 'elR'], ['haL', 'haR'], ['hipL', 'hipR'], ['knL', 'knR'], ['anL', 'anR'], ['soL', 'soR']],
    chest: ['hip', 'neck'], headJ: 'headTop', hands: true, tear: 3.2,
    // joint limits (degrees) applied to every pose: elbows can't fold through the upper arm, the head can't spin
    limits: { farmL: [-150, 150], farmR: [-150, 150], head: [-50, 50], pelvis: [-35, 35], torso: [-75, 75] },
    lagBones: ['farmL', 'farmR'],
    scaleKeys: ['x', 'y', 'fLx', 'fLy', 'fRx', 'fRy'],
    p0() { return Object.assign(G0(), { pelvis: 0, torso: 0, head: 0, uarmL: 0, farmL: 0, uarmR: 0, farmR: 0, tsx: 1, tsy: 1, hsx: 1, hsy: 1, fLx: 0, fLy: 0, fRx: 0, fRy: 0, knee: 0, toeL: 0, toeR: 0, footL: 0, footR: 0, handL: 0, handR: 0 }); },
    influence(bi, J) {
      const b = BONES[bi], A = J[b.a], B = J[b.b];
      switch (b.id) {
        case 'torso': return [[A, B], [B, mixP(B, J.shL, .6)], [B, mixP(B, J.shR, .6)]];
        case 'pelvis': return [[A, B], [A, mixP(A, J.hipL, .55)], [A, mixP(A, J.hipR, .55)]];
        case 'head': return [[mixP(A, B, .3), B]];
        default: return [[A, B]];
      }
    },
    pose(P, J) {
      const m = new Array(NB); const root = [1, 0, 0, 1, P.x, P.y]; const H = J.hip;
      m[0] = M.mul(root, M.local(H[0], H[1], P.pelvis));
      m[1] = M.mul(root, M.local(H[0], H[1], P.torso, P.tsx, P.tsy));
      m[2] = M.mul(m[1], M.local(J.neck[0], J.neck[1], P.head, P.hsx, P.hsy));
      m[3] = M.mul(m[1], M.local(J.shL[0], J.shL[1], P.uarmL)); m[4] = M.mul(m[3], M.local(J.elL[0], J.elL[1], P.farmL));
      m[5] = M.mul(m[1], M.local(J.shR[0], J.shR[1], P.uarmR)); m[6] = M.mul(m[5], M.local(J.elR[0], J.elR[1], P.farmR));
      const mode = P.knee > 0.5 ? 'fwd' : 'rest';
      const leg = (bi, h, k, a, fx, fy, side, toe, follow) => {
        const [t, s, tot] = ik2(m[0], J, h, k, a, fx, fy, mode, side);
        // the foot stays flat on the ground, but once the shin swings far (kicks, tucks, heel kicks)
        // it rotates with the shin so the ankle keeps a natural angle instead of snapping to 90°
        const auto = smooth(clamp((Math.abs(tot) - 30) / 45, 0, 1)); const fk = Math.max(auto, follow || 0);
        m[bi] = M.mul(m[0], M.local(J[h][0], J[h][1], t)); m[bi + 1] = M.mul(m[bi], M.local(J[k][0], J[k][1], s)); m[bi + 2] = M.mul(m[bi + 1], M.local(J[a][0], J[a][1], -tot * (1 - fk) + toe));
      };
      leg(7, 'hipL', 'knL', 'anL', P.fLx, P.fLy, 1, P.toeL, P.footL); leg(10, 'hipR', 'knR', 'anR', P.fRx, P.fRy, -1, P.toeR, P.footR);
      if (!P.rot && !P.spin && APP.S && APP.rig) keepPropsUp(m, J, [[4, 'elL'], [6, 'elR']]);
      return m;
    },
    autoFit(S) {
      const B = S.body, T = TEMPLATE; const J = {};
      const cx = bodyCenterX(S, B.y0, B.y0 + B.h * 0.5);
      // find the neck: narrowest point below the widest part of the head
      const wAt = y => { const r = runAt(S, cx, y); return r[1] - r[0]; };
      const raw = []; for (let y = B.y0; y < B.y0 + B.h * 0.55; y++) raw.push(wAt(y));
      const prof = raw.map((v, i) => { let t = 0, c = 0; for (let k = -4; k <= 4; k++) if (raw[i + k] != null) { t += raw[i + k]; c++; } return t / c; });
      let neckY = B.y0 + T.neck[1] * B.h, hy = -1;
      for (let i = 4; i < prof.length * 0.6; i++) { if (prof[i] < B.w * 0.12) continue; let mx = true; for (let k = -8; k <= 8; k++) if (prof[i + k] != null && prof[i + k] > prof[i]) { mx = false; break; } if (mx) { hy = i; break; } }
      if (hy >= 0) { const hw = prof[hy]; let best = -1, bw = 1e9; for (let i = hy + 1; i < prof.length; i++) { if (prof[i] > hw * 1.35) break; if (prof[i] < bw) { bw = prof[i]; best = i; } } if (best > 0 && bw < hw * 0.85) neckY = B.y0 + best; }
      const tNeck = T.neck[1], ground = B.y1;
      const mapY = t => t <= tNeck ? B.y0 + (t / tNeck) * (neckY - B.y0) : neckY + ((t - tNeck) / (1 - tNeck)) * (ground - neckY);
      // shoulder width sets the horizontal scale
      const shY = mapY(T.shL[1] + 0.02); const run = runAt(S, cx, shY); const sw = run[1] - run[0];
      const sx = clamp(sw / T._shw, 0.35 * B.w, 1.6 * B.w);
      for (const j of JOINTS) { const t = T[j]; J[j] = [cx + (t[0] - T._cx) * sx, mapY(t[1])]; }
      return J;
    },
    groups: [['Move', ['idle', 'walk', 'run', 'jump', 'dodge', 'hover', 'turn']], ['Attack', ['hook', 'hammer', 'slam', 'cleave', 'thrust', 'kick', 'bash']], ['Defend & react', ['block', 'hurt', 'knockdown', 'stun']], ['Magic & show', ['cast', 'roar', 'victory', 'teleport']], ['Death & spawn', ['death', 'dissolve', 'assemble']]]
  };
}

/* ---------------- four-legged (side view, head toward +x) ---------------- */
{
  const legs = [['fn', 'Front leg (near)', 7, [236, 146, 60]], ['ff', 'Front leg (far)', 1, [170, 110, 60]], ['hn', 'Hind leg (near)', 7, [110, 170, 230]], ['hf', 'Hind leg (far)', 1, [80, 120, 170]]];
  const joints = ['nose', 'jaw', 'withers', 'chest', 'mid', 'rump', 'tail1', 'tail2'];
  const bones = [
    { id: 'spineF', a: 'mid', b: 'chest', z: 4, label: 'Chest', col: [214, 84, 79] },
    { id: 'spineB', a: 'mid', b: 'rump', z: 4, label: 'Hindquarters', col: [224, 160, 64] },
    { id: 'neck', a: 'withers', b: 'jaw', z: 5, label: 'Neck', col: [230, 126, 178] },
    { id: 'head', a: 'jaw', b: 'nose', z: 6, label: 'Head', col: [240, 208, 92] },
    { id: 'tail1', a: 'rump', b: 'tail1', z: 3, label: 'Tail base', col: [186, 128, 230] },
    { id: 'tail2', a: 'tail1', b: 'tail2', z: 3, label: 'Tail tip', col: [132, 84, 196] }
  ];
  const labels = { nose: 'Nose', jaw: 'Back of head', withers: 'Withers (neck base)', chest: 'Chest', mid: 'Mid back', rump: 'Rump', tail1: 'Tail middle', tail2: 'Tail tip' };
  const jointBone = { nose: 'head', jaw: 'head', withers: 'neck', chest: 'spineF', mid: 'spineF', rump: 'spineB', tail1: 'tail2', tail2: 'tail2' };
  for (const [p, name, z, col] of legs) {
    joints.push(p + 'S', p + 'K', p + 'P');
    labels[p + 'S'] = name + ' top'; labels[p + 'K'] = name + ' joint'; labels[p + 'P'] = name + ' paw';
    bones.push({ id: p + '1', a: p + 'S', b: p + 'K', z, label: name, col }, { id: p + '2', a: p + 'K', b: p + 'P', z, label: name.replace('leg', 'paw'), col: col.map(v => Math.round(v * 0.75)) });
    jointBone[p + 'S'] = p + '1'; jointBone[p + 'K'] = p + '2'; jointBone[p + 'P'] = p + '2';
  }
  BODY.quadruped = {
    id: 'quadruped', name: 'Four-legged', joints, bones, labels, jointBone,
    template: { nose: [0.97, 0.30], jaw: [0.84, 0.20], withers: [0.70, 0.30], chest: [0.72, 0.48], mid: [0.48, 0.40], rump: [0.26, 0.40], tail1: [0.13, 0.33], tail2: [0.02, 0.22], fnS: [0.70, 0.55], fnK: [0.71, 0.76], fnP: [0.72, 0.98], ffS: [0.62, 0.55], ffK: [0.61, 0.76], ffP: [0.62, 0.98], hnS: [0.30, 0.52], hnK: [0.24, 0.76], hnP: [0.27, 0.98], hfS: [0.22, 0.52], hfK: [0.16, 0.76], hfP: [0.19, 0.98] },
    mirror: null, chest: ['mid', 'withers'], headJ: 'jaw', side: true, tear: 7,
    scaleKeys: ['x', 'y', 'fnX', 'fnY', 'ffX', 'ffY', 'hnX', 'hnY', 'hfX', 'hfY'],
    p0() { return Object.assign(G0(), { pitch: 0, spine: 0, neck: 0, head: 0, tail1: 0, tail2: 0, fnX: 0, fnY: 0, ffX: 0, ffY: 0, hnX: 0, hnY: 0, hfX: 0, hfY: 0, rotPx: -0.25 }); },
    influence(bi, J) {
      const b = BONES[bi], A = J[b.a], B = J[b.b];
      if (b.id === 'spineF') return [[A, B], [B, mixP(B, J.withers, .7)]];
      if (b.id === 'neck') return [[mixP(A, B, .25), B]];
      if (b.id === 'tail1') return [[mixP(A, B, .3), B]];
      if (/1$/.test(b.id) && b.id.length === 3) return [[mixP(A, B, .3), B]];
      return [[A, B]];
    },
    pose(P, J) {
      const m = new Array(NB); const mid = J.mid;
      const root = M.mul([1, 0, 0, 1, P.x, P.y], M.local(mid[0], mid[1], P.pitch));
      m[0] = M.mul(root, M.local(mid[0], mid[1], P.spine / 2)); m[1] = M.mul(root, M.local(mid[0], mid[1], -P.spine / 2));
      m[2] = M.mul(m[0], M.local(J.withers[0], J.withers[1], P.neck)); m[3] = M.mul(m[2], M.local(J.jaw[0], J.jaw[1], P.head));
      m[4] = M.mul(m[1], M.local(J.rump[0], J.rump[1], P.tail1)); m[5] = M.mul(m[4], M.local(J.tail1[0], J.tail1[1], P.tail2));
      const leg = (bi, p, parent, fx, fy, mode) => { const [t, s] = ik2(m[parent], J, p + 'S', p + 'K', p + 'P', fx, fy, mode, 1); m[bi] = M.mul(m[parent], M.local(J[p + 'S'][0], J[p + 'S'][1], t)); m[bi + 1] = M.mul(m[bi], M.local(J[p + 'K'][0], J[p + 'K'][1], s)); };
      leg(6, 'fn', 0, P.fnX, P.fnY, 'fwd'); leg(8, 'ff', 0, P.ffX, P.ffY, 'fwd'); leg(10, 'hn', 1, P.hnX, P.hnY, 'back'); leg(12, 'hf', 1, P.hfX, P.hfY, 'back');
      return m;
    },
    groups: [['Move', ['idle', 'walk', 'run', 'jump', 'turn']], ['Attack', ['bite', 'claw', 'pounce']], ['Show', ['rear', 'howl', 'teleport']], ['React', ['hurt']], ['Death & spawn', ['death', 'dissolve', 'assemble']]]
  };
}

/* ---------------- serpent (side view, head toward +x) ---------------- */
{
  const chain = ['h0', 'h1', 's1', 's2', 's3', 's4', 's5', 's6', 'tt'];
  const names = ['Head', 'Neck', 'Body 1', 'Body 2', 'Body 3', 'Body 4', 'Body 5', 'Tail'];
  const cols = [[240, 208, 92], [230, 126, 178], [214, 84, 79], [224, 160, 64], [94, 204, 142], [86, 166, 226], [132, 84, 196], [186, 128, 230]];
  const bones = names.map((label, i) => ({ id: 'seg' + i, a: chain[i + 1], b: chain[i], z: 8 - i, label, col: cols[i] }));
  const labels = { h0: 'Snout', h1: 'Back of head', s1: 'Neck', s2: 'Body 1', s3: 'Body 2', s4: 'Body 3', s5: 'Body 4', s6: 'Body 5', tt: 'Tail tip' };
  const jointBone = {}; chain.forEach((j, i) => jointBone[j] = 'seg' + Math.max(0, Math.min(7, i - 1)));
  jointBone.h0 = 'seg0'; jointBone.h1 = 'seg0';
  const xs = [0.99, 0.87, 0.75, 0.63, 0.51, 0.39, 0.27, 0.15, 0.01];
  const template = {}; chain.forEach((j, i) => template[j] = [xs[i], 0.55]);
  BODY.serpent = {
    id: 'serpent', name: 'Serpent', joints: chain, bones, labels, jointBone, template, chain,
    mirror: null, chest: ['s3', 's2'], headJ: 'h1', side: true, tear: 7,
    scaleKeys: ['x', 'y', 'lunge'],
    p0() { return Object.assign(G0(), { amp: 0, phase: 0, waves: 1.2, lift: 0, liftLen: 0.45, lunge: 0, head: 0, rotPx: 0 }); },
    influence: defaultInfluence,
    pose(P, J) {
      // bend the chain by rotating segments (lengths kept), anchored mid-body
      const pts = chain.map(j => J[j]); const n = pts.length; const L = [0];
      for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const tot = L[n - 1] || 1; const front = tot * 0.6;
      const segA = [], segL = [];
      for (let k = 0; k < n - 1; k++) {
        const vx = pts[k][0] - pts[k + 1][0], vy = pts[k][1] - pts[k + 1][1]; const sm = (L[k] + L[k + 1]) / 2 / tot;
        const curl = sm < P.liftLen ? P.lift * (1 - sm / P.liftLen) : 0;
        const wave = P.amp * clamp(sm / 0.2, 0.3, 1) * Math.sin(P.phase - sm * TAU * P.waves);
        segA.push(Math.atan2(vy, vx) + (-curl + wave) * D2R);
        segL.push(Math.hypot(vx, vy) * (1 + (sm < 0.6 ? P.lunge / front * (1 - sm / 0.6) * 2.2 : 0)));
      }
      const m = 4, np = new Array(n); np[m] = [pts[m][0] + P.x, pts[m][1] + P.y];
      for (let k = m - 1; k >= 0; k--) np[k] = [np[k + 1][0] + segL[k] * Math.cos(segA[k]), np[k + 1][1] + segL[k] * Math.sin(segA[k])];
      for (let k = m; k < n - 1; k++) np[k + 1] = [np[k][0] - segL[k] * Math.cos(segA[k]), np[k][1] - segL[k] * Math.sin(segA[k])];
      const mats = new Array(NB);
      for (let i = 0; i < NB; i++) mats[i] = segMat(pts[i + 1], pts[i], np[i + 1], np[i]);
      if (P.head) mats[0] = M.mul(mats[0], M.local(pts[1][0], pts[1][1], P.head));
      return mats;
    },
    autoFit(S) {
      const B = S.body, J = {};
      for (const j of chain) { const x = Math.round(B.x0 + TEMPLATE[j][0] * (B.w - 1)); let sy = 0, c = 0, lo = 1e9, hi = -1; for (let y = B.y0; y < B.y1; y++) if (S.mask[y * S.w + x]) { sy += y; c++; lo = Math.min(lo, y); hi = Math.max(hi, y); } J[j] = [x + .5, c ? (lo + hi) / 2 + .5 : B.y0 + B.h * 0.55]; }
      return J;
    },
    groups: [['Move', ['idle', 'walk', 'run', 'turn']], ['Attack', ['strike', 'cast']], ['Show', ['rear', 'teleport']], ['React', ['hurt']], ['Death & spawn', ['death', 'dissolve', 'assemble']]]
  };
}

/* ---------------- winged (front view, wings spread) ---------------- */
{
  const joints = ['headTop', 'neck', 'hip', 'tail', 'wLs', 'wLm', 'wLt', 'wRs', 'wRm', 'wRt', 'lgL', 'ftL', 'lgR', 'ftR'];
  const bones = [
    { id: 'body', a: 'hip', b: 'neck', z: 4, label: 'Body', col: [214, 84, 79] },
    { id: 'head', a: 'neck', b: 'headTop', z: 5, label: 'Head', col: [240, 208, 92] },
    { id: 'tail', a: 'hip', b: 'tail', z: 1, label: 'Tail', col: [186, 128, 230] },
    { id: 'wL1', a: 'wLs', b: 'wLm', z: 2, label: 'Wing L (inner)', col: [86, 166, 226] },
    { id: 'wL2', a: 'wLm', b: 'wLt', z: 2, label: 'Wing L (outer)', col: [46, 104, 186] },
    { id: 'wR1', a: 'wRs', b: 'wRm', z: 2, label: 'Wing R (inner)', col: [94, 204, 142] },
    { id: 'wR2', a: 'wRm', b: 'wRt', z: 2, label: 'Wing R (outer)', col: [40, 140, 90] },
    { id: 'legL', a: 'lgL', b: 'ftL', z: 3, label: 'Leg L', col: [224, 160, 64] },
    { id: 'legR', a: 'lgR', b: 'ftR', z: 3, label: 'Leg R', col: [230, 126, 178] }
  ];
  BODY.flyer = {
    id: 'flyer', name: 'Winged', joints, bones,
    labels: { headTop: 'Head top', neck: 'Neck', hip: 'Hips', tail: 'Tail tip', wLs: 'Wing L shoulder', wLm: 'Wing L wrist', wLt: 'Wing L tip', wRs: 'Wing R shoulder', wRm: 'Wing R wrist', wRt: 'Wing R tip', lgL: 'Leg L top', ftL: 'Foot L', lgR: 'Leg R top', ftR: 'Foot R' },
    jointBone: { headTop: 'head', neck: 'body', hip: 'body', tail: 'tail', wLs: 'wL1', wLm: 'wL2', wLt: 'wL2', wRs: 'wR1', wRm: 'wR2', wRt: 'wR2', lgL: 'legL', ftL: 'legL', lgR: 'legR', ftR: 'legR' },
    template: { headTop: [0.5, 0.04], neck: [0.5, 0.28], hip: [0.5, 0.58], tail: [0.5, 0.95], wLs: [0.42, 0.34], wLm: [0.22, 0.2], wLt: [0.01, 0.4], wRs: [0.58, 0.34], wRm: [0.78, 0.2], wRt: [0.99, 0.4], lgL: [0.46, 0.64], ftL: [0.44, 0.9], lgR: [0.54, 0.64], ftR: [0.56, 0.9] },
    mirror: [['wLs', 'wRs'], ['wLm', 'wRm'], ['wLt', 'wRt'], ['lgL', 'lgR'], ['ftL', 'ftR']],
    chest: ['hip', 'neck'], headJ: 'headTop', hover: -26, tear: 7,
    scaleKeys: ['x', 'y'],
    p0() { return Object.assign(G0(), { body: 0, head: 0, tail: 0, wL1: 0, wL2: 0, wR1: 0, wR2: 0, legL: 0, legR: 0, wsx: 1 }); },
    influence(bi, J) {
      const b = BONES[bi], A = J[b.a], B = J[b.b];
      if (b.id === 'body') return [[A, B], [B, mixP(B, J.wLs, .5)], [B, mixP(B, J.wRs, .5)]];
      if (b.id === 'wL1' || b.id === 'wR1') return [[mixP(A, B, .2), B]];
      return [[A, B]];
    },
    pose(P, J) {
      const m = new Array(NB); const root = [1, 0, 0, 1, P.x, P.y];
      m[0] = M.mul(root, M.local(J.hip[0], J.hip[1], P.body)); m[1] = M.mul(m[0], M.local(J.neck[0], J.neck[1], P.head));
      m[2] = M.mul(root, M.local(J.hip[0], J.hip[1], P.tail));
      m[3] = M.mul(m[0], M.local(J.wLs[0], J.wLs[1], P.wL1, P.wsx, 1)); m[4] = M.mul(m[3], M.local(J.wLm[0], J.wLm[1], P.wL2));
      m[5] = M.mul(m[0], M.local(J.wRs[0], J.wRs[1], P.wR1, P.wsx, 1)); m[6] = M.mul(m[5], M.local(J.wRm[0], J.wRm[1], P.wR2));
      m[7] = M.mul(m[0], M.local(J.lgL[0], J.lgL[1], P.legL)); m[8] = M.mul(m[0], M.local(J.lgR[0], J.lgR[1], P.legR));
      return m;
    },
    groups: [['Move', ['idle', 'walk', 'run', 'turn']], ['Attack', ['dive', 'claw', 'cast']], ['Show', ['screech', 'teleport']], ['React', ['hurt']], ['Death & spawn', ['death', 'dissolve', 'assemble']]]
  };
}

/* ---------------- blob / slime ---------------- */
{
  const joints = ['base', 'core', 'top', 'left', 'right'];
  const bones = [
    { id: 'body', a: 'base', b: 'core', z: 2, label: 'Body', col: [214, 84, 79] },
    { id: 'top', a: 'core', b: 'top', z: 3, label: 'Top', col: [240, 208, 92] },
    { id: 'sideL', a: 'core', b: 'left', z: 2, label: 'Side L', col: [86, 166, 226] },
    { id: 'sideR', a: 'core', b: 'right', z: 2, label: 'Side R', col: [94, 204, 142] }
  ];
  BODY.blob = {
    id: 'blob', name: 'Blob', joints, bones,
    labels: { base: 'Base', core: 'Core', top: 'Top', left: 'Left edge', right: 'Right edge' },
    jointBone: { base: 'body', core: 'body', top: 'top', left: 'sideL', right: 'sideR' },
    template: { base: [0.5, 1.0], core: [0.5, 0.6], top: [0.5, 0.05], left: [0.04, 0.72], right: [0.96, 0.72] },
    mirror: [['left', 'right']], chest: ['base', 'core'], headJ: 'top', tear: 7,
    scaleKeys: ['x', 'y'],
    p0() { return Object.assign(G0(), { lean: 0, bsx: 1, bsy: 1, wob: 0, tsx: 1, tsy: 1, sideL: 0, sideR: 0 }); },
    influence(bi, J) { const b = BONES[bi], A = J[b.a], B = J[b.b]; if (b.id === 'body') return [[A, B]]; return [[mixP(A, B, .35), B]]; },
    pose(P, J) {
      const m = new Array(NB); const root = [1, 0, 0, 1, P.x, P.y];
      m[0] = M.mul(root, M.local(J.base[0], J.base[1], P.lean, P.bsx, P.bsy));
      m[1] = M.mul(m[0], M.local(J.core[0], J.core[1], P.wob, P.tsx, P.tsy));
      m[2] = M.mul(m[0], M.local(J.core[0], J.core[1], P.sideL)); m[3] = M.mul(m[0], M.local(J.core[0], J.core[1], P.sideR));
      return m;
    },
    groups: [['Move', ['idle', 'walk', 'run', 'jump', 'turn']], ['Attack', ['slam', 'lunge', 'cast']], ['Show', ['teleport']], ['React', ['hurt']], ['Death & spawn', ['death', 'dissolve', 'assemble']]]
  };
}
setBodyType('humanoid');
