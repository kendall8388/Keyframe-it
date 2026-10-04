// Free polygon reduction, done here in the browser with meshoptimizer (MIT, vendor/jsm/libs).
// Edges collapse where the shape changes least, UV seams are kept as seams, and every vertex that
// survives keeps its own UV, normal, skin weights and morph offsets — so the texture still fits
// with no re-bake, and a rigged, animated model stays rigged and animated.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { S } from './state.js';
import { forgetRig } from './pose.js';

const need = (ok, msg) => { if (!ok) throw new Error(msg); };

function meshesOf(root) {
  const out = [];
  root.traverse(o => { if (o.isMesh && !o.userData.helper && !o.userData.bone && o.geometry?.attributes.position) out.push(o); });
  return out;
}
const realGeo = m => m.userData.origGeo || m.geometry;  // the viewer may be showing a shading variant
const triCount = g => Math.round((g.index ? g.index.count : g.attributes.position.count) / 3);

/** Triangles in the model as stored (not a shading variant). */
export function countTriangles(root = S.currentModel) {
  if (!root) return 0;
  return meshesOf(root).reduce((s, m) => s + triCount(realGeo(m)), 0);
}

// raw copy of the kept vertices of one attribute, same array type and normalisation
function subsetAttr(a, keep) {
  const is = a.itemSize, n = keep.length;
  if (a.isInterleavedBufferAttribute) {
    const src = a.data.array, stride = a.data.stride, off = a.offset;
    const out = new src.constructor(n * is);
    for (let i = 0; i < n; i++) { const b = keep[i] * stride + off; for (let c = 0; c < is; c++) out[i * is + c] = src[b + c]; }
    return new THREE.BufferAttribute(out, is, a.normalized);
  }
  const src = a.array, out = new src.constructor(n * is);
  for (let i = 0; i < n; i++) { const b = keep[i] * is; for (let c = 0; c < is; c++) out[i * is + c] = src[b + c]; }
  const r = new THREE.BufferAttribute(out, is, a.normalized);
  r.name = a.name;
  return r;
}

function reduceGeometry(MS, g0, ratio, minTris) {
  let g = g0;
  if (!g.index) g = mergeVertices(g);  // a triangle soup has nothing to collapse
  const pos = g.attributes.position, n = pos.count;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i); }
  // UVs and normals steer the collapses so the texture and shading drift as little as possible
  const uv = g.attributes.uv, nr = g.attributes.normal;
  const A = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    if (uv) { A[i * 5] = uv.getX(i); A[i * 5 + 1] = uv.getY(i); }
    if (nr) { A[i * 5 + 2] = nr.getX(i); A[i * 5 + 3] = nr.getY(i); A[i * 5 + 4] = nr.getZ(i); }
  }
  const W = [uv ? 0.5 : 0, uv ? 0.5 : 0, nr ? 0.15 : 0, nr ? 0.15 : 0, nr ? 0.15 : 0];
  const Wp = [uv ? 2 : 0, uv ? 2 : 0, nr ? 0.15 : 0, nr ? 0.15 : 0, nr ? 0.15 : 0];
  const idx = g.index.array;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
  const parts = [];
  let worst = 0;
  for (const gr of groups) {
    const src = Uint32Array.from(idx.subarray(gr.start, gr.start + gr.count));
    const want = Math.max(minTris, Math.floor((src.length / 3) * ratio)) * 3;
    if (want >= src.length) { parts.push([gr, src]); continue; }
    // a small error budget first (best quality), keeping UV seams intact. Generated models often
    // have their texture cut into thousands of islands, which locks nearly every edge; then the
    // seams may collapse too ('Permissive'), with the UV weight keeping the texture from sliding
    let res = null, err = 0;
    for (const [e, flags] of [[0.01, []], [0.03, []], [0.01, ['Permissive']], [0.03, ['Permissive']], [0.08, ['Permissive']]]) {
      [res, err] = MS.simplifyWithAttributes(src, P, 3, A, 5, flags.length ? Wp : W, null, want, e, flags);
      if (res.length <= want * 1.15) break;
    }
    worst = Math.max(worst, err);
    parts.push([gr, res]);
  }
  // keep only the vertices still in use, renumbered in first-use order
  const map = new Int32Array(n).fill(-1), keep = [];
  for (const [, r] of parts) for (const v of r) if (map[v] < 0) { map[v] = keep.length; keep.push(v); }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, subsetAttr(a, keep));
  for (const [name, list] of Object.entries(g.morphAttributes || {})) out.morphAttributes[name] = list.map(a => subsetAttr(a, keep));
  out.morphTargetsRelative = g.morphTargetsRelative;
  const total = parts.reduce((s, [, r]) => s + r.length, 0);
  const I = keep.length > 65535 ? new Uint32Array(total) : new Uint16Array(total);
  let at = 0;
  for (const [gr, r] of parts) {
    const start = at;
    for (const v of r) I[at++] = map[v];
    if (g.groups.length) out.addGroup(start, r.length, gr.materialIndex);
  }
  out.setIndex(new THREE.BufferAttribute(I, 1));
  out.name = g0.name;
  out.userData = { ...g0.userData };
  out.computeBoundingBox(); out.computeBoundingSphere();
  if (g !== g0) g.dispose();
  return { geo: out, error: worst };
}

/**
 * Reduce the open model to about `triangles` triangles (spread over its meshes by size), in place.
 * Returns { before, after, meshes, error } — error is the largest shape change as a fraction of the
 * model's size (0.01 = 1%).
 */
export async function reduceModel({ triangles } = {}) {
  const root = S.currentModel;
  need(root, 'No model is open');
  const before = countTriangles(root);
  const target = Math.round(+triangles);
  need(target >= 500, 'Aim for at least 500 triangles');
  need(target < before * 0.95, `This model already has ${before.toLocaleString('en-US')} triangles; pick a lower target`);
  const { MeshoptSimplifier: MS } = await import('three/addons/libs/meshopt_simplifier.module.js');
  need(MS.supported !== false, 'This browser has no WebAssembly, which the free reducer needs');
  await MS.ready;
  const ratio = target / before;
  let worst = 0;
  const meshes = meshesOf(root);
  for (const m of meshes) {
    const g0 = realGeo(m);
    const { geo, error } = reduceGeometry(MS, g0, ratio, 4);
    worst = Math.max(worst, error);
    // drop the viewer's shading variants of the old geometry
    for (const v of Object.values(m.userData.shadeCache || {})) v.dispose?.();
    delete m.userData.shadeCache;
    if (m.geometry !== g0) m.geometry.dispose();
    g0.dispose();
    m.geometry = geo;
    m.userData.origGeo = geo;
    if (m.isSkinnedMesh) m.normalizeSkinWeights?.();
  }
  forgetRig(root);
  S.dirty = true;
  return { ok: true, before, after: countTriangles(root), meshes: meshes.length, error: Math.round(worst * 10000) / 10000 };
}
