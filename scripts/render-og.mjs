// Render public/og-image.png (1200×630 social card): brand panel on the left, the REAL monkey
// example composited in its setup pose on the right — built entirely from MonkeyBones.json, so
// the card can be regenerated any time with:  node scripts/render-og.mjs
import fs from 'node:fs'
import sharp from 'sharp'

const W = 1200, H = 630
const doc = JSON.parse(fs.readFileSync('public/MonkeyBones.json', 'utf8'))

// ---- minimal 2D affine (column-major [a b c d e f], matching canvas setTransform) ----
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]
const fromTransform = (t) => {
  const r = ((t.rotation ?? 0) * Math.PI) / 180
  const cos = Math.cos(r), sin = Math.sin(r)
  const sx = t.scaleX ?? 1, sy = t.scaleY ?? 1
  return [cos * sx, sin * sx, -sin * sy, cos * sy, t.x ?? 0, t.y ?? 0]
}

// world matrix per bone (setup pose)
const byId = new Map(doc.bones.map((b) => [b.id, b]))
const worldOf = new Map()
const world = (id) => {
  if (worldOf.has(id)) return worldOf.get(id)
  const b = byId.get(id)
  const local = fromTransform(b.setup)
  const m = b.parentId ? mul(world(b.parentId), local) : local
  worldOf.set(m && id, m)
  return m
}

// ---- render each visible slot: scale+rotate its image, note where its centre lands ----
const layers = []
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
const slots = [...doc.slots].filter((s) => !s.hidden && s.imageId).sort((a, b) => a.order - b.order)
for (const s of slots) {
  const img = doc.images.find((i) => i.id === s.imageId)
  if (!img) continue
  const m = mul(world(s.boneId), fromTransform(s.offset))
  const rot = Math.atan2(m[1], m[0]) * 180 / Math.PI
  const sx = Math.hypot(m[0], m[1])
  const sy = Math.hypot(m[2], m[3])
  const buf = Buffer.from(img.src.split(',')[1], 'base64')
  const w2 = Math.max(1, Math.round(img.width * sx))
  const h2 = Math.max(1, Math.round(img.height * sy))
  const rotated = await sharp(buf)
    .resize(w2, h2)
    .rotate(rot, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  const meta = await sharp(rotated).metadata()
  const cx = m[4], cy = m[5] // image draws centred on the slot's transform origin
  layers.push({ buf: rotated, left: cx - meta.width / 2, top: cy - meta.height / 2, w: meta.width, h: meta.height })
  minX = Math.min(minX, cx - meta.width / 2); maxX = Math.max(maxX, cx + meta.width / 2)
  minY = Math.min(minY, cy - meta.height / 2); maxY = Math.max(maxY, cy + meta.height / 2)
}

// assemble the character on a transparent canvas
const cw = Math.ceil(maxX - minX), ch = Math.ceil(maxY - minY)
const character = await sharp({ create: { width: cw, height: ch, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(layers.map((l) => ({ input: l.buf, left: Math.round(l.left - minX), top: Math.round(l.top - minY) })))
  .png()
  .toBuffer()

// scale the character to fit the right side of the card (~560px tall)
const targetH = 560
const scaled = await sharp(character).resize({ height: targetH }).png().toBuffer()
const scaledMeta = await sharp(scaled).metadata()

// ---- card background + brand text (SVG) ----
const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${W}" height="${H}" fill="#141a23"/>
  <g stroke="#1d2634" stroke-width="1">
    ${Array.from({ length: 24 }, (_, i) => `<line x1="${i * 52}" y1="0" x2="${i * 52}" y2="${H}"/>`).join('')}
    ${Array.from({ length: 13 }, (_, i) => `<line x1="0" y1="${i * 52}" x2="${W}" y2="${i * 52}"/>`).join('')}
  </g>
  <rect width="${W}" height="${H}" fill="url(#fade)"/>
  <defs>
    <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#141a23" stop-opacity="0.96"/>
      <stop offset="0.5" stop-color="#141a23" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#141a23" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <text x="70" y="212" font-family="Segoe UI, Arial, sans-serif" font-size="30" fill="#ffcc33">◆</text>
  <text x="108" y="214" font-family="Segoe UI, Arial, sans-serif" font-size="46" font-weight="700" fill="#ffffff">Keyframe<tspan fill="#ffcc33">.it</tspan></text>
  <text x="70" y="290" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="600" fill="#c9d4e0">2D skeletal animation,</text>
  <text x="70" y="336" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="600" fill="#c9d4e0">free in your browser</text>
  <text x="70" y="398" font-family="Segoe UI, Arial, sans-serif" font-size="21" fill="#7e8da0">Rig · Mesh · IK · Springs · AI assist</text>
  <text x="70" y="430" font-family="Segoe UI, Arial, sans-serif" font-size="21" fill="#7e8da0">Export to pixi-spine — no install, no signup</text>
  <text x="70" y="500" font-family="Segoe UI, Arial, sans-serif" font-size="19" fill="#5aa9e6">keyframe.it.com</text>
</svg>`

await sharp(Buffer.from(svg))
  .composite([{ input: scaled, left: W - scaledMeta.width - 60, top: Math.round((H - targetH) / 2) }])
  .png({ compressionLevel: 9 })
  .toFile('public/og-image.png')

const kb = Math.round(fs.statSync('public/og-image.png').size / 1024)
console.log(`public/og-image.png written — ${W}x${H}, ${kb}KB, character ${cw}x${ch} → ${scaledMeta.width}x${targetH}`)
