/** Rebuild the calm homepage orc pair from the bundled sample: node scripts/build-puppeteer-previews.mjs */
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import sharp from 'sharp'

const repoFile = path => fileURLToPath(new URL(`../${path}`, import.meta.url))
export const ORC_PREVIEW = Object.freeze({ move: 'idle', direction: 'SW', width: 216, height: 174 })

function sample(file, name) {
  const window = {}
  vm.runInNewContext(readFileSync(repoFile(`sprite-puppeteer-source/js/data/${file}`), 'utf8'), { window })
  return window.SAMPLE_DATA[name]
}

export async function buildPuppeteerPreviews() {
  const pixel = sample('orc.js', 'orc'), hd = sample('orc-hd-iso8.js', 'orc-hd-iso8')
  const animation = pixel.flip.sets.iso8.anims[ORC_PREVIEW.move]
  const looks = { pixel: [pixel, animation.looks.pixel], hd: [hd, hd.looks.iso8[ORC_PREVIEW.move]] }
  const frames = {}, bounds = { left: Infinity, top: Infinity, right: -1, bottom: -1 }
  // Every frame uses the same camera row. Measure both looks in pixel-cell coordinates,
  // then apply one crop to the complete pair: no camera turn, auto-centering or frame jitter.
  for (const [name, [data, look]] of Object.entries(looks)) {
    const scale = look.cell[0] / looks.pixel[1].cell[0]
    const sheet = Buffer.from(data.images[data.paths.indexOf(look.image)].split(',')[1], 'base64')
    frames[name] = []
    for (const [x, y, width, height] of look.dirs[ORC_PREVIEW.direction]) {
      const cell = await sharp(sheet).extract({ left: x, top: y, width, height }).ensureAlpha().raw().toBuffer()
      frames[name].push(cell)
      for (let cy = 0; cy < height; cy++) for (let cx = 0; cx < width; cx++) {
        if (!cell[(cy * width + cx) * 4 + 3]) continue
        bounds.left = Math.min(bounds.left, Math.floor(cx / scale))
        bounds.top = Math.min(bounds.top, Math.floor(cy / scale))
        bounds.right = Math.max(bounds.right, Math.ceil((cx + 1) / scale))
        bounds.bottom = Math.max(bounds.bottom, Math.ceil((cy + 1) / scale))
      }
    }
  }
  if (!Number.isFinite(bounds.left)) throw new Error('The idle preview contains no visible artwork')
  const crop = { left: bounds.left, top: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top }
  const { width, height } = ORC_PREVIEW
  // An integer 2× pixel scale keeps the original 40-colour artwork crisp. HD uses the
  // matching painted pixels at the same size, with space around the relaxed silhouette.
  const artWidth = crop.width * 2, artHeight = crop.height * 2
  if (artWidth > width || artHeight > height) throw new Error('The idle artwork no longer fits its homepage preview')
  const left = Math.floor((width - artWidth) / 2), top = Math.floor((height - artHeight) / 2)
  const delay = frames.pixel.map((_, i) => Math.round((i + 1) * 1000 / animation.fps) - Math.round(i * 1000 / animation.fps))
  const result = []
  for (const [name, [, look]] of Object.entries(looks)) {
    const scale = look.cell[0] / looks.pixel[1].cell[0], rendered = []
    for (const cell of frames[name]) {
      const art = await sharp(cell, { raw: { width: look.cell[0], height: look.cell[1], channels: 4 } })
        .extract({ left: crop.left * scale, top: crop.top * scale, width: crop.width * scale, height: crop.height * scale })
        .resize(artWidth, artHeight, { kernel: name === 'pixel' ? 'nearest' : 'lanczos3' })
        .extend({ top, bottom: height - artHeight - top, left, right: width - artWidth - left, background: '#0000' })
        .raw().toBuffer()
      rendered.push(art)
    }
    const output = repoFile(`public/sprite-puppeteer-orc-${name}-idle.webp`)
    await sharp(Buffer.concat(rendered), { raw: { width, height: height * rendered.length, channels: 4, pageHeight: height } })
      .webp({ lossless: true, effort: 6, loop: 0, delay }).toFile(output)
    await sharp(rendered[0], { raw: { width, height, channels: 4 } })
      .webp({ lossless: true, effort: 6 }).toFile(repoFile(`public/sprite-puppeteer-orc-${name}-still.webp`))
    result.push({ look: name, move: ORC_PREVIEW.move, direction: ORC_PREVIEW.direction, frames: rendered.length, fps: animation.fps, output })
  }
  return result
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log(JSON.stringify(await buildPuppeteerPreviews(), null, 2))
