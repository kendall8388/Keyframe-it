'use strict';
/* Spine skeleton export (Spine 4.1 JSON + atlas + PNG).
   The sprite is cut into one image per bone and draw layer; the bones get the rig's joints as their
   setup pose, and every move is sampled into rotate / translate / scale / shear keys, so it plays in any
   Spine runtime. Parts are rigid (no mesh bending), and effects, glows and pixel fixes stay in the pixel exports. */

const minv = m => { const det = m[0] * m[3] - m[1] * m[2] || 1e-9, a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det; return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]; };
const wrap180 = a => { a = ((a + 180) % 360 + 360) % 360 - 180; return a === -180 ? 180 : a; };
/* Spine's bone model: rotation, scale X/Y and a Y shear */
function decompose(m) {
  // a mirrored bone (the character turning round) becomes a negative X scale, which Spine blends smoothly
  const flip = m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1;
  const rot = Math.atan2(m[1] * flip, m[0] * flip) / D2R, sx = flip * Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
  const shy = wrap180(Math.atan2(m[3], m[2]) / D2R - rot - 90);
  return { x: m[4], y: m[5], rot, sx, sy, shy };
}
/* drop keys that a straight line between their neighbours already gives (within tol per field) */
function reduceKeys(keys, tol) {
  if (keys.length <= 2) return keys;
  const f = Object.keys(tol), out = [keys[0]]; let a = 0;
  for (let i = 2; i < keys.length; i++) {
    let ok = !keys[i - 1].curve;
    for (let j = a + 1; j < i && ok; j++) { const u = (keys[j].time - keys[a].time) / (keys[i].time - keys[a].time || 1); for (const k of f) if (Math.abs(keys[a][k] + (keys[i][k] - keys[a][k]) * u - keys[j][k]) > tol[k]) { ok = false; break; } }
    if (!ok) { out.push(keys[i - 1]); a = i - 1; }
  }
  out.push(keys[keys.length - 1]);
  // a still timeline needs only one key
  return out.length === 2 && f.every(k => Math.abs(out[0][k] - out[1][k]) <= tol[k]) ? [out[0]] : out;
}
/* which bone each bone hangs from, found by testing which parent's motion leaves its joint in place */
function spineParents() {
  const J = APP.rig.J, tc = makeCtl(4250); tc.face = 1; tc.place = { x: 0, y: 0 }; const poses = [];
  for (const A of ANIMS.slice(0, 14)) { tc.anim = A; for (const f of [0.31, 0.67]) poses.push(evalPose(tc, A.dur * f, 1, true)); }
  const mats = poses.map(P => ({ m: BT.pose(P, J), root: [1, 0, 0, 1, P.x, P.y] }));
  return BONES.map((b, i) => {
    const pj = J[b.a]; let best = -1, be = 1e9;
    for (let p = -1; p < i; p++) {
      let e = 0; for (const { m, root } of mats) { const q = M.ap(M.mul(minv(p < 0 ? root : m[p]), m[i]), pj[0], pj[1]); e += Math.hypot(q[0] - pj[0], q[1] - pj[1]); }
      if (e < be - 1e-6) { be = e; best = p; }
    }
    return best;
  });
}
/* cut the sprite into parts: one per (draw layer, bone), back to front */
function spineParts() {
  const mesh = APP.mesh, S = APP.S, cols = activeColors(mesh), hid = hiddenLayers(); const groups = new Map();
  for (let q = 0; q < mesh.nQ; q++) {
    if (mesh.qslot[q] || (hid && hid[mesh.ql[q]])) continue;
    const key = mesh.qz[q] * 64 + mesh.qbone[q]; let g = groups.get(key);
    if (!g) groups.set(key, g = { z: mesh.qz[q], bone: mesh.qbone[q], li: mesh.ql[q], px: [], col: [] });
    g.px.push(mesh.px[q]); g.col.push(cols[q]);
  }
  const parts = [...groups.values()].sort((a, b) => a.z - b.z || a.bone - b.bone);
  // parts are named after their bone, or after their layer for extra layers (cape, sword…)
  const pre = (S.layers[0].name.match(/^[^_\-\s.]+[_\-\s]/) || [''])[0].toLowerCase();
  const layerName = li => { let n = slugId(S.layers[li].name.replace(/\.[^.]+$/, '')); const p = slugId(pre); if (p && n.startsWith(p + '_') && n.length > p.length + 1) n = n.slice(p.length + 1); return n; };
  const count = {}; for (const g of parts) { g.base = g.li > 0 ? layerName(g.li) : BONES[g.bone].id; count[g.base] = (count[g.base] || 0) + 1; }
  const used = {};
  for (const g of parts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (const i of g.px) { const x = i % S.w, y = (i - x) / S.w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    Object.assign(g, { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    let n = count[g.base] > 1 && g.li > 0 ? `${g.base}_${BONES[g.bone].id}` : g.base; used[n] = (used[n] || 0) + 1; g.name = used[n] > 1 ? `${n}${used[n]}` : n;
  }
  return parts;
}
/* shelf-pack the part images into one atlas page */
function packAtlas(parts, sc) {
  const pad = 2, W0 = Math.max(64, Math.ceil(Math.sqrt(parts.reduce((a, g) => a + (g.w * sc + pad) * (g.h * sc + pad), 0)) * 1.2));
  let x = pad, y = pad, rowH = 0, W = 0;
  for (const g of [...parts].sort((a, b) => b.h - a.h)) {
    const w = g.w * sc, h = g.h * sc; if (x + w + pad > W0 && x > pad) { x = pad; y += rowH + pad; rowH = 0; }
    g.ax = x; g.ay = y; x += w + pad; rowH = Math.max(rowH, h); W = Math.max(W, x);
  }
  if (W > 4096 || y + rowH + pad > 4096) throw new Error('The Spine atlas exceeds 4096 pixels. Reduce Pixel scale or source image size.');
  const c = document.createElement('canvas'); c.width = W; c.height = y + rowH + pad; const ctx = c.getContext('2d'); const S = APP.S;
  for (const g of parts) {
    const img = new ImageData(g.w, g.h);
    g.px.forEach((i, k) => { const x = i % S.w - g.x0, yy = (i - (i % S.w)) / S.w - g.y0, o = (yy * g.w + x) * 4, v = g.col[k]; img.data[o] = v & 255; img.data[o + 1] = (v >> 8) & 255; img.data[o + 2] = (v >> 16) & 255; img.data[o + 3] = 255; });
    const t = document.createElement('canvas'); t.width = g.w; t.height = g.h; t.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(t, g.ax, g.ay, g.w * sc, g.h * sc);
  }
  return c;
}
/* the Spine files for the current rigged character: all moves or just this one (SET.which), or the list given */
async function spineFiles(listOverride) {
  const sc = SET.scale, J = APP.rig.J, pv = pivot(), base = slugId(APP.baseName).replace(/_/g, '-');
  const parents = spineParents(), parts = spineParts(), page = packAtlas(parts, sc);
  const Y = (x, y) => [(x - pv[0]) * sc, -(y - pv[1]) * sc];   // sprite pixels → Spine units (y up, origin on the feet)
  const head = BONES.map(b => J[b.a]);
  const pname = i => i < 0 ? 'root' : BONES[i].id;
  const bones = [{ name: 'root' }];
  BONES.forEach((b, i) => {
    const w = Y(...head[i]), pw = parents[i] < 0 ? [0, 0] : Y(...head[parents[i]]), tail = J[b.b];
    bones.push({ name: b.id, parent: pname(parents[i]), length: num(Math.hypot(tail[0] - head[i][0], tail[1] - head[i][1]) * sc), x: num(w[0] - pw[0]), y: num(w[1] - pw[1]), color: hex(...b.col).slice(1) + 'ff' });
  });
  const slots = parts.map(g => ({ name: `${g.name}_slot`, bone: BONES[g.bone].id, attachment: g.name }));
  const skin = {}; for (const g of parts) { const hb = head[g.bone]; skin[`${g.name}_slot`] = { [g.name]: { x: num((g.x0 + g.w / 2 - hb[0]) * sc), y: num(-(g.y0 + g.h / 2 - hb[1]) * sc), width: g.w * sc, height: g.h * sc } }; }

  // every move, sampled at 60 keys a second, then thinned to the keys a straight blend can't recreate
  const list = listOverride || (SET.which === 'all' ? ANIMS : [studio.ctl.anim]); const rate = 60, animations = {}, evNames = {};
  const tc = makeCtl(4251); tc.face = 1; tc.place = { x: 0, y: 0 };
  const flip = [1, 0, 0, -1, 0, 0];
  for (const A of list) {
    tc.anim = A; tc.prevPose = null; const n = Math.max(1, Math.ceil(A.dur * rate - 1e-6)); const tl = BONES.map(() => ({ r: [], t: [], s: [], h: [] })); const alpha = [];
    for (let k = 0; k <= n; k++) {
      await exportCheckpoint('Sampling Spine animation ' + A.name + '…', .15 + .7 * (list.indexOf(A) + k / n) / list.length);
      const t = Math.min(A.dur, k / rate), P = evalPose(tc, A.loop && k === n ? 0 : t, SET.I, true), F = finalMats(P, J, pv, tc.place);
      // world matrix of each bone in Spine space: flip y, apply the pose, start from the bone's head joint
      const W = F.map((f, i) => { const m = M.mul(flip, M.mul(f, M.mul([1, 0, 0, 1, head[i][0], head[i][1]], flip))); m[4] *= sc; m[5] *= sc; return m; });
      const time = num(t / SET.speed); alpha.push([time, clamp(P.alpha ?? 1, 0, 1)]);
      BONES.forEach((b, i) => {
        const L = decompose(parents[i] < 0 ? W[i] : M.mul(minv(W[parents[i]]), W[i])), set = bones[i + 1], T = tl[i];
        let rot = L.rot; if (T.r.length) { const prev = T.r[T.r.length - 1].value; rot = prev + wrap180(rot - prev); if (Math.abs(rot - prev) > 90) for (const arr of [T.r, T.t, T.s, T.h]) arr[arr.length - 1].curve = 'stepped'; }
        T.r.push({ time, value: num(rot) }); T.t.push({ time, x: num(L.x - set.x), y: num(L.y - set.y) }); T.s.push({ time, x: num(L.sx), y: num(L.sy) }); T.h.push({ time, x: 0, y: num(L.shy) });
      });
    }
    const still = (arr, f) => arr.every(k => f(k));
    const bt = {};
    BONES.forEach((b, i) => {
      const T = tl[i], o = {}, pt = 0.25 * sc; const strip = arr => arr.map(k => { const c = { ...k }; if (!c.time) delete c.time; return c; });
      T.r = reduceKeys(T.r, { value: 0.25 }); T.t = reduceKeys(T.t, { x: pt, y: pt }); T.s = reduceKeys(T.s, { x: 0.003, y: 0.003 }); T.h = reduceKeys(T.h, { y: 0.25 });
      if (!still(T.r, k => Math.abs(k.value) < 0.01)) o.rotate = strip(T.r);
      if (!still(T.t, k => Math.abs(k.x) < 0.01 && Math.abs(k.y) < 0.01)) o.translate = strip(T.t);
      if (!still(T.s, k => Math.abs(k.x - 1) < 1e-3 && Math.abs(k.y - 1) < 1e-3)) o.scale = strip(T.s);
      if (!still(T.h, k => Math.abs(k.y) < 0.01)) o.shear = strip(T.h);
      if (Object.keys(o).length) bt[b.id] = o;
    });
    const anim = { bones: bt };
    if (alpha.some(a => a[1] < 0.999)) { anim.slots = {}; for (const s of slots) anim.slots[s.name] = { rgba: alpha.map(([time, a]) => ({ ...(time ? { time } : {}), color: 'ffffff' + Math.round(a * 255).toString(16).padStart(2, '0') })) }; }
    const evs = A.events.filter(e => e.type !== 'blink').map(e => { evNames[e.type] = {}; return { ...(e.t ? { time: num(e.t / SET.speed) } : {}), name: e.type, ...(e.dmg ? { int: e.dmg[e.dmg.length - 1] } : {}) }; });
    if (evs.length) anim.events = evs.sort((a, b) => (a.time || 0) - (b.time || 0));
    animations[A.id] = anim;
  }
  const B = APP.S.body, bw = Y(B.x0, B.y0 + B.h);
  const json = { skeleton: { hash: hex32().slice(0, 11), spine: '4.1.00', x: num(bw[0]), y: num(bw[1]), width: B.w * sc, height: B.h * sc, images: './images/', audio: '' }, bones, slots, skins: [{ name: 'default', attachments: skin }], events: evNames, animations };
  const atlas = `${base}.png\nsize: ${page.width},${page.height}\nformat: RGBA8888\nfilter: Nearest,Nearest\nrepeat: none\n` + parts.map(g => `${g.name}\n  rotate: false\n  xy: ${g.ax}, ${g.ay}\n  size: ${g.w * sc}, ${g.h * sc}\n  orig: ${g.w * sc}, ${g.h * sc}\n  offset: 0, 0\n  index: -1`).join('\n') + '\n';
  const readme = `Sprite Puppeteer → Spine 4.1

${base}.json    the skeleton: ${BONES.length} bones, ${parts.length} parts, ${Object.keys(animations).length} moves (sampled ${rate} times a second, then thinned)
${base}.atlas   the atlas for Spine runtimes, pointing at ${base}.png (nearest filtering, so pixels stay sharp)

Use them with any Spine 4.1 runtime (spine-unity, spine-godot, GameMaker's built-in Spine support, spine-ts…),
or import the JSON into the Spine editor.

The origin is the ground point under the feet; y points up. Events carry the move's event names
(impact, step, cast…); impacts carry their damage as the int value.
Parts are cut out per bone, so bends show as rigid joints. Particles, glows and pixel fixes are only in the pixel exports.
`;
  const files = [{ name: `${base}.json`, data: utf8(JSON.stringify(json)) }, { name: `${base}.atlas`, data: utf8(atlas) }, { name: `${base}.png`, data: await canvasBytes(page) }, { name: 'README.txt', data: utf8(readme) }];
  return { base, files, detail: `${BONES.length} bones · ${parts.length} parts · ${Object.keys(animations).length} moves` };
}
async function exportSpine() {
  const r = await spineFiles();
  await offerFile(`${r.base}-spine.zip`, await makeZip(r.files), r.detail);
}
