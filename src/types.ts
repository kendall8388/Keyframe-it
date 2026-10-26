// ---- Core data model for the custom skeletal-animation format ----

export interface Transform {
  x: number
  y: number
  rotation: number // degrees
  scaleX: number
  scaleY: number
  shearX?: number // degrees, optional (default 0) — used by transform constraints
  shearY?: number
}

export const IDENTITY_TRANSFORM: Transform = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
}

export interface Bone {
  id: string
  name: string
  parentId: string | null
  length: number // visual length, used for drawing the bone gizmo
  setup: Transform // local transform in the setup pose (relative to parent)
  locked?: boolean // editor: can't be selected/posed in the viewport
  spring?: SpringConfig // autosway: the bone's rotation lags toward its posed value (secondary motion)
  inheritRotation?: boolean // default true; false = ignore the parent's rotation (e.g. a level turret)
  inheritScale?: boolean // default true; false = ignore the parent's scale (e.g. a held item)
}

/** Spring/jiggle physics on a bone's rotation — gives automatic secondary motion (tails,
 *  ears, hair, cloth) during playback, with optional gravity bias and wind response. */
export interface SpringConfig {
  stiffness: number // how strongly it returns to the posed rotation (higher = snappier)
  damping: number // how quickly oscillation settles (higher = less bouncy)
  gravity: number // constant rotation bias in degrees (e.g. droop)
  wind: number // 0..1 how much the global wind affects this bone
  motion?: number // 0..1 — react to the parent's movement (body bounces → this jiggles). Default 1.
}

export interface ImageAsset {
  id: string
  name: string
  src: string // data URL
  width: number
  height: number
  psdSource?: string // filename of the PSD this layer was imported from (for re-sync + provenance)
  themeBase?: string // original (un-recoloured) data URL, kept so a recolor theme can be re-applied/cleared
  editorDocument?: import('./imageEditorDocument').ImageEditorDocument // editable source; src remains the rendered image
}

/**
 * A deformable mesh over a slot's image. Vertices live in the image's local
 * space (origin at image center, matching how a plain image draws from
 * -w/2..w/2). UVs are 0..1 texture coordinates parallel to `vertices`. Moving
 * vertices away from the base grid is free-form deformation (FFD).
 */
/** One bone's influence on a mesh vertex, with the vertex's bind-pose position
 * in that bone's local space. */
export interface VertexWeight {
  boneId: string
  weight: number
  bindX: number
  bindY: number
}

export interface Mesh {
  vertices: { x: number; y: number }[] // deformed positions (setup pose)
  uvs: { u: number; v: number }[] // parallel to vertices, 0..1
  triangles: number[] // index triples
  cols: number
  rows: number
  // when present, each entry (parallel to `vertices`) skins that vertex to bones
  weights?: VertexWeight[][]
  /** Linked mesh: when set to another SLOT's id, this mesh borrows that slot's mesh geometry
   * (uvs, triangles, weights, deform) and only the image differs — so one mesh setup can be reused
   * across slots/skins. The linked slot's own vertices/uvs are ignored while linked. */
  source?: string
}

/** A clipping region (bone-local polygon) carried by a slot. It clips the slots drawn after it
 * in draw order — up to & including `endSlotId` (or to the end if absent). With `inverse`, it
 * hides what's INSIDE the polygon instead of what's outside. A slot with a clip draws no image. */
export interface ClipAttachment {
  points: { x: number; y: number }[] // bone-local polygon (≥3 points)
  endSlotId?: string | null // last slot the clip affects; null/absent = clip to the end of draw order
  inverse?: boolean // hide inside the polygon instead of outside
}

/** A slot's RGBA multiply tint (each 0..1). White opaque {1,1,1,1} = no change. */
export interface SlotColor {
  r: number
  g: number
  b: number
  a: number
}

/** A slot binds an image to a bone with a local offset, and has a draw order. */
export interface Slot {
  id: string
  name: string
  boneId: string
  imageId: string | null
  offset: Transform // image transform relative to its bone
  order: number // higher = drawn on top
  mesh?: Mesh // mesh for the SETUP image (`imageId`); present = that image draws as a deformable mesh
  // Per-attachment meshes for OTHER images the slot can swap to (keyed by image id). Lets one slot
  // hold several distinct meshes and swap between them over time (frame-by-frame mesh animation),
  // each with its own weights & deform. The setup image always uses `mesh` above.
  meshes?: Record<string, Mesh>
  clip?: ClipAttachment // when present, the slot is a clipper (no image drawn), masking later slots
  color?: SlotColor // RGBA multiply tint (0..1 each); default white opaque. Animatable via colorTracks.
  // "Tint black" — a second (dark) tint so dark and light parts of the art tint separately:
  // out.rgb = tex.rgb*color.rgb + (1-tex.rgb)*darkColor.rgb. RGB only (alpha unused). Animatable.
  darkColor?: SlotColor
  blend?: 'normal' | 'additive' | 'multiply' | 'screen' // compositing mode (additive = glows / light)
  hidden?: boolean // not drawn anywhere — editor, exports, and the runtime (like Spine slot visibility)
  locked?: boolean // editor: can't be picked/moved/mesh-edited in the viewport
}

export type Easing = 'linear' | 'step' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bezier'

/** A single keyframe holds the bone's full local transform at a point in time. */
export interface Keyframe {
  time: number // seconds
  value: Transform
  easing: Easing
  // cubic-bezier control points [x1,y1,x2,y2] (used when easing === 'bezier')
  bezier?: [number, number, number, number]
}

/** Per-bone animation track: a sorted list of transform keyframes. */
export interface BoneTrack {
  boneId: string
  keys: Keyframe[]
}

/** A keyframe of a slot's full mesh-vertex set (free-form deformation). */
export interface DeformKeyframe {
  time: number
  vertices: { x: number; y: number }[]
  easing: Easing
  bezier?: [number, number, number, number]
}

export interface DeformTrack {
  slotId: string
  imageId?: string // which attachment mesh this deforms (undefined = the slot's setup mesh)
  keys: DeformKeyframe[]
}

/** A keyed image swap for a slot (step/hold — the slot shows `imageId` from this time until
 * the next key). Drives blinks, lip-sync, and expression changes. */
export interface AttachmentKeyframe {
  time: number
  imageId: string | null // null = the slot shows nothing from this time
  fade?: number // seconds to crossfade IN from the previous image (0/undefined = instant)
  // placement override while this key is active — Spine imports use it because every swapped
  // attachment carries its own position/rotation/scale; without a key offset the slot's setup
  // offset applies
  offset?: Transform
}

export interface AttachmentTrack {
  slotId: string
  keys: AttachmentKeyframe[]
}

/** A keyframe of a slot's RGBA tint (fades, hit-flashes, colour shifts). */
export interface ColorKeyframe {
  time: number
  r: number
  g: number
  b: number
  a: number
  easing: Easing
  bezier?: [number, number, number, number]
}

export interface ColorTrack {
  slotId: string
  keys: ColorKeyframe[]
}

/** A keyed slot draw order (step/hold). `order` is the full back-to-front list of slot ids at
 * this time; the slots are drawn in that order from this key until the next one. */
export interface DrawOrderKeyframe {
  time: number
  order: string[] // slot ids, back-to-front
}

export interface DrawOrderTrack {
  keys: DrawOrderKeyframe[]
}

/** A keyframe of a path constraint's `position` scalar. */
export interface ConstraintKeyframe {
  time: number
  position: number
  easing: Easing
  bezier?: [number, number, number, number]
}

export interface ConstraintTrack {
  constraintId: string
  keys: ConstraintKeyframe[]
}

export interface Animation {
  id: string
  name: string
  duration: number // seconds
  tracks: Record<string, BoneTrack> // boneId -> track
  deformTracks?: Record<string, DeformTrack> // slotId -> mesh-vertex track
  attachmentTracks?: Record<string, AttachmentTrack> // slotId -> keyed image-swap track
  colorTracks?: Record<string, ColorTrack> // slotId -> keyed RGBA tint track
  darkColorTracks?: Record<string, ColorTrack> // slotId -> keyed dark (tint-black) colour track (RGB; alpha unused)
  drawOrderTrack?: DrawOrderTrack // keyed slot draw order over this clip
  constraintTracks?: Record<string, ConstraintTrack> // constraintId -> position track
  ikTracks?: Record<string, IkTrack> // ikConstraintId -> target-position track
  ikMixTracks?: Record<string, IkMixTrack> // ikConstraintId -> IK influence (mix) track
  sliderTracks?: Record<string, SliderTrack> // sliderId -> frame track (keyed slider over this clip)
  transformTracks?: Record<string, TransformTrack> // transformConstraintId -> mix track
  ikEnabled?: boolean // whether this clip honors the rig's IK targets (default true)
  rootMotion?: { x: number; y: number } // total root travel over the clip (ramped linearly)
  events?: AnimEvent[] // named markers at points in time (footstep, sfx, …) for runtimes
}

/** A named marker at a time in an animation — exported in the JSON for game runtimes.
 *  The payload fields mirror Spine's event data (int/float/string/audio) so an exported
 *  event can drive a sound cue or pass data straight to game logic. */
export interface AnimEvent {
  id: string
  time: number
  name: string
  intValue?: number
  floatValue?: number
  stringValue?: string
  audioName?: string // referenced audio asset/cue name (the engine resolves it, not this tool)
  volume?: number // 0..1, default 1
  balance?: number // -1..1 (pan), default 0
}

/** Animated IK target position over time. */
export interface IkTrack {
  ikId: string
  keys: { time: number; x: number; y: number; easing: Easing }[]
}

/** A polygon attached to a bone, used for hit detection (not rendered in exports). */
export interface BoundingBox {
  id: string
  name: string
  boneId: string
  points: { x: number; y: number }[] // bone-local
}

/** A point attachment: a bone-local position + facing, not drawn — runtimes read its world
 * transform to spawn/anchor things (muzzle flash origin, pickup point, trail emitter). Exported
 * as a Spine `point` attachment (in a synthetic slot bound to `boneId`). */
export interface PointAttachment {
  id: string
  name: string
  boneId: string
  x: number // bone-local
  y: number
  rotation: number // degrees, bone-local facing
}

/** A named set of per-slot image overrides (e.g. different outfits). When a skin
 * is active, a slot uses `attachments[slotId]` if present, else its base image. */
export interface Skin {
  id: string
  name: string
  attachments: Record<string, string | null> // slotId -> imageId override
  // Per-slot placement for the override image (Spine skins carry a full transform per skin
  // attachment). Absent = the slot's own offset applies. Meshed skin attachments instead land
  // in the slot's per-attachment `meshes[imageId]`, so they need no offset here.
  offsets?: Record<string, Transform>
}

/** A spline (Catmull-Rom through `points`) attached to a bone's space. */
export interface Path {
  id: string
  name: string
  boneId: string
  // control points in `boneId`-local space. A point may bind to a DIFFERENT bone (skinned
  // paths from Spine imports): its x/y are then local to that bone, and the curve deforms
  // as those bones move.
  points: { x: number; y: number; boneId?: string }[]
}

/** Constrains a bone to a position (0..1) along a path, oriented to the tangent. */
export interface PathConstraint {
  id: string
  name: string
  boneId: string // the constrained bone
  pathId: string
  position: number // 0..1 (setup)
  rotateToTangent: boolean
  // bead-chain extras (Spine chain / chainScale imports): the NEXT bead's setup position.
  // When set, tangent orientation aims at the next bead instead of the local tangent, and
  // with `scaleToGap` the bone's scaleX stretches so its length spans the gap.
  spanToNext?: number
  scaleToGap?: boolean
}

/** A persistent IK target: the chain ending at `boneId` reaches toward (x,y) every frame. */
export interface IkConstraint {
  id: string
  name: string
  boneId: string // the end/effector bone of the chain
  x: number // target position (world)
  y: number
  chain?: number // max bones in the chain (default: auto, stop at a branch)
  flip?: boolean // flip the elbow/knee bend direction
  stretch?: boolean // when the target is beyond reach, elongate the chain (scaleX) to reach it
  volumePreserve?: boolean // while stretched, shrink scaleY opposite to scaleX (squash & stretch)
  mix?: number // 0..1 IK influence blended onto the FK pose (default 1 = full IK). Animatable via ikMixTracks.
  softness?: number // world units near full extension over which the reach eases in (default 0 = off)
}

/** A keyframe of an IK constraint's `mix` (influence) over a main animation's timeline. */
export interface IkMixKeyframe {
  time: number
  mix: number
  easing: Easing
  bezier?: [number, number, number, number]
}

export interface IkMixTrack {
  ikId: string
  keys: IkMixKeyframe[]
}

export type SliderProperty = 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY'

/**
 * A Slider constraint applies a specific *frame* of another animation on top of the
 * current pose, mixed by `mix`. The frame is set manually (`frame`), keyed over a main
 * animation (a `SliderTrack`), or driven by a control bone's property mapped through
 * [inMin, inMax] → 0..(slider animation duration). Lets you reuse an animation, drive
 * complex motion from one bone, and mix/morph blend shapes (deform) without copy-paste.
 */
export interface Slider {
  id: string
  name: string
  animationId: string // the "slider animation" whose frame is applied
  frame: number // current frame (seconds) when not keyed/driven
  mix: number // 0..1 blend amount
  boneId?: string // optional control bone driving the frame
  property?: SliderProperty // which bone property drives it
  inMin?: number // control value mapped to frame 0
  inMax?: number // control value mapped to frame = animation duration
}

/** A keyframe of a slider's frame over a main animation's timeline. */
export interface SliderKeyframe {
  time: number
  frame: number
  easing: Easing
  bezier?: [number, number, number, number]
}

export interface SliderTrack {
  sliderId: string
  keys: SliderKeyframe[]
}

/**
 * A Transform Constraint maps a **source** bone's properties onto a **target** bone's
 * properties, cross-type (e.g. translating the source rotates/scales the target). Each
 * mapping linearly remaps the source property's [inMin,inMax] onto the target property's
 * [outMin,outMax]; the result is blended onto the target by `mix`. Local space, MVP.
 */
/** Properties a transform constraint can read/write (adds shear over SliderProperty). */
export type TransformProp = 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY'

export interface TransformMapping {
  from: TransformProp // source bone property that drives this row
  to: TransformProp // target bone property it writes
  inMin: number
  inMax: number
  outMin: number
  outMax: number
}

export interface TransformConstraint {
  id: string
  name: string
  sourceId: string // driver bone
  targetId: string // constrained bone
  mix: number // 0..1 blend onto the target
  mappings: TransformMapping[]
  sourceLocal?: boolean // read source in local (default true) or world space
  targetLocal?: boolean // write target in local (default true) or world space
  additive?: boolean // add the mapped value onto the target instead of blending toward it
  clamp?: boolean // clamp each mapped value to its [outMin,outMax] range
}

/** Keyframes of a transform constraint's `mix` over a main animation's timeline. */
export interface TransformTrack {
  constraintId: string
  keys: { time: number; mix: number; easing: Easing; bezier?: [number, number, number, number] }[]
}

/** A named snapshot of the skeleton's per-bone local transforms (a key pose). */
export interface Pose {
  id: string
  name: string
  locals: Record<string, Transform> // boneId -> local transform
}

export interface SkeletonDoc {
  /** Bundled starting point. Kept through edits so agent retries can resume the same project. */
  exampleSource?: 'cat' | 'monkey' | 'noir' | 'mesh-swap' | 'gem' | 'coin' | 'seven' | 'bell' | 'cherry' | 'blank'
  version: 1
  name: string
  bones: Bone[]
  slots: Slot[]
  images: ImageAsset[]
  animations: Animation[]
  boundingBoxes?: BoundingBox[]
  points?: PointAttachment[] // point attachments (bone-anchored markers), exported to Spine
  skins?: Skin[]
  paths?: Path[]
  pathConstraints?: PathConstraint[]
  ikConstraints?: IkConstraint[]
  sliders?: Slider[] // animation-applying constraints (manual / bone-driven / keyed)
  transformConstraints?: TransformConstraint[] // property→property bone mappings
  // order the constraint passes are applied in (default ['transform','path','ik']). Lets a rig that
  // needs e.g. IK before transform constraints reorder them, like Spine's constraint ordering.
  constraintOrder?: ('transform' | 'path' | 'ik')[]
  poses?: Pose[]
  fps?: number // playback / export frame rate (default 30)
  wind?: { strength: number; speed: number } // global wind that drives spring bones (autosway)
  controllers?: Controller[] // on-canvas joystick widgets that drive a bone's local translation
  // editor-only design guide for slot symbols: an outer CELL (total space) and an inner ART-safe
  // region (where the art should sit, leaving margin for FX that spill outside). Centred on origin,
  // square, never exported. Toggle by setting/clearing it.
  cellGuide?: { size: number; art: number }
  // Animation transition (mix) times, in seconds — how long to crossfade when switching clips.
  // Spine stores these at RUNTIME (AnimationStateData), not in the skeleton file, so they're applied
  // by the exported players and shipped as a snippet for pixi-spine. from/to are animation IDs;
  // `mixDefault` is the fallback for any pair without an explicit override.
  mixDefault?: number
  mixes?: { from: string; to: string; duration: number }[]
  theme?: string // id of the currently-applied one-click recolor theme (editor marker; see theme.ts)
}

/** An on-canvas joystick: dragging its knob sets a control bone's local x/y within ±range.
 *  Pair it with a bone-driven Slider to make it drive a whole animation/pose. */
export interface Controller {
  id: string
  boneId: string
  cx: number // pad centre, world coords
  cy: number
  radius: number // pad radius, world units (full knob deflection)
  range: number // bone-local units at full deflection
  mode?: 'xy' | 'x' | 'y' // 2-D joystick (default) or a 1-D horizontal / vertical slider
}
