// Minimal dependency-free animated GIF89a encoder.
//
// Uses a fixed 256-entry 3-3-2 RGB palette (index 0 reserved as transparent),
// which keeps the encoder small and fast. Quality is lower than a median-cut
// palette but it produces a correct, widely-compatible animated GIF.

class ByteBuffer {
  bytes: number[] = []
  byte(b: number) {
    this.bytes.push(b & 0xff)
  }
  word(w: number) {
    this.byte(w)
    this.byte(w >> 8)
  }
  raw(arr: number[]) {
    for (const b of arr) this.bytes.push(b & 0xff)
  }
}

// 3-3-2 palette: 256 colors. Index 0 is overwritten as the transparent slot,
// but we still map opaque pixels that fall on index 0 to index 1 to avoid them
// vanishing.
function buildPalette(): number[] {
  const pal: number[] = []
  for (let i = 0; i < 256; i++) {
    const r = (i >> 5) & 0x7
    const g = (i >> 2) & 0x7
    const b = i & 0x3
    pal.push(Math.round((r * 255) / 7), Math.round((g * 255) / 7), Math.round((b * 255) / 3))
  }
  return pal
}

const TRANSPARENT_INDEX = 0

function quantize(data: Uint8ClampedArray): Uint8Array {
  const n = data.length / 4
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3]
    if (a < 128) {
      out[i] = TRANSPARENT_INDEX
      continue
    }
    const r = data[i * 4] >> 5
    const g = data[i * 4 + 1] >> 5
    const b = data[i * 4 + 2] >> 6
    let idx = (r << 5) | (g << 2) | b
    if (idx === TRANSPARENT_INDEX) idx = 1 // don't let opaque pixels be transparent
    out[i] = idx
  }
  return out
}

// GIF LZW compression of an index stream.
function lzwEncode(minCodeSize: number, indices: Uint8Array): number[] {
  const out: number[] = []
  let cur = 0
  let curBits = 0
  const emit = (code: number, size: number) => {
    cur |= code << curBits
    curBits += size
    while (curBits >= 8) {
      out.push(cur & 0xff)
      cur >>= 8
      curBits -= 8
    }
  }

  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let codeSize = minCodeSize + 1
  let dict = new Map<string, number>()
  let next = eoiCode + 1
  const resetDict = () => {
    dict = new Map()
    next = eoiCode + 1
    codeSize = minCodeSize + 1
  }

  emit(clearCode, codeSize)
  let prefix = String(indices[0])
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const combined = prefix + ',' + k
    if (dict.has(combined)) {
      prefix = combined
    } else {
      emit(prefix.includes(',') ? dict.get(prefix)! : +prefix, codeSize)
      dict.set(combined, next)
      if (next === 1 << codeSize && codeSize < 12) codeSize++
      next++
      if (next >= 4096) {
        emit(clearCode, codeSize)
        resetDict()
      }
      prefix = String(k)
    }
  }
  emit(prefix.includes(',') ? dict.get(prefix)! : +prefix, codeSize)
  emit(eoiCode, codeSize)
  if (curBits > 0) out.push(cur & 0xff)
  return out
}

function packData(buf: ByteBuffer, minCodeSize: number, lzw: number[]) {
  buf.byte(minCodeSize)
  for (let i = 0; i < lzw.length; i += 255) {
    const chunk = lzw.slice(i, i + 255)
    buf.byte(chunk.length)
    buf.raw(chunk)
  }
  buf.byte(0) // block terminator
}

export interface GifFrame {
  data: Uint8ClampedArray // RGBA pixels (width*height*4)
  delayMs: number
}

/** Encode frames (all the same width/height) into an animated GIF Blob. */
export function encodeGif(width: number, height: number, frames: GifFrame[]): Blob {
  const buf = new ByteBuffer()
  // header
  buf.raw([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) // GIF89a
  // logical screen descriptor
  buf.word(width)
  buf.word(height)
  buf.byte(0xf7) // global color table, 256 entries
  buf.byte(0) // background color index
  buf.byte(0) // pixel aspect ratio
  // global color table
  buf.raw(buildPalette())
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
    const indices = quantize(f.data)
    packData(buf, 8, lzwEncode(8, indices))
  }

  buf.byte(0x3b) // trailer
  return new Blob([new Uint8Array(buf.bytes)], { type: 'image/gif' })
}
