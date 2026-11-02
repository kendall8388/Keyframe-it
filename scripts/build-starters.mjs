import { mkdirSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

// Original, code-drawn pixel art. Rebuild with: node scripts/build-starters.mjs
// The Sprout Bot artwork and starter data are dedicated under CC0 1.0.
const OUT = 'public/starters'
mkdirSync(OUT, { recursive: true })
const colors = { ink: '#3b3028', gold: '#ffd36e', orange: '#e5893a', blue: '#6d8dff', pink: '#f0679e', mint: '#79c4a0', light: '#fff0bd' }
const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colors[fill] || fill}"/>`
function bot(frame) {
  const walking = frame >= 4, phase = frame % 4, bob = walking ? [0, -1, 0, -1][phase] : [0, -1, 0, 0][phase], blink = !walking && phase === 2
  const left = walking ? [-1, -2, 1, 2][phase] : 0, right = -left
  return `<g transform="translate(${frame * 32} ${bob})">${
    rect(15, 2, 2, 4, 'ink') + rect(16, 0, 5, 3, 'mint') + rect(11, 1, 5, 3, 'blue') +
    rect(8, 6, 16, 12, 'ink') + rect(9, 7, 14, 10, 'gold') + rect(10, 7, 4, 2, 'light') +
    rect(11, blink ? 12 : 10, 3, blink ? 1 : 3, 'ink') + rect(18, blink ? 12 : 10, 3, blink ? 1 : 3, 'ink') +
    rect(15, 14, 3, 1, 'orange') + rect(9, 18, 14, 8, 'ink') + rect(10, 18, 12, 7, 'orange') +
    rect(13, 19, 6, 5, 'blue') + rect(15, 20, 2, 2, 'pink') +
    rect(5 + left, 18, 4, 7, 'ink') + rect(6 + left, 18, 2, 5, 'gold') +
    rect(23 + right, 18, 4, 7, 'ink') + rect(24 + right, 18, 2, 5, 'gold') +
    rect(10 + left, 26, 4, 3, 'ink') + rect(18 + right, 26, 4, 3, 'ink') +
    rect(8 + left, 28 - bob, 6, 2, 'blue') + rect(18 + right, 28 - bob, 6, 2, 'pink')
  }</g>`
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="32" viewBox="0 0 256 32" shape-rendering="crispEdges"><title>Sprout Bot — original CC0 pixel-art animation starter</title><desc>Four idle frames followed by four walk frames. Each frame is 32 by 32 pixels.</desc>${Array.from({ length: 8 }, (_, i) => bot(i)).join('')}</svg>\n`
const png = await sharp(Buffer.from(svg)).png().toBuffer()
const durations = [220, 140, 220, 140, 100, 100, 100, 100]
const data = {
  frames: durations.map((duration, i) => ({ filename: `${i < 4 ? 'idle' : 'walk'}_E_${i % 4}.png`, frame: { x: i * 32, y: 0, w: 32, h: 32 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: 32, h: 32 }, sourceSize: { w: 32, h: 32 }, duration, pivot: { x: .5, y: .9375 } })),
  meta: { app: 'Keyframe.it Studio original starter', version: '1', image: 'sprout-sheet.png', format: 'RGBA8888', size: { w: 256, h: 32 }, scale: '1', fps: 10, loop: true, license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', frameTags: [{ name: 'idle_E', from: 0, to: 3, direction: 'forward' }, { name: 'walk_E', from: 4, to: 7, direction: 'forward' }] },
}
const json = JSON.stringify(data, null, 2) + '\n'
const license = `Sprout Bot — Keyframe.it Studio original starter\n\nThe original Sprout Bot artwork (sprout-sheet.svg, sprout-sheet.png,\nsprout-preview.png) and its animation data (sprout-sheet.json) are dedicated\nto the public domain under CC0 1.0 Universal.\n\nYou may use, modify and share this starter, including in commercial projects.\nNo attribution is required. If you want to credit it: Keyframe.it Studio.\n\nCC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/\nLegal text: https://creativecommons.org/publicdomain/zero/1.0/legalcode\n\nThis dedication applies to this Sprout Bot starter only. It does not change\nthe rights or license of other examples, user artwork, provider models or\nthird-party runtimes used with Keyframe.it Studio.\n`
const readme = `SPROUT BOT — a little original pixel-art starter\n\n8 transparent frames, 32 x 32 pixels each.\nIdle: frames 1–4. Walk: frames 5–8. Drawn facing right (E).\nFoot pivot: x=16, y=30.\nIdle holds: 220, 140, 220, 140 ms. Walk holds: 100 ms each.\n\nStart here:\nhttps://www.keyframe.it.com/sprite-puppeteer?starter=sprout\nhttps://www.keyframe.it.com/pixelforge?starter=sprout\n\nTo import manually in Sprite Puppeteer, use Import sprite sheets and select\na folder containing sprout-sheet.png and sprout-sheet.json.\nOr use Slice PNG sheet: 8 columns, 1 row, margin 0, spacing 0. Set Idle\nto cells 1–4 and Walk to cells 5–8, both E and looping. Manual slicing\nuses the frame rate you choose; importing JSON preserves the original holds.\n\nDownload and keep a project file after editing. Browser storage belongs to\nthat browser and can be cleared.\n\nArtwork and animation data: CC0 1.0. See LICENSE.txt.\n`

// A small deterministic stored ZIP, so downloads need no new build dependency.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c >>> 0 })
const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ c >>> 8; return (c ^ 0xffffffff) >>> 0 }
function zip(files) {
  const parts = [], directory = []; let offset = 0
  for (const [filename, bytes] of files) {
    const name = Buffer.from(filename), data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), crc = crc32(data)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(0x5d59, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt16LE(0x5d59, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42)
    parts.push(local, name, data); directory.push(central, name); offset += local.length + name.length + data.length
  }
  const size = directory.reduce((sum, bytes) => sum + bytes.length, 0), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...directory, end])
}
writeFileSync(`${OUT}/sprout-sheet.svg`, svg)
writeFileSync(`${OUT}/sprout-sheet.png`, png)
writeFileSync(`${OUT}/sprout-sheet.json`, json)
writeFileSync(`${OUT}/LICENSE.txt`, license)
writeFileSync(`${OUT}/README.txt`, readme)
const preview = await sharp(png).extract({ left: 0, top: 0, width: 32, height: 32 }).resize(256, 256, { kernel: 'nearest' }).png().toBuffer()
writeFileSync(`${OUT}/sprout-preview.png`, preview)
writeFileSync(`${OUT}/sprout-sprite-pack.zip`, zip([['sprout-sheet.png', png], ['sprout-sheet.json', json], ['sprout-sheet.svg', svg], ['sprout-preview.png', preview], ['README.txt', readme], ['LICENSE.txt', license]]))
console.log('Starter: Sprout Bot PNG, JSON, SVG, preview and downloadable ZIP generated.')
