import type { ImageAsset, SkeletonDoc } from './types'
import { IDENTITY_TRANSFORM } from './types'
import { makeGridMesh } from './engine/mesh'
import { computeAutoWeights } from './engine/skin'

// ---- bundled default character (the "Cat") ----
// Shipped as a static asset in public/ (its images are ~2.8MB of base64, too big for the
// JS bundle), fetched on demand and cached. Used for the ✨ Example button, the idle
// template button, and the default character on a fresh start.
let catText: string | null = null

/** Load the bundled Cat character. Falls back to the procedural example if the asset is
 * missing (e.g. offline). Returns a fresh doc each call so edits don't alias the cache. */
export async function loadCatDoc(): Promise<SkeletonDoc> {
  try {
    if (catText == null) {
      const res = await fetch(`${import.meta.env.BASE_URL}cat.json`)
      if (!res.ok) throw new Error(`cat.json ${res.status}`)
      catText = await res.text()
    }
    return JSON.parse(catText) as SkeletonDoc
  } catch {
    return buildExampleDoc()
  }
}

// ---- bundled Monkey character ----
// Same scheme as the Cat: a saved doc (with embedded art) shipped at public/MonkeyBones.json,
// fetched on demand. Returns null if it isn't bundled yet (so the UI can fall back gracefully).
let monkeyText: string | null = null
export async function loadMonkeyDoc(): Promise<SkeletonDoc | null> {
  try {
    if (monkeyText == null) {
      const res = await fetch(`${import.meta.env.BASE_URL}MonkeyBones.json`)
      if (!res.ok) throw new Error(`MonkeyBones.json ${res.status}`)
      monkeyText = await res.text()
    }
    return JSON.parse(monkeyText) as SkeletonDoc
  } catch {
    return null
  }
}

// ---- bundled Noir character ----
// A donated real production rig (public/noir.json): 42 bones, weighted meshes, bust springs,
// smoke FX, and three clips (idle / idle_smoke / smoke_drag). Same fetch-on-demand scheme.
let noirText: string | null = null
export async function loadNoirDoc(): Promise<SkeletonDoc | null> {
  try {
    if (noirText == null) {
      const res = await fetch(`${import.meta.env.BASE_URL}noir.json`)
      if (!res.ok) throw new Error(`noir.json ${res.status}`)
      noirText = await res.text()
    }
    return JSON.parse(noirText) as SkeletonDoc
  } catch {
    return null
  }
}

// ---- procedural cartoon art (no external assets needed) ----

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function asset(id: string, name: string, c: HTMLCanvasElement): ImageAsset {
  return { id, name, src: c.toDataURL('image/png'), width: c.width, height: c.height }
}

function drawHead(): ImageAsset {
  const { c, ctx } = makeCanvas(120, 120)
  ctx.fillStyle = '#ffd9a8'
  ctx.beginPath()
  ctx.arc(60, 60, 50, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = '#e0a877'
  ctx.stroke()
  // eyes
  ctx.fillStyle = '#2b2b3a'
  ctx.beginPath()
  ctx.arc(44, 56, 6, 0, Math.PI * 2)
  ctx.arc(76, 56, 6, 0, Math.PI * 2)
  ctx.fill()
  // smile
  ctx.strokeStyle = '#b8506a'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(60, 70, 18, 0.15 * Math.PI, 0.85 * Math.PI)
  ctx.stroke()
  // cheeks
  ctx.fillStyle = 'rgba(255,150,150,0.5)'
  ctx.beginPath()
  ctx.arc(38, 72, 7, 0, Math.PI * 2)
  ctx.arc(82, 72, 7, 0, Math.PI * 2)
  ctx.fill()
  return asset('ex-head', 'head', c)
}

function drawTorso(): ImageAsset {
  const { c, ctx } = makeCanvas(90, 120)
  ctx.fillStyle = '#5aa9e6'
  roundRect(ctx, 15, 6, 60, 108, 26)
  ctx.fill()
  // collar
  ctx.fillStyle = '#4793cc'
  roundRect(ctx, 28, 6, 34, 18, 9)
  ctx.fill()
  return asset('ex-torso', 'torso', c)
}

function drawLimb(id: string, name: string, color: string): ImageAsset {
  const { c, ctx } = makeCanvas(36, 96)
  ctx.fillStyle = color
  roundRect(ctx, 7, 4, 22, 88, 11)
  ctx.fill()
  // hand/foot blob at the bottom end
  ctx.fillStyle = '#ffd9a8'
  ctx.beginPath()
  ctx.arc(18, 86, 13, 0, Math.PI * 2)
  ctx.fill()
  return asset(id, name, c)
}

/**
 * A friendly cartoon character rigged and ready to play. Bones are positioned
 * so each pivot is at a joint; limb images hang DOWN from their pivot so
 * rotating a bone swings the limb naturally.
 */
export function buildExampleDoc(): SkeletonDoc {
  const head = drawHead()
  const torso = drawTorso()
  const armColor = '#4793cc'
  const legColor = '#3b6f99'
  const armL = drawLimb('ex-arml', 'armL', armColor)
  const armR = drawLimb('ex-armr', 'armR', armColor)
  const legL = drawLimb('ex-legl', 'legL', legColor)
  const legR = drawLimb('ex-legr', 'legR', legColor)

  const T = (p: Partial<typeof IDENTITY_TRANSFORM>) => ({ ...IDENTITY_TRANSFORM, ...p })

  // Convention: torso/head/limb bones use rotation 0 == world axes, so a
  // bone's rotation IS its world angle (0=right, 90=down). Limb images are
  // vertical; the slot offset (x: half-length, rotation: -90) lays the image
  // along the bone's +x axis with the pivot at the bone origin.
  const limbOffset = T({ x: 40, rotation: -90 })

  return {
    version: 1,
    name: 'Example — Wave & Slider',
    images: [head, torso, armL, armR, legL, legR],
    bones: [
      { id: 'root', name: 'root', parentId: null, length: 0, setup: T({ x: 0, y: 0 }) },
      // torso centered above the hips (y is down, so up = negative y)
      { id: 'torso', name: 'torso', parentId: 'root', length: 0, setup: T({ x: 0, y: -60 }) },
      { id: 'head', name: 'head', parentId: 'torso', length: 0, setup: T({ x: 0, y: -75 }) },
      // arms pivot at the shoulders, hanging down and slightly out
      { id: 'armL', name: 'armL', parentId: 'torso', length: 80, setup: T({ x: -40, y: -40, rotation: 110 }) },
      { id: 'armR', name: 'armR', parentId: 'torso', length: 80, setup: T({ x: 40, y: -40, rotation: 70 }) },
      // legs pivot at the hips
      { id: 'legL', name: 'legL', parentId: 'root', length: 80, setup: T({ x: -18, y: 15, rotation: 100 }) },
      { id: 'legR', name: 'legR', parentId: 'root', length: 80, setup: T({ x: 18, y: 15, rotation: 80 }) },
    ],
    slots: [
      // draw order: legs & left arm behind torso, head on top, right arm in front
      { id: 's-legL', name: 'legL', boneId: 'legL', imageId: 'ex-legl', offset: limbOffset, order: 1 },
      { id: 's-legR', name: 'legR', boneId: 'legR', imageId: 'ex-legr', offset: limbOffset, order: 1 },
      { id: 's-armL', name: 'armL', boneId: 'armL', imageId: 'ex-arml', offset: limbOffset, order: 2 },
      { id: 's-torso', name: 'torso', boneId: 'torso', imageId: 'ex-torso', offset: T({}), order: 3 },
      { id: 's-head', name: 'head', boneId: 'head', imageId: 'ex-head', offset: T({}), order: 4 },
      { id: 's-armR', name: 'armR', boneId: 'armR', imageId: 'ex-armr', offset: limbOffset, order: 5 },
    ],
    animations: [
      {
        id: 'wave',
        name: 'wave',
        duration: 2,
        tracks: {
          // right arm waves: raise up-right and oscillate
          armR: {
            boneId: 'armR',
            keys: [
              { time: 0, value: T({ x: 40, y: -40, rotation: 70 }), easing: 'linear' },
              { time: 0.3, value: T({ x: 40, y: -40, rotation: -35 }), easing: 'linear' },
              { time: 0.7, value: T({ x: 40, y: -40, rotation: -65 }), easing: 'linear' },
              { time: 1.1, value: T({ x: 40, y: -40, rotation: -35 }), easing: 'linear' },
              { time: 1.5, value: T({ x: 40, y: -40, rotation: -65 }), easing: 'linear' },
              { time: 2, value: T({ x: 40, y: -40, rotation: 70 }), easing: 'linear' },
            ],
          },
          // gentle body bob
          torso: {
            boneId: 'torso',
            keys: [
              { time: 0, value: T({ x: 0, y: -60 }), easing: 'linear' },
              { time: 1, value: T({ x: 0, y: -66 }), easing: 'linear' },
              { time: 2, value: T({ x: 0, y: -60 }), easing: 'linear' },
            ],
          },
          // head tilt to follow the wave
          head: {
            boneId: 'head',
            keys: [
              { time: 0, value: T({ x: 0, y: -75, rotation: 0 }), easing: 'linear' },
              { time: 0.7, value: T({ x: 0, y: -75, rotation: 8 }), easing: 'linear' },
              { time: 2, value: T({ x: 0, y: -75, rotation: 0 }), easing: 'linear' },
            ],
          },
        },
      },
      // a one-shot pose used by a Slider: the LEFT arm sweeps from down (rest) to up.
      // Nothing plays it directly — the slider applies a chosen frame of it on top of
      // the pose, so dragging the slider raises/lowers the arm.
      {
        id: 'armRaise',
        name: 'armRaise',
        duration: 1,
        tracks: {
          armL: {
            boneId: 'armL',
            keys: [
              { time: 0, value: T({ x: -40, y: -40, rotation: 110 }), easing: 'easeInOut' },
              { time: 1, value: T({ x: -40, y: -40, rotation: 212 }), easing: 'easeInOut' },
            ],
          },
        },
      },
    ],
    // A ready-made Slider so the feature is discoverable: open 🎚 Sliders and drag
    // "Left-arm raise" to scrub the armRaise pose onto the left arm (the wave only uses
    // the right arm, so the two never fight). It can also be driven by a control bone.
    sliders: [{ id: 'ex-armraise', name: 'Left-arm raise', animationId: 'armRaise', frame: 0, mix: 1 }],
  }
}

// ---- neutral "mannequin" placeholder art for the idle template ----

const SKIN = '#9aa7b4'
const SKIN_DARK = '#6f7c8a'
const SKIN_HI = '#b4c0cc'

function shadedLimb(id: string, name: string, w: number, h: number, foot: boolean) {
  const { c, ctx } = makeCanvas(w, h)
  ctx.fillStyle = SKIN
  roundRect(ctx, 3, 3, w - 6, h - 6, (w - 6) / 2)
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = SKIN_DARK
  ctx.stroke()
  ctx.fillStyle = SKIN_HI
  roundRect(ctx, 7, 8, (w - 6) * 0.32, h - 20, 6)
  ctx.fill()
  if (foot) {
    ctx.fillStyle = SKIN_DARK
    ctx.beginPath()
    ctx.arc(w / 2, h - 10, w / 2 - 5, 0, Math.PI * 2)
    ctx.fill()
  }
  return asset(id, name, c)
}

function mannequinHead(): ImageAsset {
  const { c, ctx } = makeCanvas(120, 120)
  ctx.fillStyle = SKIN
  ctx.beginPath()
  ctx.arc(60, 62, 52, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = SKIN_DARK
  ctx.stroke()
  ctx.fillStyle = SKIN_HI
  ctx.beginPath()
  ctx.arc(44, 48, 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(60,72,86,0.35)'
  ctx.beginPath()
  ctx.arc(44, 64, 5, 0, Math.PI * 2)
  ctx.arc(76, 64, 5, 0, Math.PI * 2)
  ctx.fill()
  return asset('id-head', 'head', c)
}

function mannequinTorso(): ImageAsset {
  const { c, ctx } = makeCanvas(120, 150)
  ctx.fillStyle = SKIN
  ctx.beginPath()
  ctx.moveTo(24, 18)
  ctx.quadraticCurveTo(60, 4, 96, 18)
  ctx.lineTo(86, 138)
  ctx.quadraticCurveTo(60, 150, 34, 138)
  ctx.closePath()
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = SKIN_DARK
  ctx.stroke()
  ctx.fillStyle = SKIN_HI
  roundRect(ctx, 34, 26, 24, 100, 12)
  ctx.fill()
  return asset('id-torso', 'torso', c)
}

/**
 * A neutral humanoid mannequin with 2-segment arms and legs (so IK works), and
 * a looping idle animation (breathing, weight shift, head & arm sway). Replace
 * each slot's image with your own art and adjust the bone offsets to fit.
 */
export function buildIdleTemplateDoc(): SkeletonDoc {
  const T = (p: Partial<typeof IDENTITY_TRANSFORM>) => ({ ...IDENTITY_TRANSFORM, ...p })
  const head = mannequinHead()
  const torso = mannequinTorso()
  const upperArmL = shadedLimb('id-uarml', 'upperArmL', 34, 70, false)
  const foreArmL = shadedLimb('id-farml', 'foreArmL', 30, 70, true)
  const upperArmR = shadedLimb('id-uarmr', 'upperArmR', 34, 70, false)
  const foreArmR = shadedLimb('id-farmr', 'foreArmR', 30, 70, true)
  const thighL = shadedLimb('id-thighl', 'thighL', 42, 80, false)
  const shinL = shadedLimb('id-shinl', 'shinL', 34, 80, true)
  const thighR = shadedLimb('id-thighr', 'thighR', 42, 80, false)
  const shinR = shadedLimb('id-shinr', 'shinR', 34, 80, true)

  const arm = T({ x: 35, rotation: -90 })
  const leg = T({ x: 40, rotation: -90 })

  const E = 'easeInOut' as const
  const K = (time: number, value: ReturnType<typeof T>) => ({ time, value, easing: E })
  const DUR = 2.4

  const doc: SkeletonDoc = {
    version: 1,
    name: 'Idle Character (template)',
    images: [head, torso, upperArmL, foreArmL, upperArmR, foreArmR, thighL, shinL, thighR, shinR],
    bones: [
      { id: 'root', name: 'root', parentId: null, length: 0, setup: T({}) },
      { id: 'hips', name: 'hips', parentId: 'root', length: 0, setup: T({ x: 0, y: 0 }) },
      { id: 'torso', name: 'torso', parentId: 'hips', length: 0, setup: T({ x: 0, y: -75 }) },
      { id: 'head', name: 'head', parentId: 'torso', length: 0, setup: T({ x: 0, y: -65 }) },
      { id: 'upperArmL', name: 'upperArmL', parentId: 'torso', length: 70, setup: T({ x: -48, y: -45, rotation: 110 }) },
      { id: 'foreArmL', name: 'foreArmL', parentId: 'upperArmL', length: 70, setup: T({ x: 70, y: 0, rotation: 8 }) },
      { id: 'upperArmR', name: 'upperArmR', parentId: 'torso', length: 70, setup: T({ x: 48, y: -45, rotation: 70 }) },
      { id: 'foreArmR', name: 'foreArmR', parentId: 'upperArmR', length: 70, setup: T({ x: 70, y: 0, rotation: -8 }) },
      { id: 'thighL', name: 'thighL', parentId: 'hips', length: 80, setup: T({ x: -20, y: 5, rotation: 95 }) },
      { id: 'shinL', name: 'shinL', parentId: 'thighL', length: 80, setup: T({ x: 80, y: 0, rotation: 4 }) },
      { id: 'thighR', name: 'thighR', parentId: 'hips', length: 80, setup: T({ x: 20, y: 5, rotation: 85 }) },
      { id: 'shinR', name: 'shinR', parentId: 'thighR', length: 80, setup: T({ x: 80, y: 0, rotation: -4 }) },
    ],
    slots: [
      { id: 'sl-thighL', name: 'thighL', boneId: 'thighL', imageId: 'id-thighl', offset: leg, order: 1 },
      { id: 'sl-shinL', name: 'shinL', boneId: 'shinL', imageId: 'id-shinl', offset: leg, order: 1 },
      { id: 'sl-thighR', name: 'thighR', boneId: 'thighR', imageId: 'id-thighr', offset: leg, order: 1 },
      { id: 'sl-shinR', name: 'shinR', boneId: 'shinR', imageId: 'id-shinr', offset: leg, order: 1 },
      { id: 'sl-uarmL', name: 'upperArmL', boneId: 'upperArmL', imageId: 'id-uarml', offset: arm, order: 2 },
      { id: 'sl-farmL', name: 'foreArmL', boneId: 'foreArmL', imageId: 'id-farml', offset: arm, order: 2 },
      { id: 'sl-torso', name: 'torso', boneId: 'torso', imageId: 'id-torso', offset: T({}), order: 3 },
      { id: 'sl-head', name: 'head', boneId: 'head', imageId: 'id-head', offset: T({}), order: 4 },
      { id: 'sl-uarmR', name: 'upperArmR', boneId: 'upperArmR', imageId: 'id-uarmr', offset: arm, order: 5 },
      { id: 'sl-farmR', name: 'foreArmR', boneId: 'foreArmR', imageId: 'id-farmr', offset: arm, order: 5 },
    ],
    animations: [
      {
        id: 'idle',
        name: 'idle',
        duration: DUR,
        tracks: {
          hips: {
            boneId: 'hips',
            keys: [
              K(0, T({ x: 0, y: 0 })),
              K(0.6, T({ x: 2, y: 1 })),
              K(1.2, T({ x: 0, y: 2 })),
              K(1.8, T({ x: -2, y: 1 })),
              K(DUR, T({ x: 0, y: 0 })),
            ],
          },
          torso: {
            boneId: 'torso',
            keys: [
              K(0, T({ x: 0, y: -75, rotation: -5 })),
              K(1.2, T({ x: 0, y: -78, rotation: 5 })),
              K(DUR, T({ x: 0, y: -75, rotation: -5 })),
            ],
          },
          head: {
            boneId: 'head',
            keys: [
              K(0, T({ x: 0, y: -65, rotation: 0 })),
              K(1.2, T({ x: 0, y: -64, rotation: 1.5 })),
              K(DUR, T({ x: 0, y: -65, rotation: 0 })),
            ],
          },
          upperArmL: {
            boneId: 'upperArmL',
            keys: [
              K(0, T({ x: -48, y: -45, rotation: 110 })),
              K(1.2, T({ x: -48, y: -45, rotation: 112.5 })),
              K(DUR, T({ x: -48, y: -45, rotation: 110 })),
            ],
          },
          upperArmR: {
            boneId: 'upperArmR',
            keys: [
              K(0, T({ x: 48, y: -45, rotation: 70 })),
              K(1.2, T({ x: 48, y: -45, rotation: 67.5 })),
              K(DUR, T({ x: 48, y: -45, rotation: 70 })),
            ],
          },
        },
      },
      // a traveling walk cycle — showcases root motion + footstep events
      {
        id: 'walk',
        name: 'walk',
        duration: 1,
        rootMotion: { x: 110, y: 0 },
        events: [
          { id: 'walk-step-l', time: 0, name: 'footstepL' },
          { id: 'walk-step-r', time: 0.5, name: 'footstepR' },
        ],
        tracks: {
          hips: {
            boneId: 'hips',
            keys: [K(0, T({ y: 0 })), K(0.25, T({ y: -4 })), K(0.5, T({ y: 0 })), K(0.75, T({ y: -4 })), K(1, T({ y: 0 }))],
          },
          thighL: {
            boneId: 'thighL',
            keys: [K(0, T({ x: -20, y: 5, rotation: 72 })), K(0.5, T({ x: -20, y: 5, rotation: 118 })), K(1, T({ x: -20, y: 5, rotation: 72 }))],
          },
          thighR: {
            boneId: 'thighR',
            keys: [K(0, T({ x: 20, y: 5, rotation: 108 })), K(0.5, T({ x: 20, y: 5, rotation: 62 })), K(1, T({ x: 20, y: 5, rotation: 108 }))],
          },
          shinL: {
            boneId: 'shinL',
            keys: [K(0, T({ x: 80, rotation: 8 })), K(0.5, T({ x: 80, rotation: 42 })), K(0.75, T({ x: 80, rotation: 12 })), K(1, T({ x: 80, rotation: 8 }))],
          },
          shinR: {
            boneId: 'shinR',
            keys: [K(0, T({ x: 80, rotation: 42 })), K(0.25, T({ x: 80, rotation: 12 })), K(0.5, T({ x: 80, rotation: 8 })), K(1, T({ x: 80, rotation: 42 }))],
          },
          upperArmL: {
            boneId: 'upperArmL',
            keys: [K(0, T({ x: -48, y: -45, rotation: 122 })), K(0.5, T({ x: -48, y: -45, rotation: 98 })), K(1, T({ x: -48, y: -45, rotation: 122 }))],
          },
          upperArmR: {
            boneId: 'upperArmR',
            keys: [K(0, T({ x: 48, y: -45, rotation: 58 })), K(0.5, T({ x: 48, y: -45, rotation: 82 })), K(1, T({ x: 48, y: -45, rotation: 58 }))],
          },
          torso: {
            boneId: 'torso',
            keys: [K(0, T({ x: 0, y: -75, rotation: 0 })), K(0.25, T({ x: 0, y: -75, rotation: 3 })), K(0.75, T({ x: 0, y: -75, rotation: -3 })), K(1, T({ x: 0, y: -75, rotation: 0 }))],
          },
        },
      },
      // a friendly wave — the right arm raises and the forearm oscillates
      {
        id: 'wave',
        name: 'wave',
        duration: 2,
        tracks: {
          upperArmR: {
            boneId: 'upperArmR',
            keys: [K(0, T({ x: 48, y: -45, rotation: 70 })), K(0.4, T({ x: 48, y: -45, rotation: -28 })), K(1.6, T({ x: 48, y: -45, rotation: -28 })), K(2, T({ x: 48, y: -45, rotation: 70 }))],
          },
          foreArmR: {
            boneId: 'foreArmR',
            keys: [K(0, T({ x: 70, y: 0, rotation: -8 })), K(0.6, T({ x: 70, y: 0, rotation: -48 })), K(1, T({ x: 70, y: 0, rotation: -4 })), K(1.4, T({ x: 70, y: 0, rotation: -48 })), K(1.8, T({ x: 70, y: 0, rotation: -4 })), K(2, T({ x: 70, y: 0, rotation: -8 }))],
          },
          head: {
            boneId: 'head',
            keys: [K(0, T({ x: 0, y: -65, rotation: 0 })), K(1, T({ x: 0, y: -65, rotation: 4 })), K(2, T({ x: 0, y: -65, rotation: 0 }))],
          },
        },
      },
    ],
  }

  // Make the torso a SKINNED mesh so it visibly flexes as the body breathes and
  // sways — a live demo of meshes + weights + animation together.
  const torsoSlot = doc.slots.find((s) => s.id === 'sl-torso')!
  torsoSlot.mesh = makeGridMesh(torso, 3, 4)
  // weight only to the spine bones so the torso flexes cleanly (not dragged by limbs)
  torsoSlot.mesh.weights = computeAutoWeights(doc, torsoSlot, 2, ['hips', 'torso', 'head'])

  return doc
}

// ---- Mesh-swap demo: one slot that swaps between three distinct deformable meshes (frame-by-frame
//      mesh animation, Spine "alien" style) — a green slime that morphs round → tall → splat. ----
function drawBlob(kind: 'round' | 'tall' | 'splat'): ImageAsset {
  const { c, ctx } = makeCanvas(150, 150)
  const cx = 75
  // body geometry per frame (centre y + radii); the face is placed relative to this so it always
  // sits ON the body — eyes + gleam stay put as the blob morphs
  const body = kind === 'round' ? { y: 81, rx: 50, ry: 48 }
    : kind === 'tall' ? { y: 75, rx: 38, ry: 60 }
    : { y: 97, rx: 64, ry: 30 }
  ctx.beginPath(); ctx.ellipse(cx, body.y, body.rx, body.ry, 0, 0, Math.PI * 2)
  const g = ctx.createLinearGradient(0, body.y - body.ry, 0, body.y + body.ry)
  g.addColorStop(0, '#86f2ad'); g.addColorStop(1, '#2bbf73')
  ctx.fillStyle = g; ctx.fill()
  ctx.lineWidth = 4; ctx.strokeStyle = '#1c8a52'; ctx.stroke()
  // splat droplets — extra flair, kept alongside the face
  if (kind === 'splat') {
    ctx.fillStyle = '#2bbf73'
    ctx.beginPath(); ctx.arc(cx - body.rx - 6, body.y + 2, 6, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(cx + body.rx + 6, body.y + 4, 5, 0, Math.PI * 2); ctx.fill()
  }
  // gleam (scaled to the body so it lands on the surface)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.beginPath(); ctx.ellipse(cx - body.rx * 0.34, body.y - body.ry * 0.42, body.rx * 0.22, body.ry * 0.16, -0.5, 0, Math.PI * 2); ctx.fill()
  // eyes — always present, on the upper-middle of the body
  const eyeY = body.y - body.ry * 0.12
  const eyeDx = Math.min(16, body.rx * 0.34)
  ctx.fillStyle = '#13352a'
  ctx.beginPath(); ctx.arc(cx - eyeDx, eyeY, 5, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(cx + eyeDx, eyeY, 5, 0, Math.PI * 2); ctx.fill()
  return asset('blob-' + kind, 'Blob ' + kind, c)
}

/** A self-contained demo of PER-ATTACHMENT MESHES: one slot holds three meshes and swaps between
 *  them over a looping clip, bouncing on a bone, with FFD deform on the splat frame. */
export function buildMeshSwapDemo(): SkeletonDoc {
  const T = (p: Partial<typeof IDENTITY_TRANSFORM>) => ({ ...IDENTITY_TRANSFORM, ...p })
  const round = drawBlob('round'), tall = drawBlob('tall'), splat = drawBlob('splat')
  const meshRound = makeGridMesh(round, 5, 5)
  const meshTall = makeGridMesh(tall, 5, 5)
  const meshSplat = makeGridMesh(splat, 5, 5)
  const slotId = 's-blob'
  // splat FFD: spread wide + flat, then settle back
  const spread = meshSplat.vertices.map((v) => ({ x: v.x * 1.3, y: v.y * 0.55 }))
  const same = (m: typeof meshSplat) => m.vertices.map((v) => ({ ...v }))
  return {
    version: 1,
    name: 'Mesh Swap Demo',
    images: [round, tall, splat],
    bones: [
      { id: 'root', name: 'root', parentId: null, length: 0, setup: T({}) },
      { id: 'blob', name: 'blob', parentId: 'root', length: 0, setup: T({}) },
    ],
    slots: [
      { id: slotId, name: 'blob', boneId: 'blob', imageId: round.id, offset: T({}), order: 1,
        mesh: meshRound, meshes: { [tall.id]: meshTall, [splat.id]: meshSplat } },
    ],
    animations: [
      {
        id: 'morph', name: 'morph', duration: 1.2,
        tracks: {
          blob: { boneId: 'blob', keys: [
            { time: 0, value: T({}), easing: 'easeOut' },
            { time: 0.4, value: T({ y: -26 }), easing: 'easeIn' },
            { time: 0.8, value: T({ y: 10 }), easing: 'easeOut' },
            { time: 1.2, value: T({}), easing: 'easeInOut' },
          ] },
        },
        // swap which mesh shows: round → tall (rise) → splat (land), looping back to round
        attachmentTracks: { [slotId]: { slotId, keys: [
          { time: 0, imageId: round.id }, { time: 0.4, imageId: tall.id }, { time: 0.8, imageId: splat.id },
        ] } },
        // FFD on the splat frame only — proves each attachment has its own deform
        deformTracks: { [`${slotId}@${splat.id}`]: { slotId, imageId: splat.id, keys: [
          { time: 0.8, vertices: same(meshSplat), easing: 'easeOut' },
          { time: 0.95, vertices: spread, easing: 'easeInOut' },
          { time: 1.2, vertices: same(meshSplat), easing: 'easeInOut' },
        ] } },
      },
    ],
    fps: 30,
  }
}
