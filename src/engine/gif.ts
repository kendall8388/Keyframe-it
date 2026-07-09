// Minimal dependency-free animated GIF89a encoder.
//
// Builds an ADAPTIVE median-cut palette from the frames' own pixels (255 colors +
// index 0 transparent), so dark art keeps real blacks. The old fixed 3-3-2 palette
// remapped near-black pixels off the reserved transparent slot onto (0,0,85) —
// every outline and shadow came out dark BLUE — and gave blue only 4 levels.

/** Growable byte sink — typed array with doubling, so multi-MB GIFs don't build a
 * many-million-element JS number array (the old approach dominated encode time). */
class ByteBuffer {
  buf = new Uint8Array(1 << 16)
  len = 0
  private ensure(n: number) {
    if (this.len + n <= this.buf.length) return
    let cap = this.buf.length * 2
    while (cap < this.len + n) cap *= 2
    const next = new Uint8Array(cap)
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }
  byte(b: number) {
    this.ensure(1)
    this.buf[this.len++] = b & 0xff
  }
  word(w: number) {
    this.byte(w)
    this.byte(w >> 8)
  }
  raw(arr: ArrayLike<number>) {
    this.ensure(arr.length)
    for (let i = 0; i < arr.length; i++) this.buf[this.len++] = arr[i] & 0xff
  }
  bytes() {
    return this.buf.subarray(0, this.len)
  }
}

const TRANSPARENT_INDEX = 0

/** Median-cut palette from the frames' own opaque pixels: 255 colors, slot 0 = transparent.
 *  Returns the 256*3 palette bytes and a nearest-color mapper (cached per 15-bit key). */
function buildAdaptivePalette(frames: GifFrame[]) {
  // sample opaque pixels across all frames (stride keeps it ~100k samples max)
  const samples: number[] = []
  let total = 0
  for (const f of frames) total += f.data.length / 4
  const stride = Math.max(1, Math.floor(total / 100_000))
  for (const f of frames) {
    const d = f.data
    for (let i = 0; i < d.length; i += 4 * stride) {
      if (d[i + 3] >= 128) samples.push((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])
    }
  }
  if (!samples.length) samples.push(0)

  type Box = { pixels: number[]; rMin: number; rMax: number; gMin: number; gMax: number; bMin: number; bMax: number }
  const measure = (pixels: number[]): Box => {
    let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0
    for (const p of pixels) {
      const r = p >> 16, g = (p >> 8) & 0xff, b = p & 0xff
      if (r < rMin) rMin = r
      if (r > rMax) rMax = r
      if (g < gMin) gMin = g
      if (g > gMax) gMax = g
      if (b < bMin) bMin = b
      if (b > bMax) bMax = b
    }
    return { pixels, rMin, rMax, gMin, gMax, bMin, bMax }
  }
  const boxes: Box[] = [measure(samples)]
  while (boxes.length < 255) {
    // split the box with the largest channel range (weighted by population)
    let bi = -1
    let best = 0
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]
      const range = Math.max(b.rMax - b.rMin, b.gMax - b.gMin, b.bMax - b.bMin)
      const score = range * Math.log2(b.pixels.length + 1)
      if (b.pixels.length > 1 && range > 0 && score > best) { best = score; bi = i }
    }
    if (bi < 0) break
    const box = boxes[bi]
    const rr = box.rMax - box.rMin, gr = box.gMax - box.gMin, br = box.bMax - box.bMin
    const shift = rr >= gr && rr >= br ? 16 : gr >= br ? 8 : 0
    box.pixels.sort((a, b) => ((a >> shift) & 0xff) - ((b >> shift) & 0xff))
    const mid = box.pixels.length >> 1
    boxes.splice(bi, 1, measure(box.pixels.slice(0, mid)), measure(box.pixels.slice(mid)))
  }

  // palette: slot 0 transparent (unused colour), then each box's average
  const pal = new Array<number>(256 * 3).fill(0)
  const colors: [number, number, number][] = []
  boxes.forEach((b, i) => {
    let r = 0, g = 0, bl = 0
    for (const p of b.pixels) { r += p >> 16; g += (p >> 8) & 0xff; bl += p & 0xff }
    const n = b.pixels.length || 1
    const c: [number, number, number] = [Math.round(r / n), Math.round(g / n), Math.round(bl / n)]
    colors.push(c)
    pal[(i + 1) * 3] = c[0]
    pal[(i + 1) * 3 + 1] = c[1]
    pal[(i + 1) * 3 + 2] = c[2]
  })

  // nearest-color lookup, cached on a 15-bit (5-5-5) key
  const cache = new Int16Array(1 << 15).fill(-1)
  const lookup = (r: number, g: number, b: number): number => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const hit = cache[key]
    if (hit >= 0) return hit
    let bestI = 1
    let bestD = Infinity
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i]
      const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2
      if (d < bestD) { bestD = d; bestI = i + 1 }
    }
    cache[key] = bestI
    return bestI
  }
  return { pal, lookup }
}

function quantize(data: Uint8ClampedArray, lookup: (r: number, g: number, b: number) => number): Uint8Array {
  const n = data.length / 4
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    out[i] = data[i * 4 + 3] < 128 ? TRANSPARENT_INDEX : lookup(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
  }
  return out
}

// GIF LZW compression of an index stream. The dictionary is keyed numerically —
// (prefixCode << 8) | nextIndex — since every multi-symbol prefix LZW re-encounters is
// already in the dictionary, its CODE identifies it. (An earlier version built string
// keys per pixel, which made big exports take minutes.)
function lzwEncode(minCodeSize: number, indices: Uint8Array): ByteBuffer {
  const out = new ByteBuffer()
  let cur = 0
  let curBits = 0
  const emit = (code: number, size: number) => {
    cur |= code << curBits
    curBits += size
    while (curBits >= 8) {
      out.byte(cur)
      cur >>= 8
      curBits -= 8
    }
  }

  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let codeSize = minCodeSize + 1
  // flat dictionary: every (prefix code, next byte) pair has one slot — no hashing at all
  const dict = new Int32Array(4096 << 8)
  dict.fill(-1)
  let next = eoiCode + 1
  const resetDict = () => {
    dict.fill(-1)
    next = eoiCode + 1
    codeSize = minCodeSize + 1
  }

  emit(clearCode, codeSize)
  let prefix = indices[0] // the current run's dictionary CODE (a bare literal to start)
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const combined = (prefix << 8) | k
    const hit = dict[combined]
    if (hit >= 0) {
      prefix = hit
    } else {
      emit(prefix, codeSize)
      dict[combined] = next
      if (next === 1 << codeSize && codeSize < 12) codeSize++
      next++
      if (next >= 4096) {
        emit(clearCode, codeSize)
        resetDict()
      }
      prefix = k
    }
  }
  emit(prefix, codeSize)
  emit(eoiCode, codeSize)
  if (curBits > 0) out.byte(cur)
  return out
}

function packData(buf: ByteBuffer, minCodeSize: number, lzw: ByteBuffer) {
  buf.byte(minCodeSize)
  const bytes = lzw.bytes()
  for (let i = 0; i < bytes.length; i += 255) {
    const n = Math.min(255, bytes.length - i)
    buf.byte(n)
    buf.raw(bytes.subarray(i, i + n))
  }
  buf.byte(0) // block terminator
}

export interface GifFrame {
  data: Uint8ClampedArray // RGBA pixels (width*height*4)
  delayMs: number
}

/** Encode frames (all the same width/height) into an animated GIF Blob. */
export function encodeGif(width: number, height: number, frames: GifFrame[]): Blob {
  const { pal, lookup } = buildAdaptivePalette(frames)
  const buf = new ByteBuffer()
  // header
  buf.raw([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) // GIF89a
  // logical screen descriptor
  buf.word(width)
  buf.word(height)
  buf.byte(0xf7) // global color table, 256 entries
  buf.byte(0) // background color index
  buf.byte(0) // pixel aspect ratio
  // global color table (adaptive, from the frames' own pixels)
  buf.raw(pal)
  // netscape looping extension
  buf.raw([0x21, 0xff, 0x0b])
  buf.raw([...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)))
  buf.raw([0x03, 0x01, 0x00, 0x00, 0x00])

  for (const f of frames) {
    const delay = Math.max(2, Math.round(f.delayMs / 10)) // GIF delay in 1/100s
    // graphic control extension
    buf.raw([0x21, 0xf9, 0x04, 0x09]) // disposal=2 (restore bg), transparency on
    buf.word(delay)
    buf.byte(TRANSPARENT_INDEX)
    buf.byte(0)
    // image descriptor
    buf.byte(0x2c)
    buf.word(0)
    buf.word(0)
    buf.word(width)
    buf.word(height)
    buf.byte(0)
    // LZW image data
    const indices = quantize(f.data, lookup)
    packData(buf, 8, lzwEncode(8, indices))
  }

  buf.byte(0x3b) // trailer
  return new Blob([buf.bytes().slice()], { type: 'image/gif' })
}
