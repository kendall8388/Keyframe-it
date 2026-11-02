import { animationBounds } from './engine/bounds'
import type { Animation, SkeletonDoc } from './types'
import { meshGeometry, orderedSlots, poseWorld, resolveAttachment, resolveAttachmentLayers, resolveColor, resolveDarkColor, resolveDeformPosed, resolveSkinLayer, WHITE } from './engine/pose'
import { springSequence, stepSprings, type SpringState } from './engine/physics'
import { constrainedLocals } from './engine/pose'
import { blendOp, tintSource } from './engine/tint'
import { ClipStack } from './engine/clip'
import { applyToPoint, multiply, transformToMatrix, type Mat } from './math'
import { getImage, onImageLoaded } from './engine/imageCache'
import { encodeGif, type GifFrame } from './engine/gif'
import { drawMesh } from './engine/mesh'
import { resolveMeshDraw, skinVertices } from './engine/skin'
import { resolveImageId } from './store'
import { packImages, extrudeTile } from './engine/atlas'
import runtimeSrc from 'virtual:spine-runtime'

export interface ExportOpts {
  fps: number
  size: number // max dimension of the framed character (px)
  background: string | null // null = transparent
  skinId?: string | null
}

interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

/** Ensure every asset is decoded INTO the shared cache that `getImage` reads, so off-screen
 * rasterizing finds it on the first call (vs. `preloadImages`, which decodes throwaways). */
function warmImageCache(doc: SkeletonDoc): Promise<void> {
  return new Promise((resolve, reject) => {
    const pending = () => doc.images.some((a) => !getImage(a)) // getImage kicks off the decode
    if (!pending()) return resolve()
    const timer = setTimeout(() => { off(); reject(new Error('Image cache did not finish loading')) }, 15000)
    const off = onImageLoaded(() => {
      if (!pending()) {
        off()
        clearTimeout(timer)
        resolve()
      }
    })
  })
}

/** Bounded decode with explicit failures for agent renders; avoids returning a blank first frame. */
export async function prepareAgentImages(doc: SkeletonDoc): Promise<void> {
  await Promise.all(doc.images.map(asset => new Promise<void>((resolve, reject) => {
    const image = new Image()
    const timer = window.setTimeout(() => reject(new Error(`Image decode timed out: ${asset.name}`)), 15000)
    image.onload = () => { clearTimeout(timer); getImage(asset); resolve() }
    image.onerror = () => { clearTimeout(timer); reject(new Error(`Cannot decode image: ${asset.name}`)) }
    image.src = asset.src
  })))
  await warmImageCache(doc)
}

/** Ensure every used image is decoded before we render frames off-screen. */
export async function preloadImages(doc: SkeletonDoc): Promise<void> {
  await Promise.all(
    doc.images.map(
      (a) =>
        new Promise<void>((res) => {
          const img = new Image()
          img.onload = () => res()
          img.onerror = () => res()
          img.src = a.src
          if (img.complete) res()
        }),
    ),
  )
}


function drawPose(
  ctx: CanvasRenderingContext2D,
  doc: SkeletonDoc,
  anim: Animation | null,
  time: number,
  base: Mat,
  skinId: string | null,
  springOverride?: Map<string, number> | null,
) {
  const world = poseWorld(doc, anim, time, springOverride)
  const slots = orderedSlots(doc.slots, anim, time)
  const clips = new ClipStack(ctx)
  for (const slot of slots) {
    const bw = world.get(slot.boneId)
    if (slot.clip && bw && !slot.hidden) {
      clips.begin(base, bw, slot.clip, ctx.canvas.width, ctx.canvas.height) // clipper draws no image
      clips.endAfter(slot)
      continue
    }
    if (!slot.hidden && bw) {
      const m = multiply(base, multiply(bw, transformToMatrix(slot.offset)))
      const color = resolveColor(anim, slot.id, time, slot.color ?? WHITE)
      const darkColor = resolveDarkColor(anim, slot.id, time, slot.darkColor)
      const skinLayer = resolveSkinLayer(doc, skinId, slot)
      for (const layer of resolveAttachmentLayers(anim, slot.id, time, skinLayer.imageId)) {
        const asset = doc.images.find((i) => i.id === layer.imageId)
        if (!asset) continue
        const rawImg = getImage(asset)
        if (!rawImg) continue
        const img = tintSource(rawImg, asset.width, asset.height, asset.id, color, darkColor)
        // a swap key's own placement wins; else a skin's per-slot placement; else the slot's
        const layerOffset = layer.offset ?? (layer.imageId === skinLayer.imageId ? skinLayer.offset : undefined)
        const lm = layerOffset ? multiply(base, multiply(bw, transformToMatrix(layerOffset))) : m
        ctx.globalAlpha = layer.alpha * color.a
        ctx.globalCompositeOperation = blendOp(slot.blend)
        const md = resolveMeshDraw(doc, anim, slot, layer.imageId, skinLayer.imageId, time, world)
        if (md?.world) {
          drawMesh(ctx, img, asset, { ...md.mesh, vertices: md.vertices }, base, 1)
        } else if (md) {
          const gbw = world.get(md.spaceSlot.boneId)
          const gm = gbw ? multiply(base, multiply(gbw, transformToMatrix(md.spaceSlot.offset))) : lm
          drawMesh(ctx, img, asset, { ...md.mesh, vertices: md.vertices }, gm, 1)
        } else {
          ctx.setTransform(lm[0], lm[1], lm[2], lm[3], lm[4], lm[5])
          ctx.drawImage(img, -asset.width / 2, -asset.height / 2, asset.width, asset.height)
        }
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
      }
    }
    clips.endAfter(slot)
  }
  clips.flush()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

/** Frame size + a world->cell matrix that fits the character with padding. */
function framing(doc: SkeletonDoc, anim: Animation | null, size: number, skinId: string | null, fps = doc.fps ?? 30) {
  const pad = Math.round(size * 0.06)
  const b = animationBounds(doc, anim, skinId, fps)
  const scale = (size - pad * 2) / Math.max(b.w, b.h, 1)
  const cellW = Math.max(1, Math.round(b.w * scale + pad * 2))
  const cellH = Math.max(1, Math.round(b.h * scale + pad * 2))
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const center = (w: number, h: number): Mat => [scale, 0, 0, scale, w / 2 - scale * cx, h / 2 - scale * cy]
  return { cellW, cellH, scale, center }
}

function frameTimes(anim: Animation, fps: number): number[] {
  const count = Math.max(1, Math.round(anim.duration * fps))
  return Array.from({ length: count }, (_, i) => (i / count) * anim.duration)
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Render ONE posed frame to a PNG data URL (no UI chrome) — the agent API's eyes. */
export async function renderFramePng(doc: SkeletonDoc, anim: Animation | null, time: number, size = 512, skinId: string | null = null): Promise<{ dataUrl: string; width: number; height: number }> {
  await prepareAgentImages(doc)
  const { cellW, cellH, center } = framing(doc, anim, size, skinId)
  const canvas = document.createElement('canvas')
  canvas.width = cellW
  canvas.height = cellH
  const ctx = canvas.getContext('2d')!
  drawPose(ctx, doc, anim, time, center(cellW, cellH), skinId, anim ? springSequence(doc, anim, [time])[0] : undefined)
  return { dataUrl: canvas.toDataURL('image/png'), width: cellW, height: cellH }
}

/** Setup artwork and the actual bone segments in one coordinate-labelled agent preview. */
export async function renderRigPng(doc: SkeletonDoc, opts: { size?: number; labels?: boolean } = {}, skinId: string | null = null) {
  const size = opts.size ?? 768
  if (!Number.isInteger(size) || size < 256 || size > 1024) throw new Error('Rig preview size must be an integer from 256 to 1024.')
  if (opts.labels !== undefined && typeof opts.labels !== 'boolean') throw new Error('labels must be true or false.')
  const { inspectRig } = await import('./agentRig')
  const report = inspectRig(doc)
  // The new-bone API uses rest/setup coordinates, so the picture must use those too.
  const setupDoc = { ...doc, ikConstraints: [], pathConstraints: [], transformConstraints: [], sliders: [] }
  await prepareAgentImages(setupDoc)
  const art = animationBounds(setupDoc, null, skinId)
  const points = report.bones.flatMap(b => [b.start, b.end])
  if (Number.isFinite(art.x + art.y + art.w + art.h)) points.push({ x: art.x, y: art.y }, { x: art.x + art.w, y: art.y + art.h })
  if (!points.length) points.push({ x: -50, y: -50 }, { x: 50, y: 50 })
  const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x))
  const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y))
  const scale = (size - 100) / Math.max(maxX - minX, maxY - minY, 1)
  const base: Mat = [scale, 0, 0, scale, size / 2 - scale * (minX + maxX) / 2, size / 2 - scale * (minY + maxY) / 2]
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#11131b'; ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#f6f2e9'; ctx.font = '14px system-ui'; ctx.fillText('Setup rig · +x right · +y down', 14, 23)
  drawPose(ctx, setupDoc, null, 0, base, skinId)
  for (const bone of report.bones) {
    const [sx, sy] = applyToPoint(base, bone.start.x, bone.start.y), [ex, ey] = applyToPoint(base, bone.end.x, bone.end.y)
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineWidth = 5; ctx.strokeStyle = '#11131bcc'; ctx.stroke()
    ctx.lineWidth = 2; ctx.strokeStyle = '#72d6ff'; ctx.stroke()
    for (const [x, y, fill] of [[sx, sy, '#ffd36e'], [ex, ey, '#72d6ff']] as const) {
      ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill()
    }
    if (opts.labels !== false) {
      ctx.font = '11px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = '#11131b'; ctx.strokeText(bone.name, Math.min(size - 100, sx + 7), Math.max(40, sy - 7))
      ctx.fillStyle = '#f6f2e9'; ctx.fillText(bone.name, Math.min(size - 100, sx + 7), Math.max(40, sy - 7))
    }
  }
  ctx.fillStyle = '#adb0bf'; ctx.font = '11px system-ui'; ctx.fillText('Gold: joint start  ·  Blue: bone tip  ·  Rest pose, constraints off', 14, size - 14)
  return { dataUrl: canvas.toDataURL('image/png'), width: size, height: size, worldToImage: base, bones: report.bones,
    coordinates: 'Setup-world pixels. Convert image coordinates through the inverse worldToImage matrix. Artwork includes the active skin; animation, IK and other constraints are disabled in this inspection view.' }
}

/** Render a whole clip to an animated-GIF data URL — lets an agent judge MOTION. */
export async function renderClipGif(doc: SkeletonDoc, anim: Animation, opts: { fps?: number; size?: number; skinId?: string | null } = {}): Promise<{ dataUrl: string; frames: number; width: number; height: number }> {
  await prepareAgentImages(doc)
  const fps = opts.fps ?? 12
  const { cellW, cellH, center } = framing(doc, anim, opts.size ?? 256, opts.skinId ?? null)
  const times = frameTimes(anim, fps)
  const canvas = document.createElement('canvas')
  canvas.width = cellW
  canvas.height = cellH
  const ctx = canvas.getContext('2d')!
  const seq = springSequence(doc, anim, times)
  const frames: GifFrame[] = []
  times.forEach((t, i) => {
    ctx.clearRect(0, 0, cellW, cellH)
    drawPose(ctx, doc, anim, t, center(cellW, cellH), opts.skinId ?? null, seq[i])
    frames.push({ data: ctx.getImageData(0, 0, cellW, cellH).data, delayMs: 1000 / fps })
  })
  const blob = encodeGif(cellW, cellH, frames)
  const dataUrl = await new Promise<string>((res) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.readAsDataURL(blob)
  })
  return { dataUrl, frames: frames.length, width: cellW, height: cellH }
}

/** Sampled poses use one camera, include loop endpoints, and report painted pixels at frame edges. */
export async function renderContactSheet(doc: SkeletonDoc, anim: Animation, opts: { samples?: number; size?: number; skinId?: string | null } = {}) {
  await prepareAgentImages(doc)
  const samples = Math.max(2, Math.min(24, Math.round(opts.samples ?? 8)))
  const size = Math.max(64, Math.min(512, Math.round(opts.size ?? 256)))
  const skinId = opts.skinId ?? null
  const { cellW, cellH, center } = framing(doc, anim, size, skinId)
  const cols = Math.min(4, samples), labelH = 24
  const out = document.createElement('canvas')
  out.width = cols * cellW; out.height = Math.ceil(samples / cols) * (cellH + labelH)
  const ctx = out.getContext('2d')!
  const frame = document.createElement('canvas'); frame.width = cellW; frame.height = cellH
  const fc = frame.getContext('2d', { willReadFrequently: true })!
  const times = Array.from({ length: samples }, (_, i) => i * anim.duration / (samples - 1))
  const springs = springSequence(doc, anim, times)
  const edgeFrames: number[] = [], emptyFrames: number[] = []
  times.forEach((t, i) => {
    fc.clearRect(0, 0, cellW, cellH)
    drawPose(fc, doc, anim, t, center(cellW, cellH), skinId, springs[i])
    const pixels = fc.getImageData(0, 0, cellW, cellH).data
    let painted = false, edge = false
    for (let y = 0; y < cellH; y++) for (let x = 0; x < cellW; x++) if (pixels[(y * cellW + x) * 4 + 3] > 8) {
      painted = true
      if (x === 0 || y === 0 || x === cellW - 1 || y === cellH - 1) edge = true
    }
    if (!painted) emptyFrames.push(t)
    if (edge) edgeFrames.push(t)
    const x = i % cols * cellW, y = Math.floor(i / cols) * (cellH + labelH)
    ctx.fillStyle = '#202733'; ctx.fillRect(x, y, cellW, cellH + labelH)
    ctx.drawImage(frame, x, y)
    ctx.fillStyle = '#ffffff'; ctx.font = '12px sans-serif'; ctx.fillText(`${t.toFixed(3)}s${edge ? ' · edge' : ''}`, x + 8, y + cellH + 16)
  })
  return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height, times,
    edgeFrames, emptyFrames, framing: 'One auto-fit camera across the clip. Edge warnings indicate possible clipping, not a fixed game viewport.' }
}

/** Export every frame tiled into one PNG sprite sheet. */
export async function exportSpriteSheet(doc: SkeletonDoc, anim: Animation, opts: ExportOpts) {
  await prepareAgentImages(doc)
  const { cellW, cellH, center } = framing(doc, anim, opts.size, opts.skinId ?? null, opts.fps)
  const times = frameTimes(anim, opts.fps)
  const seq = springSequence(doc, anim, times)
  const cols = Math.ceil(Math.sqrt(times.length))
  const rows = Math.ceil(times.length / cols)
  const sheet = document.createElement('canvas')
  sheet.width = cols * cellW
  sheet.height = rows * cellH
  const ctx = sheet.getContext('2d')!
  if (opts.background) {
    ctx.fillStyle = opts.background
    ctx.fillRect(0, 0, sheet.width, sheet.height)
  }
  for (let i = 0; i < times.length; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    const m = center(cellW, cellH)
    drawPose(ctx, doc, anim, times[i], [m[0], m[1], m[2], m[3], m[4] + col * cellW, m[5] + row * cellH], opts.skinId ?? null, seq[i])
    if (i % 4 === 3) await new Promise((r) => setTimeout(r))
  }
  await new Promise<void>((res) =>
    sheet.toBlob((b) => {
      if (b) download(b, `${doc.name || 'animation'}_sheet.png`)
      res()
    }, 'image/png'),
  )
  download(new Blob([JSON.stringify({image: `${doc.name || 'animation'}_sheet.png`, fps: opts.fps, frames: times.map((time, i) => ({index:i, time, x:(i%cols)*cellW, y:Math.floor(i/cols)*cellH, width:cellW, height:cellH})), columns:cols, rows, cellWidth:cellW, cellHeight:cellH}, null, 2)], {type:'application/json'}), `${doc.name || 'animation'}_sheet.json`)
  return { cols, rows, frames: times.length, cellW, cellH }
}

/** Several clips drawn at ONE scale into same-size cells, one sheet per clip, so a character's moves
 * line up frame to frame (Sprite Puppeteer, game engines). `pivot` is the skeleton origin (the feet
 * on a Spine-style rig) inside a cell. Loops stop one frame short of the end (it equals frame 0);
 * one-shots include their last pose. */
export async function renderClipSheets(
  doc: SkeletonDoc,
  clips: { anim: Animation; loop: boolean }[],
  opts: { size: number; fps: number; skinId?: string | null; maxCols?: number; onProgress?: (done: number, total: number) => void },
): Promise<{ cellW: number; cellH: number; pivot: [number, number]; sheets: { anim: Animation; loop: boolean; png: Blob; frames: number; cols: number; rows: number; width: number; height: number }[] }> {
  await prepareAgentImages(doc)
  const skinId = opts.skinId ?? null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const b of [animationBounds(doc, null, skinId, opts.fps), ...clips.map((c) => animationBounds(doc, c.anim, skinId, opts.fps))]) {
    minX = Math.min(minX, b.x); minY = Math.min(minY, b.y); maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h)
  }
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY)
  const pad = Math.max(2, Math.round(opts.size * 0.04))
  const scale = (opts.size - pad * 2) / Math.max(w, h)
  const cellW = Math.max(1, Math.round(w * scale + pad * 2))
  const cellH = Math.max(1, Math.round(h * scale + pad * 2))
  const ox = pad - minX * scale, oy = pad - minY * scale
  const total = clips.reduce((n, c) => n + Math.max(1, Math.round(c.anim.duration * opts.fps)) + (c.loop ? 0 : 1), 0)
  let done = 0
  const sheets = []
  for (const { anim, loop } of clips) {
    const count = Math.max(1, Math.round(anim.duration * opts.fps))
    const times = loop ? frameTimes(anim, opts.fps) : Array.from({ length: count + 1 }, (_, i) => (i / count) * anim.duration)
    const seq = springSequence(doc, anim, times)
    const cols = Math.min(times.length, opts.maxCols ?? 12)
    const rows = Math.ceil(times.length / cols)
    const sheet = document.createElement('canvas')
    sheet.width = cols * cellW
    sheet.height = rows * cellH
    const ctx = sheet.getContext('2d')!
    for (let i = 0; i < times.length; i++) {
      const cx = (i % cols) * cellW, cy = Math.floor(i / cols) * cellH
      ctx.save()
      ctx.beginPath(); ctx.rect(cx, cy, cellW, cellH); ctx.clip() // a limb flung past the bounds must not bleed into the next cell
      drawPose(ctx, doc, anim, times[i], [scale, 0, 0, scale, cx + ox, cy + oy], skinId, seq[i])
      ctx.restore()
      opts.onProgress?.(++done, total)
      if (i % 4 === 3) await new Promise((r) => setTimeout(r))
    }
    const png = await new Promise<Blob>((res, rej) => sheet.toBlob((b) => (b ? res(b) : rej(new Error('The sheet could not be encoded'))), 'image/png'))
    sheets.push({ anim, loop, png, frames: times.length, cols, rows, width: sheet.width, height: sheet.height })
  }
  return { cellW, cellH, pivot: [Math.round(ox), Math.round(oy)], sheets }
}

/** Export an animated GIF (one full loop). */
export async function exportGif(doc: SkeletonDoc, anim: Animation, opts: ExportOpts) {
  await prepareAgentImages(doc)
  const { cellW, cellH, center } = framing(doc, anim, opts.size, opts.skinId ?? null, opts.fps)
  const times = frameTimes(anim, opts.fps)
  const canvas = document.createElement('canvas')
  canvas.width = cellW
  canvas.height = cellH
  const ctx = canvas.getContext('2d')!
  const delayMs = 1000 / opts.fps
  const seq = springSequence(doc, anim, times)
  const frames: GifFrame[] = []
  for (let i = 0; i < times.length; i++) {
    ctx.clearRect(0, 0, cellW, cellH)
    if (opts.background) {
      ctx.fillStyle = opts.background
      ctx.fillRect(0, 0, cellW, cellH)
    }
    drawPose(ctx, doc, anim, times[i], center(cellW, cellH), opts.skinId ?? null, seq[i])
    frames.push({ data: ctx.getImageData(0, 0, cellW, cellH).data, delayMs })
    // yield every few frames so big exports don't freeze the page while rasterizing
    if (i % 4 === 3) await new Promise((r) => setTimeout(r))
  }
  const blob = encodeGif(cellW, cellH, frames)
  download(blob, `${doc.name || 'animation'}.gif`)
  return { frames: frames.length, w: cellW, h: cellH, bytes: blob.size }
}

/** Export a WebM video. Recording is wall-clock (MediaRecorder), but the CONTENT is sampled
 * deterministically: the same exact frame times and fixed-step spring simulation as the GIF
 * export, so the video matches what the editor plays — a slow machine can at worst show a
 * frame slightly late, never a wrongly-sampled pose, a skipped spring step, or a start flash. */
export async function exportWebM(doc: SkeletonDoc, anim: Animation, opts: ExportOpts) {
  await prepareAgentImages(doc)
  const { cellW, cellH, center } = framing(doc, anim, opts.size, opts.skinId ?? null, opts.fps)
  const canvas = document.createElement('canvas')
  canvas.width = cellW
  canvas.height = cellH
  const ctx = canvas.getContext('2d')!
  const base = center(cellW, cellH)
  const times = frameTimes(anim, opts.fps)
  const seq = springSequence(doc, anim, times)
  // MediaRecorder WebM carries NO alpha: "transparent" would premultiply additive glows into
  // dark fringes and play on black anyway — composite on an opaque background instead.
  const bg = opts.background || '#000000'
  const drawFrame = (i: number) => {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, cellW, cellH)
    drawPose(ctx, doc, anim, times[i], base, opts.skinId ?? null, seq[i])
  }
  drawFrame(0) // the first frame must be on the canvas BEFORE recording starts (no blank flash)
  const stream = canvas.captureStream(opts.fps)
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm'
  const rec = new MediaRecorder(stream, { mimeType: mime })
  const chunks: BlobPart[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const done = new Promise<Blob>((res) => {
    rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' }))
  })
  rec.start()
  await new Promise<void>((resolve) => {
    const t0 = performance.now()
    let shown = 0
    const frameDur = anim.duration / times.length
    const tick = () => {
      const elapsed = (performance.now() - t0) / 1000
      const due = Math.min(times.length - 1, Math.floor(elapsed / frameDur))
      if (due > shown) {
        shown = due
        drawFrame(due)
      }
      // hold the LAST frame for its full duration before stopping, so the loop reads complete
      if (elapsed >= anim.duration + frameDur * 0.5) resolve()
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  rec.stop()
  const blob = await done
  download(blob, `${doc.name || 'animation'}.webm`)
  return { bytes: blob.size, w: cellW, h: cellH }
}

/** Pack all images into a single atlas PNG + a coordinates JSON. */
/** Tight alpha bounding box of a loaded image (the non-transparent region). */
function alphaBounds(img: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, w, h).data
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w, h } // fully transparent → keep full (avoid 0-size)
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

export async function exportAtlas(doc: SkeletonDoc, padding = 2, trim = true, scale = 1) {
  await prepareAgentImages(doc)
  // trim transparent margins off each part so the atlas only packs used pixels
  const trims = new Map<string, { x: number; y: number; w: number; h: number }>()
  let savedPx = 0
  const packItems = doc.images.map((asset) => {
    const img = trim && getImage(asset)
    const tb = img ? alphaBounds(img, asset.width, asset.height) : { x: 0, y: 0, w: asset.width, h: asset.height }
    trims.set(asset.id, tb)
    savedPx += asset.width * asset.height - tb.w * tb.h
    return { ...asset, width: tb.w, height: tb.h }
  })
  // pack in logical (1×) px, then scale the whole atlas up for retina output
  const layout = packImages(packItems, padding)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(layout.width * scale)
  canvas.height = Math.ceil(layout.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const p of layout.placements) {
    const asset = doc.images.find((i) => i.id === p.id)
    const img = asset && getImage(asset)
    const tb = trims.get(p.id)!
    if (!img) continue
    // crop to the used region, bleed its edge colour into the `padding` ring (no
    // dark fringe at the seams), then place it scaled. The art still lands at p.x/p.y.
    const crop = document.createElement('canvas')
    crop.width = tb.w
    crop.height = tb.h
    crop.getContext('2d')!.drawImage(img, tb.x, tb.y, tb.w, tb.h, 0, 0, tb.w, tb.h)
    const tile = extrudeTile(crop, tb.w, tb.h, padding)
    ctx.drawImage(
      tile,
      (p.x - padding) * scale, (p.y - padding) * scale,
      (tb.w + padding * 2) * scale, (tb.h + padding * 2) * scale,
    )
  }
  const suffix = scale !== 1 ? `@${scale}x` : ''
  const name = doc.name || 'atlas'
  const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  // toBlob yields null when the canvas exceeds the browser's size limit — that must be a
  // visible failure, not a "success" that ships the JSON with no PNG
  if (!png) {
    throw new Error(
      `Atlas is too large to render (${canvas.width}×${canvas.height}px). ` +
        'Lower the export scale, or use the Spine export — it splits large atlases into pages.',
    )
  }
  download(png, `${name}_atlas${suffix}.png`)
  const meta = {
    atlas: `${name}_atlas${suffix}.png`,
    scale, // multiply logical coords by this to get atlas pixels
    size: { w: canvas.width, h: canvas.height },
    frames: layout.placements.map((p) => {
      const asset = doc.images.find((i) => i.id === p.id)!
      const tb = trims.get(p.id)!
      // x/y/w/h = packed region (atlas px); offset/sourceSize (logical px) let a runtime
      // place the trimmed sprite back into its original footprint
      return {
        name: p.name,
        id: p.id,
        x: Math.round(p.x * scale),
        y: Math.round(p.y * scale),
        w: Math.round(p.w * scale),
        h: Math.round(p.h * scale),
        offset: { x: tb.x, y: tb.y },
        sourceSize: { w: asset.width, h: asset.height },
      }
    }),
  }
  download(new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }), `${name}_atlas${suffix}.json`)
  return {
    width: canvas.width,
    height: canvas.height,
    count: layout.placements.length,
    bytes: png.size,
    trimmedPx: savedPx,
  }
}

export interface HtmlExportOpts {
  animation?: string | null // default clip (name or id); null = first
  background: string | null // null = transparent (checkerboard shows through)
  loop: boolean
  autoplay: boolean
  controls: boolean // show the play/clip/speed bar
  speed: number
  width: number
  height: number
  skinId?: string | null
  title?: string
}

/** JSON-encode for safe inlining inside a <script> tag (no </script> break-out, no
 * U+2028/2029 which are invalid in JS string literals). */
function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** Build a self-contained HTML page that plays the document with the embedded runtime.
 * Everything — runtime engine, skeleton data, and images (already data URLs) — is inline,
 * so the single .html file opens with no server, no assets, no dependencies. */
export function buildPlayerHtml(doc: SkeletonDoc, opts: HtmlExportOpts): string {
  const title = (opts.title || doc.name || 'Animation').toString()
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
  const playerOpts = {
    animation: opts.animation ?? null,
    loop: opts.loop,
    speed: opts.speed,
    autoplay: opts.autoplay,
    background: opts.background,
    skin: opts.skinId ?? null,
    controls: opts.controls,
    width: opts.width,
    height: opts.height,
  }
  // Whether to render the checkerboard (only meaningful when the bg is transparent).
  const checker = opts.background === null
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; font: 14px/1.4 system-ui, -apple-system, Segoe UI, sans-serif;
    background: #0e1218; color: #d7dde6; display: flex; flex-direction: column; align-items: center;
    justify-content: center; gap: 14px; padding: 20px; }
  h1 { font-size: 15px; margin: 0; font-weight: 600; letter-spacing: .2px; }
  #stage { ${checker ? 'background: repeating-conic-gradient(#1a1f28 0% 25%, #161b22 0% 50%) 50% / 22px 22px;' : ''}
    border: 1px solid #2a3340; border-radius: 10px; max-width: 100%; height: auto; touch-action: none; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; max-width: 640px; }
  button, select, label.row { background: #1c2531; color: #d7dde6; border: 1px solid #2a3340; border-radius: 6px;
    padding: 6px 11px; font: inherit; cursor: pointer; }
  label.row { cursor: default; display: inline-flex; gap: 7px; align-items: center; }
  button.on { background: #4f93f7; color: #08111f; border-color: #4f93f7; }
  button:hover:not(.on), select:hover { background: #243042; }
  input[type='range'] { width: 110px; accent-color: #4f93f7; }
  .credit { color: #5a6675; font-size: 11px; }
  .credit a { color: #7a8699; }
</style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <canvas id="stage"></canvas>
  ${opts.controls ? '<div class="controls" id="clips"></div>\n  <div class="controls" id="bar"></div>' : ''}
  <div class="credit">Made with <a href="https://www.keyframe.it.com" target="_blank" rel="noopener">◆ Keyframe.it</a> — free 2D skeletal animation in your browser</div>
<script>${runtimeSrc}</script>
<script>
(function () {
  var DOC = ${inlineJson(doc)};
  var OPTS = ${inlineJson(playerOpts)};
  var canvas = document.getElementById('stage');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(OPTS.width * dpr);
  canvas.height = Math.round(OPTS.height * dpr);
  canvas.style.width = OPTS.width + 'px';
  canvas.style.height = OPTS.height + 'px';
  var loop = OPTS.loop, playing = OPTS.autoplay;

  SpineStudioRuntime.createPlayer(canvas, DOC, {
    animation: OPTS.animation || undefined,
    loop: loop, speed: OPTS.speed, autoplay: OPTS.autoplay,
    background: OPTS.background, skin: OPTS.skin, fit: 'contain'
  }).then(function (player) {
    window.__player = player;
    if (!OPTS.controls) return;

    var clipsEl = document.getElementById('clips');
    var barEl = document.getElementById('bar');
    var current = OPTS.animation || (DOC.animations[0] && (DOC.animations[0].name));

    function mk(tag, txt, cls) { var e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; }

    // configured crossfade (mix) time, in seconds, for a from->to clip switch (by name)
    function animId(nm) { var a = (DOC.animations || []).find(function (x) { return x.name === nm; }); return a && a.id; }
    function mixSecs(fromName, toName) {
      var fi = animId(fromName), ti = animId(toName);
      var o = (DOC.mixes || []).find(function (m) { return m.from === fi && m.to === ti; });
      return o ? o.duration : (DOC.mixDefault || 0);
    }

    // one button per clip
    (DOC.animations || []).forEach(function (a) {
      var b = mk('button', a.name, a.name === current ? 'on' : '');
      b.onclick = function () {
        var d = mixSecs(current, a.name);
        if (d > 0 && player.crossfade) player.crossfade(a.name, d); else player.setAnimation(a.name);
        player.play(); playing = true; current = a.name;
        Array.prototype.forEach.call(clipsEl.children, function (c) { c.classList.toggle('on', c === b); });
        setPlay();
      };
      clipsEl.appendChild(b);
    });
    if (clipsEl.children.length < 2) clipsEl.style.display = 'none';

    var playBtn = mk('button', '', playing ? 'on' : '');
    function setPlay() { playBtn.textContent = playing ? '⏸ Pause' : '▶ Play'; playBtn.classList.toggle('on', playing); }
    setPlay();
    playBtn.onclick = function () { playing = !playing; playing ? player.play() : player.pause(); setPlay(); };
    barEl.appendChild(playBtn);

    var loopBtn = mk('button', '🔁 Loop', loop ? 'on' : '');
    loopBtn.onclick = function () { loop = !loop; player.setLoop(loop); loopBtn.classList.toggle('on', loop); };
    barEl.appendChild(loopBtn);

    var speedLbl = mk('label', null, 'row'); speedLbl.appendChild(document.createTextNode('Speed'));
    var speed = mk('input'); speed.type = 'range'; speed.min = '0.1'; speed.max = '2'; speed.step = '0.1'; speed.value = String(OPTS.speed);
    var speedVal = mk('span', OPTS.speed.toFixed(1) + '×');
    speed.oninput = function () { speedVal.textContent = (+speed.value).toFixed(1) + '×'; player.setSpeed(+speed.value); };
    speedLbl.appendChild(speed); speedLbl.appendChild(speedVal); barEl.appendChild(speedLbl);

    // skin switcher (only if the doc ships more than the base skin)
    if (DOC.skins && DOC.skins.length) {
      var sel = mk('select');
      sel.appendChild(new Option('Base skin', ''));
      DOC.skins.forEach(function (s) { sel.appendChild(new Option(s.name || s.id, s.id)); });
      sel.value = OPTS.skin || '';
      sel.onchange = function () { player.setSkin(sel.value || null); };
      barEl.appendChild(sel);
    }
  });
})();
</script>
</body>
</html>`
}

/** Export the document as a single, self-contained .html file (downloads it). */
export async function exportHtml(doc: SkeletonDoc, opts: HtmlExportOpts) {
  const html = buildPlayerHtml(doc, opts)
  const blob = new Blob([html], { type: 'text/html' })
  const name = (doc.name || 'animation').replace(/[\\/:*?"<>|]+/g, '').trim() || 'animation'
  download(blob, `${name}.html`)
  return { bytes: blob.size, animations: doc.animations.length, images: doc.images.length }
}

/** Draw a single slot (mesh/rotation-aware, setup pose) onto a fresh canvas, then return a
 * tightly-cropped layer canvas + its top-left position. Null if it has no visible pixels. */
function rasterizeSlot(
  doc: SkeletonDoc,
  slot: SkeletonDoc['slots'][number],
  world: Map<string, Mat>,
  base: Mat,
  W: number,
  H: number,
  skinId: string | null,
): { canvas: HTMLCanvasElement; left: number; top: number } | null {
  const imageId = resolveImageId(doc, skinId, slot)
  if (!imageId) return null
  const asset = doc.images.find((i) => i.id === imageId)
  if (!asset) return null
  const img = getImage(asset)
  if (!img) return null
  const bw = world.get(slot.boneId)
  if (!bw) return null
  const full = document.createElement('canvas')
  full.width = W
  full.height = H
  const ctx = full.getContext('2d')!
  const m = multiply(base, multiply(bw, transformToMatrix(slot.offset)))
  if (slot.mesh?.weights) {
    drawMesh(ctx, img, asset, { ...slot.mesh, vertices: skinVertices(slot.mesh.weights, world) }, base, 1)
  } else if (slot.mesh) {
    const verts = resolveDeformPosed(doc, null, slot.id, 0, slot.mesh.vertices)
    drawMesh(ctx, img, asset, { ...slot.mesh, vertices: verts }, m, 1)
  } else {
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
    ctx.drawImage(img, -asset.width / 2, -asset.height / 2, asset.width, asset.height)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }
  const tb = alphaBounds(full, W, H)
  if (tb.w < 1 || tb.h < 1) return null
  const layer = document.createElement('canvas')
  layer.width = tb.w
  layer.height = tb.h
  layer.getContext('2d')!.drawImage(full, tb.x, tb.y, tb.w, tb.h, 0, 0, tb.w, tb.h)
  return { canvas: layer, left: tb.x, top: tb.y }
}

/** Build a layered PSD (setup pose) — one positioned layer per part + a flattened composite.
 * Returns the encoded bytes. ag-psd is imported on demand so it stays out of the main bundle. */
export async function buildLayeredPsd(doc: SkeletonDoc, opts: { skinId?: string | null } = {}) {
  await warmImageCache(doc) // rasterizeSlot reads the shared cache via getImage
  const skinId = opts.skinId ?? null
  const b = animationBounds(doc, null, skinId) // setup pose only
  const pad = 8
  const W = Math.max(1, Math.ceil(b.w) + pad * 2)
  const H = Math.max(1, Math.ceil(b.h) + pad * 2)
  const base: Mat = [1, 0, 0, 1, pad - b.x, pad - b.y]
  const world = poseWorld(doc, null, 0)
  const slots = [...doc.slots].sort((a, b) => a.order - b.order)
  const children: { name: string; canvas: HTMLCanvasElement; left: number; top: number }[] = []
  for (const slot of slots) {
    if (slot.hidden) continue
    const r = rasterizeSlot(doc, slot, world, base, W, H, skinId)
    if (r) children.push({ name: slot.name, canvas: r.canvas, left: r.left, top: r.top })
  }
  // flattened composite for the PSD's merged preview
  const comp = document.createElement('canvas')
  comp.width = W
  comp.height = H
  drawPose(comp.getContext('2d')!, doc, null, 0, base, skinId)

  const { writePsd } = await import('ag-psd')
  const buffer = writePsd({ width: W, height: H, children, canvas: comp })
  return { buffer, layers: children.length, width: W, height: H }
}

/** Export the character as a layered .psd (downloads it). */
export async function exportLayeredPsd(doc: SkeletonDoc, opts: { skinId?: string | null } = {}) {
  const { buffer, layers, width, height } = await buildLayeredPsd(doc, opts)
  const name = (doc.name || 'character').replace(/[\\/:*?"<>|]+/g, '').trim() || 'character'
  download(new Blob([buffer], { type: 'image/vnd.adobe.photoshop' }), `${name}.psd`)
  return { layers, width, height, bytes: buffer.byteLength }
}
