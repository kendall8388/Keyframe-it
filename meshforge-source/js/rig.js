// Rigging in the browser: a skeleton template fitted to the model, joints you (or an agent) can
// move, automatic skin weights, prop bones (an axe or shield that moves rigidly with a hand) and
// weight painting. Works on unrigged models and on rigs from Meshy or elsewhere.
//
// Positions in this module's public functions are in CHARACTER space, as in pose.js:
// +x the character's right, +y up (0 = the floor under the model), +z the way it faces; metres
// of the model's own units.
import * as THREE from 'three';
import { S } from './state.js';
import { describe, fitClip, rememberRest, usableClips } from './anim-import.js';
import { forgetRig, rigInfo } from './pose.js';

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const r3 = x => Math.round(x * 1000) / 1000;
const UP = new THREE.Vector3(0, 1, 0);

// ---------- templates ----------
// [name, parent, end?] — end joints are tips (no bone of their own is skinned to them). Names follow
// MeshForge's own rigs (and the Sprite Puppeteer orc), so clips move between them by name.
const SIDE = (list, s) => list.map(([n, p, e]) => [n.replace('#', s), p && p.replace('#', s), e]);
export const TEMPLATES = {
  humanoid: {
    label: 'Humanoid (biped)',
    joints: [
      ['hips', null], ['spine', 'hips'], ['spine1', 'spine'], ['spine2', 'spine1'], ['neck', 'spine2'], ['head', 'neck'], ['head_end', 'head', true],
      ...['L', 'R'].flatMap(s => SIDE([
        ['shoulder#', 'spine2'], ['upper_arm#', 'shoulder#'], ['forearm#', 'upper_arm#'], ['hand#', 'forearm#'], ['hand#_end', 'hand#', true],
        ['thigh#', 'hips'], ['shin#', 'thigh#'], ['foot#', 'shin#'], ['toe#', 'foot#'], ['toe#_end', 'toe#', true],
      ], s)),
    ],
  },
  quadruped: {
    label: 'Quadruped (four legs, tail)',
    joints: [
      ['hips', null], ['spine', 'hips'], ['spine1', 'spine'], ['chest', 'spine1'], ['neck', 'chest'], ['head', 'neck'], ['head_end', 'head', true],
      ['tail', 'hips'], ['tail1', 'tail'], ['tail2', 'tail1'], ['tail_end', 'tail2', true],
      ...['L', 'R'].flatMap(s => SIDE([
        ['upper_arm#', 'chest'], ['forearm#', 'upper_arm#'], ['hand#', 'forearm#'], ['hand#_end', 'hand#', true],
        ['thigh#', 'hips'], ['shin#', 'thigh#'], ['foot#', 'shin#'], ['foot#_end', 'foot#', true],
      ], s)),
    ],
  },
  chain: {
    label: 'Simple chain (props, plants, tails — add bones as needed)',
    joints: [['root', null], ['bone1', 'root'], ['bone1_end', 'bone1', true]],
  },
};

// what each joint is, for people and vision models placing them
export const JOINT_HINTS = {
  hips: 'pelvis centre, between the two hip joints, inside the body (a little below the belt)',
  spine: 'lower back, inside the body', spine1: 'middle of the back, inside', spine2: 'upper chest, between the shoulders, inside', chest: 'chest, between the front legs, inside',
  neck: 'base of the neck, inside', head: 'base of the skull / top of the neck, inside', head_end: 'top of the head (inside the hat or helmet)',
  shoulder: 'inner end of the collarbone, beside the base of the neck', upper_arm: 'the shoulder ball joint (inside any shoulder pad)', forearm: 'the elbow', hand: 'the wrist', hand_end: 'the finger tips (the far end of the hand or fist)',
  thigh: 'the hip ball joint, inside the top of the leg', shin: 'the knee', foot: 'the ankle', toe: 'the ball of the foot', toe_end: 'the tip of the toes', foot_end: 'the tip of the foot',
  tail: 'base of the tail', tail1: 'along the tail', tail2: 'further along the tail', tail_end: 'tail tip', root: 'base of the object', bone1: 'middle', bone1_end: 'top',
};
export const jointHint = name => JOINT_HINTS[name] || JOINT_HINTS[name.replace(/[LR](?=$|_)/, '')] || '';

// ---------- the model's geometry, at rest, in root space ----------
function restMatrices(root) {
  // bones at their rest transforms while we measure, so a playing clip doesn't skew anything
  const saved = [];
  root.traverse(o => {
    if (o.isBone && o.userData.restLocal) {
      saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
      const r = o.userData.restLocal; o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s);
    }
  });
  root.updateMatrixWorld(true);
  return () => { for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); } root.updateMatrixWorld(true); };
}

/** Every mesh with its rest-pose vertex positions in root space, plus a welded vertex graph. */
function gatherGeometry(root) {
  const undo = restMatrices(root);
  const rootInv = root.matrixWorld.clone().invert();
  const meshes = [];
  root.traverse(o => { if (o.isMesh && !o.userData.bone && !o.userData.helper && o.geometry?.attributes.position) meshes.push(o); });
  need(meshes.length, 'This model has no mesh to rig');
  const parts = meshes.map(mesh => {
    const g = mesh.geometry, pos = g.attributes.position, n = pos.count;
    const M = rootInv.clone().multiply(mesh.matrixWorld);
    const out = new Float32Array(n * 3), v = new THREE.Vector3();
    // skinned meshes: where the skeleton (at rest) actually puts each vertex, as three.js draws it
    if (mesh.isSkinnedMesh) mesh.skeleton.update();
    for (let i = 0; i < n; i++) {
      if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v); else v.fromBufferAttribute(pos, i);
      v.applyMatrix4(M); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    return { mesh, M, pos: out, count: n, skinned: !!mesh.isSkinnedMesh };
  });
  undo();
  // weld by position (UV seams split vertices) for connectivity
  const box = new THREE.Box3();
  for (const p of parts) for (let i = 0; i < p.count; i++) box.expandByPoint(new THREE.Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]));
  const size = box.getSize(new THREE.Vector3());
  const q = Math.max(size.x, size.y, size.z) * 1e-5 || 1e-6;
  const ids = new Map();
  const welded = [];  // [x, y, z]
  for (const p of parts) {
    p.weld = new Int32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.pos[i * 3], y = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2];
      const key = `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;
      let id = ids.get(key);
      if (id === undefined) { id = welded.length / 3; ids.set(key, id); welded.push(x, y, z); }
      p.weld[i] = id;
    }
  }
  const W = welded.length / 3;
  const nbr = Array.from({ length: W }, () => new Set());
  const tris = [];
  for (const p of parts) {
    const idx = p.mesh.geometry.index;
    const tri = idx ? idx.count / 3 : p.count / 3;
    for (let t = 0; t < tri; t++) {
      const a = p.weld[idx ? idx.getX(t * 3) : t * 3], b = p.weld[idx ? idx.getX(t * 3 + 1) : t * 3 + 1], c = p.weld[idx ? idx.getX(t * 3 + 2) : t * 3 + 2];
      nbr[a].add(b); nbr[a].add(c); nbr[b].add(a); nbr[b].add(c); nbr[c].add(a); nbr[c].add(b);
      if (a !== b && b !== c && a !== c) tris.push(a, b, c);
    }
  }
  return { parts, welded: new Float32Array(welded), W, nbr: nbr.map(s => Int32Array.from(s)), tris: Int32Array.from(tris), box };
}

// per-vertex normal matrix of a skinned mesh at its current (rest) pose, to root space
function skinNormalMatrices(mesh, M) {
  const sk = mesh.skeleton, si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
  const bm = sk.bones.map((b, k) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[k]));
  const pre = mesh.bindMatrixInverse.clone(), post = mesh.bindMatrix.clone();
  const acc = new THREE.Matrix4(), tmp = new THREE.Matrix4(), nm = new THREE.Matrix3();
  return i => {
    acc.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k); if (!w) continue;
      const e = bm[si.getComponent(i, k)].elements, a = acc.elements;
      for (let j = 0; j < 16; j++) a[j] += e[j] * w;
    }
    tmp.multiplyMatrices(M, pre).multiply(acc).multiply(post);
    return nm.getNormalMatrix(tmp);
  };
}

// ---------- character frame ----------
function frameFor(root, facing = '+z') {
  // facing: which way the character looks in the model's own space
  const f = { '+z': [0, 0, 1], '-z': [0, 0, -1], '+x': [1, 0, 0], '-x': [-1, 0, 0] }[facing] || [0, 0, 1];
  const fwd = new THREE.Vector3(...f), right = fwd.clone().cross(UP).normalize();
  return { fwd, right, facing };
}
function charFrame(F, floor) {
  return {
    toChar: p => new THREE.Vector3(p.dot(F.right), p.y - floor, p.dot(F.fwd)),
    toRoot: c => F.right.clone().multiplyScalar(c.x).add(F.fwd.clone().multiplyScalar(c.z)).setY(c.y + floor),
  };
}

// ---------- fitting a template ----------
function quantile(arr, q) { if (!arr.length) return 0; const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))]; }

function fitHumanoid(pts, H) {
  // pts: Float32Array of character-space x,y,z (y from the floor); heuristics from cross-sections
  const n = pts.length / 3, step = Math.max(1, Math.floor(n / 60000));
  const X = [], Y = [], Z = [];
  for (let i = 0; i < n; i += step) { X.push(pts[i * 3]); Y.push(pts[i * 3 + 1]); Z.push(pts[i * 3 + 2]); }
  const cx = (Math.min(...X) + Math.max(...X)) / 2;
  const band = (y0, y1) => { const o = []; for (let i = 0; i < X.length; i++) if (Y[i] >= y0 && Y[i] < y1) o.push(i); return o; };
  const zMid = idx => quantile(idx.map(i => Z[i]), 0.5);
  // the cluster of a slice that contains the centre line: its half-width
  const centreHalf = idx => {
    const xs = idx.map(i => X[i]).sort((a, b) => a - b);
    if (!xs.length) return 0;
    let lo = cx, hi = cx;
    const gap = 0.025 * H;
    let k = xs.findIndex(x => x >= cx); if (k < 0) k = xs.length - 1;
    for (let j = k; j < xs.length; j++) { if (xs[j] - hi > gap) break; hi = Math.max(hi, xs[j]); }
    for (let j = k; j >= 0; j--) { if (lo - xs[j] > gap) break; lo = Math.min(lo, xs[j]); }
    return (hi - lo) / 2;
  };
  // crotch: lowest height where the centre line has BODY (something with depth: a loincloth or
  // skirt hanging between the legs is thin front-to-back and doesn't count), above the feet
  let crotch = 0.45 * H;
  for (let y = 0.12 * H; y < 0.62 * H; y += 0.01 * H) {
    const idx = band(y, y + 0.012 * H);
    const mid = idx.filter(i => Math.abs(X[i] - cx) < 0.015 * H);
    if (mid.length < 3) continue;
    const zs = mid.map(i => Z[i]), all = idx.map(i => Z[i]);
    const depth = Math.max(...zs) - Math.min(...zs), full = Math.max(...all) - Math.min(...all);
    if (depth > 0.45 * full) { crotch = y; break; }
  }
  // neck: the narrowest centre slice between the chest and the head
  let neckY = 0.82 * H, best = Infinity;
  for (let y = Math.max(crotch + 0.2 * H, 0.6 * H); y < 0.93 * H; y += 0.01 * H) {
    const w = centreHalf(band(y, y + 0.012 * H));
    if (w > 0 && w < best) { best = w; neckY = y; }
  }
  const topY = Math.max(...Y);
  const chestIdx = band(neckY - 0.12 * H, neckY - 0.06 * H);
  const torsoHalf = centreHalf(chestIdx) || 0.12 * H;
  const shoulderY = neckY - 0.04 * H;
  const zc = idx => (idx.length ? zMid(idx) : 0);
  const hipsY = crotch + 0.04 * H;
  const P = {};
  P.hips = [cx, hipsY, zc(band(hipsY - 0.03 * H, hipsY + 0.03 * H))];
  P.neck = [cx, neckY, zc(band(neckY - 0.02 * H, neckY + 0.02 * H))];
  for (const [k, f] of [['spine', 0.25], ['spine1', 0.5], ['spine2', 0.78]]) {
    const y = hipsY + (neckY - hipsY) * f;
    P[k] = [cx, y, zc(band(y - 0.03 * H, y + 0.03 * H))];
  }
  P.head = [cx, neckY + 0.035 * H, P.neck[2]];
  P.head_end = [cx, topY, P.neck[2]];
  for (const [s, sign] of [['R', 1], ['L', -1]]) {
    // arm: the hand tip is the point of this side's arm furthest from the shoulder, within an
    // arm's reach (so a weapon held up past the shoulder doesn't count) — T-, A- or I-pose
    const shoulderLat = Math.max(torsoHalf * 0.8, 0.06 * H);
    const sh = [cx + sign * shoulderLat, shoulderY - 0.02 * H, P.spine2[2]];
    let tip = null, far = -Infinity;
    const reach = 0.42 * H;
    for (let i = 0; i < X.length; i++) {
      if (Y[i] < crotch * 0.8 || Y[i] > shoulderY + 0.02 * H) continue;
      const lat = (X[i] - cx) * sign;
      if (lat < shoulderLat * 0.9) continue;
      const d = Math.hypot(X[i] - sh[0], Y[i] - sh[1], Z[i] - sh[2]);
      if (d > reach) continue;
      const score = d + 0.3 * (lat - shoulderLat);  // prefer the far end, slightly outward
      if (score > far) { far = score; tip = [X[i], Y[i], Z[i]]; }
    }
    const far0 = tip ? Math.hypot(tip[0] - sh[0], tip[1] - sh[1], tip[2] - sh[2]) : 0;
    P[`shoulder${s}`] = [cx + sign * 0.035 * H, shoulderY, P.spine2[2]];
    P[`upper_arm${s}`] = sh;
    if (!tip || far0 < 0.15 * H) tip = [sh[0] + sign * 0.02 * H, crotch, sh[2]];  // no arm found: guess hanging down
    const a = new THREE.Vector3(...sh), t = new THREE.Vector3(...tip);
    const wrist = t.clone().add(a.clone().sub(t).normalize().multiplyScalar(0.085 * H));
    const elbow = a.clone().lerp(wrist, 0.5).add(new THREE.Vector3(0, 0, -0.015 * H));
    P[`forearm${s}`] = elbow.toArray(); P[`hand${s}`] = wrist.toArray(); P[`hand${s}_end`] = tip;
    // leg: centre of this side's geometry at knee and ankle heights
    const side = idx => idx.filter(i => (X[i] - cx) * sign > 0.01 * H);
    const kneeY = crotch * 0.5, ankleY = Math.min(0.07 * H, crotch * 0.2);
    const kIdx = side(band(kneeY - 0.02 * H, kneeY + 0.02 * H)), aIdx = side(band(ankleY - 0.015 * H, ankleY + 0.015 * H));
    const xMed = (idx, d) => (idx.length ? quantile(idx.map(i => X[i]), 0.5) : cx + sign * d);
    const legX = xMed(side(band(crotch - 0.06 * H, crotch - 0.02 * H)), 0.08 * H);
    P[`thigh${s}`] = [legX, crotch - 0.015 * H, P.hips[2]];
    P[`shin${s}`] = [xMed(kIdx, 0.08 * H), kneeY, zc(kIdx) + 0.01 * H];
    P[`foot${s}`] = [xMed(aIdx, 0.08 * H), ankleY, zc(aIdx)];
    const sole = side(band(0, 0.03 * H));
    const toeZ = sole.length ? quantile(sole.map(i => Z[i]), 0.98) : P[`foot${s}`][2] + 0.1 * H;
    const footZ = P[`foot${s}`][2];
    P[`toe${s}`] = [P[`foot${s}`][0], 0.02 * H, footZ + (toeZ - footZ) * 0.6];
    P[`toe${s}_end`] = [P[`foot${s}`][0], 0.015 * H, toeZ];
  }
  return P;
}

function fitQuadruped(pts, H) {
  const n = pts.length / 3;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, pts[i * 3]); x1 = Math.max(x1, pts[i * 3]); z0 = Math.min(z0, pts[i * 3 + 2]); z1 = Math.max(z1, pts[i * 3 + 2]); }
  const cx = (x0 + x1) / 2, W = x1 - x0, Lz = z1 - z0, zAt = f => z0 + Lz * f;
  const P = {
    hips: [cx, 0.62 * H, zAt(0.25)], spine: [cx, 0.64 * H, zAt(0.4)], spine1: [cx, 0.65 * H, zAt(0.55)], chest: [cx, 0.66 * H, zAt(0.7)],
    neck: [cx, 0.74 * H, zAt(0.8)], head: [cx, 0.84 * H, zAt(0.88)], head_end: [cx, 0.86 * H, z1],
    tail: [cx, 0.62 * H, zAt(0.12)], tail1: [cx, 0.6 * H, zAt(0.07)], tail2: [cx, 0.57 * H, zAt(0.03)], tail_end: [cx, 0.54 * H, z0],
  };
  for (const [s, sign] of [['R', 1], ['L', -1]]) {
    const lx = cx + sign * W * 0.25;
    P[`upper_arm${s}`] = [lx, 0.58 * H, zAt(0.72)]; P[`forearm${s}`] = [lx, 0.33 * H, zAt(0.73)];
    P[`hand${s}`] = [lx, 0.07 * H, zAt(0.72)]; P[`hand${s}_end`] = [lx, 0.01 * H, zAt(0.76)];
    P[`thigh${s}`] = [lx, 0.58 * H, zAt(0.25)]; P[`shin${s}`] = [lx, 0.33 * H, zAt(0.2)];
    P[`foot${s}`] = [lx, 0.07 * H, zAt(0.24)]; P[`foot${s}_end`] = [lx, 0.01 * H, zAt(0.28)];
  }
  return P;
}

// ---------- the draft rig ----------
let draft = null;
export const getDraft = () => draft;

/** Start rigging the model in the viewer from a template. Returns the joints. */
export function startRig({ template = 'humanoid', facing = '+z' } = {}) {
  const root = S.currentModel;
  need(root, 'No model is open');
  const T = TEMPLATES[template];
  need(T, `Unknown template "${template}". Templates: ${Object.keys(TEMPLATES).join(', ')}`);
  const geo = gatherGeometry(root);
  const floor = geo.box.min.y, H = geo.box.max.y - geo.box.min.y;
  const F = frameFor(root, facing), CF = charFrame(F, floor);
  // the welded points in character space
  const pts = new Float32Array(geo.W * 3), v = new THREE.Vector3();
  for (let i = 0; i < geo.W; i++) {
    const c = CF.toChar(v.set(geo.welded[i * 3], geo.welded[i * 3 + 1], geo.welded[i * 3 + 2]));
    pts[i * 3] = c.x; pts[i * 3 + 1] = c.y; pts[i * 3 + 2] = c.z;
  }
  let P;
  if (template === 'humanoid') P = fitHumanoid(pts, H);
  else if (template === 'quadruped') P = fitQuadruped(pts, H);
  else {
    let cx = 0, cz = 0; for (let i = 0; i < geo.W; i++) { cx += pts[i * 3]; cz += pts[i * 3 + 2]; }
    cx /= geo.W; cz /= geo.W;
    P = { root: [cx, 0, cz], bone1: [cx, H * 0.5, cz], bone1_end: [cx, H, cz] };
  }
  draft = {
    root, template, facing, F, CF, H, floor, geo, pts,
    joints: T.joints.map(([name, parent, end]) => ({ name, parent, end: !!end, p: new THREE.Vector3(...P[name]) })),
    props: [],  // { bone, verts: Set of welded ids }
    listeners: new Set(),
  };
  changed();
  return jointList();
}
function changed() { draft?.listeners.forEach(f => f()); }
export function onDraftChange(f) { if (draft) draft.listeners.add(f); }
export function cancelRig() { draft = null; }

function joint(name) {
  need(draft, 'No rig in progress. Start one with startRig({template}).');
  const j = draft.joints.find(x => x.name === name) || draft.joints.find(x => x.name.toLowerCase() === String(name).toLowerCase());
  need(j, `Unknown joint "${name}". Joints: ${draft.joints.map(x => x.name).join(', ')}`);
  return j;
}
/** Run fn() with the draft's prop parts tinted purple on the model (for renders). */
export function withPropTint(fn, select = null) {
  const d = draft;
  const extra = select && d ? selectVerts(d.geo, d.CF, select) : null;
  if (!d || (!d.props.length && !extra)) return fn();
  const all = new Set(); for (const p of d.props) for (const v of p.verts) all.add(v);
  const saved = [];
  for (const part of d.geo.parts) {
    const m = part.mesh, col = new Float32Array(part.count * 3);
    for (let i = 0; i < part.count; i++) col.set(extra?.has(part.weld[i]) ? [1, 0.55, 0.15] : all.has(part.weld[i]) ? [0.75, 0.45, 1] : [1, 1, 1], i * 3);
    const had = m.geometry.getAttribute('color');
    m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    saved.push([m, had, mats.map(x => x.vertexColors)]);
    mats.forEach(x => { x.vertexColors = true; x.needsUpdate = true; });
  }
  try { return fn(); } finally {
    for (const [m, had, vc] of saved) {
      if (had) m.geometry.setAttribute('color', had); else m.geometry.deleteAttribute('color');
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((x, i) => { x.vertexColors = vc[i]; x.needsUpdate = true; });
    }
  }
}

/** A coordinate grid around the draft's model (character space), for shots.js renders. */
export function draftGrid(d = draft) {
  need(d, 'No rig in progress');
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < d.pts.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], d.pts[i + k]); mx[k] = Math.max(mx[k], d.pts[i + k]); }
  const step = d.H > 4 ? 0.5 : d.H > 1.2 ? 0.1 : 0.05;
  return { toRoot: c => d.CF.toRoot(c), min: mn, max: mx, step };
}
export function jointList() {
  need(draft, 'No rig in progress. Start one with startRig({template}).');
  return {
    template: draft.template, facing: draft.facing, height: r3(draft.H),
    space: 'character space: +x right, +y up from the floor, +z forward (metres)',
    joints: draft.joints.map(j => ({ name: j.name, parent: j.parent, tip: j.end || undefined, at: j.p.toArray().map(r3), about: jointHint(j.name) || undefined })),
  };
}
const mirrorName = n => n.replace(/L(?=$|_)/, '\u0000').replace(/R(?=$|_)/, 'L').replace('\u0000', 'R');

/** Move joints: { name: [x, y, z] }. mirror (default true) moves the other side's twin too. */
export function setJoints(moves, { mirror = true } = {}) {
  need(moves && typeof moves === 'object', 'setJoints takes { jointName: [x, y, z] }');
  for (const [name, at] of Object.entries(moves)) {
    need(Array.isArray(at) && at.length === 3 && at.every(Number.isFinite), `${name}: give [x, y, z] in metres`);
    const j = joint(name);
    j.p.set(...at);
    if (mirror) {
      const twin = draft.joints.find(x => x.name === mirrorName(j.name) && x !== j);
      if (twin) twin.p.set(-at[0] + 2 * centreX(), at[1], at[2]);
    }
  }
  changed();
  return jointList();
}
function centreX() { const h = draft.joints.find(j => !j.parent); return h ? h.p.x : 0; }

export function addJoint({ name, parent, at, tip = false }) {
  need(draft, 'No rig in progress');
  need(/^[A-Za-z][\w.-]{0,40}$/.test(name || ''), 'Joint names: letters, digits, _ . - (start with a letter)');
  need(!draft.joints.some(j => j.name === name), `There is already a joint called ${name}`);
  const p = joint(parent);
  need(Array.isArray(at) && at.length === 3 && at.every(Number.isFinite), 'at: [x, y, z] in metres');
  if (p.end) p.end = false;  // a tip that gets a child becomes a bone
  draft.joints.push({ name, parent: p.name, end: !!tip, p: new THREE.Vector3(...at) });
  changed();
  return jointList();
}
export function removeJoint(name) {
  const j = joint(name);
  need(j.parent, 'The root joint stays; start over with another template instead');
  const gone = new Set([j.name]);
  let grew = true;
  while (grew) { grew = false; for (const x of draft.joints) if (!gone.has(x.name) && gone.has(x.parent)) { gone.add(x.name); grew = true; } }
  draft.joints = draft.joints.filter(x => !gone.has(x.name));
  changed();
  return jointList();
}

// ---------- automatic skin weights ----------
const segDist = (p, a, b) => {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-12, ab.lengthSq())));
  return { d: p.distanceTo(a.clone().addScaledVector(ab, t)), t };
};
const kindOf = name => {
  const n = name.toLowerCase().replace(/[lr]$/, '');
  if (/^(upper_arm|forearm|hand)/.test(n)) return 'arm';
  if (/^(thigh|shin|foot|toe)/.test(n)) return 'leg';
  return 'core';
};
const sideOf = name => (/R$|R_end$/.test(name) ? 1 : /L$|L_end$/.test(name) ? -1 : 0);

/**
 * Weights for every welded vertex: { idx: Int16Array(W*4), w: Float32Array(W*4) } over the
 * draft's bones (joints that aren't tips). Rigid nearest-bone first, with masks so arms don't
 * take the torso and legs don't take each other, then soft blends across each joint.
 */
function autoWeights(bones, pts, H, cx, hipsY, propOwner, tris) {
  const W = pts.length / 3, B = bones.length;
  const idx = new Int16Array(W * 4), w = new Float32Array(W * 4);
  const p = new THREE.Vector3();
  // 1. Euclidean distance from every vertex to every bone segment
  const eu = Array.from({ length: B }, () => new Float32Array(W));
  for (let v = 0; v < W; v++) {
    p.set(pts[v * 3], pts[v * 3 + 1], pts[v * 3 + 2]);
    for (let b = 0; b < B; b++) eu[b][v] = segDist(p, bones[b].head, bones[b].tail).d;
  }
  const allowed = (b, v) => {
    const bone = bones[b];
    if (bone.prop) return false;
    const s = sideOf(bone.name), lat = pts[v * 3] - cx;
    if (s && lat * s < -0.02 * H) return false;                                     // wrong side of the body
    if (kindOf(bone.name) === 'leg' && pts[v * 3 + 1] > hipsY + 0.04 * H) return false;  // legs stay below the hips
    return true;
  };
  // 2. each vertex to the nearest bone it can SEE from inside the body: the straight line from the
  //    vertex to the bone must not cross the surface. That keeps an arm hanging beside a wide belly,
  //    or a fist resting on a thigh, from taking the skin it touches (Baran & Popović's visibility test).
  const cast = rayCaster(pts, tris, H);
  const owner = new Int16Array(W);
  const order = new Int32Array(B);
  const q = new THREE.Vector3();
  for (let v = 0; v < W; v++) {
    if (propOwner?.has(v)) { owner[v] = propOwner.get(v); continue; }
    let n = 0;
    for (let b = 0; b < B; b++) if (allowed(b, v)) order[n++] = b;
    const cand = Array.from(order.subarray(0, n)).sort((a, b) => eu[a][v] - eu[b][v]);
    let pick = -1;
    p.set(pts[v * 3], pts[v * 3 + 1], pts[v * 3 + 2]);
    for (let k = 0; k < Math.min(4, cand.length); k++) {
      const bone = bones[cand[k]];
      const ab = bone.tail.clone().sub(bone.head);
      const t = Math.max(0, Math.min(1, p.clone().sub(bone.head).dot(ab) / Math.max(1e-12, ab.lengthSq())));
      q.copy(bone.head).addScaledVector(ab, t);
      if (!cast(p, q, v)) { pick = cand[k]; break; }
    }
    if (pick < 0) pick = cand.length ? cand[0] : (() => { let a = 0; for (let b = 1; b < B; b++) if (eu[b][v] < eu[a][v]) a = b; return a; })();
    owner[v] = pick;
  }
  // soft joints: blend parent and child across each joint, by distance along the child bone
  const blend = new Float32Array(W).fill(-1);  // child-weight where a blend applies
  const partner = new Int16Array(W).fill(-1);
  for (let c = 0; c < B; c++) {
    const child = bones[c], par = child.parentBone;
    if (!par || child.prop || par.prop) continue;
    const pi = bones.indexOf(par);
    const dir = child.tail.clone().sub(child.head);
    const len = dir.length(); dir.normalize();
    const r = 0.3 * Math.min(len, par.head.distanceTo(par.tail)) + 1e-6;
    const cs = sideOf(child.name);
    for (let v = 0; v < W; v++) {
      if (owner[v] !== c && owner[v] !== pi) continue;
      p.set(pts[v * 3], pts[v * 3 + 1], pts[v * 3 + 2]);
      if (cs && (p.x - cx) * cs < -0.01 * H) continue;  // never across the middle
      const s = p.clone().sub(child.head).dot(dir);
      if (Math.abs(s) >= r) continue;
      if (p.distanceTo(child.head) > 3 * r + len * 0.5) continue;
      const x = (s + r) / (2 * r), wc = x * x * (3 - 2 * x);
      owner[v] = c; partner[v] = pi; blend[v] = wc;  // child weight wc, parent 1 - wc
    }
  }
  for (let v = 0; v < W; v++) {
    idx[v * 4] = owner[v]; w[v * 4] = 1;
    if (blend[v] >= 0 && partner[v] >= 0) {
      w[v * 4] = blend[v]; idx[v * 4 + 1] = partner[v]; w[v * 4 + 1] = 1 - blend[v];
    }
  }
  return { idx, w };
}

// Does the segment from vertex `from` (index v) to point `to` cross the surface? A uniform grid
// of triangles, walked cell by cell (Amanatides & Woo), with Möller–Trumbore tests.
function rayCaster(pts, tris, H) {
  const cell = H / 48;
  let mn = [Infinity, Infinity, Infinity];
  for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) mn[k] = Math.min(mn[k], pts[i + k]);
  mn = mn.map(x => x - cell);
  const key = (x, y, z) => `${x},${y},${z}`;
  const cells = new Map();
  const T = tris.length / 3;
  for (let t = 0; t < T; t++) {
    const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
    const lo = [0, 1, 2].map(k => Math.floor((Math.min(pts[a * 3 + k], pts[b * 3 + k], pts[c * 3 + k]) - mn[k]) / cell));
    const hi = [0, 1, 2].map(k => Math.floor((Math.max(pts[a * 3 + k], pts[b * 3 + k], pts[c * 3 + k]) - mn[k]) / cell));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const kk = key(x, y, z); let l = cells.get(kk); if (!l) cells.set(kk, l = []); l.push(t);
    }
  }
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), pv = new THREE.Vector3(), tv = new THREE.Vector3(), qv = new THREE.Vector3();
  const A = new THREE.Vector3(), Bv = new THREE.Vector3(), Cv = new THREE.Vector3();
  const hit = (o, dir, maxT, t, vtx) => {
    const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
    if (a === vtx || b === vtx || c === vtx) return false;  // the vertex's own faces
    A.fromArray(pts, a * 3); Bv.fromArray(pts, b * 3); Cv.fromArray(pts, c * 3);
    e1.subVectors(Bv, A); e2.subVectors(Cv, A); pv.crossVectors(dir, e2);
    const det = e1.dot(pv);
    if (Math.abs(det) < 1e-12) return false;
    const inv = 1 / det; tv.subVectors(o, A);
    const u = tv.dot(pv) * inv; if (u < 0 || u > 1) return false;
    qv.crossVectors(tv, e1);
    const w = dir.dot(qv) * inv; if (w < 0 || u + w > 1) return false;
    const d = e2.dot(qv) * inv;
    return d > 0.02 * maxT && d < maxT * 0.995;
  };
  const dir = new THREE.Vector3();
  return (from, to, vtx) => {
    dir.subVectors(to, from);
    const len = dir.length();
    if (len < 1e-9) return false;
    dir.multiplyScalar(1 / len);
    const pos = [0, 1, 2].map(k => (from.getComponent(k) - mn[k]) / cell);
    const c = pos.map(Math.floor);
    const end = [0, 1, 2].map(k => Math.floor((to.getComponent(k) - mn[k]) / cell));
    const step = [0, 1, 2].map(k => (dir.getComponent(k) > 0 ? 1 : -1));
    const tMax = [0, 1, 2].map(k => { const dk = dir.getComponent(k); if (Math.abs(dk) < 1e-12) return Infinity; const nb = c[k] + (dk > 0 ? 1 : 0); return ((nb - pos[k]) * cell) / dk; });
    const tDelta = [0, 1, 2].map(k => { const dk = Math.abs(dir.getComponent(k)); return dk < 1e-12 ? Infinity : cell / dk; });
    const seen = new Set();
    for (let guard = 0; guard < 512; guard++) {
      const l = cells.get(key(c[0], c[1], c[2]));
      if (l) for (const t of l) { if (seen.has(t)) continue; seen.add(t); if (hit(from, dir, len, t, vtx)) return true; }
      if (c[0] === end[0] && c[1] === end[1] && c[2] === end[2]) break;
      const k = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
      if (tMax[k] > len) break;
      c[k] += step[k]; tMax[k] += tDelta[k];
    }
    return false;
  };
}

// Laplacian smoothing of weights along the mesh, a few rings around borders (props excluded)
function smoothWeights(sk, nbr, iterations = 2, frozen = null) {
  const W = nbr.length;
  for (let it = 0; it < iterations; it++) {
    const next = [];
    for (let v = 0; v < W; v++) {
      if (frozen?.has(v)) continue;
      const own = sk.idx[v * 4];
      let border = false;
      for (const u of nbr[v]) if (sk.idx[u * 4] !== own || sk.w[u * 4] < 0.999) { border = true; break; }
      if (!border) continue;
      const acc = new Map();
      const add = (u, f) => { for (let k = 0; k < 4; k++) { const wt = sk.w[u * 4 + k]; if (wt > 0) acc.set(sk.idx[u * 4 + k], (acc.get(sk.idx[u * 4 + k]) || 0) + wt * f); } };
      add(v, 1);
      for (const u of nbr[v]) if (!frozen?.has(u)) add(u, 1 / Math.max(1, nbr[v].length));
      next.push([v, acc]);
    }
    for (const [v, acc] of next) writeTop4(sk, v, acc);
  }
}
function writeTop4(sk, v, acc) {
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, x]) => s + x, 0) || 1;
  for (let k = 0; k < 4; k++) {
    sk.idx[v * 4 + k] = top[k] ? top[k][0] : 0;
    sk.w[v * 4 + k] = top[k] ? top[k][1] / sum : 0;
  }
}

// ---------- selecting vertices (props, painting) ----------
/**
 * sel: { sphere: {center, radius} } | { box: {min, max} } | { capsule: {a, b, radius} } | { piece: [x,y,z] }
 *      with optional { minus: <another selection> }. Character space. Returns a Set of welded ids.
 */
function selectVerts(geo, CF, sel) {
  need(sel && typeof sel === 'object', 'select: { sphere: {center, radius} } | { box: {min, max} } | { capsule: {a, b, radius} } | { piece: [x,y,z] } | { any: [several of these] }, each with optional minus');
  const W = geo.W, out = new Set(), p = new THREE.Vector3();
  const at = i => CF.toChar(p.set(geo.welded[i * 3], geo.welded[i * 3 + 1], geo.welded[i * 3 + 2]));
  const vec = (a, what) => { need(Array.isArray(a) && a.length === 3 && a.every(Number.isFinite), `${what} must be [x, y, z]`); return new THREE.Vector3(...a); };
  if (sel.sphere) {
    const c = vec(sel.sphere.center, 'sphere.center'), r = +sel.sphere.radius;
    need(r > 0, 'sphere.radius must be > 0');
    for (let i = 0; i < W; i++) if (at(i).distanceTo(c) <= r) out.add(i);
  } else if (sel.box) {
    const b = new THREE.Box3(vec(sel.box.min, 'box.min'), vec(sel.box.max, 'box.max'));
    for (let i = 0; i < W; i++) if (b.containsPoint(at(i))) out.add(i);
  } else if (sel.capsule) {
    const a = vec(sel.capsule.a, 'capsule.a'), b = vec(sel.capsule.b, 'capsule.b'), r = +sel.capsule.radius;
    need(r > 0, 'capsule.radius must be > 0');
    for (let i = 0; i < W; i++) if (segDist(at(i).clone(), a, b).d <= r) out.add(i);
  } else if (sel.piece) {
    // the connected piece of mesh nearest the point
    const c = vec(sel.piece, 'piece');
    let start = -1, bd = Infinity;
    for (let i = 0; i < W; i++) { const d = at(i).distanceTo(c); if (d < bd) { bd = d; start = i; } }
    const stack = [start]; out.add(start);
    while (stack.length) { const v = stack.pop(); for (const u of geo.nbr[v]) if (!out.has(u)) { out.add(u); stack.push(u); } }
  } else if (Array.isArray(sel.any)) {
    for (const part of sel.any) for (const i of selectVerts(geo, CF, part)) out.add(i);
  } else if (sel.ids) {
    for (const i of sel.ids) if (i >= 0 && i < W) out.add(i);
  } else throw new Error('select needs sphere, box, capsule or piece');
  if (sel.minus) for (const i of selectVerts(geo, CF, sel.minus)) out.delete(i);
  return out;
}

// ---------- prop bones ----------
/** Grow a prop selection along the prop: neighbours that sit within the prop's own thickness at
 * that point of its length (plus a little past either end) join it — so a pommel or a handle end
 * the selection just missed comes along, but the hand and body beside it don't. */
function growProp(geo, CF, verts) {
  const P = i => CF.toChar(new THREE.Vector3(geo.welded[i * 3], geo.welded[i * 3 + 1], geo.welded[i * 3 + 2]));
  const list = [...verts].map(P);
  const c = list.reduce((a, x) => a.add(x), new THREE.Vector3()).multiplyScalar(1 / list.length);
  const cov = [0, 0, 0, 0, 0, 0];
  for (const x of list) { const d = x.clone().sub(c); cov[0] += d.x * d.x; cov[1] += d.x * d.y; cov[2] += d.x * d.z; cov[3] += d.y * d.y; cov[4] += d.y * d.z; cov[5] += d.z * d.z; }
  let a = new THREE.Vector3(1, 1, 1).normalize();
  for (let k = 0; k < 30; k++) a = new THREE.Vector3(cov[0] * a.x + cov[1] * a.y + cov[2] * a.z, cov[1] * a.x + cov[3] * a.y + cov[4] * a.z, cov[2] * a.x + cov[4] * a.y + cov[5] * a.z).normalize();
  const ts = list.map(x => x.clone().sub(c).dot(a));
  const lo = Math.min(...ts), hi = Math.max(...ts), L = Math.max(1e-6, hi - lo), N = 24;
  const slice = t => Math.max(0, Math.min(N - 1, Math.floor(((t - lo) / L) * N)));
  const rad = new Float32Array(N);
  list.forEach((x, i) => { const r = x.clone().sub(c).addScaledVector(a, -ts[i]).length(); const k = slice(ts[i]); rad[k] = Math.max(rad[k], r); });
  for (let k = 1; k < N; k++) if (!rad[k]) rad[k] = rad[k - 1];
  for (let k = N - 2; k >= 0; k--) if (!rad[k]) rad[k] = rad[k + 1];
  const out = new Set(verts), queue = [...verts];
  while (queue.length) {
    const v = queue.pop();
    for (const u of geo.nbr[v]) {
      if (out.has(u)) continue;
      const x = P(u), t = x.clone().sub(c).dot(a);
      if (t < lo - 0.15 * L || t > hi + 0.15 * L) continue;
      const k = slice(t), allow = Math.max(rad[Math.max(0, k - 1)], rad[k], rad[Math.min(N - 1, k + 1)]) * 1.3;
      if (x.clone().sub(c).addScaledVector(a, -t).length() > allow) continue;
      out.add(u); queue.push(u);
    }
  }
  return out;
}

function propAxis(geo, CF, verts, grip) {
  // principal axis of the selected points; the bone runs from the grip along it to the far end
  const P = [...verts].map(i => CF.toChar(new THREE.Vector3(geo.welded[i * 3], geo.welded[i * 3 + 1], geo.welded[i * 3 + 2])));
  const c = P.reduce((s, x) => s.add(x), new THREE.Vector3()).multiplyScalar(1 / P.length);
  const cov = [0, 0, 0, 0, 0, 0];
  for (const x of P) { const d = x.clone().sub(c); cov[0] += d.x * d.x; cov[1] += d.x * d.y; cov[2] += d.x * d.z; cov[3] += d.y * d.y; cov[4] += d.y * d.z; cov[5] += d.z * d.z; }
  let a = new THREE.Vector3(1, 1, 1).normalize();
  for (let k = 0; k < 30; k++) {  // power iteration
    a = new THREE.Vector3(cov[0] * a.x + cov[1] * a.y + cov[2] * a.z, cov[1] * a.x + cov[3] * a.y + cov[4] * a.z, cov[2] * a.x + cov[4] * a.y + cov[5] * a.z).normalize();
  }
  const g = grip ? grip.clone() : c.clone();
  const tg = g.clone().sub(c).dot(a);
  const ts = P.map(x => x.clone().sub(c).dot(a));
  const lo = Math.min(...ts), hi = Math.max(...ts);
  const head = c.clone().addScaledVector(a, Math.max(lo, Math.min(hi, tg)));
  const tail = c.clone().addScaledVector(a, Math.abs(hi - tg) >= Math.abs(lo - tg) ? hi : lo);
  return { head, tail, count: P.length };
}

/** In a draft rig: make a prop bone under `parent` that owns the selected vertices rigidly. */
export function draftProp({ name = 'prop', parent, select, grow = true }) {
  need(draft, 'No rig in progress. On a model that is already rigged, use addPropBone.');
  const par = joint(parent);
  need(!par.end, `${parent} is a tip; pick a bone (for a weapon, the hand)`);
  let verts = selectVerts(draft.geo, draft.CF, select);
  if (grow && verts.size >= 3) verts = growProp(draft.geo, draft.CF, verts);
  need(verts.size >= 3, 'The selection caught no part of the model; check the coordinates (character space)');
  need(verts.size < draft.geo.W * 0.6, `The selection caught ${Math.round(verts.size / draft.geo.W * 100)}% of the model — too much for a prop. If the prop is fused to the body, select it with a box, sphere or capsule instead of piece`);
  const ax = propAxis(draft.geo, draft.CF, verts, par.p);
  const nm = draft.joints.some(j => j.name === name) ? `${name}${draft.joints.length}` : name;
  draft.joints.push({ name: nm, parent: par.name, end: false, p: ax.head, prop: true });
  draft.joints.push({ name: `${nm}_end`, parent: nm, end: true, p: ax.tail });
  draft.props.push({ bone: nm, verts });
  changed();
  return { ok: true, bone: nm, vertices: verts.size, from: ax.head.toArray().map(r3), to: ax.tail.toArray().map(r3) };
}

// ---------- binding: build the skinned model ----------
/** Build bones and skin weights from the draft; replaces the model's meshes and skeleton.
 * Existing animations are retargeted to the new skeleton where its bones can be matched. */
export function bindRig({ smooth = 2 } = {}) {
  need(draft, 'No rig in progress. Start one with startRig({template}).');
  const root = draft.root;
  need(root === S.currentModel, 'The model changed since the rig was started; start again');
  const { geo, CF } = draft;
  // bones (joints with children), in parent-first order
  const byName = new Map(draft.joints.map(j => [j.name, j]));
  const order = [];
  const visit = j => { order.push(j); for (const k of draft.joints) if (k.parent === j.name) visit(k); };
  draft.joints.filter(j => !j.parent).forEach(visit);
  const rootPos = j => CF.toRoot(j.p);  // root space
  const childOf = j => {
    const kids = draft.joints.filter(k => k.parent === j.name);
    if (!kids.length) return null;
    // the main child: a tip, or the one furthest along (spine over shoulders, shin over nothing)
    const pref = { hips: ['spine'], spine2: ['neck'], chest: ['neck'] }[j.name];
    return (pref && kids.find(k => pref.includes(k.name))) || kids.sort((a, b) => b.p.distanceTo(j.p) - a.p.distanceTo(j.p))[0];
  };
  const weighted = order.filter(j => !j.end);
  const centre = draft.joints.find(j => !j.parent);
  const hipsY = (byName.get('hips') || centre).p.y;
  const bonesW = weighted.map(j => {
    const c = childOf(j);
    const tail = c ? c.p.clone() : j.p.clone().add(new THREE.Vector3(0, draft.H * 0.05, 0));
    return { name: j.name, head: j.p.clone(), tail, prop: !!j.prop };
  });
  bonesW.forEach((b, i) => { const pj = byName.get(weighted[i].parent); b.parentBone = pj ? bonesW.find(x => x.name === pj.name) || null : null; });
  const propOwner = new Map();
  for (const pr of draft.props) { const bi = bonesW.findIndex(b => b.name === pr.bone); for (const v of pr.verts) propOwner.set(v, bi); }
  const sk = autoWeights(bonesW, draft.pts, draft.H, centre.p.x, hipsY, propOwner, geo.tris);
  smoothWeights(sk, geo.nbr, smooth, new Set(propOwner.keys()));

  // keep the old skeleton and clips aside to retarget from
  const oldClips = usableClips(S.animClips || []);
  const old = new THREE.Group();
  const kids = [...root.children];
  const restore = restMatrices(root);
  // the bones: identity rotations, positions relative to the parent joint (root space)
  const armature = new THREE.Group(); armature.name = 'Armature';
  const boneOf = new Map();
  for (const j of order) {
    const b = new THREE.Bone(); b.name = j.name;
    const pj = byName.get(j.parent);
    b.position.copy(pj ? rootPos(j).sub(rootPos(pj)) : rootPos(j));
    (pj ? boneOf.get(pj.name) : armature).add(b);
    boneOf.set(j.name, b);
  }
  // the meshes, baked to root space, skinned
  const skinBones = order.map(j => boneOf.get(j.name));  // tips too (unweighted), so every bone has a direction
  const toSkin = weighted.map(j => order.indexOf(j));
  const meshes = [];
  for (const part of geo.parts) {
    const src = part.mesh, g = src.geometry.clone();
    for (const a of ['skinIndex', 'skinWeight', 'skinIndex1', 'skinWeight1']) if (g.attributes[a]) g.deleteAttribute(a);
    g.morphAttributes = {};
    g.setAttribute('position', new THREE.BufferAttribute(part.pos.slice(), 3));
    if (g.attributes.normal) {
      const n = g.attributes.normal, v = new THREE.Vector3(), out = new Float32Array(n.count * 3);
      const nm = new THREE.Matrix3().getNormalMatrix(part.M);
      const skin = part.skinned ? skinNormalMatrices(src, part.M) : null;
      for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i).applyMatrix3(skin ? skin(i) : nm).normalize(); out.set([v.x, v.y, v.z], i * 3); }
      g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    }
    if (g.attributes.tangent) g.deleteAttribute('tangent');
    const si = new Uint16Array(part.count * 4), sw = new Float32Array(part.count * 4);
    for (let i = 0; i < part.count; i++) {
      const wv = part.weld[i];
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = toSkin[sk.idx[wv * 4 + k]]; sw[i * 4 + k] = sk.w[wv * 4 + k]; }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.computeBoundingBox(); g.computeBoundingSphere();
    const m = new THREE.SkinnedMesh(g, src.material);
    m.name = src.name || 'mesh';
    m.castShadow = src.castShadow; m.receiveShadow = src.receiveShadow;
    meshes.push(m);
  }
  restore();
  for (const k of kids) { root.remove(k); old.add(k); }
  root.add(armature);
  for (const m of meshes) root.add(m);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(skinBones);
  for (const m of meshes) m.bind(skeleton);
  rememberRest(root);
  forgetRig(root);

  // carry the old animations over to the new skeleton
  const clips = [], dropped = [];
  if (oldClips.length) {
    old.updateMatrixWorld(true);
    for (const c of oldClips) {
      try { const f = fitClip(root, { root: old, name: 'previous rig', clips: oldClips }, c, []); f.clip.name = c.name; clips.push(f.clip); }
      catch (e) { dropped.push(`${c.name} (${e.message})`); }
    }
  }
  const summary = {
    ok: true, bones: skinBones.length, meshes: meshes.length, vertices: geo.W,
    props: draft.props.map(p => ({ bone: p.bone, vertices: p.verts.size })),
    animationsKept: clips.map(c => c.name), animationsDropped: dropped,
  };
  draft = null;
  S.dirty = true;
  return { summary, clips };
}

// ---------- on any skinned model: prop bones and weight painting ----------
function skinnedMeshes(root) { const out = []; root.traverse(o => { if (o.isSkinnedMesh) out.push(o); }); return out; }
function liveFrame(root) {
  const I = rigInfo(root, S.animClips);
  return { I, CF: charFrame({ fwd: I.fwd, right: I.right }, I.floor) };
}

/** Add a bone under `parent` (e.g. a hand) that moves the selected part rigidly: an axe, a sword, a shield. */
export function addPropBone({ name = 'prop', parent, select, grow = true }) {
  const root = S.currentModel;
  need(root, 'No model is open');
  const meshes = skinnedMeshes(root);
  need(meshes.length, 'This model is not rigged yet. Start a rig (startRig) and use draftProp, or rig it with Meshy first');
  const { I, CF } = liveFrame(root);
  const par = I.byName.get(parent) || [...I.byName.values()].find(b => b.name.toLowerCase() === String(parent).toLowerCase());
  need(par, `Unknown bone "${parent}". Bones: ${I.bones.map(b => b.name).join(', ')}`);
  need(!I.byName.has(name), `There is already a bone called ${name}`);
  const geo = gatherGeometry(root);
  let verts = selectVerts(geo, CF, select);
  need(verts.size >= 3, 'The selection caught no part of the model; check the coordinates (character space, as getSkeleton reports joints)');
  if (grow) verts = growProp(geo, CF, verts);
  need(verts.size < geo.W * 0.6, `The selection caught ${Math.round(verts.size / geo.W * 100)}% of the model — too much for a prop. Narrow it with a box, sphere or capsule`);
  const grip = CF.toChar(I.rest.get(par).p.clone());
  const ax = propAxis(geo, CF, verts, grip);
  const undo = restMatrices(root);
  try {
    const headW = CF.toRoot(ax.head).applyMatrix4(root.matrixWorld), tailW = CF.toRoot(ax.tail).applyMatrix4(root.matrixWorld);
    const bone = new THREE.Bone(); bone.name = name;
    bone.position.copy(headW.clone().applyMatrix4(par.matrixWorld.clone().invert()));
    par.add(bone); bone.updateMatrixWorld(true);
    const end = new THREE.Bone(); end.name = `${name}_end`;
    end.position.copy(tailW.clone().applyMatrix4(bone.matrixWorld.clone().invert()));
    bone.add(end); end.updateMatrixWorld(true);
    // extend each skeleton (shared skeletons once) with the new bones
    const done = new Map();
    for (const m of meshes) {
      if (!m.skeleton.bones.includes(par)) continue;
      let next = done.get(m.skeleton);
      if (!next) {
        const inv = b => b.matrixWorld.clone().invert().multiply(m.matrixWorld).multiply(m.bindMatrix.clone().invert());
        next = new THREE.Skeleton([...m.skeleton.bones, bone, end], [...m.skeleton.boneInverses.map(x => x.clone()), inv(bone), inv(end)]);
        done.set(m.skeleton, next);
      }
      const bi = next.bones.indexOf(bone);
      m.skeleton = next;
      const part = geo.parts.find(p => p.mesh === m);
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
      for (let i = 0; i < part.count; i++) {
        if (!verts.has(part.weld[i])) continue;
        si.setXYZW(i, bi, 0, 0, 0); sw.setXYZW(i, 1, 0, 0, 0);
      }
      si.needsUpdate = true; sw.needsUpdate = true;
    }
    for (const b of [bone, end]) b.userData.restLocal = { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() };
  } finally { undo(); }
  forgetRig(root);
  S.dirty = true;
  return { ok: true, bone: name, parent: par.name, vertices: verts.size, from: ax.head.toArray().map(r3), to: ax.tail.toArray().map(r3) };
}

/**
 * Paint weights on a skinned model: add (amount > 0) or take away (amount < 0) influence of `bone`
 * inside a sphere (character space), with a soft falloff. mode 'smooth' evens weights out instead.
 */
export function paintWeights({ bone, center, radius, amount = 0.5, mode = 'add', ids = null }) {
  const root = S.currentModel;
  need(root, 'No model is open');
  const meshes = skinnedMeshes(root);
  need(meshes.length, 'This model is not rigged');
  const { I, CF } = liveFrame(root);
  const b = I.byName.get(bone);
  need(b || mode === 'smooth', `Unknown bone "${bone}"`);
  const geo = gatherGeometry(root);
  const c = center ? new THREE.Vector3(...center) : null;
  const sel = ids ? new Set(ids) : selectVerts(geo, CF, { sphere: { center, radius } });
  let touched = 0;
  for (const m of meshes) {
    const part = geo.parts.find(p => p.mesh === m);
    const bi = b ? m.skeleton.bones.indexOf(b) : -1;
    if (b && bi < 0) continue;
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const first = new Map();
    if (mode === 'smooth') for (let i = part.count - 1; i >= 0; i--) first.set(part.weld[i], i);
    for (let i = 0; i < part.count; i++) {
      const wv = part.weld[i];
      if (!sel.has(wv)) continue;
      const p = CF.toChar(new THREE.Vector3(geo.welded[wv * 3], geo.welded[wv * 3 + 1], geo.welded[wv * 3 + 2]));
      const fall = c && radius ? Math.max(0, 1 - p.distanceTo(c) / radius) : 1;
      const acc = new Map();
      for (let k = 0; k < 4; k++) { const x = sw.getComponent(i, k); if (x > 0) acc.set(si.getComponent(i, k), x); }
      if (mode === 'smooth') {
        // average with neighbours (same mesh)
        for (const u of geo.nbr[wv]) {
          const j = first.get(u);
          if (j === undefined) continue;
          for (let k = 0; k < 4; k++) { const x = sw.getComponent(j, k); if (x > 0) acc.set(si.getComponent(j, k), (acc.get(si.getComponent(j, k)) || 0) + x * 0.25 * fall); }
        }
      } else {
        acc.set(bi, Math.max(0, (acc.get(bi) || 0) + amount * fall));
      }
      const top = [...acc].filter(([, x]) => x > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4);
      const sum = top.reduce((s, [, x]) => s + x, 0);
      if (!sum) continue;
      for (let k = 0; k < 4; k++) { si.setComponent(i, k, top[k] ? top[k][0] : 0); sw.setComponent(i, k, top[k] ? top[k][1] / sum : 0); }
      touched++;
    }
    si.needsUpdate = true; sw.needsUpdate = true;
  }
  S.dirty = true;
  return { ok: true, verticesChanged: touched };
}

/** How much of the model each bone moves (share of vertices it leads), for a quick sanity check. */
export function weightSummary() {
  const root = S.currentModel;
  need(root, 'No model is open');
  const out = new Map();
  let total = 0;
  for (const m of skinnedMeshes(root)) {
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      let best = 0, bk = 0;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > best) { best = sw.getComponent(i, k); bk = k; }
      const name = m.skeleton.bones[si.getComponent(i, bk)]?.name || '?';
      out.set(name, (out.get(name) || 0) + 1); total++;
    }
  }
  return Object.fromEntries([...out].sort((a, b) => b[1] - a[1]).map(([n, c]) => [n, `${Math.round(c / total * 1000) / 10}%`]));
}

/** Per-vertex colour of one bone's weight (for the weight view). */
export function weightColors(mesh, boneName) {
  const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
  const bi = mesh.skeleton.bones.findIndex(b => b.name === boneName);
  const col = new Float32Array(si.count * 3);
  for (let i = 0; i < si.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
    // dark blue (0) -> green -> yellow -> red (1)
    const c = new THREE.Color().setHSL((1 - w) * 0.66, 0.9, 0.22 + 0.33 * w);
    col.set([c.r, c.g, c.b], i * 3);
  }
  return col;
}

export { describe, selectVerts, gatherGeometry, charFrame, liveFrame };
