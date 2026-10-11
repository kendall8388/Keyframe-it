/** Optional asset generator: node scripts/build-orc-walk-preview.mjs [--contact-sheet path.png] */
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import sharp from 'sharp'

const repoFile = path => fileURLToPath(new URL(`../${path}`, import.meta.url))
function sample(path, name) {
  const window = {}
  vm.runInNewContext(readFileSync(repoFile(path), 'utf8'), { window })
  return window.SAMPLE_DATA[name]
}

// Use the same rendered 3D model as the editor's sample, with the original walk timing.
const hd = sample('sprite-puppeteer-source/js/data/orc-hd-iso8.js', 'orc-hd-iso8')
const original = sample('sprite-puppeteer-source/js/data/orc.js', 'orc')
const look = hd.looks.iso8.walk
const frames = look.dirs.S
const fps = original.flip.sets.iso8.anims.walk.fps
const sheet = Buffer.from(hd.images[hd.paths.indexOf(look.image)].split(',')[1], 'base64')
const width = 240, height = 228, padding = 8
let left = look.cell[0], top = look.cell[1], right = -1, bottom = -1
const cells = []
for (const [x, y, w, h] of frames) {
  const cell = await sharp(sheet).extract({ left: x, top: y, width: w, height: h }).ensureAlpha().raw().toBuffer()
  cells.push(cell)
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    if (cell[(cy * w + cx) * 4 + 3] === 0) continue
    left = Math.min(left, cx); top = Math.min(top, cy)
    right = Math.max(right, cx); bottom = Math.max(bottom, cy)
  }
}
if (right < left || bottom < top) throw new Error('The walk animation contains no visible artwork')
// One union crop and scale for the whole cycle preserves foot placement and avoids frame jitter.
const crop = { left, top, width: right - left + 1, height: bottom - top + 1 }
const rendered = []
for (const cell of cells) {
  const artwork = await sharp(cell, { raw: { width: look.cell[0], height: look.cell[1], channels: 4 } })
    .extract(crop).resize(width - padding * 2, height - padding * 2, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({ top: padding, bottom: padding, left: padding, right: padding, background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer()
  rendered.push(artwork)
}
const delay = frames.map((_, i) => Math.round((i + 1) * 1000 / fps) - Math.round(i * 1000 / fps))
const output = repoFile('public/studio-meshforge-orc-walk.webp')
await sharp(Buffer.concat(rendered), { raw: { width, height: height * frames.length, channels: 4, pageHeight: height } })
  .webp({ quality: 88, alphaQuality: 100, effort: 6, loop: 0, delay }).toFile(output)

const contactFlag = process.argv.indexOf('--contact-sheet')
if (contactFlag !== -1) {
  const contactPath = process.argv[contactFlag + 1]
  if (!contactPath) throw new Error('--contact-sheet needs an output path')
  const panels = await Promise.all([0, 3, 6, 9].map(async index => ({
    input: await sharp(rendered[index], { raw: { width, height, channels: 4 } }).png().toBuffer(),
    left: (index / 3) * width, top: 0,
  })))
  await sharp({ create: { width: width * 4, height, channels: 4, background: '#f6f3ec' } }).composite(panels).png().toFile(contactPath)
}
const meta = await sharp(output, { animated: true }).metadata()
console.log(JSON.stringify({ output, width: meta.width, pageHeight: meta.pageHeight, frames: meta.pages,
  loop: meta.loop, delay: meta.delay, hasAlpha: meta.hasAlpha, crop, bytes: statSync(output).size }, null, 2))
