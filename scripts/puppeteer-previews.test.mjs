import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { puppeteerOrcPreview } from './site-studio.mjs'

const asset = name => fileURLToPath(new URL(`../public/sprite-puppeteer-orc-${name}.webp`, import.meta.url))

test('the two idle looks retain their display size, camera pose and synchronized breathing timing', async () => {
  let timing
  for (const look of ['pixel', 'hd']) {
    const meta = await sharp(asset(`${look}-idle`), { animated: true }).metadata()
    assert.equal(meta.width, 216)
    assert.equal(meta.pageHeight, 174)
    assert.equal(meta.pages, 12)
    assert.equal(meta.loop, 0)
    assert.equal(meta.hasAlpha, true)
    assert.equal(meta.delay.reduce((sum, delay) => sum + delay, 0), 1000)
    if (timing) assert.deepEqual(meta.delay, timing)
    timing = meta.delay
    const frames = await sharp(asset(`${look}-idle`), { animated: true }).ensureAlpha().raw().toBuffer()
    const first = frames.subarray(0, 216 * 174 * 4)
    // A breathing loop keeps its silhouette in place. A changing camera or an attack
    // would alter many more pixels than this small, original fixed-facing idle does.
    for (let index = 1; index < meta.pages; index++) {
      let changed = 0
      const frame = frames.subarray(index * first.length, (index + 1) * first.length)
      for (let p = 0; p < first.length; p += 4) {
        if (!first[p + 3] && !frame[p + 3]) continue
        if (Math.abs(first[p] - frame[p]) + Math.abs(first[p + 1] - frame[p + 1]) + Math.abs(first[p + 2] - frame[p + 2]) + Math.abs(first[p + 3] - frame[p + 3]) > 25) changed++
      }
      assert.ok(changed < 216 * 174 * .17, `${look} frame ${index} changes too much for the calm idle preview`)
    }
  }
})

test('reduced-motion posters match the first animation frame and are selected without JavaScript', async () => {
  for (const look of ['pixel', 'hd']) {
    const poster = await sharp(asset(`${look}-still`)).ensureAlpha().raw().toBuffer()
    const first = await sharp(asset(`${look}-idle`), { page: 0, pages: 1 }).ensureAlpha().raw().toBuffer()
    // WebP may discard RGB below fully transparent pixels differently in a still
    // and animation. Compare the visible RGBA result, which is what visitors see.
    for (const pixels of [poster, first]) for (let p = 0; p < pixels.length; p += 4) if (!pixels[p + 3]) pixels.fill(0, p, p + 3)
    assert.ok(poster.equals(first), `${look} poster must match the first idle frame`)
    const markup = puppeteerOrcPreview(look)
    assert.match(markup, /<source media="\(prefers-reduced-motion: reduce\)"/)
    assert.ok(markup.indexOf(`${look}-still.webp`) < markup.indexOf('<img'))
    assert.match(markup, /width="216" height="174"/)
    assert.doesNotMatch(markup, /spinning|whirlwind/)
  }
})
