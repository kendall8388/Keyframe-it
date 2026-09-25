'use strict';
/* Skinning: part paints, bone weights, the deforming mesh, cloth, final bone matrices. */
/* ================= skinning ================= */
function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy || 1e-9; let t = ((px - ax) * dx + (py - ay) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - ax - dx * t, py - ay - dy * t); }
const DX8 = [1, -1, 0, 0, 1, 1, -1, -1], DY8 = [0, 0, 1, -1, 1, -1, 1, -1], DC8 = [5, 5, 5, 5, 7, 7, 7, 7];
const INF = 0x3fffffff;
function geodesic(mask, w, h, seeds, dist) {
  dist.fill(INF);
  const B = [[], [], [], [], [], [], [], []];
  for (const s of seeds) { dist[s] = 0; B[0].push(s); }
  let cur = 0, pending = seeds.length;
  while (pending > 0) {
    const bk = B[cur & 7];
    while (bk.length) {
      const i = bk.pop(); pending--;
      if (dist[i] !== cur) continue;
      const x = i % w, y = (i - x) / w;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k], ny = y + DY8[k]; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (!mask[j]) continue;
        const nd = cur + DC8[k]; if (nd < dist[j]) { dist[j] = nd; B[nd & 7].push(j); pending++; }
      }
    }
    cur++;
  }
}

/* painted parts: mode 0 auto, 1 bind (follow bone, blended), 2 prop (rigid), 3 cloth (secondary motion)
   layer 0 with its bone, 1 in front of body, 2 behind body */
function newPaint(S) { return { mode: new Uint8Array(S.w * S.h), bone: new Uint8Array(S.w * S.h), layer: new Uint8Array(S.w * S.h) }; }
function initPaints(S, rig) {
  rig.paints = S.layers.map(L => { const P = newPaint(S); if (L.role.mode) for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { P.mode[i] = L.role.mode; P.bone[i] = L.role.bone; P.layer[i] = L.role.layer; } return P; });
}
function partZ(mode, bone, layer) {
  if (mode <= 1 || layer === 0) return BONES[Math.min(bone, NB - 1)].z * 2 + 20 + (mode >= 2 ? 1 : 0);
  if (layer === 1) return mode === 2 ? 60 : 55;
  return mode === 2 ? 6 : 4;
}
const top3 = (arr, off, n, out) => { out[0] = out[1] = out[2] = -1; for (let b = 0; b < n; b++) { const x = arr[off + b]; if (x <= 0) continue; if (out[0] < 0 || x > arr[off + out[0]]) { out[2] = out[1]; out[1] = out[0]; out[0] = b; } else if (out[1] < 0 || x > arr[off + out[1]]) { out[2] = out[1]; out[1] = b; } else if (out[2] < 0 || x > arr[off + out[2]]) out[2] = b; } };
function buildMesh(S, rig) {
  const { w, h } = S; const J = rig.J; const n = w * h; const VWH = (w + 1) * (h + 1), VW = w + 1;
  if (!rig.paints || rig.paints.length !== S.layers.length) initPaints(S, rig);
  const sig = Math.max(0.5, rig.soft) * 5;
  const vx = [], vy = [], vCl = [], vFx = [], vIs = [], vbA = [], vwA = [], vPr = [], props = [];
  const Q = { qv: [], qcol: [], qover: [], qbone: [], qglow: [], qz: [], px: [], ql: [], qslot: [] };
  const cloth = []; const parts = { props: 0, cloth: 0, jiggle: 0, painted: 0 }; const vmap = new Map(); const t3 = [0, 0, 0];
  const dist = new Int32Array(n); const q = new Int32Array(n); const e = new Float32Array(NB);
  for (let li = 0; li < S.layers.length; li++) {
    const L = S.layers[li], P = rig.paints[li]; const PM = P.mode, PB = P.bone, PL = P.layer, rigidLayer = !!(L.role && L.role.part);
    const op = []; for (let i = 0; i < n; i++) if (L.mask[i]) op.push(i);
    const nOp = op.length; if (!nOp) continue;
    const body = new Uint8Array(n); let nBody = 0; for (const i of op) if (PM[i] <= 1) { body[i] = 1; nBody++; }
    const isl = i => (S.top[i] === li ? S.island[i] : -1);
    const D = new Float32Array(nOp * NB);
    if (nBody) for (let b = 0; b < NB; b++) {
      const segs = BT.influence(b, J); const seeds = new Set();
      for (const [A, B] of segs) {
        const len = Math.hypot(B[0] - A[0], B[1] - A[1]); const st = Math.max(1, Math.ceil(len * 2));
        for (let i = 0; i <= st; i++) { const t = i / st; const x = Math.floor(A[0] + (B[0] - A[0]) * t), y = Math.floor(A[1] + (B[1] - A[1]) * t); if (x >= 0 && y >= 0 && x < w && y < h && body[y * w + x] && PM[y * w + x] === 0 && isl(y * w + x) < 0) seeds.add(y * w + x); }
      }
      for (const i of op) if (PM[i] === 1 && PB[i] === b) seeds.add(i);
      if (!seeds.size) { const [A, B] = segs[0]; let bi = -1, bd = 1e9; for (const i of op) { if (!body[i] || isl(i) >= 0) continue; const d = segDist(i % w + .5, Math.floor(i / w) + .5, A[0], A[1], B[0], B[1]); if (d < bd) { bd = d; bi = i; } } if (bi >= 0) seeds.add(bi); }
      geodesic(body, w, h, seeds, dist);
      for (let k = 0; k < nOp; k++) {
        const i = op[k]; if (!body[i]) continue; let d = dist[i];
        if (d >= INF) { const x = i % w + .5, y = Math.floor(i / w) + .5; let m = 1e9; for (const [A, B] of segs) m = Math.min(m, segDist(x, y, A[0], A[1], B[0], B[1])); d = m * 5; }
        D[k * NB + b] = d;
      }
    }
    const pb = new Uint8Array(nOp * 3), pw = new Float32Array(nOp * 3);
    for (let k = 0; k < nOp; k++) {
      const i = op[k];
      if (PM[i] >= 1) { pb[k * 3] = Math.min(PB[i], NB - 1); pw[k * 3] = 1; continue; }
      let dmin = 1e9; for (let b = 0; b < NB; b++) dmin = Math.min(dmin, D[k * NB + b]);
      for (let b = 0; b < NB; b++) e[b] = Math.exp(-(D[k * NB + b] - dmin) / sig);
      top3(e, 0, NB, t3);
      if (isl(i) >= 0) { pb[k * 3] = t3[0]; pw[k * 3] = 1; continue; }
      let s = 0; for (let j = 0; j < 3; j++) if (t3[j] >= 0) s += e[t3[j]];
      for (let j = 0; j < 3; j++) { pb[k * 3 + j] = Math.max(0, t3[j]); pw[k * 3 + j] = t3[j] < 0 ? 0 : e[t3[j]] / s; }
    }
    // groups: 0 body; each prop (bone, draw order) a rigid piece; each connected cloth patch its own piece
    const grp = new Int32Array(n).fill(-1); const groups = [{ kind: 'body' }]; const propKey = new Map();
    for (const i of op) {
      if (PM[i] <= 1) { grp[i] = 0; continue; }
      if (PM[i] === 5) { const key = 512 + PB[i] * 4 + PL[i]; if (!propKey.has(key)) { propKey.set(key, groups.length); groups.push({ kind: 'swap' }); } grp[i] = propKey.get(key); continue; }
      if (PM[i] === 2) { const key = PB[i] * 4 + PL[i]; if (!propKey.has(key)) { propKey.set(key, groups.length); groups.push({ kind: 'prop', pidx: props.length }); props.push({ bone: Math.min(PB[i], NB - 1), layer: PL[i], li }); parts.props++; } grp[i] = propKey.get(key); }
    }
    // cloth: one garment per (bone, draw order), so scattered brush strokes still hang and swing together
    const clothKey = new Map();
    for (const i of op) {
      if (PM[i] !== 3 && PM[i] !== 4) continue; const jig = PM[i] === 4; const key = (jig ? 64 : 0) + PB[i] * 4 + PL[i]; let g = clothKey.get(key);
      if (g === undefined) { g = groups.length; clothKey.set(key, g); groups.push({ kind: 'cloth', jig, bone: Math.min(PB[i], NB - 1), layer: PL[i], top: 1e9, bot: -1, idx: cloth.length, px: [] }); cloth.push(groups[g]); if (jig) parts.jiggle++; else parts.cloth++; }
      grp[i] = g; const c = groups[g], y = Math.floor(i / w); if (y < c.top) c.top = y; if (y > c.bot) c.bot = y; c.px.push(i);
    }
    for (const c of cloth) if (c.px && c.jig) {
      // jiggle part: anchored where it meets its bone, swings along its own axis (hair, tails, ears, chains)
      const b = BONES[c.bone], A = J[b.a], B = J[b.b]; let dmin = 1e9, dmax = -1e9;
      const ds = c.px.map(j => { const d = segDist(j % w + .5, Math.floor(j / w) + .5, A[0], A[1], B[0], B[1]); if (d < dmin) dmin = d; if (d > dmax) dmax = d; return d; });
      const lim = dmin + Math.max(1.5, (dmax - dmin) * 0.12); let sx = 0, sy = 0, sc = 0;
      c.px.forEach((j, k) => { if (ds[k] <= lim) { sx += j % w + .5; sy += Math.floor(j / w) + .5; sc++; } });
      c.ax = sx / sc; c.ay = sy / sc; let far = 0, fx = c.ax, fy = c.ay;
      for (const j of c.px) { const x = j % w + .5, y = Math.floor(j / w) + .5, d = Math.hypot(x - c.ax, y - c.ay); if (d > far) { far = d; fx = x; fy = y; } }
      c.rx = fx - c.ax; c.ry = fy - c.ay; c.len = Math.max(2, far); c.top = Math.floor(c.ay); c.seed = (c.idx * 2.399) % TAU; delete c.px;
    }
    for (const c of cloth) if (c.px) {
      let sx = 0, sc = 0; const lim = c.top + Math.max(2, (c.bot - c.top) * 0.12);
      for (const j of c.px) if (Math.floor(j / w) <= lim) { sx += j % w + .5; sc++; }
      c.ax = sc ? sx / sc : (c.px[0] % w) + .5; c.ay = c.top; c.len = Math.max(2, c.bot + 1 - c.top); c.seed = (c.idx * 2.399) % TAU; delete c.px;
    }
    for (const i of op) if (PM[i]) parts.painted++;
    // vertices (shared only inside a group of this layer)
    const V0 = vx.length;
    const qv = new Int32Array(nOp * 4);
    for (let k = 0; k < nOp; k++) {
      const i = op[k], x = i % w, y = (i - x) / w; const c0 = y * VW + x; const cs = [c0, c0 + 1, c0 + VW + 1, c0 + VW]; const g = grp[i]; const G = groups[g];
      for (let j = 0; j < 4; j++) {
        const key = (li * 256 + g) * VWH + cs[j]; let v = vmap.get(key);
        if (v === undefined) { v = vx.length; vmap.set(key, v); const cx = cs[j] % VW, cy = Math.floor(cs[j] / VW); vx.push(cx); vy.push(cy); vCl.push(G.kind === 'cloth' ? G.idx : -1); vFx.push(G.kind !== 'cloth' ? 0 : G.jig ? clamp(((cx - G.ax) * G.rx + (cy - G.ay) * G.ry) / (G.len * G.len), 0, 1) : clamp((cy - G.top) / G.len, 0, 1)); vIs.push(-1); vPr.push(G.kind === 'prop' ? G.pidx : -1); }
        qv[k * 4 + j] = v;
      }
    }
    const NV = vx.length - V0; const acc = new Float32Array(NV * NB);
    for (let k = 0; k < nOp; k++) {
      const i = op[k]; const il = grp[i] === 0 ? isl(i) : -1;
      for (let j = 0; j < 4; j++) { const v = qv[k * 4 + j]; if (il >= 0) vIs[v] = il; for (let m = 0; m < 3; m++) acc[(v - V0) * NB + pb[k * 3 + m]] += pw[k * 3 + m]; }
    }
    for (let v = 0; v < NV; v++) {
      top3(acc, v * NB, NB, t3); let s = 0; for (let j = 0; j < 3; j++) if (t3[j] >= 0) s += acc[v * NB + t3[j]];
      for (let j = 0; j < 3; j++) { vbA.push(t3[j] < 0 ? 0 : t3[j]); vwA.push(t3[j] < 0 ? 0 : acc[v * NB + t3[j]] / s); }
    }
    for (let k = 0; k < nOp; k++) {
      const i = op[k], x = i % w, y = (i - x) / w; const R = L.rgba;
      for (let j = 0; j < 4; j++) Q.qv.push(qv[k * 4 + j]);
      Q.qcol.push(pack(R[i * 4], R[i * 4 + 1], R[i * 4 + 2])); Q.qbone.push(pb[k * 3]); Q.qglow.push(L.glow ? L.glow[i] : 0);
      Q.qz.push((rigidLayer && PM[i] <= 1 ? 20 : partZ(PM[i], pb[k * 3], PL[i])) * 64 + li); /* rigid parts stack in the file's layer order */ Q.px.push(i); Q.ql.push(li); Q.qslot.push(PM[i] === 5 ? slotIndex(L.role.slot) : 0);
      let r = 0, g = 0, b = 0; for (let j = 0; j < 3; j++) { const c = BONES[pb[k * 3 + j]].col, ww = pw[k * 3 + j]; r += c[0] * ww; g += c[1] * ww; b += c[2] * ww; }
      let sh = 0.45 + (R[i * 4] * .3 + R[i * 4 + 1] * .59 + R[i * 4 + 2] * .11) / 255 * 0.9;
      if (PM[i] === 2 && (((x + y) >> 1) & 1)) sh *= 1.55;
      if (PM[i] === 3 && (((y + ((x >> 2) & 1)) >> 1) & 1)) sh *= 0.55;
      Q.qover.push(pack(Math.min(255, r * sh) | 0, Math.min(255, g * sh) | 0, Math.min(255, b * sh) | 0));
    }
  }
  const nQ = Q.qcol.length; const qz = Int32Array.from(Q.qz);
  const order = new Int32Array(nQ); for (let k = 0; k < nQ; k++) order[k] = k; order.sort((a, b) => (qz[a] - qz[b]) || (a - b));
  const qglow = Uint8Array.from(Q.qglow); const glowQ = []; for (let k = 0; k < nQ; k++) if (qglow[k]) glowQ.push(k);
  return { V: vx.length, vx0: Float32Array.from(vx), vy0: Float32Array.from(vy), vb: Uint8Array.from(vbA), vw: Float32Array.from(vwA), vIsl: Int16Array.from(vIs), vCloth: Int16Array.from(vCl), qslot: Uint8Array.from(Q.qslot), vProp: Int16Array.from(vPr), props, vFlex: Float32Array.from(vFx), cloth, parts, nQ, qv: Int32Array.from(Q.qv), qcol: Uint32Array.from(Q.qcol), qover: Uint32Array.from(Q.qover), qbone: Uint8Array.from(Q.qbone), qz, qglow, glowQ: Int32Array.from(glowQ), order, px: Int32Array.from(Q.px), ql: Uint8Array.from(Q.ql) };
}
function refreshGlowFlags(mesh, S) {
  const g = []; for (let k = 0; k < mesh.nQ; k++) { const L = S.layers[mesh.ql[k]]; mesh.qglow[k] = L.glow ? L.glow[mesh.px[k]] : 0; if (mesh.qglow[k]) g.push(k); }
  mesh.glowQ = Int32Array.from(g);
}

/* ================= pose & bones ================= */
function lerpPose(a, b, u) {
  const o = {}; for (const k in b) o[k] = (typeof b[k] === 'number' && typeof a[k] === 'number') ? a[k] + (b[k] - a[k]) * u : b[k];
  if (a.spin || b.spin) { let d = ((b.spin - a.spin) % 360 + 540) % 360 - 180; o.spin = a.spin + d * u; }
  return o;
}
let BODY_W = 100, BODY_H = 100;
function finalMats(P, J, pivot, place) {
  const m = BT.pose(P, J); const fx = P.face * P.sx, fy = P.sy;
  let G = [fx, 0, 0, fy, place.x - fx * pivot[0], place.y - fy * pivot[1]];
  if (P.rot) {
    const cx = place.x + Math.sign(P.face || 1) * P.rotPx * BODY_W, cy = place.y; const th = -P.rot * Math.sign(P.face || 1) * D2R, c = Math.cos(th), s = Math.sin(th);
    const shift = Math.sign(P.rot) * Math.sign(P.face || 1) * (P.rotShift ?? 0.75) * BODY_H * 0.5 * Math.sin(Math.abs(P.rot) * D2R);
    const lift = 0.06 * BODY_W * Math.sin(Math.abs(P.rot) * D2R);
    G = M.mul([c, s, -s, c, cx - c * cx + s * cy + shift, cy - s * cx - c * cy - lift], G);
  }
  if (P.rot && P.rotGround && APP.mesh) {   // tipping over: keep the lowest point of the body on the floor
    const k = P.rotGround * smooth(clamp(Math.abs(P.rot) / 25, 0, 1));
    if (k > 0) {
      const mesh = APP.mesh, hv = mesh.hullV || (mesh.hullV = meshHull(mesh)); const F = m.map(b => M.mul(G, b));
      let low = -1e9; for (const v of hv) { let y = 0; for (let j = 0; j < 3; j++) { const w = mesh.vw[v * 3 + j]; if (!w) continue; const f = F[mesh.vb[v * 3 + j]]; y += w * (f[1] * mesh.vx0[v] + f[3] * mesh.vy0[v] + f[5]); } if (y > low) low = y; }
      if (low > -1e9) G[5] += (place.y - low) * k;
    }
  }
  if (P.spin) {   // somersault about the middle of the body (+ = forward flip)
    const cx = place.x + fx * P.x, cy = place.y + fy * (P.y - BODY_H * 0.5); const th = P.spin * Math.sign(P.face || 1) * D2R, c = Math.cos(th), s = Math.sin(th);
    G = M.mul([c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy], G);
  }
  const F = m.map(b => M.mul(G, b)); F.L = m; F.G = G;
  return F;
}
/* a couple of dozen outermost rest vertices (no cloth, no floating bits): cheap stand-in for the silhouette */
function meshHull(mesh) {
  const D = 24, best = new Int32Array(D).fill(-1), bv = new Float64Array(D).fill(-1e18), cs = [], sn = [];
  for (let d = 0; d < D; d++) { cs.push(Math.cos(d * TAU / D)); sn.push(Math.sin(d * TAU / D)); }
  for (let v = 0; v < mesh.V; v++) { if (mesh.vCloth[v] >= 0 || mesh.vIsl[v] >= 0) continue; const x = mesh.vx0[v], y = mesh.vy0[v]; for (let d = 0; d < D; d++) { const s = x * cs[d] + y * sn[d]; if (s > bv[d]) { bv[d] = s; best[d] = v; } } }
  return [...new Set([...best].filter(v => v >= 0))];
}
function jointPos(F, J, name) { const b = F[BI[JOINT_BONE[name]]]; return M.ap(b, J[name][0], J[name][1]); }

/* ================= skinning a frame ================= */
const SKIN = { P: new Float32Array(0), cols: new Uint32Array(0), f: new Float32Array(0), dq: new Float32Array(0), dcs: true };
/* Skin every vertex: linear blend of up to 3 bones, plus a dual-number correction so bends keep
   their thickness (knees and elbows no longer pinch), then cloth / jiggle, prop follow-through and
   floating bits. F carries .L (bone matrices before the global transform) and .G (the global transform). */
function skinVerts(mesh, F, bob, face, cl, lag) {
  if (SKIN.P.length < mesh.V * 2) SKIN.P = new Float32Array(mesh.V * 2);
  const P = SKIN.P, { vx0, vy0, vb, vw, vIsl, vCloth, vFlex, vProp } = mesh; const V = mesh.V;
  const Lm = F.L || F, G = F.L ? F.G : [1, 0, 0, 1, 0, 0];
  const f = SKIN.f.length >= NB * 6 ? SKIN.f : (SKIN.f = new Float32Array(NB * 6));
  for (let b = 0; b < NB; b++) for (let j = 0; j < 6; j++) f[b * 6 + j] = Lm[b][j];
  const dcs = !!F.L && SKIN.dcs;
  const dq = SKIN.dq.length >= NB * 8 ? SKIN.dq : (SKIN.dq = new Float32Array(NB * 8));
  if (dcs) {
    const J = APP.rig.J;
    for (let b = 0; b < NB; b++) {
      const m = Lm[b], th = Math.atan2(m[1], m[0]), c = Math.cos(th), s = Math.sin(th), A = J[BONES[b].a];
      const tx = m[0] * A[0] + m[2] * A[1] + m[4] - (c * A[0] - s * A[1]), ty = m[1] * A[0] + m[3] * A[1] + m[5] - (s * A[0] + c * A[1]);
      const w = Math.cos(th / 2), z = Math.sin(th / 2), o = b * 8;
      dq[o] = c; dq[o + 1] = s; dq[o + 2] = tx; dq[o + 3] = ty; dq[o + 4] = w; dq[o + 5] = z; dq[o + 6] = 0.5 * (w * tx + ty * z); dq[o + 7] = 0.5 * (w * ty - tx * z);
    }
  }
  // per cloth patch: anchor point, tilt of its bone, lag offset, flutter amount
  const CC = mesh.cloth; const cA = new Float32Array(CC.length * 6);
  for (let c = 0; c < CC.length; c++) {
    const C = CC[c], m = F[C.bone]; const a = M.ap(m, C.ax, C.ay);
    const st = cl && cl.st && cl.st[c];
    cA[c * 6] = a[0]; cA[c * 6 + 1] = a[1]; cA[c * 6 + 2] = C.jig ? 0 : Math.atan2(m[2], m[3]) * CLOTH_HANG;
    cA[c * 6 + 3] = st ? st.dx : 0; cA[c * 6 + 4] = st ? st.dy : 0; cA[c * 6 + 5] = cl ? cl.amp * (C.jig ? 0.15 : 1) * (1 + (st ? Math.min(1.5, st.spd / (120 * U)) + st.wind * 0.8 : 0)) : 0;
  }
  const ph = cl ? cl.phase : 0;
  for (let v = 0; v < V; v++) {
    const x = vx0[v], y = vy0[v]; let X = 0, Y = 0;
    for (let j = 0; j < 3; j++) {
      const w = vw[v * 3 + j]; if (w === 0) break; const o = vb[v * 3 + j] * 6;
      X += w * (f[o] * x + f[o + 2] * y + f[o + 4]); Y += w * (f[o + 1] * x + f[o + 3] * y + f[o + 5]);
    }
    if (dcs && vw[v * 3 + 1] > 0.002) {
      const o0 = vb[v * 3] * 8, w0 = dq[o0 + 4], z0 = dq[o0 + 5];
      let rx = 0, ry = 0, bw = 0, bz = 0, bx = 0, by = 0;
      for (let j = 0; j < 3; j++) {
        const w = vw[v * 3 + j]; if (w === 0) break; const o = vb[v * 3 + j] * 8;
        rx += w * (dq[o] * x - dq[o + 1] * y + dq[o + 2]); ry += w * (dq[o + 1] * x + dq[o] * y + dq[o + 3]);
        const sw = (dq[o + 4] * w0 + dq[o + 5] * z0) < 0 ? -w : w;
        bw += sw * dq[o + 4]; bz += sw * dq[o + 5]; bx += sw * dq[o + 6]; by += sw * dq[o + 7];
      }
      const n = Math.hypot(bw, bz) || 1, cw = bw / n, cz = bz / n, cx = bx / n, cy = by / n;
      const cs = cw * cw - cz * cz, sn = 2 * cw * cz;
      X += cs * x - sn * y + 2 * (cw * cx - cz * cy) - rx; Y += sn * x + cs * y + 2 * (cw * cy + cz * cx) - ry;
    }
    { const xw = G[0] * X + G[2] * Y + G[4]; Y = G[1] * X + G[3] * Y + G[5]; X = xw; }
    const c = vCloth[v];
    if (c >= 0) {
      const fl = vFlex[v], o = c * 6, C = CC[c];
      const th = cA[o + 2] * fl, cs = Math.cos(th), sn = Math.sin(th), ax = cA[o], ay = cA[o + 1];
      const dx = X - ax, dy = Y - ay; X = ax + cs * dx - sn * dy; Y = ay + sn * dx + cs * dy;
      const k = Math.pow(fl, C.jig ? 1.2 : 1.4); X += cA[o + 3] * k; Y += cA[o + 4] * k;
      const wv = ph - (y - C.top) / C.len * TAU * 0.8 + C.seed; const A = cA[o + 5] * fl;
      X += A * Math.sin(wv); Y += A * 0.3 * Math.sin(wv * 2 + 1);
      if (cl && cl.floor != null && Y > cl.floor) { const over = Y - cl.floor; Y = cl.floor - over * 0.06; X += over * 0.5 * (X >= ax ? 1 : -1); }   // pools on the floor
    } else {
      const pr = vProp ? vProp[v] : -1;
      if (pr >= 0 && lag && lag[pr * 3]) { const a = lag[pr * 3], px0 = lag[pr * 3 + 1], py0 = lag[pr * 3 + 2], cs = Math.cos(a), sn = Math.sin(a), dx = X - px0, dy = Y - py0; X = px0 + cs * dx - sn * dy; Y = py0 + sn * dx + cs * dy; }
      const il = vIsl[v];
      if (il >= 0 && bob) { X += bob[il * 2] * face; Y += bob[il * 2 + 1]; }
    }
    P[v * 2] = X; P[v * 2 + 1] = Y;
  }
  return P;
}
const CLOTH_HANG = 0.8;
/* spring-lag state for each cloth patch, stepped in real time */
function updateCloth(ctl, F, dt, rig, wind) {
  const CC = APP.mesh.cloth; if (!CC.length) return;
  if (!ctl.cloth || ctl.cloth.length !== CC.length) ctl.cloth = CC.map(() => ({ init: false, hx: 0, hy: 0, vx: 0, vy: 0, tx: 0, ty: 0, dx: 0, dy: 0, spd: 0 }));
  const f0 = 0.55 + 1.3 * (rig.stiff ?? 0.35); const k0 = (TAU * f0) ** 2, damp0 = 2 * 0.3 * Math.sqrt(k0);
  const fj = 1.4 + 2.2 * (rig.stiff ?? 0.35); const kj = (TAU * fj) ** 2, dampj = 2 * 0.16 * Math.sqrt(kj);   // jiggle: quicker, bouncier
  for (let c = 0; c < CC.length; c++) {
    const C = CC[c], s = ctl.cloth[c], m = F[C.bone]; const k = C.jig ? kj : k0, damp = C.jig ? dampj : damp0;
    const a = M.ap(m, C.ax, C.ay); let tx, ty, len;
    if (C.jig) { const tip = M.ap(m, C.ax + C.rx, C.ay + C.ry); tx = tip[0]; ty = tip[1]; len = Math.hypot(tx - a[0], ty - a[1]); }
    else { const phi = Math.atan2(m[2], m[3]) * (1 - CLOTH_HANG); len = C.len * Math.hypot(m[2], m[3]); tx = a[0] + Math.sin(phi) * len; ty = a[1] + Math.cos(phi) * len; }
    if (!s.init) { s.init = true; s.hx = tx; s.hy = ty; s.tx = tx; s.ty = ty; s.vx = s.vy = 0; }
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * 120)), hstep = dt / n;
      for (let i = 1; i <= n; i++) {
        const Tx = s.tx + (tx - s.tx) * i / n, Ty = s.ty + (ty - s.ty) * i / n;
        s.vx += (k * (Tx - s.hx) - damp * s.vx) * hstep; s.vy += (k * (Ty - s.hy) - damp * s.vy) * hstep;
        s.hx += s.vx * hstep; s.hy += s.vy * hstep;
      }
      const sp = Math.hypot(tx - s.tx, ty - s.ty) / dt; s.spd += (sp - s.spd) * Math.min(1, dt * 6);
    }
    let dx = s.hx - tx, dy = s.hy - ty; const d = Math.hypot(dx, dy), lim = (C.jig ? 0.32 : 0.45) * len;
    if (d > lim) { dx *= lim / d; dy *= lim / d; s.hx = tx + dx; s.hy = ty + dy; }
    // airflow from moving through the air pushes the hem backward
    const wk = C.jig ? 0.3 : 1, wx = -(wind || 0) * len * 0.32 * wk, wy = -Math.abs(wind || 0) * len * 0.06 * wk;
    s.wx = (s.wx || 0) + (wx - (s.wx || 0)) * Math.min(1, Math.max(0, dt) * 5); s.wy = (s.wy || 0) + (wy - (s.wy || 0)) * Math.min(1, Math.max(0, dt) * 5);
    s.dx = dx + s.wx; s.dy = dy + s.wy; s.tx = tx; s.ty = ty; s.wind = Math.abs(wind || 0);
  }
  ctl.clothT = (ctl.clothT || 0) + Math.max(0, dt);
}
