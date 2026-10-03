// GIF in and out. PixelForge's results are already indexed (≤256 colours), which is exactly
// what a GIF stores, so encoding is lossless. Decoding reads animated GIFs into full frames.

// ---------- encode ----------
function lzwEncode(pixels, minSize, out) {
  const clear = 1 << minSize, eoi = clear + 1;
  let size = minSize + 1, next = eoi + 1;
  let dict = new Map();
  let buf = 0, bits = 0;
  const bytes = [];
  const emit = (code) => {
    buf |= code << bits; bits += size;
    while (bits >= 8) { bytes.push(buf & 255); buf >>>= 8; bits -= 8; }
  };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i], key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > (1 << size) && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map(); size = minSize + 1; next = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) bytes.push(buf & 255);
  out.push(minSize);
  for (let i = 0; i < bytes.length; i += 255) {
    const n = Math.min(255, bytes.length - i);
    out.push(n);
    for (let j = 0; j < n; j++) out.push(bytes[i + j]);
  }
  out.push(0);
}

/**
 * frames: [{ w, h, idx: Int16Array (-1 = transparent) }] all the same size; palette: [[r,g,b]…] (≤256);
 * delays: ms per frame (number or array); scale: whole-number upscale; loop: 0 = forever.
 * Returns a Uint8Array.
 */
export function encodeGif(frames, palette, { delays = 100, scale = 1, loop = 0 } = {}) {
  const w = frames[0].w, h = frames[0].h, W = w * scale, H = h * scale;
  // 256 colours and transparency don't fit in a GIF's 256 slots: the least-used colour gives way
  // to its nearest neighbour (only then, and only when some pixel is transparent)
  let n = Math.min(256, palette.length), remap = null;
  const clear = frames.some((f) => f.idx.some((c) => c < 0));
  if (n === 256 && clear) {
    const used = new Float64Array(256);
    for (const f of frames) for (const c of f.idx) if (c >= 0) used[c]++;
    let L = 0;
    for (let i = 1; i < 256; i++) if (used[i] < used[L]) L = i;
    let best = L === 0 ? 1 : 0, bd = Infinity;
    for (let i = 0; i < 256; i++) {
      if (i === L) continue;
      const d = (palette[i][0] - palette[L][0]) ** 2 + (palette[i][1] - palette[L][1]) ** 2 + (palette[i][2] - palette[L][2]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    remap = { from: L, to: best };
  }
  const transparent = !clear ? -1 : remap ? remap.from : n;
  let bitsPer = 1;
  while ((1 << bitsPer) < Math.min(256, n + (clear && !remap ? 1 : 0))) bitsPer++;
  const out = [];
  const str = (s) => { for (const c of s) out.push(c.charCodeAt(0)); };
  const u16 = (v) => { out.push(v & 255, (v >> 8) & 255); };
  str('GIF89a'); u16(W); u16(H);
  out.push(0x80 | ((bitsPer - 1) << 4) | (bitsPer - 1), Math.max(0, transparent), 0);
  for (let i = 0; i < (1 << bitsPer); i++) { const c = palette[i] || [0, 0, 0]; out.push(c[0], c[1], c[2]); }
  if (frames.length > 1) { out.push(0x21, 0xff, 11); str('NETSCAPE2.0'); out.push(3, 1); u16(loop); out.push(0); }
  const px = new Uint8Array(W * H);
  frames.forEach((f, fi) => {
    const d = Array.isArray(delays) ? delays[fi] : delays;
    // graphic control: restore to background (frames have transparency), transparent index
    out.push(0x21, 0xf9, 4, (2 << 2) | (transparent >= 0 ? 1 : 0)); u16(Math.max(2, Math.round((d || 100) / 10))); out.push(Math.max(0, transparent), 0);
    out.push(0x2c); u16(0); u16(0); u16(W); u16(H); out.push(0);
    for (let y = 0; y < H; y++) {
      const sy = (y / scale) | 0;
      for (let x = 0; x < W; x++) {
        const c = f.idx[sy * w + ((x / scale) | 0)];
        px[y * W + x] = c < 0 || c >= n ? transparent : remap && c === remap.from ? remap.to : c;
      }
    }
    lzwEncode(px, Math.max(2, bitsPer), out);
  });
  out.push(0x3b);
  return Uint8Array.from(out);
}

// ---------- decode ----------
function lzwDecode(minSize, data, count) {
  const clear = 1 << minSize, eoi = clear + 1;
  const out = new Uint8Array(count);
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Uint16Array(4096);
  for (let i = 0; i < clear; i++) { suffix[i] = i; first[i] = i; len[i] = 1; prefix[i] = -1; }
  let size = minSize + 1, next = eoi + 1, old = -1, op = 0, buf = 0, bits = 0, p = 0;
  while (op < count) {
    while (bits < size) { if (p >= data.length) return out; buf |= data[p++] << bits; bits += 8; }
    const code = buf & ((1 << size) - 1); buf >>>= size; bits -= size;
    if (code === clear) { size = minSize + 1; next = eoi + 1; old = -1; continue; }
    if (code === eoi) break;
    let c = code;
    if (old >= 0 && next < 4096) {
      // new entry: old + first char of (code, or old itself when code isn't known yet)
      prefix[next] = old; suffix[next] = code < next ? first[code] : first[old];
      first[next] = first[old]; len[next] = len[old] + 1; next++;
      if (next === (1 << size) && size < 12) size++;
    } else if (code >= next) return out;  // corrupt
    if (c >= next) c = next - 1;
    const L = len[c];
    let k = op + L - 1;
    while (c >= 0 && k >= op) { if (k < count) out[k] = suffix[c]; c = prefix[c]; k--; }
    op += L;
    old = code;
  }
  return out;
}

/** Bytes of a GIF → { w, h, frames: [{ data: Uint8ClampedArray RGBA, delay ms }], truncated }.
 * maxPixels: stop once the frames hold this many pixels (a long HD GIF is gigabytes as RGBA). */
export function decodeGif(bytes, { maxPixels = Infinity } = {}) {
  const b = bytes;
  if (String.fromCharCode(b[0], b[1], b[2]) !== 'GIF') throw new Error('Not a GIF');
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8), flags = b[10];
  let p = 13, gct = null;
  if (flags & 0x80) { const n = 2 << (flags & 7); gct = b.subarray(p, p + n * 3); p += n * 3; }
  const canvas = new Uint8ClampedArray(W * H * 4);
  const frames = [];
  let gce = { disposal: 0, delay: 100, trans: -1 };
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p++];
      if (label === 0xf9) {
        const f = b[p + 1];
        gce = { disposal: (f >> 2) & 7, delay: ((b[p + 2] | (b[p + 3] << 8)) * 10) || 100, trans: f & 1 ? b[p + 4] : -1 };
      }
      while (b[p]) p += b[p] + 1;
      p++;
      continue;
    }
    if (t !== 0x2c) break;
    if ((frames.length + 1) * W * H > maxPixels && frames.length) { frames.truncated = true; break; }
    const x = b[p] | (b[p + 1] << 8), y = b[p + 2] | (b[p + 3] << 8), w = b[p + 4] | (b[p + 5] << 8), h = b[p + 6] | (b[p + 7] << 8), f = b[p + 8];
    p += 9;
    let ct = gct;
    if (f & 0x80) { const n = 2 << (f & 7); ct = b.subarray(p, p + n * 3); p += n * 3; }
    const minSize = b[p++];
    const chunks = [];
    let total = 0;
    while (b[p]) { chunks.push(b.subarray(p + 1, p + 1 + b[p])); total += b[p]; p += b[p] + 1; }
    p++;
    const data = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { data.set(c, o); o += c.length; }
    const px = lzwDecode(minSize, data, w * h);
    const before = gce.disposal === 3 ? new Uint8ClampedArray(canvas) : null;
    // interlaced rows come in 4 passes
    const rows = [];
    if (f & 0x40) { for (const [s, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let r = s; r < h; r += st) rows.push(r); }
    else for (let r = 0; r < h; r++) rows.push(r);
    rows.forEach((row, i) => {
      const cy = y + row;
      if (cy >= H) return;
      for (let c = 0; c < w; c++) {
        const cx = x + c;
        if (cx >= W) continue;
        const v = px[i * w + c];
        if (v === gce.trans || !ct || v * 3 >= ct.length) continue;
        const q = (cy * W + cx) * 4;
        canvas[q] = ct[v * 3]; canvas[q + 1] = ct[v * 3 + 1]; canvas[q + 2] = ct[v * 3 + 2]; canvas[q + 3] = 255;
      }
    });
    frames.push({ data: new Uint8ClampedArray(canvas), delay: gce.delay });
    if (gce.disposal === 2) {
      for (let r = y; r < Math.min(H, y + h); r++) canvas.fill(0, (r * W + x) * 4, (r * W + Math.min(W, x + w)) * 4);
    } else if (before) canvas.set(before);
    gce = { disposal: 0, delay: 100, trans: -1 };
  }
  return { w: W, h: H, frames, truncated: !!frames.truncated };
}
