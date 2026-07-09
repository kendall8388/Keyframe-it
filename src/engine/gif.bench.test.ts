import { describe, expect, it } from 'vitest'
import { encodeGif, type GifFrame } from './gif'

// deterministic pseudo-random frames (mulberry32) — same input every run
const rng = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const makeFrames = (w: number, h: number, n: number): GifFrame[] => {
  const rand = rng(42)
  const frames: GifFrame[] = []
  for (let f = 0; f < n; f++) {
    const d = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = (i / w) | 0
      d[i * 4] = (x * 255 / w + f * 9) & 0xff
      d[i * 4 + 1] = (y * 255 / h) & 0xff
      d[i * 4 + 2] = (rand() * 60) | 0
      d[i * 4 + 3] = x > w / 8 ? 255 : 0 // a transparent strip exercises index 0
    }
    frames.push({ data: d, delayMs: 40 })
  }
  return frames
}

const fnv1a = (bytes: Uint8Array) => {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

describe('gif encoder', () => {
  it('golden master: byte-identical to the original string-LZW encoder', async () => {
    // hash captured from the pre-optimization encoder — the numeric-dictionary rewrite
    // must produce the exact same bytes for the same input
    const blob = encodeGif(24, 16, makeFrames(24, 16, 3))
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(bytes.length).toBe(2000)
    expect(fnv1a(bytes)).toBe('df45401d')
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a')
    expect(bytes[bytes.length - 1]).toBe(0x3b)
  })

  it('encodes a large frame set without blowing up (perf smoke)', () => {
    const frames = makeFrames(480, 480, 24)
    const t0 = performance.now()
    const blob = encodeGif(480, 480, frames)
    const ms = performance.now() - t0
    console.log('TIMING_MS', Math.round(ms), 'bytes', blob.size)
    expect(blob.size).toBe(1804139) // parity with the original encoder on this input too
  })
})
