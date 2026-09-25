'use strict';
/* Pixel buffer and rasteriser: quads, halo glow, primitives. */
/* ================= pixel buffer & rasteriser ================= */
function makeBuf(W, H) {
  const img = new ImageData(W, H);
  return { W, H, img, u8: img.data, u32: new Uint32Array(img.data.buffer), halo: new Float32Array(W * H), hlist: new Int32Array(W * H), hn: 0, glist: new Int32Array(Math.min(W * H, 400000)), gn: 0 };
}
/* draw all quads (or those whose bone is in `only`) */
function rasterQuads(buf, mesh, P, cols, o) {
  const { W, H, u32 } = buf; const { qv, order, qglow, qbone } = mesh;
  const alpha = o.alpha == null ? 1 : o.alpha; const only = o.only; const track = o.trackGlow; const tear2 = (o.tear || (BT && BT.tear) || 3.2) ** 2;
  const rs = o.rot; // RotSprite data, or null
  const qslot = mesh.qslot, slotOn = o.slots, hideL = o.hideL, qlay = mesh.ql;
  const bb = buf.bb || (buf.bb = [0, 0, 0, 0]); bb[0] = W; bb[1] = H; bb[2] = -1; bb[3] = -1;
  const sw = APP.S.w;
  for (let n = 0; n < mesh.nQ; n++) {
    const q = order[n];
    if (only && !only[qbone[q]]) continue;
    if (qslot && qslot[q] && !(slotOn && slotOn[qslot[q]])) continue;   // swap art shows only when its slot is on
    if (hideL && hideL[qlay[q]]) continue;                              // layer hidden by the outfit
    const i0 = qv[q * 4] * 2, i1 = qv[q * 4 + 1] * 2, i2 = qv[q * 4 + 2] * 2, i3 = qv[q * 4 + 3] * 2;
    const x0 = P[i0], y0 = P[i0 + 1], x1 = P[i1], y1 = P[i1 + 1], x2 = P[i2], y2 = P[i2 + 1], x3 = P[i3], y3 = P[i3 + 1];
    // tear instead of smearing: skip quads stretched far beyond one pixel
    let e = (x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0), t;
    if ((t = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)) > e) e = t;
    if ((t = (x3 - x2) * (x3 - x2) + (y3 - y2) * (y3 - y2)) > e) e = t;
    if ((t = (x0 - x3) * (x0 - x3) + (y0 - y3) * (y0 - y3)) > e) e = t;
    if (e > tear2) continue;
    let minx = Math.min(x0, x1, x2, x3), maxx = Math.max(x0, x1, x2, x3), miny = Math.min(y0, y1, y2, y3), maxy = Math.max(y0, y1, y2, y3);
    const g = track && qglow[q];
    // RotSprite path for turned or scaled pixels: sample the 4× edge-aware upscale at the exact spot
    const axisAligned = Math.abs(Math.abs(x1 - x0) - 1) < 0.02 && Math.abs(y1 - y0) < 0.02 && Math.abs(x3 - x0) < 0.02 && Math.abs(Math.abs(y3 - y0) - 1) < 0.02;
    if (rs && !axisAligned) {
      const exx = x1 - x0, exy = y1 - y0, eyx = x3 - x0, eyy = y3 - y0, det = exx * eyy - exy * eyx;
      if (Math.abs(det) > 1e-4) {
        const li = mesh.ql[q], src = mesh.px[q], sx = src % sw, sy = (src - sx) / sw, up = rs.up[li], pq = rs.pixQ[li], mk = rs.mask[li], W4 = sw * 4, H4 = rs.h4;
        let ax = Math.ceil(minx - 1.5), bx = Math.floor(maxx + 0.5), ay = Math.ceil(miny - 1.5), by = Math.floor(maxy + 0.5);
        if (ax < 0) ax = 0; if (ay < 0) ay = 0; if (bx >= W) bx = W - 1; if (by >= H) by = H - 1;
        for (let py = ay; py <= by; py++) {
          const dy = py + 0.5 - y0;
          for (let px = ax; px <= bx; px++) {
            const dx = px + 0.5 - x0; const u = (dx * eyy - dy * eyx) / det, v = (exx * dy - exy * dx) / det;
            if (u < -0.5 || u >= 1.5 || v < -0.5 || v >= 1.5) continue;
            const X4 = Math.floor((sx + u) * 4), Y4 = Math.floor((sy + v) * 4); if (X4 < 0 || Y4 < 0 || X4 >= W4 || Y4 >= H4) continue;
            const id = up[Y4 * W4 + X4]; if (id < 0) continue;
            const own = u >= 0 && u < 1 && v >= 0 && v < 1;
            if (!own) { if (id !== src) continue; const bxs = sx + Math.floor(u), bys = sy + Math.floor(v); if (mk[bys * sw + bxs]) continue; }
            if (alpha < 1 && dith(px, py) > alpha) continue;
            const q2 = pq[id]; if (q2 < 0) continue;
            const idx = py * W + px; u32[idx] = cols[q2];
            if (px < bb[0]) bb[0] = px; if (px > bb[2]) bb[2] = px; if (py < bb[1]) bb[1] = py; if (py > bb[3]) bb[3] = py;
            if (track && qglow[q2] && buf.gn < buf.glist.length) buf.glist[buf.gn++] = idx;
          }
        }
        continue;
      }
    }
    let ax = Math.ceil(minx - 0.5), bx = Math.floor(maxx - 0.5), ay = Math.ceil(miny - 0.5), by = Math.floor(maxy - 0.5);
    if (ax < 0) ax = 0; if (ay < 0) ay = 0; if (bx >= W) bx = W - 1; if (by >= H) by = H - 1;
    if (ax > bx || ay > by) continue;
    if (ax < bb[0]) bb[0] = ax; if (bx > bb[2]) bb[2] = bx; if (ay < bb[1]) bb[1] = ay; if (by > bb[3]) bb[3] = by;
    const col = cols[q];
    for (let py = ay; py <= by; py++) {
      const cy = py + 0.5;
      for (let px = ax; px <= bx; px++) {
        const cx = px + 0.5;
        // tri (0,1,2) and (0,2,3), winding-agnostic
        let e0 = (x1 - x0) * (cy - y0) - (y1 - y0) * (cx - x0), e1 = (x2 - x1) * (cy - y1) - (y2 - y1) * (cx - x1), e2 = (x0 - x2) * (cy - y2) - (y0 - y2) * (cx - x2);
        let inside = (e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0);
        if (!inside) {
          e0 = (x2 - x0) * (cy - y0) - (y2 - y0) * (cx - x0); e1 = (x3 - x2) * (cy - y2) - (y3 - y2) * (cx - x2); e2 = (x0 - x3) * (cy - y3) - (y0 - y3) * (cx - x3);
          inside = (e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0);
        }
        if (!inside) continue;
        if (alpha < 1 && dith(px, py) > alpha) continue;
        const idx = py * W + px; u32[idx] = col;
        if (g && buf.gn < buf.glist.length) buf.glist[buf.gn++] = idx;
      }
    }
  }
}
/* ---------- RotSprite: Scale2x twice on each layer, keeping which source pixel every sub-pixel came from ---------- */
function scale2xIdx(idx, key, w, h) {
  const o = new Int32Array(w * h * 4), W2 = w * 2, K = i => i < 0 ? -1 : key[i];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const E = idx[y * w + x], A = y > 0 ? idx[(y - 1) * w + x] : E, D = y < h - 1 ? idx[(y + 1) * w + x] : E, C = x > 0 ? idx[y * w + x - 1] : E, B = x < w - 1 ? idx[y * w + x + 1] : E;
    const kA = K(A), kB = K(B), kC = K(C), kD = K(D);
    let e0 = E, e1 = E, e2 = E, e3 = E;
    if (kA !== kD && kC !== kB) { if (kC === kA) e0 = A; if (kA === kB) e1 = B; if (kC === kD) e2 = C; if (kD === kB) e3 = D; }
    const o0 = (y * 2) * W2 + x * 2; o[o0] = e0; o[o0 + 1] = e1; o[o0 + W2] = e2; o[o0 + W2 + 1] = e3;
  }
  return o;
}
function rotSpriteData(S, mesh) {
  if (!S._rs || S._rs.ver !== S.layers.length) {
    const up = [], mask = [];
    for (const L of S.layers) {
      const n = S.w * S.h, idx = new Int32Array(n), key = new Int32Array(n);
      for (let i = 0; i < n; i++) { if (L.mask[i]) { idx[i] = i; key[i] = (L.rgba[i * 4] << 16) | (L.rgba[i * 4 + 1] << 8) | L.rgba[i * 4 + 2]; } else { idx[i] = -1; key[i] = -1; } }
      const s1 = scale2xIdx(idx, key, S.w, S.h); up.push(scale2xIdx(s1, key, S.w * 2, S.h * 2)); mask.push(L.mask);
    }
    S._rs = { ver: S.layers.length, up, mask, h4: S.h * 4 };
  }
  if (!mesh.pixQ) { mesh.pixQ = S.layers.map(() => new Int32Array(S.w * S.h).fill(-1)); for (let q = 0; q < mesh.nQ; q++) mesh.pixQ[mesh.ql[q]][mesh.px[q]] = q; }
  return { up: S._rs.up, mask: S._rs.mask, h4: S._rs.h4, pixQ: mesh.pixQ };
}
/* ---------- clean-up of the posed character before it is composited ---------- */
function cleanCharacter(ch, opts) {
  const { W, H, u32, bb } = ch; if (!bb || bb[2] < bb[0]) return;
  const x0 = Math.max(1, bb[0] - 1), x1 = Math.min(W - 2, bb[2] + 1), y0 = Math.max(1, bb[1] - 1), y1 = Math.min(H - 2, bb[3] + 1);
  const op = i => u32[i] >>> 24 !== 0;
  if (opts.clean) {
    const fills = [], kills = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; let n4 = 0, n8 = 0;
      const a = op(i - W), b = op(i + W), c = op(i - 1), d = op(i + 1); n4 = a + b + c + d;
      n8 = n4 + op(i - W - 1) + op(i - W + 1) + op(i + W - 1) + op(i + W + 1);
      if (op(i)) { if (n8 === 0) kills.push(i); }
      else if (n4 === 4 || (n4 === 3 && n8 >= 6)) {
        // pinhole or crack: take the most common neighbouring colour
        const cs = [u32[i - W], u32[i + W], u32[i - 1], u32[i + 1], u32[i - W - 1], u32[i - W + 1], u32[i + W - 1], u32[i + W + 1]].filter(v => v >>> 24);
        let best = cs[0], bc = 0; for (const v of cs) { let k = 0; for (const w of cs) if (w === v) k++; if (k > bc) { bc = k; best = v; } }
        fills.push(i, best);
      }
    }
    for (const i of kills) u32[i] = 0;
    for (let k = 0; k < fills.length; k += 2) u32[fills[k]] = fills[k + 1];
  }
  if (opts.outline && opts.outline !== 'off' && opts.outCol != null) {
    const oc = opts.outCol, list = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (opts.outline === 'add') { if (!op(i) && (op(i - W) || op(i + W) || op(i - 1) || op(i + 1))) list.push(i); }
      else if (op(i) && u32[i] !== oc && !(opts.glow && opts.glow[i]) && (!op(i - W) || !op(i + W) || !op(i - 1) || !op(i + 1))) list.push(i);
    }
    for (const i of list) u32[i] = oc;
  }
}
function frameColors(mesh, S, glow, flash, overlay, face) {
  if (SKIN.cols.length < mesh.nQ) SKIN.cols = new Uint32Array(mesh.nQ);
  const cols = SKIN.cols; cols.set(overlay ? mesh.qover : (typeof activeColors === 'function' ? activeColors(mesh) : mesh.qcol));
  if (overlay) return cols;
  const T = S.glowTint;
  const gq = mesh.glowQ;
  for (let n = 0; n < gq.length; n++) {
    const q = gq[n]; const c = cols[q]; let r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
    if (glow <= 1) { const k = 0.3 + 0.7 * glow; r *= k; g *= k; b *= k; }
    else { const e = Math.min(1.4, glow - 1); r = r + (255 - r) * 0.42 * e + T[0] * 0.2 * e; g = g + (255 - g) * 0.42 * e + T[1] * 0.2 * e; b = b + (255 - b) * 0.42 * e + T[2] * 0.2 * e; }
    cols[q] = pack(Math.min(255, r) | 0, Math.min(255, g) | 0, Math.min(255, b) | 0);
  }
  if (face) { const fd = faceData(mesh); if (fd) applyFace(cols, fd, face); }
  if (flash > 0) {
    for (let q = 0; q < mesh.nQ; q++) { const c = cols[q]; const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255; cols[q] = pack((r + (255 - r) * flash) | 0, (g + (255 - g) * flash) | 0, (b + (255 - b) * flash) | 0); }
  }
  return cols;
}
const HALO_K = [];
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const d = Math.hypot(dx, dy); if (d > 0 && d < 2.9) HALO_K.push([dx, dy, d < 1.1 ? 0.22 : d < 1.5 ? 0.15 : d < 2.1 ? 0.08 : 0.045]); }
function drawHalo(buf, tint, strength) {
  if (strength <= 0.01 || !buf.gn) return;
  const { W, H, halo, hlist, u8, u32 } = buf; let hn = 0;
  const isG = buf._isg || (buf._isg = new Uint8Array(W * H));
  for (let n = 0; n < buf.gn; n++) isG[buf.glist[n]] = 1;
  for (let n = 0; n < buf.gn; n++) {
    const i = buf.glist[n], x = i % W, y = (i - x) / W;
    for (const [dx, dy, k] of HALO_K) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx;
      if (isG[j]) continue; if (halo[j] === 0) hlist[hn++] = j; halo[j] += k;
    }
  }
  for (let n = 0; n < hn; n++) {
    const j = hlist[n]; const a = Math.min(0.8, halo[j] * strength); halo[j] = 0;
    const o = j * 4;
    if (u8[o + 3] === 0) { u8[o] = tint[0]; u8[o + 1] = tint[1]; u8[o + 2] = tint[2]; u8[o + 3] = (a * 200) | 0; }
    else { const m = a * 0.6; u8[o] = Math.min(255, u8[o] + tint[0] * m); u8[o + 1] = Math.min(255, u8[o + 1] + tint[1] * m); u8[o + 2] = Math.min(255, u8[o + 2] + tint[2] * m); }
  }
  for (let n = 0; n < buf.gn; n++) isG[buf.glist[n]] = 0;
}

/* dithered primitives in native pixels */
function px(buf, x, y, col, a) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= buf.W || y >= buf.H) return; if (a < 1 && dith(x, y) > a) return; buf.u32[y * buf.W + x] = col; }
function disc(buf, cx, cy, r, col, a) { const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r), y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r); const r2 = r * r; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = x + .5 - cx, dy = y + .5 - cy; if (dx * dx + dy * dy <= r2) px(buf, x, y, col, a); } }
function ellipse(buf, cx, cy, rx, ry, col, a) { const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx), y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = (x + .5 - cx) / rx, dy = (y + .5 - cy) / ry; if (dx * dx + dy * dy <= 1) px(buf, x, y, col, a); } }
function ringArc(buf, cx, cy, rx, ry, col, a, front, th) {
  const n = Math.max(24, Math.ceil(rx * 4));
  for (let i = 0; i < n; i++) { const t = i / n * TAU; const s = Math.sin(t); if (front ? s < 0 : s >= 0) continue; for (let k = 0; k < th; k++) px(buf, cx + Math.cos(t) * (rx - k), cy + s * (ry - k * 0.3), col, a); }
}
