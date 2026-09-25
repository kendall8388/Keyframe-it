'use strict';
/* Faces and part swaps.
   - Paint where the eyes and mouth are (Rig tab › Face). Blinks close the eyes row by row with the
     skin colour above them; an open mouth fills the mouth with a dark interior. No extra art needed.
   - Or load "swap art" layers (eyes closed, mouth open, open hand, alternate) that appear only when
     their channel is on. Channels: blink, mouth, handL, handR, alt — keyable in the Edit tab.
   - Auto expressions: idle loops blink, hits make the character wince, roars and casts open the mouth. */
const SWAP_SLOTS = [['', ''], ['eyes', 'Eyes closed'], ['mouth', 'Mouth open'], ['handL', 'Open hand L'], ['handR', 'Open hand R'], ['alt', 'Alternate']];
const slotIndex = s => Math.max(0, SWAP_SLOTS.findIndex(x => x[0] === s));
function initFace(S, rig, keep) {
  const n = S.w * S.h; rig.face = keep && keep.eyes && keep.eyes.length === n ? keep : { eyes: new Uint8Array(n), mouth: new Uint8Array(n) };
}
/* ---------- per-mesh face data: which quads are eyes / mouth, row by row, and the colours to use ---------- */
function faceData(mesh) {
  if (mesh._face !== undefined) return mesh._face;
  const S = APP.S, F = APP.rig.face; if (!F) return (mesh._face = null);
  const w = S.w, h = S.h, n = w * h; const out = { eyes: [], mouth: [] };
  let any = false; for (let i = 0; i < n; i++) if (F.eyes[i] || F.mouth[i]) { any = true; break; }
  if (!any) return (mesh._face = null);
  const pixQ = new Int32Array(n).fill(-1); for (let q = 0; q < mesh.nQ; q++) if (S.top[mesh.px[q]] === mesh.ql[q]) pixQ[mesh.px[q]] = q;
  const lum = c => (c & 255) * .3 + ((c >> 8) & 255) * .59 + ((c >> 16) & 255) * .11;
  const colAt = i => pack(S.rgba[i * 4], S.rgba[i * 4 + 1], S.rgba[i * 4 + 2]);
  for (const kind of ['eyes', 'mouth']) {
    const M = F[kind], seen = new Uint8Array(n);
    for (let i0 = 0; i0 < n; i0++) {
      if (!M[i0] || seen[i0] || !S.mask[i0]) continue;
      const comp = [], st = [i0]; seen[i0] = 1;
      while (st.length) { const i = st.pop(); comp.push(i); const x = i % w, y = (i - x) / w; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (M[j] && !seen[j] && S.mask[j]) { seen[j] = 1; st.push(j); } } }
      let y0 = h, y1 = -1, x0 = w, x1 = -1; for (const i of comp) { const x = i % w, y = (i - x) / w; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; }
      // lid colour: what sits just above the eye; lash: the darkest pixel in or around it
      // the ring of pixels around the mark; the lid takes its most common light colour (skin, not brows or outline)
      const ring = []; for (let y = Math.max(0, y0 - 3); y <= Math.min(h - 1, y1 + 3); y++) for (let x = Math.max(0, x0 - 3); x <= Math.min(w - 1, x1 + 3); x++) { const i = y * w + x; if (S.mask[i] && !M[i] && !F.eyes[i] && !F.mouth[i]) ring.push(colAt(i)); }
      const lums = ring.map(lum).sort((a, b) => a - b), med = lums.length ? lums[lums.length >> 1] : 0;
      const cnt = new Map(); for (const c of ring) if (lum(c) >= med) { const k = c & 0xF0F0F0; cnt.set(k, (cnt.get(k) || []).concat(c)); }
      let lid = null, lc = 0; for (const [, list] of cnt) if (list.length > lc) { lc = list.length; const t = [0, 0, 0]; for (const c of list) { t[0] += c & 255; t[1] += (c >> 8) & 255; t[2] += (c >> 16) & 255; } lid = pack(t[0] / list.length | 0, t[1] / list.length | 0, t[2] / list.length | 0); }
      let dark = null, dl = 1e9; for (const i of comp) { const c = colAt(i); if (lum(c) < dl) { dl = lum(c); dark = c; } }
      if (lid == null) { let br = -1; for (const i of comp) { const c = colAt(i); if (lum(c) > br) { br = lum(c); lid = c; } } }
      const rows = y1 - y0 + 1, items = [];
      for (const i of comp) { const q = pixQ[i]; if (q < 0) continue; const x = i % w, y = (i - x) / w; const edge = !M[i - 1] || !M[i + 1] || !M[i - w] || !M[i + w]; items.push([q, y - y0, edge ? 1 : 0, x - x0]); }
      out[kind].push({ items, rows, cols: x1 - x0 + 1, lid, lash: S.outCol != null ? S.outCol : dark, dark });
    }
  }
  return (mesh._face = (out.eyes.length || out.mouth.length) ? out : null);
}
const MOUTH_IN = pack(44, 18, 24), MOUTH_EDGE = pack(24, 10, 14);
function applyFace(cols, fd, st) {
  if (st.blink > 0.02 && !st.eyeArt) for (const e of fd.eyes) {
    // lids come down from the top; once shut, a lash line sits two thirds of the way down
    const shut = Math.ceil(st.blink * e.rows - 1e-6), full = st.blink > 0.92, lashRow = Math.min(e.rows - 1, Math.round(e.rows * 0.66));
    for (const [q, row, , col] of e.items) { if (full && row === lashRow && col > 0 && col < e.cols - 1) cols[q] = e.lash; else if (row < shut) cols[q] = e.lid; }
  }
  if (st.mouth > 0.05 && !st.mouthArt) for (const m of fd.mouth) {
    // an oval opening centred in the marked area, growing with the mouth value
    const open = Math.max(1, Math.round(st.mouth * m.rows)), top = Math.floor((m.rows - open) / 2);
    const cy = top + (open - 1) / 2, cx = (m.cols - 1) / 2, ry = Math.max(0.5, open / 2), rx = Math.max(0.5, m.cols / 2 * (0.6 + 0.4 * st.mouth));
    for (const [q, row, , col] of m.items) { const dx = (col - cx) / rx, dy = (row - cy) / ry, d = dx * dx + dy * dy; if (d <= 1.05) cols[q] = d > 0.55 && m.rows > 2 ? MOUTH_EDGE : MOUTH_IN; }
  }
}
/* ---------- automatic expressions, layered over whatever the pose keys say ---------- */
const WINCE = { hurt: [0.02, 0.32], knockdown: [0.02, 1.8], stun: [0, 99, 0.45], death: [0.1, 99], dissolve: [0.02, 99] };
const SHOUT = { roar: [0.4, 1.45], victory: [0.3, 1.5], cast: [0.88, 1.2], howl: [0.3, 1.8], screech: [0.3, 1.6] };
function faceState(A, te, P) {
  let blink = P.blink || 0, mouth = P.mouth || 0;
  if (SET.autoFace !== false) {
    const bt = A.timeMap ? A.timeMap(te) : te, id = A.id;
    const w = WINCE[id]; if (w && bt >= w[0] && bt <= w[1]) blink = Math.max(blink, w[2] ?? 1);
    const s = SHOUT[id]; if (s && bt >= s[0] && bt <= s[1]) mouth = Math.max(mouth, smooth(clamp(Math.min(bt - s[0], s[1] - bt) / 0.08, 0, 1)));
    for (const e of A.events) if (e.type === 'impact' || e.type === 'slam' || e.type === 'cast') { const d = te - e.t; if (d > -0.06 && d < 0.2) mouth = Math.max(mouth, 0.8); }
    if (A.loop && !w) {   // idle breathing blinks: once or twice per loop, at the same spots every time
      const per = A.dur / Math.max(1, Math.round(A.dur / 2.6)), ph = ((bt % per) + per) % per, at = per * 0.63;
      const d = Math.abs(ph - at); if (d < 0.09) blink = Math.max(blink, 1 - smooth(d / 0.09) * 0.6);
    }
  }
  return { blink, mouth, handL: P.handL || 0, handR: P.handR || 0, alt: P.alt || 0 };
}
/* which swap-art slots are showing this frame */
function slotFlags(st) { return [0, st.blink >= 0.5 ? 1 : 0, st.mouth >= 0.5 ? 1 : 0, st.handL >= 0.5 ? 1 : 0, st.handR >= 0.5 ? 1 : 0, st.alt >= 0.5 ? 1 : 0]; }
function hasSlotArt(slot) { return APP.S.layers.some(L => L.role.mode === 5 && L.role.slot === slot); }

/* ---------- Rig tab › Face card ---------- */
const FACE_HINT = { 10: 'Paint over the eyes (whites and pupils). Blinks close them from the top down using the colour just above.', 11: 'Paint over the mouth. Shouts, roars and casts fill it with a dark open-mouth colour.', 12: 'Erase eye and mouth marks.' };
function initFaceUI() {
  const seg = $('segFacePaint');
  const sync = () => { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === PAINT.mode ? 'true' : 'false')); if (PAINT.mode >= 10) $('faceHint').textContent = FACE_HINT[PAINT.mode]; };
  seg.querySelectorAll('button').forEach(b => b.onclick = () => { if (PAINT.mode < 10 && PAINT.mode) PAINT.memo[PAINT.mode] = [PAINT.bone, PAINT.layer]; PAINT.mode = +b.dataset.v; sync(); $('segPaintMode').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false')); setRigTool('paint'); });
  const cb = $('cAutoFace'); cb.checked = SET.autoFace !== false; cb.onchange = () => { SET.autoFace = cb.checked; saveSettings(); studio.dirty = true; APP.cache.clear(); };
  $('bFaceClear').onclick = () => { pushHistory('clear face'); APP.rig.face.eyes.fill(0); APP.rig.face.mouth.fill(0); APP.mesh._face = undefined; buildPaintCanvas(); studio.dirty = true; toast('Eye and mouth marks cleared.'); };
  syncFacePaint = sync;
}
let syncFacePaint = () => { };
