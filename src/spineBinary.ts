// Serialize a Spine 4.2 skeleton (the JSON object produced by buildSpineSkeleton(doc, '4.2'))
// into the Spine 4.2 BINARY (.skel) format — smaller & faster to load than JSON at runtime.
//
// This mirrors the runtime's SkeletonBinary reader field-for-field (spine-ts 4.2). We consume the
// already-built JSON object so all the coordinate math / baking lives in one place (spineExport).
// Our baked clips only ever use LINEAR or STEPPED interpolation (never bezier) and don't emit live
// ik/transform/path/physics *timelines*, which keeps the animation encoding tractable.

type Obj = Record<string, unknown>

// ---- low-level writer -------------------------------------------------------
class BinaryOutput {
  private bytes: number[] = []
  private scratch = new DataView(new ArrayBuffer(4))

  writeByte(v: number) { this.bytes.push(v & 0xff) }
  writeBoolean(v: boolean) { this.bytes.push(v ? 1 : 0) }
  writeInt32(v: number) { this.scratch.setInt32(0, v | 0); this.push4() }
  writeUint32(v: number) { this.scratch.setUint32(0, v >>> 0); this.push4() }
  writeFloat(v: number) { this.scratch.setFloat32(0, v); this.push4() }
  private push4() { for (let i = 0; i < 4; i++) this.bytes.push(this.scratch.getUint8(i)) }

  /** Variable-length int. optimizePositive=false zig-zag encodes signed values (Spine's readInt(false)). */
  writeVarint(value: number, optimizePositive: boolean) {
    let v = optimizePositive ? value >>> 0 : ((value << 1) ^ (value >> 31)) >>> 0
    while (true) {
      const b = v & 0x7f
      v >>>= 7
      if (v === 0) { this.bytes.push(b); break }
      this.bytes.push(b | 0x80)
    }
  }

  /** Inline UTF-8 string. Length prefix is (byteLength+1) as a varint; 0 = null, 1 = empty. */
  writeString(str: string | null | undefined) {
    if (str == null) { this.writeVarint(0, true); return }
    const utf8: number[] = []
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i)
      if (c < 0x80) utf8.push(c)
      else if (c < 0x800) { utf8.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)) }
      else { utf8.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)) }
    }
    this.writeVarint(utf8.length + 1, true)
    for (const b of utf8) this.bytes.push(b)
  }

  toUint8Array() { return new Uint8Array(this.bytes) }
}

// ---- helpers ----------------------------------------------------------------
const INHERIT: Record<string, number> = { normal: 0, onlyTranslation: 1, noRotationOrReflection: 2, noScale: 3, noScaleOrReflection: 4 }
const BLEND: Record<string, number> = { normal: 0, additive: 1, multiply: 2, screen: 3 }

/** "rrggbbaa" → 0xRRGGBBAA (unsigned). */
const hex8ToRgba = (h: string) => parseInt(h.padEnd(8, 'f').slice(0, 8), 16) >>> 0
/** "rrggbb" → 0xRRGGBB. */
const hex6ToRgb = (h: string) => parseInt(h.padEnd(6, '0').slice(0, 6), 16) >>> 0
/** hex → array of byte values, most-significant first. */
const hexBytes = (h: string, count: number) => {
  const s = h.padEnd(count * 2, '0')
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(parseInt(s.slice(i * 2, i * 2 + 2), 16))
  return out
}
const num = (v: unknown, d = 0) => (typeof v === 'number' ? v : d)

/** Normalize an animation's FFD section to { slotName: { attName: frames[] } }. The 4.2 JSON shape
 *  is `attachments.default.{slot}.{att}.deform`; the 3.8 shape is `deform.default.{slot}.{att}`. */
function deformSection(anim: Obj): Record<string, Record<string, Obj[]>> {
  const out: Record<string, Record<string, Obj[]>> = {}
  const v42 = ((anim.attachments as Obj)?.default as Obj) ?? null
  if (v42) {
    for (const sn of Object.keys(v42)) {
      const perAtt = v42[sn] as Obj
      for (const an of Object.keys(perAtt)) {
        const frames = (perAtt[an] as Obj).deform as Obj[] | undefined
        if (frames?.length) (out[sn] ??= {})[an] = frames
      }
    }
    return out
  }
  const v38 = ((anim.deform as Obj)?.default as Obj) ?? null
  if (v38) for (const sn of Object.keys(v38)) {
    const perAtt = v38[sn] as Obj
    for (const an of Object.keys(perAtt)) {
      const frames = perAtt[an] as Obj[]
      if (frames?.length) (out[sn] ??= {})[an] = frames
    }
  }
  return out
}

export function buildSpineBinary(skel: Obj): Uint8Array {
  const o = new BinaryOutput()
  const bones = (skel.bones as Obj[]) ?? []
  const slots = (skel.slots as Obj[]) ?? []
  const skins = (skel.skins as Obj[]) ?? []
  const physics = (skel.physics as Obj[]) ?? []
  const eventsObj = (skel.events as Obj) ?? {}
  const animsObj = (skel.animations as Obj) ?? {}

  const boneIndex = new Map<string, number>(bones.map((b, i) => [b.name as string, i]))
  const slotIndex = new Map<string, number>(slots.map((s, i) => [s.name as string, i]))
  const eventNames = Object.keys(eventsObj)
  const eventIndex = new Map<string, number>(eventNames.map((n, i) => [n, i]))

  // ---- string table: collect every string written via writeStringRef, up front ----
  const strings: string[] = []
  const strSet = new Map<string, number>() // name -> 1-based index
  const ref = (s: string | null | undefined): number => {
    if (s == null) return 0
    let idx = strSet.get(s)
    if (idx === undefined) { strings.push(s); idx = strings.length; strSet.set(s, idx) }
    return idx
  }
  const collect = (s: string | null | undefined) => { if (s != null) ref(s) }
  for (const sl of slots) collect(sl.attachment as string)
  for (const sk of skins) {
    const atts = (sk.attachments as Obj) ?? {}
    for (const slotName of Object.keys(atts)) {
      const perSlot = atts[slotName] as Obj
      for (const attName of Object.keys(perSlot)) {
        collect(attName)
        const a = perSlot[attName] as Obj
        if (typeof a.path === 'string') collect(a.path)
        if (typeof a.parent === 'string') collect(a.parent)
      }
    }
  }
  for (const animName of Object.keys(animsObj)) {
    const anim = animsObj[animName] as Obj
    const aslots = (anim.slots as Obj) ?? {}
    for (const sn of Object.keys(aslots)) {
      const tl = aslots[sn] as Obj
      for (const k of ((tl.attachment as Obj[]) ?? [])) collect(k.name as string)
    }
    const deform = deformSection(anim)
    for (const sn of Object.keys(deform)) for (const an of Object.keys(deform[sn])) collect(an)
  }
  // ref() during body-write will find everything already in the table (indices are stable now)

  const writeRef = (s: string | null | undefined) => o.writeVarint(ref(s), true)

  // ---- header ----
  o.writeInt32(0); o.writeInt32(0) // hash (0,0 → null)
  o.writeString((skel.skeleton as Obj)?.spine as string ?? '4.2.0')
  o.writeFloat(0); o.writeFloat(0); o.writeFloat(0); o.writeFloat(0) // x, y, width, height
  o.writeFloat(100) // referenceScale (Spine default)
  o.writeBoolean(false) // nonessential

  // ---- string table ----
  o.writeVarint(strings.length, true)
  for (const s of strings) o.writeString(s)

  // ---- bones ----
  o.writeVarint(bones.length, true)
  bones.forEach((b, i) => {
    o.writeString(b.name as string)
    if (i > 0) o.writeVarint(boneIndex.get(b.parent as string) ?? 0, true)
    o.writeFloat(num(b.rotation))
    o.writeFloat(num(b.x)); o.writeFloat(num(b.y))
    o.writeFloat(num(b.scaleX, 1)); o.writeFloat(num(b.scaleY, 1))
    o.writeFloat(num(b.shearX)); o.writeFloat(num(b.shearY))
    o.writeFloat(num(b.length))
    o.writeByte(INHERIT[(b.inherit as string) ?? 'normal'] ?? 0)
    o.writeBoolean(false) // skinRequired
  })

  // ---- slots ----
  o.writeVarint(slots.length, true)
  for (const s of slots) {
    o.writeString(s.name as string)
    o.writeVarint(boneIndex.get(s.bone as string) ?? 0, true)
    o.writeUint32(typeof s.color === 'string' ? hex8ToRgba(s.color as string) : 0xffffffff)
    o.writeInt32(typeof s.dark === 'string' ? hex6ToRgb(s.dark as string) : -1)
    writeRef(s.attachment as string)
    o.writeVarint(BLEND[(s.blend as string) ?? 'normal'] ?? 0, true)
  }

  // ---- IK / transform / path constraints: none (baked into bone FK on export) ----
  o.writeVarint(0, true)
  o.writeVarint(0, true)
  o.writeVarint(0, true)

  // ---- physics constraints ----
  o.writeVarint(physics.length, true)
  for (const p of physics) {
    o.writeString(p.name as string)
    o.writeVarint(num(p.order), true)
    o.writeVarint(boneIndex.get(p.bone as string) ?? 0, true)
    // flags1: only `rotate` present (bit 8); x/y/scaleX/shearX/limit/mass all default → omitted
    const hasRotate = p.rotate !== undefined
    o.writeByte(hasRotate ? 8 : 0)
    if (hasRotate) o.writeFloat(num(p.rotate))
    o.writeByte(Math.max(1, Math.round(num(p.fps, 60)))) // step = 1/fps
    o.writeFloat(num(p.inertia, 1))
    o.writeFloat(num(p.strength, 100))
    o.writeFloat(num(p.damping, 1))
    o.writeFloat(num(p.wind))
    o.writeFloat(num(p.gravity))
    o.writeByte(0) // flags2: no per-channel globals, mix defaults to 1
  }

  // ---- skins (default first, then variants) ----
  const defaultSkin = skins.find((s) => s.name === 'default')
  const variantSkins = skins.filter((s) => s.name !== 'default')
  writeSkin(o, defaultSkin, true, slotIndex, slots, writeRef, ref)
  o.writeVarint(variantSkins.length, true)
  for (const sk of variantSkins) writeSkin(o, sk, false, slotIndex, slots, writeRef, ref)

  // ---- events ----
  o.writeVarint(eventNames.length, true)
  for (const name of eventNames) {
    const e = eventsObj[name] as Obj
    o.writeString(name)
    o.writeVarint(num(e.int), false)
    o.writeFloat(num(e.float))
    o.writeString((e.string as string) ?? null)
    o.writeString((e.audio as string) ?? null)
    if (e.audio) { o.writeFloat(num(e.volume, 1)); o.writeFloat(num(e.balance)) }
  }

  // ---- animations ----
  const animNames = Object.keys(animsObj)
  o.writeVarint(animNames.length, true)
  for (const name of animNames) {
    o.writeString(name)
    writeAnimation(o, animsObj[name] as Obj, boneIndex, slotIndex, eventIndex, eventsObj, writeRef)
  }

  return o.toUint8Array()
}

// ---- skins ------------------------------------------------------------------
function writeSkin(
  o: BinaryOutput, skin: Obj | undefined, isDefault: boolean,
  slotIndex: Map<string, number>, slots: Obj[], writeRef: (s: string | null | undefined) => void,
  _ref: (s: string | null | undefined) => number,
) {
  const atts = (skin?.attachments as Obj) ?? {}
  const slotNames = Object.keys(atts).filter((sn) => Object.keys(atts[sn] as Obj).length)

  if (!isDefault) {
    o.writeString(skin!.name as string)
    o.writeVarint(0, true) // bones
    o.writeVarint(0, true); o.writeVarint(0, true); o.writeVarint(0, true); o.writeVarint(0, true) // ik/transform/path/physics
    o.writeVarint(slotNames.length, true)
  } else {
    o.writeVarint(slotNames.length, true) // slotCount (0 → reader treats as no default skin)
    if (!slotNames.length) return
  }

  for (const sn of slotNames) {
    o.writeVarint(slotIndex.get(sn) ?? 0, true)
    const perSlot = atts[sn] as Obj
    const attNames = Object.keys(perSlot)
    o.writeVarint(attNames.length, true)
    for (const an of attNames) {
      writeRef(an)
      writeAttachment(o, an, perSlot[an] as Obj, slotIndex, writeRef)
    }
  }
}

function writeAttachment(o: BinaryOutput, name: string, a: Obj, slotIndex: Map<string, number>, writeRef: (s: string | null | undefined) => void) {
  const type = (a.type as string) ?? 'region'
  const path = typeof a.path === 'string' && a.path !== name ? (a.path as string) : null

  if (type === 'region') {
    let flags = 0 // Region = 0
    if (path) flags |= 16
    if (a.rotation !== undefined) flags |= 128
    o.writeByte(flags)
    if (path) writeRef(path)
    if (a.rotation !== undefined) o.writeFloat(num(a.rotation))
    o.writeFloat(num(a.x)); o.writeFloat(num(a.y))
    o.writeFloat(num(a.scaleX, 1)); o.writeFloat(num(a.scaleY, 1))
    o.writeFloat(num(a.width)); o.writeFloat(num(a.height))
    return
  }

  if (type === 'mesh') {
    const uvs = (a.uvs as number[]) ?? []
    const verts = (a.vertices as number[]) ?? []
    const tris = (a.triangles as number[]) ?? []
    const V = uvs.length / 2
    const weighted = verts.length !== uvs.length // unweighted has exactly 2 floats/vertex
    const T = tris.length / 3
    const rawHull = Math.max(0, 2 * V - 2 - T) // reader derives triangle count: (2V - hull - 2)*3
    let flags = 2 // Mesh
    if (path) flags |= 16
    if (weighted) flags |= 128
    o.writeByte(flags)
    if (path) writeRef(path)
    o.writeVarint(rawHull, true)
    // vertices
    o.writeVarint(V, true)
    if (!weighted) {
      for (const f of verts) o.writeFloat(f)
    } else {
      let i = 0
      while (i < verts.length) {
        const boneCount = verts[i++]
        o.writeVarint(boneCount, true)
        for (let b = 0; b < boneCount; b++) {
          o.writeVarint(verts[i++], true) // bone index
          o.writeFloat(verts[i++]) // x
          o.writeFloat(verts[i++]) // y
          o.writeFloat(verts[i++]) // weight
        }
      }
    }
    for (const f of uvs) o.writeFloat(f)
    for (const t of tris) o.writeVarint(t, true)
    return
  }

  if (type === 'linkedmesh') {
    let flags = 3 // LinkedMesh
    if (path) flags |= 16
    if (a.deform) flags |= 128 // inheritTimelines
    o.writeByte(flags)
    if (path) writeRef(path)
    o.writeVarint(0, true) // skinIndex — parent mesh lives in the default skin (index 0)
    writeRef((a.parent as string) ?? null)
    return
  }

  if (type === 'point') {
    o.writeByte(5) // Point
    o.writeFloat(num(a.rotation)); o.writeFloat(num(a.x)); o.writeFloat(num(a.y))
    return
  }

  if (type === 'clipping') {
    o.writeByte(6) // Clipping (not weighted)
    o.writeVarint(slotIndex.get(a.end as string) ?? 0, true)
    const verts = (a.vertices as number[]) ?? []
    o.writeVarint(verts.length / 2, true)
    for (const f of verts) o.writeFloat(f)
    return
  }

  // Fallback: emit a degenerate region so the reader stays in sync (shouldn't happen for our exports)
  o.writeByte(0)
  o.writeFloat(0); o.writeFloat(0); o.writeFloat(1); o.writeFloat(1); o.writeFloat(0); o.writeFloat(0)
}

// ---- animations -------------------------------------------------------------
const CURVE_LINEAR = 0, CURVE_STEPPED = 1
const curveByte = (k: Obj) => (k.curve === 'stepped' ? CURVE_STEPPED : CURVE_LINEAR)

function writeAnimation(
  o: BinaryOutput, anim: Obj,
  boneIndex: Map<string, number>, slotIndex: Map<string, number>, eventIndex: Map<string, number>,
  eventsObj: Obj, writeRef: (s: string | null | undefined) => void,
) {
  o.writeVarint(0, true) // "number of timelines" — the reader ignores this value

  // ---- slot timelines ----
  const slotsObj = (anim.slots as Obj) ?? {}
  const slotEntries = Object.keys(slotsObj)
  o.writeVarint(slotEntries.length, true)
  for (const sn of slotEntries) {
    o.writeVarint(slotIndex.get(sn) ?? 0, true)
    const tl = slotsObj[sn] as Obj
    const kinds: string[] = []
    if (tl.attachment) kinds.push('attachment')
    if (tl.rgba) kinds.push('rgba')
    if (tl.rgba2) kinds.push('rgba2')
    o.writeVarint(kinds.length, true)
    for (const kind of kinds) {
      if (kind === 'attachment') {
        const keys = tl.attachment as Obj[]
        o.writeByte(0) // SLOT_ATTACHMENT
        o.writeVarint(keys.length, true)
        for (const k of keys) { o.writeFloat(num(k.time)); writeRef((k.name as string) ?? null) }
      } else if (kind === 'rgba') {
        const keys = tl.rgba as Obj[]
        o.writeByte(1) // SLOT_RGBA
        o.writeVarint(keys.length, true)
        o.writeVarint(0, true) // bezierCount
        writeColorFrames(o, keys, (k) => hexBytes(k.color as string, 4))
      } else if (kind === 'rgba2') {
        const keys = tl.rgba2 as Obj[]
        o.writeByte(3) // SLOT_RGBA2
        o.writeVarint(keys.length, true)
        o.writeVarint(0, true) // bezierCount
        writeColorFrames(o, keys, (k) => [...hexBytes(k.light as string, 4), ...hexBytes(k.dark as string, 3)])
      }
    }
  }

  // ---- bone timelines ----
  const bonesObj = (anim.bones as Obj) ?? {}
  const boneEntries = Object.keys(bonesObj)
  o.writeVarint(boneEntries.length, true)
  for (const bn of boneEntries) {
    o.writeVarint(boneIndex.get(bn) ?? 0, true)
    const tl = bonesObj[bn] as Obj
    const kinds: { type: number; keys: Obj[]; dims: 1 | 2; a: string; b?: string }[] = []
    if (tl.rotate) kinds.push({ type: 0, keys: tl.rotate as Obj[], dims: 1, a: 'value' })
    if (tl.translate) kinds.push({ type: 1, keys: tl.translate as Obj[], dims: 2, a: 'x', b: 'y' })
    if (tl.scale) kinds.push({ type: 4, keys: tl.scale as Obj[], dims: 2, a: 'x', b: 'y' })
    if (tl.shear) kinds.push({ type: 7, keys: tl.shear as Obj[], dims: 2, a: 'x', b: 'y' })
    o.writeVarint(kinds.length, true)
    for (const k of kinds) {
      o.writeByte(k.type)
      o.writeVarint(k.keys.length, true)
      o.writeVarint(0, true) // bezierCount
      if (k.dims === 1) writeTimeline1(o, k.keys, k.a)
      else writeTimeline2(o, k.keys, k.a, k.b!)
    }
  }

  // ---- ik / transform / path / physics timelines: none ----
  o.writeVarint(0, true); o.writeVarint(0, true); o.writeVarint(0, true); o.writeVarint(0, true)

  // ---- deform timelines ----
  const deform = deformSection(anim)
  if (Object.keys(deform).length) {
    o.writeVarint(1, true) // one skin ('default')
    o.writeVarint(0, true) // skin index 0
    const dslots = Object.keys(deform)
    o.writeVarint(dslots.length, true)
    for (const sn of dslots) {
      o.writeVarint(slotIndex.get(sn) ?? 0, true)
      const perAtt = deform[sn]
      const attNames = Object.keys(perAtt)
      o.writeVarint(attNames.length, true)
      for (const an of attNames) {
        writeRef(an)
        o.writeByte(0) // ATTACHMENT_DEFORM
        const keys = perAtt[an]
        o.writeVarint(keys.length, true)
        o.writeVarint(0, true) // bezierCount
        o.writeFloat(num(keys[0]?.time))
        for (let f = 0; f < keys.length; f++) {
          const verts = (keys[f].vertices as number[]) ?? []
          // write the full deform range (start 0), letting the reader add setup verts
          o.writeVarint(verts.length, true) // end (float count)
          if (verts.length) {
            o.writeVarint(0, true) // start
            for (const v of verts) o.writeFloat(v)
          }
          if (f !== keys.length - 1) { o.writeFloat(num(keys[f + 1].time)); o.writeByte(curveByte(keys[f])) }
        }
      }
    }
  } else {
    o.writeVarint(0, true)
  }

  // ---- draw order timeline ----
  const drawOrder = (anim.drawOrder as Obj[]) ?? []
  o.writeVarint(drawOrder.length, true)
  for (const frame of drawOrder) {
    o.writeFloat(num(frame.time))
    const offsets = ((frame.offsets as Obj[]) ?? [])
      .map((of) => ({ si: slotIndex.get(of.slot as string) ?? 0, offset: num(of.offset) }))
      .sort((x, y) => x.si - y.si)
    o.writeVarint(offsets.length, true)
    for (const of of offsets) { o.writeVarint(of.si, true); o.writeVarint(of.offset, true) }
  }

  // ---- event timeline ----
  const events = (anim.events as Obj[]) ?? []
  o.writeVarint(events.length, true)
  for (const ev of events) {
    o.writeFloat(num(ev.time))
    o.writeVarint(eventIndex.get(ev.name as string) ?? 0, true)
    o.writeVarint(num(ev.int), false)
    o.writeFloat(num(ev.float))
    o.writeString((ev.string as string) ?? null)
    const data = eventsObj[ev.name as string] as Obj
    if (data?.audio) { o.writeFloat(num(ev.volume, 1)); o.writeFloat(num(ev.balance)) }
  }
}

/** A color timeline: each key's channel bytes come from `bytesOf(k)` (e.g. [r,g,b,a]). */
function writeColorFrames(o: BinaryOutput, keys: Obj[], bytesOf: (k: Obj) => number[]) {
  o.writeFloat(num(keys[0].time))
  for (const b of bytesOf(keys[0])) o.writeByte(b)
  for (let f = 0; f < keys.length - 1; f++) {
    o.writeFloat(num(keys[f + 1].time))
    for (const b of bytesOf(keys[f + 1])) o.writeByte(b)
    o.writeByte(curveByte(keys[f]))
  }
}

function writeTimeline1(o: BinaryOutput, keys: Obj[], a: string) {
  o.writeFloat(num(keys[0].time)); o.writeFloat(num(keys[0][a]))
  for (let f = 0; f < keys.length - 1; f++) {
    o.writeFloat(num(keys[f + 1].time)); o.writeFloat(num(keys[f + 1][a]))
    o.writeByte(curveByte(keys[f]))
  }
}

function writeTimeline2(o: BinaryOutput, keys: Obj[], a: string, b: string) {
  o.writeFloat(num(keys[0].time)); o.writeFloat(num(keys[0][a])); o.writeFloat(num(keys[0][b]))
  for (let f = 0; f < keys.length - 1; f++) {
    o.writeFloat(num(keys[f + 1].time)); o.writeFloat(num(keys[f + 1][a])); o.writeFloat(num(keys[f + 1][b]))
    o.writeByte(curveByte(keys[f]))
  }
}
