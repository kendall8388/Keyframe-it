'use strict';
/* Hit and hurt boxes, worked out from the pose so they follow every move with no setup.
   Hurtbox = the body (no weapons, capes or loose bits). Hitbox = the striking hand, foot or head,
   stretched over the weapon it holds, live for the few frames around each impact.
   Exports carry them per frame, relative to the pivot (the ground point under the feet). */

/* vertices that make up the body, and those of each prop; cached per mesh and outfit */
function boxVerts(mesh) {
  const hid = hiddenLayers(), sig = hid ? hid.join('') : '';
  if (mesh._bx && mesh._bx.sig === sig) return mesh._bx;
  const body = new Uint8Array(mesh.V), props = mesh.props.map(() => new Uint8Array(mesh.V));
  for (let q = 0; q < mesh.nQ; q++) {
    if (mesh.qslot[q] || (hid && hid[mesh.ql[q]])) continue;
    for (let j = 0; j < 4; j++) {
      const v = mesh.qv[q * 4 + j], pr = mesh.vProp[v];
      if (pr >= 0) props[pr][v] = 1; else if (mesh.vCloth[v] < 0 && mesh.vIsl[v] < 0) body[v] = 1;
    }
  }
  const list = m => { const o = []; for (let v = 0; v < m.length; v++) if (m[v]) o.push(v); return Int32Array.from(o); };
  mesh._bx = { sig, body: list(body), props: props.map(list) };
  return mesh._bx;
}
function vertBox(P, vs) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let k = 0; k < vs.length; k++) { const v = vs[k], x = P[v * 2], y = P[v * 2 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < x0 ? null : [x0, y0, x1, y1];
}
const HIT_TYPES = { impact: 1 };
const isHit = e => !!(e.dmg || HIT_TYPES[e.type]) && !!e.at;
/* which props ride on the bone that holds this joint (the sword in the striking hand) */
function propsOnJoint(mesh, at) {
  const b = BI[JOINT_BONE[at]]; if (b == null) return [];
  const tail = BONES[b].b, kids = new Set([b]); BONES.forEach((x, i) => { if (x.a === tail) kids.add(i); });
  return mesh.props.map((p, k) => kids.has(p.bone) ? k : -1).filter(k => k >= 0);
}
/* boxes for the frame just drawn by renderScene (uses ctl.lastF / ctl.lastPv). Absolute buffer coords. */
function frameBoxes(ctl, A, te) {
  if (A.flip) return flipBoxes(ctl, A);
  const out = { hurt: null, hit: [] }; const F = ctl.lastF, P = ctl.lastPv, mesh = APP.mesh; if (!F || !P) return out;
  const bv = boxVerts(mesh), J = APP.rig.J;
  const h = vertBox(P, bv.body); if (h) out.hurt = [Math.floor(h[0]), Math.floor(h[1]), Math.ceil(h[2]) - Math.floor(h[0]), Math.ceil(h[3]) - Math.floor(h[1])];
  const fs = frameStep(A), pre = Math.max(0.05, fs * 0.6), post = Math.max(0.08, fs * 0.6), r = Math.max(2, Math.round(APP.S.body.h * 0.07));
  for (let ei = 0; ei < A.events.length; ei++) {
    const e = A.events[ei]; if (!isHit(e)) continue;
    let d = te - e.t; if (A.loop) d = ((d % A.dur) + A.dur * 1.5) % A.dur - A.dur * 0.5;
    if (d < -pre || d > post) continue;
    const at = hj(A, e.at); if (!J[at]) continue;
    const c = jointPos(F, J, at); let b = [c[0] - r, c[1] - r, c[0] + r, c[1] + r];
    for (const k of propsOnJoint(mesh, at)) { const pb = vertBox(P, bv.props[k]); if (pb) b = [Math.min(b[0], pb[0]), Math.min(b[1], pb[1]), Math.max(b[2], pb[2]), Math.max(b[3], pb[3])]; }
    const x = Math.floor(b[0]), y = Math.floor(b[1]);
    out.hit.push({ box: [x, y, Math.ceil(b[2]) - x, Math.ceil(b[3]) - y], type: e.type, damage: e.dmg || null, push: e.push || null, ev: ei });
  }
  return out;
}
/* per-frame events and where they happen (for spawning effects or playing sounds in the game) */
function frameEvents(A, N, fs, place, face, dir) {
  const per = Array.from({ length: N }, () => []); const tc = makeCtl(4243); tc.anim = A; tc.face = face; tc.place = place; tc.dir = dir || null;
  for (const e of A.events) {
    if (e.type === 'blink') continue;
    const i = clamp(frameAt(A, e.t), 0, N - 1); let pos = [place.x, place.y];
    if (e.manual) pos = [place.x + (e.x || 0), place.y + (e.y || 0)];
    else if (A.flip) pos = flipEventPos(tc, e);
    else if (e.at && APP.rig.J[hj(A, e.at)]) { const F = finalMats(evalPose(tc, e.t, SET.I, true), APP.rig.J, pivot(), place); pos = jointPos(F, APP.rig.J, hj(A, e.at)); }
    per[i].push({ type: e.type, x: Math.round(pos[0] - place.x), y: Math.round(pos[1] - place.y), ...(e.dmg ? { damage: e.dmg } : {}), ...(e.proj ? { projectile: e.proj } : {}) });
  }
  return per;
}
/* frame boxes relative to the pivot and scaled for export */
function relBoxes(b, px, gy, sc) {
  const R = a => ({ x: (a[0] - px) * sc, y: (a[1] - gy) * sc, w: a[2] * sc, h: a[3] * sc });
  return { hurt: b.hurt ? R(b.hurt) : null, hit: b.hit.map(h => ({ ...R(h.box), type: h.type, ...(h.damage ? { damage: h.damage } : {}), ...(h.push ? { knockback: h.push } : {}) })) };
}

/* ---------- stage overlay ---------- */
function drawBoxes(ctl) {
  const b = frameBoxes(ctl, ctl.anim, ctl.te), s = VIEW.s, d = VIEW.dpr;
  const rect = (a, stroke, fill) => { vctx.fillStyle = fill; vctx.fillRect(a[0] * s, a[1] * s, a[2] * s, a[3] * s); vctx.strokeStyle = stroke; vctx.lineWidth = 1.5 * d; vctx.strokeRect(a[0] * s + 0.5, a[1] * s + 0.5, a[2] * s - 1, a[3] * s - 1); };
  vctx.save();
  if (b.hurt) rect(b.hurt, 'rgba(90,190,255,.95)', 'rgba(90,190,255,.12)');
  for (const h of b.hit) rect(h.box, 'rgba(255,80,70,1)', 'rgba(255,80,70,.22)');
  vctx.restore();
}
