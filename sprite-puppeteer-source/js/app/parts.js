'use strict';
/* Cut-out parts. Animating one flat picture has to stretch pixels at the joints and has nothing to show
   behind a limb that moves away. The fix artists use is to draw the character in parts, one layer per
   bone, each drawn whole with rounded ends that tuck under the next part. This file:
   - exports the current character already cut up that way (Aseprite or PSD), with a starter overlap at
     every joint, a hidden "guides" layer marking the joints and a hidden reference of the whole sprite;
   - reads layer names back into roles: a layer named after a bone ("Forearm L") becomes a rigid part,
     and "name [prop Forearm R]", "[cloth Torso behind]", "[jiggle Head]", "[swap eyes]" set other roles;
   - loads an edited parts file back into the current view, keeping the joints where they were. */

/* ---------- names → roles ---------- */
const PART_ALIASES = [[/^(upper ?arm|arm ?upper|bicep|shoulder)$/, 'upper arm'], [/^(fore ?arm|lower ?arm|arm ?lower|hand|fist|gauntlet)$/, 'forearm'],
  [/^(thigh|upper ?leg|leg ?upper)$/, 'thigh'], [/^(shin|calf|lower ?leg|leg ?lower)$/, 'shin'], [/^(foot|feet|boot)$/, 'foot'],
  [/^(torso|chest|upper ?body|body ?upper)$/, 'torso'], [/^(hips?|pelvis|waist)$/, 'hips'], [/^(head|skull)$/, 'head']];
const normName = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
function boneFromText(text) {
  let t = String(text).toLowerCase().replace(/\.(png|gif|webp|jpe?g)$/, '').replace(/[_\-.()]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/\bleft\b/g, 'l').replace(/\bright\b/g, 'r');
  let side = ''; const m = t.match(/(?:^|\s)([lr])(?:\s|$)/);
  if (m) { side = m[1]; t = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(); }
  for (const [re, to] of PART_ALIASES) if (re.test(t)) { t = to; break; }
  const want = normName(t + side);
  for (let i = 0; i < BONES.length; i++) if (normName(BONES[i].label) === want || normName(BONES[i].id) === want) return i;
  return -1;
}
/* the role a layer name asks for, or null */
function partRoleFromName(name) {
  const n = String(name).replace(/\.(png|gif|webp|jpe?g)$/i, '');
  const tag = n.match(/\[\s*(part|prop|cloth|jiggle|swap)\s+([^\]]+?)\s*\]/i);
  if (tag) {
    const kind = tag[1].toLowerCase(); let rest = tag[2].trim();
    if (kind === 'swap') { const slot = (SWAP_SLOTS.find(s => s[0] && normName(s[0]) === normName(rest)) || SWAP_SLOTS.find(s => s[0] && normName(rest).startsWith(normName(s[0]))) || [])[0]; return slot ? { mode: 5, bone: /hand/.test(slot) ? (slot === 'handL' ? BI.farmL : BI.farmR) ?? 0 : slot === 'alt' ? BI.torso ?? 0 : BI.head ?? 0, layer: 1, slot } : null; }
    let layer = 0; const d = rest.match(/\s+(front|behind|back)$/i); if (d) { layer = /front/i.test(d[1]) ? 1 : 2; rest = rest.slice(0, d.index); }
    const b = boneFromText(rest); if (b < 0) return null;
    if (kind === 'part') return { mode: 1, bone: b, layer: 0, part: true };
    return { mode: { prop: 2, cloth: 3, jiggle: 4 }[kind], bone: b, layer };
  }
  const b = boneFromText(n); return b >= 0 ? { mode: 1, bone: b, layer: 0, part: true } : null;
}

/* ---------- cutting the character up ---------- */
const partsPad = S => Math.max(8, Math.round(Math.max(S.w, S.h) * 0.08));
function jointRadius(S, x, y) {   // distance from a joint to the edge of the sprite: how thick the limb is there
  const R = Math.round(Math.max(S.w, S.h) * 0.16); let best = R;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const d = Math.hypot(dx, dy); if (d >= best) continue; const xx = Math.round(x + dx), yy = Math.round(y + dy);
    if (xx < 0 || yy < 0 || xx >= S.w || yy >= S.h || !S.mask[yy * S.w + xx]) best = d;
  }
  return Math.max(2, Math.round(best));
}
/* which bone each body pixel belongs to, tidied into solid pieces: the skin weights give ragged, speckled
   borders that are fine for bending but leave loose crumbs once every part moves on its own */
function cleanLabels(S, mesh, rig) {
  const w = S.w, h = S.h, n = w * h, lab = new Int16Array(n).fill(-1), top = new Int16Array(n).fill(-1);
  for (let q = 0; q < mesh.nQ; q++) {
    const li = mesh.ql[q], L = S.layers[li], i = mesh.px[q]; if (L.role.part || rig.paints[li].mode[i] > 1) continue;
    if (li >= top[i]) { top[i] = li; lab[i] = mesh.qbone[q]; }
  }
  // majority vote in a 5×5 window, twice
  for (let it = 0; it < 2; it++) {
    const nx = lab.slice(), cnt = new Int32Array(NB);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (lab[i] < 0) continue; cnt.fill(0);
      for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue; const l = lab[yy * w + xx]; if (l >= 0) cnt[l]++; } }
      let best = lab[i]; for (let b = 0; b < NB; b++) if (cnt[b] > cnt[best]) best = b; nx[i] = best;
    }
    lab.set(nx);
  }
  // crumbs: every piece of a bone that is small next to that bone's main piece joins the neighbour it touches most
  const comp = new Int32Array(n).fill(-1), comps = [];
  for (let i0 = 0; i0 < n; i0++) {
    if (lab[i0] < 0 || comp[i0] >= 0) continue; const c = comps.length, l = lab[i0], px = [i0]; comp[i0] = c;
    for (let k = 0; k < px.length; k++) { const i = px[k], x = i % w, y = (i - x) / w; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (comp[j] < 0 && lab[j] === l) { comp[j] = c; px.push(j); } } }
    comps.push({ l, px });
  }
  const biggest = {}; for (const c of comps) if (!biggest[c.l] || c.px.length > biggest[c.l]) biggest[c.l] = c.px.length;
  for (const c of comps) {
    if (c.px.length >= biggest[c.l] || c.px.length >= biggest[c.l] * 0.3) continue;
    const touch = new Int32Array(NB); for (const i of c.px) { const x = i % w, y = (i - x) / w; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const l = lab[yy * w + xx]; if (l >= 0 && l !== c.l) touch[l]++; } }
    let to = -1; for (let b = 0; b < NB; b++) if (touch[b] > 0 && (to < 0 || touch[b] > touch[to])) to = b;
    if (to >= 0) for (const i of c.px) lab[i] = to;
  }
  return lab;
}
function cutParts() {
  const S = APP.S, mesh = APP.mesh, rig = APP.rig, J = rig.J, w = S.w, h = S.h, pad = partsPad(S), W = w + pad * 2, H = h + pad * 2;
  const lab = cleanLabels(S, mesh, rig);
  const groups = new Map(), KIND = { 2: 'prop', 3: 'cloth', 4: 'jiggle' }, side = l => l === 1 ? ' front' : l === 2 ? ' behind' : '';
  const bare = n => n.replace(/\.(png|gif|webp|jpe?g)$/i, '').replace(/\s*\[[^\]]*\]\s*/g, ' ').trim() || 'layer';
  for (let q = 0; q < mesh.nQ; q++) {
    const li = mesh.ql[q], L = S.layers[li], i = mesh.px[q], P = rig.paints[li], mode = P.mode[i], pb = P.bone[i], pl = P.layer[i];
    let key, name, body = false, bone = mesh.qbone[q];
    if (mode === 5) { key = 'L' + li; name = `${bare(L.name)} [swap ${L.role.slot || 'alt'}]`; }
    else if (L.role.part) { key = 'L' + li; name = `${bare(L.name)} [part ${BONES[L.role.bone].label}]`; bone = L.role.bone; body = true; }
    else if (mode <= 1) { if (lab[i] >= 0) bone = lab[i]; key = 'B' + bone; name = BONES[bone].label; body = true; }
    else { const whole = L.role.mode === mode; key = whole ? 'L' + li : `${mode}:${pb}:${pl}`; name = `${whole && li ? bare(L.name) : BONES[pb].label + ' ' + KIND[mode]} [${KIND[mode]} ${BONES[pb].label}${side(pl)}]`; bone = pb; }
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, name, body, bone, hidden: !!L.hidden, rgba: new Uint8ClampedArray(W * H * 4), zs: [] });
    const x = i % w + pad, y = ((i / w) | 0) + pad, o = (y * W + x) * 4, c = mesh.qcol[q];
    g.rgba[o] = c & 255; g.rgba[o + 1] = (c >> 8) & 255; g.rgba[o + 2] = (c >> 16) & 255; g.rgba[o + 3] = 255; g.zs.push(mesh.qz[q]);
  }
  const list = [...groups.values()]; for (const g of list) { g.zs.sort((a, b) => a - b); g.z = g.zs[g.zs.length >> 1]; delete g.zs; }
  list.sort((a, b) => a.z - b.z);
  // starter overlaps: at each joint the part drawn behind gets a copy of the front part's pixels inside the joint
  // circle, so a gap never opens when one of them turns. (It is a first pass; painting it properly is better.)
  const parents = spineParents(), byBone = {}; for (const g of list) if (g.key[0] === 'B') byBone[g.bone] = g;
  const joints = [];
  const touching = {}; BONES.forEach((b, i) => { for (const j of [b.a, b.b]) (touching[j] = touching[j] || new Set()).add(i); if (parents[i] >= 0) touching[b.a].add(parents[i]); });
  const orig = new Map(list.map(g => [g, g.rgba.slice()]));
  for (const [jn, set] of Object.entries(touching)) {
    const bones = [...set].filter(b => byBone[b]); if (!J[jn]) continue;
    // the circle a joint turns in: as thick as the limb there, but never more than a third of the bones that meet
    // (a neck buried in a big body would otherwise copy the whole face onto the torso)
    const lens = [...set].map(b => { const A = J[BONES[b].a], B = J[BONES[b].b]; return A && B ? Math.hypot(B[0] - A[0], B[1] - A[1]) : 1e9; });
    const r = Math.max(2, Math.min(jointRadius(S, J[jn][0], J[jn][1]), Math.round(Math.min(...lens) * 0.34), Math.round(Math.max(w, h) * 0.07)));
    joints.push({ jn, x: J[jn][0], y: J[jn][1], r, bones: [...set] });
    if (bones.length < 2) continue;
    for (const b1 of bones) for (const b2 of bones) {
      const back = byBone[b1], front = byBone[b2]; if (back === front || back.z > front.z || (back.z === front.z && b1 > b2)) continue;
      const src = orig.get(front), cx = J[jn][0] + pad, cy = J[jn][1] + pad;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
        if ((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 > r * r) continue; const o = (y * W + x) * 4; if (!src[o + 3] || back.rgba[o + 3]) continue;
        back.rgba[o] = src[o]; back.rgba[o + 1] = src[o + 1]; back.rgba[o + 2] = src[o + 2]; back.rgba[o + 3] = 255;
      }
    }
  }
  return { W, H, pad, list, joints };
}
/* hidden helper layers: the joints to fill out to, and the whole sprite for reference */
function guideLayers(cut) {
  const { W, H, pad, joints } = cut, S = APP.S, J = APP.rig.J;
  const g = new Uint8ClampedArray(W * H * 4), put = (x, y, c, a = 255) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; g[o] = c[0]; g[o + 1] = c[1]; g[o + 2] = c[2]; g[o + 3] = a; };
  const line = (x0, y0, x1, y1, c) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let k = 0; k <= n; k++) put(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, c, 200); };
  for (const b of BONES) if (J[b.a] && J[b.b]) line(J[b.a][0] + pad, J[b.a][1] + pad, J[b.b][0] + pad, J[b.b][1] + pad, b.col);
  for (const j of joints) {
    const c = BONES[j.bones[0]].col, n = Math.max(16, Math.round(j.r * 6));
    for (let k = 0; k < n; k++) { const a = k / n * TAU; if (k % 2) put(j.x + pad + Math.cos(a) * j.r, j.y + pad + Math.sin(a) * j.r, [255, 255, 255], 230); }
    for (let d = -2; d <= 2; d++) { put(j.x + pad + d, j.y + pad, c); put(j.x + pad, j.y + pad + d, c); }
  }
  const ref = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) { const i = y * S.w + x; if (!S.mask[i]) continue; const o = ((y + pad) * W + x + pad) * 4; ref[o] = S.rgba[i * 4]; ref[o + 1] = S.rgba[i * 4 + 1]; ref[o + 2] = S.rgba[i * 4 + 2]; ref[o + 3] = 255; }
  return { guides: { name: 'guides (not imported)', rgba: g, hidden: true }, reference: { name: 'reference (not imported)', rgba: ref, hidden: true } };
}

/* ---------- file writers ---------- */
async function deflateZ(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
function layerBox(rgba, W, H) { let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rgba[(y * W + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; }
function cropRGBA(rgba, W, b) { const o = new Uint8Array(b.w * b.h * 4); for (let y = 0; y < b.h; y++) o.set(rgba.subarray(((y + b.y) * W + b.x) * 4, ((y + b.y) * W + b.x + b.w) * 4), y * b.w * 4); return o; }
class Bytes {
  constructor() { this.parts = []; this.n = 0; }
  push(u8) { this.parts.push(u8); this.n += u8.length; return this; }
  u8(v) { return this.push(Uint8Array.of(v & 255)); }
  num(v, size, le, signed) { const b = new DataView(new ArrayBuffer(size)); if (size === 2) signed ? b.setInt16(0, v, le) : b.setUint16(0, v, le); else signed ? b.setInt32(0, v, le) : b.setUint32(0, v, le); return this.push(new Uint8Array(b.buffer)); }
  zeros(n) { return this.push(new Uint8Array(n)); }
  out() { const o = new Uint8Array(this.n); let p = 0; for (const x of this.parts) { o.set(x, p); p += x.length; } return o; }
}
/* Aseprite: one frame, one layer per part, compressed cels (layers listed bottom to top) */
async function writeAseprite(W, H, layers) {
  const chunks = [], enc = new TextEncoder();
  const chunk = (type, body) => new Bytes().num(body.length + 6, 4, true).num(type, 2, true).push(body).out();
  for (const L of layers) { const nm = enc.encode(L.name); chunks.push(chunk(0x2004, new Bytes().num(L.hidden ? 2 : 3, 2, true).num(0, 2, true).num(0, 2, true).num(0, 2, true).num(0, 2, true).num(0, 2, true).u8(255).zeros(3).num(nm.length, 2, true).push(nm).out())); }
  for (let k = 0; k < layers.length; k++) {
    const b = layerBox(layers[k].rgba, W, H); if (!b) continue;
    const z = await deflateZ(cropRGBA(layers[k].rgba, W, b));
    chunks.push(chunk(0x2005, new Bytes().num(k, 2, true).num(b.x, 2, true, true).num(b.y, 2, true, true).u8(255).num(2, 2, true).num(0, 2, true, true).zeros(5).num(b.w, 2, true).num(b.h, 2, true).push(z).out()));
  }
  const body = new Bytes(); chunks.forEach(c => body.push(c)); const bb = body.out();
  const frame = new Bytes().num(16 + bb.length, 4, true).num(0xF1FA, 2, true).num(Math.min(chunks.length, 0xFFFF), 2, true).num(100, 2, true).zeros(2).num(chunks.length, 4, true).push(bb).out();
  const head = new Bytes().num(128 + frame.length, 4, true).num(0xA5E0, 2, true).num(1, 2, true).num(W, 2, true).num(H, 2, true).num(32, 2, true).num(1, 4, true).num(100, 2, true).zeros(8).u8(0).zeros(3).num(0, 2, true).u8(1).u8(1).num(0, 2, true, true).num(0, 2, true, true).num(16, 2, true).num(16, 2, true).zeros(84).out();
  return new Bytes().push(head).push(frame).out();
}
/* PSD (8-bit RGB, uncompressed): one layer per part, plus the merged image Photoshop expects */
function writePsd(W, H, layers) {
  const recs = new Bytes(), data = new Bytes(); let count = 0;
  const pascal = s => { const a = [...s].map(c => c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63).slice(0, 255); const n = Math.ceil((a.length + 1) / 4) * 4; const o = new Uint8Array(n); o[0] = a.length; o.set(a, 1); return o; };
  for (const L of layers) {
    const b = layerBox(L.rgba, W, H) || { x: 0, y: 0, w: 0, h: 0 }; count++;
    const chans = [-1, 0, 1, 2].map(id => { const c = new Uint8Array(b.w * b.h); for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) c[y * b.w + x] = L.rgba[((y + b.y) * W + x + b.x) * 4 + (id < 0 ? 3 : id)]; return { id, c }; });
    const uni = new Bytes().num(L.name.length, 4, false); for (const ch of L.name) uni.num(ch.charCodeAt(0), 2, false); if (L.name.length % 2) uni.zeros(2);
    const ub = uni.out();
    const extra = new Bytes().num(0, 4, false).num(0, 4, false).push(pascal(L.name)).push(new TextEncoder().encode('8BIMluni')).num(ub.length, 4, false).push(ub).out();
    recs.num(b.y, 4, false, true).num(b.x, 4, false, true).num(b.y + b.h, 4, false, true).num(b.x + b.w, 4, false, true).num(4, 2, false);
    for (const c of chans) recs.num(c.id, 2, false, true).num(2 + c.c.length, 4, false);
    recs.push(new TextEncoder().encode('8BIMnorm')).u8(255).u8(0).u8(L.hidden ? 2 : 0).u8(0).num(extra.length, 4, false).push(extra);
    for (const c of chans) data.num(0, 2, false).push(c.c);
  }
  const li = new Bytes().num(count, 2, false, true).push(recs.out()).push(data.out()).out();
  const liPad = li.length % 2 ? 1 : 0;
  const lm = new Bytes().num(li.length + liPad, 4, false).push(li).zeros(liPad).num(0, 4, false).out();
  // merged image: the visible layers composited in order
  const merged = new Uint8ClampedArray(W * H * 4);
  for (const L of layers) if (!L.hidden) for (let i = 0; i < W * H; i++) if (L.rgba[i * 4 + 3]) merged.set(L.rgba.subarray(i * 4, i * 4 + 4), i * 4);
  const img = new Bytes().num(0, 2, false); for (let c = 0; c < 4; c++) { const p = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) p[i] = merged[i * 4 + c]; img.push(p); }
  return new Bytes().push(new TextEncoder().encode('8BPS')).num(1, 2, false).zeros(6).num(4, 2, false).num(H, 4, false).num(W, 4, false).num(8, 2, false).num(3, 2, false)
    .num(0, 4, false).num(0, 4, false).num(lm.length, 4, false).push(lm).push(img.out()).out();
}

/* ---------- export and load back ---------- */
async function exportParts(fmt) {
  const cut = cutParts(), { guides, reference } = guideLayers(cut);
  const layers = [reference, ...cut.list.map(g => ({ name: g.name, rgba: g.rgba, hidden: g.hidden })), guides];
  const who = slugId((typeof PROJ === 'object' && PROJ.name) || APP.baseName).replace(/_/g, '-');
  const base = `${who}${VIEWS.cur !== 'side' && !who.endsWith(VIEWS.cur) ? '-' + VIEWS.cur : ''}-parts`;
  const bytes = fmt === 'psd' ? writePsd(cut.W, cut.H, layers) : await writeAseprite(cut.W, cut.H, layers);
  await offerFile(`${base}.${fmt === 'psd' ? 'psd' : 'aseprite'}`, new Blob([bytes], { type: 'application/octet-stream' }), `${cut.list.length} parts`);
  $('partsNote').textContent = `Exported ${cut.list.length} parts. Paint out each part to its guide circle and under its neighbours, keep the layer names, then load the file back.`;
}
async function loadPartsBack(file) {
  const S0 = APP.S, pad = partsPad(S0), r = await importLayered(file);
  if (!r.imgs.length) throw new Error('No visible layers in that file.');
  const same = r.w === S0.w + pad * 2 && r.h === S0.h + pad * 2, oldJ = cloneJ(APP.rig.J), keep = { mainHand: APP.rig.mainHand, pixels: APP.rig.pixels, outfits: APP.rig.outfits, recolors: APP.rig.recolors };
  SRC.imgs = r.imgs; SRC.names = r.names; SRC.native = true;
  const S = buildSprite(SRC.imgs, SRC.names, spriteOpts()); S.note += ` · ${r.imgs.length} parts`;
  const J = same ? Object.fromEntries(Object.entries(oldJ).map(([k, p]) => [k, [p[0] + pad - S.crop.x, p[1] + pad - S.crop.y]])) : autoRig(S);
  setSprite(S, J, keep); guessRoles(0); stashView(); if (typeof syncViewsUI === 'function') syncViewsUI();
  const n = S.layers.filter(L => L.role.part).length;
  toast(same ? `Loaded ${r.imgs.length} layers: ${n} rigid parts. Joints kept.` : `Loaded ${r.imgs.length} layers: ${n} rigid parts. The canvas size changed, so the joints were re-fitted; check them.`, 4800);
}
$('bPartsExport').onclick = busy($('bPartsExport'), () => exportParts($('selPartsFmt').value));
$('bPartsLoad').onclick = () => $('fParts').click();
$('fParts').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await loadPartsBack(f); } catch (err) { toast('Could not load those parts: ' + err.message); } };
