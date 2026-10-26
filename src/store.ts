import { create } from 'zustand'
import { usableEditorDocument, type ImageEditorDocument } from './imageEditorDocument'
import type {
  Animation,
  AnimEvent,
  AttachmentTrack,
  Bone,
  BoneTrack,
  Easing,
  IkConstraint,
  IkTrack,
  ImageAsset,
  Keyframe,
  Mesh,
  SkeletonDoc,
  Slider,
  Slot,
  Transform,
  TransformConstraint,
  TransformMapping,
} from './types'
import { IDENTITY_TRANSFORM } from './types'
import { loadCatDoc, loadMonkeyDoc, loadNoirDoc, buildMeshSwapDemo } from './example'
import { buildSlotSymbolDoc, buildBlankSymbol } from './symbol'
import { applyFx, applyFxRecipe, type FxRecipeId, clearFx as clearFxDoc, removeFx as removeFxDoc, type FxId, type FxOptions } from './fx'
import { applyThemeToDoc, clearThemeFromDoc } from './theme'
import { computeWorldMatrices, constrainedLocals, deformTrackKey, meshForImage, orderedSlots, poseWorld, resolveDeform, resolveLocals } from './engine/pose'
import { invalidateImage } from './engine/imageCache'
import { saveProject, loadProject } from './persistence'
import { applyToPoint, decompose, invert, multiply, transformToMatrix } from './math'
import { makeGridMesh, makePolygonMesh } from './engine/mesh'
import { computeAutoWeights } from './engine/skin'
import { traceMeshFromImage } from './engine/trace'
import { animationFromPoses, capturePose as snapshotPose } from './poser'
import { applyFix, findProblems, type Fix } from './engine/problems'
import { inferParents } from './autorig'
import { assembleHumanoid } from './assemble'
import { clearSaveTarget, repairDocGraph } from './io'
import type { SceneRigSpec } from './airig'

const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  Math.random().toString(36).slice(2, 10)

// bumped whenever a document is LOADED (new/open/example/tab-switch) — the Viewport watches it and
// auto-frames the skeleton, so projects never open with the character cropped off-screen.
let fitSeq = 0

/** The left↔right mirror partner of a bone name (suffix L/R or "Left"/"Right" word). */
function mirrorPartnerName(n: string): string | null {
  if (n.endsWith('L')) return n.slice(0, -1) + 'R'
  if (n.endsWith('R')) return n.slice(0, -1) + 'L'
  const m = n.match(/left|right/i)
  if (!m) return null
  const isLeft = m[0].toLowerCase() === 'left'
  const cap = m[0][0] === m[0][0].toUpperCase()
  return n.replace(/left|right/i, isLeft ? (cap ? 'Right' : 'right') : cap ? 'Left' : 'left')
}

export type Mode = 'setup' | 'animate'
export type Tool = 'select' | 'bone' | 'origin' | 'ik' | 'mesh' | 'bbox' | 'path' | 'clip' | 'point'
export type ToastKind = 'info' | 'warn' | 'error'
/** A transient notification banner (e.g. an autosave failure). `sticky` ones stay until dismissed. */
export interface Toast {
  id: string
  message: string
  kind: ToastKind
  sticky?: boolean
  /** an optional button on the banner (e.g. "Save a copy"); clicking it also dismisses the banner */
  action?: { label: string; run: () => void }
}
/** Bone transform channels the graph (curve) editor can plot. */
export type GraphChannel = 'rotation' | 'x' | 'y' | 'scaleX' | 'scaleY'

interface ViewState {
  panX: number
  panY: number
  zoom: number
}

interface EditorState {
  doc: SkeletonDoc

  // selection
  selectedBoneId: string | null
  selectedSlotId: string | null
  selectedSlotIds: string[] // multi-selection for batch mesh/weight ops
  selectedBoneIds: string[] // multi-selection of bones in the hierarchy (batch hide/lock/delete)
  selectedBBoxId: string | null
  selectedPathId: string | null

  // editing context
  mode: Mode
  tool: Tool
  // which axes the select-tool move/scale gizmo aligns to: screen (world) or the bone's own (local)
  gizmoSpace: 'world' | 'local'
  activeAnimationId: string | null

  // playback
  playhead: number
  playing: boolean

  // when true (and in animate mode), posing a bone auto-creates a keyframe
  recording: boolean
  // bumped when a document loads — the Viewport auto-frames the skeleton when this changes
  fitNonce: number
  // bones that always auto-key when posed in animate mode, even with global REC off
  autoKeyBones: string[]
  toggleBoneAutoKey: (id: string) => void
  // show faint ghosts of the pose just before/after the playhead
  onionSkin: boolean

  // the currently selected keyframe (for easing / copy / paste)
  selectedKey: { boneId: string; time: number } | null
  clipboardKey: { value: Transform; easing: import('./types').Easing } | null
  // "last chosen" curve — newly created keyframes default to this easing (and bezier, if custom)
  defaultEasing: import('./types').Easing
  defaultBezier: [number, number, number, number] | undefined
  setDefaultEasing: (easing: import('./types').Easing) => void
  // graph (curve) editor: plot the selected bone's channel values over time
  // shared horizontal time window for the ruler / dope sheet / graph (fractions 0..1 of the clip)
  tlZoom: { start: number; end: number }
  setTlZoom: (z: { start: number; end: number }) => void
  graphChannels: Record<GraphChannel, boolean>
  graphUnify: boolean // one shared value axis instead of per-channel auto-fit
  graphAligned: boolean // dragging one bezier handle mirrors the other (symmetric easing)
  graphClipboard: import('./types').Keyframe[] // copied keys (times relative to the earliest)
  toggleGraphChannel: (c: GraphChannel) => void
  setGraphUnify: (b: boolean) => void
  setGraphAligned: (b: boolean) => void
  copyKeys: (boneId: string, times: number[]) => void
  pasteKeys: (boneId: string, atTime: number) => void
  scaleKeyframes: (boneId: string, baseKeys: import('./types').Keyframe[], selTimes: number[], pivot: number, factor: number, snapFps?: number) => void
  flattenKeyframes: (boneId: string, times: number[], channels: GraphChannel[]) => void // level the selected keys to their per-channel average
  matchLoopEnds: (boneId: string) => void // copy the first key's value to the last (seamless loop)
  setKeyframeChannel: (boneId: string, time: number, channel: GraphChannel, value: number) => void
  moveKeyframeAndSet: (boneId: string, fromTime: number, toTime: number, channel: GraphChannel, value: number) => void
  // graph editor — group ops (box-select): shift several keys in time (from a drag-start snapshot), delete several
  shiftKeyframes: (boneId: string, baseKeys: import('./types').Keyframe[], selTimes: number[], dTime: number) => void
  deleteKeyframes: (boneId: string, times: number[]) => void

  // sprite-sheet slicer modal (data URL of the sheet being sliced, or null)
  slicerSrc: string | null

  // export modal visibility
  exportOpen: boolean
  // save dialog visibility
  saveOpen: boolean
  setSaveOpen: (v: boolean) => void
  /** the file on disk this project saves to with Ctrl+S (null = none yet); see backup.ts */
  fileLink: { name: string; savedAt: number } | null
  /** edits since the project was last written to a file (or since it was opened) */
  fileDirty: boolean
  /** whether the browser promised not to clear this site's storage (null = unknown / unsupported) */
  storagePersisted: boolean | null
  /** Motion presets dialog */
  presetsOpen: boolean
  setPresetsOpen: (v: boolean) => void
  /** "Send to Sprite Puppeteer" dialog */
  puppeteerOpen: boolean
  /** where the sprite-sheet dialog sends the clips: Sprite Puppeteer or PixelForge */
  puppeteerTarget: 'puppeteer' | 'pixelforge'
  setPuppeteerOpen: (v: boolean, target?: 'puppeteer' | 'pixelforge') => void
  // images manager (browse/edit all image assets)
  imagesOpen: boolean
  setImagesOpen: (v: boolean) => void
  // image editor session (null = closed). `imageId` edits a doc asset; `onApply` edits
  // an arbitrary src (e.g. a sheet before slicing) and receives the result.
  editorSession: {
    src: string
    name: string
    imageId?: string
    projectId?: string
    editorDocument?: ImageEditorDocument
    onApply?: (src: string, width: number, height: number) => void
  } | null
  // whether the full-screen editor is the front view (false = minimised to Studio, session kept)
  editorView: boolean
  setEditorView: (v: boolean) => void
  openImageEditor: (imageId: string) => void
  openImageEditorSrc: (src: string, onApply: (src: string, w: number, h: number) => void, name?: string) => void
  closeImageEditor: () => void
  /** Replace an image asset's pixels (after editing) and refresh the render. */
  updateImageAsset: (id: string, src: string, width: number, height: number, editorDocument?: ImageEditorDocument) => void
  // projects library modal visibility
  projectsOpen: boolean
  setProjectsOpen: (v: boolean) => void
  welcomeOpen: boolean
  setWelcomeOpen: (v: boolean) => void
  quickStartOpen: boolean
  setQuickStartOpen: (v: boolean) => void
  // AI animation modal visibility
  aiOpen: boolean
  setAiOpen: (v: boolean) => void
  // AI rig modal visibility
  aiRigOpen: boolean
  setAiRigOpen: (v: boolean) => void
  // "Use with your AI" modal (agent API / llms.txt onboarding)
  useWithAiOpen: boolean
  setUseWithAiOpen: (v: boolean) => void
  // Transient toast notifications (save failures, etc.) — surfaced bottom-right, auto-dismiss
  toasts: Toast[]
  pushToast: (message: string, kind?: ToastKind, opts?: { id?: string; sticky?: boolean; action?: Toast['action'] }) => void
  dismissToast: (id: string) => void
  // Help / documentation modal visibility
  helpOpen: boolean
  setHelpOpen: (v: boolean) => void
  // Feedback form: a one-shot request (consumed by the SupportMenu) to open the bug/suggestion form
  feedbackOpen: boolean
  feedbackKind: 'suggestion' | 'bug'
  openFeedback: (kind?: 'suggestion' | 'bug') => void
  setFeedbackOpen: (v: boolean) => void
  // Poser modal visibility
  poserOpen: boolean
  setPoserOpen: (v: boolean) => void
  /** Save the current arrangement (mode-aware) as a named pose. */
  capturePose: (name: string) => void
  /** Load a saved pose into the setup pose so it can be viewed/tweaked/re-captured. */
  applyPose: (id: string) => void
  deletePose: (id: string) => void
  renamePose: (id: string, name: string) => void
  /** Build an animation that visits the given poses in order, and make it active. */
  buildPosesAnimation: (poseIds: string[], duration: number, loop: boolean) => void
  /** Add a fully-built animation and make it active. */
  importAnimation: (anim: Animation) => void
  // how to import PSD/image layers: parts only (slots on root), a bone per layer (flat),
  // or a bone per layer auto-parented into a hierarchy by name
  psdImportMode: 'parts' | 'bones' | 'rig'
  setPsdImportMode: (v: 'parts' | 'bones' | 'rig') => void
  /** Add each PSD/image layer to the scene. `mode` overrides the `psdImportMode` setting.
   *  `source` tags the images with their PSD filename; re-importing the same PSD then
   *  refreshes matching layers' artwork in place (and only adds genuinely new layers). */
  importLayers: (
    parts: {
      width: number
      height: number
      layers: { name: string; src: string; width: number; height: number; x: number; y: number }[]
    },
    mode?: 'parts' | 'bones' | 'rig',
    source?: string,
  ) => void
  /** Arrange named parts into a standing humanoid rig (added to the scene). */
  assembleParts: (parts: { name: string; src: string; width: number; height: number }[]) => void
  /** Replace the skeleton with an AI-built one and attach each existing part to a bone. */
  applySceneRig: (spec: SceneRigSpec, bounds: { x: number; y: number; w: number; h: number }) => void

  // active skin (null = the base/default attachments)
  activeSkinId: string | null

  // current saved-project identity (for autosave + the library)
  projectId: string
  projectName: string

  // undo/redo availability (maintained by the history module)
  canUndo: boolean
  canRedo: boolean

  // per-effector IK bend direction (true = flipped elbow/knee side)
  bendFlip: Record<string, boolean>
  // per-effector IK pole target in world space (overrides bendFlip when set)
  poleTargets: Record<string, { x: number; y: number }>
  setPoleTarget: (boneId: string, x: number, y: number) => void
  // persistent IK targets (the chain reaches them every frame)
  addIkConstraint: (boneId: string) => void
  deleteIkConstraint: (id: string) => void
  setIkTarget: (id: string, x: number, y: number) => void
  toggleIkFlip: (id: string) => void
  toggleIkStretch: (id: string) => void // stretchy IK: elongate the chain to reach a far target
  toggleIkVolume: (id: string) => void // volume-preserving scaleY while stretched (squash & stretch)
  setIkMix: (id: string, mix: number) => void // IK influence 0..1 (setup, or keyed when recording)
  setIkSoftness: (id: string, softness: number) => void // soft-reach world units near full extension
  keyIkMix: (id: string) => void // key the constraint's current mix at the playhead
  deleteIkMixKey: (id: string, time: number) => void
  deleteIkKey: (id: string, time: number) => void
  // sliders (apply a frame of another animation as a constraint)
  slidersOpen: boolean
  setSlidersOpen: (v: boolean) => void
  addSlider: () => void
  deleteSlider: (id: string) => void
  updateSlider: (id: string, patch: Partial<Slider>) => void
  keySliderFrame: (id: string) => void // key the slider's current frame at the playhead
  deleteSliderKey: (id: string, time: number) => void
  // transform constraints (map a source bone's properties onto a target bone's)
  transformOpen: boolean
  setTransformOpen: (v: boolean) => void
  addTransformConstraint: () => void
  deleteTransformConstraint: (id: string) => void
  updateTransformConstraint: (id: string, patch: Partial<TransformConstraint>) => void
  addTransformMapping: (id: string) => void
  updateTransformMapping: (id: string, index: number, patch: Partial<TransformMapping>) => void
  deleteTransformMapping: (id: string, index: number) => void
  keyTransformMix: (id: string) => void
  deleteTransformMixKey: (id: string, time: number) => void
  // problems panel (project validation + one-click fixes)
  problemsOpen: boolean
  setProblemsOpen: (v: boolean) => void
  applyProblemFix: (fix: Fix) => void
  fixAllSafeProblems: () => void
  /** Playback / export frame rate for the project. */
  setFps: (fps: number) => void
  // pose clipboard + pose ops (copy/paste the whole skeleton pose; mirror L↔R)
  clipboardPose: Record<string, Transform> | null
  copyPose: () => void
  pastePose: () => void
  mirrorPose: () => void
  /** Bake the active animation's IK into plain FK bone keyframes (and turn IK off for it). */
  bakeIkToFk: () => void
  /** Turn the rig's IK targets on/off for the active animation. */
  setAnimIkEnabled: (enabled: boolean) => void
  /** Turn an authored first half [0, dur/2] into a full mirrored, looping cycle. */
  makeWalkCycle: () => void

  // in-progress custom mesh trace: outline points in the slot's image-local space
  meshTrace: { slotId: string; points: { x: number; y: number }[] } | null

  view: ViewState

  // ---- selection / view / mode ----
  selectBone: (id: string | null) => void
  selectSlot: (id: string | null) => void
  /** Add/remove a slot from the multi-selection (Ctrl-click). */
  toggleSlotSelection: (id: string) => void
  toggleBoneSelection: (id: string) => void
  /** Replace the slot multi-selection wholesale (viewport marquee / Shift-click). */
  setSlotSelection: (ids: string[]) => void
  clearMultiSelect: () => void
  /** Group move/rotate/scale (viewport, setup mode): absolute new values for bone setup
   * transforms + slot offsets, applied in ONE set() so history keeps it a single undo step.
   * x/y are always written; rotation/scaleX/scaleY only when present. */
  moveParts: (
    bones: { id: string; x: number; y: number; rotation?: number; scaleX?: number; scaleY?: number }[],
    slots: { id: string; x: number; y: number; rotation?: number; scaleX?: number; scaleY?: number }[],
  ) => void
  /** Batch-nudge parts' offsets: Δx/Δy (bone-local px), Δrotation (°), ×scale factor. */
  nudgeSlots: (ids: string[], d: { dx?: number; dy?: number; drot?: number; dscale?: number }) => void
  // batch ops over the combined hierarchy multi-selection (bones + slots)
  batchSetHidden: (hidden: boolean) => void
  batchSetLocked: (locked: boolean) => void
  batchDeleteSelection: () => void
  selectBBox: (id: string | null) => void

  // ---- bounding boxes ----
  addBoundingBox: (boneId: string) => void
  deleteBBox: (id: string) => void
  setBBoxPoint: (id: string, index: number, x: number, y: number) => void
  /** Rename and/or replace a bounding box's polygon wholesale — agent API bulk setter. */
  patchBBox: (id: string, patch: { name?: string; points?: { x: number; y: number }[] }) => void
  addBBoxPoint: (id: string) => void
  insertBBoxPoint: (id: string, afterIndex: number, x: number, y: number) => void
  deleteBBoxPoint: (id: string, index: number) => void

  // ---- point attachments ----
  selectedPointId: string | null
  selectPoint: (id: string | null) => void
  addPoint: (boneId: string, x: number, y: number) => void
  deletePoint: (id: string) => void
  setPointPos: (id: string, x: number, y: number) => void
  setPointRotation: (id: string, rotation: number) => void
  renamePoint: (id: string, name: string) => void
  setMode: (m: Mode) => void
  setTool: (t: Tool) => void
  setGizmoSpace: (g: 'world' | 'local') => void
  setView: (v: Partial<ViewState>) => void

  // ---- bones ----
  addBone: (parentId: string | null, setup?: Partial<Transform>, length?: number) => string
  /** Split a bone into two segments at fraction `t` of its length — inserts a joint mid-bone.
   *  Children beyond the split point ride the new second segment. Returns the new bone's id. */
  splitBone: (id: string, t?: number) => string | null
  /** Reposition a bone by its WORLD start/end points (setup pose). Children keep their world
   *  placement unless keepChildren is false. */
  setBoneEndpoints: (id: string, opts: { start?: { x: number; y: number }; end?: { x: number; y: number }; keepChildren?: boolean }) => void
  /** Move a bone under a new parent, preserving its world placement. */
  reparentBone: (id: string, newParentId: string) => void
  updateBoneSetup: (id: string, patch: Partial<Transform>) => void
  setBoneLength: (id: string, length: number) => void
  /** Enable/disable/tune a bone's spring (autosway). Pass null to remove it. */
  setBoneSpring: (id: string, spring: import('./types').SpringConfig | null) => void
  /** Toggle whether a bone inherits its parent's rotation / scale (Spine-style). */
  setBoneInherit: (id: string, partial: { inheritRotation?: boolean; inheritScale?: boolean }) => void
  /** Set the global wind that drives spring bones. */
  setWind: (wind: Partial<{ strength: number; speed: number }>) => void
  /** Set or clear (null) the slot-symbol cell guide — outer cell size + inner art-safe size. */
  setCellGuide: (g: { size: number; art: number } | null) => void
  /** Default crossfade (mix) time in seconds between any two clips that lack an explicit override. */
  setMixDefault: (seconds: number) => void
  /** Set/clear a per-pair crossfade time (seconds) for from→to animation ids; <=0 removes it. */
  setMix: (fromId: string, toId: string, seconds: number) => void
  /** Remove a per-pair crossfade override. */
  removeMix: (fromId: string, toId: string) => void
  /** On-canvas joystick controllers that drive a bone's local translation. */
  addController: (boneId: string) => void
  deleteController: (id: string) => void
  updateController: (id: string, partial: Partial<import('./types').Controller>) => void
  renameBone: (id: string, name: string) => void
  renameSlot: (id: string, name: string) => void
  deleteBone: (id: string) => void
  /** Re-parent a bone (drag in the hierarchy), keeping its world position fixed. */
  setBoneParent: (id: string, newParentId: string) => void
  /** Move a bone's pivot to a world point, keeping its children visually fixed. */
  moveBoneOrigin: (id: string, worldX: number, worldY: number) => void

  // ---- images & slots ----
  addImage: (asset: ImageAsset) => void
  /** Copy an asset under a unique "name copy" name (work on a copy, keep the original). */
  duplicateImage: (id: string) => void
  /** Remove an image asset from the library; detaches it from any slot/skin using it. */
  deleteImage: (id: string) => void
  addSlot: (boneId: string, imageId: string | null, name?: string) => string
  /** Re-attach a part to a different bone, keeping its on-screen position. */
  setSlotBone: (slotId: string, newBoneId: string) => void
  /** Re-attach several parts to a bone at once (batch drag), each keeping its position. */
  setSlotsBone: (slotIds: string[], newBoneId: string) => void
  /** One-click rig: create a bone at the part's centre (child of its current bone) and attach it. */
  addBoneForSlot: (slotId: string) => string
  updateSlotOffset: (id: string, patch: Partial<Transform>) => void
  setSlotImage: (id: string, imageId: string | null) => void
  /** Key a slot's image (attachment swap) at the playhead in the active animation.
   * `fade` (seconds) crossfades the swap in from the previous image. */
  keyAttachment: (slotId: string, imageId: string | null, fade?: number) => void
  deleteAttachmentKey: (slotId: string, time: number) => void
  /** Set a slot's static RGBA tint (null = clear to white/opaque). */
  setSlotColor: (slotId: string, color: import('./types').SlotColor | null) => void
  /** Key a slot's RGBA tint at the playhead in the active animation. */
  keyColor: (slotId: string, color: import('./types').SlotColor) => void
  deleteColorKey: (slotId: string, time: number) => void
  /** Change the easing of the colour key at `time` (step = hold until the next key — blinks). */
  setColorKeyEasing: (slotId: string, time: number, easing: import('./types').Easing) => void
  /** Remove the slot's ENTIRE tint + dark-tint track from the active animation — the rescue
   * hatch for stray colour keys (e.g. an agent's failed keying attempts leaving alpha-0 keys). */
  clearColorTrack: (slotId: string) => void
  /** Set/clear a slot's dark "tint black" colour (cleared when black). */
  setSlotDarkColor: (slotId: string, color: import('./types').SlotColor | null) => void
  keyDarkColor: (slotId: string, color: import('./types').SlotColor) => void
  deleteDarkColorKey: (slotId: string, time: number) => void
  /** Set a slot's blend mode (additive = glows / light effects). */
  setSlotBlend: (slotId: string, blend: 'normal' | 'additive' | 'multiply' | 'screen') => void
  reorderSlot: (id: string, dir: -1 | 1) => void // animate: keys draw order at playhead; setup: swaps slot.order
  keyDrawOrder: () => void // snapshot current resolved draw order into a key at the playhead
  deleteDrawOrderKey: (time: number) => void
  // clipping (a slot becomes a polygon mask over the slots drawn after it)
  addClip: (slotId: string) => void
  removeClip: (slotId: string) => void
  setClipPoint: (slotId: string, index: number, x: number, y: number) => void
  /** Replace a slot's whole clip polygon (creates the clip if missing) — agent API bulk setter. */
  setClipShape: (slotId: string, points: { x: number; y: number }[]) => void
  addClipPoint: (slotId: string) => void
  insertClipPoint: (slotId: string, afterIndex: number, x: number, y: number) => void
  deleteClipPoint: (slotId: string, index: number) => void
  setClipInverse: (slotId: string, inverse: boolean) => void
  setClipEndSlot: (slotId: string, endSlotId: string | null) => void
  deleteSlot: (id: string) => void
  // editor visibility/locking (per part + per bone)
  toggleSlotHidden: (id: string) => void
  toggleSlotLocked: (id: string) => void
  toggleBoneLocked: (id: string) => void

  // ---- meshes (free-form deformation) ----
  addMesh: (slotId: string, cols?: number, rows?: number) => void
  removeMesh: (slotId: string) => void
  // per-attachment meshes: which of the selected slot's images the mesh editor targets (null = setup)
  editAttachmentId: string | null
  setEditAttachment: (imageId: string | null) => void
  addAttachmentMesh: (slotId: string, imageId: string, cols?: number, rows?: number) => void
  removeAttachmentMesh: (slotId: string, imageId: string) => void
  // multi-track preview: overlay animations layered on top of the active clip while editing
  previewLayers: { animId: string; alpha: number }[]
  addPreviewLayer: (animId: string) => void
  removePreviewLayer: (animId: string) => void
  setPreviewLayerAlpha: (animId: string, alpha: number) => void
  clearPreviewLayers: () => void
  // reorder the constraint passes (transform / path / IK)
  moveConstraintGroup: (group: 'transform' | 'path' | 'ik', dir: -1 | 1) => void
  /** Make a slot a linked mesh sharing another slot's geometry/weights (keeps its own image). */
  linkMesh: (slotId: string, sourceSlotId: string) => void
  unlinkMesh: (slotId: string) => void
  /** Remove the mesh from every slot, making all parts rigid (clean FK posing). */
  clearAllMeshes: () => void
  setMeshVertex: (slotId: string, index: number, x: number, y: number) => void
  /** Route a mesh-vertex edit to the setup mesh or an animated deform keyframe. */
  applyMeshEdit: (slotId: string, index: number, x: number, y: number) => void
  /** Move several mesh vertices at once (box-select / soft drag), keyed once in Animate mode. */
  applyMeshEditsMany: (slotId: string, edits: { index: number; x: number; y: number }[]) => void
  // multi-vertex selection + soft (proportional) editing for the Mesh tool
  meshSel: { slotId: string; indices: number[] } | null
  selectMeshVerts: (slotId: string, indices: number[]) => void
  clearMeshSel: () => void
  meshSoftRadius: number // 0 = off; >0 = proportional falloff radius (image-local px)
  setMeshSoftRadius: (v: number) => void
  traceDetail: number // 0..100 — auto-mesh vertex density
  traceUniform: number // 0..100 — auto-mesh vertex spacing uniformity
  setTraceDetail: (v: number) => void
  setTraceUniform: (v: number) => void
  deleteDeformKey: (slotId: string, time: number) => void
  /** Auto-weight a slot's mesh to nearby bones (skinning). */
  bindMeshWeights: (slotId: string, maxInfluences?: number) => void
  clearMeshWeights: (slotId: string) => void
  /** One-click jiggle: create a spring bone at the selected mesh vertices' centroid and weight them
   *  to it, so that region jiggles from the body's motion (secondary motion). Returns the bone id. */
  jiggleMeshSelection: (slotId: string, indices: number[]) => string | null
  // ---- batch mesh ops over many slots (multi-mesh workflow) ----
  /** Auto-trace meshes from the alpha outline for each slot (async — decodes images). */
  autoTraceMeshes: (slotIds: string[], opts: { detail?: number; uniform?: number; threshold?: number; guides?: { x: number; y: number }[][] }) => Promise<void>
  bindMeshWeightsMany: (slotIds: string[], maxInfluences?: number) => void
  smoothAllWeightsMany: (slotIds: string[], iterations?: number) => void
  pruneMeshWeightsMany: (slotIds: string[], threshold?: number) => void
  weldMeshesMany: (slotIds: string[], eps?: number) => void
  clearMeshesMany: (slotIds: string[]) => void
  clearWeightsMany: (slotIds: string[]) => void
  /** Bone currently being weight-painted onto the selected mesh. */
  paintBoneId: string | null
  setPaintBone: (id: string | null) => void
  // weight brush settings
  paintRadius: number // brush radius in screen px
  paintStrength: number // 0..1 amount applied per stroke step
  paintErase: boolean // subtract instead of add
  paintMode: 'paint' | 'smooth' // paint a bone's weight, or smooth/blur the blend
  setPaintRadius: (v: number) => void
  setPaintStrength: (v: number) => void
  setPaintErase: (v: boolean) => void
  setPaintMode: (v: 'paint' | 'smooth') => void
  /** Blur each given vertex's weights toward its mesh-neighbors' average. */
  smoothWeights: (slotId: string, edits: { index: number; amount: number }[]) => void
  /** Add `delta` to a vertex's weight for a bone, renormalizing the rest. */
  paintWeight: (slotId: string, vertexIndex: number, boneId: string, delta: number) => void
  /** Brush-paint many vertices in one pass (computes bind transforms once). */
  paintWeightsBatch: (
    slotId: string,
    boneId: string,
    edits: { index: number; delta: number }[],
  ) => void
  startMeshTrace: (slotId: string) => void
  addTracePoint: (x: number, y: number) => void
  setTracePoint: (index: number, x: number, y: number) => void
  deleteTracePoint: (index: number) => void
  finishMeshTrace: () => void
  cancelMeshTrace: () => void
  // topology guide strokes (centred image-local space) the auto-mesh follows
  meshGuides: { slotId: string; strokes: { x: number; y: number }[][] } | null
  startMeshGuides: (slotId: string) => void
  addGuideStroke: (points: { x: number; y: number }[]) => void
  clearGuides: () => void
  cancelGuides: () => void
  /** Auto-mesh the guided slot, feeding the drawn strokes to the tracer. */
  applyGuides: (opts: { detail?: number; uniform?: number }) => Promise<void>

  // ---- animations ----
  createAnimation: (name?: string) => string
  duplicateAnimation: (id: string) => void
  deleteAnimation: (id: string) => void
  moveAnimation: (id: string, dir: -1 | 1) => void
  /** Per-clip root travel: a total X/Y offset applied linearly to the root over the clip. */
  setRootMotion: (x: number, y: number) => void
  // named events on the active animation (footstep, sfx, …)
  addEvent: (time: number, name?: string) => void
  deleteEvent: (id: string) => void
  setEventName: (id: string, name: string) => void
  setEventTime: (id: string, time: number) => void
  setEventPayload: (id: string, payload: Partial<Pick<AnimEvent, 'intValue' | 'floatValue' | 'stringValue' | 'audioName' | 'volume' | 'balance'>>) => void
  setActiveAnimation: (id: string | null) => void
  setAnimationDuration: (d: number) => void
  renameAnimation: (id: string, name: string) => void

  // ---- playback ----
  setPlayhead: (t: number) => void
  setPlaying: (p: boolean) => void
  setRecording: (r: boolean) => void

  // ---- keyframes ----
  /** Apply a transform edit, routed to setup pose or a keyframe per mode. */
  applyTransformEdit: (boneId: string, value: Transform) => void
  /** Bake the post-constraint pose at the playhead into keyframes (selected bones, else every constraint-moved bone). Returns how many bones were keyed. */
  keyConstrained: () => number
  insertKeyframe: (boneId: string, time: number) => void
  deleteKeyframe: (boneId: string, time: number) => void
  moveKeyframe: (boneId: string, fromTime: number, toTime: number) => void
  selectKey: (boneId: string, time: number) => void
  setKeyEasing: (boneId: string, time: number, easing: import('./types').Easing) => void
  setKeyBezier: (boneId: string, time: number, bezier: [number, number, number, number]) => void
  copyKey: () => void
  pasteKey: () => void
  setOnionSkin: (v: boolean) => void
  toggleBendFlip: (boneId: string) => void

  // ---- document ----
  loadDoc: (doc: SkeletonDoc) => void
  newDoc: () => void
  loadExample: () => Promise<boolean>
  loadMonkeyExample: () => Promise<boolean>
  loadNoirExample: () => Promise<boolean>
  loadMeshSwapExample: () => void
  loadIdleTemplate: () => void
  loadSlotSymbol: (kind?: string) => void
  /** A blank symbol at a standard square cell size — a placeholder to drop your own art into. */
  loadBlankSymbol: (size?: number) => void
  /** Apply an FX pack (glow / rays / sparkle / shockwave / shine / flash / pop / anticipation). */
  addFx: (id: FxId, opts?: FxOptions) => void
  addFxRecipe: (id: FxRecipeId, tint?: FxOptions['tint']) => void
  /** Remove a single FX pack's elements (per-effect ✕). */
  removeFx: (id: FxId) => void
  /** Apply a one-click recolor theme to the symbol's art + FX tints (async — recolours images). */
  applyTheme: (themeId: string) => Promise<void>
  /** Remove the recolor theme, restoring original art and white FX tints. */
  clearTheme: () => void
  /** Strip every FX-added bone/slot/image/keyframe from the current doc. */
  clearFx: () => void
  setProjectName: (name: string) => void
  /** Load a saved project (doc + identity) without minting a new id. */
  restoreProject: (id: string, name: string, doc: SkeletonDoc) => void
  // ---- project tabs (multiple projects open at once) ----
  openTabs: { id: string; name: string }[]
  setOpenTabs: (tabs: { id: string; name: string }[]) => void
  /** Open a fresh blank project in a new tab (then the Welcome lets you fill it). */
  newTab: () => void
  /** Save the current project, then switch to (and load) another open tab. */
  switchTab: (id: string) => Promise<void>
  /** Close a tab; if it's the active one, switch to a neighbour (or open Welcome if none left). */
  closeTab: (id: string) => Promise<void>
  /** Commit the active project, then close other tabs without deleting saved projects. */
  closeOtherTabs: () => Promise<boolean>

  // ---- sprite sheet slicer ----
  openSlicer: (src: string) => void
  closeSlicer: () => void

  // ---- export ----
  setExportOpen: (v: boolean) => void

  // ---- skins ----
  createSkin: (name?: string) => void
  deleteSkin: (id: string) => void
  setActiveSkin: (id: string | null) => void
  renameSkin: (id: string, name: string) => void

  // ---- paths & path constraints ----
  selectPath: (id: string | null) => void
  addPath: (boneId: string) => void
  setPathPoint: (id: string, index: number, x: number, y: number) => void
  addPathPoint: (id: string) => void
  insertPathPoint: (id: string, afterIndex: number, x: number, y: number) => void
  deletePathPoint: (id: string, index: number) => void
  deletePath: (id: string) => void
  addPathConstraint: (boneId: string, pathId: string) => void
  deletePathConstraint: (id: string) => void
  setConstraintRotateToTangent: (id: string, v: boolean) => void
  /** Set a constraint's position (0..1), routed to setup or an animated key. */
  setConstraintPosition: (id: string, position: number) => void
  deleteConstraintKey: (constraintId: string, time: number) => void
}

const EPS = 1e-4

/** Resolve a slot's effective image, honoring the active skin's overrides. */
export function resolveImageId(
  doc: SkeletonDoc,
  activeSkinId: string | null,
  slot: Slot,
): string | null {
  if (activeSkinId) {
    const skin = doc.skins?.find((sk) => sk.id === activeSkinId)
    if (skin && Object.prototype.hasOwnProperty.call(skin.attachments, slot.id)) {
      return skin.attachments[slot.id]
    }
  }
  return slot.imageId
}

function emptyDoc(): SkeletonDoc {
  return {
    version: 1,
    name: 'Untitled',
    bones: [
      {
        id: 'root',
        name: 'root',
        parentId: null,
        length: 0,
        setup: { ...IDENTITY_TRANSFORM, x: 0, y: 0 },
      },
    ],
    slots: [],
    images: [],
    animations: [],
  }
}

const INITIAL_PROJECT_ID = uid()

export const useStore = create<EditorState>((set, get) => ({
  doc: emptyDoc(),
  selectedBoneId: 'root',
  selectedSlotId: null,
  selectedSlotIds: [],
  selectedBoneIds: [],
  selectedBBoxId: null,
  selectedPointId: null,
  selectedPathId: null,
  mode: 'setup',
  tool: 'select',
  gizmoSpace: 'world',
  activeAnimationId: null,
  playhead: 0,
  playing: false,
  recording: true,
  fitNonce: 0,
  autoKeyBones: [],
  onionSkin: false,
  selectedKey: null,
  clipboardKey: null,
  defaultEasing: 'linear',
  defaultBezier: undefined,
  setDefaultEasing: (easing) => set({ defaultEasing: easing }),
  tlZoom: { start: 0, end: 1 },
  setTlZoom: (z) => set({ tlZoom: z }),
  graphChannels: { rotation: true, x: true, y: true, scaleX: false, scaleY: false },
  graphUnify: false,
  graphAligned: false,
  graphClipboard: [],
  toggleGraphChannel: (c) => set((s) => ({ graphChannels: { ...s.graphChannels, [c]: !s.graphChannels[c] } })),
  setGraphUnify: (b) => set({ graphUnify: b }),
  setGraphAligned: (b) => set({ graphAligned: b }),
  copyKeys: (boneId, times) => {
    const s = get()
    const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
    const track = anim?.tracks[boneId]
    if (!track) return
    const pick = new Set(times.map((t) => t.toFixed(4)))
    const picked = track.keys.filter((k) => pick.has(k.time.toFixed(4))).map((k) => ({ ...k, value: { ...k.value } }))
    if (!picked.length) return
    const t0 = picked[0].time
    set({ graphClipboard: picked.map((k) => ({ ...k, time: +(k.time - t0).toFixed(4) })) }) // relative to earliest
  },
  pasteKeys: (boneId, atTime) =>
    set((s) => {
      const clip = s.graphClipboard
      if (!clip?.length) return s
      return mapActiveAnim(s, (anim) => {
        const track = anim.tracks[boneId] ?? { boneId, keys: [] }
        let keys = [...track.keys]
        for (const ck of clip) {
          const t = Math.max(0, Math.min(anim.duration, atTime + ck.time))
          keys = keys.filter((k) => Math.abs(k.time - t) > EPS) // replace any collision
          keys.push({ ...ck, time: t, value: { ...ck.value } })
        }
        keys.sort((a, b) => a.time - b.time)
        return { ...anim, tracks: { ...anim.tracks, [boneId]: { boneId, keys } } }
      })
    }),
  scaleKeyframes: (boneId, baseKeys, selTimes, pivot, factor, snapFps) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const sel = new Set(selTimes.map((t) => t.toFixed(4)))
      const snap = (t: number) => (snapFps ? Math.round(t * snapFps) / snapFps : t)
      const keys = baseKeys
        .map((k) => (sel.has(k.time.toFixed(4)) ? { ...k, time: Math.max(0, Math.min(anim.duration, snap(pivot + (k.time - pivot) * factor))) } : { ...k }))
        .sort((a, b) => a.time - b.time)
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),
  flattenKeyframes: (boneId, times, channels) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const sel = new Set(times.map((t) => t.toFixed(4)))
      const picked = track.keys.filter((k) => sel.has(k.time.toFixed(4)))
      if (picked.length < 2 || !channels.length) return anim
      const avg: Partial<Record<GraphChannel, number>> = {}
      for (const c of channels) avg[c] = picked.reduce((a, k) => a + k.value[c], 0) / picked.length
      const keys = track.keys.map((k) => (sel.has(k.time.toFixed(4)) ? { ...k, value: { ...k.value, ...avg } } : k))
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),
  matchLoopEnds: (boneId) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track || track.keys.length < 2) return anim
      const first = track.keys[0]
      const keys = track.keys.map((k, i) => (i === track.keys.length - 1 ? { ...k, value: { ...first.value } } : k))
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),
  clipboardPose: null,
  slicerSrc: null,
  exportOpen: false,
  saveOpen: false,
  fileLink: null,
  fileDirty: false,
  storagePersisted: null,
  presetsOpen: false,
  puppeteerOpen: false,
  puppeteerTarget: 'puppeteer',
  imagesOpen: false,
  slidersOpen: false,
  transformOpen: false,
  problemsOpen: false,
  editorSession: null,
  editorView: false,
  projectsOpen: false,
  welcomeOpen: false,
  quickStartOpen: false,
  aiOpen: false,
  aiRigOpen: false,
  useWithAiOpen: false,
  toasts: [],
  helpOpen: false,
  feedbackOpen: false,
  feedbackKind: 'suggestion',
  poserOpen: false,
  activeSkinId: null,
  projectId: INITIAL_PROJECT_ID,
  projectName: 'Untitled',
  openTabs: [{ id: INITIAL_PROJECT_ID, name: 'Untitled' }],
  canUndo: false,
  canRedo: false,
  bendFlip: {},
  poleTargets: {},
  paintBoneId: null,
  paintRadius: 36,
  paintStrength: 0.5,
  paintErase: false,
  paintMode: 'paint',
  psdImportMode: 'rig',
  meshTrace: null,
  meshGuides: null,
  meshSel: null,
  editAttachmentId: null,
  previewLayers: [],
  meshSoftRadius: 0,
  traceDetail: 60,
  traceUniform: 40,
  view: { panX: 0, panY: 0, zoom: 1 },

  selectBone: (id) => set({ selectedBoneId: id, selectedSlotId: null, selectedSlotIds: [], selectedBoneIds: [], selectedBBoxId: null, selectedPointId: null }),
  selectSlot: (id) => set({ selectedSlotId: id, selectedSlotIds: id ? [id] : [], selectedBoneIds: [], editAttachmentId: null, meshSel: null }),
  toggleSlotSelection: (id) =>
    set((s) => {
      const has = s.selectedSlotIds.includes(id)
      const ids = has ? s.selectedSlotIds.filter((x) => x !== id) : [...s.selectedSlotIds, id]
      return { selectedSlotIds: ids, selectedSlotId: has ? (ids[ids.length - 1] ?? null) : id }
    }),
  toggleBoneSelection: (id) =>
    set((s) => {
      const has = s.selectedBoneIds.includes(id)
      const ids = has ? s.selectedBoneIds.filter((x) => x !== id) : [...s.selectedBoneIds, id]
      return { selectedBoneIds: ids, selectedBoneId: has ? (ids[ids.length - 1] ?? s.selectedBoneId) : id }
    }),
  setSlotSelection: (ids) =>
    set((s) => ({
      selectedSlotIds: ids,
      selectedSlotId: ids.length ? ids[ids.length - 1] : null,
      // the bone selection follows the last-picked part, like a normal part click
      ...(ids.length
        ? { selectedBoneId: s.doc.slots.find((sl) => sl.id === ids[ids.length - 1])?.boneId ?? s.selectedBoneId }
        : {}),
      selectedBoneIds: [],
    })),
  clearMultiSelect: () => set({ selectedSlotIds: [], selectedBoneIds: [] }),
  moveParts: (bones, slots) =>
    set((s) => {
      const bm = new Map(bones.map((b) => [b.id, b]))
      const sm = new Map(slots.map((x) => [x.id, x]))
      type MP = { x: number; y: number; rotation?: number; scaleX?: number; scaleY?: number }
      const patch = (t: Transform, m: MP): Transform => ({
        ...t,
        x: m.x,
        y: m.y,
        ...(m.rotation !== undefined ? { rotation: m.rotation } : {}),
        ...(m.scaleX !== undefined ? { scaleX: m.scaleX } : {}),
        ...(m.scaleY !== undefined ? { scaleY: m.scaleY } : {}),
      })
      return {
        doc: {
          ...s.doc,
          ...(bones.length
            ? { bones: s.doc.bones.map((b) => { const m = bm.get(b.id); return m ? { ...b, setup: patch(b.setup, m) } : b }) }
            : {}),
          ...(slots.length
            ? { slots: s.doc.slots.map((sl) => { const m = sm.get(sl.id); return m ? { ...sl, offset: patch(sl.offset, m) } : sl }) }
            : {}),
        },
      }
    }),
  nudgeSlots: (ids, d) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) =>
          ids.includes(sl.id)
            ? {
                ...sl,
                offset: {
                  ...sl.offset,
                  x: sl.offset.x + (d.dx ?? 0),
                  y: sl.offset.y + (d.dy ?? 0),
                  rotation: sl.offset.rotation + (d.drot ?? 0),
                  scaleX: sl.offset.scaleX * (d.dscale ?? 1),
                  scaleY: sl.offset.scaleY * (d.dscale ?? 1),
                },
              }
            : sl,
        ),
      },
    })),
  batchSetHidden: (hidden) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) => (s.selectedSlotIds.includes(sl.id) ? { ...sl, hidden } : sl)) },
    })),
  batchSetLocked: (locked) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => (s.selectedSlotIds.includes(sl.id) ? { ...sl, locked } : sl)),
        bones: s.doc.bones.map((b) => (s.selectedBoneIds.includes(b.id) && b.id !== 'root' ? { ...b, locked } : b)),
      },
    })),
  batchDeleteSelection: () => {
    // delete bones first (cascades to descendants + their slots), then any remaining slots
    for (const id of get().selectedBoneIds) get().deleteBone(id)
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.filter((sl) => !s.selectedSlotIds.includes(sl.id)) },
      selectedSlotIds: [], selectedBoneIds: [], selectedSlotId: null,
    }))
  },
  selectBBox: (id) => set({ selectedBBoxId: id }),

  addBoundingBox: (boneId) => {
    const id = uid()
    // default hexagon in bone-local space
    const r = 60
    const points = Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2
      return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r) }
    })
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: [
          ...(s.doc.boundingBoxes ?? []),
          { id, name: `bbox${(s.doc.boundingBoxes?.length ?? 0) + 1}`, boneId, points },
        ],
      },
      selectedBBoxId: id,
      tool: 'bbox',
    }))
  },

  deleteBBox: (id) =>
    set((s) => ({
      doc: { ...s.doc, boundingBoxes: (s.doc.boundingBoxes ?? []).filter((b) => b.id !== id) },
      selectedBBoxId: null,
    })),

  setBBoxPoint: (id, index, x, y) =>
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: (s.doc.boundingBoxes ?? []).map((b) =>
          b.id === id
            ? { ...b, points: b.points.map((p, i) => (i === index ? { x, y } : p)) }
            : b,
        ),
      },
    })),

  patchBBox: (id, patch) =>
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: (s.doc.boundingBoxes ?? []).map((b) =>
          b.id === id
            ? { ...b, ...(patch.name ? { name: patch.name } : {}), ...(patch.points?.length ? { points: patch.points } : {}) }
            : b,
        ),
      },
    })),

  addBBoxPoint: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: (s.doc.boundingBoxes ?? []).map((b) => {
          if (b.id !== id || b.points.length < 2) return b
          // insert a midpoint on the longest edge
          let best = 0
          let bestLen = -1
          for (let i = 0; i < b.points.length; i++) {
            const j = (i + 1) % b.points.length
            const len = Math.hypot(b.points[j].x - b.points[i].x, b.points[j].y - b.points[i].y)
            if (len > bestLen) {
              bestLen = len
              best = i
            }
          }
          const j = (best + 1) % b.points.length
          const mid = {
            x: (b.points[best].x + b.points[j].x) / 2,
            y: (b.points[best].y + b.points[j].y) / 2,
          }
          const points = [...b.points]
          points.splice(best + 1, 0, mid)
          return { ...b, points }
        }),
      },
    })),

  insertBBoxPoint: (id, afterIndex, x, y) =>
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: (s.doc.boundingBoxes ?? []).map((b) => {
          if (b.id !== id) return b
          const points = [...b.points]
          points.splice(afterIndex + 1, 0, { x, y })
          return { ...b, points }
        }),
      },
    })),

  deleteBBoxPoint: (id, index) =>
    set((s) => ({
      doc: {
        ...s.doc,
        boundingBoxes: (s.doc.boundingBoxes ?? []).map((b) =>
          b.id === id && b.points.length > 3 ? { ...b, points: b.points.filter((_, i) => i !== index) } : b,
        ),
      },
    })),

  // ---- point attachments ----
  selectPoint: (id) => set({ selectedPointId: id }),
  addPoint: (boneId, x, y) => {
    const id = uid()
    set((s) => ({
      doc: {
        ...s.doc,
        points: [
          ...(s.doc.points ?? []),
          { id, name: `point${(s.doc.points?.length ?? 0) + 1}`, boneId, x: Math.round(x), y: Math.round(y), rotation: 0 },
        ],
      },
      selectedPointId: id,
    }))
  },
  deletePoint: (id) =>
    set((s) => ({
      doc: { ...s.doc, points: (s.doc.points ?? []).filter((p) => p.id !== id) },
      selectedPointId: null,
    })),
  setPointPos: (id, x, y) =>
    set((s) => ({
      doc: { ...s.doc, points: (s.doc.points ?? []).map((p) => (p.id === id ? { ...p, x, y } : p)) },
    })),
  setPointRotation: (id, rotation) =>
    set((s) => ({
      doc: { ...s.doc, points: (s.doc.points ?? []).map((p) => (p.id === id ? { ...p, rotation } : p)) },
    })),
  renamePoint: (id, name) =>
    set((s) => ({
      doc: { ...s.doc, points: (s.doc.points ?? []).map((p) => (p.id === id ? { ...p, name } : p)) },
    })),

  setMode: (m) =>
    set((s) => {
      // entering animate mode requires an active animation
      if (m === 'animate' && !s.activeAnimationId && s.doc.animations.length) {
        return { mode: m, activeAnimationId: s.doc.animations[0].id }
      }
      return { mode: m, playing: m === 'setup' ? false : s.playing }
    }),
  setTool: (t) => set({ tool: t }),
  setGizmoSpace: (g) => set({ gizmoSpace: g }),
  setView: (v) => set((s) => ({ view: { ...s.view, ...v } })),

  addBone: (parentId, setup, length = 80) => {
    const id = uid()
    const bone: Bone = {
      id,
      name: `bone${get().doc.bones.length}`,
      parentId: parentId ?? 'root',
      length,
      setup: { ...IDENTITY_TRANSFORM, ...setup },
    }
    set((s) => ({
      doc: { ...s.doc, bones: [...s.doc.bones, bone] },
      selectedBoneId: id,
    }))
    return id
  },

  updateBoneSetup: (id, patch) =>
    set((s) => ({
      doc: {
        ...s.doc,
        bones: s.doc.bones.map((b) =>
          b.id === id ? { ...b, setup: { ...b.setup, ...patch } } : b,
        ),
      },
    })),

  setBoneLength: (id, length) =>
    set((s) => ({
      doc: {
        ...s.doc,
        bones: s.doc.bones.map((b) => (b.id === id ? { ...b, length } : b)),
      },
    })),

  splitBone: (id, t = 0.5) => {
    const s = get()
    const b = s.doc.bones.find((x) => x.id === id)
    if (!b || b.length <= 2) return null
    const tt = Math.max(0.05, Math.min(0.95, t))
    const splitX = b.length * tt
    const newId = uid()
    // unique name: "arm" → "arm-2", "arm-3", …
    let n = 2
    while (s.doc.bones.some((x) => x.name === `${b.name}-${n}`)) n++
    const second: Bone = {
      id: newId,
      name: `${b.name}-${n}`,
      parentId: b.id,
      length: b.length - splitX,
      setup: { ...IDENTITY_TRANSFORM, x: splitX },
    }
    set((st) => {
      const bones: Bone[] = []
      for (const x of st.doc.bones) {
        if (x.id === b.id) {
          bones.push({ ...x, length: splitX }, second) // second segment right after its parent
        } else if (x.parentId === b.id && x.setup.x >= splitX) {
          // children hanging past the split ride the new segment (same world placement)
          bones.push({ ...x, parentId: newId, setup: { ...x.setup, x: x.setup.x - splitX } })
        } else {
          bones.push(x)
        }
      }
      return { doc: { ...st.doc, bones }, selectedBoneId: newId }
    })
    return newId
  },

  setBoneEndpoints: (id, opts) => {
    const s = get()
    const b = s.doc.bones.find((x) => x.id === id)
    if (!b || (!opts.start && !opts.end)) return
    const locals = new Map(s.doc.bones.map((x) => [x.id, x.setup]))
    const world = computeWorldMatrices(s.doc.bones, locals)
    const bw = world.get(id)
    if (!bw) return
    const curStart = { x: bw[4], y: bw[5] }
    const [tx, ty] = applyToPoint(bw, b.length, 0)
    const curEnd = { x: tx, y: ty }
    const start = opts.start ?? curStart
    const end = opts.end ?? curEnd
    const parentW = b.parentId ? world.get(b.parentId)! : transformToMatrix(IDENTITY_TRANSFORM)
    const pd = decompose(parentW)
    const [lx, ly] = applyToPoint(invert(parentW), start.x, start.y)
    const worldAngle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI
    const rotation = worldAngle - pd.rotation
    const worldScale = Math.abs(pd.scaleX * b.setup.scaleX) || 1
    const length = Math.hypot(end.x - start.x, end.y - start.y) / worldScale
    const newSetup: Transform = { ...b.setup, x: lx, y: ly, rotation }
    set((st) => ({
      doc: {
        ...st.doc,
        bones: st.doc.bones.map((x) => {
          if (x.id === id) return { ...x, setup: newSetup, length }
          // children keep their WORLD placement: re-express their local under the moved bone
          if (opts.keepChildren !== false && x.parentId === id) {
            const oldChildW = multiply(bw, transformToMatrix(x.setup))
            const newBw = multiply(parentW, transformToMatrix(newSetup))
            const newLocal = decompose(multiply(invert(newBw), oldChildW))
            return { ...x, setup: { ...x.setup, ...newLocal } }
          }
          return x
        }),
      },
    }))
  },

  reparentBone: (id, newParentId) => {
    const s = get()
    const b = s.doc.bones.find((x) => x.id === id)
    const np = s.doc.bones.find((x) => x.id === newParentId)
    if (!b || !np || id === newParentId) return
    // refuse cycles: the new parent must not be a descendant of the bone
    let cur: typeof np | undefined = np
    while (cur) {
      if (cur.id === id) return
      const pid: string | null = cur.parentId
      cur = pid ? s.doc.bones.find((x) => x.id === pid) : undefined
    }
    const locals = new Map(s.doc.bones.map((x) => [x.id, x.setup]))
    const world = computeWorldMatrices(s.doc.bones, locals)
    const bw = world.get(id)
    const npw = world.get(newParentId)
    if (!bw || !npw) return
    const newLocal = decompose(multiply(invert(npw), bw))
    set((st) => ({
      doc: {
        ...st.doc,
        bones: st.doc.bones.map((x) => (x.id === id ? { ...x, parentId: newParentId, setup: { ...x.setup, ...newLocal } } : x)),
      },
    }))
  },

  setBoneSpring: (id, spring) =>
    set((s) => ({
      doc: {
        ...s.doc,
        bones: s.doc.bones.map((b) => {
          if (b.id !== id) return b
          if (spring) return { ...b, spring }
          const { spring: _drop, ...rest } = b
          void _drop
          return rest
        }),
      },
    })),

  setWind: (wind) =>
    set((s) => ({ doc: { ...s.doc, wind: { strength: 6, speed: 0.6, ...s.doc.wind, ...wind } } })),

  setCellGuide: (g) =>
    set((s) => {
      const doc = { ...s.doc }
      if (g) doc.cellGuide = g
      else delete doc.cellGuide
      return { doc }
    }),

  setMixDefault: (seconds) =>
    set((s) => {
      const doc = { ...s.doc }
      const v = Math.max(0, seconds)
      if (v) doc.mixDefault = v
      else delete doc.mixDefault
      return { doc }
    }),

  setMix: (fromId, toId, seconds) =>
    set((s) => {
      if (fromId === toId) return s
      const rest = (s.doc.mixes ?? []).filter((m) => !(m.from === fromId && m.to === toId))
      const v = Math.max(0, seconds)
      const mixes = v > 0 ? [...rest, { from: fromId, to: toId, duration: v }] : rest
      const doc = { ...s.doc }
      if (mixes.length) doc.mixes = mixes
      else delete doc.mixes
      return { doc }
    }),

  removeMix: (fromId, toId) =>
    set((s) => {
      const mixes = (s.doc.mixes ?? []).filter((m) => !(m.from === fromId && m.to === toId))
      const doc = { ...s.doc }
      if (mixes.length) doc.mixes = mixes
      else delete doc.mixes
      return { doc }
    }),

  setBoneInherit: (id, partial) =>
    set((s) => ({
      doc: {
        ...s.doc,
        bones: s.doc.bones.map((b) => {
          if (b.id !== id) return b
          const nb = { ...b, ...partial }
          if (nb.inheritRotation !== false) delete nb.inheritRotation // keep docs clean: only store when off
          if (nb.inheritScale !== false) delete nb.inheritScale
          return nb
        }),
      },
    })),

  addController: (boneId) =>
    set((s) => {
      // place the pad just left of the rig so it doesn't overlap the character
      const n = (s.doc.controllers ?? []).length
      const c = { id: uid(), boneId, cx: -260 - n * 20, cy: 40, radius: 70, range: 80 }
      return { doc: { ...s.doc, controllers: [...(s.doc.controllers ?? []), c] } }
    }),
  deleteController: (id) =>
    set((s) => ({ doc: { ...s.doc, controllers: (s.doc.controllers ?? []).filter((c) => c.id !== id) } })),
  updateController: (id, partial) =>
    set((s) => ({ doc: { ...s.doc, controllers: (s.doc.controllers ?? []).map((c) => (c.id === id ? { ...c, ...partial } : c)) } })),

  renameBone: (id, name) =>
    set((s) => ({
      doc: {
        ...s.doc,
        bones: s.doc.bones.map((b) => (b.id === id ? { ...b, name } : b)),
      },
    })),

  renameSlot: (id, name) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => (sl.id === id ? { ...sl, name } : sl)),
      },
    })),

  moveBoneOrigin: (id, worldX, worldY) =>
    set((s) => {
      const bones = s.doc.bones
      const bone = bones.find((b) => b.id === id)
      if (!bone) return s
      // work in the setup pose (origin is a rig property)
      const setupLocals = resolveLocals(bones, null, 0)
      const world = computeWorldMatrices(bones, setupLocals)
      const parentWorld = bone.parentId ? world.get(bone.parentId)! : transformToMatrix(IDENTITY_TRANSFORM)
      // new local position so the bone's world origin lands on (worldX, worldY)
      const [lx, ly] = applyToPoint(invert(parentWorld), worldX, worldY)
      const newSetup: Transform = { ...bone.setup, x: lx, y: ly }
      const newWorld = bone.parentId
        ? multiply(parentWorld, transformToMatrix(newSetup))
        : transformToMatrix(newSetup)
      const newWorldInv = invert(newWorld)

      const updates = new Map<string, Transform>([[id, newSetup]])
      // recompensate each direct child so its world matrix is unchanged
      for (const child of bones) {
        if (child.parentId === id) {
          const childWorld = world.get(child.id)!
          updates.set(child.id, decompose(multiply(newWorldInv, childWorld)))
        }
      }
      // recompensate the slots on this bone so the ARTWORK stays exactly in place
      const oldBoneWorld = world.get(id)!
      const slots = s.doc.slots.map((sl) => {
        if (sl.boneId !== id) return sl
        const slotWorld = multiply(oldBoneWorld, transformToMatrix(sl.offset))
        return { ...sl, offset: decompose(multiply(newWorldInv, slotWorld)) }
      })
      return {
        doc: {
          ...s.doc,
          slots,
          bones: bones.map((b) =>
            updates.has(b.id) ? { ...b, setup: updates.get(b.id)! } : b,
          ),
        },
      }
    }),

  deleteBone: (id) =>
    set((s) => {
      if (id === 'root') return s
      const victim = s.doc.bones.find((b) => b.id === id)
      if (!victim) return s
      // collect descendants
      const toRemove = new Set<string>([id])
      let changed = true
      while (changed) {
        changed = false
        for (const b of s.doc.bones) {
          if (b.parentId && toRemove.has(b.parentId) && !toRemove.has(b.id)) {
            toRemove.add(b.id)
            changed = true
          }
        }
      }
      const bones = s.doc.bones.filter((b) => !toRemove.has(b.id))
      // parts survive a bone deletion: they reattach to the deleted bone's parent with their
      // WORLD placement preserved (art is never silently destroyed by rig surgery)
      const world = computeWorldMatrices(s.doc.bones, resolveLocals(s.doc.bones, null, 0))
      const newParentId = victim.parentId ?? 'root'
      const parentW = world.get(newParentId)
      // strip the removed bones' mesh-weight influences too (renormalizing the rest) —
      // dangling refs render "okay" in-editor (skipped) but poison exports and re-imports
      const cleanWeights = (mesh: import('./types').Mesh | undefined) => {
        if (!mesh?.weights || !mesh.weights.some((infl) => infl?.some((w) => toRemove.has(w.boneId)))) return mesh
        return {
          ...mesh,
          weights: mesh.weights.map((infl) => {
            const valid = (infl ?? []).filter((w) => !toRemove.has(w.boneId))
            const tw = valid.reduce((a, w) => a + w.weight, 0)
            return tw > 1e-6 ? valid.map((w) => ({ ...w, weight: w.weight / tw })) : valid
          }),
        }
      }
      const slots = s.doc.slots.map((raw) => {
        let sl = raw
        const mesh = cleanWeights(sl.mesh)
        const meshes = sl.meshes
          ? Object.fromEntries(Object.entries(sl.meshes).map(([k, m]) => [k, cleanWeights(m)!]))
          : undefined
        if (mesh !== sl.mesh || (sl.meshes && Object.values(sl.meshes).some((m, i) => Object.values(meshes!)[i] !== m))) {
          sl = { ...sl, ...(mesh ? { mesh } : {}), ...(meshes ? { meshes } : {}) }
        }
        if (!toRemove.has(sl.boneId)) return sl
        const oldW = world.get(sl.boneId)
        if (!oldW || !parentW) return { ...sl, boneId: newParentId }
        const d = decompose(multiply(invert(parentW), multiply(oldW, transformToMatrix(sl.offset))))
        return { ...sl, boneId: newParentId, offset: { ...sl.offset, ...d } }
      })
      const animations = s.doc.animations.map((a) => {
        const tracks = { ...a.tracks }
        for (const bid of toRemove) delete tracks[bid]
        return { ...a, tracks }
      })
      return {
        doc: { ...s.doc, bones, slots, animations },
        selectedBoneId: 'root',
      }
    }),

  setBoneParent: (id, newParentId) =>
    set((s) => {
      if (id === 'root' || id === newParentId) return s
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      if (!byId.has(id) || !byId.has(newParentId)) return s
      // reject cycles: the new parent must not be the bone or one of its descendants
      for (let cur: string | null = newParentId; cur; cur = byId.get(cur)?.parentId ?? null) {
        if (cur === id) return s
      }
      // keep world position: express the bone's current world as a local of the new parent
      const world = computeWorldMatrices(s.doc.bones, resolveLocals(s.doc.bones, null, 0))
      const bw = world.get(id)!
      const pw = world.get(newParentId)!
      const setup = decompose(multiply(invert(pw), bw))
      return {
        doc: {
          ...s.doc,
          bones: s.doc.bones.map((b) =>
            b.id === id ? { ...b, parentId: newParentId, setup } : b,
          ),
        },
      }
    }),

  // attach one or more parts to a different bone, keeping each part's on-screen position
  // (re-expresses its current world transform in the new bone's local frame). Used by the
  // Hierarchy slot drag-drop (single drag, or batch when several parts are multi-selected).
  setSlotBone: (slotId, newBoneId) => get().setSlotsBone([slotId], newBoneId),
  setSlotsBone: (slotIds, newBoneId) =>
    set((s) => {
      if (!s.doc.bones.some((b) => b.id === newBoneId)) return s
      const ids = new Set(slotIds)
      const world = computeWorldMatrices(s.doc.bones, resolveLocals(s.doc.bones, null, 0))
      const newBw = world.get(newBoneId)
      if (!newBw) return s
      const newBwInv = invert(newBw)
      let changed = false
      const slots = s.doc.slots.map((sl) => {
        if (!ids.has(sl.id) || sl.boneId === newBoneId) return sl
        const oldBw = world.get(sl.boneId)
        if (!oldBw) return sl
        changed = true
        const offset = decompose(multiply(newBwInv, multiply(oldBw, transformToMatrix(sl.offset))))
        return { ...sl, boneId: newBoneId, offset }
      })
      return changed ? { doc: { ...s.doc, slots } } : s
    }),

  // one-click rigging: create a bone at a part's centre (child of the part's current bone),
  // name it after the part, and attach the part to it. Returns the new bone id.
  addBoneForSlot: (slotId) => {
    const slot = get().doc.slots.find((sl) => sl.id === slotId)
    if (!slot) return ''
    const newBoneId = get().addBone(slot.boneId, { x: slot.offset.x, y: slot.offset.y }, 0)
    get().renameBone(newBoneId, slot.name)
    get().setSlotBone(slotId, newBoneId) // re-attach, keeping the part's on-screen position
    return newBoneId
  },

  addImage: (asset) =>
    set((s) => ({ doc: { ...s.doc, images: [...s.doc.images, asset] } })),

  // copy an asset (same pixels, fresh id, unique "name copy" name) — work on a copy without
  // touching the original that parts reference
  duplicateImage: (id) =>
    set((s) => {
      const img = s.doc.images.find((i) => i.id === id)
      if (!img) return s
      const taken = new Set(s.doc.images.map((i) => i.name))
      let name = `${img.name} copy`
      for (let n = 2; taken.has(name); n++) name = `${img.name} copy ${n}`
      const copy = { ...img, id: 'img-' + Math.random().toString(36).slice(2, 9), name }
      return { doc: { ...s.doc, images: [...s.doc.images, copy] } }
    }),

  // remove an asset from the library and detach it everywhere it was referenced
  deleteImage: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        images: s.doc.images.filter((i) => i.id !== id),
        slots: s.doc.slots.map((sl) => (sl.imageId === id ? { ...sl, imageId: null } : sl)),
        skins: s.doc.skins?.map((sk) => ({
          ...sk,
          attachments: Object.fromEntries(
            Object.entries(sk.attachments).filter(([, imgId]) => imgId !== id),
          ),
        })),
      },
    })),

  addSlot: (boneId, imageId, name) => {
    const id = uid()
    const order =
      get().doc.slots.reduce((m, s) => Math.max(m, s.order), 0) + 1
    const slot: Slot = {
      id,
      name: name ?? `slot${get().doc.slots.length}`,
      boneId,
      imageId,
      offset: { ...IDENTITY_TRANSFORM },
      order,
    }
    set((s) => ({
      doc: { ...s.doc, slots: [...s.doc.slots, slot] },
      selectedSlotId: id,
      selectedSlotIds: [id],
    }))
    return id
  },

  updateSlotOffset: (id, patch) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) =>
          sl.id === id ? { ...sl, offset: { ...sl.offset, ...patch } } : sl,
        ),
      },
    })),

  setSlotImage: (id, imageId) =>
    set((s) => {
      // while a skin is active, edits go into that skin's overrides
      if (s.activeSkinId) {
        return {
          doc: {
            ...s.doc,
            skins: (s.doc.skins ?? []).map((sk) =>
              sk.id === s.activeSkinId
                ? { ...sk, attachments: { ...sk.attachments, [id]: imageId } }
                : sk,
            ),
          },
        }
      }
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) => (sl.id === id ? { ...sl, imageId } : sl)),
        },
      }
    }),

  keyAttachment: (slotId, imageId, fade) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      const key = fade && fade > 0 ? { imageId, fade } : { imageId }
      return mapActiveAnim(s, (a) => {
        const t = Math.max(0, Math.min(a.duration, s.playhead))
        const tracks = { ...(a.attachmentTracks ?? {}) }
        const track = tracks[slotId] ?? { slotId, keys: [] }
        const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
        const keys =
          idx >= 0
            ? track.keys.map((k, i) => (i === idx ? { ...k, time: k.time, ...key } : k))
            : [...track.keys, { time: t, ...key }]
        keys.sort((p, q) => p.time - q.time)
        tracks[slotId] = { slotId, keys }
        return { ...a, attachmentTracks: tracks }
      })
    }),
  deleteAttachmentKey: (slotId, time) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const tracks = { ...(a.attachmentTracks ?? {}) }
        const track = tracks[slotId]
        if (!track) return a
        const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
        if (keys.length) tracks[slotId] = { slotId, keys }
        else delete tracks[slotId]
        return { ...a, attachmentTracks: tracks }
      }),
    ),

  setSlotColor: (slotId, color) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          if (sl.id !== slotId) return sl
          if (!color || (color.r >= 0.999 && color.g >= 0.999 && color.b >= 0.999 && color.a >= 0.999)) {
            const { color: _c, ...rest } = sl
            void _c
            return rest
          }
          return { ...sl, color }
        }),
      },
    })),

  keyColor: (slotId, color) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      return mapActiveAnim(s, (a) => {
        const t = Math.max(0, Math.min(a.duration, s.playhead))
        const tracks = { ...(a.colorTracks ?? {}) }
        const track = tracks[slotId] ?? { slotId, keys: [] }
        const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
        const entry = { time: t, ...color, easing: 'easeInOut' as const }
        const keys = idx >= 0 ? track.keys.map((k, i) => (i === idx ? { ...k, ...color } : k)) : [...track.keys, entry]
        keys.sort((p, q) => p.time - q.time)
        tracks[slotId] = { slotId, keys }
        return { ...a, colorTracks: tracks }
      })
    }),

  deleteColorKey: (slotId, time) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const tracks = { ...(a.colorTracks ?? {}) }
        const track = tracks[slotId]
        if (!track) return a
        const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
        if (keys.length) tracks[slotId] = { slotId, keys }
        else delete tracks[slotId]
        return { ...a, colorTracks: tracks }
      }),
    ),

  setColorKeyEasing: (slotId, time, easing) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const tracks = { ...(a.colorTracks ?? {}) }
        const track = tracks[slotId]
        if (!track) return a
        const keys = track.keys.map((k) => (Math.abs(k.time - time) <= EPS ? { ...k, easing } : k))
        tracks[slotId] = { slotId, keys }
        return { ...a, colorTracks: tracks }
      }),
    ),

  clearColorTrack: (slotId) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const colorTracks = { ...(a.colorTracks ?? {}) }
        const darkColorTracks = { ...(a.darkColorTracks ?? {}) }
        delete colorTracks[slotId]
        delete darkColorTracks[slotId]
        return { ...a, colorTracks, darkColorTracks }
      }),
    ),

  setSlotDarkColor: (slotId, color) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          if (sl.id !== slotId) return sl
          // black dark = no tint-black effect → drop it
          if (!color || (color.r < 0.004 && color.g < 0.004 && color.b < 0.004)) {
            const { darkColor: _d, ...rest } = sl
            void _d
            return rest
          }
          return { ...sl, darkColor: color }
        }),
      },
    })),

  keyDarkColor: (slotId, color) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      return mapActiveAnim(s, (a) => {
        const t = Math.max(0, Math.min(a.duration, s.playhead))
        const tracks = { ...(a.darkColorTracks ?? {}) }
        const track = tracks[slotId] ?? { slotId, keys: [] }
        const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
        const entry = { time: t, ...color, easing: 'easeInOut' as const }
        const keys = idx >= 0 ? track.keys.map((k, i) => (i === idx ? { ...k, ...color } : k)) : [...track.keys, entry]
        keys.sort((p, q) => p.time - q.time)
        tracks[slotId] = { slotId, keys }
        return { ...a, darkColorTracks: tracks }
      })
    }),

  deleteDarkColorKey: (slotId, time) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const tracks = { ...(a.darkColorTracks ?? {}) }
        const track = tracks[slotId]
        if (!track) return a
        const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
        if (keys.length) tracks[slotId] = { slotId, keys }
        else delete tracks[slotId]
        return { ...a, darkColorTracks: tracks }
      }),
    ),

  setSlotBlend: (slotId, blend) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          if (sl.id !== slotId) return sl
          if (blend === 'normal') { const { blend: _b, ...rest } = sl; void _b; return rest }
          return { ...sl, blend }
        }),
      },
    })),

  reorderSlot: (id, dir) =>
    set((s) => {
      // animate mode → key the draw order at the playhead (step-held); setup mode → swap slot.order
      const anim =
        s.mode === 'animate' && s.activeAnimationId
          ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
          : null
      if (anim) {
        const order = orderedSlots(s.doc.slots, anim, Math.max(0, Math.min(anim.duration, s.playhead))).map((sl) => sl.id)
        const idx = order.indexOf(id)
        const swap = idx + dir
        if (idx < 0 || swap < 0 || swap >= order.length) return s
        ;[order[idx], order[swap]] = [order[swap], order[idx]]
        return mapActiveAnim(s, (a) => writeDrawOrderKey(a, s.playhead, order))
      }
      // move the slot one step in resolved draw order, then RENUMBER every slot to its new index.
      // (Swapping two `order` values silently no-ops when slots share a duplicate order — common
      // after PSD/sheet imports — which is why back/front looked broken.)
      const sorted = [...s.doc.slots].sort((a, b) => a.order - b.order)
      const idx = sorted.findIndex((sl) => sl.id === id)
      const swap = idx + dir
      if (idx < 0 || swap < 0 || swap >= sorted.length) return s
      ;[sorted[idx], sorted[swap]] = [sorted[swap], sorted[idx]]
      const rank = new Map(sorted.map((sl, i) => [sl.id, i]))
      const slots = s.doc.slots.map((sl) => ({ ...sl, order: rank.get(sl.id)! }))
      return { doc: { ...s.doc, slots } }
    }),
  // snapshot the current resolved draw order into a key at the playhead (a baseline you can tweak)
  keyDrawOrder: () =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      return mapActiveAnim(s, (a) => {
        const order = orderedSlots(s.doc.slots, a, Math.max(0, Math.min(a.duration, s.playhead))).map((sl) => sl.id)
        return writeDrawOrderKey(a, s.playhead, order)
      })
    }),
  deleteDrawOrderKey: (time) =>
    set((s) =>
      mapActiveAnim(s, (a) => {
        const track = a.drawOrderTrack
        if (!track) return a
        const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
        return { ...a, drawOrderTrack: keys.length ? { keys } : undefined }
      }),
    ),

  // ---- clipping ----
  addClip: (slotId) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      if (!slot || slot.clip) return s
      // default box in bone-local space, sized to the slot's image (or a fallback)
      const asset = slot.imageId ? s.doc.images.find((i) => i.id === slot.imageId) : null
      const hw = (asset?.width ?? 200) / 2
      const hh = (asset?.height ?? 200) / 2
      const points = [
        { x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh },
      ].map((p) => ({ x: Math.round(p.x + slot.offset.x), y: Math.round(p.y + slot.offset.y) }))
      return {
        doc: { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId ? { ...sl, clip: { points, inverse: false, endSlotId: null } } : sl)) },
        tool: 'clip',
      }
    }),
  removeClip: (slotId) =>
    set((s) => ({ doc: { ...s.doc, slots: s.doc.slots.map((sl) => { if (sl.id !== slotId) return sl; const { clip, ...rest } = sl; void clip; return rest }) } })),
  setClipPoint: (slotId, index, x, y) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) =>
        sl.id === slotId && sl.clip ? { ...sl, clip: { ...sl.clip, points: sl.clip.points.map((p, i) => (i === index ? { x, y } : p)) } } : sl) },
    })),
  setClipShape: (slotId, points) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) =>
          sl.id === slotId
            ? { ...sl, clip: { inverse: false, endSlotId: null, ...(sl.clip ?? {}), points } }
            : sl,
        ),
      },
    })),
  addClipPoint: (slotId) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) => {
        if (sl.id !== slotId || !sl.clip || sl.clip.points.length < 2) return sl
        const pts = sl.clip.points
        let best = 0, bestLen = -1
        for (let i = 0; i < pts.length; i++) {
          const j = (i + 1) % pts.length
          const len = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y)
          if (len > bestLen) { bestLen = len; best = i }
        }
        const j = (best + 1) % pts.length
        const mid = { x: Math.round((pts[best].x + pts[j].x) / 2), y: Math.round((pts[best].y + pts[j].y) / 2) }
        return { ...sl, clip: { ...sl.clip, points: [...pts.slice(0, best + 1), mid, ...pts.slice(best + 1)] } }
      }) },
    })),
  insertClipPoint: (slotId, afterIndex, x, y) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) => {
        if (sl.id !== slotId || !sl.clip) return sl
        const pts = [...sl.clip.points]
        pts.splice(afterIndex + 1, 0, { x: Math.round(x), y: Math.round(y) })
        return { ...sl, clip: { ...sl.clip, points: pts } }
      }) },
    })),
  deleteClipPoint: (slotId, index) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) =>
        sl.id === slotId && sl.clip && sl.clip.points.length > 3
          ? { ...sl, clip: { ...sl.clip, points: sl.clip.points.filter((_, i) => i !== index) } } : sl) },
    })),
  setClipInverse: (slotId, inverse) =>
    set((s) => ({ doc: { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId && sl.clip ? { ...sl, clip: { ...sl.clip, inverse } } : sl)) } })),
  setClipEndSlot: (slotId, endSlotId) =>
    set((s) => ({ doc: { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId && sl.clip ? { ...sl, clip: { ...sl.clip, endSlotId } } : sl)) } })),

  deleteSlot: (id) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.filter((sl) => sl.id !== id) },
      selectedSlotId: null,
    })),

  addMesh: (slotId, cols = 4, rows = 4) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      if (!slot || !slot.imageId) return s
      const asset = s.doc.images.find((i) => i.id === slot.imageId)
      if (!asset) return s
      const mesh = makeGridMesh(asset, cols, rows)
      return {
        doc: clearDeformFor(
          {
            ...s.doc,
            slots: s.doc.slots.map((sl) => (sl.id === slotId ? { ...sl, mesh } : sl)),
          },
          slotId,
        ),
      }
    }),

  removeMesh: (slotId) =>
    set((s) => ({
      doc: clearDeformFor(
        {
          ...s.doc,
          slots: s.doc.slots.map((sl) => {
            if (sl.id !== slotId) return sl
            const { mesh: _drop, ...rest } = sl
            return rest
          }),
        },
        slotId,
      ),
    })),

  setEditAttachment: (imageId) => set({ editAttachmentId: imageId, meshSel: null }),

  // create a mesh for one of the slot's SWAP images (a per-attachment mesh), and target it for editing
  addAttachmentMesh: (slotId, imageId, cols = 4, rows = 4) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const asset = s.doc.images.find((i) => i.id === imageId)
      if (!slot || !asset || imageId === slot.imageId) return s // the setup image uses addMesh
      const mesh = makeGridMesh(asset, cols, rows)
      return {
        editAttachmentId: imageId,
        meshSel: null,
        doc: clearDeformFor(
          { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId ? writeSlotMesh(sl, imageId, mesh) : sl)) },
          deformTrackKey(slot, imageId),
        ),
      }
    }),

  removeAttachmentMesh: (slotId, imageId) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      if (!slot) return s
      return {
        editAttachmentId: s.editAttachmentId === imageId ? null : s.editAttachmentId,
        meshSel: null,
        doc: clearDeformFor(
          { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId ? dropSlotMesh(sl, imageId) : sl)) },
          deformTrackKey(slot, imageId),
        ),
      }
    }),

  addPreviewLayer: (animId) =>
    set((s) => (s.previewLayers.some((l) => l.animId === animId) ? s : { previewLayers: [...s.previewLayers, { animId, alpha: 1 }] })),
  removePreviewLayer: (animId) =>
    set((s) => ({ previewLayers: s.previewLayers.filter((l) => l.animId !== animId) })),
  setPreviewLayerAlpha: (animId, alpha) =>
    set((s) => ({ previewLayers: s.previewLayers.map((l) => (l.animId === animId ? { ...l, alpha: Math.max(0, Math.min(1, alpha)) } : l)) })),
  clearPreviewLayers: () => set({ previewLayers: [] }),
  moveConstraintGroup: (group, dir) =>
    set((s) => {
      const order: ('transform' | 'path' | 'ik')[] = [...(s.doc.constraintOrder ?? ['transform', 'path', 'ik'])]
      const i = order.indexOf(group)
      const j = i + dir
      if (i < 0 || j < 0 || j >= order.length) return s
      ;[order[i], order[j]] = [order[j], order[i]]
      return { doc: { ...s.doc, constraintOrder: order } }
    }),

  // make slotId a LINKED mesh sharing sourceSlotId's geometry (the linked slot keeps its own image)
  linkMesh: (slotId, sourceSlotId) =>
    set((s) => {
      if (slotId === sourceSlotId) return s
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const src = s.doc.slots.find((sl) => sl.id === sourceSlotId)
      if (!slot?.imageId || !src?.mesh || src.mesh.source) return s // need an image + a real source mesh
      const m = src.mesh
      const linked = {
        vertices: m.vertices.map((v) => ({ ...v })), uvs: m.uvs.map((u) => ({ ...u })),
        triangles: [...m.triangles], cols: m.cols, rows: m.rows, weights: m.weights, source: sourceSlotId,
      }
      // drop any own deform on the linked slot (geometry now comes from the source)
      return { doc: clearDeformFor({ ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === slotId ? { ...sl, mesh: linked } : sl)) }, slotId) }
    }),
  // break the link — keep the (copied) geometry as a now-independent mesh
  unlinkMesh: (slotId) =>
    set((s) => ({
      doc: { ...s.doc, slots: s.doc.slots.map((sl) => {
        if (sl.id !== slotId || !sl.mesh?.source) return sl
        const { source: _drop, ...mesh } = sl.mesh
        return { ...sl, mesh }
      }) },
    })),

  clearAllMeshes: () =>
    set((s) => {
      let doc: SkeletonDoc = {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          const { mesh: _drop, ...rest } = sl
          return rest
        }),
      }
      for (const sl of s.doc.slots) if (sl.mesh) doc = clearDeformFor(doc, sl.id)
      return { doc }
    }),

  setMeshVertex: (slotId, index, x, y) =>
    set((s) => {
      const img = editImgFor(s.doc.slots.find((sl) => sl.id === slotId), s.editAttachmentId)
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) => {
            if (sl.id !== slotId) return sl
            const mesh = meshForImage(sl, img)
            if (!mesh) return sl
            const vertices = mesh.vertices.map((v, i) => (i === index ? { x, y } : v))
            return writeSlotMesh(sl, img, { ...mesh, vertices })
          }),
        },
      }
    }),

  applyMeshEdit: (slotId, index, x, y) => {
    const s = get()
    if (s.mode === 'setup') {
      get().setMeshVertex(slotId, index, x, y)
    } else if (s.recording) {
      writeDeformKey(set, get, slotId, index, x, y)
    }
  },

  applyMeshEditsMany: (slotId, edits) => {
    if (!edits.length) return
    const s = get()
    if (s.mode === 'setup') {
      const m = new Map(edits.map((e) => [e.index, e]))
      set((st) => {
        const img = editImgFor(st.doc.slots.find((sl) => sl.id === slotId), st.editAttachmentId)
        return {
          doc: {
            ...st.doc,
            slots: st.doc.slots.map((sl) => {
              if (sl.id !== slotId) return sl
              const mesh = meshForImage(sl, img)
              if (!mesh) return sl
              const vertices = mesh.vertices.map((v, i) => {
                const e = m.get(i)
                return e ? { x: e.x, y: e.y } : v
              })
              return writeSlotMesh(sl, img, { ...mesh, vertices })
            }),
          },
        }
      })
    } else if (s.recording) {
      writeDeformKeyMany(set, get, slotId, edits)
    }
  },
  selectMeshVerts: (slotId, indices) => set({ meshSel: indices.length ? { slotId, indices } : null }),
  clearMeshSel: () => set({ meshSel: null }),
  setMeshSoftRadius: (v) => set({ meshSoftRadius: Math.max(0, v) }),
  setTraceDetail: (v) => set({ traceDetail: Math.max(0, Math.min(100, v)) }),
  setTraceUniform: (v) => set({ traceUniform: Math.max(0, Math.min(100, v)) }),

  bindMeshWeights: (slotId, maxInfluences = 2) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const img = editImgFor(slot, s.editAttachmentId)
      const mesh = meshForImage(slot, img)
      if (!slot || !mesh) return s
      const weights = computeAutoWeights(s.doc, slot, maxInfluences, undefined, mesh)
      return {
        doc: clearDeformFor(
          {
            ...s.doc,
            slots: s.doc.slots.map((sl) =>
              sl.id === slotId ? writeSlotMesh(sl, img, { ...mesh, weights }) : sl,
            ),
          },
          deformTrackKey(slot, img),
        ),
      }
    }),

  clearMeshWeights: (slotId) =>
    set((s) => {
      const img = editImgFor(s.doc.slots.find((sl) => sl.id === slotId), s.editAttachmentId)
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) => {
            if (sl.id !== slotId) return sl
            const m = meshForImage(sl, img)
            if (!m) return sl
            const { weights: _drop, ...mesh } = m
            return writeSlotMesh(sl, img, mesh)
          }),
        },
      }
    }),

  jiggleMeshSelection: (slotId, indices) => {
    const s = get()
    const slot = s.doc.slots.find((sl) => sl.id === slotId)
    const mesh = meshForImage(slot, editImgFor(slot, s.editAttachmentId))
    if (!slot || !mesh || mesh.source || indices.length < 1) return null
    const verts = mesh.vertices
    // centroid of the selection in image-local → bone-local (apply the slot's offset)
    let cx = 0, cy = 0
    for (const i of indices) { cx += verts[i].x; cy += verts[i].y }
    cx /= indices.length; cy /= indices.length
    const [bx, by] = applyToPoint(transformToMatrix(slot.offset), cx, cy)
    // a horizontal bone whose pivot is the region centroid — reacts to vertical body motion
    const boneId = get().addBone(slot.boneId, { x: bx, y: by, rotation: 0 }, 40)
    const n = get().doc.bones.filter((b) => /jiggle/i.test(b.name)).length
    get().renameBone(boneId, n > 1 ? `jiggle${n}` : 'jiggle')
    get().setBoneSpring(boneId, { stiffness: 14, damping: 3, gravity: 0, wind: 0.2, motion: 1 })
    // ensure the mesh is skinned, then bind the selected region fully to the jiggle bone
    if (!get().doc.slots.find((sl) => sl.id === slotId)?.mesh?.weights) get().bindMeshWeights(slotId)
    get().paintWeightsBatch(slotId, boneId, indices.map((i) => ({ index: i, delta: 1 })))
    return boneId
  },

  // ---- batch ops over many slots ----
  autoTraceMeshes: async (slotIds, opts) => {
    const s = get()
    const decode = (src: string) =>
      new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image()
        im.onload = () => res(im)
        im.onerror = rej
        im.src = src
      })
    const meshes: Record<string, ReturnType<typeof traceMeshFromImage>> = {}
    for (const id of slotIds) {
      const slot = s.doc.slots.find((sl) => sl.id === id)
      if (!slot?.imageId) continue
      const asset = s.doc.images.find((i) => i.id === slot.imageId)
      if (!asset) continue
      try {
        const img = await decode(asset.src)
        const mesh = traceMeshFromImage(img, asset, opts)
        if (mesh.vertices.length >= 3) meshes[id] = mesh
      } catch {
        /* skip un-decodable image */
      }
    }
    if (!Object.keys(meshes).length) return
    set((st) => {
      let doc: SkeletonDoc = { ...st.doc, slots: st.doc.slots.map((sl) => (meshes[sl.id] ? { ...sl, mesh: meshes[sl.id] } : sl)) }
      for (const id of Object.keys(meshes)) doc = clearDeformFor(doc, id)
      return { doc }
    })
  },
  bindMeshWeightsMany: (slotIds, maxInfluences = 2) => {
    for (const id of slotIds) get().bindMeshWeights(id, maxInfluences)
  },
  smoothAllWeightsMany: (slotIds, iterations = 2) => {
    for (let it = 0; it < iterations; it++) {
      for (const id of slotIds) {
        const slot = get().doc.slots.find((sl) => sl.id === id)
        if (!slot?.mesh?.weights) continue
        get().smoothWeights(id, slot.mesh.weights.map((_, i) => ({ index: i, amount: 0.6 })))
      }
    }
  },
  clearMeshesMany: (slotIds) => {
    for (const id of slotIds) get().removeMesh(id)
  },
  clearWeightsMany: (slotIds) => {
    for (const id of slotIds) get().clearMeshWeights(id)
  },
  pruneMeshWeightsMany: (slotIds, threshold = 0.05) =>
    set((s) => ({
      doc: {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          if (!slotIds.includes(sl.id) || !sl.mesh?.weights) return sl
          const weights = sl.mesh.weights.map((vw) => {
            if (!vw || !vw.length) return vw
            let kept = vw.filter((w) => w.weight >= threshold)
            if (!kept.length) kept = [vw.reduce((m, w) => (w.weight > m.weight ? w : m), vw[0])]
            const sum = kept.reduce((x, w) => x + w.weight, 0) || 1
            return kept.map((w) => ({ ...w, weight: w.weight / sum }))
          })
          return { ...sl, mesh: { ...sl.mesh, weights } }
        }),
      },
    })),
  weldMeshesMany: (slotIds, eps = 1) =>
    set((s) => {
      let doc: SkeletonDoc = {
        ...s.doc,
        slots: s.doc.slots.map((sl) => {
          if (!slotIds.includes(sl.id) || !sl.mesh) return sl
          const m = sl.mesh
          const map = new Int32Array(m.vertices.length).fill(-1)
          const nv: { x: number; y: number }[] = []
          const nu: { u: number; v: number }[] = []
          const nw = m.weights ? ([] as NonNullable<typeof m.weights>) : undefined
          for (let i = 0; i < m.vertices.length; i++) {
            if (map[i] !== -1) continue
            const vi = nv.length
            map[i] = vi
            nv.push(m.vertices[i])
            nu.push(m.uvs[i])
            if (nw) nw.push(m.weights![i])
            for (let j = i + 1; j < m.vertices.length; j++) {
              if (map[j] !== -1) continue
              if (Math.hypot(m.vertices[i].x - m.vertices[j].x, m.vertices[i].y - m.vertices[j].y) < eps) map[j] = vi
            }
          }
          if (nv.length === m.vertices.length) return sl
          const tris: number[] = []
          for (let t = 0; t < m.triangles.length; t += 3) {
            const a = map[m.triangles[t]], b = map[m.triangles[t + 1]], c = map[m.triangles[t + 2]]
            if (a !== b && b !== c && a !== c) tris.push(a, b, c)
          }
          return { ...sl, mesh: { ...m, vertices: nv, uvs: nu, triangles: tris, ...(nw ? { weights: nw } : {}), cols: 0, rows: 0 } }
        }),
      }
      for (const id of slotIds) doc = clearDeformFor(doc, id)
      return { doc }
    }),

  setPaintBone: (id) => set({ paintBoneId: id }),
  setPaintRadius: (v) => set({ paintRadius: Math.max(4, v) }),
  setPaintStrength: (v) => set({ paintStrength: Math.max(0.02, Math.min(1, v)) }),
  setPaintErase: (v) => set({ paintErase: v }),
  setPaintMode: (v) => set({ paintMode: v }),
  setPsdImportMode: (v) => set({ psdImportMode: v }),

  smoothWeights: (slotId, edits) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const img = editImgFor(slot, s.editAttachmentId)
      const mesh = meshForImage(slot, img)
      if (!slot || !mesh?.weights || !edits.length) return s
      // build vertex adjacency from triangles
      const adj = new Map<number, Set<number>>()
      const link = (a: number, b: number) => {
        if (!adj.has(a)) adj.set(a, new Set())
        if (!adj.has(b)) adj.set(b, new Set())
        adj.get(a)!.add(b)
        adj.get(b)!.add(a)
      }
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        const [a, b, c] = [mesh.triangles[t], mesh.triangles[t + 1], mesh.triangles[t + 2]]
        link(a, b)
        link(b, c)
        link(c, a)
      }
      const setupLocals = resolveLocals(s.doc.bones, null, 0)
      const boneWorld = computeWorldMatrices(s.doc.bones, setupLocals)
      const slotBind = multiply(boneWorld.get(slot.boneId)!, transformToMatrix(slot.offset))
      const invCache = new Map<string, ReturnType<typeof invert>>()
      const invOf = (boneId: string) => {
        let m = invCache.get(boneId)
        if (!m) {
          m = invert(boneWorld.get(boneId)!)
          invCache.set(boneId, m)
        }
        return m
      }
      const amountOf = new Map(edits.map((e) => [e.index, Math.max(0, Math.min(1, e.amount))]))

      const meshWeights = mesh.weights!
      const weights = meshWeights.map((infl, i) => {
        const t = amountOf.get(i)
        if (t == null) return infl
        // average weight distribution over this vertex + its neighbors
        const group = [i, ...(adj.get(i) ?? [])]
        const avg = new Map<string, number>()
        for (const g of group) {
          for (const w of meshWeights[g]) avg.set(w.boneId, (avg.get(w.boneId) ?? 0) + w.weight)
        }
        for (const [k, v] of avg) avg.set(k, v / group.length)
        // lerp current → average by t
        const curMap = new Map(infl.map((w) => [w.boneId, w.weight]))
        const bones = new Set<string>([...curMap.keys(), ...avg.keys()])
        let list = [...bones].map((boneId) => {
          const c = curMap.get(boneId) ?? 0
          const a = avg.get(boneId) ?? 0
          return { boneId, weight: c + (a - c) * t }
        })
        let sum = list.reduce((x, w) => x + w.weight, 0)
        if (sum > 1e-6) list.forEach((w) => (w.weight /= sum))
        list = list.filter((w) => w.weight > 0.01)
        sum = list.reduce((x, w) => x + w.weight, 0)
        if (sum > 1e-6) list.forEach((w) => (w.weight /= sum))
        list.sort((a, b) => b.weight - a.weight)
        if (list.length > 4) list = list.slice(0, 4)
        // recompute bind positions for this vertex in each bone's local space
        const v = mesh.vertices[i]
        const [wx, wy] = applyToPoint(slotBind, v.x, v.y)
        return list.map((w) => {
          const [bx, by] = applyToPoint(invOf(w.boneId), wx, wy)
          return { boneId: w.boneId, weight: w.weight, bindX: bx, bindY: by }
        })
      })
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) =>
            sl.id === slotId ? writeSlotMesh(sl, img, { ...mesh, weights }) : sl,
          ),
        },
      }
    }),

  paintWeight: (slotId, vertexIndex, boneId, delta) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const img = editImgFor(slot, s.editAttachmentId)
      const mesh = meshForImage(slot, img)
      if (!slot || !mesh?.weights) return s
      // bind-pose position of this vertex in the painted bone's local space
      const setupLocals = resolveLocals(s.doc.bones, null, 0)
      const boneWorld = computeWorldMatrices(s.doc.bones, setupLocals)
      const slotBind = multiply(boneWorld.get(slot.boneId)!, transformToMatrix(slot.offset))
      const v = mesh.vertices[vertexIndex]
      const [wx, wy] = applyToPoint(slotBind, v.x, v.y)
      const [bx, by] = applyToPoint(invert(boneWorld.get(boneId)!), wx, wy)

      const weights = mesh.weights.map((infl, i) => {
        if (i !== vertexIndex) return infl
        let list = infl.map((w) => ({ ...w }))
        let target = list.find((w) => w.boneId === boneId)
        if (!target) {
          target = { boneId, weight: 0, bindX: bx, bindY: by }
          list.push(target)
        }
        target.weight = Math.max(0, Math.min(1, target.weight + delta))
        // renormalize the OTHER influences to fill the remaining (1 - target)
        const others = list.filter((w) => w !== target)
        const sumOthers = others.reduce((a, w) => a + w.weight, 0)
        const remain = 1 - target.weight
        if (sumOthers > 1e-6) {
          for (const w of others) w.weight *= remain / sumOthers
        } else if (others.length) {
          for (const w of others) w.weight = remain / others.length
        } else {
          target.weight = 1
        }
        // drop near-zero influences (keep at most 4)
        list = list.filter((w) => w.weight > 0.01)
        list.sort((a, b) => b.weight - a.weight)
        if (list.length > 4) list = list.slice(0, 4)
        return list
      })
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) =>
            sl.id === slotId ? writeSlotMesh(sl, img, { ...mesh, weights }) : sl,
          ),
        },
      }
    }),

  paintWeightsBatch: (slotId, boneId, edits) =>
    set((s) => {
      const slot = s.doc.slots.find((sl) => sl.id === slotId)
      const img = editImgFor(slot, s.editAttachmentId)
      const mesh = meshForImage(slot, img)
      if (!slot || !mesh?.weights || !edits.length) return s
      // bind transforms computed ONCE for the whole brush dab
      const setupLocals = resolveLocals(s.doc.bones, null, 0)
      const boneWorld = computeWorldMatrices(s.doc.bones, setupLocals)
      const slotBind = multiply(boneWorld.get(slot.boneId)!, transformToMatrix(slot.offset))
      const invBone = invert(boneWorld.get(boneId)!)
      const deltaByIndex = new Map(edits.map((e) => [e.index, e.delta]))

      const weights = mesh.weights.map((infl, i) => {
        const delta = deltaByIndex.get(i)
        if (delta == null) return infl
        const v = mesh.vertices[i]
        const [wx, wy] = applyToPoint(slotBind, v.x, v.y)
        const [bx, by] = applyToPoint(invBone, wx, wy)
        let list = infl.map((w) => ({ ...w }))
        let target = list.find((w) => w.boneId === boneId)
        if (!target) {
          target = { boneId, weight: 0, bindX: bx, bindY: by }
          list.push(target)
        }
        target.weight = Math.max(0, Math.min(1, target.weight + delta))
        const others = list.filter((w) => w !== target)
        const sumOthers = others.reduce((a, w) => a + w.weight, 0)
        const remain = 1 - target.weight
        if (sumOthers > 1e-6) {
          for (const w of others) w.weight *= remain / sumOthers
        } else if (others.length) {
          for (const w of others) w.weight = remain / others.length
        } else {
          target.weight = 1
        }
        list = list.filter((w) => w.weight > 0.01)
        list.sort((a, b) => b.weight - a.weight)
        if (list.length > 4) list = list.slice(0, 4)
        return list
      })
      return {
        doc: {
          ...s.doc,
          slots: s.doc.slots.map((sl) =>
            sl.id === slotId ? writeSlotMesh(sl, img, { ...mesh, weights }) : sl,
          ),
        },
      }
    }),

  deleteDeformKey: (slotId, time) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const tracks = { ...(anim.deformTracks ?? {}) }
      const track = tracks[slotId]
      if (!track) return anim
      const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
      if (keys.length) tracks[slotId] = { ...track, keys }
      else delete tracks[slotId]
      return { ...anim, deformTracks: tracks }
    })),

  startMeshTrace: (slotId) => set({ meshTrace: { slotId, points: [] }, tool: 'mesh' }),

  addTracePoint: (x, y) =>
    set((s) =>
      s.meshTrace
        ? { meshTrace: { ...s.meshTrace, points: [...s.meshTrace.points, { x, y }] } }
        : s,
    ),

  setTracePoint: (index, x, y) =>
    set((s) =>
      s.meshTrace
        ? { meshTrace: { ...s.meshTrace, points: s.meshTrace.points.map((p, i) => (i === index ? { x, y } : p)) } }
        : s,
    ),

  deleteTracePoint: (index) =>
    set((s) =>
      s.meshTrace
        ? { meshTrace: { ...s.meshTrace, points: s.meshTrace.points.filter((_, i) => i !== index) } }
        : s,
    ),

  finishMeshTrace: () =>
    set((s) => {
      const tr = s.meshTrace
      if (!tr || tr.points.length < 3) return { meshTrace: null }
      const slot = s.doc.slots.find((sl) => sl.id === tr.slotId)
      const asset = slot && s.doc.images.find((i) => i.id === slot.imageId)
      if (!slot || !asset) return { meshTrace: null }
      const mesh = makePolygonMesh(asset, tr.points)
      return {
        meshTrace: null,
        doc: clearDeformFor(
          {
            ...s.doc,
            slots: s.doc.slots.map((sl) => (sl.id === tr.slotId ? { ...sl, mesh } : sl)),
          },
          tr.slotId,
        ),
      }
    }),

  cancelMeshTrace: () => set({ meshTrace: null }),

  startMeshGuides: (slotId) =>
    set({ meshGuides: { slotId, strokes: [] }, tool: 'mesh', selectedSlotId: slotId, selectedSlotIds: [slotId] }),
  addGuideStroke: (points) =>
    set((s) => (s.meshGuides ? { meshGuides: { ...s.meshGuides, strokes: [...s.meshGuides.strokes, points] } } : {})),
  clearGuides: () => set((s) => (s.meshGuides ? { meshGuides: { ...s.meshGuides, strokes: [] } } : {})),
  cancelGuides: () => set({ meshGuides: null }),
  applyGuides: async (opts) => {
    const g = get().meshGuides
    if (!g) return
    const slot = get().doc.slots.find((sl) => sl.id === g.slotId)
    const asset = slot && get().doc.images.find((i) => i.id === slot.imageId)
    if (!asset) {
      set({ meshGuides: null })
      return
    }
    // strokes are centred local — the tracer wants image-pixel space
    const guides = g.strokes.map((st) => st.map((p) => ({ x: p.x + asset.width / 2, y: p.y + asset.height / 2 })))
    await get().autoTraceMeshes([g.slotId], { ...opts, guides })
    set({ meshGuides: null })
  },

  createAnimation: (name) => {
    const id = uid()
    const anim: Animation = {
      id,
      name: name ?? `animation${get().doc.animations.length + 1}`,
      duration: 2,
      tracks: {},
    }
    set((s) => ({
      doc: { ...s.doc, animations: [...s.doc.animations, anim] },
      activeAnimationId: id,
      mode: 'animate',
    }))
    return id
  },

  duplicateAnimation: (id) =>
    set((s) => {
      const src = s.doc.animations.find((a) => a.id === id)
      if (!src) return s
      const copy: Animation = JSON.parse(JSON.stringify(src))
      copy.id = uid()
      copy.name = src.name + ' copy'
      const i = s.doc.animations.findIndex((a) => a.id === id)
      const animations = [...s.doc.animations]
      animations.splice(i + 1, 0, copy)
      return { doc: { ...s.doc, animations }, activeAnimationId: copy.id, playhead: 0 }
    }),

  deleteAnimation: (id) =>
    set((s) => {
      const animations = s.doc.animations.filter((a) => a.id !== id)
      const activeAnimationId =
        s.activeAnimationId === id ? (animations[0]?.id ?? null) : s.activeAnimationId
      return { doc: { ...s.doc, animations }, activeAnimationId, playhead: 0 }
    }),

  moveAnimation: (id, dir) =>
    set((s) => {
      const i = s.doc.animations.findIndex((a) => a.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= s.doc.animations.length) return s
      const animations = [...s.doc.animations]
      ;[animations[i], animations[j]] = [animations[j], animations[i]]
      return { doc: { ...s.doc, animations } }
    }),

  setRootMotion: (x, y) =>
    set((s) =>
      mapActiveAnim(s, (anim) => ({
        ...anim,
        rootMotion: x === 0 && y === 0 ? undefined : { x, y },
      })),
    ),

  addEvent: (time, name) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const events = [...(anim.events ?? [])]
        events.push({
          id: uid(),
          time: Math.max(0, Math.min(anim.duration, time)),
          name: name ?? `event${events.length + 1}`,
        })
        events.sort((a, b) => a.time - b.time)
        return { ...anim, events }
      }),
    ),

  deleteEvent: (id) =>
    set((s) =>
      mapActiveAnim(s, (anim) => ({ ...anim, events: (anim.events ?? []).filter((e) => e.id !== id) })),
    ),

  setEventName: (id, name) =>
    set((s) =>
      mapActiveAnim(s, (anim) => ({
        ...anim,
        events: (anim.events ?? []).map((e) => (e.id === id ? { ...e, name } : e)),
      })),
    ),

  setEventTime: (id, time) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const events = (anim.events ?? []).map((e) =>
          e.id === id ? { ...e, time: Math.max(0, Math.min(anim.duration, time)) } : e,
        )
        events.sort((a, b) => a.time - b.time)
        return { ...anim, events }
      }),
    ),

  setEventPayload: (id, payload) =>
    set((s) =>
      mapActiveAnim(s, (anim) => ({
        ...anim,
        events: (anim.events ?? []).map((e) => (e.id === id ? { ...e, ...payload } : e)),
      })),
    ),

  setActiveAnimation: (id) => set({ activeAnimationId: id, playhead: 0 }),

  setAnimationDuration: (d) =>
    set((s) => ({
      doc: {
        ...s.doc,
        animations: s.doc.animations.map((a) =>
          a.id === s.activeAnimationId ? { ...a, duration: Math.max(0.1, d) } : a,
        ),
      },
    })),

  renameAnimation: (id, name) =>
    set((s) => ({
      doc: {
        ...s.doc,
        animations: s.doc.animations.map((a) =>
          a.id === id ? { ...a, name } : a,
        ),
      },
    })),

  setPlayhead: (t) => set({ playhead: Math.max(0, t) }),
  setPlaying: (p) => set({ playing: p }),
  setRecording: (r) => set({ recording: r }),
  toggleBoneAutoKey: (id) =>
    set((s) => ({
      autoKeyBones: s.autoKeyBones.includes(id)
        ? s.autoKeyBones.filter((b) => b !== id)
        : [...s.autoKeyBones, id],
    })),
  toggleSlotHidden: (id) =>
    set((s) => ({ doc: { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === id ? { ...sl, hidden: !sl.hidden } : sl)) } })),
  toggleSlotLocked: (id) =>
    set((s) => ({ doc: { ...s.doc, slots: s.doc.slots.map((sl) => (sl.id === id ? { ...sl, locked: !sl.locked } : sl)) } })),
  toggleBoneLocked: (id) =>
    set((s) => ({ doc: { ...s.doc, bones: s.doc.bones.map((b) => (b.id === id ? { ...b, locked: !b.locked } : b)) } })),

  applyTransformEdit: (boneId, value) => {
    const { mode, recording, autoKeyBones } = get()
    if (mode === 'setup') {
      get().updateBoneSetup(boneId, value)
    } else if (recording || autoKeyBones.includes(boneId)) {
      // global REC, or this bone is flagged to always auto-key
      writeKeyframe(set, get, boneId, get().playhead, value)
    }
    // animate mode with recording off: ignore (animation drives the pose)
  },

  keyConstrained: () => {
    const s = get()
    const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
    if (s.mode !== 'animate' || !anim) return 0
    const time = s.playhead
    const constrained = constrainedLocals(s.doc, anim, time)
    const sel = s.selectedBoneIds.length ? s.selectedBoneIds : s.selectedBoneId ? [s.selectedBoneId] : null
    let targets: string[]
    if (sel) targets = sel
    else {
      // no selection → bake every bone the constraints actually moved (differs from the raw pose)
      const base = resolveLocals(s.doc.bones, anim, time)
      targets = s.doc.bones
        .filter((b) => {
          const c = constrained.get(b.id), r = base.get(b.id)
          if (!c || !r) return false
          return Math.abs(c.x - r.x) > 1e-3 || Math.abs(c.y - r.y) > 1e-3 || Math.abs(c.rotation - r.rotation) > 1e-3 ||
            Math.abs(c.scaleX - r.scaleX) > 1e-3 || Math.abs(c.scaleY - r.scaleY) > 1e-3
        })
        .map((b) => b.id)
    }
    let n = 0
    for (const id of targets) {
      const v = constrained.get(id)
      if (v) { writeKeyframe(set, get, id, time, v); n++ }
    }
    return n
  },

  insertKeyframe: (boneId, time) => {
    const s = get()
    const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
    if (!anim) return
    const bone = s.doc.bones.find((b) => b.id === boneId)
    if (!bone) return
    const existing = anim.tracks[boneId]
    const value =
      existing && existing.keys.length
        ? sampleCurrent(existing.keys, time)
        : bone.setup
    writeKeyframe(set, get, boneId, time, value)
  },

  deleteKeyframe: (boneId, time) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
      const tracks = { ...anim.tracks }
      if (keys.length) tracks[boneId] = { ...track, keys }
      else delete tracks[boneId]
      return { ...anim, tracks }
    })),

  moveKeyframe: (boneId, fromTime, toTime) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const keys = track.keys
        .map((k) =>
          Math.abs(k.time - fromTime) <= EPS
            ? { ...k, time: Math.max(0, Math.min(anim.duration, toTime)) }
            : k,
        )
        .sort((a, b) => a.time - b.time)
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),

  // graph editor: set ONE channel of a keyframe's transform (vertical drag in the graph)
  setKeyframeChannel: (boneId, time, channel, value) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const keys = track.keys.map((k) =>
        Math.abs(k.time - time) <= EPS ? { ...k, value: { ...k.value, [channel]: value } } : k,
      )
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),
  // graph editor: move a key in time AND set one channel value (diagonal drag) in one step
  moveKeyframeAndSet: (boneId, fromTime, toTime, channel, value) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const t = Math.max(0, Math.min(anim.duration, toTime))
      const keys = track.keys
        .map((k) => (Math.abs(k.time - fromTime) <= EPS ? { ...k, time: t, value: { ...k.value, [channel]: value } } : k))
        .sort((a, b) => a.time - b.time)
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),

  // graph editor: shift the selected keys in time, rebuilt from a drag-start snapshot (no drift)
  shiftKeyframes: (boneId, baseKeys, selTimes, dTime) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const sel = new Set(selTimes.map((t) => t.toFixed(4)))
      const keys = baseKeys
        .map((k) => (sel.has(k.time.toFixed(4)) ? { ...k, time: Math.max(0, Math.min(anim.duration, k.time + dTime)) } : { ...k }))
        .sort((a, b) => a.time - b.time)
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
    })),
  deleteKeyframes: (boneId, times) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const track = anim.tracks[boneId]
      if (!track) return anim
      const del = new Set(times.map((t) => t.toFixed(4)))
      const keys = track.keys.filter((k) => !del.has(k.time.toFixed(4)))
      const tracks = { ...anim.tracks }
      if (keys.length) tracks[boneId] = { ...track, keys }
      else delete tracks[boneId]
      return { ...anim, tracks }
    })),

  selectKey: (boneId, time) => set({ selectedKey: { boneId, time } }),

  setKeyEasing: (boneId, time, easing) =>
    set((s) => ({
      ...mapActiveAnim(s, (anim) => {
        const track = anim.tracks[boneId]
        if (!track) return anim
        const keys = track.keys.map((k) =>
          Math.abs(k.time - time) <= EPS
            ? {
                ...k,
                easing,
                // seed bezier handles the first time the curve mode is chosen
                bezier: easing === 'bezier' ? k.bezier ?? [0.42, 0, 0.58, 1] : k.bezier,
              }
            : k,
        )
        return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
      }),
      // remember it as the "last chosen" curve for new keys
      defaultEasing: easing,
      defaultBezier: easing === 'bezier' ? (s.defaultBezier ?? [0.42, 0, 0.58, 1]) : s.defaultBezier,
    })),

  setKeyBezier: (boneId, time, bezier) =>
    set((s) => ({
      ...mapActiveAnim(s, (anim) => {
        const track = anim.tracks[boneId]
        if (!track) return anim
        const keys = track.keys.map((k) =>
          Math.abs(k.time - time) <= EPS ? { ...k, bezier } : k,
        )
        return { ...anim, tracks: { ...anim.tracks, [boneId]: { ...track, keys } } }
      }),
      defaultEasing: 'bezier',
      defaultBezier: bezier,
    })),

  copyKey: () => {
    const s = get()
    const sel = s.selectedKey
    if (!sel) return
    const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
    const key = anim?.tracks[sel.boneId]?.keys.find(
      (k) => Math.abs(k.time - sel.time) <= EPS,
    )
    if (key) set({ clipboardKey: { value: { ...key.value }, easing: key.easing } })
  },

  pasteKey: () => {
    const s = get()
    const clip = s.clipboardKey
    if (!clip || !s.selectedBoneId) return
    set((st) =>
      mapActiveAnim(st, (anim) => {
        const t = Math.max(0, Math.min(anim.duration, st.playhead))
        const track = anim.tracks[st.selectedBoneId!] ?? { boneId: st.selectedBoneId!, keys: [] }
        const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
        keys.push({ time: t, value: { ...clip.value }, easing: clip.easing })
        keys.sort((a, b) => a.time - b.time)
        return {
          ...anim,
          tracks: { ...anim.tracks, [st.selectedBoneId!]: { boneId: st.selectedBoneId!, keys } },
        }
      }),
    )
  },

  setOnionSkin: (v) => set({ onionSkin: v }),

  toggleBendFlip: (boneId) =>
    set((s) => ({ bendFlip: { ...s.bendFlip, [boneId]: !s.bendFlip[boneId] } })),

  setPoleTarget: (boneId, x, y) =>
    set((s) => ({ poleTargets: { ...s.poleTargets, [boneId]: { x, y } } })),

  addIkConstraint: (boneId) =>
    set((s) => {
      const bone = s.doc.bones.find((b) => b.id === boneId)
      if (!bone || boneId === 'root') return s
      // target starts where the bone's tip is now, so the rig doesn't jump
      const world = computeWorldMatrices(s.doc.bones, resolveLocals(s.doc.bones, null, 0))
      const bw = world.get(boneId)!
      const [x, y] = applyToPoint(bw, bone.length || 0, 0)
      const con: IkConstraint = { id: uid(), name: `${bone.name} IK`, boneId, x, y }
      return {
        doc: { ...s.doc, ikConstraints: [...(s.doc.ikConstraints ?? []), con] },
      }
    }),

  deleteIkConstraint: (id) =>
    set((s) => ({
      doc: { ...s.doc, ikConstraints: (s.doc.ikConstraints ?? []).filter((c) => c.id !== id) },
    })),

  setSlidersOpen: (v) => set({ slidersOpen: v }),
  addSlider: () =>
    set((s) => {
      const slider: Slider = {
        id: uid(),
        name: `slider${(s.doc.sliders?.length ?? 0) + 1}`,
        animationId: s.doc.animations[0]?.id ?? '',
        frame: 0,
        mix: 1,
      }
      return { doc: { ...s.doc, sliders: [...(s.doc.sliders ?? []), slider] }, slidersOpen: true }
    }),
  deleteSlider: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        sliders: (s.doc.sliders ?? []).filter((sl) => sl.id !== id),
        animations: s.doc.animations.map((a) => {
          if (!a.sliderTracks?.[id]) return a
          const st = { ...a.sliderTracks }
          delete st[id]
          return { ...a, sliderTracks: st }
        }),
      },
    })),
  updateSlider: (id, patch) =>
    set((s) => ({
      doc: { ...s.doc, sliders: (s.doc.sliders ?? []).map((sl) => (sl.id === id ? { ...sl, ...patch } : sl)) },
    })),
  keySliderFrame: (id) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      const slider = (s.doc.sliders ?? []).find((sl) => sl.id === id)
      if (!slider) return s
      return mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.sliderTracks ?? {}) }
        const track = tracks[id] ?? { sliderId: id, keys: [] }
        const t = Math.max(0, Math.min(anim.duration, s.playhead))
        const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
        keys.push({ time: t, frame: slider.frame, easing: 'easeInOut' as const })
        keys.sort((a, b) => a.time - b.time)
        tracks[id] = { ...track, keys }
        return { ...anim, sliderTracks: tracks }
      })
    }),
  deleteSliderKey: (id, time) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.sliderTracks ?? {}) }
        const track = tracks[id]
        if (!track) return anim
        tracks[id] = { ...track, keys: track.keys.filter((k) => Math.abs(k.time - time) > EPS) }
        return { ...anim, sliderTracks: tracks }
      }),
    ),

  setProblemsOpen: (v) => set({ problemsOpen: v }),
  // apply a single problem fix; keep selection/active-animation valid afterwards
  applyProblemFix: (fix) =>
    set((s) => reconcileAfterFix(s, applyFix(s.doc, fix))),
  // apply every non-info fix (errors + integrity warnings) in one pass; fixes flagged
  // manualFix change artistic intent and must stay per-row only
  fixAllSafeProblems: () =>
    set((s) => {
      let doc = s.doc
      for (const p of findProblems(doc)) if (p.fix && p.severity !== 'info' && !p.manualFix) doc = applyFix(doc, p.fix)
      return reconcileAfterFix(s, doc)
    }),

  setTransformOpen: (v) => set({ transformOpen: v }),
  addTransformConstraint: () =>
    set((s) => {
      const movable = s.doc.bones.filter((b) => b.id !== 'root')
      const source = movable[0]?.id ?? 'root'
      const target = movable[1]?.id ?? movable[0]?.id ?? 'root'
      const con: TransformConstraint = {
        id: uid(),
        name: `transform${(s.doc.transformConstraints?.length ?? 0) + 1}`,
        sourceId: source,
        targetId: target,
        mix: 1,
        mappings: [{ from: 'rotation', to: 'rotation', inMin: 0, inMax: 360, outMin: 0, outMax: 360 }],
      }
      return { doc: { ...s.doc, transformConstraints: [...(s.doc.transformConstraints ?? []), con] }, transformOpen: true }
    }),
  deleteTransformConstraint: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        transformConstraints: (s.doc.transformConstraints ?? []).filter((c) => c.id !== id),
        animations: s.doc.animations.map((a) => {
          if (!a.transformTracks?.[id]) return a
          const tt = { ...a.transformTracks }
          delete tt[id]
          return { ...a, transformTracks: tt }
        }),
      },
    })),
  updateTransformConstraint: (id, patch) =>
    set((s) => ({
      doc: { ...s.doc, transformConstraints: (s.doc.transformConstraints ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)) },
    })),
  addTransformMapping: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        transformConstraints: (s.doc.transformConstraints ?? []).map((c) =>
          c.id === id ? { ...c, mappings: [...c.mappings, { from: 'x', to: 'rotation', inMin: 0, inMax: 100, outMin: 0, outMax: 90 }] } : c,
        ),
      },
    })),
  updateTransformMapping: (id, index, patch) =>
    set((s) => ({
      doc: {
        ...s.doc,
        transformConstraints: (s.doc.transformConstraints ?? []).map((c) =>
          c.id === id ? { ...c, mappings: c.mappings.map((m, i) => (i === index ? { ...m, ...patch } : m)) } : c,
        ),
      },
    })),
  deleteTransformMapping: (id, index) =>
    set((s) => ({
      doc: {
        ...s.doc,
        transformConstraints: (s.doc.transformConstraints ?? []).map((c) =>
          c.id === id ? { ...c, mappings: c.mappings.filter((_, i) => i !== index) } : c,
        ),
      },
    })),
  keyTransformMix: (id) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      const con = (s.doc.transformConstraints ?? []).find((c) => c.id === id)
      if (!con) return s
      return mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.transformTracks ?? {}) }
        const track = tracks[id] ?? { constraintId: id, keys: [] }
        const t = Math.max(0, Math.min(anim.duration, s.playhead))
        const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
        keys.push({ time: t, mix: con.mix, easing: 'easeInOut' as const })
        keys.sort((a, b) => a.time - b.time)
        tracks[id] = { ...track, keys }
        return { ...anim, transformTracks: tracks }
      })
    }),
  deleteTransformMixKey: (id, time) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.transformTracks ?? {}) }
        const track = tracks[id]
        if (!track) return anim
        tracks[id] = { ...track, keys: track.keys.filter((k) => Math.abs(k.time - time) > EPS) }
        return { ...anim, transformTracks: tracks }
      }),
    ),

  setIkTarget: (id, x, y) =>
    set((s) => {
      // in animate mode with recording on, key the target position at the playhead
      if (s.mode === 'animate' && s.recording && s.activeAnimationId) {
        return mapActiveAnim(s, (anim) => {
          const tracks = { ...(anim.ikTracks ?? {}) }
          const track = tracks[id] ?? { ikId: id, keys: [] }
          const t = Math.max(0, Math.min(anim.duration, s.playhead))
          const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
          keys.push({ time: t, x, y, easing: 'easeInOut' as const })
          keys.sort((a, b) => a.time - b.time)
          tracks[id] = { ...track, keys }
          return { ...anim, ikTracks: tracks }
        })
      }
      return {
        doc: {
          ...s.doc,
          ikConstraints: (s.doc.ikConstraints ?? []).map((c) => (c.id === id ? { ...c, x, y } : c)),
        },
      }
    }),

  setFps: (fps) =>
    set((s) => ({ doc: { ...s.doc, fps: Math.max(1, Math.min(60, Math.round(fps))) } })),

  copyPose: () => {
    const s = get()
    const anim =
      s.mode === 'animate' ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null : null
    const locals = resolveLocals(s.doc.bones, anim, s.playhead)
    const pose: Record<string, Transform> = {}
    for (const b of s.doc.bones) pose[b.id] = { ...(locals.get(b.id) ?? b.setup) }
    set({ clipboardPose: pose })
  },

  pastePose: () => {
    const s = get()
    if (!s.clipboardPose) return
    for (const b of s.doc.bones) {
      const t = s.clipboardPose[b.id]
      if (t) s.applyTransformEdit(b.id, t)
    }
  },

  mirrorPose: () => {
    const s = get()
    const anim =
      s.mode === 'animate' ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null : null
    const locals = resolveLocals(s.doc.bones, anim, s.playhead)
    const byName = new Map(s.doc.bones.map((b) => [b.name, b]))
    // read all sources first (so swaps don't clobber), then apply the mirror
    const result: Record<string, Transform> = {}
    for (const b of s.doc.bones) {
      if (b.id === 'root') continue
      const pn = mirrorPartnerName(b.name)
      const src = pn && byName.has(pn) ? byName.get(pn)! : b
      const t = locals.get(src.id) ?? src.setup
      // flip across the vertical axis: local rotation negates, local x negates
      result[b.id] = { ...t, rotation: -t.rotation, x: -t.x }
    }
    for (const id in result) s.applyTransformEdit(id, result[id])
  },

  bakeIkToFk: () =>
    set((s) => {
      const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
      if (!anim || !s.doc.ikConstraints?.length) return s
      const fps = s.doc.fps ?? 30
      const frames = Math.max(1, Math.round(anim.duration * fps))
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      const childCount = new Map<string, number>()
      for (const b of s.doc.bones) {
        if (b.parentId) childCount.set(b.parentId, (childCount.get(b.parentId) ?? 0) + 1)
      }
      // every bone whose rotation an IK chain controls
      const chainIds = new Set<string>()
      for (const con of s.doc.ikConstraints) {
        let cur = byId.get(con.boneId)
        if (!cur) continue
        const chain = [cur]
        while (
          cur.parentId &&
          cur.parentId !== 'root' &&
          (childCount.get(cur.parentId) ?? 0) === 1 &&
          chain.length < 8
        ) {
          const par = byId.get(cur.parentId)
          if (!par) break
          chain.unshift(par)
          cur = par
        }
        for (const b of chain) chainIds.add(b.id)
      }
      // sample the IK-resolved pose every frame and write FK keyframes for those bones
      const keysByBone = new Map<string, BoneTrack['keys']>()
      for (const id of chainIds) keysByBone.set(id, [])
      for (let f = 0; f <= frames; f++) {
        const t = (f / frames) * anim.duration
        const world = poseWorld(s.doc, anim, t)
        for (const id of chainIds) {
          const b = byId.get(id)!
          const pw = world.get(b.parentId ?? 'root')
          const bw = world.get(id)
          if (!pw || !bw) continue
          const local = decompose(multiply(invert(pw), bw))
          keysByBone.get(id)!.push({ time: Math.round(t * 1000) / 1000, value: local, easing: 'linear' })
        }
      }
      const tracks = { ...anim.tracks }
      for (const [id, keys] of keysByBone) tracks[id] = { boneId: id, keys }
      // turn IK OFF for THIS clip (it now plays as FK) but keep the rig's IK targets,
      // so other animations that rely on them are untouched
      const animations = s.doc.animations.map((a) =>
        a.id === anim.id ? { ...a, tracks, ikTracks: undefined, ikMixTracks: undefined, ikEnabled: false } : a,
      )
      return { doc: { ...s.doc, animations } }
    }),

  setAnimIkEnabled: (enabled) =>
    set((s) =>
      mapActiveAnim(s, (anim) => ({ ...anim, ikEnabled: enabled })),
    ),

  makeWalkCycle: () =>
    set((s) => {
      const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
      if (!anim) return s
      const D = anim.duration
      const H = D / 2
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      const byName = new Map(s.doc.bones.map((b) => [b.name, b]))
      const partnerBoneId = (boneId: string) => {
        const b = byId.get(boneId)
        const pn = b && mirrorPartnerName(b.name)
        return pn && byName.has(pn) ? byName.get(pn)!.id : boneId
      }
      const mirrorVal = (v: Transform): Transform => ({ ...v, rotation: -v.rotation, x: -v.x })

      // --- bone tracks: first half → mirrored partner keys in the second half ---
      const second = new Map<string, BoneTrack['keys']>()
      for (const [bid, track] of Object.entries(anim.tracks)) {
        for (const k of track.keys) {
          // mirror first-half keys, but NOT t=0 (it maps onto the authored mid-pose at H)
          if (k.time <= EPS || k.time > H + EPS) continue
          const tb = partnerBoneId(bid)
          const tt = k.time + H
          if (tt > D + EPS) continue
          const arr = second.get(tb) ?? []
          arr.push({ time: Math.round(tt * 1000) / 1000, value: mirrorVal(k.value), easing: k.easing, bezier: k.bezier })
          second.set(tb, arr)
        }
      }
      const newTracks: Record<string, BoneTrack> = {}
      const boneIds = new Set([...Object.keys(anim.tracks), ...second.keys()])
      for (const bid of boneIds) {
        const firstHalf = (anim.tracks[bid]?.keys ?? []).filter((k) => k.time <= H + EPS)
        const merged = [...firstHalf, ...(second.get(bid) ?? [])]
        // loop-close: the last key (t=D) equals the first key (t=0) of this bone
        const k0 = firstHalf.find((k) => Math.abs(k.time) < EPS)
        const m = new Map<number, BoneTrack['keys'][number]>()
        for (const k of merged) m.set(Math.round(k.time * 1000) / 1000, k)
        if (k0) m.set(D, { time: D, value: { ...k0.value }, easing: k0.easing, bezier: k0.bezier })
        newTracks[bid] = { boneId: bid, keys: [...m.values()].sort((a, b) => a.time - b.time) }
      }

      // --- IK target tracks: mirror foot/hand targets onto the partner constraint ---
      const cons = s.doc.ikConstraints ?? []
      const conByBone = new Map(cons.map((c) => [c.boneId, c]))
      const partnerConId = (ikId: string) => {
        const c = cons.find((x) => x.id === ikId)
        if (!c) return ikId
        const pb = partnerBoneId(c.boneId)
        return conByBone.get(pb)?.id ?? ikId
      }
      let newIkTracks: Record<string, IkTrack> | undefined
      if (anim.ikTracks) {
        newIkTracks = {}
        const secondIk = new Map<string, IkTrack['keys']>()
        for (const [ikId, track] of Object.entries(anim.ikTracks)) {
          for (const k of track.keys) {
            if (k.time <= EPS || k.time > H + EPS) continue
            const tid = partnerConId(ikId)
            const tt = k.time + H
            if (tt > D + EPS) continue
            const arr = secondIk.get(tid) ?? []
            arr.push({ time: Math.round(tt * 1000) / 1000, x: -k.x, y: k.y, easing: k.easing })
            secondIk.set(tid, arr)
          }
        }
        const ikIds = new Set([...Object.keys(anim.ikTracks), ...secondIk.keys()])
        for (const ikId of ikIds) {
          const firstHalf = (anim.ikTracks[ikId]?.keys ?? []).filter((k) => k.time <= H + EPS)
          const k0 = firstHalf.find((k) => Math.abs(k.time) < EPS)
          const m = new Map<number, IkTrack['keys'][number]>()
          for (const k of [...firstHalf, ...(secondIk.get(ikId) ?? [])]) m.set(Math.round(k.time * 1000) / 1000, k)
          if (k0) m.set(D, { time: D, x: k0.x, y: k0.y, easing: k0.easing })
          newIkTracks[ikId] = { ikId, keys: [...m.values()].sort((a, b) => a.time - b.time) }
        }
      }

      const animations = s.doc.animations.map((a) =>
        a.id === anim.id ? { ...a, tracks: newTracks, ikTracks: newIkTracks } : a,
      )
      return { doc: { ...s.doc, animations } }
    }),

  deleteIkKey: (id, time) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.ikTracks ?? {}) }
        const track = tracks[id]
        if (!track) return anim
        tracks[id] = { ...track, keys: track.keys.filter((k) => Math.abs(k.time - time) > EPS) }
        return { ...anim, ikTracks: tracks }
      }),
    ),

  toggleIkFlip: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        ikConstraints: (s.doc.ikConstraints ?? []).map((c) =>
          c.id === id ? { ...c, flip: !c.flip } : c,
        ),
      },
    })),

  toggleIkStretch: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        ikConstraints: (s.doc.ikConstraints ?? []).map((c) =>
          c.id === id ? { ...c, stretch: !c.stretch } : c,
        ),
      },
    })),

  toggleIkVolume: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        ikConstraints: (s.doc.ikConstraints ?? []).map((c) =>
          // volume only matters while stretching — enabling it implies stretch
          c.id === id ? { ...c, volumePreserve: !c.volumePreserve, stretch: c.stretch || !c.volumePreserve } : c,
        ),
      },
    })),

  setIkMix: (id, mix) =>
    set((s) => {
      const m = Math.max(0, Math.min(1, mix))
      // in animate mode with recording on, key the mix at the playhead instead of editing setup
      if (s.mode === 'animate' && s.recording && s.activeAnimationId) {
        return mapActiveAnim(s, (anim) => {
          const tracks = { ...(anim.ikMixTracks ?? {}) }
          const track = tracks[id] ?? { ikId: id, keys: [] }
          const t = Math.max(0, Math.min(anim.duration, s.playhead))
          const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
          keys.push({ time: t, mix: m, easing: 'easeInOut' as const })
          keys.sort((a, b) => a.time - b.time)
          tracks[id] = { ...track, keys }
          return { ...anim, ikMixTracks: tracks }
        })
      }
      return {
        doc: { ...s.doc, ikConstraints: (s.doc.ikConstraints ?? []).map((c) => (c.id === id ? { ...c, mix: m } : c)) },
      }
    }),
  setIkSoftness: (id, softness) =>
    set((s) => ({
      doc: { ...s.doc, ikConstraints: (s.doc.ikConstraints ?? []).map((c) => (c.id === id ? { ...c, softness: Math.max(0, softness) } : c)) },
    })),
  keyIkMix: (id) =>
    set((s) => {
      if (s.mode !== 'animate' || !s.activeAnimationId) return s
      const con = (s.doc.ikConstraints ?? []).find((c) => c.id === id)
      if (!con) return s
      return mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.ikMixTracks ?? {}) }
        const track = tracks[id] ?? { ikId: id, keys: [] }
        const t = Math.max(0, Math.min(anim.duration, s.playhead))
        const keys = track.keys.filter((k) => Math.abs(k.time - t) > EPS)
        keys.push({ time: t, mix: con.mix ?? 1, easing: 'easeInOut' as const })
        keys.sort((a, b) => a.time - b.time)
        tracks[id] = { ...track, keys }
        return { ...anim, ikMixTracks: tracks }
      })
    }),
  deleteIkMixKey: (id, time) =>
    set((s) =>
      mapActiveAnim(s, (anim) => {
        const tracks = { ...(anim.ikMixTracks ?? {}) }
        const track = tracks[id]
        if (!track) return anim
        tracks[id] = { ...track, keys: track.keys.filter((k) => Math.abs(k.time - time) > EPS) }
        return { ...anim, ikMixTracks: tracks }
      }),
    ),

  loadDoc: (doc) => {
    clearSaveTarget() // a different document — forget the previous save file
    doc = repairDocGraph(doc)
    set({
      doc,
      selectedBoneId: doc.bones[0]?.id ?? null,
      selectedSlotId: null,
      activeAnimationId: doc.animations[0]?.id ?? null,
      activeSkinId: null,
      projectId: uid(),
      projectName: doc.name || 'Untitled',
      mode: 'setup',
      playhead: 0,
      playing: false,
      fitNonce: ++fitSeq,
    })
  },

  newDoc: () => {
    clearSaveTarget()
    set({
      doc: emptyDoc(),
      selectedBoneId: 'root',
      selectedSlotId: null,
      activeAnimationId: null,
      activeSkinId: null,
      projectId: uid(),
      projectName: 'Untitled',
      mode: 'setup',
      playhead: 0,
      playing: false,
      fitNonce: ++fitSeq,
    })
  },

  setProjectName: (name) =>
    set((s) => ({ projectName: name, doc: { ...s.doc, name } })),

  restoreProject: (id, name, doc) => {
    clearSaveTarget()
    doc = repairDocGraph(doc)
    set({
      doc,
      projectId: id,
      projectName: name,
      selectedBoneId: doc.bones[0]?.id ?? null,
      selectedSlotId: null,
      activeAnimationId: doc.animations[0]?.id ?? null,
      activeSkinId: null,
      mode: 'setup',
      playhead: 0,
      playing: false,
      fitNonce: ++fitSeq,
    })
  },

  setOpenTabs: (tabs) => set({ openTabs: tabs }),

  newTab: () => {
    get().newDoc() // fresh empty project + new projectId (the tab subscription registers it)
    get().setWelcomeOpen(true)
  },

  switchTab: async (id) => {
    const s = get()
    if (id === s.projectId) return
    // persist the current project immediately so nothing recent is lost on the swap
    try { await saveProject({ id: s.projectId, name: s.projectName, doc: s.doc, updatedAt: Date.now() }) } catch { /* ignore */ }
    const rec = await loadProject(id)
    if (rec) get().restoreProject(rec.id, rec.name, rec.doc)
  },

  closeTab: async (id) => {
    const s = get()
    const idx = s.openTabs.findIndex((t) => t.id === id)
    if (idx < 0) return
    const remaining = s.openTabs.filter((t) => t.id !== id)
    if (id === s.projectId) {
      const next = remaining[idx] ?? remaining[idx - 1] ?? remaining[0]
      set({ openTabs: remaining })
      if (next) await get().switchTab(next.id)
      else { get().newDoc(); get().setWelcomeOpen(true) } // last tab closed → fresh blank tab + start screen
    } else {
      set({ openTabs: remaining })
    }
  },

  closeOtherTabs: async () => {
    const initial = get()
    if (initial.openTabs.length < 2) return true
    if (initial.editorSession) {
      initial.pushToast('Apply or close the image editor before closing other tabs.', 'warn')
      return false
    }
    try {
      await saveProject({ id: initial.projectId, name: initial.projectName, doc: initial.doc, updatedAt: Date.now() })
    } catch {
      get().pushToast('Could not save this project. No tabs were closed. Save a project backup or retry saving first.', 'error')
      return false
    }
    const current = get()
    if (current.projectId !== initial.projectId || current.doc !== initial.doc || current.projectName !== initial.projectName || current.openTabs !== initial.openTabs || current.editorSession) {
      current.pushToast('Your open work changed while saving. No tabs were closed. Try again when it is ready.', 'info')
      return false
    }
    const name = current.projectName && current.projectName !== 'Untitled' ? current.projectName : current.doc.name || 'Untitled'
    set({ openTabs: [{ id: current.projectId, name }] })
    get().pushToast('Other tabs closed. Your saved projects are still in Projects and Your studio.', 'info')
    return true
  },

  openSlicer: (src) => set({ slicerSrc: src }),
  closeSlicer: () => set({ slicerSrc: null }),

  setExportOpen: (v) => set({ exportOpen: v }),
  setSaveOpen: (v) => set({ saveOpen: v }),
  setPresetsOpen: (v) => set({ presetsOpen: v }),
  setPuppeteerOpen: (v, target) => set(target ? { puppeteerOpen: v, puppeteerTarget: target } : { puppeteerOpen: v }),
  setImagesOpen: (v) => set({ imagesOpen: v }),
  setEditorView: (v) => set({ editorView: v }),
  openImageEditor: (imageId) =>
    set((s) => {
      const a = s.doc.images.find((i) => i.id === imageId)
      return a ? { editorSession: { src: a.src, name: a.name, imageId, projectId: s.projectId,
        editorDocument: usableEditorDocument(a.editorDocument, a.src) }, editorView: true } : {}
    }),
  openImageEditorSrc: (src, onApply, name = 'image') => set({ editorSession: { src, name, onApply }, editorView: true }),
  closeImageEditor: () => set({ editorSession: null, editorView: false }),
  updateImageAsset: (id, src, width, height, editorDocument) => {
    invalidateImage(id) // drop the stale decoded image so the canvas re-decodes
    set((s) => ({
      doc: {
        ...s.doc,
        images: s.doc.images.map((i) => (i.id === id ? { ...i, src, width, height, editorDocument } : i)),
      },
    }))
  },
  setProjectsOpen: (v) => set({ projectsOpen: v }),
  setWelcomeOpen: (v) => set({ welcomeOpen: v }),
  setQuickStartOpen: (v) => set({ quickStartOpen: v }),
  setAiOpen: (v) => set({ aiOpen: v }),
  setAiRigOpen: (v) => set({ aiRigOpen: v }),
  setUseWithAiOpen: (v) => set({ useWithAiOpen: v }),
  pushToast: (message, kind = 'info', opts) =>
    set((s) => {
      // de-dupe by explicit id so a repeating failure updates one banner instead of stacking
      const id = opts?.id ?? uid()
      const rest = s.toasts.filter((t) => t.id !== id)
      return { toasts: [...rest, { id, message, kind, sticky: opts?.sticky, action: opts?.action }] }
    }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setHelpOpen: (v) => set({ helpOpen: v }),
  openFeedback: (kind = 'suggestion') => set({ feedbackOpen: true, feedbackKind: kind }),
  setFeedbackOpen: (v) => set({ feedbackOpen: v }),
  setPoserOpen: (v) => set({ poserOpen: v }),

  capturePose: (name) => {
    const s = get()
    const anim =
      s.mode === 'animate'
        ? s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
        : null
    const locals = resolveLocals(s.doc.bones, anim, s.playhead)
    const pose = snapshotPose(s.doc.bones, locals, name)
    set((st) => ({ doc: { ...st.doc, poses: [...(st.doc.poses ?? []), pose] } }))
  },

  applyPose: (id) =>
    set((s) => {
      const pose = (s.doc.poses ?? []).find((p) => p.id === id)
      if (!pose) return {}
      return {
        doc: {
          ...s.doc,
          bones: s.doc.bones.map((b) =>
            pose.locals[b.id] ? { ...b, setup: { ...pose.locals[b.id] } } : b,
          ),
        },
      }
    }),

  deletePose: (id) =>
    set((s) => ({ doc: { ...s.doc, poses: (s.doc.poses ?? []).filter((p) => p.id !== id) } })),

  renamePose: (id, name) =>
    set((s) => ({
      doc: {
        ...s.doc,
        poses: (s.doc.poses ?? []).map((p) => (p.id === id ? { ...p, name } : p)),
      },
    })),

  buildPosesAnimation: (poseIds, duration, loop) => {
    const s = get()
    const byId = new Map((s.doc.poses ?? []).map((p) => [p.id, p]))
    const poses = poseIds.map((pid) => byId.get(pid)).filter((p): p is NonNullable<typeof p> => !!p)
    if (!poses.length) return
    const anim = animationFromPoses(s.doc, poses, { name: 'pose animation', duration, loop })
    get().importAnimation(anim)
  },

  importAnimation: (anim) =>
    set((s) => ({
      doc: { ...s.doc, animations: [...s.doc.animations, anim] },
      activeAnimationId: anim.id,
      mode: 'animate',
      playhead: 0,
      playing: false,
    })),

  importLayers: (parts, mode, source) =>
    set((s) => {
      const m = mode ?? s.psdImportMode
      const images = [...s.doc.images]
      const slots = [...s.doc.slots]
      const bones = [...s.doc.bones]
      const perBone = m !== 'parts' // 'parts' = slots on root, no bones
      // newly-created layer bones + their absolute (root-relative) centres
      const newBones: Bone[] = []
      const centerOf = new Map<string, { x: number; y: number }>([['root', { x: 0, y: 0 }]])
      let order = slots.reduce((m, sl) => Math.max(m, sl.order), 0)
      // re-sync: existing image (from this same PSD, same layer name) → refresh art in place
      const existing = new Map<string, number>()
      if (source) images.forEach((im, i) => { if (im.psdSource === source) existing.set(im.name, i) })

      parts.layers.forEach((L) => {
        if (source && existing.has(L.name)) {
          const i = existing.get(L.name)!
          images[i] = { ...images[i], src: L.src, width: L.width, height: L.height }
          return // already in the rig — just refreshed its artwork
        }
        const imgId = uid()
        images.push({ id: imgId, name: L.name, src: L.src, width: L.width, height: L.height, psdSource: source })
        // PSD layer position → world coords (canvas centered at origin)
        const cx = L.x + L.width / 2 - parts.width / 2
        const cy = L.y + L.height / 2 - parts.height / 2
        let boneId = 'root'
        let offset: Transform = { ...IDENTITY_TRANSFORM, x: cx, y: cy }
        if (perBone) {
          // give the layer its own bone at the part's centre; the image sits on the bone
          boneId = uid()
          const bone: Bone = {
            id: boneId,
            name: L.name,
            parentId: 'root',
            length: 0,
            setup: { ...IDENTITY_TRANSFORM, x: cx, y: cy },
          }
          newBones.push(bone)
          centerOf.set(boneId, { x: cx, y: cy })
          offset = { ...IDENTITY_TRANSFORM }
        }
        slots.push({ id: uid(), name: L.name, boneId, imageId: imgId, offset, order: ++order })
      })

      if (m === 'rig' && newBones.length) {
        // wire up a hierarchy from the layer names; keep each bone's world position by
        // re-expressing its setup relative to its new parent's centre
        const parents = inferParents(newBones.map((b) => ({ id: b.id, name: b.name })))
        for (const b of newBones) {
          const pid = parents.get(b.id) ?? 'root'
          const pc = centerOf.get(pid) ?? { x: 0, y: 0 }
          const c = centerOf.get(b.id)!
          b.parentId = pid
          b.setup = { ...IDENTITY_TRANSFORM, x: c.x - pc.x, y: c.y - pc.y }
        }
      }
      bones.push(...newBones)
      return { doc: { ...s.doc, images, slots, bones }, mode: 'setup' as const }
    }),

  assembleParts: (parts) =>
    set((s) => {
      const a = assembleHumanoid(parts)
      return {
        doc: {
          ...s.doc,
          images: [...s.doc.images, ...a.images],
          slots: [...s.doc.slots, ...a.slots],
          bones: [...s.doc.bones, ...a.bones],
        },
        selectedBoneId: 'root',
        mode: 'setup' as const,
      }
    }),

  applySceneRig: (spec, bounds) =>
    set((s) => {
      // 1. record each slot's current world centre (before we replace the skeleton)
      const world0 = computeWorldMatrices(s.doc.bones, resolveLocals(s.doc.bones, null, 0))
      const slotCenter = new Map<string, [number, number]>()
      for (const slot of s.doc.slots) {
        const bw = slot.boneId ? world0.get(slot.boneId) : null
        if (bw) slotCenter.set(slot.id, applyToPoint(multiply(bw, transformToMatrix(slot.offset)), 0, 0))
      }
      // 2. build the new skeleton (normalized joint coords → world via bounds)
      const toWorld = (nx: number, ny: number) => ({ x: bounds.x + nx * bounds.w, y: bounds.y + ny * bounds.h })
      const specNames = new Set(spec.bones.map((b) => b.name))
      const idOf = new Map<string, string>([['root', 'root']])
      for (const b of spec.bones) idOf.set(b.name, uid())
      const worldOf = new Map<string, { x: number; y: number }>([['root', { x: 0, y: 0 }]])
      for (const b of spec.bones) worldOf.set(b.name, toWorld(b.x, b.y))
      const bones: Bone[] = [
        { id: 'root', name: 'root', parentId: null, length: 0, setup: { ...IDENTITY_TRANSFORM } },
      ]
      for (const b of spec.bones) {
        const parentName = b.parent && specNames.has(b.parent) ? b.parent : 'root'
        const wp = worldOf.get(b.name)!
        const pwp = worldOf.get(parentName)!
        bones.push({
          id: idOf.get(b.name)!,
          name: b.name,
          parentId: idOf.get(parentName)!,
          length: 0,
          setup: { ...IDENTITY_TRANSFORM, x: wp.x - pwp.x, y: wp.y - pwp.y },
        })
      }
      // 3. attach each existing slot to its assigned bone, preserving its world centre
      const worldNew = computeWorldMatrices(bones, resolveLocals(bones, null, 0))
      const assignOf = new Map((spec.assignments ?? []).map((a) => [a.part, a.bone]))
      const slots = s.doc.slots.map((slot) => {
        const boneName = assignOf.get(slot.name)
        const boneId = (boneName && idOf.get(boneName)) || 'root'
        const c = slotCenter.get(slot.id) ?? [0, 0]
        const [lx, ly] = applyToPoint(invert(worldNew.get(boneId)!), c[0], c[1])
        return { ...slot, boneId, offset: { ...slot.offset, x: lx, y: ly } }
      })

      const doc: SkeletonDoc = { ...s.doc, bones, slots, animations: [] }
      // auto mesh + weight SOFT parts (hair/cloth) so they deform; the rest stay rigid
      const SOFT_RE = /hair|cloth|cape|scarf|skirt|tail|ribbon|fabric|dress|coat|cloak|sash|drape|fur|feather|robe|wing|tassel/i
      const flexOf = new Map((spec.assignments ?? []).map((a) => [a.part, a.flex]))
      const byBoneId = new Map(bones.map((b) => [b.id, b]))
      const childrenOf = new Map<string, string[]>()
      for (const b of bones) {
        if (!b.parentId) continue
        const arr = childrenOf.get(b.parentId)
        if (arr) arr.push(b.id)
        else childrenOf.set(b.parentId, [b.id])
      }
      for (const slot of doc.slots) {
        const flex = flexOf.get(slot.name)
        if (!(flex === 'soft' || (flex == null && SOFT_RE.test(slot.name)))) continue
        const asset = doc.images.find((i) => i.id === slot.imageId)
        if (!asset) continue
        slot.mesh = makeGridMesh(asset, 5, 5)
        const cand = [slot.boneId]
        const bone = byBoneId.get(slot.boneId)
        if (bone?.parentId && bone.parentId !== 'root') cand.push(bone.parentId)
        cand.push(...(childrenOf.get(slot.boneId) ?? []))
        slot.mesh.weights = computeAutoWeights(doc, slot, 3, cand)
      }

      // auto-IK: pin each hand/foot with an IK target at its current position, so the
      // limbs are immediately poseable by dragging the target (and stay put if the body moves)
      const ik: IkConstraint[] = []
      for (const b of bones) {
        if (!b.parentId || b.parentId === 'root') continue
        if (!/hand|foot/i.test(b.name)) continue
        const w = worldNew.get(b.id)
        if (!w) continue
        ik.push({ id: uid(), name: `${b.name} IK`, boneId: b.id, x: w[4], y: w[5] })
      }
      if (ik.length) doc.ikConstraints = ik

      return {
        doc,
        activeAnimationId: null,
        bendFlip: {},
        poleTargets: {},
        selectedBoneId: 'root',
        mode: 'setup' as const,
      }
    }),

  createSkin: (name) => {
    const id = uid()
    set((s) => ({
      doc: {
        ...s.doc,
        skins: [
          ...(s.doc.skins ?? []),
          { id, name: name ?? `skin${(s.doc.skins?.length ?? 0) + 1}`, attachments: {} },
        ],
      },
      activeSkinId: id,
    }))
  },

  deleteSkin: (id) =>
    set((s) => ({
      doc: { ...s.doc, skins: (s.doc.skins ?? []).filter((sk) => sk.id !== id) },
      activeSkinId: s.activeSkinId === id ? null : s.activeSkinId,
    })),

  setActiveSkin: (id) => set({ activeSkinId: id }),

  renameSkin: (id, name) =>
    set((s) => ({
      doc: {
        ...s.doc,
        skins: (s.doc.skins ?? []).map((sk) => (sk.id === id ? { ...sk, name } : sk)),
      },
    })),

  selectPath: (id) => set({ selectedPathId: id }),

  addPath: (boneId) => {
    const id = uid()
    const points = [
      { x: -120, y: 0 },
      { x: -40, y: -60 },
      { x: 40, y: 60 },
      { x: 120, y: 0 },
    ]
    set((s) => ({
      doc: {
        ...s.doc,
        paths: [
          ...(s.doc.paths ?? []),
          { id, name: `path${(s.doc.paths?.length ?? 0) + 1}`, boneId, points },
        ],
      },
      selectedPathId: id,
      tool: 'path',
    }))
  },

  setPathPoint: (id, index, x, y) =>
    set((s) => ({
      doc: {
        ...s.doc,
        paths: (s.doc.paths ?? []).map((p) =>
          p.id === id
            ? { ...p, points: p.points.map((pt, i) => (i === index ? { x, y } : pt)) }
            : p,
        ),
      },
    })),

  addPathPoint: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        paths: (s.doc.paths ?? []).map((p) => {
          if (p.id !== id || p.points.length < 1) return p
          const last = p.points[p.points.length - 1]
          const prev = p.points[p.points.length - 2] ?? { x: last.x - 40, y: last.y }
          return {
            ...p,
            points: [...p.points, { x: last.x + (last.x - prev.x), y: last.y + (last.y - prev.y) }],
          }
        }),
      },
    })),

  insertPathPoint: (id, afterIndex, x, y) =>
    set((s) => ({
      doc: {
        ...s.doc,
        paths: (s.doc.paths ?? []).map((p) => {
          if (p.id !== id) return p
          const points = [...p.points]
          points.splice(afterIndex + 1, 0, { x, y })
          return { ...p, points }
        }),
      },
    })),
  deletePathPoint: (id, index) =>
    set((s) => ({
      doc: {
        ...s.doc,
        paths: (s.doc.paths ?? []).map((p) =>
          p.id === id && p.points.length > 2 ? { ...p, points: p.points.filter((_, i) => i !== index) } : p,
        ),
      },
    })),

  deletePath: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        paths: (s.doc.paths ?? []).filter((p) => p.id !== id),
        pathConstraints: (s.doc.pathConstraints ?? []).filter((c) => c.pathId !== id),
      },
      selectedPathId: null,
    })),

  addPathConstraint: (boneId, pathId) => {
    const id = uid()
    set((s) => ({
      doc: {
        ...s.doc,
        pathConstraints: [
          ...(s.doc.pathConstraints ?? []),
          {
            id,
            name: `constraint${(s.doc.pathConstraints?.length ?? 0) + 1}`,
            boneId,
            pathId,
            position: 0.5,
            rotateToTangent: true,
          },
        ],
      },
    }))
  },

  deletePathConstraint: (id) =>
    set((s) => ({
      doc: {
        ...s.doc,
        pathConstraints: (s.doc.pathConstraints ?? []).filter((c) => c.id !== id),
      },
    })),

  setConstraintRotateToTangent: (id, v) =>
    set((s) => ({
      doc: {
        ...s.doc,
        pathConstraints: (s.doc.pathConstraints ?? []).map((c) =>
          c.id === id ? { ...c, rotateToTangent: v } : c,
        ),
      },
    })),

  setConstraintPosition: (id, position) => {
    const s = get()
    const p = Math.max(0, Math.min(1, position))
    if (s.mode === 'setup') {
      set((st) => ({
        doc: {
          ...st.doc,
          pathConstraints: (st.doc.pathConstraints ?? []).map((c) =>
            c.id === id ? { ...c, position: p } : c,
          ),
        },
      }))
    } else if (s.recording) {
      writeConstraintKey(set, get, id, p)
    }
  },

  deleteConstraintKey: (constraintId, time) =>
    set((s) => mapActiveAnim(s, (anim) => {
      const tracks = { ...(anim.constraintTracks ?? {}) }
      const track = tracks[constraintId]
      if (!track) return anim
      const keys = track.keys.filter((k) => Math.abs(k.time - time) > EPS)
      if (keys.length) tracks[constraintId] = { ...track, keys }
      else delete tracks[constraintId]
      return { ...anim, constraintTracks: tracks }
    })),

  loadExample: async () => {
    // the bundled Cat character (loaded from public/cat.json, async)
    const projectId = get().projectId
    const initialDoc = get().doc
    const doc = await loadCatDoc()
    if (get().projectId !== projectId || get().doc !== initialDoc || get().editorSession) return false
    doc.exampleSource = 'cat'
    addCatAutosway(doc) // give the tail + ears springs so the example shows off autosway
    get().loadDoc(doc) // new identity, save target and skin; preserve the outgoing project
    set({
      doc,
      selectedBoneId: 'root',
      selectedSlotId: null,
      selectedSlotIds: [],
      activeAnimationId: doc.animations[0]?.id ?? null,
      mode: doc.animations.length ? 'animate' : 'setup',
      playhead: 0,
      playing: doc.animations.length > 0, // autoplay the idle so it reads as alive
      recording: true,
      fitNonce: ++fitSeq,
    })
    return true
  },

  loadIdleTemplate: () => {
    void get().loadExample()
  },

  loadMonkeyExample: async () => {
    // the bundled Monkey character — a complete hand-rigged doc (public/MonkeyBones.json) with
    // its own skeleton + idle, so it loads as-is (no auto-rig step).
    const projectId = get().projectId
    const initialDoc = get().doc
    const doc = await loadMonkeyDoc()
    if (get().projectId !== projectId || get().doc !== initialDoc || get().editorSession) return false
    if (!doc) {
      get().pushToast('Could not load the Monkey example. Check your connection and try again.', 'error')
      return false
    }
    doc.exampleSource = 'monkey'
    get().loadDoc(doc)
    set({
      doc,
      selectedBoneId: 'root',
      selectedSlotId: null,
      selectedSlotIds: [],
      activeAnimationId: doc.animations[0]?.id ?? null,
      mode: doc.animations.length ? 'animate' : 'setup',
      playhead: 0,
      playing: doc.animations.length > 0,
      recording: true,
      fitNonce: ++fitSeq,
    })
    return true
  },

  loadNoirExample: async () => {
    // the bundled Noir character — a donated real production rig (public/noir.json):
    // weighted meshes, bust springs, smoke, three clips. Loads as-is.
    const projectId = get().projectId
    const initialDoc = get().doc
    const doc = await loadNoirDoc()
    if (get().projectId !== projectId || get().doc !== initialDoc || get().editorSession) return false
    if (!doc) {
      get().pushToast('Could not load the Noir example. Check your connection and try again.', 'error')
      return false
    }
    doc.exampleSource = 'noir'
    get().loadDoc(doc)
    set({
      doc,
      selectedBoneId: 'root',
      selectedSlotId: null,
      selectedSlotIds: [],
      activeAnimationId: doc.animations[0]?.id ?? null,
      mode: doc.animations.length ? 'animate' : 'setup',
      playhead: 0,
      playing: doc.animations.length > 0,
      recording: true,
      fitNonce: ++fitSeq,
    })
    return true
  },

  loadMeshSwapExample: () => {
    // a code-built demo of per-attachment meshes: one slot swaps between three deformable meshes
    const doc = buildMeshSwapDemo()
    doc.exampleSource = 'mesh-swap'
    get().loadDoc(doc)
    set({
      doc,
      selectedBoneId: null,
      selectedSlotId: doc.slots[0]?.id ?? null,
      selectedSlotIds: doc.slots[0] ? [doc.slots[0].id] : [],
      activeAnimationId: doc.animations[0]?.id ?? null,
      mode: 'animate',
      playhead: 0,
      playing: true,
      recording: false,
      welcomeOpen: false,
      fitNonce: ++fitSeq,
    })
  },

  loadSlotSymbol: (kind = 'gem') => {
    // a procedural slot symbol (idle / land / anticipation / win) — a stake-engine symbol demo
    const doc = buildSlotSymbolDoc(kind)
    if (kind === 'gem' || kind === 'coin' || kind === 'seven' || kind === 'bell' || kind === 'cherry') doc.exampleSource = kind
    get().loadDoc(doc)
    const win = doc.animations.find((a) => a.name === 'win') ?? doc.animations[0]
    set({
      doc,
      selectedBoneId: 'symbol',
      selectedSlotId: null,
      selectedSlotIds: [],
      activeAnimationId: win?.id ?? null,
      mode: doc.animations.length ? 'animate' : 'setup',
      playhead: 0,
      playing: doc.animations.length > 0,
      recording: true,
      fitNonce: ++fitSeq,
    })
  },

  loadBlankSymbol: (size = 256) => {
    const doc = buildBlankSymbol(size)
    doc.exampleSource = 'blank'
    get().loadDoc(doc)
    set({
      doc,
      selectedBoneId: 'symbol',
      selectedSlotId: 's-body',
      selectedSlotIds: ['s-body'],
      activeAnimationId: doc.animations[0]?.id ?? null,
      mode: 'setup' as const, // start in setup so the user can swap the placeholder art
      playhead: 0,
      playing: false,
      recording: true,
      fitNonce: ++fitSeq,
    })
  },

  addFx: (id, opts) =>
    set((s) => {
      const { doc, animId } = applyFx(s.doc, id, opts)
      return { doc, activeAnimationId: animId, mode: 'animate' as const, playhead: 0, playing: true, recording: true }
    }),
  addFxRecipe: (id, tint) => set((s) => {
    const { doc, animId } = applyFxRecipe(s.doc, id, tint)
    return { doc, activeAnimationId: animId, mode: 'animate' as const, playhead: 0, playing: true, recording: true }
  }),
  removeFx: (id) => set((s) => ({ doc: removeFxDoc(s.doc, id) })),
  clearFx: () => set((s) => ({ doc: clearFxDoc(s.doc) })),

  applyTheme: async (themeId) => {
    const prev = get().doc
    const next = await applyThemeToDoc(prev, themeId)
    // recolouring rewrites image.src in place (same id) — drop stale decoded images so it shows now
    const before = new Map(prev.images.map((i) => [i.id, i.src]))
    for (const im of next.images) if (before.get(im.id) !== im.src) invalidateImage(im.id)
    set({ doc: next })
  },
  clearTheme: () =>
    set((s) => {
      const next = clearThemeFromDoc(s.doc)
      const before = new Map(s.doc.images.map((i) => [i.id, i.src]))
      for (const im of next.images) if (before.get(im.id) !== im.src) invalidateImage(im.id)
      return { doc: next }
    }),
}))

// dev-only: expose the store for debugging in the browser console
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __store: typeof useStore }).__store = useStore
}

// ---- internal helpers ----

type SetFn = (fn: (s: EditorState) => Partial<EditorState>) => void
type GetFn = () => EditorState

/** Drop any deform tracks for a slot whose mesh topology just changed. */
/** After a problem fix rewrites the doc, drop any selection/active-animation that the
 * fix may have removed so the rest of the UI stays consistent. */
function reconcileAfterFix(s: EditorState, doc: SkeletonDoc): Partial<EditorState> {
  const animOk = doc.animations.some((a) => a.id === s.activeAnimationId)
  const boneOk = doc.bones.some((b) => b.id === s.selectedBoneId)
  const slotOk = doc.slots.some((sl) => sl.id === s.selectedSlotId)
  return {
    doc,
    activeAnimationId: animOk ? s.activeAnimationId : (doc.animations[0]?.id ?? null),
    selectedBoneId: boneOk ? s.selectedBoneId : null,
    selectedSlotId: slotOk ? s.selectedSlotId : null,
    selectedSlotIds: s.selectedSlotIds.filter((id) => doc.slots.some((sl) => sl.id === id)),
  }
}

function clearDeformFor(doc: SkeletonDoc, key: string): SkeletonDoc {
  return {
    ...doc,
    animations: doc.animations.map((a) => {
      if (!a.deformTracks?.[key]) return a
      const tracks = { ...a.deformTracks }
      delete tracks[key]
      return { ...a, deformTracks: tracks }
    }),
  }
}

// ---- per-attachment mesh editing helpers ----
// The image whose mesh the editor targets for a slot. The chosen `editAttachmentId` is normalised
// so the setup image (or none) returns null — meaning the slot's primary `mesh`.
function editImgFor(slot: Slot | undefined, editAttachmentId: string | null): string | null {
  if (!slot || !editAttachmentId || editAttachmentId === slot.imageId) return null
  return editAttachmentId
}
/** Write `mesh` to the slot's setup `mesh` (img null) or its per-attachment `meshes[img]`. */
function writeSlotMesh(slot: Slot, img: string | null, mesh: Mesh): Slot {
  if (img == null) return { ...slot, mesh }
  return { ...slot, meshes: { ...slot.meshes, [img]: mesh } }
}
/** Remove a slot's setup mesh (img null) or one of its per-attachment meshes. */
function dropSlotMesh(slot: Slot, img: string | null): Slot {
  if (img == null) { const { mesh: _drop, ...rest } = slot; return rest }
  const meshes = { ...slot.meshes }
  delete meshes[img]
  return { ...slot, meshes: Object.keys(meshes).length ? meshes : undefined }
}

/** Insert/replace a draw-order key (full back-to-front slot-id list) at `time` in an animation. */
function writeDrawOrderKey(a: Animation, time: number, order: string[]): Animation {
  const t = Math.max(0, Math.min(a.duration, time))
  const keys = [...(a.drawOrderTrack?.keys ?? [])]
  const idx = keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
  if (idx >= 0) keys[idx] = { time: t, order }
  else keys.push({ time: t, order })
  keys.sort((p, q) => p.time - q.time)
  return { ...a, drawOrderTrack: { keys } }
}

function mapActiveAnim(
  s: EditorState,
  fn: (a: Animation) => Animation,
): Partial<EditorState> {
  return {
    doc: {
      ...s.doc,
      animations: s.doc.animations.map((a) =>
        a.id === s.activeAnimationId ? fn(a) : a,
      ),
    },
  }
}

function sampleCurrent(
  keys: { time: number; value: Transform }[],
  time: number,
): Transform {
  if (!keys.length) return { ...IDENTITY_TRANSFORM }
  let best = keys[0]
  for (const k of keys) if (k.time <= time + EPS) best = k
  return best.value
}

function writeConstraintKey(set: SetFn, get: GetFn, constraintId: string, position: number) {
  set((st) =>
    mapActiveAnim(st, (a) => {
      const t = Math.max(0, Math.min(a.duration, st.playhead))
      const tracks = { ...(a.constraintTracks ?? {}) }
      const track = tracks[constraintId] ?? { constraintId, keys: [] }
      const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
      let keys
      if (idx >= 0) {
        keys = track.keys.map((k, i) => (i === idx ? { ...k, position } : k))
      } else {
        keys = [...track.keys, { time: t, position, easing: 'linear' as const }]
      }
      keys.sort((p, q) => p.time - q.time)
      tracks[constraintId] = { constraintId, keys }
      return { ...a, constraintTracks: tracks }
    }),
  )
}

function writeDeformKey(
  set: SetFn,
  get: GetFn,
  slotId: string,
  index: number,
  x: number,
  y: number,
) {
  const s = get()
  const slot = s.doc.slots.find((sl) => sl.id === slotId)
  const img = editImgFor(slot, s.editAttachmentId)
  const mesh = meshForImage(slot, img)
  if (!slot || !mesh) return
  const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
  if (!anim) return
  const key = deformTrackKey(slot, img)
  // base = current effective vertices at the playhead, with the dragged one moved
  const base = resolveDeform(anim, key, s.playhead, mesh.vertices)
  const vertices = base.map((v, i) => (i === index ? { x, y } : { ...v }))
  set((st) =>
    mapActiveAnim(st, (a) => {
      const t = Math.max(0, Math.min(a.duration, st.playhead))
      const tracks = { ...(a.deformTracks ?? {}) }
      const track = tracks[key] ?? { slotId, imageId: img ?? undefined, keys: [] }
      const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
      let keys
      if (idx >= 0) {
        keys = track.keys.map((k, i) => (i === idx ? { ...k, vertices } : k))
      } else {
        keys = [...track.keys, { time: t, vertices, easing: 'linear' as const }]
      }
      keys.sort((p, q) => p.time - q.time)
      tracks[key] = { slotId, imageId: img ?? undefined, keys }
      return { ...a, deformTracks: tracks }
    }),
  )
}

function writeDeformKeyMany(
  set: SetFn,
  get: GetFn,
  slotId: string,
  edits: { index: number; x: number; y: number }[],
) {
  const s = get()
  const slot = s.doc.slots.find((sl) => sl.id === slotId)
  const img = editImgFor(slot, s.editAttachmentId)
  const mesh = meshForImage(slot, img)
  if (!slot || !mesh) return
  const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
  if (!anim) return
  const key = deformTrackKey(slot, img)
  const base = resolveDeform(anim, key, s.playhead, mesh.vertices)
  const m = new Map(edits.map((e) => [e.index, e]))
  const vertices = base.map((v, i) => {
    const e = m.get(i)
    return e ? { x: e.x, y: e.y } : { ...v }
  })
  set((st) =>
    mapActiveAnim(st, (a) => {
      const t = Math.max(0, Math.min(a.duration, st.playhead))
      const tracks = { ...(a.deformTracks ?? {}) }
      const track = tracks[key] ?? { slotId, imageId: img ?? undefined, keys: [] }
      const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
      let keys
      if (idx >= 0) keys = track.keys.map((k, i) => (i === idx ? { ...k, vertices } : k))
      else keys = [...track.keys, { time: t, vertices, easing: 'linear' as const }]
      keys.sort((p, q) => p.time - q.time)
      tracks[key] = { slotId, imageId: img ?? undefined, keys }
      return { ...a, deformTracks: tracks }
    }),
  )
}

/** Promote the parts-on-root Monkey into a real articulated skeleton: a spine/head chain, two
 *  3-bone arms (the staff rides the right hand), a 6-bone sprung tail whose pieces are MESHED +
 *  weighted to the chain so it waves fluidly, and a meshed legs piece over hip + left/right leg
 *  bones. Bone pivots are read from the actual part centres, so it survives small re-exports.
 *  Mutates in place; no-ops if the doc already has a skeleton. */
function buildMonkeyRig(doc: SkeletonDoc) {
  if (doc.bones.length > 1) return // already rigged (e.g. re-exported with bones)
  const byName = (name: string) => doc.slots.find((s) => s.name === name)
  // for duplicate names (the two Tail_part2), pick the slot nearest a position
  const near = (name: string, x: number, y: number) => {
    const c = doc.slots.filter((s) => s.name === name)
    return c.length <= 1 ? c[0] : c.sort((a, b) => Math.hypot(a.offset.x - x, a.offset.y - y) - Math.hypot(b.offset.x - x, b.offset.y - y))[0]
  }
  const at = (s: Slot | undefined, fb: { x: number; y: number }) => (s ? { x: s.offset.x, y: s.offset.y } : fb)
  const legsC = at(byName('legs'), { x: 38, y: 333 })
  // bone pivots in world (root) space, taken from the relevant part's centre
  const W: Record<string, { x: number; y: number }> = {
    root: { x: 0, y: 0 },
    torso: at(byName('Torso'), { x: 42, y: -16 }),
    head: at(byName('head'), { x: 47, y: -216 }),
    armRU: at(byName('Right_shoulder'), { x: -124, y: -3 }),
    armRF: at(byName('right_wrist'), { x: -198, y: 93 }),
    armRH: at(byName('right_hand'), { x: -321, y: 84 }),
    armLU: at(byName('right_shoulder'), { x: 191, y: -15 }), // mislabeled in the PSD: this is screen-right = character's LEFT
    armLF: at(byName('left_wrist'), { x: 219, y: 95 }),
    armLH: at(byName('left_hand'), { x: 155, y: 198 }),
    hips: { x: legsC.x, y: legsC.y - 150 }, // waist, above the legs centre
    legL: { x: legsC.x - 78, y: legsC.y + 70 }, // lower-left leg (screen-left)
    legR: { x: legsC.x + 78, y: legsC.y + 70 }, // lower-right leg
  }
  const spec: { id: string; name: string; parent: string; spring?: Bone['spring'] }[] = [
    { id: 'torso', name: 'torso', parent: 'root' },
    { id: 'head', name: 'head', parent: 'torso' },
    { id: 'armRU', name: 'arm_R_upper', parent: 'torso' },
    { id: 'armRF', name: 'arm_R_fore', parent: 'armRU' },
    { id: 'armRH', name: 'arm_R_hand', parent: 'armRF' },
    { id: 'armLU', name: 'arm_L_upper', parent: 'torso' },
    { id: 'armLF', name: 'arm_L_fore', parent: 'armLU' },
    { id: 'armLH', name: 'arm_L_hand', parent: 'armLF' },
    { id: 'hips', name: 'hips', parent: 'root' },
    { id: 'legL', name: 'leg_L', parent: 'hips' },
    { id: 'legR', name: 'leg_R', parent: 'hips' },
  ]
  // --- tail: a 6-bone chain sampled along a Catmull-Rom curve through the 3 tail pieces ---
  type P = { x: number; y: number }
  const tBase = at(near('Tail_part2', 256, 285), { x: 256, y: 285 })
  const tMid = at(near('Tail_part2', 309, 232), { x: 309, y: 232 })
  const tTip = at(byName('Tail_end'), { x: 384, y: 92 })
  const cr = (p0: P, p1: P, p2: P, p3: P, t: number): P => {
    const t2 = t * t, t3 = t2 * t
    const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
    return { x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) }
  }
  const ph0: P = { x: 2 * tBase.x - tMid.x, y: 2 * tBase.y - tMid.y }
  const ph3: P = { x: 2 * tTip.x - tMid.x, y: 2 * tTip.y - tMid.y }
  const TAILN = 6
  const tailPts: P[] = []
  for (let i = 0; i < TAILN; i++) {
    const u = i / (TAILN - 1)
    tailPts.push(u <= 0.5 ? cr(ph0, tBase, tMid, tTip, u * 2) : cr(tBase, tMid, tTip, ph3, (u - 0.5) * 2))
  }
  const tailIds: string[] = []
  for (let i = 0; i < TAILN; i++) {
    const id = 'tail' + (i + 1)
    tailIds.push(id)
    W[id] = tailPts[i]
    spec.push({ id, name: id, parent: i === 0 ? 'torso' : 'tail' + i })
  }

  // create bones — point bones (rotation 0, length 0); the auto-weighter uses nearest-bone distance
  for (const b of spec) {
    const p = W[b.parent]
    const bone: Bone = { id: b.id, name: b.name, parentId: b.parent, length: 0, setup: { ...IDENTITY_TRANSFORM, x: W[b.id].x - p.x, y: W[b.id].y - p.y } }
    if (b.spring) bone.spring = b.spring
    doc.bones.push(bone)
  }

  // attach each part to its bone, keeping its on-screen position (offset becomes part - bone)
  const assign = (s: Slot | undefined, boneId: string) => {
    if (!s) return
    const w = W[boneId]
    s.boneId = boneId
    s.offset = { ...s.offset, x: s.offset.x - w.x, y: s.offset.y - w.y }
  }
  assign(byName('Torso'), 'torso')
  assign(byName('scarf'), 'torso')
  for (const n of ['head', 'Hair', 'Hair copy', 'right_eye', 'left_eye', 'right_eye_closed', 'left_eye_closed', 'right_brow', 'left_brow', 'Inside_Eye_filler', 'smile']) assign(byName(n), 'head')
  assign(byName('Right_shoulder'), 'armRU'); assign(byName('right_wrist'), 'armRF'); assign(byName('right_hand'), 'armRH'); assign(byName('staff'), 'armRH')
  assign(byName('right_shoulder'), 'armLU'); assign(byName('left_wrist'), 'armLF'); assign(byName('left_hand'), 'armLH')

  // legs: bound to the hips bone (rigid for now — poseable as a unit)
  assign(byName('legs'), 'hips')

  // tail pieces: each rigidly bound to its nearest chain bone (the chain is keyframe-swayed)
  for (const s of [near('Tail_part2', 256, 285), near('Tail_part2', 309, 232), byName('Tail_end')]) {
    if (!s) continue
    let bi = 0, bd = Infinity
    tailPts.forEach((p, i) => { const d = Math.hypot(p.x - s.offset.x, p.y - s.offset.y); if (d < bd) { bd = d; bi = i } })
    assign(s, tailIds[bi])
  }
}

/** Give the Monkey example a lively idle (breathing torso, head bob, gentle arm sway — the tail
 *  auto-sways via its springs) + an eye blink. Falls back to a root bob if it isn't rigged.
 *  Name/bone-based so it works whatever the imported ids are. Mutates in place. */
function addMonkeyAnimations(doc: SkeletonDoc) {
  const T = (p: Partial<Transform> = {}): Transform => ({ ...IDENTITY_TRANSFORM, ...p })
  const K = (time: number, value: Transform, easing: Easing = 'easeInOut'): Keyframe => ({ time, value, easing })
  const has = (id: string) => doc.bones.some((b) => b.id === id)
  const dur = 3.4
  const tracks: Record<string, BoneTrack> = {}
  if (has('torso')) tracks.torso = { boneId: 'torso', keys: [K(0, T()), K(dur * 0.5, T({ y: -5, scaleX: 0.994, scaleY: 1.015 })), K(dur, T())] }
  if (has('head')) tracks.head = { boneId: 'head', keys: [K(0, T()), K(dur * 0.5, T({ y: -3, rotation: 1.4 })), K(dur, T())] }
  if (has('armRU')) tracks.armRU = { boneId: 'armRU', keys: [K(0, T()), K(dur * 0.5, T({ rotation: 2.5 })), K(dur, T())] }
  if (has('armLU')) tracks.armLU = { boneId: 'armLU', keys: [K(0, T()), K(dur * 0.5, T({ rotation: -2.5 })), K(dur, T())] }
  // tail: a keyframed travelling wave (5 samples of a sine, phase-shifted down the chain so it
  // loops seamlessly). Deterministic — no springs/physics.
  const tailBones = doc.bones.filter((b) => /^tail\d+$/.test(b.id)).sort((a, b) => a.id.localeCompare(b.id))
  tailBones.forEach((b, i) => {
    const amp = 3 + i * 1.6, phase = i * 0.6
    const rot = (u: number) => amp * Math.sin(u * Math.PI * 2 - phase)
    tracks[b.id] = { boneId: b.id, keys: [0, 0.25, 0.5, 0.75, 1].map((u) => K(u * dur, T({ rotation: rot(u) }))) }
  })
  if (!Object.keys(tracks).length) tracks.root = { boneId: 'root', keys: [K(0, T()), K(dur * 0.5, T({ y: -6, scaleX: 0.992, scaleY: 1.016 })), K(dur, T())] }
  let idle = doc.animations?.find((a) => /idle/i.test(a.name))
  if (idle) idle.tracks = { ...idle.tracks, ...tracks }
  else { idle = { id: 'idle', name: 'idle', duration: dur, tracks }; doc.animations = [...(doc.animations ?? []), idle] }
  // resting face: open eyes shown, closed eyes hidden. (Blink temporarily removed — the
  // attachment-swap kept causing eye-render glitches; re-add once we can confirm it on a live view.)
  for (const o of doc.slots.filter((s) => /eye/i.test(s.name) && !/closed|brow|filler|inside/i.test(s.name))) o.hidden = false
  for (const c of doc.slots.filter((s) => /eye/i.test(s.name) && /closed/i.test(s.name))) c.hidden = true
}

/** Give the example Cat some autosway so it reads as alive: springs on the tail + ears,
 *  plus a light global wind. Mutates the freshly-loaded doc in place. */
function addCatAutosway(doc: SkeletonDoc) {
  const set = (id: string, spring: { stiffness: number; damping: number; gravity: number; wind: number }) => {
    const b = doc.bones.find((bn) => bn.id === id)
    if (b) b.spring = spring
  }
  // a whip: stiffer, controlled base (low overshoot) → looser, lively tip (more follow-through)
  set('tail1', { stiffness: 9, damping: 4.0, gravity: 0, wind: 0.9 }) // ~6% overshoot, controlled
  set('tail2', { stiffness: 6.5, damping: 2.8, gravity: 0, wind: 1 }) // ~13% overshoot, loose tip
  // ears: a quick, subtle bob — much less bouncy than a tail
  set('earBoneL', { stiffness: 14, damping: 4.6, gravity: 0, wind: 0.6 }) // ~8% overshoot
  set('earBoneR', { stiffness: 14, damping: 4.6, gravity: 0, wind: 0.6 })
  doc.wind = { strength: 6, speed: 0.45 }

  // Rest the idle face on a neutral mouth (it used to pin a big toothy "smile teeth"). The "talk"
  // clip keeps its own lip-sync mouth track.
  const mouth = doc.slots.find((s) => s.name === 'mouth')
  const neutral = doc.images.find((i) => i.name === 'neutral_mouth')
  const idle = doc.animations.find((a) => /idle/i.test(a.name))
  if (mouth && neutral && idle) {
    idle.attachmentTracks = {
      ...(idle.attachmentTracks ?? {}),
      [mouth.id]: { slotId: mouth.id, keys: [{ time: 0, imageId: neutral.id }] },
    }
  }
  // The cheek-puff slots ship hidden; switch them on so the example reads the same (cheeks visible)
  // in the editor AND the export for every future user.
  for (const nm of ['cheek_L', 'cheek_R']) {
    const sl = doc.slots.find((s) => s.name === nm)
    if (sl) sl.hidden = false
  }
}

function writeKeyframe(
  set: SetFn,
  get: GetFn,
  boneId: string,
  time: number,
  value: Transform,
) {
  set((s) =>
    mapActiveAnim(s, (anim) => {
      const t = Math.max(0, Math.min(anim.duration, time))
      const track = anim.tracks[boneId] ?? { boneId, keys: [] }
      const idx = track.keys.findIndex((k) => Math.abs(k.time - t) <= EPS)
      let keys
      if (idx >= 0) {
        keys = track.keys.map((k, i) =>
          i === idx ? { ...k, value: { ...value } } : k,
        )
      } else {
        // new keys adopt the "last chosen" curve (defaults to linear)
        const ease = get().defaultEasing
        const newKey: import('./types').Keyframe = { time: t, value: { ...value }, easing: ease }
        if (ease === 'bezier') newKey.bezier = get().defaultBezier ?? [0.42, 0, 0.58, 1]
        keys = [...track.keys, newKey]
      }
      keys.sort((a, b) => a.time - b.time)
      return { ...anim, tracks: { ...anim.tracks, [boneId]: { boneId, keys } } }
    }),
  )
}

// dev-only: expose the live store for eval-driven verification (mirrors __importSpine)
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __store: unknown }).__store = useStore
}
