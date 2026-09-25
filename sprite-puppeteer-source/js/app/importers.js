'use strict';
/* Layered imports: Aseprite (.aseprite / .ase) and Photoshop-format (.psd, also saved by Krita, Procreate,
   Photopea and GIMP). Every visible layer becomes a sprite layer, named as in the file, so the usual name
   rules pick roles (cape → cloth, sword → prop, eyes-closed → swap art…). The first frame of an Aseprite
   file is used; if its tags are named after views (side, front, back…) each tag's first frame becomes a view. */

const isLayeredFile = f => /\.(aseprite|ase|psd)$/i.test(f.name);
async function inflate(bytes, raw) {
  const ds = new DecompressionStream(raw ? 'deflate-raw' : 'deflate');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
function layerCanvas(w, h, rgba) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0); return c; }

/* ---------------- Aseprite ---------------- */
async function parseAseprite(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (dv.getUint16(4, true) !== 0xA5E0) throw new Error('That is not an Aseprite file.');
  const nFrames = dv.getUint16(6, true), W = dv.getUint16(8, true), H = dv.getUint16(10, true), depth = dv.getUint16(12, true), transIdx = u8[28], layerOpacity = !!(dv.getUint32(14, true) & 1);
  if (![8, 16, 32].includes(depth)) throw new Error(`Unsupported colour depth (${depth}).`);
  const str = o => { const n = dv.getUint16(o, true); return [new TextDecoder().decode(u8.subarray(o + 2, o + 2 + n)), o + 2 + n]; };
  let pal = new Uint8Array(256 * 4); const layers = [], frames = [], tags = [];
  let off = 128;
  for (let f = 0; f < nFrames; f++) {
    const fsize = dv.getUint32(off, true); if (dv.getUint16(off + 4, true) !== 0xF1FA) throw new Error('The Aseprite file looks damaged.');
    let nChunks = dv.getUint16(off + 6, true); const n2 = dv.getUint32(off + 12, true); if (n2) nChunks = n2;
    const cels = []; let p = off + 16;
    for (let c = 0; c < nChunks; c++) {
      const csize = dv.getUint32(p, true), type = dv.getUint16(p + 4, true), d = p + 6, end = p + csize;
      if (type === 0x2004) {   // layer
        const flags = dv.getUint16(d, true), ltype = dv.getUint16(d + 2, true), level = dv.getUint16(d + 4, true), opacity = u8[d + 12];
        const [name] = str(d + 16); layers.push({ flags, type: ltype, level, opacity, name });
      } else if (type === 0x2005) {   // cel
        const li = dv.getUint16(d, true), x = dv.getInt16(d + 2, true), y = dv.getInt16(d + 4, true), op = u8[d + 6], ct = dv.getUint16(d + 7, true);
        const q = d + 16;
        if (ct === 1) cels.push({ li, link: dv.getUint16(q, true) });
        else if (ct === 0 || ct === 2) { const w = dv.getUint16(q, true), h = dv.getUint16(q + 2, true); cels.push({ li, x, y, op, w, h, ct, data: u8.slice(q + 4, end) }); }
      } else if (type === 0x2019) {   // palette
        const first = dv.getUint32(d + 4, true), last = dv.getUint32(d + 8, true); let q = d + 20;
        if (last >= 256) { const np = new Uint8Array((last + 1) * 4); np.set(pal); pal = np; }
        for (let i = first; i <= last; i++) { const fl = dv.getUint16(q, true); pal.set(u8.subarray(q + 2, q + 6), i * 4); q += 6; if (fl & 1) q = str(q)[1]; }
      } else if (type === 0x0004) {   // old palette (older files)
        let q = d + 2, idx = 0; const packets = dv.getUint16(d, true);
        for (let k = 0; k < packets; k++) { idx += u8[q]; let n = u8[q + 1] || 256; q += 2; for (let i = 0; i < n; i++, idx++) { pal[idx * 4] = u8[q]; pal[idx * 4 + 1] = u8[q + 1]; pal[idx * 4 + 2] = u8[q + 2]; pal[idx * 4 + 3] = 255; q += 3; } }
      } else if (type === 0x2018) {   // tags
        const n = dv.getUint16(d, true); let q = d + 10;
        for (let k = 0; k < n; k++) { const from = dv.getUint16(q, true), to = dv.getUint16(q + 2, true); const [name, nq] = str(q + 17); tags.push({ from, to, name }); q = nq; }
      }
      p = end;
    }
    frames.push(cels); off += fsize;
  }
  // effective visibility through groups
  const vis = [], stack = [];
  layers.forEach((L, i) => { stack.length = L.level; const parentVis = stack.every(Boolean); vis[i] = parentVis && !!(L.flags & 1); stack[L.level] = vis[i]; });
  const bpp = depth / 8;
  async function celRGBA(cel) {
    const px = cel.ct === 2 ? await inflate(cel.data) : cel.data; const n = cel.w * cel.h, out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      if (bpp === 4) { out[i * 4] = px[i * 4]; out[i * 4 + 1] = px[i * 4 + 1]; out[i * 4 + 2] = px[i * 4 + 2]; out[i * 4 + 3] = px[i * 4 + 3]; }
      else if (bpp === 2) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = px[i * 2]; out[i * 4 + 3] = px[i * 2 + 1]; }
      else { const k = px[i]; if (k === transIdx && !(layers[cel.li] && layers[cel.li].flags & 8)) continue; out.set(pal.subarray(k * 4, k * 4 + 4), i * 4); }
    }
    return out;
  }
  async function frameLayers(fi) {
    const out = [];
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li]; if (L.type !== 0 || !vis[li]) continue;
      let cel = frames[fi].find(c => c.li === li); if (cel && cel.link != null) cel = frames[cel.link] && frames[cel.link].find(c => c.li === li);
      if (!cel || !cel.data) continue;
      const src = await celRGBA(cel), rgba = new Uint8ClampedArray(W * H * 4), a = (layerOpacity ? L.opacity / 255 : 1) * (cel.op / 255);
      for (let y = 0; y < cel.h; y++) { const ty = y + cel.y; if (ty < 0 || ty >= H) continue; for (let x = 0; x < cel.w; x++) { const tx = x + cel.x; if (tx < 0 || tx >= W) continue; const s = (y * cel.w + x) * 4, t = (ty * W + tx) * 4; if (!src[s + 3]) continue; rgba[t] = src[s]; rgba[t + 1] = src[s + 1]; rgba[t + 2] = src[s + 2]; rgba[t + 3] = Math.round(src[s + 3] * a); } }
      out.push({ name: L.name || `layer ${li + 1}`, rgba });
    }
    return out;
  }
  return { w: W, h: H, frames: nFrames, tags, frameLayers };
}

/* ---------------- PSD ---------------- */
function unpackBits(src, p, n, out, o) {   // PackBits, as used by Photoshop's RLE
  let i = 0; while (i < n) { const h = src[p++]; if (h < 128) { for (let k = 0; k <= h && i < n; k++) out[o + i++] = src[p++]; } else if (h > 128) { const v = src[p++]; for (let k = 0; k < 257 - h && i < n; k++) out[o + i++] = v; } }
  return p;
}
async function readChannel(u8, dv, p, w, h, len, bps = 1) {
  const comp = dv.getUint16(p), rb = w * bps, raw = new Uint8Array(rb * h); let q = p + 2;
  if (comp === 0) raw.set(u8.subarray(q, q + rb * h));
  else if (comp === 1) { const counts = []; for (let y = 0; y < h; y++) { counts.push(dv.getUint16(q)); q += 2; } for (let y = 0; y < h; y++) { unpackBits(u8, q, rb, raw, y * rb); q += counts[y]; } }
  else if (comp === 2 || comp === 3) {
    const z = await inflate(u8.slice(q, p + len)); raw.set(z.subarray(0, rb * h));
    if (comp === 3) for (let y = 0; y < h; y++) { if (bps === 1) for (let x = 1; x < w; x++) raw[y * rb + x] = (raw[y * rb + x] + raw[y * rb + x - 1]) & 255; else { let prev = 0; for (let x = 0; x < w; x++) { const o = y * rb + x * 2, v = (((raw[o] << 8) | raw[o + 1]) + prev) & 0xFFFF; raw[o] = v >> 8; raw[o + 1] = v & 255; prev = v; } } }
  }
  if (bps === 1) return raw;
  const out = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) out[i] = raw[i * 2]; return out;   // 16-bit: keep the high byte
}
async function parsePsd(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (dv.getUint32(0) !== 0x38425053) throw new Error('That is not a Photoshop (.psd) file.');
  if (dv.getUint16(4) !== 1) throw new Error('Large-document (.psb) files are not supported. Save as a regular .psd.');
  const nch = dv.getUint16(12), H = dv.getUint32(14), W = dv.getUint32(18), depth = dv.getUint16(22), mode = dv.getUint16(24);
  if (depth !== 8 && depth !== 16) throw new Error(`This PSD uses ${depth}-bit colour. Save it as 8 or 16 bits per channel.`);
  if (mode !== 3 && mode !== 1) throw new Error('This PSD is not in RGB or grayscale mode. Convert it to RGB and save again.');
  const bps = depth / 8;
  let p = 26; p += 4 + dv.getUint32(p); p += 4 + dv.getUint32(p);   // colour mode data, image resources
  const lmLen = dv.getUint32(p), lmEnd = p + 4 + lmLen; p += 4;
  const out = [];
  if (lmLen > 0) {
    const liLen = dv.getUint32(p); p += 4;
    const layerInfo = async p => {
      let count = Math.abs(dv.getInt16(p)); p += 2; const recs = [];
      for (let i = 0; i < count; i++) {
        const top = dv.getInt32(p), left = dv.getInt32(p + 4), bottom = dv.getInt32(p + 8), right = dv.getInt32(p + 12), nc = dv.getUint16(p + 16); p += 18;
        const chans = []; for (let c = 0; c < nc; c++) { chans.push({ id: dv.getInt16(p), len: dv.getUint32(p + 2) }); p += 6; }
        const opacity = u8[p + 8], flags = u8[p + 10], extraLen = dv.getUint32(p + 12); p += 16; const exEnd = p + extraLen;
        const maskLen = dv.getUint32(p); p += 4 + maskLen; const brLen = dv.getUint32(p); p += 4 + brLen;
        const nlen = u8[p]; let name = new TextDecoder('latin1').decode(u8.subarray(p + 1, p + 1 + nlen)); p += Math.ceil((nlen + 1) / 4) * 4;
        let section = 0;
        while (p + 12 <= exEnd) {
          const sig = dv.getUint32(p), key = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]), len = dv.getUint32(p + 8), d = p + 12;
          if (sig !== 0x3842494D && sig !== 0x38423634) break;
          if (key === 'luni') { const n = dv.getUint32(d); let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(dv.getUint16(d + 4 + k * 2)); name = s.replace(/\0+$/, ''); }
          if (key === 'lsct' || key === 'lsdk') section = dv.getUint32(d);
          // the next block starts right after this one, give or take the padding different apps add
          let nx = -1; for (const pad of [0, 1, 2, 3]) { const q = d + len + pad; if (q + 4 <= exEnd && (dv.getUint32(q) === 0x3842494D || dv.getUint32(q) === 0x38423634)) { nx = q; break; } }
          if (nx < 0) break; p = nx;
        }
        p = exEnd;
        recs.push({ top, left, w: right - left, h: bottom - top, chans, opacity, hidden: !!(flags & 2), name, section });
      }
      // channel image data follows the records, layer by layer
      for (const r of recs) { r.data = {}; for (const c of r.chans) { if (r.w > 0 && r.h > 0 && c.id >= -1) r.data[c.id] = await readChannel(u8, dv, p, r.w, r.h, c.len, bps); p += c.len; } }
      // groups: walk top-down so a hidden folder hides what is inside it
      const visStack = [true];
      for (let i = recs.length - 1; i >= 0; i--) {
        const r = recs[i];
        if (r.section === 1 || r.section === 2) { visStack.push(visStack[visStack.length - 1] && !r.hidden); continue; }
        if (r.section === 3) { if (visStack.length > 1) visStack.pop(); continue; }
        r.visible = visStack[visStack.length - 1] && !r.hidden;
      }
      for (const r of recs) {
        if (!r.visible || r.section || r.w <= 0 || r.h <= 0 || !r.data[0]) continue;
        const gray = mode === 1, rgba = new Uint8ClampedArray(W * H * 4), R = r.data[0], G = gray ? R : r.data[1] || R, B = gray ? R : r.data[2] || R, A = r.data[-1], op = r.opacity / 255; let any = false;
        for (let y = 0; y < r.h; y++) { const ty = y + r.top; if (ty < 0 || ty >= H) continue; for (let x = 0; x < r.w; x++) { const tx = x + r.left; if (tx < 0 || tx >= W) continue; const s = y * r.w + x, a = A ? A[s] : 255; if (!a) continue; const t = (ty * W + tx) * 4; rgba[t] = R[s]; rgba[t + 1] = G[s]; rgba[t + 2] = B[s]; rgba[t + 3] = Math.round(a * op); any = true; } }
        if (any) out.push({ name: r.name || `layer ${out.length + 1}`, rgba });
      }
    };
    if (liLen > 0) await layerInfo(p);
    else if (bps === 2) {   // 16-bit files keep their layers in an 'Lr16' block after the global mask info
      let q = p + liLen; q += 4 + dv.getUint32(q);
      while (q + 12 <= lmEnd) {
        const sig = dv.getUint32(q), key = String.fromCharCode(u8[q + 4], u8[q + 5], u8[q + 6], u8[q + 7]), len = dv.getUint32(q + 8);
        if (sig !== 0x3842494D && sig !== 0x38423634) break;
        if (key === 'Lr16') { await layerInfo(q + 12); break; }
        let nx = -1; for (const pad of [0, 1, 2, 3]) { const t = q + 12 + len + pad; if (t + 4 <= lmEnd && (dv.getUint32(t) === 0x3842494D || dv.getUint32(t) === 0x38423634)) { nx = t; break; } }
        if (nx < 0) break; q = nx;
      }
    }
  }
  if (!out.length) {   // a flattened file: use the merged image
    p = lmEnd; const comp = dv.getUint16(p); p += 2; const n = W * H, ch = [], rb = W * bps, hi = o => { if (bps === 1) return o; const r = new Uint8Array(n); for (let i = 0; i < n; i++) r[i] = o[i * 2]; return r; };
    if (comp === 1) { const counts = []; for (let i = 0; i < nch * H; i++) { counts.push(dv.getUint16(p)); p += 2; } for (let c = 0; c < nch; c++) { const o = new Uint8Array(rb * H); for (let y = 0; y < H; y++) { unpackBits(u8, p, rb, o, y * rb); p += counts[c * H + y]; } ch.push(hi(o)); } }
    else if (comp === 0) for (let c = 0; c < nch; c++) { ch.push(hi(u8.slice(p, p + rb * H))); p += rb * H; }
    else throw new Error('This PSD uses a compression this tool cannot read. Save it with layers.');
    const gray = mode === 1, A = gray ? ch[1] : ch[3];
    const rgba = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { rgba[i * 4] = ch[0][i]; rgba[i * 4 + 1] = (gray ? ch[0] : ch[1])[i]; rgba[i * 4 + 2] = (gray ? ch[0] : ch[2])[i]; rgba[i * 4 + 3] = A ? A[i] : 255; }
    out.push({ name: 'image', rgba });
  }
  return { w: W, h: H, layers: out };
}

/* ---------------- into the app ---------------- */
/* order the layers for the rig: the body (biggest, or named body/base) first, the rest in stacking order */
const helperLayer = n => /\b(guides?|reference)\b|not imported/i.test(n);
function orderLayers(list) {
  const count = L => { let n = 0; for (let i = 3; i < L.rgba.length; i += 4) if (L.rgba[i] > 127) n++; return n; };
  list = list.filter(L => !helperLayer(L.name)); list.forEach(L => L.n = count(L));
  // a cut-out parts file (layers named after bones, or tagged "[part Head]"): keep the artist's stacking order
  const tagged = typeof partRoleFromName === 'function' ? list.filter(L => partRoleFromName(L.name)).length : 0;
  if (tagged >= Math.min(3, list.length) && tagged > 0) { const out = list.filter(L => L.n > 0); out.parts = true; return out; }
  const named = list.findIndex(L => /^(body|base|character|char|sprite|main)\b/i.test(L.name.trim()));
  let bi = named >= 0 ? named : list.reduce((b, L, i) => L.n > list[b].n ? i : b, 0);
  return [list[bi], ...list.filter((_, i) => i !== bi)].filter(L => L.n > 0);
}
const cleanName = (n, ext) => `${n.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'layer'}.${ext}`;
/* read a layered file: returns { imgs, names, views? } ready for the sprite loader */
async function importLayered(file) {
  const buf = await file.arrayBuffer();
  if (/\.psd$/i.test(file.name)) {
    const r = await parsePsd(buf); const L = orderLayers(r.layers);
    if (!L.length) throw new Error('No visible layers with pixels in that PSD.');
    return { imgs: L.map(l => layerCanvas(r.w, r.h, l.rgba)), names: L.map(l => cleanName(l.name, 'png')), parts: !!L.parts, w: r.w, h: r.h, note: `${L.length} ${L.parts ? 'parts' : 'layer' + (L.length > 1 ? 's' : '')} from the PSD` };
  }
  const a = await parseAseprite(buf);
  const pack = async fi => { const L = orderLayers(await a.frameLayers(fi)); return { imgs: L.map(l => layerCanvas(a.w, a.h, l.rgba)), names: L.map(l => cleanName(l.name, 'png')), parts: !!L.parts }; };
  const first = await pack(0); if (!first.imgs.length) throw new Error('No visible layers with pixels on the first frame of that Aseprite file.');
  first.w = a.w; first.h = a.h;
  const views = {};
  for (const t of a.tags) { const v = viewFromTag(t.name); if (v && !views[v]) views[v] = await pack(t.from); }
  return { ...first, views: Object.keys(views).length ? views : null, note: `${first.imgs.length} ${first.parts ? 'parts' : 'layer' + (first.imgs.length > 1 ? 's' : '')} from Aseprite${a.frames > 1 ? ', first frame' : ''}` };
}
function viewFromTag(n) {
  n = n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (/^(side|right|profile|east)$/.test(n)) return 'side';
  if (/^(front|down|south|forward)$/.test(n)) return 'front';
  if (/^(back|up|north|rear)$/.test(n)) return 'back';
  if (/^(front 3 4|front three quarter|3 4 front|down right|southeast|se|fq)$/.test(n)) return 'fq';
  if (/^(back 3 4|back three quarter|3 4 back|up right|northeast|ne|bq)$/.test(n)) return 'bq';
  return null;
}
