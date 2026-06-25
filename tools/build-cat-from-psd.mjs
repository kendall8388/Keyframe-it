// Extracts Cat_Fullbody (PSD) and rebuilds public/cat.json. The artist positioned every part
// (incl. the overlapping face-expression variants) in place on the cat, so we pull EXACT world
// positions from the PSD. Variant sets (eyes/mouth/ears) are composited into a shared "union"
// canvas so swapping between them never drifts. Pure Node (ag-psd useImageData + zlib PNG).
//   node tools/build-cat-from-psd.mjs
import fs from 'node:fs'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const agpsd = require('ag-psd')

// ---- read PSD (raw RGBA per layer; minimal canvas shim) ----
const ctx = { createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), drawImage() {} }
agpsd.initializeCanvas((w, h) => ({ width: w, height: h, getContext: () => ctx }))
const buf = fs.readFileSync(new URL('../Cat_Fullbody', import.meta.url))
const psd = agpsd.readPsd(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { useImageData: true, skipThumbnail: true, skipCompositeImageData: true })
const layers = {}
for (const l of psd.children) if (l.imageData && !layers[l.name]) layers[l.name] = { w: l.right - l.left, h: l.bottom - l.top, left: l.left, top: l.top, data: l.imageData.data }
const lay = (n) => { const l = layers[n]; if (!l) throw new Error('missing PSD layer: ' + n); return l }

// ---- pure-JS PNG encoder ----
function crc32(b) { let c = ~0; for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
function chunk(t, d) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(body)); return Buffer.concat([l, body, c]) }
function pngUrl(w, h, data) {
  const src = Buffer.from(data.buffer, data.byteOffset, data.length)
  const raw = Buffer.alloc(h * (w * 4 + 1))
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; src.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4) }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6
  return 'data:image/png;base64,' + Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}
const ORIGIN = [lay('Torso').left + lay('Torso').w / 2, lay('Torso').top + lay('Torso').h / 2] // Torso centre → world origin
const r2 = (n) => +n.toFixed(2)
// unique image id per layer NAME (handles slug collisions like "open mouth" vs "open_mouth")
const nameToId = {}, usedIds = new Set()
const mkId = (name) => { let base = 'img_' + name.replace(/[^a-z0-9]+/gi, '_').toLowerCase(), id = base, i = 2; while (usedIds.has(id)) id = base + '_' + i++; usedIds.add(id); return (nameToId[name] = id) }

const images = [] // doc.images
const worldOf = {} // imageName -> [cx,cy] world centre of its slot anchor
// register a single layer as an image at its own PSD position
function single(name) {
  const l = lay(name)
  images.push({ id: mkId(name), name, src: pngUrl(l.w, l.h, l.data), width: l.w, height: l.h })
  worldOf[name] = [l.left + l.w / 2 - ORIGIN[0], l.top + l.h / 2 - ORIGIN[1]]
}
// register a set of variants composited into ONE shared union canvas (so swaps don't drift)
function group(names) {
  const ls = names.map(lay)
  const left = Math.min(...ls.map((l) => l.left)), top = Math.min(...ls.map((l) => l.top))
  const W = Math.max(...ls.map((l) => l.left + l.w)) - left, H = Math.max(...ls.map((l) => l.top + l.h)) - top
  const world = [left + W / 2 - ORIGIN[0], top + H / 2 - ORIGIN[1]]
  for (const name of names) {
    const l = lay(name), buf = new Uint8ClampedArray(W * H * 4), dx = l.left - left, dy = l.top - top
    for (let y = 0; y < l.h; y++) buf.set(l.data.subarray(y * l.w * 4, (y + 1) * l.w * 4), ((y + dy) * W + dx) * 4)
    images.push({ id: mkId(name), name, src: pngUrl(W, H, buf), width: W, height: H })
    worldOf[name] = world // every variant shares the union centre
  }
}
// like group() but TOP-aligns variants to `ref`'s top edge + centre-x (mouths hang from a
// common upper-lip point, so a frown/grin/open don't jump up & down when they swap)
function groupTop(names, ref) {
  const ls = names.map(lay)
  const W = Math.max(...ls.map((l) => l.w)), H = Math.max(...ls.map((l) => l.h))
  const r = lay(ref), topY = r.top, cx = r.left + r.w / 2
  const world = [cx - ORIGIN[0], topY + H / 2 - ORIGIN[1]]
  for (const name of names) {
    const l = lay(name), buf = new Uint8ClampedArray(W * H * 4), dx = Math.round((W - l.w) / 2)
    for (let y = 0; y < l.h; y++) buf.set(l.data.subarray(y * l.w * 4, (y + 1) * l.w * 4), (y * W + dx) * 4)
    images.push({ id: mkId(name), name, src: pngUrl(W, H, buf), width: W, height: H })
    worldOf[name] = world
  }
}
const BODY = ['right_hand', 'right_shoulder', 'left_hand', 'left_shoulder', 'tail', 'right_foot', 'right_thigh', 'left_foot', 'left_thigh', 'Torso']
BODY.forEach(single)
;['Blank head no ears', 'Nose and whiskers', 'nose', 'Left_cheek_puff', 'right_cheek_puff'].forEach(single)
const EYES = ['eyes_centered', 'eyes_up', 'eyes_downward', 'eyes_left', 'eyes_right', 'eyes_wide', 'eyes_angry', 'annoyed_eyes', 'Eyes_closed', 'excited_eyes']
const MOUTHS = ['smile_mouth', 'open_mouth', 'wide_mouth', 'sag_mouth', 'neutral_mouth', 'sad_frown',
  'Ah mouth', 'Ee mouth', 'Oo mouth', 'open mouth', 'smile teeth'] // + lip-sync phonemes
const EARL = ['left_ear', 'left_ear_wiggle', 'left_sad_ear']
const EARR = ['right_ear', 'right_ear_wiggle', 'right_sad_ear']
// mouths use group() (exact PSD positions) — the artist placed each one on the face; the old
// top-align pushed the tall new mouths (grin/yawn) too low.
group(EYES); group(MOUTHS); group(EARL); group(EARR)
const imgId = (n) => nameToId[n]
const W = (n) => worldOf[n]

// ---- rig (directional skeleton — joints approximate; part positions exact from PSD) ----
const headW = W('Blank head no ears')
const J = {
  root: [0, 0], hips: [0, 235], belly: [0, 120], torso: [0, 30], head: [headW[0], headW[1] + 240],
  // ear bones at each ear's base (below its centre), pointing up — rotate for wiggle/droop
  earBoneL: [W('left_ear')[0], W('left_ear')[1] + 120], earBoneR: [W('right_ear')[0], W('right_ear')[1] + 120],
  // joints re-derived from the art (anatomical pivots): shoulders raised to the top of the upper-arm
  // art (were ~90px too low, down in the chest); elbows at the upper-arm bottom; hips out under the
  // thigh art; tail base/mid along the tail. (Slot offsets recompute so the artwork doesn't move.)
  // arm joints lie ON the arm art: shoulder on the upper-arm piece, elbow on the forearm piece (so
  // the bones are visible on the arms, not tucked against the torso). The forearm is a skinned mesh
  // that bends across the elbow (buildArmMesh), so there's no rigid-rotation "sliver".
  shoulderR: [-250, -200], handR: [-322, 22], shoulderL: [245, -200], handL: [317, 22],
  thighR: [-135, 245], footR: [-195, 430], thighL: [118, 245], footL: [130, 430],
  tail1: [-215, 262], tail2: [-368, 298],
  iris: [0, 0], // leaf bone at body centre — carries the iris clip circle (scale it to grow/shrink)
}
const P = { hips: 'root', belly: 'root', torso: 'hips', head: 'torso', earBoneL: 'head', earBoneR: 'head', shoulderR: 'torso', handR: 'shoulderR', shoulderL: 'torso', handL: 'shoulderL', thighR: 'hips', footR: 'thighR', thighL: 'hips', footL: 'thighL', tail1: 'hips', tail2: 'tail1', iris: 'root' }
const CHILD = { hips: 'torso', torso: 'head', shoulderR: 'handR', shoulderL: 'handL', thighR: 'footR', thighL: 'footL', tail1: 'tail2' }
const IDS = ['root', 'hips', 'belly', 'torso', 'head', 'earBoneL', 'earBoneR', 'shoulderR', 'handR', 'shoulderL', 'handL', 'thighR', 'footR', 'thighL', 'footL', 'tail1', 'tail2', 'iris']
const R2D = 180 / Math.PI, D2R = Math.PI / 180
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * R2D
const rot = (v, d) => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [c * v[0] - s * v[1], s * v[0] + c * v[1]] }
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const DIR = { earBoneL: -90, earBoneR: -90 } // ear bones point straight up
const dirOf = (id) => (id in DIR ? DIR[id] : (DIR[id] = id === 'root' ? 0 : CHILD[id] ? ang(J[id], J[CHILD[id]]) : dirOf(P[id])))
IDS.forEach(dirOf)
const bones = IDS.map((id) => {
  const p = P[id] ?? null, dP = p ? dirOf(p) : 0
  const delta = p ? [J[id][0] - J[p][0], J[id][1] - J[p][1]] : [0, 0]
  const lp = rot(delta, -dP)
  const len = id === 'root' || id === 'belly' ? 0 : CHILD[id] ? dist(J[id], J[CHILD[id]]) : 110
  return { id, name: id, parentId: p, length: r2(len), setup: { x: r2(lp[0]), y: r2(lp[1]), rotation: r2(dirOf(id) - dP), scaleX: 1, scaleY: 1 } }
})

// PARTS: { name(slot), img(default layer), bone, world, order, hidden?, skin? }
const PARTS = [
  { name: 'tail', img: 'tail', bone: 'tail1', order: 1, skin: { NX: 4, NY: 3, bones: ['tail1', 'tail2'] } },
  { name: 'right_foot', img: 'right_foot', bone: 'footR', order: 2 },
  { name: 'right_thigh', img: 'right_thigh', bone: 'thighR', order: 3 },
  { name: 'left_foot', img: 'left_foot', bone: 'footL', order: 4 },
  { name: 'left_thigh', img: 'left_thigh', bone: 'thighL', order: 5 },
  { name: 'Torso', img: 'Torso', bone: 'torso', order: 6, skin: { NX: 4, NY: 5, bones: ['torso', 'belly', 'hips'] } },
  { name: 'head', img: 'Blank head no ears', bone: 'head', order: 7 },
  { name: 'ear_L', img: 'left_ear', bone: 'earBoneL', order: 8 },
  { name: 'ear_R', img: 'right_ear', bone: 'earBoneR', order: 9 },
  { name: 'muzzle', img: 'Nose and whiskers', bone: 'head', order: 9.4 },
  { name: 'cheek_L', img: 'Left_cheek_puff', bone: 'head', order: 9.5, hidden: true },
  { name: 'cheek_R', img: 'right_cheek_puff', bone: 'head', order: 9.6, hidden: true },
  { name: 'nose', img: 'nose', bone: 'head', order: 9.7 },
  { name: 'eyes', img: 'eyes_centered', bone: 'head', order: 10 },
  { name: 'mouth', img: 'smile_mouth', bone: 'head', order: 11 },
  // hands BEHIND their shoulders; whole arm above the head (wave reads in front of the face).
  // the forearm is a SKINNED mesh across the elbow (upper rows → upper-arm bone, lower → hand bone)
  // so it bends smoothly without a sliver — see buildArmMesh.
  { name: 'right_hand', img: 'right_hand', bone: 'handR', order: 12, arm: { NX: 3, NY: 9, upper: 'shoulderR', lower: 'handR', split: 0.34, band: 0.22 } },
  { name: 'right_shoulder', img: 'right_shoulder', bone: 'shoulderR', order: 13 },
  { name: 'left_hand', img: 'left_hand', bone: 'handL', order: 14, arm: { NX: 3, NY: 9, upper: 'shoulderL', lower: 'handL', split: 0.34, band: 0.22 } },
  { name: 'left_shoulder', img: 'left_shoulder', bone: 'shoulderL', order: 15 },
]
const uid = () => 'sl' + Math.random().toString(36).slice(2, 9)
const slotIds = {}
function buildSkinnedMesh(p) {
  const im = images.find((i) => i.id === imgId(p.img)), Wd = im.width, H = im.height, { NX, NY } = p.skin, off = W(p.img)
  const verts = [], uvs = []
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { verts.push({ x: r2(-Wd / 2 + Wd * (i / (NX - 1))), y: r2(-H / 2 + H * (j / (NY - 1))) }); uvs.push({ u: i / (NX - 1), v: j / (NY - 1) }) }
  const tris = []
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i; tris.push(a, a + 1, a + NX + 1, a, a + NX + 1, a + NX) }
  const weights = verts.map((v) => {
    const vW = [off[0] + v.x, off[1] + v.y]
    const cand = p.skin.bones.map((bid) => ({ bid, r: 1 / Math.max(8, dist(vW, J[bid])) ** 2 })).sort((a, b) => b.r - a.r).slice(0, 2)
    const sum = cand.reduce((a, w) => a + w.r, 0)
    return cand.map(({ bid, r }) => { const b = rot([vW[0] - J[bid][0], vW[1] - J[bid][1]], -dirOf(bid)); return { boneId: bid, weight: r / sum, bindX: r2(b[0]), bindY: r2(b[1]) } })
  })
  return { vertices: verts, uvs, triangles: tris, cols: NX - 1, rows: NY - 1, weights }
}
// Skin an ARM part (forearm) across the elbow: top rows (the overlap region that hides behind the
// upper arm) follow the UPPER-arm bone; bottom rows (forearm + paw) follow the HAND bone; a smooth
// gradient between. This lets the arm bend at the elbow without the rigid forearm's top corner
// swinging out as a "sliver" — and frees the elbow joint to sit at the natural visual bend.
function buildArmMesh(p) {
  const im = images.find((i) => i.id === imgId(p.img)), Wd = im.width, H = im.height, { NX, NY, upper, lower, split, band } = p.arm, off = W(p.img)
  const verts = [], uvs = []
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { verts.push({ x: r2(-Wd / 2 + Wd * (i / (NX - 1))), y: r2(-H / 2 + H * (j / (NY - 1))) }); uvs.push({ u: i / (NX - 1), v: j / (NY - 1) }) }
  const tris = []
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i; tris.push(a, a + 1, a + NX + 1, a, a + NX + 1, a + NX) }
  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
  const bindFor = (bid, vW) => { const b = rot([vW[0] - J[bid][0], vW[1] - J[bid][1]], -dirOf(bid)); return { boneId: bid, bindX: r2(b[0]), bindY: r2(b[1]) } }
  const weights = verts.map((v, idx) => {
    const row = Math.floor(idx / NX) / (NY - 1)              // 0 = top (elbow/overlap) .. 1 = bottom (paw)
    const wl = smooth((row - (split - band)) / (2 * band))    // 0 = all upper-arm .. 1 = all hand
    const vW = [off[0] + v.x, off[1] + v.y]
    const out = []
    if (wl < 0.999) out.push({ ...bindFor(upper, vW), weight: r2(1 - wl) })
    if (wl > 0.001) out.push({ ...bindFor(lower, vW), weight: r2(wl) })
    return out
  })
  return { vertices: verts, uvs, triangles: tris, cols: NX - 1, rows: NY - 1, weights }
}
const slots = PARTS.map((p) => {
  const off = W(p.img), d = dirOf(p.bone), xy = rot([off[0] - J[p.bone][0], off[1] - J[p.bone][1]], -d)
  const id = uid(); slotIds[p.name] = id
  const slot = { id, name: p.name, boneId: p.bone, imageId: imgId(p.img), offset: { x: r2(xy[0]), y: r2(xy[1]), rotation: r2(-d), scaleX: 1, scaleY: 1 }, order: p.order }
  if (p.hidden) slot.hidden = true
  if (p.skin) slot.mesh = buildSkinnedMesh(p)
  else if (p.arm) slot.mesh = buildArmMesh(p)
  return slot
})

// ---- iris CLIP: a circle on the `iris` bone, order 0 so it masks the WHOLE cat (endSlotId null).
// At setup scale (1) the circle is huge → covers everything (no visible clip); the `peek` animation
// scales the bone down→up for an iris-in reveal. (Demonstrates clipping driven by a bone transform.)
const irisR = 1000 // cat's max extent from centre is ~872px, so scale 1 just covers it (no clip in
//                    other clips) while the peek reveal stays visible across almost the whole grow
const irisPts = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2; return { x: Math.round(Math.cos(a) * irisR), y: Math.round(Math.sin(a) * irisR) } })
const irisSlotId = uid(); slotIds.iris = irisSlotId
slots.push({ id: irisSlotId, name: 'iris', boneId: 'iris', imageId: null, offset: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, order: 0, clip: { points: irisPts, endSlotId: null, inverse: false } })

// ---- expression skins (swap eyes/mouth/ears to presets) ----
const skin = (name, atts) => ({ id: 'skin_' + name.toLowerCase().replace(/\W+/g, '_'), name, attachments: atts })
const skins = [
  skin('Happy', { [slotIds.eyes]: imgId('excited_eyes'), [slotIds.mouth]: imgId('smile_mouth') }),
  skin('Surprised', { [slotIds.eyes]: imgId('eyes_wide'), [slotIds.mouth]: imgId('open_mouth'), [slotIds.muzzle]: null }),
  skin('Angry', { [slotIds.eyes]: imgId('eyes_angry'), [slotIds.mouth]: imgId('sad_frown') }),
  skin('Annoyed', { [slotIds.eyes]: imgId('annoyed_eyes'), [slotIds.mouth]: imgId('sag_mouth') }),
  skin('Sleepy', { [slotIds.eyes]: imgId('Eyes_closed'), [slotIds.mouth]: imgId('neutral_mouth') }),
  skin('Big grin', { [slotIds.mouth]: imgId('wide_mouth'), [slotIds.muzzle]: null }),
  skin('Look up', { [slotIds.eyes]: imgId('eyes_up') }),
  skin('Look down', { [slotIds.eyes]: imgId('eyes_downward') }),
  skin('Look left', { [slotIds.eyes]: imgId('eyes_left') }),
  skin('Look right', { [slotIds.eyes]: imgId('eyes_right') }),
  skin('Ears wiggle', { [slotIds.ear_L]: imgId('left_ear_wiggle'), [slotIds.ear_R]: imgId('right_ear_wiggle') }),
  skin('Ears sad', { [slotIds.ear_L]: imgId('left_sad_ear'), [slotIds.ear_R]: imgId('right_sad_ear') }),
]

// ---- animations ----
const S = Object.fromEntries(bones.map((b) => [b.id, b.setup]))
const osc = (id, dur, chan, amp, phaseDeg = 0, cycles = 1, mid = null) => { const N = 8 * cycles; return { boneId: id, keys: Array.from({ length: N + 1 }, (_, k) => ({ time: r2((k / N) * dur), value: { ...S[id], [chan]: r2((mid ?? S[id][chan]) + amp * Math.cos((k / N) * cycles * 2 * Math.PI + phaseDeg * D2R)) }, easing: 'linear' })) } }
const key = (id, times, frames) => ({ boneId: id, keys: times.map((t, i) => ({ time: t, value: { ...S[id], ...frames[i] }, easing: 'easeInOut' })) })
const att = (slotId, keys) => ({ [slotId]: { slotId, keys } })

const DI = 11, CY = 3
const idle = { id: 'idle-anim', name: 'idle', duration: DI, tracks: {
  torso: osc('torso', DI, 'scaleX', 0.02, 0, CY, 1.02), belly: osc('belly', DI, 'y', 9, 60, CY, S.belly.y),
  head: key('head', [0, 2.8, 4.6, 5.2, 7.0, 8.9, 9.8, DI], [{}, { rotation: S.head.rotation + 5 }, {}, { rotation: S.head.rotation - 5 }, {}, { rotation: S.head.rotation - 3 }, { rotation: S.head.rotation - 4 }, {}]),
  // ears: a quick twitch (~4.8s) then a gentle outward droop during the sleepy beat — smooth bone rotation
  earBoneL: key('earBoneL', [0, 4.7, 4.9, 5.1, 8.9, 9.5, 10.3, 10.9, DI], [{}, {}, { rotation: S.earBoneL.rotation + 11 }, {}, {}, { rotation: S.earBoneL.rotation + 17 }, { rotation: S.earBoneL.rotation + 17 }, {}, {}]),
  earBoneR: key('earBoneR', [0, 4.7, 4.9, 5.1, 8.9, 9.5, 10.3, 10.9, DI], [{}, {}, { rotation: S.earBoneR.rotation - 11 }, {}, {}, { rotation: S.earBoneR.rotation - 17 }, { rotation: S.earBoneR.rotation - 17 }, {}, {}]),
  shoulderR: osc('shoulderR', DI, 'rotation', 2, 0, CY), shoulderL: osc('shoulderL', DI, 'rotation', 2, 180, CY),
  handR: osc('handR', DI, 'rotation', 3, 50, CY), handL: osc('handL', DI, 'rotation', 3, 230, CY),
  tail1: osc('tail1', DI, 'rotation', 8, 0, CY), tail2: osc('tail2', DI, 'rotation', 14, 60, CY),
}, attachmentTracks: {
  ...att(slotIds.eyes, [
    { time: 0.7, imageId: imgId('Eyes_closed'), fade: 0.05 }, { time: 0.84, imageId: imgId('eyes_centered'), fade: 0.05 },   // blink
    { time: 1.9, imageId: imgId('Eyes_closed'), fade: 0.05 }, { time: 2.04, imageId: imgId('eyes_centered'), fade: 0.05 },   // blink
    { time: 3.0, imageId: imgId('eyes_right'), fade: 0.18 },
    { time: 3.9, imageId: imgId('Eyes_closed'), fade: 0.05 }, { time: 4.04, imageId: imgId('eyes_right'), fade: 0.05 },      // blink mid-glance
    { time: 4.6, imageId: imgId('eyes_centered'), fade: 0.18 },
    { time: 5.4, imageId: imgId('eyes_left'), fade: 0.18 },
    { time: 6.4, imageId: imgId('Eyes_closed'), fade: 0.05 }, { time: 6.54, imageId: imgId('eyes_left'), fade: 0.05 },       // blink mid-glance
    { time: 7.0, imageId: imgId('eyes_centered'), fade: 0.18 },
    { time: 7.6, imageId: imgId('eyes_up'), fade: 0.18 }, { time: 8.4, imageId: imgId('eyes_centered'), fade: 0.18 },
    { time: 8.8, imageId: imgId('Eyes_closed'), fade: 0.05 }, { time: 8.94, imageId: imgId('eyes_centered'), fade: 0.05 },   // blink
    { time: 9.2, imageId: imgId('annoyed_eyes'), fade: 0.35 }, { time: 9.7, imageId: imgId('Eyes_closed'), fade: 0.3 }, { time: 10.6, imageId: imgId('eyes_centered'), fade: 0.3 },
  ]),
  // idle holds the toothy "smile teeth" grin the whole loop (one key @0, no swaps) — it sits
  // fine over the whiskered muzzle, so no muzzle hide needed. (talk + skins use the other mouths.)
  ...att(slotIds.mouth, [{ time: 0, imageId: imgId('smile teeth'), fade: 0 }]),
} }

const Tw = [0, 0.4, 0.8, 1.2, 1.6]
const wave = { id: 'wave-anim', name: 'wave', duration: 1.6, tracks: {
  shoulderR: key('shoulderR', Tw, [{}, { rotation: S.shoulderR.rotation + 98 }, { rotation: S.shoulderR.rotation + 98 }, { rotation: S.shoulderR.rotation + 98 }, {}]),
  handR: key('handR', Tw, [{}, { rotation: S.handR.rotation + 44 }, { rotation: S.handR.rotation + 30 }, { rotation: S.handR.rotation + 44 }, {}]),
  head: key('head', Tw, [{}, { rotation: S.head.rotation + 4 }, { rotation: S.head.rotation + 4 }, { rotation: S.head.rotation + 4 }, {}]),
  torso: osc('torso', 1.6, 'scaleX', 0.01, 0, 1, 1.01), tail1: osc('tail1', 1.6, 'rotation', 6, 0),
} }

const Tk = [0, 0.25, 0.5, 0.75, 1.0]
const walk = { id: 'walk-anim', name: 'walk', duration: 1.0, tracks: {
  thighR: key('thighR', Tk, [{}, { rotation: S.thighR.rotation + 40 }, {}, {}, {}]), footR: key('footR', Tk, [{}, { rotation: S.footR.rotation - 18 }, {}, {}, {}]),
  thighL: key('thighL', Tk, [{}, {}, {}, { rotation: S.thighL.rotation - 52 }, {}]), footL: key('footL', Tk, [{}, {}, {}, { rotation: S.footL.rotation + 22 }, {}]),
  shoulderR: osc('shoulderR', 1.0, 'rotation', 9, 0), shoulderL: osc('shoulderL', 1.0, 'rotation', 9, 180),
  torso: osc('torso', 1.0, 'scaleY', 0.02, 0, 2, 0.99), belly: osc('belly', 1.0, 'y', 16, 70, 2, S.belly.y), tail1: osc('tail1', 1.0, 'rotation', 10, 0),
} }

// ---- SCRATCH: right hand held at the belly, scratching (hand oscillates); content face ----
const SCRATCH_SH = -78 // shoulder swings the arm in toward the belly  (tuned via hand world pos)
const SCRATCH_HD = -22 // forearm/hand angle at the belly
const Ds = 2.8, Ts = [0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.45, 2.8]
const scratch = { id: 'scratch-anim', name: 'scratch', duration: Ds, tracks: {
  shoulderR: key('shoulderR', [0, Ds], [{ rotation: S.shoulderR.rotation + SCRATCH_SH }, { rotation: S.shoulderR.rotation + SCRATCH_SH }]),
  handR: { boneId: 'handR', keys: Ts.map((t, i) => ({ time: t, value: { ...S.handR, rotation: S.handR.rotation + SCRATCH_HD + (i % 2 ? 13 : -13) }, easing: 'easeInOut' })) },
  belly: osc('belly', Ds, 'y', 8, 0, 2, S.belly.y),
  torso: osc('torso', Ds, 'scaleX', 0.015, 0, 1, 1.015),
  head: key('head', [0, 0.5, 1.4, 2.3, Ds], [{}, { rotation: S.head.rotation + 3 }, { rotation: S.head.rotation + 4 }, { rotation: S.head.rotation + 3 }, {}]),
  handL: osc('handL', Ds, 'rotation', 2, 0, 1),
  tail1: osc('tail1', Ds, 'rotation', 6, 0, 1),
}, attachmentTracks: {
  ...att(slotIds.eyes, [{ time: 0.4, imageId: imgId('annoyed_eyes'), fade: 0.35 }, { time: 2.45, imageId: imgId('eyes_centered'), fade: 0.35 }]),
} }

// ---- TALK: lip-sync — cycle the phoneme mouths (Ah/Ee/Oo/open) with a little head bob ----
const Dt = 2.6, ph = (n) => imgId(n)
const talk = { id: 'talk-anim', name: 'talk', duration: Dt, tracks: {
  head: key('head', [0, 0.5, 1.1, 1.7, 2.3, Dt], [{}, { rotation: S.head.rotation + 2.5 }, { rotation: S.head.rotation - 2 }, { rotation: S.head.rotation + 2 }, { rotation: S.head.rotation - 1.5 }, {}]),
  torso: osc('torso', Dt, 'scaleX', 0.012, 0, 1, 1.012),
  tail1: osc('tail1', Dt, 'rotation', 5, 0, 1),
}, attachmentTracks: {
  ...att(slotIds.mouth, [
    { time: 0.15, imageId: ph('Ah mouth'), fade: 0.05 }, { time: 0.4, imageId: ph('Ee mouth'), fade: 0.05 },
    { time: 0.65, imageId: ph('Oo mouth'), fade: 0.05 }, { time: 0.9, imageId: ph('Ah mouth'), fade: 0.05 },
    { time: 1.15, imageId: ph('Ee mouth'), fade: 0.05 }, { time: 1.4, imageId: ph('open mouth'), fade: 0.05 },
    { time: 1.65, imageId: ph('Ah mouth'), fade: 0.05 }, { time: 1.9, imageId: ph('Oo mouth'), fade: 0.05 },
    { time: 2.15, imageId: ph('smile teeth'), fade: 0.08 }, { time: 2.45, imageId: ph('smile_mouth'), fade: 0.12 },
  ]),
  // muzzle hidden while he's talking (mouth open); fades back in at the end
  ...att(slotIds.muzzle, [{ time: 0.15, imageId: null, fade: 0.1 }, { time: 2.45, imageId: imgId('Nose and whiskers'), fade: 0.12 }]),
} }

// ---- DRAW-ORDER demo on the walk: each arm tucks BEHIND the torso on its back-swing ----
// shoulderR/shoulderL swing opposite-phase, so at any moment one arm is forward (in front of the
// body) and the other is back (behind it). Two step-held draw-order keys flip which arm is behind.
const baseDrawOrder = [...slots].sort((a, b) => a.order - b.order).map((s) => s.id)
const moveBehind = (names, refName) => {
  const moveIds = names.map((n) => slotIds[n])
  const set = new Set(moveIds)
  const without = baseDrawOrder.filter((id) => !set.has(id))
  const refIdx = without.indexOf(slotIds[refName])
  return [...without.slice(0, refIdx), ...moveIds, ...without.slice(refIdx)] // moved ids just BEHIND ref
}
const moveInFront = (names, refName) => {
  const moveIds = names.map((n) => slotIds[n])
  const set = new Set(moveIds)
  const without = baseDrawOrder.filter((id) => !set.has(id))
  const refIdx = without.indexOf(slotIds[refName])
  return [...without.slice(0, refIdx + 1), ...moveIds, ...without.slice(refIdx + 1)] // moved ids just AFTER ref (in front)
}
walk.drawOrderTrack = { keys: [
  { time: 0, order: moveBehind(['left_hand', 'left_shoulder'], 'Torso') },   // left arm back, right arm front
  { time: 0.5, order: moveBehind(['right_hand', 'right_shoulder'], 'Torso') }, // right arm back, left arm front
] }
// wave: the bent forearm reads wrong with the hand BEHIND the upper arm — bring right_hand IN FRONT
// of right_shoulder so the raised arm layers correctly (forearm crosses in front at the elbow).
wave.drawOrderTrack = { keys: [{ time: 0, order: moveInFront(['right_hand'], 'right_shoulder') }] }

// ---- PEEK: an iris-in reveal — the `iris` clip circle grows from a dot to full, uncovering the
// cat, with a little head bob + tail flick as he appears. (Showcases the CLIPPING feature in motion,
// driven entirely by scaling the iris bone.) ----
const Dp = 2.0
const peek = { id: 'peek-anim', name: 'peek', duration: Dp, tracks: {
  iris: key('iris', [0, 1.1, Dp], [{ scaleX: 0.03, scaleY: 0.03 }, { scaleX: 1, scaleY: 1 }, {}]),
  head: key('head', [0, 1.1, 1.5, Dp], [{ rotation: S.head.rotation - 5 }, { rotation: S.head.rotation - 5 }, { rotation: S.head.rotation + 3 }, {}]),
  torso: osc('torso', Dp, 'scaleX', 0.012, 0, 1, 1.012),
  tail1: osc('tail1', Dp, 'rotation', 7, 0, 1),
}, attachmentTracks: {
  // a happy blink as he pops in
  ...att(slotIds.eyes, [{ time: 1.15, imageId: imgId('excited_eyes'), fade: 0.15 }, { time: 1.9, imageId: imgId('eyes_centered'), fade: 0.2 }]),
} }

// ---- STRETCH: stretchy-IK demo on the TAIL (a SKINNED mesh, so it deforms smoothly). A persistent
// IK target pins the tail tip; the `stretch` clip whips that target out along the tail beyond its
// length, so the tail STRETCHES to reach — and with volumePreserve it thins as it lengthens (a
// cartoony squash & stretch). IK is disabled on the other clips so they keep their normal tail sway. ----
const tailDir = dirOf('tail2') * D2R // the tail points back-and-left at setup
const tipT = [r2(J.tail2[0] + 110 * Math.cos(tailDir)), r2(J.tail2[1] + 110 * Math.sin(tailDir))] // world tail tip
const farT = [r2(tipT[0] + 190 * Math.cos(tailDir)), r2(tipT[1] + 190 * Math.sin(tailDir))] // whip out along the tail
const ikTail = { id: 'ik-tail', name: 'Tail stretch', boneId: 'tail2', x: tipT[0], y: tipT[1], chain: 2, stretch: true, volumePreserve: true }
const Ds2 = 2.4
const stretch = { id: 'stretch-anim', name: 'stretch', duration: Ds2, tracks: {
  head: key('head', [0, 0.7, 1.6, Ds2], [{}, { rotation: S.head.rotation + 5 }, { rotation: S.head.rotation + 5 }, {}]), // glance back at the tail
  torso: osc('torso', Ds2, 'scaleX', 0.01, 0, 1, 1.01),
}, ikTracks: {
  'ik-tail': { ikId: 'ik-tail', keys: [
    { time: 0, x: tipT[0], y: tipT[1], easing: 'easeInOut' },        // rest (tail at its tip)
    { time: 0.6, x: farT[0], y: farT[1], easing: 'easeOut' },        // whip out → STRETCH long & thin
    { time: 1.5, x: farT[0], y: farT[1], easing: 'easeInOut' },      // hold
    { time: Ds2, x: tipT[0], y: tipT[1], easing: 'easeIn' },         // spring back
  ] },
}, attachmentTracks: {
  ...att(slotIds.eyes, [{ time: 0.4, imageId: imgId('eyes_downward'), fade: 0.2 }, { time: 1.8, imageId: imgId('eyes_centered'), fade: 0.2 }]),
} }
// the persistent IK would otherwise pin the tail in every clip — turn it off except for `stretch`
for (const a of [idle, wave, walk, talk, peek]) a.ikEnabled = false

// NOTE: `scratch` is built but NOT shipped — a rigid cutout arm can't reach across the belly
// without the shoulder detaching from the torso. It needs a deformable (meshed) upper-arm
// skinned to shoulderR+torso. Add `scratch` back to the list once that's done.
void scratch
const out = {
  version: 1, name: 'Cat', bones, slots, images, skins,
  animations: [idle, wave, walk, talk, peek, stretch],
  transformConstraints: [{ id: 'tc-hip-tail', name: 'Hip sway → tail', sourceId: 'hips', targetId: 'tail1', mix: 1, mappings: [{ from: 'x', to: 'rotation', inMin: -50, inMax: 50, outMin: -30, outMax: 30 }], sourceLocal: true, targetLocal: true, additive: true, clamp: false }],
  ikConstraints: [ikTail],
  sliders: [{ id: 'sl-wave', name: 'Raise right arm', animationId: 'wave-anim', frame: 0.8, mix: 0 }],
}
const path = new URL('../public/cat.json', import.meta.url)
fs.writeFileSync(path, JSON.stringify(out))
console.log('built cat from PSD:', Math.round(fs.statSync(path).size / 1024 / 1024 * 10) / 10, 'MB |', bones.length, 'bones,', slots.length, 'slots,', images.length, 'images; origin', ORIGIN)
