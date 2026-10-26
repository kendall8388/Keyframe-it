import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

test('original Sprout starter has transparent native frames, two clips and explicit CC0 metadata', async () => {
  const image = await sharp(readFileSync('public/starters/sprout-sheet.png')).metadata()
  assert.equal(image.width, 256); assert.equal(image.height, 32); assert.equal(image.hasAlpha, true)
  const data = JSON.parse(readFileSync('public/starters/sprout-sheet.json', 'utf8'))
  assert.equal(data.frames.length, 8)
  assert.deepEqual(data.meta.frameTags.map(tag => tag.name), ['idle_E', 'walk_E'])
  assert.deepEqual(data.frames.map(frame => frame.duration), [220, 140, 220, 140, 100, 100, 100, 100])
  assert.equal(data.meta.license, 'CC0-1.0')
  assert.ok(data.frames.every(frame => frame.frame.w === 32 && frame.frame.h === 32 && frame.frame.x + 32 <= image.width))
})

test('downloadable ZIP contains the same original PNG, frame data and license', () => {
  const bytes = readFileSync('public/starters/sprout-sprite-pack.zip'), files = new Map(); let offset = 0
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const length = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26), extra = bytes.readUInt16LE(offset + 28), name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString(), start = offset + 30 + nameLength + extra
    files.set(name, bytes.subarray(start, start + length)); offset = start + length
  }
  assert.equal(files.size, 6)
  assert.deepEqual(files.get('sprout-sheet.png'), readFileSync('public/starters/sprout-sheet.png'))
  assert.deepEqual(files.get('sprout-sheet.json'), readFileSync('public/starters/sprout-sheet.json'))
  assert.match(files.get('LICENSE.txt').toString(), /CC0 1.0 Universal/)
})

test('practical guides launch the right tools and link real starter downloads', () => {
  const guides = JSON.parse(readFileSync('content/guides.json', 'utf8'))
  const expected = [['sprite-sheet-to-godot', '/sprite-puppeteer?starter=sprout'], ['pixel-art-animation', '/pixelforge?starter=sprout'], ['model-to-game-sprites', '/meshforge?starter=orc']]
  for (const [id, href] of expected) {
    const guide = guides.find(guide => guide.id === id)
    assert.equal(guide.open.href, href); assert.ok(guide.sections.length >= 5); assert.ok(guide.tool)
    for (const download of guide.downloads || []) assert.ok(readFileSync('public' + download.href).length > 0)
  }
})
