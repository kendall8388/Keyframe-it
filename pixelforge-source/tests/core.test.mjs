// PixelForge's conversion core and file formats, in Node (no DOM needed).
import { describe, it, expect } from 'vitest'
import { rgbToLab, labToRgb, parseHex, toHex, makePalette } from '../js/core/color.js'
import { layout, detectScale } from '../js/core/resample.js'
import { removeBackground } from '../js/core/filters.js'
import { histogram, kmeans } from '../js/core/quantize.js'
import { mapToPalette } from '../js/core/dither.js'
import { findStrays, outline } from '../js/core/cleanup.js'
import { run, normalize, trimRects, toRGBA } from '../js/core/pipeline.js'
import { parsePaletteText, toGpl, toHexFile } from '../js/core/palettes.js'
import { encodeGif, decodeGif } from '../js/app/gif.js'
import { crc32 } from '../js/app/zip.js'
import { parseSheetJson, guessGrid, sliceGrid } from '../js/app/io.js'

const img = (w, h, fn) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4)
  return { w, h, data }
}
// a red disc with a dark ring on a flat blue background
const disc = (w = 120, h = 120, cx = 60, cy = 60) => img(w, h, (x, y) => {
  const d = Math.hypot(x - cx, y - cy)
  return d < 30 ? [220, 50, 40, 255] : d < 34 ? [30, 20, 20, 255] : [40, 90, 200, 255]
})

describe('colour', () => {
  it('round-trips sRGB through Oklab', () => {
    for (const c of [[0, 0, 0], [255, 255, 255], [220, 50, 40], [12, 200, 99]]) {
      const l = rgbToLab(...c)
      expect(labToRgb(l[0], l[1], l[2])).toEqual(c)
    }
  })
  it('reads hex', () => {
    expect(parseHex('#abc')).toEqual([170, 187, 204])
    expect(toHex([1, 2, 255])).toBe('#0102ff')
    expect(parseHex('nope')).toBeNull()
  })
})

describe('layout', () => {
  it('keeps the shape when locked', () => {
    expect(layout(200, 100, { width: 50, lock: true })).toMatchObject({ W: 50, H: 25, dw: 50, dh: 25 })
  })
  it('fits and crops into a fixed frame', () => {
    expect(layout(200, 100, { width: 40, height: 40, lock: false, fit: 'fit' })).toMatchObject({ W: 40, H: 40, dw: 40, dh: 20, dy: 10 })
    expect(layout(200, 100, { width: 40, height: 40, lock: false, fit: 'crop' })).toMatchObject({ sw: 100, sh: 100, sx: 50 })
  })
  it('finds the pixel size of upscaled pixel art', () => {
    const small = img(16, 16, (x, y) => ((x * 7 + y * 3) % 5 < 2 ? [255, 0, 0, 255] : [0, 0, 0, 255]))
    const big = img(128, 128, (x, y) => small.data.slice(((y >> 3) * 16 + (x >> 3)) * 4, ((y >> 3) * 16 + (x >> 3)) * 4 + 4))
    expect(detectScale(big)).toBe(8)
  })
})

describe('background', () => {
  it('clears the plain background but keeps the subject', () => {
    const r = removeBackground(disc())
    expect(r.color).toEqual([40, 90, 200])
    expect(r.img.data[3]).toBe(0)
    expect(r.img.data[(60 * 120 + 60) * 4 + 3]).toBe(255)
  })
})

describe('palette', () => {
  it('finds the main colours with k-means', () => {
    const cols = kmeans(histogram([disc()]), 3).map((c) => labToRgb(...c))
    expect(cols.length).toBe(3)
    for (const want of [[220, 50, 40], [40, 90, 200], [30, 20, 20]]) expect(cols.some((c) => c.every((v, i) => Math.abs(v - want[i]) < 6))).toBe(true)
  })
  it('reads and writes palette files', () => {
    expect(parsePaletteText('GIMP Palette\nName: x\n#\n255 0 0\tred\n  0 255 0\tg\n')).toEqual([[255, 0, 0], [0, 255, 0]])
    expect(parsePaletteText('; paint.net\nFFFF0000\nFF00FF00\n')).toEqual([[255, 0, 0], [0, 255, 0]])
    expect(parsePaletteText(toHexFile([[1, 2, 3], [4, 5, 6]]))).toEqual([[1, 2, 3], [4, 5, 6]])
    expect(toGpl([[1, 2, 3]])).toMatch(/^GIMP Palette/)
  })
})

describe('dither', () => {
  it('ordered dithering is tied to position, so a still area is identical in every frame', () => {
    const grad = img(32, 8, (x) => [x * 8, x * 8, x * 8, 255])
    const pal = makePalette([[0, 0, 0], [255, 255, 255]])
    const a = mapToPalette(grad, pal, { dither: 'bayer4', strength: 1 })
    const b = mapToPalette({ ...grad, data: new Uint8ClampedArray(grad.data) }, pal, { dither: 'bayer4', strength: 1 })
    expect([...a]).toEqual([...b])
    const whites = [...a].filter((v) => v === 1).length
    expect(whites).toBeGreaterThan(80); expect(whites).toBeLessThan(176)  // a real mix, not a split
  })
})

describe('clean-up', () => {
  it('finds a lone stray pixel', () => {
    const idx = new Int16Array(25).fill(0); idx[12] = 1
    expect(findStrays(idx, 5, 5)).toEqual([[12, 0]])
  })
  it('draws an outside outline', () => {
    const idx = new Int16Array(25).fill(-1); idx[12] = 1
    const o = outline(idx, 5, 5, { style: 'outside', color: 0 })
    expect([o[7], o[11], o[13], o[17], o[6]]).toEqual([0, 0, 0, 0, -1])
  })
})

describe('pipeline', () => {
  it('turns a picture into indexed pixel art', () => {
    const r = run([disc()], { size: { width: 24 }, palette: { count: 4 }, background: { mode: 'auto' } })
    const f = r.frames[0]
    expect([f.w, f.h]).toEqual([24, 24])
    expect(r.palette.length).toBeLessThanOrEqual(4)
    expect(f.idx[0]).toBe(-1)                // background gone
    expect(f.idx[12 * 24 + 12]).toBeGreaterThanOrEqual(0)
    const rgba = toRGBA(f, r.palette)
    for (let i = 3; i < rgba.length; i += 4) expect([0, 255]).toContain(rgba[i])  // hard alpha
  })
  it('keeps still pixels steady across animation frames', () => {
    // the disc moves one source pixel per frame; the far corner never changes
    const frames = [0, 1, 2, 3].map((k) => disc(120, 120, 58 + k, 60))
    const r = run(frames, { size: { width: 30 }, palette: { count: 6 }, dither: { style: 'bayer4' } }, { animated: true })
    for (let k = 1; k < 4; k++) expect([...r.frames[k].idx.slice(0, 60)]).toEqual([...r.frames[0].idx.slice(0, 60)])
  })
  it('trims empty space with one rectangle for a whole animation', () => {
    const a = img(50, 50, (x, y) => (x > 10 && x < 20 && y > 30 ? [255, 0, 0, 255] : [0, 0, 0, 0]))
    const b = img(50, 50, (x, y) => (x > 25 && x < 35 && y > 30 ? [255, 0, 0, 255] : [0, 0, 0, 0]))
    const s = normalize({ size: { trim: true } })
    const [ra, rb] = trimRects([a, b], s, true)
    expect(ra).toEqual(rb)
    expect(ra.x).toBeLessThanOrEqual(11); expect(ra.x + ra.w).toBeGreaterThanOrEqual(35)
  })
})

describe('files', () => {
  it('GIFs round-trip exactly', () => {
    const pal = Array.from({ length: 40 }, (_, i) => [i * 6, 255 - i * 6, (i * 37) % 256])
    const frames = [0, 1, 2].map((k) => ({ w: 20, h: 10, idx: Int16Array.from({ length: 200 }, (_, p) => ((p + k) % 13 === 0 ? -1 : (p * 7 + k) % 40)) }))
    const g = decodeGif(encodeGif(frames, pal, { delays: 100 }))
    expect(g.frames.length).toBe(3)
    for (let k = 0; k < 3; k++) for (let p = 0; p < 200; p++) {
      const c = frames[k].idx[p], d = g.frames[k].data
      if (c < 0) expect(d[p * 4 + 3]).toBe(0)
      else expect([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]).toEqual(pal[c])
    }
  })
  it('computes ZIP CRCs', () => { expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926) })
  it('reads Aseprite sheet JSON with trimmed frames and tags', () => {
    const s = parseSheetJson({ frames: { a: { frame: { x: 0, y: 0, w: 4, h: 4 }, spriteSourceSize: { x: 2, y: 3, w: 4, h: 4 }, sourceSize: { w: 8, h: 8 }, duration: 100 } }, meta: { frameTags: [{ name: 'idle_E', from: 0, to: 0 }] } })
    expect(s.cells[0]).toMatchObject({ ox: 2, oy: 3, cw: 8, ch: 8 })
    expect(s.tags).toEqual([{ name: 'idle_E', from: 0, to: 0 }])
    expect(s.fps).toBe(10)
  })
  it('guesses and slices an even sheet', () => {
    const sheet = img(64, 32, (x, y) => (x % 16 > 3 && x % 16 < 12 && y % 16 > 3 && y % 16 < 12 ? [9, 9, 9, 255] : [0, 0, 0, 0]))
    expect(guessGrid(sheet)).toEqual({ cols: 4, rows: 2 })
    expect(sliceGrid(sheet, 4, 2).length).toBe(8)
  })
})

describe('GIF edge cases', () => {
  it('keeps all 256 colours when nothing is transparent, and merges one when something is', () => {
    const pal = Array.from({ length: 256 }, (_, i) => [i, (i * 3) % 256, 255 - i])
    const opaque = { w: 16, h: 16, idx: Int16Array.from({ length: 256 }, (_, p) => p) }
    const g = decodeGif(encodeGif([opaque], pal))
    for (let p = 0; p < 256; p++) expect([...g.frames[0].data.slice(p * 4, p * 4 + 4)]).toEqual([...pal[p], 255])
    const holey = { w: 16, h: 16, idx: Int16Array.from({ length: 256 }, (_, p) => (p === 0 ? -1 : p)) }
    const h = decodeGif(encodeGif([holey], pal))
    expect(h.frames[0].data[3]).toBe(0)
    let wrong = 0
    for (let p = 1; p < 256; p++) if (h.frames[0].data[p * 4 + 3] !== 255) wrong++
    expect(wrong).toBe(0)
  })
  it('stops decoding at the pixel budget', () => {
    const pal = [[0, 0, 0], [255, 255, 255]]
    const frames = Array.from({ length: 10 }, () => ({ w: 10, h: 10, idx: new Int16Array(100) }))
    const g = decodeGif(encodeGif(frames, pal), { maxPixels: 450 })
    expect(g.frames.length).toBe(4); expect(g.truncated).toBe(true)
  })
})
