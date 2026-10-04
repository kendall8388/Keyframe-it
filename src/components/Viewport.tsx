import { onThemeChange, token } from '../uiTheme'
import { useEffect, useRef, useState } from 'react'
import { useStore, resolveImageId } from '../store'
import { getImage, onImageLoaded, fileToAsset } from '../engine/imageCache'
import { computeWorldMatrices, constrainedLocals, deformTrackKey, meshForImage, meshGeometry, orderedSlots, pathWorldPoints, poseWorld, resolveAttachmentLayers, resolveColor, resolveDarkColor, resolveDeform, resolveDeformPosed, resolveLocals, resolveSkinLayer, WHITE } from '../engine/pose'
import { blendOp, tintSource } from '../engine/tint'
import { pathPolyline } from '../engine/path'
import { solveFabrik, type Pt } from '../engine/ik'
import { drawMesh } from '../engine/mesh'
import { resolveMeshDraw, skinVertices } from '../engine/skin'
import { stepSprings, type SpringState } from '../engine/physics'
import { ClipStack } from '../engine/clip'
import {
  applyToPoint,
  IDENTITY,
  invert,
  multiply,
  originOf,
  rotationOf,
  transformToMatrix,
  type Mat,
} from '../math'
import type { Animation, Mesh, Transform } from '../types'
import { ToolOptions } from './ToolOptions'

type DragKind =
  | 'none'
  | 'pan'
  | 'translate'
  | 'rotate'
  | 'createBone'
  | 'moveOrigin'
  | 'ik'
  | 'meshVertex'
  | 'meshBox'
  | 'guideStroke'
  | 'bboxVertex'
  | 'pathVertex'
  | 'clipVertex'
  | 'pointMove'
  | 'traceVertex'
  | 'paintWeight'
  | 'poleDrag'
  | 'moveSlot'
  | 'rotateRing'
  | 'moveBone'
  | 'scaleBone'
  | 'endpointStart' // Alt-drag a bone joint (setup): move the bone's START, children stay world-pinned
  | 'endpointEnd' // Alt-drag a bone tip (setup): move the bone's END (rotation+length), children stay world-pinned
  | 'moveAxis'
  | 'ikTarget'
  | 'ctrlKnob'
  | 'ctrlPad'
  | 'moveGroup' // drag any part of a multi-selection: the whole selection translates together
  | 'groupRotate' // drag the multi-selection box's rotate grip: spin the selection around its center
  | 'groupScale' // drag the multi-selection box's corner grip: scale the selection about its center
  | 'marqueeSelect' // Shift-drag on empty canvas (setup): rubber-band select parts

interface DragState {
  kind: DragKind
  startX: number
  startY: number
  boneId?: string
  // createBone: parent + origin captured at press; curX/curY = live cursor (for the preview)
  originLocalX?: number
  originLocalY?: number
  curX?: number
  curY?: number
  // mesh vertex drag
  slotId?: string
  vertexIndex?: number
  // group / soft mesh-vertex drag: affected vertices + their start positions + falloff weight
  meshEdits?: { index: number; sx: number; sy: number; weight: number }[]
  downLocalX?: number
  downLocalY?: number
  // bbox vertex drag
  bboxId?: string
  // point attachment drag
  pointId?: string
  // path vertex drag
  pathId?: string
  // clip vertex drag (clip lives on a slot)
  clipSlotId?: string
  // weight paint brush amount (signed)
  brush?: number
  // moveSlot: the slot's offset captured at press
  offStartX?: number
  offStartY?: number
  // rotateRing: bone rotation + grab angle captured at press
  rotStart?: number
  angStart?: number
  // ikTarget: which constraint is being dragged
  ikId?: string
  // scaleBone: which local axis ('xy' = uniform/proportional) + the bone's scale and grab projection at press
  scaleAxis?: 'x' | 'y' | 'xy'
  startScaleX?: number
  startScaleY?: number
  startProj?: number
  // moveAxis: translation locked to a world-space axis. axWX/axWY = the locked
  // world direction (unit); originLocalX/Y = the bone's start WORLD origin;
  // downLocalX/Y = the grab point in WORLD space. moveAxis just tags x/y for the readout.
  moveAxis?: 'x' | 'y'
  axWX?: number
  axWY?: number
  // controller widget drag: which controller + grab offset (ctrlPad)
  controllerId?: string
  // moveGroup: per-target start positions + inverse-LINEAR maps (world Δ → that target's local Δ).
  // Bones translate their setup x/y (deduped so no moved bone has a moved ancestor); slots whose
  // bone chain isn't moving translate their offsets instead.
  groupBones?: { id: string; x0: number; y0: number; inv: [number, number, number, number] }[]
  groupSlots?: { id: string; x0: number; y0: number; inv: [number, number, number, number] }[]
  // groupRotate / groupScale: world pivot (selection-box center) + per-target start WORLD
  // position, FULL inverse of its parent space, and start rotation/scale. angStart (rotate)
  // and startProj (scale) hold the grab angle / grab distance.
  groupPivot?: { x: number; y: number }
  groupTargets?: { kind: 'bone' | 'slot'; id: string; w0x: number; w0y: number; invFull: Mat; rot0: number; sx0: number; sy0: number }[]
}

const ROT_RING = 44 // px radius of the rotation gizmo ring
const SCALE_R = 64 // px radius of the scale handles (just outside the ring)
const MOVE_AXIS = 34 // px length of the directional move arrows (just inside the ring)
const MOVE_HEAD = 7 // px arrowhead size
const MASTER_M = 1.45 // root's gizmo is scaled up so it reads as the whole-rig "master" handle

const DEG = Math.PI / 180

export function Viewport() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewportSize = useRef({ width: 0, height: 0 })
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const drag = useRef<DragState>({ kind: 'none', startX: 0, startY: 0 })
  const space = useRef(false)
  const spacePanned = useRef(false) // a space+drag pan happened — that press wasn't a play/pause tap
  // current freehand guide stroke being drawn (centred image-local space)
  const guideStroke = useRef<{ x: number; y: number }[]>([])
  // rubber-band box for selecting mesh vertices (screen px)
  const boxSel = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  // weight-brush cursor (screen px) for drawing the brush circle on hover/paint
  const paintCursor = useRef<{ x: number; y: number; on: boolean }>({ x: 0, y: 0, on: false })
  // autosway: per-spring-bone physics state + the current frame's rotation overrides
  const springState = useRef<Map<string, SpringState>>(new Map())
  const springOverride = useRef<Map<string, number> | null>(null)
  // DEV-only: expose the live spring state so parity tooling can measure the REAL canvas
  if (import.meta.env.DEV) (window as unknown as { __springOverride?: typeof springOverride }).__springOverride = springOverride
  const renderPending = useRef(false)
  const renderErrorShown = useRef(false)
  const initialized = useRef(false)
  const [dragOver, setDragOver] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: { label: string; danger?: boolean; onClick: () => void }[] } | null>(null)
  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCtxMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  // Stable accessor — read the latest store snapshot inside callbacks
  const getState = useStore.getState

  // Playback drives a continuous loop ONLY while playing.
  const playing = useStore((s) => s.playing)

  // Spring (autosway) motion only exists during playback — a paused/scrubbed frame shows the
  // raw keyed pose. Say so whenever springs exist, or a calm scrub reads as "springs broken"
  // (and a faithful export reads as "extra wobbly").
  const springsPaused = useStore(
    (s) => s.mode === 'animate' && !s.playing && s.doc.bones.some((b) => b.spring),
  )

  // Auto-frame the character whenever a project/example loads (fitNonce bumps in every doc loader)
  // and once on mount (covers the boot-time session restore). Zoom capped at 1 — auto-fit only
  // ever zooms OUT to fit, never magnifies a small rig; press F to frame tightly at any zoom.
  const fitNonce = useStore((s) => s.fitNonce)
  useEffect(() => {
    frameSkeleton(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce])

  // Contextual hint for the mesh/box/path/IK tools — they need an explicit setup step
  // (add a mesh/box/path in the Inspector) that isn't obvious from the canvas alone.
  const toolHint = useStore((s) => {
    const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
    switch (s.tool) {
      case 'mesh':
        if (s.meshGuides) return `✏️ Guide lines — drag to draw strokes the mesh will follow (e.g. a loop at a joint), then ✨ Auto-mesh in the Inspector. (${s.meshGuides.strokes.length} drawn)`
        if (s.meshTrace) return '✎ Tracing — click around the shape; drag a dot to adjust, Alt-click (or right-click) to remove one. Click the orange dot or press Enter to close, Esc to cancel.'
        if (slot?.mesh) return '🕸 Drag vertices to bend. Box-select (drag empty space) to move several together; “soft” in the Inspector pulls neighbours. Bind to bones to weight-paint.'
        if (slot) return '🕸 This part has no mesh — click ✨ Auto-mesh in the Inspector (right), then drag its vertices.'
        return '🕸 Mesh tool — click a part to select it, then click ✨ Auto-mesh in the Inspector → then drag its vertices.'
      case 'bbox':
        return '▱ Box — click a part (selects its bone), then ▱ Box in the Inspector to add a hit-box, then drag its green points.'
      case 'path':
        return '∿ Path — click a part (selects its bone), then ∿ Path in the Inspector to add a path, then drag its purple points.'
      case 'clip':
        return '▰ Clip — click a part, then ▰ Add clip region in the Inspector, then drag its purple points to shape the mask.'
      case 'point':
        return '⌖ Point — click to drop an anchor point (muzzle, spawn, trail origin) on the selected bone; drag to reposition. Set its facing in the Inspector. Exported to Spine.'
      case 'ik':
        return '⛓ IK — drag the tip of a 2-bone limb and the chain bends. Add a persistent IK target from a bone’s Inspector.'
      case 'select':
        // endpoint editing is setup-mode rig surgery — surface it only there
        return s.mode === 'setup' && s.selectedBoneId && s.selectedBoneId !== 'root'
          ? '↖ Drag a joint to move the bone, its tip to rotate. Alt-drag a joint/tip to move JUST that endpoint — children stay put. ✂ Split bone is in the Inspector.'
          : null
      default:
        return null
    }
  })

  // the stage colours follow the light/dark theme
  useEffect(() => onThemeChange(() => requestRender()), [])

  // Render the canvas. Coalesces bursts of edits within one task via a
  // microtask (NOT requestAnimationFrame, which is throttled when the tab is
  // backgrounded — that would leave the canvas unpainted / "white" on load).
  const requestRender = useRef(() => {
    if (renderPending.current) return
    renderPending.current = true
    queueMicrotask(() => {
      renderPending.current = false
      const ctx = ctxRef.current
      const canvas = canvasRef.current
      if (!ctx || !canvas) return
      // a throw here escapes the ErrorBoundary (microtask, not React render) and would
      // just silently stop all painting — catch it and tell the user instead
      try {
        render(ctx, canvas)
      } catch (e) {
        console.error('Viewport render failed:', e)
        if (!renderErrorShown.current) {
          renderErrorShown.current = true
          useStore.getState().pushToast(
            `The canvas hit an error while drawing (${e instanceof Error ? e.message : 'unknown'}). ` +
              'Undo your last change if the scene stops updating.',
            'error',
            { sticky: true },
          )
        }
      }
    })
  }).current

  // ---- one-time setup: canvas, resize, and render-on-state-change ----
  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    ctxRef.current = ctx

    const resize = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.floor(r.width * dpr)
      canvas.height = Math.floor(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!initialized.current && r.width && r.height) {
        initialized.current = true
        useStore.getState().setView({ panX: r.width / 2, panY: r.height / 2 })
      } else if (r.width > 0 && r.height > 0 && viewportSize.current.width > 0 && viewportSize.current.height > 0) {
        // Keep the same world point at the center when panels or the timeline change size.
        const dx = (r.width - viewportSize.current.width) / 2
        const dy = (r.height - viewportSize.current.height) / 2
        if (dx || dy) {
          const state = useStore.getState()
          state.setView({ panX: state.view.panX + dx, panY: state.view.panY + dy })
        }
      }
      if (r.width > 0 && r.height > 0) viewportSize.current = { width: r.width, height: r.height }
      requestRender()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    // re-render whenever document / selection / view / playhead changes
    const unsub = useStore.subscribe(requestRender)
    // ...and whenever an imported image finishes decoding
    const unsubImg = onImageLoaded(requestRender)

    return () => {
      unsub()
      unsubImg()
      ro.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- playback loop: runs only while `playing` is true ----
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    springState.current.clear() // re-seed springs at rest on play
    const tick = (t: number) => {
      const dt = (t - last) / 1000
      last = t
      const s = getState()
      if (s.mode === 'animate') {
        const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
        if (anim) {
          let nt = s.playhead + dt
          if (nt > anim.duration) nt = nt % anim.duration
          // autosway: lag spring bones toward their fully-posed (post-constraint) rotation
          if (s.doc.bones.some((b) => b.spring)) {
            const base = constrainedLocals(s.doc, anim, nt)
            springOverride.current = stepSprings(s.doc, base, springState.current, dt, nt)
          } else springOverride.current = null
          s.setPlayhead(nt) // triggers subscribe -> requestRender
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      springOverride.current = null // paused → show the raw keyframed pose
      requestRender()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  // keyboard for pan (space, held) / play-pause (space, tapped) + delete
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const tag = (e.target as HTMLElement)?.tagName
      if (e.defaultPrevented || (e.target as HTMLElement)?.closest?.('button,a,summary,[role=button],[role=separator]') || (e.target as HTMLElement)?.isContentEditable) return
      if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !(e.target as HTMLElement)?.isContentEditable) {
        space.current = true
        if (!e.repeat) spacePanned.current = false
        // keep space from scrolling the page or re-firing a focused button; the
        // play/pause decision happens on keyup (a tap), pan happens while held
        if (tag !== 'BUTTON') e.preventDefault()
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      // let the timeline / graph editor own its own keys (delete keyframes, nudge keys, copy/paste…)
      if ((e.target as HTMLElement)?.closest?.('.timeline')) return
      if (s.meshTrace) {
        if (e.key === 'Enter') s.finishMeshTrace()
        else if (e.key === 'Escape') s.cancelMeshTrace()
        return
      }
      // Escape exits the active tool (e.g. stop adding bones) back to Select
      if (e.key === 'Escape' && s.tool !== 'select') { s.setTool('select'); return }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // a selected point attachment takes precedence over deleting the bone
        if (s.selectedPointId && (s.tool === 'point' || !s.selectedBoneId)) {
          s.deletePoint(s.selectedPointId)
        } else if (s.selectedBoneId && s.selectedBoneId !== 'root') {
          s.deleteBone(s.selectedBoneId)
        }
        return
      }
      // Shift+K = Key Constrained: bake the post-constraint pose into keyframes
      if ((e.key === 'k' || e.key === 'K') && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        s.keyConstrained()
        return
      }
      // ---- viewport / posing hotkeys (no Ctrl/Meta) ----
      if (!e.ctrlKey && !e.metaKey) {
        const canvas = canvasRef.current
        const cw = canvas?.clientWidth ?? window.innerWidth
        const ch = canvas?.clientHeight ?? window.innerHeight
        const view = s.view
        const zoomAround = (z2: number, sx: number, sy: number) => {
          const z = Math.max(0.1, Math.min(8, z2))
          const wx = (sx - view.panX) / view.zoom
          const wy = (sy - view.panY) / view.zoom
          s.setView({ zoom: z, panX: sx - wx * z, panY: sy - wy * z })
        }
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAround(view.zoom * 1.2, cw / 2, ch / 2); return }
        if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAround(view.zoom / 1.2, cw / 2, ch / 2); return }
        if (e.key === '0') { e.preventDefault(); s.setView({ zoom: 1, panX: cw / 2, panY: ch / 2 }); return }
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault()
          frameSkeleton(8)
          return
        }
        if (e.key === 'm' || e.key === 'M') { e.preventDefault(); s.mirrorPose(); return }
        if ((e.key === '[' || e.key === ']') && s.selectedSlotId) { e.preventDefault(); s.reorderSlot(s.selectedSlotId, e.key === ']' ? 1 : -1); return }
      }
      // nudge the selected bone: arrows = move (Shift = ×10), , / . = rotate ±1° (Shift ±15°)
      if (s.selectedBoneId && !e.ctrlKey && !e.metaKey) {
        const step = e.shiftKey ? 10 : 1
        const rotStep = e.shiftKey ? 15 : 1
        let dx = 0
        let dy = 0
        let dr = 0
        if (e.key === 'ArrowRight') dx = step
        else if (e.key === 'ArrowLeft') dx = -step
        else if (e.key === 'ArrowDown') dy = step
        else if (e.key === 'ArrowUp') dy = -step
        else if (e.key === ',' || e.key === '<') dr = -rotStep
        else if (e.key === '.' || e.key === '>') dr = rotStep
        if (dx || dy || dr) {
          e.preventDefault()
          const anim =
            s.mode === 'animate'
              ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
              : null
          const cur = resolveLocals(s.doc.bones, anim, s.playhead).get(s.selectedBoneId)
          if (cur) {
            s.applyTransformEdit(s.selectedBoneId, {
              ...cur,
              x: cur.x + dx,
              y: cur.y + dy,
              rotation: cur.rotation + dr,
            })
          }
        }
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const wasPan = spacePanned.current
      space.current = false
      spacePanned.current = false
      if (wasPan) return // space+drag = pan, not a play/pause tap
      const t = e.target as HTMLElement
      const tag = t?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.closest?.('button,a,summary,[role=button],[role=separator]') || t?.isContentEditable) return
      if (document.querySelector('.modal-overlay')) return // don't drive playback behind a modal
      if (document.querySelector('.ie-fullscreen:not(.ie-hidden)')) return // image editor owns the screen
      const s = useStore.getState()
      if (s.mode !== 'animate' || !s.activeAnimationId) return
      s.setPlaying(!s.playing) // the universal animation-tool shortcut: tap space = play/pause
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // ---------- rendering ----------
  function render(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
    const s = getState()
    const { view } = s
    const dpr = window.devicePixelRatio || 1
    const w = canvas.width / dpr
    const h = canvas.height / dpr

    ctx.clearRect(0, 0, w, h)
    // high-quality resampling so scaled part art stays crisp instead of soft
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    drawGrid(ctx, w, h, view.panX, view.panY, view.zoom)

    const viewMat: Mat = [view.zoom, 0, 0, view.zoom, view.panX, view.panY]
    const anim =
      s.mode === 'animate'
        ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
        : null

    // draw all slot images for a given pose-time at a given opacity (draw order can be keyed)
    const drawSlotsAtTime = (time: number, alpha: number, tint?: string) => {
      // the MAIN draw must show the live spring (autosway) pose — dropping it here made the
      // canvas hide spring motion that exports (correctly) carry, so exports looked "extra
      // wobbly" vs a canvas that was under-reporting. Onion-skin ghosts (other times) keep
      // null: the spring sim is stateful and only valid at the playhead.
      const springs = time === s.playhead ? springOverride.current : null
      const world = poseWorld(s.doc, anim, time, springs, previewLayersOf(s))
      const w2d: Mat = [viewMat[0] * dpr, viewMat[1] * dpr, viewMat[2] * dpr, viewMat[3] * dpr, viewMat[4] * dpr, viewMat[5] * dpr]
      const clips = new ClipStack(ctx)
      for (const slot of orderedSlots(s.doc.slots, anim, time)) {
        const bw = world.get(slot.boneId)
        if (slot.clip && bw && !slot.hidden) {
          clips.begin(w2d, bw, slot.clip, canvas.width, canvas.height) // clipper draws no image
          clips.endAfter(slot)
          continue
        }
        if (slot.hidden) { clips.endAfter(slot); continue } // editor-only: hidden parts aren't drawn
        const skinLayer = resolveSkinLayer(s.doc, s.activeSkinId, slot)
        const fallback = skinLayer.imageId
        // while mesh-editing a non-setup attachment, preview THAT image+mesh so editing is WYSIWYG
        const editingAtt = s.tool === 'mesh' && slot.id === s.selectedSlotId && s.editAttachmentId && s.editAttachmentId !== slot.imageId
        const layers = editingAtt
          ? [{ imageId: s.editAttachmentId!, alpha: 1 }]
          : resolveAttachmentLayers(anim, slot.id, time, fallback)
        if (!layers.length || !bw) { clips.endAfter(slot); continue }
        const m = multiply(viewMat, multiply(bw, transformToMatrix(slot.offset)))
        const color = resolveColor(anim, slot.id, time, slot.color ?? WHITE)
        const darkColor = resolveDarkColor(anim, slot.id, time, slot.darkColor)
        for (const layer of layers) {
          const asset = s.doc.images.find((i) => i.id === layer.imageId)
          if (!asset) continue
          const rawImg = getImage(asset)
          if (!rawImg) continue
          const img = tintSource(rawImg, asset.width, asset.height, asset.id, color, darkColor)
          // a swap key's own placement wins; else the active skin's per-slot placement
          const layerOffset = (layer as { offset?: Transform }).offset ?? (layer.imageId === skinLayer.imageId ? skinLayer.offset : undefined)
          const lm = layerOffset ? multiply(viewMat, multiply(bw, transformToMatrix(layerOffset))) : m
          ctx.save()
          ctx.globalAlpha = alpha * layer.alpha * color.a
          ctx.globalCompositeOperation = blendOp(slot.blend)
          const md = resolveMeshDraw(s.doc, anim, slot, layer.imageId, skinLayer.imageId, time, world)
          if (md?.world) {
            // skinned: vertices are computed in world space, drawn via the view matrix
            drawMesh(ctx, img, asset, { ...md.mesh, vertices: md.vertices }, viewMat, dpr)
          } else if (md) {
            const gbw = world.get(md.spaceSlot.boneId)
            const gmx = gbw ? multiply(viewMat, multiply(gbw, transformToMatrix(md.spaceSlot.offset))) : lm
            drawMesh(ctx, img, asset, { ...md.mesh, vertices: md.vertices }, gmx, dpr)
          } else {
            ctx.setTransform(
              lm[0] * dpr, lm[1] * dpr, lm[2] * dpr, lm[3] * dpr, lm[4] * dpr, lm[5] * dpr,
            )
            ctx.drawImage(img, -asset.width / 2, -asset.height / 2, asset.width, asset.height)
            if (tint) {
              ctx.globalCompositeOperation = 'source-atop'
              ctx.fillStyle = tint
              ctx.fillRect(-asset.width / 2, -asset.height / 2, asset.width, asset.height)
            }
          }
          ctx.restore()
        }
        clips.endAfter(slot)
      }
      clips.flush()
      return world
    }

    // onion skin: faint ghosts of the pose just before/after the playhead
    if (s.onionSkin && anim) {
      const dt = Math.min(0.25, anim.duration / 6)
      if (s.playhead - dt >= 0) drawSlotsAtTime(s.playhead - dt, 0.22, 'rgba(90,169,230,0.5)')
      if (s.playhead + dt <= anim.duration) drawSlotsAtTime(s.playhead + dt, 0.22, 'rgba(255,120,80,0.5)')
    }

    // main pose
    const world = drawSlotsAtTime(s.playhead, 1)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    // bone gizmos (editor only)
    if (!s.playing || s.mode === 'setup') {
      // parent→child connectors first (under the bones), so the hierarchy visibly
      // runs all the way up into the root bone
      for (const bone of s.doc.bones) {
        if (!bone.parentId) continue
        const bw = world.get(bone.id)
        const pbw = world.get(bone.parentId)
        if (!bw || !pbw) continue
        const [ox, oy] = applyToPoint(viewMat, ...originOf(bw))
        const [px, py] = applyToPoint(viewMat, ...originOf(pbw))
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(ox, oy)
        ctx.strokeStyle = 'rgba(90,169,230,0.35)'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
      for (const bone of s.doc.bones) {
        const bw = world.get(bone.id)!
        const [ox, oy] = applyToPoint(viewMat, ...originOf(bw))
        const tip = applyToPoint(bw, bone.length, 0)
        const [tx, ty] = applyToPoint(viewMat, tip[0], tip[1])
        const selected = bone.id === s.selectedBoneId

        if (bone.length > 0) {
          // classic Spine bone: a wedge (dart) that's widest near the joint and
          // tapers to a point at the tip — the point shows the bone's direction.
          const dx = tx - ox, dy = ty - oy
          const len = Math.hypot(dx, dy) || 1
          const ux = dx / len, uy = dy / len // along the bone
          const pxn = -uy, pyn = ux // perpendicular
          const wide = Math.min(len * 0.2, 15) // distance from joint to the widest part
          const hw = Math.max(2.2, Math.min(len * 0.07, selected ? 6.5 : 5)) // half-width
          const wx1 = ox + ux * wide + pxn * hw, wy1 = oy + uy * wide + pyn * hw
          const wx2 = ox + ux * wide - pxn * hw, wy2 = oy + uy * wide - pyn * hw
          ctx.beginPath()
          ctx.moveTo(ox, oy)
          ctx.lineTo(wx1, wy1)
          ctx.lineTo(tx, ty)
          ctx.lineTo(wx2, wy2)
          ctx.closePath()
          ctx.fillStyle = selected ? 'rgba(255,205,60,0.92)' : 'rgba(214,228,242,0.5)'
          ctx.fill()
          ctx.lineJoin = 'round'
          ctx.lineWidth = 1.25
          ctx.strokeStyle = selected ? 'rgba(48,32,4,0.95)' : 'rgba(24,36,50,0.9)'
          ctx.stroke()
          // small tip nub (rotation grab affordance)
          ctx.beginPath()
          ctx.arc(tx, ty, selected ? 3.5 : 2.8, 0, Math.PI * 2)
          ctx.fillStyle = selected ? '#ffcc33' : '#5aa9e6'
          ctx.fill()
        }
        // joint knob
        ctx.beginPath()
        ctx.arc(ox, oy, selected ? 5.5 : 4, 0, Math.PI * 2)
        ctx.fillStyle = selected ? '#ffcc33' : '#2b3a4a'
        ctx.strokeStyle = selected ? '#ffcc33' : '#5aa9e6'
        ctx.lineWidth = 2
        ctx.fill()
        ctx.stroke()
      }
    }

    // IK pole handle for the selected effector
    if (s.tool === 'ik') {
      const selBone = s.doc.bones.find((b) => b.id === s.selectedBoneId)
      if (selBone?.parentId) {
        const bw = world.get(selBone.id)
        const pole = s.poleTargets[selBone.id] ?? {
          x: originOf(bw!)[0],
          y: originOf(bw!)[1] - 60,
        }
        const [ex, ey] = applyToPoint(viewMat, ...originOf(bw!))
        const [px, py] = applyToPoint(viewMat, pole.x, pole.y)
        ctx.strokeStyle = 'rgba(192,140,224,0.7)'
        ctx.setLineDash([4, 3])
        ctx.beginPath()
        ctx.moveTo(ex, ey)
        ctx.lineTo(px, py)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = s.poleTargets[selBone.id] ? '#c08ce0' : 'rgba(192,140,224,0.5)'
        ctx.strokeStyle = '#0b1118'
        ctx.lineWidth = 1.5
        ctx.fillRect(-5, -5, 10, 10)
        ctx.strokeRect(-5, -5, 10, 10)
        ctx.restore()
      }
      // persistent IK target handles (drag to pin the limb's end) — hidden when this
      // clip has IK turned off
      const ikActiveAnim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
      const ikOff = s.mode === 'animate' && ikActiveAnim?.ikEnabled === false
      for (const con of ikOff ? [] : s.doc.ikConstraints ?? []) {
        const [hx, hy] = applyToPoint(viewMat, con.x, con.y)
        ctx.save()
        ctx.translate(hx, hy)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = '#7cff9b'
        ctx.strokeStyle = '#0b1118'
        ctx.lineWidth = 1.5
        ctx.fillRect(-6, -6, 12, 12)
        ctx.strokeRect(-6, -6, 12, 12)
        ctx.restore()
      }
    }

    // IK target motion paths — ghost each animated target's keyed trajectory
    {
      const ikAnim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
      if (s.mode === 'animate' && ikAnim) {
        for (const con of s.doc.ikConstraints ?? []) {
          const keys = ikAnim.ikTracks?.[con.id]?.keys
          if (!keys || keys.length < 2) continue
          ctx.strokeStyle = 'rgba(124,255,155,0.5)'
          ctx.setLineDash([5, 4])
          ctx.lineWidth = 1.5
          ctx.beginPath()
          keys.forEach((k, i) => {
            const [x, y] = applyToPoint(viewMat, k.x, k.y)
            if (i) ctx.lineTo(x, y)
            else ctx.moveTo(x, y)
          })
          ctx.stroke()
          ctx.setLineDash([])
          for (const k of keys) {
            const [x, y] = applyToPoint(viewMat, k.x, k.y)
            ctx.beginPath()
            ctx.arc(x, y, 3, 0, Math.PI * 2)
            ctx.fillStyle = '#7cff9b'
            ctx.fill()
            ctx.strokeStyle = '#0b1118'
            ctx.lineWidth = 1
            ctx.stroke()
          }
        }
      }
    }

    // paths (editor overlay)
    if (!s.playing || s.mode === 'setup') {
      for (const path of s.doc.paths ?? []) {
        if (path.points.length < 2) continue
        // world-space points (skinned path points may bind to their own bones)
        const wpts = pathWorldPoints(path, world)
        if (!wpts) continue
        const poly = pathPolyline(wpts).map((p) => applyToPoint(viewMat, p.x, p.y))
        const sel = path.id === s.selectedPathId
        ctx.beginPath()
        ctx.moveTo(poly[0][0], poly[0][1])
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1])
        ctx.strokeStyle = sel ? '#c08ce0' : 'rgba(192,140,224,0.6)'
        ctx.lineWidth = sel ? 2.5 : 1.5
        ctx.stroke()
        if (s.tool === 'path') {
          wpts.forEach((p, i) => {
            const [px, py] = applyToPoint(viewMat, p.x, p.y)
            ctx.beginPath()
            ctx.arc(px, py, 4, 0, Math.PI * 2)
            ctx.fillStyle = i === 0 ? '#ff8a3d' : '#c08ce0'
            ctx.strokeStyle = '#0b1118'
            ctx.lineWidth = 1.5
            ctx.fill()
            ctx.stroke()
          })
        }
      }
    }

    // bounding boxes (editor overlay; not in exports)
    if (!s.playing || s.mode === 'setup') {
      for (const bb of s.doc.boundingBoxes ?? []) {
        const bw = world.get(bb.boneId)
        if (!bw || bb.points.length < 2) continue
        const m = multiply(viewMat, bw)
        const pts = bb.points.map((p) => applyToPoint(m, p.x, p.y))
        const sel = bb.id === s.selectedBBoxId
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
        ctx.closePath()
        ctx.strokeStyle = sel ? '#56c596' : 'rgba(86,197,150,0.6)'
        ctx.lineWidth = sel ? 2 : 1.5
        ctx.setLineDash([5, 4])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = 'rgba(86,197,150,0.08)'
        ctx.fill()
        if (s.tool === 'bbox') {
          for (const [px, py] of pts) {
            ctx.beginPath()
            ctx.arc(px, py, 4, 0, Math.PI * 2)
            ctx.fillStyle = '#56c596'
            ctx.strokeStyle = '#0b1118'
            ctx.lineWidth = 1.5
            ctx.fill()
            ctx.stroke()
          }
        }
      }

      // point attachments (editor overlay) — a gold pivot + facing arrow, anchored to a bone
      for (const pt of s.doc.points ?? []) {
        const bw = world.get(pt.boneId)
        if (!bw) continue
        const m = multiply(viewMat, bw)
        const [cx, cy] = applyToPoint(m, pt.x, pt.y)
        const th = (pt.rotation * Math.PI) / 180
        const L = 26
        const [ax, ay] = applyToPoint(m, pt.x + Math.cos(th) * L / s.view.zoom, pt.y + Math.sin(th) * L / s.view.zoom)
        const sel = pt.id === s.selectedPointId
        ctx.strokeStyle = sel ? '#ffcc33' : 'rgba(255,179,71,0.75)'
        ctx.fillStyle = sel ? '#ffcc33' : 'rgba(255,179,71,0.75)'
        ctx.lineWidth = sel ? 2 : 1.5
        // facing arrow
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.stroke()
        const ah = Math.atan2(ay - cy, ax - cx)
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(ax - 7 * Math.cos(ah - 0.4), ay - 7 * Math.sin(ah - 0.4))
        ctx.lineTo(ax - 7 * Math.cos(ah + 0.4), ay - 7 * Math.sin(ah + 0.4))
        ctx.closePath(); ctx.fill()
        // pivot dot
        ctx.beginPath(); ctx.arc(cx, cy, sel ? 5 : 4, 0, Math.PI * 2)
        ctx.strokeStyle = '#0b1118'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke()
        if (sel) {
          ctx.fillStyle = '#ffcc33'
          ctx.font = '10px system-ui'
          ctx.fillText(pt.name, cx + 8, cy - 8)
        }
      }

      // clip polygons (editor overlay) — purple, with green handles for the selected slot
      for (const slot of s.doc.slots) {
        if (!slot.clip || slot.clip.points.length < 2) continue
        const bw = world.get(slot.boneId)
        if (!bw) continue
        const m = multiply(viewMat, bw)
        const pts = slot.clip.points.map((p) => applyToPoint(m, p.x, p.y))
        const sel = slot.id === s.selectedSlotId
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
        ctx.closePath()
        ctx.strokeStyle = sel ? '#b07cff' : 'rgba(176,124,255,0.55)'
        ctx.lineWidth = sel ? 2 : 1.5
        ctx.setLineDash([6, 4])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = slot.clip.inverse ? 'rgba(176,124,255,0.16)' : 'rgba(176,124,255,0.06)'
        ctx.fill()
        if (sel && s.tool === 'clip') {
          pts.forEach(([px, py], i) => {
            ctx.beginPath()
            ctx.arc(px, py, 4, 0, Math.PI * 2)
            ctx.fillStyle = '#b07cff'
            ctx.strokeStyle = '#0b1118'
            ctx.lineWidth = 1.5
            ctx.fill()
            ctx.stroke()
            void i
          })
        }
      }
    }

    // in-progress custom mesh trace
    if (s.meshTrace) {
      const slot = s.doc.slots.find((sl) => sl.id === s.meshTrace!.slotId)
      const bw = slot && world.get(slot.boneId)
      if (slot && bw) {
        const m = multiply(viewMat, multiply(bw, transformToMatrix(slot.offset)))
        const pts = s.meshTrace.points.map((p) => applyToPoint(m, p.x, p.y))
        if (pts.length) {
          ctx.strokeStyle = '#ffcc33'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(pts[0][0], pts[0][1])
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
          ctx.stroke()
          pts.forEach(([px, py], i) => {
            ctx.beginPath()
            ctx.arc(px, py, i === 0 ? 6 : 4, 0, Math.PI * 2)
            ctx.fillStyle = i === 0 ? '#ff8a3d' : '#ffcc33'
            ctx.fill()
          })
        }
      }
    }

    // topology guide strokes (drawn over a part; the auto-mesh follows them)
    if (s.meshGuides) {
      const slot = s.doc.slots.find((sl) => sl.id === s.meshGuides!.slotId)
      const bw = slot && world.get(slot.boneId)
      if (slot && bw) {
        const m = multiply(viewMat, multiply(bw, transformToMatrix(slot.offset)))
        const drawStroke = (stroke: { x: number; y: number }[]) => {
          if (stroke.length < 2) return
          ctx.beginPath()
          stroke.forEach((p, i) => {
            const [px, py] = applyToPoint(m, p.x, p.y)
            if (i === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          })
          ctx.stroke()
        }
        ctx.strokeStyle = '#5cffd0'
        ctx.lineWidth = 2.5
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        for (const stroke of s.meshGuides.strokes) drawStroke(stroke)
        if (guideStroke.current.length) drawStroke(guideStroke.current)
        ctx.lineCap = 'butt'
      }
    }

    // selected parts get a dashed object box — the single-clicked part too (parts only;
    // a plain bone selection stays clean)
    if (s.mode === 'setup' && s.tool === 'select') {
      const outlineIds = s.selectedSlotIds.length > 1 ? s.selectedSlotIds : s.selectedSlotId ? [s.selectedSlotId] : []
      if (outlineIds.length) {
        ctx.strokeStyle = 'rgba(255,210,63,0.9)'
        ctx.lineWidth = 1.5
        ctx.setLineDash([5, 4])
        for (const id of outlineIds) {
          const slot = s.doc.slots.find((sl) => sl.id === id)
          if (!slot) continue
          const imgId = resolveImageId(s.doc, s.activeSkinId, slot)
          const asset = imgId ? s.doc.images.find((i) => i.id === imgId) : null
          const m = slotImageMatrix(id)
          if (!asset || !m) continue
          const sm = multiply(viewMat, m)
          const hw = asset.width / 2
          const hh = asset.height / 2
          const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => applyToPoint(sm, x, y))
          ctx.beginPath()
          ctx.moveTo(corners[0][0], corners[0][1])
          for (let i = 1; i < 4; i++) ctx.lineTo(corners[i][0], corners[i][1])
          ctx.closePath()
          ctx.stroke()
        }
        ctx.setLineDash([])
      }
      // the multi-selection's combined box + rotate/scale grips
      const box = multiSelBox(s)
      if (box) {
        ctx.strokeStyle = 'rgba(255,210,63,0.55)'
        ctx.lineWidth = 1
        ctx.setLineDash([7, 5])
        ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY)
        ctx.setLineDash([])
        const cx = (box.minX + box.maxX) / 2
        // rotate grip: a circle on a stem above the top edge
        ctx.strokeStyle = '#ffd23f'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(cx, box.minY)
        ctx.lineTo(cx, box.minY - 16)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(cx, box.minY - 24, 7, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(255,210,63,0.25)'
        ctx.fill()
        ctx.stroke()
        // scale grip: a square on the bottom-right corner
        ctx.fillStyle = '#ffd23f'
        ctx.strokeStyle = '#0a0a12'
        ctx.lineWidth = 1
        ctx.fillRect(box.maxX - 6, box.maxY - 6, 12, 12)
        ctx.strokeRect(box.maxX - 6, box.maxY - 6, 12, 12)
      }
    }

    // rubber-band marquee (Shift+drag on empty canvas)
    if (drag.current.kind === 'marqueeSelect') {
      const d = drag.current
      const x = Math.min(d.startX, d.curX ?? d.startX)
      const y = Math.min(d.startY, d.curY ?? d.startY)
      const w = Math.abs((d.curX ?? d.startX) - d.startX)
      const h = Math.abs((d.curY ?? d.startY) - d.startY)
      ctx.fillStyle = 'rgba(255,210,63,0.08)'
      ctx.fillRect(x, y, w, h)
      ctx.strokeStyle = 'rgba(255,210,63,0.85)'
      ctx.lineWidth = 1
      ctx.setLineDash([5, 4])
      ctx.strokeRect(x, y, w, h)
      ctx.setLineDash([])
    }

    // selected-part move handle (setup + select tool): drag it to reposition the slot's art
    if (s.mode === 'setup' && s.tool === 'select' && s.selectedSlotId) {
      const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
      const bw = slot && world.get(slot.boneId)
      if (slot && bw) {
        const [wx, wy] = applyToPoint(bw, slot.offset.x, slot.offset.y)
        const px = wx * view.zoom + view.panX
        const py = wy * view.zoom + view.panY
        ctx.strokeStyle = '#ffd23f'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(px - 11, py)
        ctx.lineTo(px + 11, py)
        ctx.moveTo(px, py - 11)
        ctx.lineTo(px, py + 11)
        ctx.stroke()
        ctx.fillStyle = '#ffd23f'
        ctx.beginPath()
        ctx.arc(px, py, 5, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#0a0a12'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }

    // rotation + scale + move gizmo around the selected bone's origin (select tool):
    // ring = rotate, square handles = scale each local axis (squash/stretch),
    // arrows = move along an axis. Shown for root too — dragging root moves/rotates/
    // scales the WHOLE rig (everything stems from it). It only appears when root is
    // explicitly selected, so it won't steal clicks from parts in normal posing.
    if (s.tool === 'select' && s.selectedBoneId) {
      // when a PART is selected, the gizmo targets its slot offset (drawn on the art); else the bone
      const gizSlot = s.selectedSlotId ? s.doc.slots.find((sl) => sl.id === s.selectedSlotId && sl.boneId === s.selectedBoneId) : null
      const bwBone = world.get(s.selectedBoneId)
      // gizmo FRAME uses the offset's rotation but UNIT scale, so a flipped part (negative
      // scaleX/scaleY) doesn't mirror the handles. The scale apply still edits the real scale.
      const bw = bwBone && gizSlot ? multiply(bwBone, transformToMatrix({ ...gizSlot.offset, scaleX: 1, scaleY: 1 })) : bwBone
      if (bw) {
        const ox = bw[4] * view.zoom + view.panX
        const oy = bw[5] * view.zoom + view.panY
        const a = Math.atan2(bw[1], bw[0]) // gizmo's world x-axis direction on screen
        // root = the whole-rig "master" handle: bigger, gold, with extra flourishes (bone only)
        const isRoot = !gizSlot && s.selectedBoneId === 'root'
        const RING = isRoot ? ROT_RING * MASTER_M : ROT_RING
        const SCL = isRoot ? SCALE_R * MASTER_M : SCALE_R
        const MOV = isRoot ? MOVE_AXIS * MASTER_M : MOVE_AXIS
        const HEAD = isRoot ? MOVE_HEAD * 1.25 : MOVE_HEAD
        const ringCol = isRoot ? 'rgba(255,201,99,0.95)' : 'rgba(108,196,255,0.85)'
        const knobCol = isRoot ? '#ffc861' : '#6cc4ff'
        // rotation ring + knob
        ctx.strokeStyle = ringCol
        ctx.lineWidth = isRoot ? 2 : 1.5
        ctx.beginPath()
        ctx.arc(ox, oy, RING, 0, Math.PI * 2)
        ctx.stroke()
        if (isRoot) {
          // faint inner ring + cardinal ticks + centre target → unmistakably the master control
          ctx.strokeStyle = 'rgba(255,201,99,0.4)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(ox, oy, RING * 0.72, 0, Math.PI * 2)
          ctx.stroke()
          ctx.strokeStyle = ringCol
          ctx.lineWidth = 2
          for (let i = 0; i < 4; i++) {
            const ang = (i * Math.PI) / 2
            const c = Math.cos(ang), sn = Math.sin(ang)
            ctx.beginPath()
            ctx.moveTo(ox + c * RING, oy + sn * RING)
            ctx.lineTo(ox + c * (RING + 6), oy + sn * (RING + 6))
            ctx.stroke()
          }
          ctx.strokeStyle = ringCol
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(ox, oy, 7, 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = knobCol
          ctx.beginPath()
          ctx.arc(ox, oy, 2.4, 0, Math.PI * 2)
          ctx.fill()
        }
        const kx = ox + Math.cos(a) * RING
        const ky = oy + Math.sin(a) * RING
        ctx.fillStyle = knobCol
        ctx.beginPath()
        ctx.arc(kx, ky, isRoot ? 6 : 5, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#0a0a12'
        ctx.lineWidth = 1
        ctx.stroke()
        // scale handles (squares) along the bone's local x and y axes
        const nx = Math.hypot(bw[0], bw[1]) || 1
        const ny = Math.hypot(bw[2], bw[3]) || 1
        const handles: [number, number][] = [
          [bw[0] / nx, bw[1] / nx],
          [bw[2] / ny, bw[3] / ny],
        ]
        const hs = isRoot ? 5 : 4 // half-size of the square
        for (const [ux, uy] of handles) {
          const hx = ox + ux * SCL
          const hy = oy + uy * SCL
          ctx.fillStyle = '#7cff9b'
          ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2)
          ctx.strokeStyle = '#0a0a12'
          ctx.lineWidth = 1
          ctx.strokeRect(hx - hs, hy - hs, hs * 2, hs * 2)
        }
        // uniform (proportional) scale handle — gold circle on the diagonal between the two axes;
        // dragging it scales X and Y together.
        {
          const cux = handles[0][0] + handles[1][0]
          const cuy = handles[0][1] + handles[1][1]
          const cn = Math.hypot(cux, cuy) || 1
          const hx = ox + (cux / cn) * SCL
          const hy = oy + (cuy / cn) * SCL
          ctx.fillStyle = '#ffcc33'
          ctx.beginPath()
          ctx.arc(hx, hy, hs + 1.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#0a0a12'
          ctx.lineWidth = 1
          ctx.stroke()
        }
        // directional move arrows — translate locked to the X (red) / Y (green) axis.
        // World space = screen X/Y; Local space = the bone's own rotated axes.
        // Drawn inside the rotation ring so they don't fight the scale handles.
        {
          const nbx = Math.hypot(bw[0], bw[1]) || 1
          const nby = Math.hypot(bw[2], bw[3]) || 1
          const axes: { unit: [number, number]; color: string }[] =
            s.gizmoSpace === 'local'
              ? [
                  { unit: [bw[0] / nbx, bw[1] / nbx], color: '#ff6b6b' },
                  { unit: [bw[2] / nby, bw[3] / nby], color: '#69db7c' },
                ]
              : [
                  { unit: [1, 0], color: '#ff6b6b' },
                  { unit: [0, 1], color: '#69db7c' },
                ]
          {
            for (const { unit: [ax, ay], color } of axes) {
              const ex = ox + ax * MOV, ey = oy + ay * MOV
              const perpx = -ay, perpy = ax
              ctx.strokeStyle = color
              ctx.fillStyle = color
              ctx.lineWidth = isRoot ? 2.5 : 2
              ctx.beginPath()
              ctx.moveTo(ox + ax * (isRoot ? 11 : 9), oy + ay * (isRoot ? 11 : 9))
              ctx.lineTo(ex, ey)
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(ex + ax * HEAD, ey + ay * HEAD)
              ctx.lineTo(ex + perpx * HEAD * 0.62, ey + perpy * HEAD * 0.62)
              ctx.lineTo(ex - perpx * HEAD * 0.62, ey - perpy * HEAD * 0.62)
              ctx.closePath()
              ctx.fill()
            }
          }
        }
        // live readout while rotating / scaling / moving this bone
        const dk = drag.current.kind
        if (
          (dk === 'rotateRing' || dk === 'scaleBone' || dk === 'moveAxis') &&
          drag.current.boneId === s.selectedBoneId
        ) {
          const cur = gizSlot ? gizSlot.offset : localTransformForEdit(s.selectedBoneId)
          const label =
            dk === 'rotateRing'
              ? `${Math.round(cur.rotation)}°`
              : dk === 'moveAxis'
                ? `x ${cur.x.toFixed(1)}  y ${cur.y.toFixed(1)}`
                : `${cur.scaleX.toFixed(2)} × ${cur.scaleY.toFixed(2)}`
          ctx.font = '12px system-ui, sans-serif'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 3
          ctx.strokeStyle = 'rgba(0,0,0,0.75)'
          ctx.strokeText(label, ox + ROT_RING + 8, oy - ROT_RING - 4)
          ctx.fillStyle = '#fff'
          ctx.fillText(label, ox + ROT_RING + 8, oy - ROT_RING - 4)
        }
      }
    }

    // on-canvas joystick controllers — drag the knob to drive a bone's local translation
    for (const ctrl of s.doc.controllers ?? []) {
      const bone = s.doc.bones.find((b) => b.id === ctrl.boneId)
      if (!bone) continue
      const pcx = ctrl.cx * view.zoom + view.panX
      const pcy = ctrl.cy * view.zoom + view.panY
      const r = ctrl.radius * view.zoom
      const mode = ctrl.mode ?? 'xy'
      if (mode === 'xy') {
        ctx.beginPath()
        ctx.arc(pcx, pcy, r, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(18,26,38,0.4)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(108,196,255,0.7)'
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.strokeStyle = 'rgba(108,196,255,0.22)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(pcx - r, pcy); ctx.lineTo(pcx + r, pcy); ctx.moveTo(pcx, pcy - r); ctx.lineTo(pcx, pcy + r)
        ctx.stroke()
      } else {
        const horiz = mode === 'x'
        const ax = horiz ? r : 0, ay = horiz ? 0 : r
        ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(pcx - ax, pcy - ay); ctx.lineTo(pcx + ax, pcy + ay)
        ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(18,26,38,0.6)'; ctx.stroke()
        ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(108,196,255,0.7)'; ctx.stroke()
        ctx.lineCap = 'butt'
      }
      const cur = localTransformForEdit(ctrl.boneId)
      const nx = mode === 'y' ? 0 : Math.max(-1, Math.min(1, (cur.x - bone.setup.x) / (ctrl.range || 1)))
      const ny = mode === 'x' ? 0 : Math.max(-1, Math.min(1, (cur.y - bone.setup.y) / (ctrl.range || 1)))
      const kx = pcx + nx * r, ky = pcy + ny * r
      ctx.beginPath()
      ctx.arc(kx, ky, 9, 0, Math.PI * 2)
      ctx.fillStyle = '#6cc4ff'
      ctx.fill()
      ctx.strokeStyle = '#0a0a12'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.font = '11px system-ui, sans-serif'
      ctx.fillStyle = 'rgba(200,220,240,0.85)'
      ctx.textAlign = 'center'
      ctx.fillText('🕹 ' + bone.name, pcx, pcy - r - 6)
      ctx.textAlign = 'start'
    }

    // weight-brush cursor circle
    if (paintCursor.current.on && s.tool === 'mesh' && brushActive(s)) {
      const { x, y } = paintCursor.current
      ctx.beginPath()
      ctx.arc(x, y, s.paintRadius, 0, Math.PI * 2)
      ctx.strokeStyle =
        s.paintMode === 'smooth'
          ? 'rgba(108,196,255,0.9)' // blue = smooth
          : s.paintErase
            ? 'rgba(255,107,107,0.9)' // red = erase
            : 'rgba(124,255,155,0.9)' // green = add
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 2, 0, Math.PI * 2)
      ctx.fillStyle = ctx.strokeStyle
      ctx.fill()
    }

    // rubber-band vertex-selection box (screen space)
    if (boxSel.current && drag.current.kind === 'meshBox') {
      const b = boxSel.current
      const bx = Math.min(b.x0, b.x1)
      const by = Math.min(b.y0, b.y1)
      const bw = Math.abs(b.x1 - b.x0)
      const bh = Math.abs(b.y1 - b.y0)
      ctx.fillStyle = 'rgba(58,214,255,0.12)'
      ctx.strokeStyle = 'rgba(58,214,255,0.9)'
      ctx.lineWidth = 1
      ctx.fillRect(bx, by, bw, bh)
      ctx.strokeRect(bx, by, bw, bh)
    }

    // slot-symbol cell guide: outer CELL (total) + inner ART-safe region, centred on origin
    if (s.doc.cellGuide) {
      const { size, art } = s.doc.cellGuide
      const box = (half: number, color: string, label: string) => {
        const [x0, y0] = applyToPoint(viewMat, -half, -half)
        const [x1, y1] = applyToPoint(viewMat, half, half)
        const bx = Math.min(x0, x1), by = Math.min(y0, y1)
        ctx.save()
        ctx.strokeStyle = color
        ctx.lineWidth = 1.5
        ctx.setLineDash([6, 5])
        ctx.strokeRect(bx, by, Math.abs(x1 - x0), Math.abs(y1 - y0))
        ctx.setLineDash([])
        ctx.fillStyle = color
        ctx.font = '11px system-ui, sans-serif'
        ctx.fillText(label, bx + 5, by + 14)
        ctx.restore()
      }
      box(size / 2, 'rgba(120,170,255,0.85)', `Cell ${size}`)
      if (art > 0 && art < size) box(art / 2, 'rgba(120,255,180,0.85)', `Art ${art}`)
    }

    // live preview while drawing a new bone (origin → cursor) + length/angle readout
    if (drag.current.kind === 'createBone' && drag.current.curX != null) {
      const d = drag.current
      const pm = world.get(d.boneId!)
      if (pm) {
        const [wox, woy] = applyToPoint(pm, d.originLocalX!, d.originLocalY!)
        const [ox, oy] = applyToPoint(viewMat, wox, woy) // origin in screen
        const tx = d.curX!, ty = d.curY!
        // length/angle in the bone's local space (what gets saved)
        const [wtx, wty] = screenToWorld(tx, ty)
        const [tlx, tly] = applyToPoint(invert(pm), wtx, wty)
        const len = Math.hypot(tlx - d.originLocalX!, tly - d.originLocalY!)
        const ang = Math.atan2(tly - d.originLocalY!, tlx - d.originLocalX!) / DEG
        ctx.save()
        ctx.strokeStyle = '#ffcc33'
        ctx.fillStyle = '#ffcc33'
        ctx.lineWidth = 2
        ctx.setLineDash(len > 4 ? [] : [4, 4]) // dashed until it's long enough to commit a drawn bone
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(tx, ty); ctx.stroke()
        ctx.setLineDash([])
        ctx.beginPath(); ctx.arc(ox, oy, 4, 0, Math.PI * 2); ctx.fill()
        ctx.beginPath(); ctx.arc(tx, ty, 3, 0, Math.PI * 2); ctx.fill()
        ctx.font = '11px system-ui, sans-serif'
        ctx.fillText(`${Math.round(len)}  ${Math.round(ang)}°`, tx + 9, ty - 7)
        ctx.restore()
      }
    }

    // mesh editing overlay
    if (s.tool === 'mesh' && !s.meshTrace) {
      const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
      const mesh = slot ? editMeshOf(slot) : undefined
      if (slot && mesh) {
        const bw = world.get(slot.boneId)
        if (bw) {
          const skinned = !!mesh.weights
          const m = skinned
            ? viewMat
            : multiply(viewMat, multiply(bw, transformToMatrix(slot.offset)))
          const verts = skinned
            ? skinVertices(mesh.weights!, world)
            : resolveDeform(anim, deformTrackKey(slot, editImgOf(slot)), s.playhead, mesh.vertices)
          const pts = verts.map((v) => applyToPoint(m, v.x, v.y))
          const painting = skinned && s.paintBoneId
          const wtOf = (i: number) => (mesh.weights![i] ?? []).find((x) => x.boneId === s.paintBoneId)?.weight ?? 0
          const heatRGB = (w: number) => `${Math.round(40 + w * 215)},80,${Math.round(230 - w * 200)}`
          // filled weight heatmap across the faces — shows the paint bone's influence at a glance
          if (painting) {
            for (let t = 0; t < mesh.triangles.length; t += 3) {
              const a = mesh.triangles[t], b = mesh.triangles[t + 1], c = mesh.triangles[t + 2]
              const avg = (wtOf(a) + wtOf(b) + wtOf(c)) / 3
              if (avg < 0.01) continue
              ctx.fillStyle = `rgba(${heatRGB(avg)},${(0.12 + avg * 0.4).toFixed(3)})`
              ctx.beginPath()
              ctx.moveTo(pts[a][0], pts[a][1]); ctx.lineTo(pts[b][0], pts[b][1]); ctx.lineTo(pts[c][0], pts[c][1]); ctx.closePath()
              ctx.fill()
            }
          }
          // edges
          ctx.strokeStyle = 'rgba(90,169,230,0.7)'
          ctx.lineWidth = 1
          ctx.beginPath()
          for (let t = 0; t < mesh.triangles.length; t += 3) {
            const [a, b, c] = [
              mesh.triangles[t],
              mesh.triangles[t + 1],
              mesh.triangles[t + 2],
            ]
            ctx.moveTo(pts[a][0], pts[a][1])
            ctx.lineTo(pts[b][0], pts[b][1])
            ctx.lineTo(pts[c][0], pts[c][1])
            ctx.lineTo(pts[a][0], pts[a][1])
          }
          ctx.stroke()
          // vertices — heatmap of weight to the paint bone when painting; selected = cyan
          const sel = s.meshSel && s.meshSel.slotId === slot.id ? new Set(s.meshSel.indices) : null
          pts.forEach(([px, py], i) => {
            const isSel = sel?.has(i)
            ctx.beginPath()
            ctx.arc(px, py, isSel ? 5.5 : painting ? 5 : 4, 0, Math.PI * 2)
            if (painting) {
              ctx.fillStyle = `rgb(${heatRGB(wtOf(i))})`
            } else {
              ctx.fillStyle = isSel ? '#3ad6ff' : '#ffcc33'
            }
            ctx.strokeStyle = isSel ? '#ffffff' : '#0b1118'
            ctx.lineWidth = isSel ? 2 : 1.5
            ctx.fill()
            ctx.stroke()
          })
        }
      }
    }
  }

  // ---------- interaction helpers ----------
  function screenToWorld(sx: number, sy: number): [number, number] {
    const { view } = getState()
    return [(sx - view.panX) / view.zoom, (sy - view.panY) / view.zoom]
  }

  // overlay clips layered on top of the active one (animate-mode preview), resolved to {anim, alpha}
  function previewLayersOf(s: ReturnType<typeof getState>): { anim: Animation; alpha: number }[] {
    if (s.mode !== 'animate' || !s.previewLayers.length) return []
    const out: { anim: Animation; alpha: number }[] = []
    for (const l of s.previewLayers) {
      if (l.animId === s.activeAnimationId || l.alpha <= 0) continue // don't layer a clip on itself
      const a = s.doc.animations.find((x) => x.id === l.animId)
      if (a) out.push({ anim: a, alpha: l.alpha })
    }
    return out
  }

  function worldMatrices() {
    const s = getState()
    const anim =
      s.mode === 'animate'
        ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
        : null
    return poseWorld(s.doc, anim, s.playhead, springOverride.current, previewLayersOf(s))
  }

  /** Frame the whole character in view — bounds cover every bone (joint + tip) AND every visible
   *  part's image corners, so art that extends past the bone tips (hair, boots) stays in frame.
   *  `maxZoom` caps how far this will zoom IN: the F key allows 8×, while the on-load auto-fit
   *  passes 1 so a small or empty rig is centred at 100% instead of blown up. */
  function frameSkeleton(maxZoom: number) {
    const s = getState()
    const canvas = canvasRef.current
    if (!canvas) return
    const cw = canvas.clientWidth, ch = canvas.clientHeight
    if (!cw || !ch) return
    const w = worldMatrices()
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    const grow = (px: number, py: number) => {
      if (px < minX) minX = px; if (px > maxX) maxX = px
      if (py < minY) minY = py; if (py > maxY) maxY = py
    }
    for (const b of s.doc.bones) {
      const m = w.get(b.id)
      if (!m) continue
      grow(m[4], m[5])
      const [tx, ty] = applyToPoint(m, b.length, 0)
      grow(tx, ty)
    }
    for (const sl of s.doc.slots) {
      if (!sl.imageId || sl.hidden || sl.clip) continue
      const img = s.doc.images.find((i) => i.id === sl.imageId)
      const bw = img && w.get(sl.boneId)
      if (!img || !bw) continue
      const m = multiply(bw, transformToMatrix(sl.offset))
      const hw = img.width / 2, hh = img.height / 2
      for (const [x, y] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as const) {
        const [px, py] = applyToPoint(m, x, y)
        grow(px, py)
      }
    }
    if (!Number.isFinite(minX)) return
    const pad = 50, bx = maxX - minX || 1, by = maxY - minY || 1
    const z = Math.max(0.1, Math.min(maxZoom, Math.min((cw - pad * 2) / bx, (ch - pad * 2) / by)))
    // An explicit fit already uses the new dimensions; don't apply a resize offset afterward.
    viewportSize.current = { width: cw, height: ch }
    s.setView({ zoom: z, panX: cw / 2 - ((minX + maxX) / 2) * z, panY: ch / 2 - ((minY + maxY) / 2) * z })
  }

  /** Pick the bone whose joint or tip is closest to the screen point. */
  function pickBone(sx: number, sy: number): { id: string; onTip: boolean } | null {
    const s = getState()
    const view = s.view
    const world = worldMatrices()
    let best: { id: string; onTip: boolean; d: number } | null = null
    for (const bone of s.doc.bones) {
      if (bone.locked) continue // locked bones can't be picked/posed
      const bw = world.get(bone.id)!
      const [ox, oy] = originOf(bw)
      const jx = ox * view.zoom + view.panX
      const jy = oy * view.zoom + view.panY
      const dj = Math.hypot(jx - sx, jy - sy)
      if (dj < 12 && (!best || dj < best.d)) best = { id: bone.id, onTip: false, d: dj }
      if (bone.length > 0) {
        const tip = applyToPoint(bw, bone.length, 0)
        const tx = tip[0] * view.zoom + view.panX
        const ty = tip[1] * view.zoom + view.panY
        const dt = Math.hypot(tx - sx, ty - sy)
        if (dt < 12 && (!best || dt < best.d)) best = { id: bone.id, onTip: true, d: dt }
      }
    }
    return best ? { id: best.id, onTip: best.onTip } : null
  }

  /** Matrix from a slot's image-local space to world (without the view). */
  function slotImageMatrix(slotId: string): Mat | null {
    const s = getState()
    const slot = s.doc.slots.find((sl) => sl.id === slotId)
    if (!slot) return null
    const world = worldMatrices()
    const bw = world.get(slot.boneId)
    if (!bw) return null
    return multiply(bw, transformToMatrix(slot.offset))
  }

  /** Topmost slot whose image covers the screen point (for clicking parts on the canvas). */
  function slotUnder(sx: number, sy: number): string | null {
    const s = getState()
    const [wx, wy] = screenToWorld(sx, sy)
    const slots = [...s.doc.slots].sort((a, b) => b.order - a.order)
    for (const slot of slots) {
      if (slot.hidden || slot.locked) continue // can't pick hidden/locked parts
      const imgId = resolveImageId(s.doc, s.activeSkinId, slot)
      if (!imgId) continue
      const asset = s.doc.images.find((i) => i.id === imgId)
      const m = slotImageMatrix(slot.id)
      if (!asset || !m) continue
      const [lx, ly] = applyToPoint(invert(m), wx, wy)
      if (Math.abs(lx) <= asset.width / 2 && Math.abs(ly) <= asset.height / 2) return slot.id
    }
    return null
  }

  /** What a group transform actually touches: each selected part's own bone (deduped so no
   * moved bone has a moved ancestor — children ride along), plus the slots whose bone chain
   * isn't moving (they transform their image offsets instead). */
  function groupPlan(s = getState()) {
    const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
    const selSlots = s.doc.slots.filter((x) => s.selectedSlotIds.includes(x.id))
    const boneSet = new Set(selSlots.map((x) => x.boneId).filter((id) => id !== 'root'))
    const hasMovedAncestor = (id: string) => {
      let p = byId.get(id)?.parentId
      while (p) { if (boneSet.has(p)) return true; p = byId.get(p)?.parentId }
      return false
    }
    const movedBones = [...boneSet].filter((id) => !hasMovedAncestor(id))
    const movedSet = new Set(movedBones)
    const chainMoves = (id: string | null): boolean => {
      let b = id
      while (b) { if (movedSet.has(b)) return true; b = byId.get(b)?.parentId ?? null }
      return false
    }
    return {
      bones: movedBones.map((id) => byId.get(id)!),
      slots: selSlots.filter((x) => !chainMoves(x.boneId)),
    }
  }

  /** Screen-space bounding box of the multi-selection's part images (setup + select tool). */
  function multiSelBox(s = getState()): { minX: number; minY: number; maxX: number; maxY: number } | null {
    if (s.mode !== 'setup' || s.tool !== 'select' || s.selectedSlotIds.length < 2) return null
    const viewMat: Mat = [s.view.zoom, 0, 0, s.view.zoom, s.view.panX, s.view.panY]
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const id of s.selectedSlotIds) {
      const slot = s.doc.slots.find((sl) => sl.id === id)
      if (!slot) continue
      const imgId = resolveImageId(s.doc, s.activeSkinId, slot)
      const asset = imgId ? s.doc.images.find((i) => i.id === imgId) : null
      const m = slotImageMatrix(id)
      if (!asset || !m) continue
      const sm = multiply(viewMat, m)
      const hw = asset.width / 2
      const hh = asset.height / 2
      for (const [x, y] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
        const [px, py] = applyToPoint(sm, x, y)
        if (px < minX) minX = px
        if (px > maxX) maxX = px
        if (py < minY) minY = py
        if (py > maxY) maxY = py
      }
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
  }

  /** The image whose mesh the editor targets for a slot (null = the setup mesh). */
  function editImgOf(slot: { imageId: string | null }): string | null {
    const e = getState().editAttachmentId
    return !e || e === slot.imageId ? null : e
  }
  const editMeshOf = (slot: { imageId: string | null; mesh?: Mesh; meshes?: Record<string, Mesh> }) =>
    meshForImage(slot, editImgOf(slot))

  /** A slot's (active-attachment) mesh vertices for the current frame (animated deform or setup). */
  function currentMeshVertices(slotId: string): { x: number; y: number }[] | null {
    const s = getState()
    const slot = s.doc.slots.find((sl) => sl.id === slotId)
    const mesh = slot && editMeshOf(slot)
    if (!slot || !mesh) return null
    const anim =
      s.mode === 'animate'
        ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
        : null
    return resolveDeform(anim, deformTrackKey(slot, editImgOf(slot)), s.playhead, mesh.vertices)
  }

  /** Hit-test mesh vertices of the selected slot in screen space. */
  function meshVertexHit(sx: number, sy: number): { slotId: string; index: number } | null {
    const s = getState()
    const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
    const mesh = slot && editMeshOf(slot)
    if (!slot || !mesh || mesh.weights) return null // skinned meshes are bone-driven
    const m = slotImageMatrix(slot.id)
    if (!m) return null
    const view = s.view
    let bestIndex = -1
    let bestDist = 10
    const verts = currentMeshVertices(slot.id) ?? mesh.vertices
    verts.forEach((v, i) => {
      const [wx, wy] = applyToPoint(m, v.x, v.y)
      const px = wx * view.zoom + view.panX
      const py = wy * view.zoom + view.panY
      const d = Math.hypot(px - sx, py - sy)
      if (d < bestDist) {
        bestDist = d
        bestIndex = i
      }
    })
    return bestIndex >= 0 ? { slotId: slot.id, index: bestIndex } : null
  }

  /** World position of an effector's IK pole handle (stored, or a default). */
  function polePos(boneId: string): { x: number; y: number } {
    const s = getState()
    const stored = s.poleTargets[boneId]
    if (stored) return stored
    const bw = worldMatrices().get(boneId)
    if (!bw) return { x: 0, y: 0 }
    const [ox, oy] = originOf(bw)
    return { x: ox, y: oy - 60 }
  }

  /** Hit-test a skinned mesh's vertices (world positions) for weight painting. */
  /** Brush dab: every weighted vertex within `radius` px, with a soft falloff (1 at the
   * centre → 0 at the edge), as {index, falloff}. */
  function paintVerticesInRadius(sx: number, sy: number, radius: number) {
    const s = getState()
    const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
    const mesh = slot && editMeshOf(slot)
    if (!mesh?.weights) return []
    const verts = skinVertices(mesh.weights, worldMatrices())
    const view = s.view
    const out: { index: number; falloff: number }[] = []
    verts.forEach((v, i) => {
      const px = v.x * view.zoom + view.panX
      const py = v.y * view.zoom + view.panY
      const d = Math.hypot(px - sx, py - sy)
      if (d <= radius) {
        const t = 1 - d / radius
        out.push({ index: i, falloff: t * t * (3 - 2 * t) }) // smoothstep
      }
    })
    return out
  }

  /** Apply one brush dab at (sx,sy). `sign` is +1 to add weight, -1 to erase. */
  function paintDab(sx: number, sy: number, sign: number) {
    const s = getState()
    if (!s.paintBoneId || !s.selectedSlotId) return
    const hits = paintVerticesInRadius(sx, sy, s.paintRadius)
    if (!hits.length) return
    s.paintWeightsBatch(
      s.selectedSlotId,
      s.paintBoneId,
      hits.map((h) => ({ index: h.index, delta: sign * s.paintStrength * h.falloff })),
    )
  }

  /** Smooth/blur the weights of vertices under the brush toward their neighbors. */
  function smoothDab(sx: number, sy: number) {
    const s = getState()
    if (!s.selectedSlotId) return
    const hits = paintVerticesInRadius(sx, sy, s.paintRadius)
    if (!hits.length) return
    s.smoothWeights(
      s.selectedSlotId,
      hits.map((h) => ({ index: h.index, amount: s.paintStrength * h.falloff })),
    )
  }

  /** True when the weight brush is usable on the current selection. */
  function brushActive(s: ReturnType<typeof getState>) {
    const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
    return !!slot?.mesh?.weights && (s.paintMode === 'smooth' || !!s.paintBoneId)
  }

  /** Hit-test path control points in screen space. */
  function pathVertexHit(sx: number, sy: number): { pathId: string; index: number } | null {
    const s = getState()
    const world = worldMatrices()
    const view = s.view
    let bestId = ''
    let bestIndex = -1
    let bestDist = 10
    for (const path of s.doc.paths ?? []) {
      const bw = world.get(path.boneId)
      if (!bw) continue
      for (let i = 0; i < path.points.length; i++) {
        const [wx, wy] = applyToPoint(bw, path.points[i].x, path.points[i].y)
        const px = wx * view.zoom + view.panX
        const py = wy * view.zoom + view.panY
        const d = Math.hypot(px - sx, py - sy)
        if (d < bestDist) {
          bestDist = d
          bestIndex = i
          bestId = path.id
        }
      }
    }
    return bestIndex >= 0 ? { pathId: bestId, index: bestIndex } : null
  }

  /** Hit-test all bounding-box vertices in screen space. */
  function bboxVertexHit(sx: number, sy: number): { bboxId: string; index: number } | null {
    const s = getState()
    const world = worldMatrices()
    const view = s.view
    let bestId = ''
    let bestIndex = -1
    let bestDist = 10
    for (const bb of s.doc.boundingBoxes ?? []) {
      const bw = world.get(bb.boneId)
      if (!bw) continue
      for (let i = 0; i < bb.points.length; i++) {
        const [wx, wy] = applyToPoint(bw, bb.points[i].x, bb.points[i].y)
        const px = wx * view.zoom + view.panX
        const py = wy * view.zoom + view.panY
        const d = Math.hypot(px - sx, py - sy)
        if (d < bestDist) {
          bestDist = d
          bestIndex = i
          bestId = bb.id
        }
      }
    }
    return bestIndex >= 0 ? { bboxId: bestId, index: bestIndex } : null
  }

  /** Hit-test point-attachment pivots in screen space (returns the nearest within grab radius). */
  function pointHit(sx: number, sy: number): string | null {
    const s = getState()
    const world = worldMatrices()
    const view = s.view
    let bestId: string | null = null
    let bestDist = 10
    for (const pt of s.doc.points ?? []) {
      const bw = world.get(pt.boneId)
      if (!bw) continue
      const [wx, wy] = applyToPoint(bw, pt.x, pt.y)
      const d = Math.hypot(wx * view.zoom + view.panX - sx, wy * view.zoom + view.panY - sy)
      if (d < bestDist) { bestDist = d; bestId = pt.id }
    }
    return bestId
  }

  /** Hit-test the selected slot's clip-polygon vertices in screen space. */
  function clipVertexHit(sx: number, sy: number): { slotId: string; index: number } | null {
    const s = getState()
    const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
    if (!slot?.clip) return null
    const world = worldMatrices()
    const bw = world.get(slot.boneId)
    if (!bw) return null
    const view = s.view
    let bestIndex = -1
    let bestDist = 10
    for (let i = 0; i < slot.clip.points.length; i++) {
      const [wx, wy] = applyToPoint(bw, slot.clip.points[i].x, slot.clip.points[i].y)
      const d = Math.hypot(wx * view.zoom + view.panX - sx, wy * view.zoom + view.panY - sy)
      if (d < bestDist) { bestDist = d; bestIndex = i }
    }
    return bestIndex >= 0 ? { slotId: slot.id, index: bestIndex } : null
  }

  /** Hit-test the in-progress mesh-trace points in screen space. Returns the index or -1. */
  function traceVertexHit(sx: number, sy: number): number {
    const s = getState()
    if (!s.meshTrace) return -1
    const m = slotImageMatrix(s.meshTrace.slotId)
    if (!m) return -1
    const view = s.view
    let best = 10, idx = -1
    s.meshTrace.points.forEach((p, i) => {
      const [wx, wy] = applyToPoint(m, p.x, p.y)
      const d = Math.hypot(wx * view.zoom + view.panX - sx, wy * view.zoom + view.panY - sy)
      if (d < best) { best = d; idx = i }
    })
    return idx
  }

  /** Hit-test the nearest insertable polygon EDGE for the active tool (path/bbox/clip), in screen
   *  space. Returns the segment to insert after + the projected point in bone-local coords. */
  function polyEdgeHit(
    sx: number,
    sy: number,
  ): { kind: 'path' | 'bbox' | 'clip'; id?: string; slotId?: string; afterIndex: number; lx: number; ly: number } | null {
    const s = getState()
    const world = worldMatrices()
    const view = s.view
    let best: { kind: 'path' | 'bbox' | 'clip'; id?: string; slotId?: string; afterIndex: number; lx: number; ly: number } | null = null
    let bestD = 8 // px — must be closer than the 10px vertex grab so vertices win

    const scan = (
      bw: Mat,
      pts: { x: number; y: number }[],
      closed: boolean,
      emit: (afterIndex: number, lx: number, ly: number) => typeof best,
    ) => {
      const sp = pts.map((p) => {
        const [wx, wy] = applyToPoint(bw, p.x, p.y)
        return [wx * view.zoom + view.panX, wy * view.zoom + view.panY] as [number, number]
      })
      const n = pts.length
      const segs = closed ? n : n - 1
      for (let i = 0; i < segs; i++) {
        const a = sp[i], b = sp[(i + 1) % n]
        const dx = b[0] - a[0], dy = b[1] - a[1]
        const len2 = dx * dx + dy * dy || 1
        const t = Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sy - a[1]) * dy) / len2))
        const px = a[0] + dx * t, py = a[1] + dy * t
        const d = Math.hypot(sx - px, sy - py)
        if (d < bestD) {
          bestD = d
          const [wx, wy] = screenToWorld(px, py)
          const [lx, ly] = applyToPoint(invert(bw), wx, wy)
          best = emit(i, lx, ly)
        }
      }
    }

    if (s.tool === 'path') {
      for (const path of s.doc.paths ?? []) {
        const bw = world.get(path.boneId)
        if (bw && path.points.length >= 2) scan(bw, path.points, false, (afterIndex, lx, ly) => ({ kind: 'path', id: path.id, afterIndex, lx, ly }))
      }
    } else if (s.tool === 'bbox') {
      for (const bb of s.doc.boundingBoxes ?? []) {
        const bw = world.get(bb.boneId)
        if (bw && bb.points.length >= 2) scan(bw, bb.points, true, (afterIndex, lx, ly) => ({ kind: 'bbox', id: bb.id, afterIndex, lx, ly }))
      }
    } else if (s.tool === 'clip') {
      const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
      const bw = slot?.clip ? world.get(slot.boneId) : null
      if (slot?.clip && bw && slot.clip.points.length >= 2) scan(bw, slot.clip.points, true, (afterIndex, lx, ly) => ({ kind: 'clip', slotId: slot.id, afterIndex, lx, ly }))
    }
    return best
  }

  function localTransformForEdit(boneId: string): Transform {
    const s = getState()
    const anim =
      s.mode === 'animate'
        ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
        : null
    const locals = resolveLocals(s.doc.bones, anim, s.playhead)
    return { ...(locals.get(boneId) ?? s.doc.bones.find((b) => b.id === boneId)!.setup) }
  }

  /** What the select-tool transform gizmo edits, given a bone (+ optional slot). When a part/slot is
   *  selected, the gizmo targets the slot's OFFSET — so it draws on the artwork and rotate/scale
   *  pivot at the art — instead of the far-away bone origin. `parentW` is the frame the edited
   *  transform is relative to (a bone's parent, or the slot's bone). */
  function gizmoCtx(boneId: string, slotId?: string) {
    const s = getState()
    const bw = worldMatrices().get(boneId)!
    if (slotId) {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)!
      return {
        // unit-scale frame (rotation + position only) so handles don't mirror on a flipped part
        gm: multiply(bw, transformToMatrix({ ...slot.offset, scaleX: 1, scaleY: 1 })),
        parentW: bw,
        cur: () => getState().doc.slots.find((sl) => sl.id === slotId)!.offset,
        apply: (patch: Partial<Transform>) => getState().updateSlotOffset(slotId, patch),
      }
    }
    const bone = s.doc.bones.find((b) => b.id === boneId)!
    return {
      gm: bw,
      parentW: bone.parentId ? worldMatrices().get(bone.parentId)! : IDENTITY,
      cur: () => localTransformForEdit(boneId),
      apply: (patch: Partial<Transform>) => getState().applyTransformEdit(boneId, { ...localTransformForEdit(boneId), ...patch }),
    }
  }

  /** The current gizmo target from the live selection: the selected part's slot offset, else the bone. */
  function gizmoTarget() {
    const s = getState()
    if (s.tool !== 'select' || !s.selectedBoneId) return null
    if (!worldMatrices().get(s.selectedBoneId)) return null
    const slot = s.selectedSlotId ? s.doc.slots.find((sl) => sl.id === s.selectedSlotId && sl.boneId === s.selectedBoneId) : null
    const ctx = gizmoCtx(s.selectedBoneId, slot?.id)
    return { ...ctx, boneId: s.selectedBoneId, slotId: slot?.id as string | undefined, isRoot: !slot && s.selectedBoneId === 'root' }
  }

  // Right-click menu on canvas handles/edges: delete a point, or add one on an edge. Falls back to
  // the browser's menu when no editable tool is active.
  function onContextMenu(e: React.MouseEvent) {
    const s = getState()
    const editable = !!s.meshTrace || s.tool === 'path' || s.tool === 'bbox' || s.tool === 'clip'
    if (!editable) return
    e.preventDefault()
    const r = canvasRef.current!.getBoundingClientRect()
    const sx = e.clientX - r.left, sy = e.clientY - r.top
    const items: { label: string; danger?: boolean; onClick: () => void }[] = []
    const del = (fn: () => void) => items.push({ label: '✕ Delete point', danger: true, onClick: fn })
    const add = (fn: () => void) => items.push({ label: '＋ Add point here', onClick: fn })

    if (s.meshTrace) {
      const hit = traceVertexHit(sx, sy)
      if (hit >= 0) del(() => s.deleteTracePoint(hit))
      if (s.meshTrace.points.length >= 3) items.push({ label: '✓ Finish outline', onClick: () => s.finishMeshTrace() })
      items.push({ label: '⊘ Cancel trace', danger: true, onClick: () => s.cancelMeshTrace() })
    } else if (s.tool === 'path') {
      const v = pathVertexHit(sx, sy)
      if (v) del(() => s.deletePathPoint(v.pathId, v.index))
      else { const ed = polyEdgeHit(sx, sy); if (ed?.id) add(() => s.insertPathPoint(ed.id!, ed.afterIndex, ed.lx, ed.ly)) }
    } else if (s.tool === 'bbox') {
      const v = bboxVertexHit(sx, sy)
      if (v) del(() => s.deleteBBoxPoint(v.bboxId, v.index))
      else { const ed = polyEdgeHit(sx, sy); if (ed?.id) add(() => s.insertBBoxPoint(ed.id!, ed.afterIndex, ed.lx, ed.ly)) }
    } else if (s.tool === 'clip') {
      const v = clipVertexHit(sx, sy)
      if (v) del(() => s.deleteClipPoint(v.slotId, v.index))
      else { const ed = polyEdgeHit(sx, sy); if (ed?.slotId) add(() => s.insertClipPoint(ed.slotId!, ed.afterIndex, ed.lx, ed.ly)) }
    }
    if (items.length) setCtxMenu({ x: e.clientX, y: e.clientY, items })
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button === 2) return // right-click is handled by onContextMenu, not a drag
    setCtxMenu(null)
    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    const sx = e.clientX - r.left
    const sy = e.clientY - r.top
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      /* synthetic / inactive pointer */
    }
    const s = getState()

    if (e.button === 1 || space.current) {
      if (space.current) spacePanned.current = true
      drag.current = { kind: 'pan', startX: sx, startY: sy }
      return
    }

    // on-canvas controllers take priority: knob = drive bone, pad body = move the widget
    for (const ctrl of s.doc.controllers ?? []) {
      const bone = s.doc.bones.find((b) => b.id === ctrl.boneId)
      if (!bone) continue
      const pcx = ctrl.cx * s.view.zoom + s.view.panX
      const pcy = ctrl.cy * s.view.zoom + s.view.panY
      const rad = ctrl.radius * s.view.zoom
      const mode = ctrl.mode ?? 'xy'
      const cur = localTransformForEdit(ctrl.boneId)
      const nx = mode === 'y' ? 0 : Math.max(-1, Math.min(1, (cur.x - bone.setup.x) / (ctrl.range || 1)))
      const ny = mode === 'x' ? 0 : Math.max(-1, Math.min(1, (cur.y - bone.setup.y) / (ctrl.range || 1)))
      const kx = pcx + nx * rad, ky = pcy + ny * rad
      if (Math.hypot(sx - kx, sy - ky) <= 12) { drag.current = { kind: 'ctrlKnob', startX: sx, startY: sy, controllerId: ctrl.id }; return }
      const bodyHit =
        mode === 'xy' ? Math.hypot(sx - pcx, sy - pcy) <= rad + 6
          : mode === 'x' ? Math.abs(sy - pcy) <= 10 && Math.abs(sx - pcx) <= rad + 6
            : Math.abs(sx - pcx) <= 10 && Math.abs(sy - pcy) <= rad + 6
      if (bodyHit) {
        drag.current = { kind: 'ctrlPad', startX: sx, startY: sy, controllerId: ctrl.id, downLocalX: sx - pcx, downLocalY: sy - pcy }
        return
      }
    }

    if (s.tool === 'point') {
      // grab an existing point, else drop a new one anchored to the selected bone (or the bone of
      // the part under the cursor, else root) and immediately drag it into place
      const hitId = pointHit(sx, sy)
      if (hitId) {
        s.selectPoint(hitId)
        drag.current = { kind: 'pointMove', startX: sx, startY: sy, pointId: hitId }
        return
      }
      let boneId = s.selectedBoneId
      const sid = slotUnder(sx, sy)
      if (sid) { const sl = s.doc.slots.find((x) => x.id === sid); if (sl) boneId = sl.boneId }
      if (!boneId) boneId = 'root'
      const bw = worldMatrices().get(boneId)
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = bw ? applyToPoint(invert(bw), wx, wy) : [wx, wy]
      s.addPoint(boneId, lx, ly)
      drag.current = { kind: 'pointMove', startX: sx, startY: sy, pointId: useStore.getState().selectedPointId ?? undefined }
      return
    }

    if (s.tool === 'origin') {
      // grab a bone by its joint/tip, OR by clicking the part it drives (so you can drag the pivot
      // straight onto the artwork — the art stays put while the origin moves under it)
      const hit = pickBone(sx, sy)
      let boneId = hit?.id ?? null
      if (!boneId) {
        const sid = slotUnder(sx, sy)
        const sl = sid ? s.doc.slots.find((x) => x.id === sid) : null
        if (sl) { boneId = sl.boneId; s.selectSlot(sl.id) }
      }
      if (boneId) {
        s.selectBone(boneId)
        drag.current = { kind: 'moveOrigin', startX: sx, startY: sy, boneId }
      } else {
        drag.current = { kind: 'pan', startX: sx, startY: sy }
      }
      return
    }

    if (s.tool === 'ik') {
      // grab a persistent IK target handle first
      for (const con of s.doc.ikConstraints ?? []) {
        const hx = con.x * s.view.zoom + s.view.panX
        const hy = con.y * s.view.zoom + s.view.panY
        if (Math.hypot(hx - sx, hy - sy) < 12) {
          drag.current = { kind: 'ikTarget', startX: sx, startY: sy, ikId: con.id }
          return
        }
      }
      // grab the pole handle of the selected effector first
      const selBone = s.doc.bones.find((b) => b.id === s.selectedBoneId)
      if (selBone?.parentId) {
        const pole = polePos(selBone.id)
        const psx = pole.x * s.view.zoom + s.view.panX
        const psy = pole.y * s.view.zoom + s.view.panY
        if (Math.hypot(psx - sx, psy - sy) < 12) {
          drag.current = { kind: 'poleDrag', startX: sx, startY: sy, boneId: selBone.id }
          return
        }
      }
      const hit = pickBone(sx, sy)
      const bone = hit && s.doc.bones.find((b) => b.id === hit.id)
      if (bone && bone.parentId) {
        s.selectBone(hit!.id)
        drag.current = { kind: 'ik', startX: sx, startY: sy, boneId: hit!.id }
      } else {
        drag.current = { kind: 'pan', startX: sx, startY: sy }
      }
      return
    }

    if (s.tool === 'path') {
      const hit = pathVertexHit(sx, sy)
      if (hit) {
        s.selectPath(hit.pathId)
        if (e.altKey) { s.deletePathPoint(hit.pathId, hit.index); drag.current = { kind: 'none', startX: sx, startY: sy }; requestRender(); return }
        drag.current = { kind: 'pathVertex', startX: sx, startY: sy, pathId: hit.pathId, vertexIndex: hit.index }
      } else {
        const edge = polyEdgeHit(sx, sy) // click an edge to insert a point and grab it
        if (edge?.id) {
          s.selectPath(edge.id)
          s.insertPathPoint(edge.id, edge.afterIndex, edge.lx, edge.ly)
          drag.current = { kind: 'pathVertex', startX: sx, startY: sy, pathId: edge.id, vertexIndex: edge.afterIndex + 1 }
        } else {
          // select the bone of the clicked part, so the Inspector shows the ∿ Path button
          const sid = slotUnder(sx, sy)
          const sl = sid ? s.doc.slots.find((x) => x.id === sid) : null
          if (sl) s.selectBone(sl.boneId)
          drag.current = { kind: 'pan', startX: sx, startY: sy }
        }
      }
      return
    }

    if (s.tool === 'bbox') {
      const hit = bboxVertexHit(sx, sy)
      if (hit) {
        s.selectBBox(hit.bboxId)
        if (e.altKey) { s.deleteBBoxPoint(hit.bboxId, hit.index); drag.current = { kind: 'none', startX: sx, startY: sy }; requestRender(); return }
        drag.current = { kind: 'bboxVertex', startX: sx, startY: sy, bboxId: hit.bboxId, vertexIndex: hit.index }
      } else {
        const edge = polyEdgeHit(sx, sy)
        if (edge?.id) {
          s.selectBBox(edge.id)
          s.insertBBoxPoint(edge.id, edge.afterIndex, edge.lx, edge.ly)
          drag.current = { kind: 'bboxVertex', startX: sx, startY: sy, bboxId: edge.id, vertexIndex: edge.afterIndex + 1 }
        } else {
          // select the bone of the clicked part, so the Inspector shows the ▱ Box button
          const sid = slotUnder(sx, sy)
          const sl = sid ? s.doc.slots.find((x) => x.id === sid) : null
          if (sl) s.selectBone(sl.boneId)
          drag.current = { kind: 'pan', startX: sx, startY: sy }
        }
      }
      return
    }

    if (s.tool === 'clip') {
      const hit = clipVertexHit(sx, sy)
      if (hit) {
        if (e.altKey) { s.deleteClipPoint(hit.slotId, hit.index); drag.current = { kind: 'none', startX: sx, startY: sy }; requestRender(); return }
        drag.current = { kind: 'clipVertex', startX: sx, startY: sy, clipSlotId: hit.slotId, vertexIndex: hit.index }
      } else {
        const edge = polyEdgeHit(sx, sy)
        if (edge?.slotId) {
          s.insertClipPoint(edge.slotId, edge.afterIndex, edge.lx, edge.ly)
          drag.current = { kind: 'clipVertex', startX: sx, startY: sy, clipSlotId: edge.slotId, vertexIndex: edge.afterIndex + 1 }
        } else {
          // select the clicked part so the Inspector shows its Clipping section
          const sid = slotUnder(sx, sy)
          if (sid) s.selectSlot(sid)
          drag.current = { kind: 'pan', startX: sx, startY: sy }
        }
      }
      return
    }

    if (s.tool === 'mesh') {
      // drawing freehand topology guide strokes?
      if (s.meshGuides) {
        const m = slotImageMatrix(s.meshGuides.slotId)
        if (m) {
          const [wx, wy] = screenToWorld(sx, sy)
          const [lx, ly] = applyToPoint(invert(m), wx, wy)
          guideStroke.current = [{ x: lx, y: ly }]
        }
        drag.current = { kind: 'guideStroke', startX: sx, startY: sy }
        return
      }
      // tracing a custom outline?
      if (s.meshTrace) {
        const m = slotImageMatrix(s.meshTrace.slotId)
        if (m) {
          // grabbed an existing trace point? Alt-click removes it; otherwise start a drag. A drag on
          // the first point repositions it, while a click (no movement) closes the loop — decided in
          // onPointerUp so point 0 is both the close handle AND draggable.
          const hit = traceVertexHit(sx, sy)
          if (hit >= 0) {
            if (e.altKey) { s.deleteTracePoint(hit); drag.current = { kind: 'none', startX: sx, startY: sy }; requestRender(); return }
            drag.current = { kind: 'traceVertex', startX: sx, startY: sy, vertexIndex: hit }
            return
          }
          // otherwise append a new point
          const [wx, wy] = screenToWorld(sx, sy)
          const [lx, ly] = applyToPoint(invert(m), wx, wy)
          s.addTracePoint(lx, ly)
        }
        drag.current = { kind: 'none', startX: sx, startY: sy }
        return
      }
      // weight brush on a skinned mesh (radius + strength + erase, or smooth/blur)
      const selSlot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
      if (selSlot?.mesh?.weights && brushActive(s)) {
        if (s.paintMode === 'smooth') {
          smoothDab(sx, sy)
          drag.current = { kind: 'paintWeight', startX: sx, startY: sy, slotId: selSlot.id, brush: 0 }
        } else {
          const erase = s.paintErase !== e.shiftKey // Shift temporarily inverts add/erase
          const sign = erase ? -1 : 1
          paintDab(sx, sy, sign)
          drag.current = { kind: 'paintWeight', startX: sx, startY: sy, slotId: selSlot.id, brush: sign }
        }
        return
      }
      const hit = meshVertexHit(sx, sy)
      if (hit) {
        const m = slotImageMatrix(hit.slotId)!
        const [dwx, dwy] = screenToWorld(sx, sy)
        const [downLx, downLy] = applyToPoint(invert(m), dwx, dwy)
        const verts = currentMeshVertices(hit.slotId) ?? s.doc.slots.find((sl) => sl.id === hit.slotId)!.mesh!.vertices
        const sel = s.meshSel
        let edits: { index: number; sx: number; sy: number; weight: number }[]
        if (sel && sel.slotId === hit.slotId && sel.indices.length > 1 && sel.indices.includes(hit.index)) {
          // dragging within an explicit multi-selection → move the whole group rigidly
          edits = sel.indices.map((i) => ({ index: i, sx: verts[i].x, sy: verts[i].y, weight: 1 }))
        } else if (s.meshSoftRadius > 0) {
          // soft / proportional: this vertex + neighbours within the radius, smooth falloff
          const c = verts[hit.index]
          edits = []
          verts.forEach((v, i) => {
            const d = Math.hypot(v.x - c.x, v.y - c.y)
            if (d <= s.meshSoftRadius) edits.push({ index: i, sx: v.x, sy: v.y, weight: 0.5 + 0.5 * Math.cos((Math.PI * d) / s.meshSoftRadius) })
          })
          s.selectMeshVerts(hit.slotId, edits.map((e) => e.index))
        } else {
          edits = [{ index: hit.index, sx: verts[hit.index].x, sy: verts[hit.index].y, weight: 1 }]
          s.selectMeshVerts(hit.slotId, [hit.index])
        }
        drag.current = { kind: 'meshVertex', startX: sx, startY: sy, slotId: hit.slotId, meshEdits: edits, downLocalX: downLx, downLocalY: downLy }
      } else {
        const selSlot = s.selectedSlotId ? s.doc.slots.find((sl) => sl.id === s.selectedSlotId) : null
        if (selSlot?.mesh) {
          // rubber-band select vertices of the current mesh
          boxSel.current = { x0: sx, y0: sy, x1: sx, y1: sy }
          drag.current = { kind: 'meshBox', startX: sx, startY: sy }
        } else {
          // clicking a part selects its slot, so the Inspector shows the mesh controls
          const sid = slotUnder(sx, sy)
          if (sid && sid !== s.selectedSlotId) s.selectSlot(sid)
          drag.current = { kind: 'pan', startX: sx, startY: sy }
        }
      }
      return
    }

    if (s.tool === 'bone') {
      // create a bone as a child of the selected bone; origin = press point
      const parentId = s.selectedBoneId ?? 'root'
      const world = worldMatrices()
      const pmat = world.get(parentId)!
      const [wx, wy] = screenToWorld(sx, sy)
      let [lx, ly] = applyToPoint(invert(pmat), wx, wy)
      // tip-snap: pressing near the parent bone's tip starts the new bone exactly there → clean chains
      const parent = s.doc.bones.find((b) => b.id === parentId)
      if (parent && parent.length > 0) {
        const [twx, twy] = applyToPoint(pmat, parent.length, 0) // parent tip in world
        if (Math.hypot(wx - twx, wy - twy) <= 14 / s.view.zoom) { lx = parent.length; ly = 0 }
      }
      drag.current = {
        kind: 'createBone',
        startX: sx,
        startY: sy,
        boneId: parentId,
        originLocalX: lx,
        originLocalY: ly,
      }
      return
    }

    // select tool + Shift (setup): multi-select — click a part to toggle it in/out of the
    // selection, or drag empty canvas to rubber-band select parts
    if (s.mode === 'setup' && s.tool === 'select' && e.shiftKey) {
      const sid = slotUnder(sx, sy)
      if (sid) {
        // seed the selection with the currently-selected part so Shift-click ADDS to it
        if (s.selectedSlotId && !s.selectedSlotIds.length) s.setSlotSelection([s.selectedSlotId])
        getState().toggleSlotSelection(sid)
      } else {
        drag.current = { kind: 'marqueeSelect', startX: sx, startY: sy, curX: sx, curY: sy }
      }
      requestRender()
      return
    }
    // multi-selection box grips (rotate above the top edge, scale at the bottom-right corner),
    // then: drag any part of the selection → move the WHOLE selection together
    if (s.mode === 'setup' && s.tool === 'select' && s.selectedSlotIds.length > 1) {
      const world = worldMatrices()
      const box = multiSelBox(s)
      if (box) {
        const cx = (box.minX + box.maxX) / 2
        const onRotate = Math.hypot(sx - cx, sy - (box.minY - 24)) <= 10
        const onScale = Math.hypot(sx - box.maxX, sy - box.maxY) <= 10
        if (onRotate || onScale) {
          const pivot = { x: 0, y: 0 }
          ;[pivot.x, pivot.y] = screenToWorld((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2)
          const plan = groupPlan(s)
          const groupTargets = [
            ...plan.bones.map((b) => {
              const pw = b.parentId ? world.get(b.parentId)! : IDENTITY
              const [w0x, w0y] = applyToPoint(pw, b.setup.x, b.setup.y)
              return { kind: 'bone' as const, id: b.id, w0x, w0y, invFull: invert(pw), rot0: b.setup.rotation, sx0: b.setup.scaleX, sy0: b.setup.scaleY }
            }),
            ...plan.slots.map((x) => {
              const bw = world.get(x.boneId) ?? IDENTITY
              const [w0x, w0y] = applyToPoint(bw, x.offset.x, x.offset.y)
              return { kind: 'slot' as const, id: x.id, w0x, w0y, invFull: invert(bw), rot0: x.offset.rotation, sx0: x.offset.scaleX, sy0: x.offset.scaleY }
            }),
          ]
          const [gwx, gwy] = screenToWorld(sx, sy)
          drag.current = {
            kind: onRotate ? 'groupRotate' : 'groupScale', startX: sx, startY: sy,
            groupPivot: pivot, groupTargets,
            angStart: Math.atan2(gwy - pivot.y, gwx - pivot.x),
            startProj: Math.hypot(gwx - pivot.x, gwy - pivot.y) || 1,
          }
          return
        }
      }
      const sid = slotUnder(sx, sy)
      if (sid && s.selectedSlotIds.includes(sid)) {
        const plan = groupPlan(s)
        const lin = (m: Mat): [number, number, number, number] => [m[0], m[1], m[2], m[3]]
        drag.current = {
          kind: 'moveGroup', startX: sx, startY: sy,
          groupBones: plan.bones.map((b) => ({
            id: b.id, x0: b.setup.x, y0: b.setup.y,
            inv: lin(invert(b.parentId ? world.get(b.parentId)! : IDENTITY)),
          })),
          // parts whose bone chain is NOT moving (e.g. freshly-sliced parts on root) translate
          // their slot offsets instead
          groupSlots: plan.slots.map((x) => ({
            id: x.id, x0: x.offset.x, y0: x.offset.y,
            inv: lin(invert(world.get(x.boneId) ?? IDENTITY)),
          })),
        }
        return
      }
    }
    // select tool — first, grab the selected part's move handle (setup mode) if pressed
    if (s.mode === 'setup' && s.selectedSlotId) {
      const slot = s.doc.slots.find((sl) => sl.id === s.selectedSlotId)
      const bw = slot && worldMatrices().get(slot.boneId)
      if (slot && bw) {
        const [wx, wy] = applyToPoint(bw, slot.offset.x, slot.offset.y)
        const hsx = wx * s.view.zoom + s.view.panX
        const hsy = wy * s.view.zoom + s.view.panY
        if (Math.hypot(hsx - sx, hsy - sy) <= 10) {
          drag.current = {
            kind: 'moveSlot',
            startX: sx,
            startY: sy,
            slotId: slot.id,
            boneId: slot.boneId,
            offStartX: slot.offset.x,
            offStartY: slot.offset.y,
          }
          return
        }
      }
    }
    // the select-tool gizmo: edits the selected PART's slot offset (drawn on the art) or the bone
    const giz = gizmoTarget()
    // directional move arrows (translate locked to one axis)
    if (giz) {
      const bw = giz.gm
      const ox = bw[4] * s.view.zoom + s.view.panX
      const oy = bw[5] * s.view.zoom + s.view.panY
      const nbx = Math.hypot(bw[0], bw[1]) || 1
      const nby = Math.hypot(bw[2], bw[3]) || 1
      const axes: { axis: 'x' | 'y'; ux: number; uy: number }[] =
        s.gizmoSpace === 'local'
          ? [
              { axis: 'x', ux: bw[0] / nbx, uy: bw[1] / nbx },
              { axis: 'y', ux: bw[2] / nby, uy: bw[3] / nby },
            ]
          : [
              { axis: 'x', ux: 1, uy: 0 },
              { axis: 'y', ux: 0, uy: 1 },
            ]
      const MOV = giz.isRoot ? MOVE_AXIS * MASTER_M : MOVE_AXIS
      const HEAD = giz.isRoot ? MOVE_HEAD * 1.25 : MOVE_HEAD
      for (const a of axes) {
        const t = (sx - ox) * a.ux + (sy - oy) * a.uy // projection along the axis
        const perp = Math.abs((sx - ox) * -a.uy + (sy - oy) * a.ux)
        if (t >= 6 && t <= MOV + HEAD + 3 && perp <= 6) {
          const [gwx, gwy] = screenToWorld(sx, sy)
          drag.current = {
            kind: 'moveAxis', startX: sx, startY: sy, boneId: giz.boneId, slotId: giz.slotId,
            moveAxis: a.axis, axWX: a.ux, axWY: a.uy,
            originLocalX: bw[4], originLocalY: bw[5], // gizmo's start WORLD origin
            downLocalX: gwx, downLocalY: gwy,
          }
          return
        }
      }
    }
    // uniform (proportional) scale handle — the gold circle on the diagonal
    if (giz) {
      const bw = giz.gm
      const ox = bw[4] * s.view.zoom + s.view.panX
      const oy = bw[5] * s.view.zoom + s.view.panY
      const SCL = giz.isRoot ? SCALE_R * MASTER_M : SCALE_R
      const nx = Math.hypot(bw[0], bw[1]) || 1, ny = Math.hypot(bw[2], bw[3]) || 1
      const cux = bw[0] / nx + bw[2] / ny, cuy = bw[1] / nx + bw[3] / ny
      const cn = Math.hypot(cux, cuy) || 1
      const hx = ox + (cux / cn) * SCL, hy = oy + (cuy / cn) * SCL
      if (Math.hypot(sx - hx, sy - hy) <= 9) {
        const cur = giz.cur()
        drag.current = {
          kind: 'scaleBone', startX: sx, startY: sy, boneId: giz.boneId, slotId: giz.slotId,
          scaleAxis: 'xy', startScaleX: cur.scaleX, startScaleY: cur.scaleY,
          startProj: Math.hypot(sx - ox, sy - oy) || 1,
        }
        return
      }
    }
    // scale handles (square handles outside the ring)
    if (giz) {
      const bw = giz.gm
      const ox = bw[4] * s.view.zoom + s.view.panX
      const oy = bw[5] * s.view.zoom + s.view.panY
      const axes: { axis: 'x' | 'y'; dx: number; dy: number }[] = [
        { axis: 'x', dx: bw[0], dy: bw[1] },
        { axis: 'y', dx: bw[2], dy: bw[3] },
      ]
      const SCL = giz.isRoot ? SCALE_R * MASTER_M : SCALE_R
      for (const ax of axes) {
        const n = Math.hypot(ax.dx, ax.dy) || 1
        const ux = ax.dx / n, uy = ax.dy / n
        const hx = ox + ux * SCL, hy = oy + uy * SCL
        if (Math.hypot(sx - hx, sy - hy) <= 8) {
          const cur = giz.cur()
          drag.current = {
            kind: 'scaleBone', startX: sx, startY: sy, boneId: giz.boneId, slotId: giz.slotId,
            scaleAxis: ax.axis, startScaleX: cur.scaleX, startScaleY: cur.scaleY,
            startProj: (sx - ox) * ux + (sy - oy) * uy,
          }
          return
        }
      }
    }
    // rotation ring takes priority near its circumference
    if (giz) {
      const bw = giz.gm
      const ox = bw[4] * s.view.zoom + s.view.panX
      const oy = bw[5] * s.view.zoom + s.view.panY
      const RING = giz.isRoot ? ROT_RING * MASTER_M : ROT_RING
      if (Math.abs(Math.hypot(sx - ox, sy - oy) - RING) <= 9) {
        const pinv = invert(giz.parentW)
        const [wx, wy] = screenToWorld(sx, sy)
        const [lx, ly] = applyToPoint(pinv, wx, wy)
        const cur = giz.cur()
        drag.current = {
          kind: 'rotateRing', startX: sx, startY: sy, boneId: giz.boneId, slotId: giz.slotId,
          rotStart: cur.rotation, angStart: Math.atan2(ly - cur.y, lx - cur.x) / DEG,
        }
        return
      }
    }
    const hit = pickBone(sx, sy)
    // a specific (non-root) bone joint/tip under the cursor → select & pose that bone
    if (hit && hit.id !== 'root') {
      s.selectBone(hit.id)
      // Alt in setup mode = ENDPOINT editing: reposition the joint/tip itself while children
      // keep their world placement (rig surgery, not posing)
      if (s.mode === 'setup' && e.altKey) {
        drag.current = {
          kind: hit.onTip ? 'endpointEnd' : 'endpointStart',
          startX: sx,
          startY: sy,
          boneId: hit.id,
        }
        return
      }
      drag.current = {
        kind: hit.onTip ? 'rotate' : 'translate',
        startX: sx,
        startY: sy,
        boneId: hit.id,
      }
      return
    }
    // otherwise prefer the PART under the cursor over the root anchor, so parts on root
    // (e.g. freshly-sliced ones) can be clicked and dragged instead of selecting root.
    const sid = slotUnder(sx, sy)
    const sl = sid ? s.doc.slots.find((x) => x.id === sid) : null
    if (sl) {
      s.selectBone(sl.boneId)
      s.selectSlot(sl.id)
      if (s.mode === 'setup') {
        // is the cursor on the small offset handle (the ✛ at the art anchor)? → nudge just the art
        const bw = worldMatrices().get(sl.boneId)
        const onHandle = (() => {
          if (!bw) return false
          const [ax, ay] = applyToPoint(bw, sl.offset.x, sl.offset.y)
          return Math.hypot(ax * s.view.zoom + s.view.panX - sx, ay * s.view.zoom + s.view.panY - sy) <= 12
        })()
        if (sl.boneId !== 'root' && !onHandle) {
          // part on its own bone → move the BONE so the art + its gizmo travel together
          const cur = localTransformForEdit(sl.boneId)
          drag.current = { kind: 'moveBone', startX: sx, startY: sy, boneId: sl.boneId, offStartX: cur.x, offStartY: cur.y }
        } else {
          // the offset handle, or a part sharing root (can't move root) → nudge the image offset
          drag.current = { kind: 'moveSlot', startX: sx, startY: sy, slotId: sl.id, boneId: sl.boneId, offStartX: sl.offset.x, offStartY: sl.offset.y }
        }
      } else {
        drag.current = { kind: 'pan', startX: sx, startY: sy }
      }
      return
    }
    // nothing but the root anchor here → select/translate root, or pan on empty space
    if (hit) {
      s.selectBone(hit.id)
      drag.current = { kind: 'translate', startX: sx, startY: sy, boneId: hit.id }
    } else {
      if (s.selectedSlotIds.length > 1) s.clearMultiSelect() // plain click on empty space drops the multi-selection
      drag.current = { kind: 'pan', startX: sx, startY: sy }
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current
    // track the weight-brush cursor on hover so the brush circle follows the pointer
    {
      const sp = getState()
      const on = sp.tool === 'mesh' && brushActive(sp)
      if (on || paintCursor.current.on) {
        const rc = canvasRef.current!.getBoundingClientRect()
        paintCursor.current = { x: e.clientX - rc.left, y: e.clientY - rc.top, on }
        requestRender()
      }
    }
    if (d.kind === 'none') {
      // hover feedback for the polygon tools: grab over a handle, copy (insert) over an edge
      const sp = getState()
      const cv = canvasRef.current!
      const rc = cv.getBoundingClientRect()
      const mx = e.clientX - rc.left, my = e.clientY - rc.top
      if (sp.meshTrace) {
        cv.style.cursor = traceVertexHit(mx, my) >= 0 ? 'grab' : 'crosshair'
      } else if (sp.tool === 'path' || sp.tool === 'bbox' || sp.tool === 'clip') {
        const overVert = sp.tool === 'path' ? pathVertexHit(mx, my) : sp.tool === 'bbox' ? bboxVertexHit(mx, my) : clipVertexHit(mx, my)
        cv.style.cursor = overVert ? (e.altKey ? 'pointer' : 'grab') : polyEdgeHit(mx, my) ? 'copy' : ''
      } else if (sp.tool === 'mesh' && !brushActive(sp)) {
        cv.style.cursor = meshVertexHit(mx, my) ? 'grab' : ''
      } else if (cv.style.cursor) {
        cv.style.cursor = ''
      }
      return
    }
    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    const sx = e.clientX - r.left
    const sy = e.clientY - r.top
    const s = getState()

    if (d.kind === 'guideStroke') {
      const m = s.meshGuides ? slotImageMatrix(s.meshGuides.slotId) : null
      if (m) {
        const [wx, wy] = screenToWorld(sx, sy)
        const [lx, ly] = applyToPoint(invert(m), wx, wy)
        const last = guideStroke.current[guideStroke.current.length - 1]
        if (!last || Math.hypot(lx - last.x, ly - last.y) > 2) {
          guideStroke.current.push({ x: lx, y: ly })
          requestRender()
        }
      }
      return
    }

    if (d.kind === 'pan') {
      s.setView({
        panX: s.view.panX + (sx - d.startX),
        panY: s.view.panY + (sy - d.startY),
      })
      d.startX = sx
      d.startY = sy
      return
    }

    if (d.kind === 'createBone') { d.curX = sx; d.curY = sy; requestRender(); return } // preview, finalized on up

    if (d.kind === 'moveOrigin') {
      const [wx, wy] = screenToWorld(sx, sy)
      s.moveBoneOrigin(d.boneId!, wx, wy)
      return
    }

    if (d.kind === 'meshVertex') {
      const m = slotImageMatrix(d.slotId!)
      if (!m || !d.meshEdits) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(m), wx, wy)
      const dx = lx - d.downLocalX!
      const dy = ly - d.downLocalY!
      s.applyMeshEditsMany(d.slotId!, d.meshEdits.map((a) => ({ index: a.index, x: a.sx + dx * a.weight, y: a.sy + dy * a.weight })))
      return
    }

    if (d.kind === 'meshBox') {
      if (boxSel.current) {
        boxSel.current.x1 = sx
        boxSel.current.y1 = sy
        requestRender()
      }
      return
    }

    if (d.kind === 'bboxVertex') {
      const bb = (s.doc.boundingBoxes ?? []).find((b) => b.id === d.bboxId)
      if (!bb) return
      const bw = worldMatrices().get(bb.boneId)
      if (!bw) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(bw), wx, wy)
      s.setBBoxPoint(d.bboxId!, d.vertexIndex!, lx, ly)
      return
    }

    if (d.kind === 'pointMove') {
      const pt = (s.doc.points ?? []).find((p) => p.id === d.pointId)
      if (!pt) return
      const bw = worldMatrices().get(pt.boneId)
      if (!bw) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(bw), wx, wy)
      s.setPointPos(d.pointId!, Math.round(lx), Math.round(ly))
      return
    }

    if (d.kind === 'clipVertex') {
      const slot = s.doc.slots.find((sl) => sl.id === d.clipSlotId)
      if (!slot?.clip) return
      const bw = worldMatrices().get(slot.boneId)
      if (!bw) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(bw), wx, wy)
      s.setClipPoint(d.clipSlotId!, d.vertexIndex!, Math.round(lx), Math.round(ly))
      return
    }

    if (d.kind === 'pathVertex') {
      const path = (s.doc.paths ?? []).find((p) => p.id === d.pathId)
      if (!path) return
      const bw = worldMatrices().get(path.boneId)
      if (!bw) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(bw), wx, wy)
      s.setPathPoint(d.pathId!, d.vertexIndex!, lx, ly)
      return
    }

    if (d.kind === 'traceVertex') {
      const tr = s.meshTrace
      const m = tr ? slotImageMatrix(tr.slotId) : null
      if (!m) return
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(m), wx, wy)
      s.setTracePoint(d.vertexIndex!, lx, ly)
      return
    }

    if (d.kind === 'paintWeight') {
      paintCursor.current = { x: sx, y: sy, on: true }
      if (s.paintMode === 'smooth') smoothDab(sx, sy)
      else if (s.paintBoneId) paintDab(sx, sy, d.brush! < 0 ? -1 : 1)
      return
    }

    if (d.kind === 'poleDrag') {
      const [wx, wy] = screenToWorld(sx, sy)
      s.setPoleTarget(d.boneId!, wx, wy)
      return
    }

    if (d.kind === 'ikTarget') {
      const [wx, wy] = screenToWorld(sx, sy)
      s.setIkTarget(d.ikId!, wx, wy)
      return
    }

    if (d.kind === 'rotateRing') {
      const g = gizmoCtx(d.boneId!, d.slotId)
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(invert(g.parentW), wx, wy)
      const cur = g.cur()
      const ang = Math.atan2(ly - cur.y, lx - cur.x) / DEG
      let rot = d.rotStart! + (ang - d.angStart!)
      if (e.shiftKey) rot = Math.round(rot / 15) * 15 // hold Shift to snap to 15°
      g.apply({ rotation: rot })
      return
    }

    if (d.kind === 'scaleBone') {
      const g = gizmoCtx(d.boneId!, d.slotId)
      const bw = g.gm
      const ox = bw[4] * s.view.zoom + s.view.panX
      const oy = bw[5] * s.view.zoom + s.view.panY
      // clamp MAGNITUDE to 0.05 while keeping the sign — so scaling a FLIPPED part (negative
      // scale) grows/shrinks it without snapping it back to a tiny un-flipped sliver.
      const clampScale = (v: number) => (v < 0 ? -1 : 1) * Math.max(0.05, Math.abs(v))
      if (d.scaleAxis === 'xy') {
        // uniform: factor = how far the cursor is from the origin vs. at grab time → scale X & Y alike
        const proj = Math.hypot(sx - ox, sy - oy)
        const factor = d.startProj ? proj / d.startProj : 1
        g.apply({
          scaleX: clampScale(d.startScaleX! * factor),
          scaleY: clampScale(d.startScaleY! * factor),
        })
        return
      }
      const ax = d.scaleAxis === 'x' ? [bw[0], bw[1]] : [bw[2], bw[3]]
      const n = Math.hypot(ax[0], ax[1]) || 1
      const proj = (sx - ox) * (ax[0] / n) + (sy - oy) * (ax[1] / n)
      const factor = d.startProj ? proj / d.startProj : 1
      if (d.scaleAxis === 'x') g.apply({ scaleX: clampScale(d.startScaleX! * factor) })
      else g.apply({ scaleY: clampScale(d.startScaleY! * factor) })
      return
    }

    if (d.kind === 'moveAxis') {
      // project the cursor's world delta onto the locked world axis, then convert the new world
      // origin back into the edited transform's parent space (bone's parent, or the slot's bone).
      const g = gizmoCtx(d.boneId!, d.slotId)
      const [cwx, cwy] = screenToWorld(sx, sy)
      const proj = (cwx - d.downLocalX!) * d.axWX! + (cwy - d.downLocalY!) * d.axWY!
      const nwx = d.originLocalX! + d.axWX! * proj
      const nwy = d.originLocalY! + d.axWY! * proj
      let [nx, ny] = applyToPoint(invert(g.parentW), nwx, nwy)
      if (e.shiftKey) { nx = Math.round(nx / 5) * 5; ny = Math.round(ny / 5) * 5 }
      g.apply({ x: nx, y: ny })
      return
    }

    if (d.kind === 'ctrlKnob') {
      const ctrl = s.doc.controllers?.find((c) => c.id === d.controllerId)
      const bone = ctrl && s.doc.bones.find((b) => b.id === ctrl.boneId)
      if (!ctrl || !bone) return
      const pcx = ctrl.cx * s.view.zoom + s.view.panX
      const pcy = ctrl.cy * s.view.zoom + s.view.panY
      const rad = ctrl.radius * s.view.zoom || 1
      const mode = ctrl.mode ?? 'xy'
      const nx = mode === 'y' ? 0 : Math.max(-1, Math.min(1, (sx - pcx) / rad))
      const ny = mode === 'x' ? 0 : Math.max(-1, Math.min(1, (sy - pcy) / rad))
      const cur = localTransformForEdit(ctrl.boneId)
      s.applyTransformEdit(ctrl.boneId, { ...cur, x: bone.setup.x + nx * ctrl.range, y: bone.setup.y + ny * ctrl.range })
      return
    }

    if (d.kind === 'ctrlPad') {
      const [wx, wy] = screenToWorld(sx - (d.downLocalX ?? 0), sy - (d.downLocalY ?? 0))
      s.updateController(d.controllerId!, { cx: wx, cy: wy })
      return
    }

    if (d.kind === 'marqueeSelect') {
      drag.current = { ...d, curX: sx, curY: sy }
      // live-select parts whose image CENTER falls inside the world-space marquee rect
      const [wx0, wy0] = screenToWorld(Math.min(d.startX, sx), Math.min(d.startY, sy))
      const [wx1, wy1] = screenToWorld(Math.max(d.startX, sx), Math.max(d.startY, sy))
      const ids: string[] = []
      for (const slot of s.doc.slots) {
        if (slot.hidden || slot.locked) continue
        const m = slotImageMatrix(slot.id)
        if (!m) continue
        if (m[4] >= wx0 && m[4] <= wx1 && m[5] >= wy0 && m[5] <= wy1) ids.push(slot.id)
      }
      s.setSlotSelection(ids)
      requestRender()
      return
    }

    if (d.kind === 'moveGroup') {
      const [w0x, w0y] = screenToWorld(d.startX, d.startY)
      const [w1x, w1y] = screenToWorld(sx, sy)
      const dwx = w1x - w0x
      const dwy = w1y - w0y
      s.moveParts(
        (d.groupBones ?? []).map((g) => ({ id: g.id, x: g.x0 + g.inv[0] * dwx + g.inv[2] * dwy, y: g.y0 + g.inv[1] * dwx + g.inv[3] * dwy })),
        (d.groupSlots ?? []).map((g) => ({ id: g.id, x: g.x0 + g.inv[0] * dwx + g.inv[2] * dwy, y: g.y0 + g.inv[1] * dwx + g.inv[3] * dwy })),
      )
      return
    }

    if (d.kind === 'groupRotate' || d.kind === 'groupScale') {
      const pv = d.groupPivot!
      const [wx, wy] = screenToWorld(sx, sy)
      let cos = 1, sin = 0, k = 1
      let thDeg = 0
      if (d.kind === 'groupRotate') {
        let th = Math.atan2(wy - pv.y, wx - pv.x) - (d.angStart ?? 0)
        if (e.shiftKey) th = Math.round(th / (15 * DEG)) * (15 * DEG) // snap to 15°
        cos = Math.cos(th)
        sin = Math.sin(th)
        thDeg = th / DEG
      } else {
        k = Math.max(0.05, Math.hypot(wx - pv.x, wy - pv.y) / (d.startProj || 1))
        if (e.shiftKey) k = Math.round(k * 10) / 10 // snap to 0.1 steps
      }
      const bones: { id: string; x: number; y: number; rotation?: number; scaleX?: number; scaleY?: number }[] = []
      const slots: typeof bones = []
      for (const t of d.groupTargets ?? []) {
        const rx = t.w0x - pv.x
        const ry = t.w0y - pv.y
        const w1x = d.kind === 'groupRotate' ? pv.x + rx * cos - ry * sin : pv.x + rx * k
        const w1y = d.kind === 'groupRotate' ? pv.y + rx * sin + ry * cos : pv.y + ry * k
        const [lx, ly] = applyToPoint(t.invFull, w1x, w1y)
        const rec = d.kind === 'groupRotate'
          ? { id: t.id, x: lx, y: ly, rotation: t.rot0 + thDeg }
          : { id: t.id, x: lx, y: ly, scaleX: t.sx0 * k, scaleY: t.sy0 * k }
        ;(t.kind === 'bone' ? bones : slots).push(rec)
      }
      s.moveParts(bones, slots)
      return
    }

    if (d.kind === 'moveSlot') {
      const bw = worldMatrices().get(d.boneId!)
      if (!bw) return
      const inv = invert(bw)
      // offset is the image origin in BONE-LOCAL space; move it by the cursor's local delta
      const [w0x, w0y] = screenToWorld(d.startX, d.startY)
      const [w1x, w1y] = screenToWorld(sx, sy)
      const [l0x, l0y] = applyToPoint(inv, w0x, w0y)
      const [l1x, l1y] = applyToPoint(inv, w1x, w1y)
      s.updateSlotOffset(d.slotId!, { x: d.offStartX! + (l1x - l0x), y: d.offStartY! + (l1y - l0y) })
      return
    }

    if (d.kind === 'moveBone') {
      // move the whole part: translate the bone by the cursor's PARENT-local delta, so the art and
      // its transform gizmo travel together (offStartX/Y = the bone's local translation at grab).
      const bone = s.doc.bones.find((b) => b.id === d.boneId)
      if (!bone) return
      const pinv = invert(bone.parentId ? worldMatrices().get(bone.parentId)! : IDENTITY)
      const [w0x, w0y] = screenToWorld(d.startX, d.startY)
      const [w1x, w1y] = screenToWorld(sx, sy)
      const [l0x, l0y] = applyToPoint(pinv, w0x, w0y)
      const [l1x, l1y] = applyToPoint(pinv, w1x, w1y)
      const cur = localTransformForEdit(d.boneId!)
      s.applyTransformEdit(d.boneId!, { ...cur, x: d.offStartX! + (l1x - l0x), y: d.offStartY! + (l1y - l0y) })
      return
    }

    if (d.kind === 'ik') {
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      const childCount = new Map<string, number>()
      for (const b of s.doc.bones) {
        if (b.parentId) childCount.set(b.parentId, (childCount.get(b.parentId) ?? 0) + 1)
      }
      // build the limb chain: grabbed bone + ancestors, stopping at the root or a
      // branch point (a parent with >1 child = the body the limb hangs off of)
      const chain = [byId.get(d.boneId!)!]
      let cur = chain[0]
      while (
        cur.parentId &&
        cur.parentId !== 'root' &&
        (childCount.get(cur.parentId) ?? 0) === 1 &&
        chain.length < 8
      ) {
        const par = byId.get(cur.parentId)!
        chain.unshift(par)
        cur = par
      }

      const world = worldMatrices()
      const m = chain.length
      // joints: each bone origin + the last bone's tip
      const joints: Pt[] = []
      for (const bone of chain) {
        const [ox, oy] = originOf(world.get(bone.id)!)
        joints.push({ x: ox, y: oy })
      }
      const lastW = world.get(chain[m - 1].id)!
      const [tipx, tipy] = applyToPoint(lastW, chain[m - 1].length, 0)
      joints.push({ x: tipx, y: tipy })

      const lengths: number[] = []
      for (let i = 0; i < m; i++) {
        lengths.push(Math.hypot(joints[i + 1].x - joints[i].x, joints[i + 1].y - joints[i].y))
      }
      if (lengths.some((l) => l < 1e-3)) return

      // fixed angular offset of each segment from its bone's x-axis
      const phi = chain.map((bone, i) => {
        const wr = Math.atan2(world.get(bone.id)![1], world.get(bone.id)![0])
        return Math.atan2(joints[i + 1].y - joints[i].y, joints[i + 1].x - joints[i].x) - wr
      })

      const [tx, ty] = screenToWorld(sx, sy)
      const solved = solveFabrik(joints, lengths, tx, ty)

      // bend-direction control: reflect interior joints to the chosen side of
      // the base->end line. A pole target (if set) picks the side; else bend-flip.
      if (m >= 2) {
        const pole = s.poleTargets[d.boneId!]
        let desired = s.bendFlip[d.boneId!] ? -1 : 1
        if (pole) {
          const ds = Math.sign(
            (solved[m].x - solved[0].x) * (pole.y - solved[0].y) -
              (solved[m].y - solved[0].y) * (pole.x - solved[0].x),
          )
          if (ds !== 0) desired = ds
        }
        const bx = solved[0].x
        const by = solved[0].y
        const lx = solved[m].x - bx
        const ly = solved[m].y - by
        const lenSq = lx * lx + ly * ly || 1e-6
        for (let i = 1; i < m; i++) {
          const cx = solved[i].x - bx
          const cy = solved[i].y - by
          const crossv = lx * cy - ly * cx
          if (Math.sign(crossv) === -desired && Math.abs(crossv) > 1) {
            const t = (cx * lx + cy * ly) / lenSq
            const px = bx + t * lx
            const py = by + t * ly
            solved[i].x = 2 * px - solved[i].x
            solved[i].y = 2 * py - solved[i].y
          }
        }
      }

      const RAD = 180 / Math.PI
      const topParent = chain[0].parentId ? world.get(chain[0].parentId) : null
      let parentWorldRot = topParent ? Math.atan2(topParent[1], topParent[0]) : 0
      for (let i = 0; i < m; i++) {
        const segAng = Math.atan2(
          solved[i + 1].y - solved[i].y,
          solved[i + 1].x - solved[i].x,
        )
        const worldRot = segAng - phi[i]
        const localRot = (worldRot - parentWorldRot) * RAD
        const cur2 = localTransformForEdit(chain[i].id)
        s.applyTransformEdit(chain[i].id, { ...cur2, rotation: localRot })
        parentWorldRot = worldRot // next bone's parent is this bone
      }
      return
    }

    const boneId = d.boneId!
    const bone = s.doc.bones.find((b) => b.id === boneId)
    if (!bone) return
    const world = worldMatrices()
    // Alt endpoint drags: move the bone's start/end WORLD point, children stay world-pinned
    if (d.kind === 'endpointStart' || d.kind === 'endpointEnd') {
      const [ex, ey] = screenToWorld(sx, sy)
      s.setBoneEndpoints(boneId, d.kind === 'endpointStart' ? { start: { x: ex, y: ey } } : { end: { x: ex, y: ey } })
      return
    }
    // edits to x/y/rotation are expressed in the bone's PARENT space (IDENTITY for root)
    const pinv = invert(bone.parentId ? world.get(bone.parentId)! : IDENTITY)
    const [wx, wy] = screenToWorld(sx, sy)
    const [lx, ly] = applyToPoint(pinv, wx, wy)
    const cur = localTransformForEdit(boneId)

    if (d.kind === 'translate') {
      s.applyTransformEdit(boneId, { ...cur, x: lx, y: ly })
    } else if (d.kind === 'rotate') {
      // rotate bone so its x-axis points from its origin toward the cursor
      const ang = Math.atan2(ly - cur.y, lx - cur.x) / DEG
      s.applyTransformEdit(boneId, { ...cur, rotation: ang })
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current
    const canvas = canvasRef.current!
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }

    if (d.kind === 'guideStroke') {
      if (guideStroke.current.length >= 2) getState().addGuideStroke(guideStroke.current.slice())
      guideStroke.current = []
      drag.current = { kind: 'none', startX: 0, startY: 0 }
      requestRender()
      return
    }

    if (d.kind === 'traceVertex') {
      // a click (no real movement) on the first point closes the loop; a drag just repositioned it
      const r = canvas.getBoundingClientRect()
      const s = getState()
      const moved = Math.hypot(e.clientX - r.left - d.startX, e.clientY - r.top - d.startY)
      if (d.vertexIndex === 0 && (s.meshTrace?.points.length ?? 0) >= 3 && moved < 4) s.finishMeshTrace()
      drag.current = { kind: 'none', startX: 0, startY: 0 }
      return
    }

    if (d.kind === 'meshBox') {
      const b = boxSel.current
      const s = getState()
      const slotId = s.selectedSlotId
      const slot = slotId ? s.doc.slots.find((sl) => sl.id === slotId) : null
      const boxMesh = slot ? editMeshOf(slot) : undefined
      if (b && slot && boxMesh) {
        const m = slotImageMatrix(slot.id)!
        const verts = currentMeshVertices(slot.id) ?? boxMesh.vertices
        const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1)
        const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1)
        const inside: number[] = []
        verts.forEach((v, i) => {
          const [wx, wy] = applyToPoint(m, v.x, v.y)
          const px = wx * s.view.zoom + s.view.panX
          const py = wy * s.view.zoom + s.view.panY
          if (px >= x0 && px <= x1 && py >= y0 && py <= y1) inside.push(i)
        })
        if (Math.abs(b.x1 - b.x0) < 3 && Math.abs(b.y1 - b.y0) < 3) s.clearMeshSel() // a click clears
        else s.selectMeshVerts(slot.id, inside)
      }
      boxSel.current = null
      drag.current = { kind: 'none', startX: 0, startY: 0 }
      requestRender()
      return
    }

    if (d.kind === 'createBone') {
      const r = canvas.getBoundingClientRect()
      const sx = e.clientX - r.left
      const sy = e.clientY - r.top
      const s = getState()
      const world = worldMatrices()
      const parentMat = world.get(d.boneId!)!
      const [wx, wy] = screenToWorld(sx, sy)
      // origin in parent-local
      const ox = d.originLocalX!
      const oy = d.originLocalY!
      // tip in parent-local
      const [tlx, tly] = applyToPoint(invert(parentMat), wx, wy)
      const dx = tlx - ox
      const dy = tly - oy
      const length = Math.hypot(dx, dy)
      const rotation = Math.atan2(dy, dx) / DEG
      // each new bone is auto-selected, so the tool STAYS active and the next bone chains off it —
      // build a whole limb without re-picking Add Bone. Press Esc or click Select to stop.
      if (length > 4) {
        s.addBone(d.boneId!, { x: ox, y: oy, rotation }, length)
      } else {
        // a click (no meaningful drag) → place a default-length bone (pointing along the parent +x),
        // so the tool never feels "dead" when you just click to drop a bone
        s.addBone(d.boneId!, { x: ox, y: oy, rotation: 0 }, 48)
      }
    }
    if (d.kind === 'marqueeSelect') requestRender() // hide the rubber-band rect
    drag.current = { kind: 'none', startX: 0, startY: 0 }
  }

  // ---- drag & drop images onto the canvas to auto-rig ----
  async function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const all = Array.from(e.dataTransfer.files)
    // a dropped .psd → import every layer as a positioned part
    const psd = all.find((f) => /\.psb?$/i.test(f.name) || f.type === 'image/vnd.adobe.photoshop')
    if (psd) {
      try {
        const { psdToParts } = await import('../psd')
        const parts = psdToParts(await psd.arrayBuffer())
        if (parts.layers.length) getState().importLayers(parts, undefined, psd.name)
        else alert('No visible layers found in that PSD.')
      } catch (err) {
        alert('Could not read that PSD: ' + (err as Error).message)
      }
      return
    }
    const files = all.filter((f) => f.type.startsWith('image/'))
    if (!files.length) return

    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    let sx = e.clientX - r.left
    let sy = e.clientY - r.top

    for (const file of files) {
      const asset = await fileToAsset(file)
      const s = getState()
      s.addImage(asset)
      // place a new bone at the drop point, parented to the selected bone
      const parentId = s.selectedBoneId ?? 'root'
      const world = worldMatrices()
      const pinv = invert(world.get(parentId) ?? world.get('root')!)
      const [wx, wy] = screenToWorld(sx, sy)
      const [lx, ly] = applyToPoint(pinv, wx, wy)
      const boneId = s.addBone(parentId, { x: lx, y: ly }, 0)
      s.addSlot(boneId, asset.id, asset.name)
      // stagger multiple drops so they don't stack exactly
      sx += 24
      sy += 24
    }
  }

  // ---- touch: one finger works the current tool, two fingers pan and pinch-zoom the view ----
  // A first finger waits a moment before it starts the tool, so a second finger landing right after
  // makes a pan/zoom instead of a stray edit. After a pinch, a finger still down is ignored until
  // it lifts.
  const touches = useRef(new Map<number, { x: number; y: number; e: React.PointerEvent }>())
  const pendingTouch = useRef<{ e: React.PointerEvent; x: number; y: number; timer: number } | null>(null)
  const pinch = useRef<{ d: number; mx: number; my: number; zoom: number; panX: number; panY: number } | null>(null)
  const touchLocked = useRef(false)
  const toolTouch = useRef<number | null>(null)
  function commitPendingTouch() {
    const p = pendingTouch.current
    if (!p) return
    window.clearTimeout(p.timer)
    pendingTouch.current = null
    toolTouch.current = p.e.pointerId
    onPointerDown(p.e)
  }
  function pinchFrame() {
    const [a, b] = [...touches.current.values()]
    const r = canvasRef.current!.getBoundingClientRect()
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top }
  }
  function handlePointerDown(e: React.PointerEvent) {
    if (e.pointerType !== 'touch') return onPointerDown(e)
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY, e })
    try { canvasRef.current!.setPointerCapture(e.pointerId) } catch { /* inactive pointer */ }
    if (touches.current.size === 1) {
      touchLocked.current = false
      pendingTouch.current = { e, x: e.clientX, y: e.clientY, timer: window.setTimeout(commitPendingTouch, 90) }
      return
    }
    if (touches.current.size === 2) {
      if (pendingTouch.current) { window.clearTimeout(pendingTouch.current.timer); pendingTouch.current = null }
      else if (toolTouch.current !== null) {
        // a tool drag had already begun: finish it where it is
        const t = touches.current.get(toolTouch.current)
        if (t) onPointerUp(t.e)
      }
      toolTouch.current = null
      const s = getState(), f = pinchFrame()
      pinch.current = { ...f, zoom: s.view.zoom, panX: s.view.panX, panY: s.view.panY }
    }
  }
  function handlePointerMove(e: React.PointerEvent) {
    if (e.pointerType !== 'touch') return onPointerMove(e)
    const t = touches.current.get(e.pointerId)
    if (!t) return
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY, e })
    if (pinch.current) {
      if (touches.current.size < 2) return
      const p = pinch.current, f = pinchFrame()
      const zoom = Math.max(0.1, Math.min(8, (p.zoom * f.d) / p.d))
      // the point under the fingers when the pinch began stays under them
      const wx = (p.mx - p.panX) / p.zoom, wy = (p.my - p.panY) / p.zoom
      getState().setView({ zoom, panX: f.mx - wx * zoom, panY: f.my - wy * zoom })
      return
    }
    if (touchLocked.current) return
    const pt = pendingTouch.current
    if (pt) {
      if (Math.hypot(e.clientX - pt.x, e.clientY - pt.y) < 6) return
      commitPendingTouch()
    }
    if (toolTouch.current === e.pointerId) onPointerMove(e)
  }
  function handlePointerUp(e: React.PointerEvent) {
    if (e.pointerType !== 'touch') return onPointerUp(e)
    if (!touches.current.delete(e.pointerId)) return
    if (pinch.current) {
      if (touches.current.size < 2) { pinch.current = null; touchLocked.current = touches.current.size > 0 }
      return
    }
    if (pendingTouch.current?.e.pointerId === e.pointerId) commitPendingTouch()  // a tap: start and finish
    if (toolTouch.current === e.pointerId) { toolTouch.current = null; onPointerUp(e) }
  }

  function onWheel(e: React.WheelEvent) {
    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    const sx = e.clientX - r.left
    const sy = e.clientY - r.top
    const s = getState()
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1
    const newZoom = Math.max(0.1, Math.min(8, s.view.zoom * factor))
    // zoom toward cursor
    const wx = (sx - s.view.panX) / s.view.zoom
    const wy = (sy - s.view.panY) / s.view.zoom
    s.setView({
      zoom: newZoom,
      panX: sx - wx * newZoom,
      panY: sy - wy * newZoom,
    })
  }

  return (
    <div className="viewport-wrap">
      <canvas
        ref={canvasRef}
        id="kf-stage"
        className="viewport"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={onContextMenu}
        onPointerLeave={() => {
          if (paintCursor.current.on) {
            paintCursor.current = { x: 0, y: 0, on: false }
            requestRender()
          }
        }}
        onWheel={onWheel}
        onDragOver={(e) => {
          e.preventDefault()
          if (!dragOver) setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      />
      {dragOver && (
        <div className="drop-hint">
          <div className="drop-hint-box">⬇ Drop image to add it as a bone</div>
        </div>
      )}
      {toolHint && !dragOver && (
        <div className="tool-hint">
          <div className="tool-hint-box">{toolHint}</div>
        </div>
      )}
      {springsPaused && !dragOver && (
        <div className="spring-hint" title="Spring bones (autosway) are simulated live, so they only move during playback. Paused and scrubbed frames show the raw keyframed pose — exports include the spring motion.">
          🌀 Springs animate during ▶ playback
        </div>
      )}
      <ToolOptions />
      {ctxMenu && (
        <div
          className="dock-ctx viewport-ctx"
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 180), top: Math.min(ctxMenu.y, window.innerHeight - 20 - ctxMenu.items.length * 30) }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {ctxMenu.items.map((it, i) => (
            <button key={i} className={'dock-ctx-item' + (it.danger ? ' danger' : '')} onClick={() => { it.onClick(); setCtxMenu(null) }}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panX: number,
  panY: number,
  zoom: number,
) {
  ctx.fillStyle = token('stage-bg', '#1b2330')
  ctx.fillRect(0, 0, w, h)
  const step = 50 * zoom
  if (step > 8) {
    ctx.strokeStyle = token('stage-grid', '#222d3d')
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = panX % step; x < w; x += step) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
    }
    for (let y = panY % step; y < h; y += step) {
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
    }
    ctx.stroke()
  }
  // origin axes
  ctx.strokeStyle = token('stage-axis', '#3a4a5a')
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(panX, 0)
  ctx.lineTo(panX, h)
  ctx.moveTo(0, panY)
  ctx.lineTo(w, panY)
  ctx.stroke()
}
