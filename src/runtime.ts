// Standalone runtime player. Loads a saved SkeletonDoc (the editor's JSON) and
// plays its animations on a canvas — no editor, no React, no store. Reuses the
// same pose/skin/mesh engine the editor renders with, so playback matches.
//
//   import { createPlayer } from 'spine-studio/runtime'
//   const player = await createPlayer(canvas, doc, { animation: 'idle' })
//   player.play()

import type { AnimEvent, Animation, ImageAsset, SkeletonDoc, Slot } from './types'
import {
  applySlidersToLocals,
  applyTransformConstraints,
  computeWorldMatrices,
  constrainedLocals,
  meshGeometry,
  orderedSlots,
  poseWorld,
  resolveAttachmentLayers,
  resolveBlendedLocals,
  resolveColor,
  resolveDeformPosed,
  WHITE,
  type PoseInput,
} from './engine/pose'
import { stepSprings, type SpringState } from './engine/physics'
import { blendOp, tintSource } from './engine/tint'
import { skinVertices } from './engine/skin'
import { drawMesh } from './engine/mesh'
import { ClipStack } from './engine/clip'
import { applyToPoint, multiply, transformToMatrix, type Mat } from './math'

export interface PlayerOptions {
  animation?: string // animation name or id; defaults to the first
  loop?: boolean // default true
  speed?: number // default 1
  autoplay?: boolean // default false
  background?: string | null // null = transparent
  skin?: string | null // skin id, or null for base
  fit?: 'contain' | 'none' // 'contain' (default) auto-frames the character
  padding?: number // fraction of the canvas to leave as margin (default 0.08)
  /** Fired as playback crosses an animation event (footstep, sfx, …). */
  onEvent?: (name: string, event: AnimEvent, animationName: string) => void
}

export interface Player {
  play(): void
  pause(): void
  stop(): void // pause and rewind to 0
  seek(time: number): void
  setAnimation(nameOrId: string): void
  /** Smoothly crossfade to another animation over `duration` seconds. */
  crossfade(nameOrId: string, duration?: number): void
  /** Instantly blend the base toward a target by `mix` (0..1) — for manual control. */
  mixTo(nameOrId: string, mix: number): void
  /** Set an additive layer (an offset pose added on top), or clear it with null. */
  setLayer(nameOrId: string | null, weight?: number): void
  setSpeed(x: number): void
  setLoop(loop: boolean): void
  setSkin(skinId: string | null): void
  get time(): number
  get playing(): boolean
  destroy(): void
}

function resolveImageId(doc: SkeletonDoc, skinId: string | null, slot: Slot): string | null {
  if (skinId) {
    const skin = doc.skins?.find((s) => s.id === skinId)
    if (skin && Object.prototype.hasOwnProperty.call(skin.attachments, slot.id)) {
      return skin.attachments[slot.id]
    }
  }
  return slot.imageId
}

function loadImages(doc: SkeletonDoc): Promise<Map<string, HTMLImageElement>> {
  const map = new Map<string, HTMLImageElement>()
  return Promise.all(
    doc.images.map(
      (a) =>
        new Promise<void>((res) => {
          const img = new Image()
          img.onload = () => {
            map.set(a.id, img)
            res()
          }
          img.onerror = () => res()
          img.src = a.src
        }),
    ),
  ).then(() => map)
}

interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

function poseBounds(doc: SkeletonDoc, anim: Animation | null, skinId: string | null): Bounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const samples = anim ? 12 : 1
  for (let i = 0; i < samples; i++) {
    const t = anim ? (i / Math.max(1, samples - 1)) * anim.duration : 0
    const world = poseWorld(doc, anim, t)
    for (const slot of doc.slots) {
      if (slot.hidden) continue
      const imageId = resolveAttachmentLayers(anim, slot.id, t, resolveImageId(doc, skinId, slot))[0]?.imageId
      if (!imageId) continue
      const asset = doc.images.find((im) => im.id === imageId)
      const bw = asset && world.get(slot.boneId)
      if (!asset || !bw) continue
      const offset = multiply(bw, transformToMatrix(slot.offset))
      const hw = asset.width / 2
      const hh = asset.height / 2
      for (const [cx, cy] of [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
      ]) {
        const [x, y] = applyToPoint(offset, cx, cy)
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  if (!isFinite(minX)) return { x: -50, y: -50, w: 100, h: 100 }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** Create a player bound to a canvas. Resolves once images are decoded. */
export async function createPlayer(
  canvas: HTMLCanvasElement,
  doc: SkeletonDoc,
  options: PlayerOptions = {},
): Promise<Player> {
  const ctx = canvas.getContext('2d')!
  const images = await loadImages(doc)

  let loop = options.loop ?? true
  let speed = options.speed ?? 1
  let skinId = options.skin ?? null
  const fit = options.fit ?? 'contain'
  const padding = options.padding ?? 0.08
  const bg = options.background ?? null
  const onEvent = options.onEvent

  // fire every event occurrence whose time falls in the window the playhead just swept
  // (handles looping/wrap via modular occurrences; `to` may exceed the clip duration)
  const fireEvents = (a: Animation, from: number, to: number) => {
    if (!onEvent || !a.events?.length || a.duration <= 0 || to === from) return
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)
    for (const ev of a.events) {
      let t = ev.time + (Math.floor((lo - ev.time) / a.duration) + 1) * a.duration
      for (let guard = 0; t <= hi + 1e-9 && guard < 1000; guard++, t += a.duration) {
        if (t > lo + 1e-9) onEvent(ev.name, ev, a.name)
      }
    }
  }

  let anim: Animation | null =
    doc.animations.find((a) => a.id === options.animation || a.name === options.animation) ??
    doc.animations[0] ??
    null

  // crossfade target + additive layer (both optional)
  let fade: { anim: Animation; time: number; t: number; duration: number } | null = null
  let layer: { anim: Animation; time: number; weight: number } | null = null

  const findAnim = (nameOrId: string) =>
    doc.animations.find((a) => a.id === nameOrId || a.name === nameOrId) ?? null

  const buildWorld = (baseTime: number) => {
    const inputs: PoseInput[] = [{ anim, time: baseTime, weight: 1 }]
    if (fade) inputs.push({ anim: fade.anim, time: fade.time, weight: Math.min(1, fade.t / fade.duration) })
    if (layer && layer.weight > 0)
      inputs.push({ anim: layer.anim, time: layer.time, weight: layer.weight, additive: true })
    if (inputs.length === 1) return poseWorld(doc, anim, baseTime, springOverride) // single anim → keep path constraints + autosway
    let blended = applySlidersToLocals(doc, anim, baseTime, resolveBlendedLocals(doc.bones, inputs))
    let w = computeWorldMatrices(doc.bones, blended)
    const tc = applyTransformConstraints(doc, anim, baseTime, blended, w)
    if (tc !== blended) {
      blended = tc
      w = computeWorldMatrices(doc.bones, blended)
    }
    return w
  }

  let base: Mat = [1, 0, 0, 1, 0, 0]
  const reframe = () => {
    if (fit === 'none') {
      base = [1, 0, 0, 1, canvas.width / 2, canvas.height / 2]
      return
    }
    const b = poseBounds(doc, anim, skinId)
    const pad = Math.min(canvas.width, canvas.height) * padding
    const scale = Math.min(
      (canvas.width - pad * 2) / Math.max(1, b.w),
      (canvas.height - pad * 2) / Math.max(1, b.h),
    )
    const cx = b.x + b.w / 2
    const cy = b.y + b.h / 2
    base = [scale, 0, 0, scale, canvas.width / 2 - scale * cx, canvas.height / 2 - scale * cy]
  }
  reframe()

  const drawFrame = (t: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (bg) {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    const world = buildWorld(t)
    const slots = orderedSlots(doc.slots, anim, t)
    const clips = new ClipStack(ctx)
    for (const slot of slots) {
      const bw = world.get(slot.boneId)
      if (slot.clip && bw && !slot.hidden) {
        clips.begin(base, bw, slot.clip, canvas.width, canvas.height) // clipper draws no image
        clips.endAfter(slot)
        continue
      }
      if (!slot.hidden && bw) {
        const m = multiply(base, multiply(bw, transformToMatrix(slot.offset)))
        const color = resolveColor(anim, slot.id, t, slot.color ?? WHITE)
        for (const layer of resolveAttachmentLayers(anim, slot.id, t, resolveImageId(doc, skinId, slot))) {
          const asset = doc.images.find((im) => im.id === layer.imageId)
          const rawImg = images.get(layer.imageId)
          if (!asset || !rawImg) continue
          const img = tintSource(rawImg, asset.width, asset.height, asset.id, color)
          const lm = layer.offset ? multiply(base, multiply(bw, transformToMatrix(layer.offset))) : m
          ctx.globalAlpha = layer.alpha * color.a
          ctx.globalCompositeOperation = blendOp(slot.blend)
          const geo = meshGeometry(doc, slot)
          if (geo?.mesh.weights) {
            drawMesh(ctx, img, asset, { ...geo.mesh, vertices: skinVertices(geo.mesh.weights, world) }, base, 1)
          } else if (geo) {
            const gbw = world.get(geo.slot.boneId)
            const gm = gbw ? multiply(base, multiply(gbw, transformToMatrix(geo.slot.offset))) : lm
            const verts = resolveDeformPosed(doc, anim, geo.slot.id, t, geo.mesh.vertices)
            drawMesh(ctx, img, asset, { ...geo.mesh, vertices: verts }, gm, 1)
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

  let time = 0
  let playing = false
  let raf = 0
  let last = 0
  // autosway: spring physics, stepped each frame during playback
  const hasSprings = doc.bones.some((b) => b.spring)
  const springState = new Map<string, SpringState>()
  let springOverride: Map<string, number> | null = null

  const tick = (now: number) => {
    const dt = last ? (now - last) / 1000 : 0
    last = now
    const adv = dt * speed
    if (hasSprings && adv > 0) springOverride = stepSprings(doc, constrainedLocals(doc, anim, time), springState, adv, time)
    if (anim && anim.duration > 0) {
      const raw = time + adv
      fireEvents(anim, time, raw) // events crossed this frame (before wrapping)
      let nt = raw
      if (nt > anim.duration) nt = loop ? nt % anim.duration : anim.duration
      if (nt < 0) nt = loop ? ((nt % anim.duration) + anim.duration) % anim.duration : 0
      time = nt
    }
    if (fade) {
      fade.time = fade.anim.duration > 0 ? (fade.time + adv) % fade.anim.duration : 0
      fade.t += dt
      if (fade.t >= fade.duration) {
        // transition complete — the target becomes the base
        anim = fade.anim
        time = fade.time
        fade = null
      }
    }
    if (layer) layer.time = layer.anim.duration > 0 ? (layer.time + adv) % layer.anim.duration : 0
    drawFrame(time)
    if (playing) raf = requestAnimationFrame(tick)
  }

  drawFrame(0)
  if (options.autoplay) {
    playing = true
    last = 0
    raf = requestAnimationFrame(tick)
  }

  return {
    play() {
      if (playing) return
      playing = true
      last = 0
      raf = requestAnimationFrame(tick)
    },
    pause() {
      playing = false
      cancelAnimationFrame(raf)
    },
    stop() {
      playing = false
      cancelAnimationFrame(raf)
      time = 0
      drawFrame(0)
    },
    seek(t) {
      time = Math.max(0, t)
      drawFrame(time)
    },
    setAnimation(nameOrId) {
      const next = findAnim(nameOrId)
      if (next) {
        anim = next
        fade = null
        time = 0
        reframe()
        drawFrame(0)
      }
    },
    crossfade(nameOrId, duration = 0.3) {
      const next = findAnim(nameOrId)
      if (next && next !== anim) fade = { anim: next, time: 0, t: 0, duration: Math.max(0.001, duration) }
    },
    mixTo(nameOrId, mix) {
      const next = findAnim(nameOrId)
      if (!next) return
      const m = Math.max(0, Math.min(1, mix))
      // represent an instantaneous blend as a fade frozen at `mix`
      fade = { anim: next, time, t: m, duration: 1 }
      drawFrame(time)
    },
    setLayer(nameOrId, weight = 1) {
      if (!nameOrId) {
        layer = null
      } else {
        const a = findAnim(nameOrId)
        if (a) layer = { anim: a, time: 0, weight: Math.max(0, Math.min(1, weight)) }
      }
      drawFrame(time)
    },
    setSpeed(x) {
      speed = x
    },
    setLoop(v) {
      loop = v
    },
    setSkin(id) {
      skinId = id
      reframe()
      drawFrame(time)
    },
    get time() {
      return time
    },
    get playing() {
      return playing
    },
    destroy() {
      playing = false
      cancelAnimationFrame(raf)
    },
  }
}

// dev-only: expose for testing without the editor
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __runtime: unknown }).__runtime = { createPlayer }
}
