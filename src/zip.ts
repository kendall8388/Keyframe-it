// Minimal ZIP writer (store / no-compression) — enough to bundle a project for sharing,
// with zero dependencies. Plus the "Package Project" builder.
import type { SkeletonDoc } from './types'

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const u16 = (n: number) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff])
const u32 = (n: number) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff])
function concat(arrs: Uint8Array[]): Uint8Array {
  let len = 0
  for (const a of arrs) len += a.length
  const out = new Uint8Array(len)
  let o = 0
  for (const a of arrs) { out.set(a, o); o += a.length }
  return out
}

export interface ZipEntry { name: string; data: Uint8Array }

/** Build a (stored, uncompressed) ZIP archive from the given entries. */
export function zipSync(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder()
  const out: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const name = enc.encode(e.name)
    const crc = crc32(e.data)
    const size = e.data.length
    const lfh = concat([
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(size), u32(size), u16(name.length), u16(0), name,
    ])
    out.push(lfh, e.data)
    central.push(concat([
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name,
    ]))
    offset += lfh.length + size
  }
  const cdStart = offset
  let cdSize = 0
  for (const c of central) { out.push(c); cdSize += c.length }
  out.push(concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdSize), u32(cdStart), u16(0),
  ]))
  return concat(out)
}

/** Decode a "data:image/png;base64,…" URL into raw bytes + a file extension. */
export function dataUrlToBytes(url: string): { bytes: Uint8Array; ext: string } {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url)
  if (!m) return { bytes: new Uint8Array(), ext: 'bin' }
  const bin = atob(m[2])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const mime = m[1]
  const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : (mime.split('/')[1] || 'bin')
  return { bytes, ext }
}

/** Bundle the whole project — a self-contained project.json (re-openable via Menu → Open)
 *  plus a decoded images/ folder — into a single ZIP for sharing. */
export function packageProjectZip(doc: SkeletonDoc): Uint8Array {
  const enc = new TextEncoder()
  const used = new Set<string>()
  const entries: ZipEntry[] = []
  for (const img of doc.images) {
    const { bytes, ext } = dataUrlToBytes(img.src)
    const base = (img.name || img.id).replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9_.-]+/gi, '_') || 'image'
    let fname = `${base}.${ext}`
    for (let i = 2; used.has(fname); i++) fname = `${base}_${i}.${ext}`
    used.add(fname)
    entries.push({ name: `images/${fname}`, data: bytes })
  }
  entries.push({ name: 'project.json', data: enc.encode(JSON.stringify(doc, null, 2)) })
  entries.push({
    name: 'README.txt',
    data: enc.encode(
      'Keyframe.it project package.\n\n' +
        'Open project.json in Keyframe.it (Menu → Open) — it is self-contained.\n' +
        'The images/ folder holds the decoded source images for convenience.\n',
    ),
  })
  return zipSync(entries)
}
