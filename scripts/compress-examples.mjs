// Re-encode the base64 PNGs embedded in the bundled example docs (public/*.json) to WebP,
// which typically shrinks them 60-80% with no visible quality loss on flat-colour cartoon art.
// Run after updating an example asset:  node scripts/compress-examples.mjs
//
// Keeps a re-encoded image only when it's actually smaller, preserves dimensions and alpha
// (alphaQuality 100 — the editor's auto-trace walks alpha edges), and rewrites in place.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const FILES = ['public/cat.json', 'public/MonkeyBones.json']
const QUALITY = 90

async function recode(dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl)
  if (!m) return null // already webp or not a raster data URL
  const buf = Buffer.from(m[2], 'base64')
  const out = await sharp(buf).webp({ quality: QUALITY, alphaQuality: 100, effort: 6 }).toBuffer()
  if (out.length >= buf.length) return null // keep the original if webp didn't help
  return `data:image/webp;base64,${out.toString('base64')}`
}

for (const rel of FILES) {
  const file = path.resolve(rel)
  if (!fs.existsSync(file)) { console.log(`skip ${rel} (missing)`); continue }
  const before = fs.statSync(file).size
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  let converted = 0
  for (const img of doc.images ?? []) {
    for (const key of ['src', 'themeBase']) {
      if (typeof img[key] !== 'string' || !img[key]) continue
      const next = await recode(img[key])
      if (next) { img[key] = next; converted++ }
    }
  }
  fs.writeFileSync(file, JSON.stringify(doc))
  const after = fs.statSync(file).size
  console.log(`${rel}: ${(before / 1e6).toFixed(2)}MB → ${(after / 1e6).toFixed(2)}MB (${converted} images re-encoded, −${Math.round((1 - after / before) * 100)}%)`)
}
