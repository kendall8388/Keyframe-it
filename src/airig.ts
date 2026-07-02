import Anthropic from '@anthropic-ai/sdk'
import type { Bone, ImageAsset, SkeletonDoc, Slot } from './types'
import { IDENTITY_TRANSFORM } from './types'
import { AI_MODELS, type GenOptions } from './aiConfig'
import { makeGridMesh } from './engine/mesh'
import { computeAutoWeights } from './engine/skin'
import { computeWorldMatrices, resolveLocals } from './engine/pose'
import { secondarySpring } from './engine/physics'
import { applyToPoint, invert, multiply, transformToMatrix } from './math'

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)

export type RigMode = 'flat' | 'separated' | 'sheet'

// how deformable a part is → drives mesh density (rigid = no mesh, soft = fine grid)
export type Flex = 'rigid' | 'normal' | 'soft'

// guess flex from a part name when the model didn't tag it: only clearly bendy/flowing
// things get a mesh; hard-surface parts stay rigid so they pose without distortion
export function inferFlex(name: string): Flex {
  return /(hair|cloth|cape|scarf|skirt|tail|ribbon|fabric|dress|coat|cloak|sash|drape|fur|feather|robe|wing|tassel)/i.test(
    name,
  )
    ? 'soft'
    : 'rigid'
}

// Vision returns a skeleton (joint positions) + part boxes, all as 0..1 fractions.
export interface RigSpec {
  bones: { name: string; parent?: string; x: number; y: number }[]
  parts: {
    name: string
    bone: string
    box: { x: number; y: number; w: number; h: number }
    flex?: Flex
  }[]
  drawOrder?: string[]
}

// A user-placed joint (fractions of the image). parent = index of the joint it connects
// up to, or -1 for a top-level joint (becomes a child of root).
export interface SketchJoint {
  x: number
  y: number
  parent: number
}

// What the model returns for a sketched skeleton: a name per joint (by index) + parts.
interface SketchResult {
  names: string[]
  parts: { name: string; joint: number; box: { x: number; y: number; w: number; h: number }; flex?: Flex }[]
  drawOrder?: string[]
}

const SKETCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    names: { type: 'array', items: { type: 'string' } },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          joint: { type: 'integer' },
          box: {
            type: 'object',
            additionalProperties: false,
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
            },
            required: ['x', 'y', 'w', 'h'],
          },
          flex: { type: 'string', enum: ['rigid', 'normal', 'soft'] },
        },
        required: ['name', 'joint', 'box'],
      },
    },
    drawOrder: { type: 'array', items: { type: 'string' } },
  },
  required: ['names', 'parts'],
}

const RIG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    bones: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          parent: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
        },
        required: ['name', 'x', 'y'],
      },
    },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          bone: { type: 'string' },
          box: {
            type: 'object',
            additionalProperties: false,
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number' },
              h: { type: 'number' },
            },
            required: ['x', 'y', 'w', 'h'],
          },
          flex: { type: 'string', enum: ['rigid', 'normal', 'soft'] },
        },
        required: ['name', 'bone', 'box'],
      },
    },
    drawOrder: { type: 'array', items: { type: 'string' } },
  },
  required: ['bones', 'parts'],
}

export type RigDetail = 'basic' | 'rich'

export function buildRigPrompt(mode: RigMode, w: number, h: number, detail: RigDetail = 'basic'): string {
  const modeNote =
    mode === 'flat'
      ? 'This is a single flat, assembled character. Limbs may overlap, so part boxes will include some neighboring pixels — that is expected.'
      : mode === 'separated'
        ? 'The character\'s parts are separated (on a transparent background, or spread apart). Give tight boxes around each isolated part.'
        : 'This is a PART SHEET / character reference sheet — the parts are laid out separately in labeled cells, NOT assembled. Give a tight box for each part where it sits on the sheet, and choose joint positions that would assemble those parts into a standing character.'

  // a labeled reference/part sheet has extra structure to handle: text labels, cell
  // outlines, color swatches, and MULTIPLE variants of the same body part
  const sheetGuide =
    mode === 'sheet'
      ? `

PART-SHEET SPECIFICS — read carefully:
- IGNORE all non-art: text labels/titles, cell border outlines, color swatches/palettes, arrows, and the sheet background. Box ONLY the actual character artwork inside each cell, tight to the pixels (not the whole cell).
- The sheet likely shows MULTIPLE VARIANTS of the same body part (e.g. several faces/expressions, hair options, jacket options, several hand poses per side). The rig needs exactly ONE part per slot — pick the single best NEUTRAL/BASE/FULL variant for each (e.g. the neutral face; the "full" hair; the full front jacket/torso; one open or relaxed hand per side) and IGNORE the alternates. Do not output multiple heads, multiple jackets, or multiple hands for the same side.
- If a fully-assembled REFERENCE POSE of the character is shown anywhere on the sheet, use IT to decide the skeleton's joint positions and the part draw order — but still take each part's IMAGE/box from its own separate cell, not from the reference pose.
- Name parts plainly (head, hair, torso, upperArmL, foreArmL, handL, …) regardless of the cell's printed label.`
      : ''

  const header = `You are a 2D character rigging assistant. The attached image is ${w}x${h} pixels. ${modeNote}${sheetGuide}

Produce a skeleton and the image parts needed to animate this character with a bone skeleton.

ALL positions are FRACTIONS of the image: 0 = left/top, 1 = right/bottom. +x is right, +y is DOWN.`

  const bonesBasic = `1) "bones": a SIMPLE, reliable hierarchy of bones at the character's JOINTS. Standard names: hips, torso, head, neck, upperArmL, foreArmL, handL, upperArmR, foreArmR, handR, thighL, shinL, footL, thighR, shinR, footR. Include ONLY bones for parts that actually exist in the image — if you cannot clearly see and separate a part, leave it out. Each bone has: name, optional parent (another bone's name; omit for a top-level bone), and x,y = the joint position (fraction). Put each bone at its PROXIMAL joint: upperArmL at the left shoulder, foreArmL at the left elbow, head at the neck base. "Left"/"Right" are the CHARACTER's left/right. Keep it conservative — a correct 12-bone rig beats an ambitious broken one.`

  const partsBasic = `2) "parts": one entry per visible body-part image. Each has: name, bone (which bone it attaches to), and box = {x,y,w,h} tightly enclosing just that part (fractions). The box MUST be drawn around where that part's PIXELS actually are in this image — never a guessed/canonical location. Every part you list must contain visible (non-empty) artwork.`

  const bonesRich = `1) "bones": a RICH hierarchy of bones placed at the character's JOINTS — aim for a production-style skeleton, not a minimal stick figure. Build the core chain segmented: hips → spine → chest → neck → head (use spine + chest, not a single "torso", so the body can bend). Add clavicleL/clavicleR at the shoulders as parents of the arms. Standard limb names: upperArmL, foreArmL, handL, upperArmR, foreArmR, handR, thighL, shinL, footL, thighR, shinR, footR. ALSO add bones for SECONDARY parts you can see, as short chains for natural follow-through motion: hair (hair1→hair2→…), ponytail/braid, scarf/cape/coat-tails (cloth1→cloth2→…), tail, ears, antennae, straps, or hanging accessories. If a hand is a clearly separate, open shape you may add thumbL/thumbR and fingersL/fingersR; if a face has separable features add jaw, and eyeL/eyeR. Each bone has: name, optional parent (another bone's name; omit for a top-level bone), and x,y = the joint position (fraction). Put each bone at its PROXIMAL joint: upperArmL at the left shoulder, foreArmL at the left elbow, head at the neck base, hair1 at the scalp then hair2 partway down the hair, etc. "Left"/"Right" are the CHARACTER's left/right. RULE: only create a bone if it sits on visible art AND will drive a part (below) or deform part of a meshed region — never add bones that float on empty background.`

  const partsRich = `2) "parts": one entry per visible body-part image. Each has: name, bone (which bone it attaches to — usually same family as the part; attach the body/torso image to "chest" or "spine"), box = {x,y,w,h} tightly enclosing just that part (fractions; MUST contain visible non-empty artwork where the part actually is), and "flex" = how deformable it is:
   • "rigid" — hard, non-bending objects: armor plates, weapons, helmets, boots, belts, goggles. Stays crisp, no mesh.
   • "normal" — most limbs and the head (default if unsure).
   • "soft" — bendy/flowing things that should deform smoothly: hair, cloth, capes, scarves, skirts, the torso/spine region, tails, fabric. Gets a fine deformation mesh.`

  const drawOrder = `3) "drawOrder": the part names ordered BACK to FRONT (e.g. far arm, far leg, near leg, torso, head, near arm).`

  const poseRule = `CRITICAL — MATCH THE POSE YOU ACTUALLY SEE. Do NOT assume a T-pose or a neutral standing pose. Place every bone exactly on the joint as it appears in THIS image, even if the character is leaning, sitting, crouching, twisting, or has bent, raised, or crossed limbs. If the arms hang down at the sides, the arm bones and arm part-boxes go DOWN at the sides — not out horizontally. Trace each limb along its visible direction: if a leg is bent, put the knee bone at the visible knee and the foot bone at the visible foot. Every bone's x,y AND every part box MUST land on visible character pixels — never on empty background. Mentally draw your skeleton onto the image: it must overlap the character's real pose limb-for-limb. A bone or box that floats off the body is wrong; move it onto the art.`

  const footer = `Be anatomically reasonable and keep joints and boxes aligned with the visible art.`

  return [
    header,
    detail === 'rich' ? bonesRich : bonesBasic,
    detail === 'rich' ? partsRich : partsBasic,
    drawOrder,
    poseRule,
    footer,
  ].join('\n\n')
}

// squared RGB distance (summed over 3 channels) under which a pixel counts as
// "same as the background". Deliberately tight (~12/channel) — flat game-art
// backgrounds are noise-free, so this still clears them while dark art that's even
// slightly distinct from a dark backdrop survives.
const BG_TOL = 3 * 12 * 12
// the corners must agree within this for the background to be considered uniform/solid
const UNIFORM_TOL = 3 * 16 * 16
// if the flood-fill wipes all but this fraction of a (tight) part box, assume it ate
// the subject rather than a background and bail back to the untouched crop
const MIN_KEPT_FRAC = 0.04

const dist2 = (d: Uint8ClampedArray, o: number, r: number, g: number, b: number) => {
  const dr = d[o] - r,
    dg = d[o + 1] - g,
    db = d[o + 2] - b
  return dr * dr + dg * dg + db * db
}

/** Trim transparent margins off a freshly-cropped canvas, and — only when the image
 * sits on a clearly UNIFORM solid background (opaque corners that agree on a color) —
 * flood-fill that background away from the corners first. The uniformity gate + tight
 * tolerance keep it from eating dark artwork that merely resembles a dark backdrop.
 * Mutates the canvas in place. Returns the tight alpha bbox, or null if nothing remains. */
function cleanAndBounds(
  c: HTMLCanvasElement,
  sw: number,
  sh: number,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const ctx = c.getContext('2d')!
  const id = ctx.getImageData(0, 0, sw, sh)
  const d = id.data

  // gather the opaque corners and check they agree on one background color
  const corners = [0, sw - 1, (sh - 1) * sw, (sh - 1) * sw + (sw - 1)]
  const opaque = corners.filter((ci) => d[ci * 4 + 3] >= 200)
  let bgR = 0,
    bgG = 0,
    bgB = 0
  for (const ci of opaque) {
    bgR += d[ci * 4]
    bgG += d[ci * 4 + 1]
    bgB += d[ci * 4 + 2]
  }
  if (opaque.length) {
    bgR /= opaque.length
    bgG /= opaque.length
    bgB /= opaque.length
  }
  // need ≥2 corners that all match the average ⇒ a real solid backdrop, not stray art
  const uniform =
    opaque.length >= 2 && opaque.every((ci) => dist2(d, ci * 4, bgR, bgG, bgB) <= UNIFORM_TOL)

  if (uniform) {
    const visited = new Uint8Array(sw * sh)
    const stack: number[] = [...opaque]
    while (stack.length) {
      const p = stack.pop()!
      if (visited[p]) continue
      visited[p] = 1
      const o = p * 4
      if (dist2(d, o, bgR, bgG, bgB) > BG_TOL) continue // boundary: keep, don't spread
      d[o + 3] = 0 // erase
      const x = p % sw,
        y = (p / sw) | 0
      if (x > 0) stack.push(p - 1)
      if (x < sw - 1) stack.push(p + 1)
      if (y > 0) stack.push(p - sw)
      if (y < sh - 1) stack.push(p + sw)
    }
    ctx.putImageData(id, 0, 0)
  }

  let minX = sw,
    minY = sh,
    maxX = -1,
    maxY = -1
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (d[(y * sw + x) * 4 + 3] > 16) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  // safety: if flooding a uniform backdrop left almost nothing, it likely ate the art
  if (uniform && (maxX - minX + 1) * (maxY - minY + 1) < MIN_KEPT_FRAC * sw * sh) return null
  return { minX, minY, maxX, maxY }
}

/** Prompt for the sketch flow: the skeleton is FIXED (user-drawn); the model only names
 * the bones and slices the parts. */
export function buildSketchPrompt(mode: RigMode, w: number, h: number, joints: SketchJoint[]): string {
  const modeNote =
    mode === 'flat'
      ? 'This is a single flat, assembled character. Limbs may overlap, so part boxes will include some neighboring pixels — that is expected.'
      : mode === 'separated'
        ? "The character's parts are separated (on a transparent background, or spread apart)."
        : 'This is a PART SHEET — the parts are laid out separately on the canvas.'

  const list = joints
    .map(
      (j, i) =>
        `  ${i}: (${j.x.toFixed(3)}, ${j.y.toFixed(3)})  parent ${j.parent < 0 ? 'none' : j.parent}`,
    )
    .join('\n')

  return `You are a 2D character rigging assistant. The attached image is ${w}x${h} pixels. ${modeNote}

The USER has already placed the skeleton. These joints are FIXED — you must NOT move them and you must NOT add or remove joints. Positions are FRACTIONS of the image (0 = left/top, 1 = right/bottom, +x right, +y DOWN):

${list}

Your job is only to (a) NAME each joint and (b) slice the image parts onto this skeleton.

1) "names": an array with one anatomical name per joint, IN JOINT-INDEX ORDER (names[0] is joint 0, etc.). Look at where each joint sits on the character and name it accordingly: hips, spine, chest, neck, head, clavicleL/R, upperArmL/R, foreArmL/R, handL/R, thighL/R, shinL/R, footL/R, hair1, cloth1, tail, etc. Use the CHARACTER's left/right. Every name must be unique.

2) "parts": one entry per visible body-part image: name, "joint" = the INDEX (integer) of the joint it attaches to, box = {x,y,w,h} tightly enclosing that part's actual PIXELS in this image (fractions; must contain visible, non-empty artwork — never a blank region), and "flex": "rigid" (hard props: armor, weapons, boots — stays crisp), "normal" (limbs, head), or "soft" (hair, cloth, capes, the torso — deforms smoothly). Attach each part to the joint nearest the part's anchor (the body/torso image to the spine/chest joint).

3) "drawOrder": part names ordered BACK to FRONT.

Keep every part box on visible art that matches where the user's joints are.`
}

/** Fold a user-drawn skeleton + the model's names/parts into a standard RigSpec, so the
 * normal converter (slice/clean/feather/mesh/weight) handles the rest. The joint POSITIONS
 * come from the sketch (fixed), only the names + parts come from the model. */
export function sketchToRigSpec(joints: SketchJoint[], result: SketchResult): RigSpec {
  const used = new Set<string>()
  const names = joints.map((_, i) => {
    let n = (result.names?.[i] ?? '').trim() || `bone${i + 1}`
    const base = n
    let k = 2
    while (used.has(n)) n = `${base}${k++}` // guarantee uniqueness for parent-by-name links
    used.add(n)
    return n
  })
  const bones = joints.map((j, i) => ({
    name: names[i],
    parent: j.parent >= 0 && j.parent < joints.length ? names[j.parent] : undefined,
    x: j.x,
    y: j.y,
  }))
  const parts = (result.parts ?? [])
    .filter((p) => Number.isInteger(p.joint) && p.joint >= 0 && p.joint < joints.length && p.box)
    .map((p) => ({ name: p.name, bone: names[p.joint], box: p.box, flex: p.flex }))
  return { bones, parts, drawOrder: result.drawOrder }
}

// px over which a hard-cut edge fades to transparent
const FEATHER = 3
// a box side counts as a "hard cut" (rectangle slicing through solid art, not a clean
// silhouette on empty space) when this fraction of its border pixels are opaque
const HARD_EDGE_FRAC = 0.6

/** Soften the rectangular SEAMS of a flat-image slice: any box side that cuts straight
 * through opaque pixels gets an alpha ramp so it blends into the part drawn behind it,
 * instead of showing a hard rectangle edge. Sides that are already transparent (a part
 * cleanly isolated on empty space) are left untouched, so this is a no-op for separated
 * parts. Mutates the canvas in place. */
function featherSeams(c: HTMLCanvasElement, w: number, h: number): void {
  if (w < 2 * FEATHER || h < 2 * FEATHER) return
  const ctx = c.getContext('2d')!
  const id = ctx.getImageData(0, 0, w, h)
  const d = id.data
  const op = (x: number, y: number) => d[(y * w + x) * 4 + 3] > 32
  let to = 0,
    bo = 0,
    lo = 0,
    ro = 0
  for (let x = 0; x < w; x++) {
    if (op(x, 0)) to++
    if (op(x, h - 1)) bo++
  }
  for (let y = 0; y < h; y++) {
    if (op(0, y)) lo++
    if (op(w - 1, y)) ro++
  }
  const hardT = to / w > HARD_EDGE_FRAC,
    hardB = bo / w > HARD_EDGE_FRAC,
    hardL = lo / h > HARD_EDGE_FRAC,
    hardR = ro / h > HARD_EDGE_FRAC
  if (!(hardT || hardB || hardL || hardR)) return
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let f = 1
      if (hardL) f = Math.min(f, (x + 0.5) / FEATHER)
      if (hardR) f = Math.min(f, (w - 0.5 - x) / FEATHER)
      if (hardT) f = Math.min(f, (y + 0.5) / FEATHER)
      if (hardB) f = Math.min(f, (h - 0.5 - y) / FEATHER)
      if (f < 1) {
        const o = (y * w + x) * 4 + 3
        d[o] = Math.round(d[o] * f)
      }
    }
  }
  ctx.putImageData(id, 0, 0)
}

/** Fraction of a canvas that is non-transparent (alpha > 16). */
function opaqueFraction(c: HTMLCanvasElement, w: number, h: number): number {
  const d = c.getContext('2d')!.getImageData(0, 0, w, h).data
  let op = 0
  for (let i = 3; i < d.length; i += 4) if (d[i] > 16) op++
  return op / (w * h)
}

type CropResult = {
  src: string
  w: number
  h: number
  box: { x: number; y: number; w: number; h: number }
  opaque: number
}

/** Crop a sub-rectangle (in 0..1 fractions) of the source image to a data URL.
 * With `clean`, erase a solid background, trim transparent margins, and feather hard
 * rectangular seams; the returned `box` is the rectangle actually KEPT (fractions) so
 * callers can re-center the part. `opaque` is the fraction of non-transparent pixels —
 * callers drop near-empty slices (a part the model boxed on blank space). */
function crop(
  img: CanvasImageSource,
  W: number,
  H: number,
  box: { x: number; y: number; w: number; h: number },
  clean: boolean,
  feather: boolean,
): CropResult {
  const sx = Math.max(0, Math.min(W - 1, Math.round(box.x * W)))
  const sy = Math.max(0, Math.min(H - 1, Math.round(box.y * H)))
  const sw = Math.max(1, Math.min(W - sx, Math.round(box.w * W)))
  const sh = Math.max(1, Math.min(H - sy, Math.round(box.h * H)))
  const c = document.createElement('canvas')
  c.width = sw
  c.height = sh
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
  if (clean) {
    const bb = cleanAndBounds(c, sw, sh)
    if (bb) {
      const tw = bb.maxX - bb.minX + 1
      const th = bb.maxY - bb.minY + 1
      const t = document.createElement('canvas')
      t.width = tw
      t.height = th
      t.getContext('2d')!.drawImage(c, bb.minX, bb.minY, tw, th, 0, 0, tw, th)
      if (feather) featherSeams(t, tw, th)
      return {
        src: t.toDataURL('image/png'),
        w: tw,
        h: th,
        box: { x: (sx + bb.minX) / W, y: (sy + bb.minY) / H, w: tw / W, h: th / H },
        opaque: opaqueFraction(t, tw, th),
      }
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh) // null ⇒ restore the original crop
  }
  if (feather) featherSeams(c, sw, sh)
  return {
    src: c.toDataURL('image/png'),
    w: sw,
    h: sh,
    box: { x: sx / W, y: sy / H, w: sw / W, h: sh / H },
    opaque: opaqueFraction(c, sw, sh),
  }
}

/** Build a full SkeletonDoc from a vision rig spec + the source image. Pure aside
 * from canvas cropping. `autoMeshWeight` adds a grid mesh + per-part skinning. */
export function rigSpecToDoc(
  spec: RigSpec,
  sourceImg: CanvasImageSource,
  W: number,
  H: number,
  opts: { autoMeshWeight: boolean; cleanEdges?: boolean; featherSeams?: boolean; name?: string },
): SkeletonDoc {
  const T = (p: Partial<typeof IDENTITY_TRANSFORM>) => ({ ...IDENTITY_TRANSFORM, ...p })
  const toWorld = (fx: number, fy: number) => ({ x: fx * W - W / 2, y: fy * H - H / 2 })

  const specNames = new Set(spec.bones.map((b) => b.name))
  const idOf = new Map<string, string>([['root', 'root']])
  for (const b of spec.bones) idOf.set(b.name, uid())
  const worldOf = new Map<string, { x: number; y: number }>([['root', { x: 0, y: 0 }]])
  for (const b of spec.bones) worldOf.set(b.name, toWorld(b.x, b.y))

  const bones: Bone[] = [{ id: 'root', name: 'root', parentId: null, length: 0, setup: T({}) }]
  for (const b of spec.bones) {
    const parentName = b.parent && specNames.has(b.parent) ? b.parent : 'root'
    const wp = worldOf.get(b.name)!
    const pwp = worldOf.get(parentName)!
    bones.push({
      id: idOf.get(b.name)!,
      name: b.name,
      parentId: idOf.get(parentName)!,
      length: 0,
      setup: T({ x: wp.x - pwp.x, y: wp.y - pwp.y }),
    })
  }

  const images: ImageAsset[] = []
  const slots: Slot[] = []
  const orderOf = (name: string) => {
    const i = (spec.drawOrder ?? []).indexOf(name)
    return i >= 0 ? i + 1 : 500
  }
  for (const p of spec.parts) {
    const boneId = idOf.get(p.bone) ?? 'root'
    const boneWorld = worldOf.get(specNames.has(p.bone) ? p.bone : 'root')!
    const cut = crop(sourceImg, W, H, p.box, !!opts.cleanEdges, !!opts.featherSeams)
    // skip parts the model boxed on (near-)empty space — they'd be invisible phantom
    // slots that just clutter the rig and make it look "chopped up"
    if (cut.opaque < 0.01) continue
    const imgId = uid()
    images.push({ id: imgId, name: p.name, src: cut.src, width: cut.w, height: cut.h })
    // re-center on the rectangle actually kept (trim shifts the part's true center)
    const centerWorld = toWorld(cut.box.x + cut.box.w / 2, cut.box.y + cut.box.h / 2)
    slots.push({
      id: uid(),
      name: p.name,
      boneId,
      imageId: imgId,
      offset: T({ x: centerWorld.x - boneWorld.x, y: centerWorld.y - boneWorld.y }),
      order: orderOf(p.name),
    })
  }

  // autosway: give secondary bones (hair / cloth / tail / ears) springs for free
  // follow-through, so AI-rigged characters feel alive the moment you press Play.
  let anySpring = false
  for (const b of bones) {
    if (b.id === 'root') continue
    const sp = secondarySpring(b.name)
    if (sp) { b.spring = sp; anySpring = true }
  }

  // IK: add a constraint on each leg/arm so the foot/hand can be PLANTED. The target sits at
  // the limb's rest position (no change until animated), and clips honor IK only when they
  // drive its target (ikEnabled defaults off otherwise), so FK animation still works freely.
  const parentName = (n: string) => {
    const b = spec.bones.find((x) => x.name === n)
    return b?.parent && specNames.has(b.parent) ? b.parent : 'root'
  }
  const has2BoneChain = (n: string) => {
    const p = parentName(n)
    return p !== 'root' && parentName(p) !== 'root' // ≥2 bones above the effector
  }
  const ikConstraints: SkeletonDoc['ikConstraints'] = []
  for (const b of spec.bones) {
    if (!/^(foot|hand)/i.test(b.name) || !has2BoneChain(b.name)) continue
    const w = worldOf.get(b.name)
    if (w) ikConstraints.push({ id: uid(), name: `IK ${b.name}`, boneId: idOf.get(b.name)!, x: w.x, y: w.y })
  }

  const doc: SkeletonDoc = {
    version: 1,
    name: opts.name ?? 'AI rig',
    bones,
    slots,
    images,
    animations: [],
    ...(anySpring ? { wind: { strength: 6, speed: 0.45 } } : {}),
    ...(ikConstraints && ikConstraints.length ? { ikConstraints } : {}),
  }

  if (opts.autoMeshWeight) {
    const byId = new Map(bones.map((b) => [b.id, b]))
    // When the model didn't tag a part's flex (Basic mode), infer it from the name:
    // only clearly soft things (hair, cloth, capes…) get a deformable mesh. Everything
    // else stays RIGID and moves cleanly with its bone — skinning every hard limb/armor
    // part is what causes "weird deformations" when posing.
    const flexOf = new Map(spec.parts.map((p) => [p.name, p.flex ?? inferFlex(p.name)]))
    const childrenOf = new Map<string, string[]>()
    for (const b of bones) {
      if (!b.parentId) continue
      const arr = childrenOf.get(b.parentId)
      if (arr) arr.push(b.id)
      else childrenOf.set(b.parentId, [b.id])
    }
    for (const slot of doc.slots) {
      const asset = images.find((i) => i.id === slot.imageId)
      if (!asset) continue
      const flex = flexOf.get(slot.name) ?? inferFlex(slot.name)
      // the AI chooses how deformable each part is → mesh density. Rigid props get no
      // mesh (stay crisp, move rigidly with their bone); soft cloth/hair get a fine grid.
      if (flex === 'rigid') continue
      slot.mesh = makeGridMesh(asset, flex === 'soft' ? 5 : 3, flex === 'soft' ? 5 : 3)
      // weight to own bone + parent (clean joint flex). Soft parts on a chain (spine,
      // hair, cloth) also include the bone's children so they bend ALONG the chain.
      const bone = byId.get(slot.boneId)
      const cand = [slot.boneId]
      if (bone?.parentId && bone.parentId !== 'root') cand.push(bone.parentId)
      if (flex === 'soft') cand.push(...(childrenOf.get(slot.boneId) ?? []))
      slot.mesh.weights = computeAutoWeights(doc, slot, flex === 'soft' ? 3 : 2, cand)
    }
  }

  return doc
}

/** Downscale a vision upload to `maxSide` px on its longest side. The rig spec uses FRACTIONAL
 *  coordinates, so a smaller upload changes nothing downstream — it just uploads and bills less
 *  (parts are still sliced from the ORIGINAL full-resolution image). PNG keeps the alpha that
 *  the "parts on transparent bg" mode depends on. */
async function downscaleForVision(
  dataUrl: string,
  w: number,
  h: number,
  maxSide = 1568,
): Promise<{ url: string; w: number; h: number }> {
  if (Math.max(w, h) <= maxSide) return { url: dataUrl, w, h }
  const s = maxSide / Math.max(w, h)
  const cw = Math.max(1, Math.round(w * s))
  const ch = Math.max(1, Math.round(h * s))
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = rej
    i.src = dataUrl
  })
  const c = document.createElement('canvas')
  c.width = cw
  c.height = ch
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, cw, ch)
  return { url: c.toDataURL('image/png'), w: cw, h: ch }
}

/** Shared vision call: image + prompt → validated JSON of the given schema. Streams (so long
 * thinking+output doesn't time out); the SDK client retries transient failures itself; a response
 * that's cut off or unparseable WITH thinking on is retried once WITHOUT thinking automatically. */
async function callVision(
  apiKey: string,
  dataUrl: string | null,
  promptText: string,
  schema: unknown,
  opts: GenOptions,
): Promise<unknown> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 3 })
  const model = AI_MODELS.find((m) => m.id === opts.model) ?? AI_MODELS[0]

  const content: unknown[] = []
  if (dataUrl) {
    const mediaType = dataUrl.slice(5, dataUrl.indexOf(';'))
    const data = dataUrl.slice(dataUrl.indexOf(',') + 1)
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } })
  }
  content.push({ type: 'text', text: promptText })

  const attempt = async (useThinking: boolean) => {
    const params: Record<string, unknown> = {
      model: model.id,
      max_tokens: 32000,
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content }],
    }
    if (useThinking) params.thinking = { type: 'adaptive' }
    const response = await client.messages
      .stream(params as unknown as Anthropic.MessageCreateParamsStreaming)
      .finalMessage()
    if (response.stop_reason === 'refusal') {
      throw new Error('The request was declined by the safety system.')
    }
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
    return { text, cutoff: response.stop_reason === 'max_tokens' }
  }
  const tryParse = (text: string): unknown => {
    try { return JSON.parse(text) } catch { return undefined }
  }

  const useThink = opts.thinking && model.canThink
  let r = await attempt(useThink)
  let parsed = r.text ? tryParse(r.text) : undefined
  if (parsed === undefined && useThink) {
    r = await attempt(false) // one automatic no-thinking retry (more room for output)
    parsed = r.text ? tryParse(r.text) : undefined
  }
  if (parsed === undefined) {
    throw new Error(
      r.cutoff
        ? 'Ran out of room before finishing the rig — try a simpler or smaller image.'
        : 'Could not read the rig the model returned. Try again.',
    )
  }
  return parsed
}

/** Call Claude (vision) to generate a rig for an image — AI places the whole skeleton. */
export async function generateRig(
  apiKey: string,
  dataUrl: string,
  w: number,
  h: number,
  mode: RigMode,
  detail: RigDetail,
  opts: GenOptions,
): Promise<RigSpec> {
  const dl = await downscaleForVision(dataUrl, w, h)
  return (await callVision(apiKey, dl.url, buildRigPrompt(mode, dl.w, dl.h, detail), RIG_SCHEMA, opts)) as RigSpec
}

/** Generate a rig from a USER-DRAWN skeleton: the joints are fixed (the AI must not move
 * them); the model only names each bone and slices the parts. This sidesteps the AI's
 * weakest task — locating joints — by letting the human do it. */
export async function generateRigFromSketch(
  apiKey: string,
  dataUrl: string,
  w: number,
  h: number,
  mode: RigMode,
  joints: SketchJoint[],
  opts: GenOptions,
): Promise<RigSpec> {
  const dl = await downscaleForVision(dataUrl, w, h)
  const result = (await callVision(
    apiKey,
    dl.url,
    buildSketchPrompt(mode, dl.w, dl.h, joints),
    SKETCH_SCHEMA,
    opts,
  )) as SketchResult
  return sketchToRigSpec(joints, result)
}

// ===== AI rig of parts ALREADY in the scene (e.g. after a PSD import) =====

export interface SceneRigSpec {
  bones: { name: string; parent?: string; x: number; y: number }[]
  assignments: { part: string; bone: string; flex?: Flex }[]
}

const SCENE_RIG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    bones: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          parent: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
        },
        required: ['name', 'x', 'y'],
      },
    },
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          part: { type: 'string' },
          bone: { type: 'string' },
          flex: { type: 'string', enum: ['rigid', 'normal', 'soft'] },
        },
        required: ['part', 'bone'],
      },
    },
  },
  required: ['bones', 'assignments'],
}

export interface ScenePart {
  name: string
  box: { x: number; y: number; w: number; h: number }
}

/** Read the parts already in the doc as named, normalized boxes (fractions of the whole
 * character's bounds) plus the world bounds needed to map a returned skeleton back. */
export function getSceneParts(doc: SkeletonDoc): {
  bounds: { x: number; y: number; w: number; h: number }
  parts: ScenePart[]
} {
  const world = computeWorldMatrices(doc.bones, resolveLocals(doc.bones, null, 0))
  const raw: { name: string; x0: number; y0: number; w: number; h: number }[] = []
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const slot of doc.slots) {
    const img = doc.images.find((i) => i.id === slot.imageId)
    const bw = slot.boneId && world.get(slot.boneId)
    if (!img || !bw) continue
    const [cx, cy] = applyToPoint(multiply(bw, transformToMatrix(slot.offset)), 0, 0)
    const x0 = cx - img.width / 2
    const y0 = cy - img.height / 2
    raw.push({ name: slot.name, x0, y0, w: img.width, h: img.height })
    minX = Math.min(minX, x0)
    minY = Math.min(minY, y0)
    maxX = Math.max(maxX, x0 + img.width)
    maxY = Math.max(maxY, y0 + img.height)
  }
  if (!raw.length) return { bounds: { x: 0, y: 0, w: 1, h: 1 }, parts: [] }
  const W = maxX - minX || 1
  const H = maxY - minY || 1
  const parts = raw.map((r) => ({
    name: r.name,
    box: { x: (r.x0 - minX) / W, y: (r.y0 - minY) / H, w: r.w / W, h: r.h / H },
  }))
  return { bounds: { x: minX, y: minY, w: W, h: H }, parts }
}

export function buildScenePrompt(parts: ScenePart[]): string {
  const list = parts
    .map(
      (p) =>
        `- "${p.name}": box x=${p.box.x.toFixed(3)} y=${p.box.y.toFixed(3)} w=${p.box.w.toFixed(3)} h=${p.box.h.toFixed(3)}`,
    )
    .join('\n')
  return `You are rigging a 2D character that is ALREADY cut into named parts. Below is each part with its bounding box as FRACTIONS of the character's overall bounds (0..1, +x right, +y DOWN):

${list}

Build a bone skeleton for these exact parts.

1) "bones": a hierarchy of joints as {name, parent?, x, y} (x,y are fractions in the SAME space). Place each joint where parts actually connect: shoulder at the TOP of the upper-arm box, elbow between upper-arm and forearm, wrist at the hand, hip at the top of the thigh, knee between thigh and shin, ankle at the foot, neck at the top of the torso, head at the head box. Segment the core hips → spine → chest → neck → head when the parts allow. Add clavicles if shoulders are distinct. Parent each bone correctly (forearm's parent = upper arm, etc.). Names: hips, spine, chest, neck, head, clavicleL/R, upperArmL/R, foreArmL/R, handL/R, thighL/R, shinL/R, footL/R, hair, etc. "Left"/"Right" = the CHARACTER's own left/right.

2) "assignments": for EVERY part above, {part: <exact part name>, bone: <a bone name you created>, flex?}. Attach each part to the bone it should move with (the torso/jacket to chest or spine, a forearm to foreArm, a boot to foot, hair to a hair/head bone). flex: "rigid" for hard parts (armor, boots, weapons — default), "soft" for hair/cloth.

Use ONLY the part names listed above, and make every bone's x,y land on the character.`
}

/** Call Claude (text-only) to skeleton the already-separated scene parts. */
export async function generateSceneRig(
  apiKey: string,
  parts: ScenePart[],
  opts: GenOptions,
): Promise<SceneRigSpec> {
  return (await callVision(apiKey, null, buildScenePrompt(parts), SCENE_RIG_SCHEMA, opts)) as SceneRigSpec
}

// dev-only: expose pure helpers for testing without a live API call
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __airig: unknown }).__airig = {
    rigSpecToDoc,
    buildRigPrompt,
    buildSketchPrompt,
    sketchToRigSpec,
    getSceneParts,
    buildScenePrompt,
  }
}
