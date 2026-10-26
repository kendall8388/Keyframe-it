// window.keyframe — a small, stable scripting surface for AI agents (Claude-in-Chrome,
// Cowork, Playwright scripts, power users). Canvas apps are opaque to browser agents: there is
// no DOM to read and dragging pixels is slow and error-prone. This API lets an agent read the
// document as JSON and pose/key bones numerically instead.
//
// Design rules: name-based (no internal ids), every method returns plain JSON-safe data,
// mutations return { ok } / { ok:false, error } instead of throwing, and `help()` makes the
// whole surface discoverable from the console. Also described in public/llms.txt.
import { useStore } from './store'
import { createAgentWorkflow } from './agentWorkflow'
import { openAgentExample } from './agentExamples'
import { prepareBoneBetween, inspectRig as inspectSetupRig } from './agentRig'
import { validateTransform } from './agentAnimation'
import { flushHistory, undo as historyUndo, redo as historyRedo } from './history'
import { poseWorld, resolveLocals } from './engine/pose'
import { DEFAULT_SPRING } from './engine/physics'
import { applyToPoint, invert } from './math'
import type { SkeletonDoc, SpringConfig, Transform } from './types'

type Result = { ok: true } | { ok: false; error: string }
const OK: Result = { ok: true }
const err = (error: string): Result => ({ ok: false, error })
const r2 = (n: number) => Math.round(n * 100) / 100

const HELP: Record<string, string> = {
  'ready() / sessionInfo()': 'await restored projects before acting; project ID, revision, and supported capabilities',
  'listProjects() / saveProject() / openProject(id)': 'async — list, commit or reopen projects in this browser profile',
  'buildAnimation({name,duration,fps?,loop?,replace?,poses:[{time,bones:{name:transform},easing?,bezier?}]}, {projectId?,revision?})': 'atomically build a clip. Absolute local values; omitted channels carry forward from setup. loop:true closes to the first pose. FPS is project-wide. Existing names require replace:true',
  'configureAnimation(name, {duration?,fps?}, {projectId?,revision?})': 'set duration and project FPS; rejects shortening past existing keys/events',
  'inspectAnimation(name?, {samples?})': 'async — loop transform discontinuities, hidden parts, document problems; warnings can be intentional',
  'renderContactSheet(name?, {samples?,size?})': 'async — labelled PNG of 2–24 poses in one camera, including both loop endpoints; reports blank frames and possible clipping',
  'exportArtifact({format:"project"|"gif"|"spine",animation?,version?,binary?,fps?,size?,download?})': 'async — finished file as artifact data; MCP saves it and returns a file link. Project JSON keeps editable image layers',
  'getImageLayers(asset) / getImageLayerPng(asset,id)': 'inspect layer IDs, editable text, locks and bottom-to-top order; PNG returns actual pixels',
  'editImageLayers(asset, operations[], {projectId?,revision?})': 'async atomic layer batch: add {name,src OR text}, update {id,patch}, move {id,targetId,above}, delete {id}. Full TextMeta for new text; updates merge text properties. Locked content requires unlock first; refuses an open human image-editor session',
  'help()': 'this list',
  'describe()': 'app + project overview: mode, animation, playhead, counts',
  'getState()': 'full document as JSON: bones, slots, animations, selection',
  'getBone(name)': "one bone's setup values, current local pose and world position/rotation",
  'getWorldTransforms()': 'every bone\'s world x/y/rotation at the current mode+playhead — verify poses without screenshots',
  'selectBone(name)': 'select a bone (shows it in the Inspector)',
  'poseBone(name, {x?,y?,rotation?,scaleX?,scaleY?})': 'set bone values. Setup mode edits the rig; animate mode KEYS the pose at the playhead',
  'applyPose({bone: patch, ...}, {time?})': 'set MANY bones in one call (one undo step); time moves the playhead first — one call per animation frame',
  'renderFrame({time?, animation?, size?})': 'async — a PNG data URL of the posed character (no UI). LOOK at your pose, then adjust',
  'renderClip(animName?, {fps?, size?})': 'async — an animated-GIF data URL of a whole clip. Judge MOTION, not just poses',
  'checkpoint(label?)': 'snapshot the document; try things, then revertTo() if they did not work',
  'listCheckpoints() / revertTo(idOrLabel)': 'list snapshots / restore one (itself undoable)',
  'keyBone(name)': 'insert a keyframe for the bone at the playhead (current pose)',
  'deleteKey(name, time)': 'remove that bone keyframe',
  'getKeys(animName?)': "EVERY keyframe of an animation: per-bone transforms PLUS per-part slotTracks (colour incl. alpha, image swaps, deform), drawOrder and events. A part mysteriously invisible? Look for an alpha-0 colour key here",
  'tintPart(partName, {r,g,b,a}|null, {time?, easing?})': "RGBA multiply tint, each 0..1. Setup = static tint (null clears); animate KEYS it at the playhead (fades, hit-flashes). easing:'step' HOLDS the colour until the next key — blinking lights",
  'deleteColorKey(partName, time)': "remove one colour key from the active clip",
  'clearColorTrack(partName)': "remove a part's whole tint track from the active clip — the rescue when stray colour keys hide a part",
  'rigGuide()': 'read before rigging: setup-world coordinates, connected joint chains, props, and visual verification',
  'addBoneBetween(parentName, {name,start:{x,y},end:{x,y}}, {projectId?,revision?})': 'preferred for rigging: create one correctly aimed joint-to-joint bone in WORLD setup coordinates, atomically. Preserves artwork and project identity; computes local angle/length under transformed parents',
  'inspectRig({anatomy?:"generic"|"humanoid"}) / renderRig({size?,labels?})': 'measure setup bone endpoints and advisory alignment issues; render the actual skeleton over artwork. Check this before meshing or animation',
  'addBone(parentName, {name?,x?,y?,rotation?,length?})': 'low-level: PARENT-LOCAL coordinates/degrees. Omitted rotation is 0 and points along the parent X axis, not along a limb. Prefer addBoneBetween with world joint positions',
  'splitBone(name, t?)': 'split a bone into two segments at fraction t (default 0.5) — inserts a joint mid-bone. Returns the new bone name',
  'setBoneEndpoints(name, {start?,end?,keepChildren?})': 'reposition a bone by WORLD start/end points {x,y}; children keep their world placement unless keepChildren:false',
  'reparentBone(name, newParentName)': 'move a bone under a new parent, keeping its world placement',
  'renameBone(name, newName)': 'rename a bone',
  'setBoneLength(name, length)': "set a bone's length (px)",
  'deleteBone(name)': 'delete a bone AND its child bones. Parts survive: they reattach to the parent bone, keeping their world placement',
  "setMode('setup'|'animate')": 'switch editor mode',
  'setActiveAnimation(name)': 'switch clip by name',
  'createAnimation(name)': 'new empty clip (returns its name)',
  'listMotionPresets()': 'ready-made moves (idle, walk, run, jump, attack, hit, knockout, bounce, pulse, float, wobble, spin), which ones this rig can do, and the bones detected per body part',
  "applyMotionPreset(id, {facing?: 1|-1, strength?, speed?, name?, roles?})": 'add a preset as a NEW clip of ordinary keyframes (one undo step), then inspect it with renderClip and refine. roles overrides the detected bone per part, by bone NAME: {thighA:"leg_front", …}',
  'setPlayhead(seconds)': 'move the playhead',
  'play() / pause()': 'toggle playback',
  'undo() / redo()': 'history',
  "loadExample('noir'|'monkey'|'cat'|'gem'|'coin'|'seven'|'bell'|'cherry', {asNew?:boolean})": 'async — resumes the same example project, preserving its edits and clips; repeated calls reuse its tab. Only asNew:true makes a fresh copy. Returns projectId and reused. Call once, then buildAnimation/poseBone to edit; do not reload between poses. noir = full production rig (meshes/springs/smoke)',
  'exportSpineJson(version?)': "async — the current doc as Spine JSON ('4.2' default or '3.8'); verify your work numerically",
  'buildTestHtml(version?)': 'async — the standalone test.html preview (skeleton + packed atlas pages inline) for the current doc; save it yourself or inspect the real packed output',
  'screenFromWorld(x, y)': 'world coords → viewport clientX/clientY — for the rare click the API does not cover',
  'worldFromScreen(clientX, clientY)': 'viewport client coords → world x/y (e.g. convert a screenshot location)',
  'autoMesh(slotNames?, {detail?, uniform?})': 'async — auto-trace deform meshes for parts (default: every part with an image)',
  'bindWeights(slotNames?, maxInfluences?)': 'bind mesh vertices to nearby bones + smooth — parts bend at joints instead of staying rigid',
  'listIk()': 'IK constraints: name, effector bone, target x/y, chain length, mix',
  'addIk(boneName)': 'add an IK constraint whose chain ends at the bone; then setIkTarget to aim it',
  'setIkTarget(ikName, x, y)': 'move an IK target (world coords). Setup mode edits the rig; animate mode KEYS it at the playhead',
  'setIkMix(ikName, mix)': 'IK influence 0..1 (0 = pure FK)',
  'setKeyEasing(boneName, time, easing, bezier?)': "easing for an existing key: 'linear'|'step'|'easeIn'|'easeOut'|'easeInOut'|'bezier' (+ [x1,y1,x2,y2])",
  'validate()': "lint the document — the editor's Problems list as JSON. Run before declaring work done",
  'attachSlot(slotName, boneName)': 'attach a part to a bone (keeps its world position) — the core of rigging',
  'setSpring(boneName, {stiffness?,damping?,gravity?,wind?,motion?}|null)': 'spring (sway) physics on a bone — automatic secondary motion for tails/hair/cloth/smoke; null removes. Springs bake to FK keys on Spine export',
  'setWind({strength?, speed?})': 'global wind that drives spring bones (autosway); strength 0 = calm',
  "setBlend(partName, 'normal'|'additive'|'multiply'|'screen')": 'compositing mode — additive/screen for glows, light, smoke',
  'reorderPart(partName, -1|1)': 'move a part one step back/front in draw order. Setup edits; animate KEYS the order at the playhead',
  'listPoints() / addPoint(boneName, {x,y,rotation?,name?}) / movePoint(name, {...}) / deletePoint(name)': 'point attachments in WORLD coords — spawn/anchor markers (muzzle flash, emitters); exported to Spine',
  'listBoxes() / addBox(boneName, {points?,name?}) / deleteBox(name)': 'bounding-box hit areas (WORLD polygon ≥3 pts); exported to Spine',
  'setClip(partName, worldPoints[], {endPart?, inverse?}) / clearClip(partName)': 'turn a part into a clipping mask over the parts drawn after it (a window/portal/iris)',
  'addEvent(name, time, {string?,int?,float?,audio?,volume?,balance?}?) / deleteAnimEvent(name, time?)': 'named timeline markers with payloads (footsteps, sfx) — exported for game runtimes',
  'listSkins() / setSkin(name|null)': 'per-part image override sets (outfits / imported multi-skin characters); renders + exports honor the active skin',
  'listFx() / addFx(id, {count?,intensity?,tint?,strength?}) / removeFx(id)': "async — one-click win-FX packs (payline streak, electric arcs, star burst, orbiting sparkles, coin shower, confetti, glow, rays…) keyed into the 'win' clip. Idempotent; re-apply to retune. The FINISHER after animating",
  'recipes(name?)': 'worked step-by-step task sequences (rig-character, walk-cycle, …). Read the matching one BEFORE starting a task',
  'listAssets()': 'the image library: names, sizes, which slots use each asset',
  'getAssetPng(name, maxSize?)': 'async — an asset as a PNG data URL (downscaled to maxSize, default 512) — LOOK at art without screenshots',
  'addAsset(name, dataUrl, {addToScene?})': 'async — import an image from a data URL; optionally add it to the scene as a part',
  'duplicateAsset(name)': 'copy an asset under a unique "name copy" name — experiment on the copy, keep the original',
  'cleanAsset(name, {removeBg?, tolerance?, cleanEdges?, trim?})': 'async — remove a solid background (flood from corners or given points), defringe halos, crop transparent margins. Undoable',
  'sliceAsset(name, {rects?, minSize?, gap?, addToScene?, deleteSheet?, skipText?})': 'async — cut a sprite sheet into assets. Omit rects to auto-detect; caption labels are skipped automatically (skipText: false keeps them)',
  'detectSprites(name, {minSize?, gap?})': 'async — auto-detect sprite bounding rects in a sheet WITHOUT cutting; caption text comes back flagged textLike',
  "swapImage(slotName, imageName|null, {fade?, time?})": "swap the image a part shows. Setup = permanent; animate = KEYS the swap at the playhead, fade (s) crossfades it in (0 for blinks, ~0.15 for mood changes). Crossfades preview in-editor/GIF; Spine exports snap",
  'openImageEditor(name)': 'open an asset in the full image editor (hand control to the human)',
}

const findBone = (name: string) => useStore.getState().doc.bones.find((b) => b.name === name)
const activeAnim = () => {
  const s = useStore.getState()
  return s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null
}

/** Current local transform for a bone (animated when in animate mode). */
function currentLocal(doc: SkeletonDoc, boneId: string): Transform {
  const s = useStore.getState()
  const anim = s.mode === 'animate' ? activeAnim() : null
  const locals = resolveLocals(doc.bones, anim, s.playhead)
  return locals.get(boneId) ?? doc.bones.find((b) => b.id === boneId)!.setup
}

// Worked task sequences — an agent reading the matching recipe before starting makes far
// fewer wrong turns than one discovering the method order by trial and error.
const RECIPES: Record<string, { summary: string; steps: string[] }> = {
  'slice-and-clean': {
    summary: 'turn one sprite/asset sheet into clean individual parts',
    steps: [
      "getAssetPng(sheetName) — LOOK at the sheet first",
      "cleanAsset(sheetName, {removeBg: true, tolerance: 40}) if it sits on a solid background colour",
      "detectSprites(sheetName) — check the rects match what you saw (caption labels come back textLike; sliceAsset skips them automatically)",
      "sliceAsset(sheetName, {addToScene: true}) — pieces land as parts on the root bone",
      "getAssetPng(piece) per piece; cleanAsset(piece, {cleanEdges: 1, trim: true}) where edges look fringed",
    ],
  },
  'expression-swaps': {
    summary: 'facial expressions from a sheet of alternate heads/faces (no shimmer, no popping)',
    steps: [
      "slice-and-clean the expression sheet first (labels are skipped automatically)",
      "full alternate HEADS shimmer when swapped (hair/earrings re-render differently) — keep ONE head as the permanent head part and use only each expression's FACE region",
      "the face crop is manual art work (feathered oval inside the hairline) — openImageEditor(piece) and hand it to the human, or use pieces that are already face-only",
      "add the face as its own part: attachSlot(facePart, headBone) — same bone as the head so they sway together",
      "mood changes: swapImage('face', 'smirk', {fade: 0.15, time: t}) melts between expressions",
      "blinks: swapImage with fade 0 — open → half → closed → half → open over ~4 frames; snappy, never crossfaded",
      "note: fades preview in-editor/GIF/HTML player; a Spine export snaps swaps instantly (its format has no crossfade) — blinks don't care, slow fades can use two overlapping slots with keyed alpha instead",
    ],
  },
  'rig-character': {
    summary: 'build a skeleton over already-placed parts',
    steps: [
      "getState() — inspect part and bone names; renderRig() to SEE the artwork, joints and tips (creature? logo? coin? vehicle?). Slot summaries do not contain image-corner coordinates",
      "plan a hierarchy for THIS object, not a humanoid template — humanoid: root → hips → chest → head, limbs off torso/hips; symbol/head/logo: root at the natural anchor, then a bone per moving part at its natural pivot, base→tip chains for anything floppy (ear_l_base → ear_l_tip)",
      "rigGuide(); renderRig() — identify joints on the artwork in setup-world coordinates (+x right, +y down); do not use screen pixels without worldFromScreen",
      "addBoneBetween(parent, {name, start, end}) — upper arm shoulder→elbow, forearm elbow→wrist; thigh hip→knee, shin knee→ankle. Parent each lower segment to its upper segment. Spine pelvis→chest→neck→head; rigid props attach to the hand",
      "zero-length root/control bones are fine; limb segments must aim down their actual limb. Placing every joint with addBone(x,y) and leaving rotation at zero produces an unfinished horizontal rig",
      "splitBone(name) when one bone should become two segments (upper/lower arm)",
      "attachSlot(partName, boneName) for every part — parts keep their world position",
      "inspectRig({anatomy:'humanoid'}) for humanoids, renderRig() to LOOK at all joints and tips, then validate(). Fix alignment before binding; do not trust bone names alone",
    ],
  },
  'mesh-and-weights': {
    summary: 'make parts bend at joints instead of staying rigid',
    steps: [
      "rig first (bones + attachSlot) — weights bind to NEARBY bones, so bones must be in place",
      "autoMesh([...limb and torso parts]) — skip small rigid parts (eyes, props)",
      "bindWeights(sameParts) — binds + smooths",
      "setMode('animate'); pose a joint ±30° with applyPose; renderFrame() — the art should bend smoothly at the joint",
      "if a part warps that should stay rigid, skip its mesh (or re-mesh just that part)",
    ],
  },
  'idle-animation': {
    summary: 'a subtle looping idle (breathe/bounce)',
    steps: [
      "checkpoint('before-idle'); setMode('animate'); createAnimation('idle') (≈1.6s)",
      "key the REST pose at t=0 AND t=duration (identical) so the loop closes: applyPose({...}, {time: 0}) / {time: dur}",
      "at t=dur/2 key the extreme: chest/torso rotation +2..4°, head +1..2° counter-tilt, arms swing slightly — SMALL values read as idle",
      "offset secondary parts (head, hair, tail) a frame later than the torso for follow-through",
      "setKeyEasing(bone, t, 'easeInOut') on the extremes; renderClip('idle') and ADJUST — floaty means too-uniform easing, twitchy means too-large values",
    ],
  },
  'walk-cycle': {
    summary: 'a looping walk using IK-planted feet',
    steps: [
      "checkpoint('before-walk'); addIk on each lower leg/foot if none exist (listIk() first)",
      "createAnimation('walk') (≈0.8-1.0s = one full stride, both feet)",
      "key foot targets with setIkTarget in animate mode: contact → down → passing → up, mirrored for the second leg at half-cycle offset",
      "hips: applyPose y-bob (lowest at contact, highest at passing), ±2-3° rotation lean",
      "arms swing OPPOSITE to legs; head counter-rotates slightly",
      "first and last frame identical for a clean loop; renderClip('walk', {fps: 15}) and iterate — check feet don't slide between contacts",
    ],
  },
}

// merge a patch over the bone's current base (setup, or the sampled animate-mode local) and
// apply it through the store's setup-vs-key routing. Caller handles the recording toggle.
function poseOne(name: string, patch: Partial<Transform>): string | null {
  const s = useStore.getState()
  const b = findBone(name)
  if (!b) return `no bone named "${name}"`
  if (!patch || typeof patch !== 'object') return `patch for "${name}" must be an object like {rotation: 15}`
  // NaN/Infinity would silently poison the doc (invisible parts, broken bounds) — reject loudly
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined && !Number.isFinite(v)) return `"${name}" ${k} must be a finite number (got ${v})`
  }
  const base = s.mode === 'animate' ? currentLocal(s.doc, b.id) : b.setup
  s.applyTransformEdit(b.id, { ...base, ...patch })
  return null
}

/** In animate mode an agent posing means "key this" — run `fn` with recording forced on. */
function withRecording<T>(fn: () => T): T {
  const s = useStore.getState()
  const wasRecording = s.recording
  if (s.mode === 'animate' && !wasRecording) useStore.setState({ recording: true })
  try {
    return fn()
  } finally {
    if (useStore.getState().mode === 'animate' && !wasRecording) useStore.setState({ recording: false })
  }
}

let disposeWorkflow: (() => void) | undefined
export function installAgentApi(boot: Promise<unknown> = Promise.resolve()) {
  disposeWorkflow?.()
  const workflow = createAgentWorkflow(boot)
  disposeWorkflow = workflow.dispose
  // document snapshots for safe experimentation (docs are immutable — references are cheap)
  const checkpoints: { id: number; label: string; projectId: string; doc: SkeletonDoc }[] = []
  let cpSeq = 0

  const api = {
    version: 2,
    ...workflow.api,

    help: () => Object.entries(HELP).map(([k, v]) => `${k} — ${v}`).join('\n'),

    describe() {
      const s = useStore.getState()
      const anim = activeAnim()
      return {
        app: 'Keyframe.it — 2D skeletal animation editor (Spine-compatible)',
        project: s.projectName,
        ...workflow.api.sessionInfo(),
        mode: s.mode,
        playhead: r2(s.playhead),
        playing: s.playing,
        recording: s.recording,
        activeAnimation: anim ? { name: anim.name, duration: anim.duration, fps: s.doc.fps } : null,
        counts: {
          bones: s.doc.bones.length,
          slots: s.doc.slots.length,
          images: s.doc.images.length,
          animations: s.doc.animations.length,
          ikConstraints: s.doc.ikConstraints?.length ?? 0,
        },
        tip: 'Rigging: rigGuide() → addBoneBetween() → renderRig() before binding or animating. Animation: buildAnimation()/poseBone(), then renderClip(). help() lists every method. Reuse the current project.',
      }
    },

    getState() {
      const s = useStore.getState()
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      return {
        mode: s.mode,
        playhead: r2(s.playhead),
        selection: { bone: byId.get(s.selectedBoneId ?? '')?.name ?? null },
        bones: s.doc.bones.map((b) => ({
          name: b.name,
          parent: b.parentId ? byId.get(b.parentId)?.name ?? null : null,
          length: r2(b.length),
          setup: { x: r2(b.setup.x), y: r2(b.setup.y), rotation: r2(b.setup.rotation), scaleX: r2(b.setup.scaleX), scaleY: r2(b.setup.scaleY) },
        })),
        slots: s.doc.slots.map((sl) => ({
          name: sl.name,
          bone: byId.get(sl.boneId)?.name ?? null,
          image: s.doc.images.find((i) => i.id === sl.imageId)?.name ?? null,
          order: sl.order,
          hidden: !!sl.hidden,
          hasMesh: !!sl.mesh,
        })),
        animations: s.doc.animations.map((a) => ({
          name: a.name,
          duration: a.duration,
          keyedBones: Object.keys(a.tracks).map((id) => byId.get(id)?.name ?? '?'),
          active: a.id === s.activeAnimationId,
        })),
      }
    },

    getBone(name: string) {
      const s = useStore.getState()
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      const local = currentLocal(s.doc, b.id)
      const anim = s.mode === 'animate' ? activeAnim() : null
      const world = poseWorld(s.doc, anim, s.playhead)
      const m = world.get(b.id)
      return {
        ok: true,
        name: b.name,
        setup: { x: r2(b.setup.x), y: r2(b.setup.y), rotation: r2(b.setup.rotation), scaleX: r2(b.setup.scaleX), scaleY: r2(b.setup.scaleY) },
        local: { x: r2(local.x), y: r2(local.y), rotation: r2(local.rotation), scaleX: r2(local.scaleX), scaleY: r2(local.scaleY) },
        world: m ? { x: r2(m[4]), y: r2(m[5]), rotation: r2(Math.atan2(m[1], m[0]) * (180 / Math.PI)) } : null,
      }
    },

    getWorldTransforms() {
      const s = useStore.getState()
      const anim = s.mode === 'animate' ? activeAnim() : null
      const world = poseWorld(s.doc, anim, s.playhead)
      const out: Record<string, { x: number; y: number; rotation: number }> = {}
      for (const b of s.doc.bones) {
        const m = world.get(b.id)
        if (m) out[b.name] = { x: r2(m[4]), y: r2(m[5]), rotation: r2(Math.atan2(m[1], m[0]) * (180 / Math.PI)) }
      }
      return out
    },

    selectBone(name: string): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      useStore.getState().selectBone(b.id)
      return OK
    },

    poseBone(name: string, patch: Partial<Pick<Transform, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY'>>): Result {
      const e = withRecording(() => poseOne(name, patch))
      return e ? err(e) : OK
    },

    /** Set MANY bones in one call — one history step, one repaint. With `time`, moves the
     *  playhead first, so a whole animation frame is a single call. */
    applyPose(pose: Record<string, Partial<Transform>>, opts: { time?: number } = {}) {
      if (!pose || typeof pose !== 'object' || !Object.keys(pose).length) return err('pass {boneName: patch, ...}')
      // Validate the entire pose before touching the playhead or any bone.
      try {
        for (const [name, patch] of Object.entries(pose)) {
          if (useStore.getState().doc.bones.filter(b => b.name === name).length !== 1) return err(`bone "${name}" is missing or ambiguous`)
          validateTransform(patch)
        }
      } catch (e) { return err(e instanceof Error ? e.message : String(e)) }
      if (opts.time !== undefined) {
        if (!Number.isFinite(opts.time)) return err('time must be a number (seconds)')
        useStore.getState().setPlayhead(opts.time)
      }
      const errors: string[] = []
      let posed = 0
      withRecording(() => {
        for (const [name, patch] of Object.entries(pose)) {
          const e = poseOne(name, patch)
          if (e) errors.push(e)
          else posed++
        }
      })
      if (!posed) return err(errors.join('; ') || 'nothing posed')
      return { ok: true, posed, ...(errors.length ? { errors } : {}) }
    },

    /** Render the posed character to a PNG data URL — look at the pose, then adjust. */
    async renderFrame(opts: { time?: number; animation?: string; size?: number } = {}) {
      const s = useStore.getState()
      let anim = null
      if (opts.animation) {
        anim = s.doc.animations.find((a) => a.name === opts.animation) ?? null
        if (!anim) return err(`no animation named "${opts.animation}"`)
      } else if (s.mode === 'animate') {
        anim = activeAnim()
      }
      const { renderFramePng } = await import('./export')
      const time = opts.time ?? s.playhead
      const r = await renderFramePng(s.doc, anim, time, opts.size ?? 512, s.activeSkinId)
      return { ok: true, time, animation: anim?.name ?? null, ...r }
    },

    /** Render a whole clip to an animated-GIF data URL — judge the MOTION. */
    async renderClip(animName?: string, opts: { fps?: number; size?: number } = {}) {
      const s = useStore.getState()
      const anim = animName ? s.doc.animations.find((a) => a.name === animName) : activeAnim()
      if (!anim) return err(animName ? `no animation named "${animName}"` : 'no active animation (pass a name or setActiveAnimation first)')
      const { renderClipGif } = await import('./export')
      const r = await renderClipGif(s.doc, anim, { fps: opts.fps, size: opts.size, skinId: s.activeSkinId })
      return { ok: true, animation: anim.name, ...r }
    },

    /** Snapshot the document so experiments can be rolled back cleanly. */
    checkpoint(label?: string) {
      const s = useStore.getState()
      const id = ++cpSeq
      checkpoints.push({ id, label: label || `checkpoint-${id}`, projectId: s.projectId, doc: s.doc })
      if (checkpoints.length > 20) checkpoints.shift()
      return { ok: true, id, label: checkpoints[checkpoints.length - 1].label }
    },

    listCheckpoints() {
      const pid = useStore.getState().projectId
      return checkpoints.filter((c) => c.projectId === pid).map((c) => ({ id: c.id, label: c.label, bones: c.doc.bones.length, animations: c.doc.animations.length }))
    },

    revertTo(idOrLabel: number | string): Result {
      const s = useStore.getState()
      const matches = checkpoints.filter((c) => c.projectId === s.projectId && (c.id === idOrLabel || c.label === idOrLabel))
      if (!matches.length) return err(`no checkpoint "${idOrLabel}" in this project (see listCheckpoints())`)
      const cp = matches[matches.length - 1]
      useStore.setState({ doc: cp.doc })
      // selection may reference things that no longer exist in the restored doc
      const st = useStore.getState()
      if (st.selectedBoneId && !cp.doc.bones.some((b) => b.id === st.selectedBoneId)) st.selectBone(cp.doc.bones[0]?.id ?? null)
      return OK
    },

    keyBone(name: string): Result {
      const s = useStore.getState()
      if (s.mode !== 'animate') return err('keyBone needs animate mode (setMode("animate"))')
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      s.insertKeyframe(b.id, s.playhead)
      return OK
    },

    deleteKey(name: string, time: number): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      useStore.getState().deleteKeyframe(b.id, time)
      return OK
    },

    getKeys(animName?: string) {
      const s = useStore.getState()
      const anim = animName ? s.doc.animations.find((a) => a.name === animName) : activeAnim()
      if (!anim) return err(animName ? `no animation named "${animName}"` : 'no active animation')
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      const tracks: Record<string, { time: number; x: number; y: number; rotation: number; scaleX: number; scaleY: number; easing: string }[]> = {}
      for (const [bid, tr] of Object.entries(anim.tracks)) {
        const bn = byId.get(bid)?.name
        if (!bn) continue
        tracks[bn] = tr.keys.map((k) => ({
          time: k.time, easing: k.easing,
          x: r2(k.value.x), y: r2(k.value.y), rotation: r2(k.value.rotation), scaleX: r2(k.value.scaleX), scaleY: r2(k.value.scaleY),
        }))
      }
      // EVERY other keyed channel too — nothing that can affect a part is invisible here.
      // (An alpha-0 colour key hiding a part shows up in slotTracks[name].color.)
      const slotById = new Map(s.doc.slots.map((sl) => [sl.id, sl]))
      const imgName = (id: string | null | undefined) => (id ? s.doc.images.find((i) => i.id === id)?.name ?? null : null)
      type SlotKeys = {
        color?: { time: number; r: number; g: number; b: number; a: number }[]
        darkColor?: { time: number; r: number; g: number; b: number }[]
        attachment?: { time: number; image: string | null; fade?: number }[]
        deform?: { time: number; image?: string | null }[]
      }
      const slotTracks: Record<string, SlotKeys> = {}
      const entry = (sid: string): SlotKeys | null => {
        const n = slotById.get(sid)?.name
        return n ? (slotTracks[n] ??= {}) : null
      }
      for (const [sid, tr] of Object.entries(anim.colorTracks ?? {})) {
        const e = entry(sid)
        if (e) e.color = tr.keys.map((k) => ({ time: k.time, r: r2(k.r), g: r2(k.g), b: r2(k.b), a: r2(k.a) }))
      }
      for (const [sid, tr] of Object.entries(anim.darkColorTracks ?? {})) {
        const e = entry(sid)
        if (e) e.darkColor = tr.keys.map((k) => ({ time: k.time, r: r2(k.r), g: r2(k.g), b: r2(k.b) }))
      }
      for (const [sid, tr] of Object.entries(anim.attachmentTracks ?? {})) {
        const e = entry(sid)
        if (e) e.attachment = tr.keys.map((k) => ({ time: k.time, image: imgName(k.imageId), ...(k.fade ? { fade: k.fade } : {}) }))
      }
      for (const tr of Object.values(anim.deformTracks ?? {})) {
        const e = entry(tr.slotId)
        if (e) (e.deform ??= []).push(...tr.keys.map((k) => ({ time: k.time, ...(tr.imageId ? { image: imgName(tr.imageId) } : {}) })))
      }
      const drawOrder = anim.drawOrderTrack?.keys.map((k) => k.time)
      const events = anim.events?.map((ev) => ({ time: ev.time, name: ev.name }))
      return {
        ok: true, animation: anim.name, duration: anim.duration, tracks,
        ...(Object.keys(slotTracks).length ? { slotTracks } : {}),
        ...(drawOrder?.length ? { drawOrder } : {}),
        ...(events?.length ? { events } : {}),
      }
    },

    /** Tint a part (RGBA multiply, each 0..1). Setup mode sets the static tint (null clears);
     * animate mode KEYS the colour at the playhead — fades, hit-flashes, glow pulses. */
    tintPart(slotName: string, color: { r: number; g: number; b: number; a?: number } | null, opts: { time?: number; easing?: import('./types').Easing } = {}) {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      // clamp alone lets NaN through (Math.min(1, NaN) === NaN) — validate first
      if (color && ![color.r, color.g, color.b, color.a ?? 1].every((v) => Number.isFinite(v)))
        return err('colour channels must be finite numbers 0..1 ({r,g,b,a?})')
      const c01 = (v: number) => Math.max(0, Math.min(1, v))
      const full = color ? { r: c01(color.r), g: c01(color.g), b: c01(color.b), a: c01(color.a ?? 1) } : null
      if (s.mode === 'animate') {
        if (!activeAnim()) return err('no active animation (setActiveAnimation first, or setMode("setup") for a static tint)')
        if (!full) return err('pass a colour to key ({r,g,b,a} each 0..1). To REMOVE colour keys use deleteColorKey(part, time) or clearColorTrack(part)')
        if (opts.time !== undefined) {
          if (!Number.isFinite(opts.time)) return err('time must be a number (seconds)')
          s.setPlayhead(opts.time)
        }
        useStore.getState().keyColor(slot.id, full)
        const t = useStore.getState().playhead
        if (opts.easing) useStore.getState().setColorKeyEasing(slot.id, t, opts.easing)
        return { ok: true, keyed: true, time: t, color: full }
      }
      s.setSlotColor(slot.id, full)
      return { ok: true, keyed: false }
    },

    deleteColorKey(slotName: string, time: number): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}"`)
      if (!activeAnim()) return err('no active animation')
      s.deleteColorKey(slot.id, time)
      return OK
    },

    /** Remove a part's ENTIRE tint (+ dark tint) track from the active clip — the rescue hatch
     * when stray colour keys (e.g. alpha 0) are hiding a part. Check getKeys().slotTracks first. */
    clearColorTrack(slotName: string): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}"`)
      if (!activeAnim()) return err('no active animation')
      s.clearColorTrack(slot.id)
      return OK
    },

    async rigGuide() {
      await boot
      return { ok: true, ...workflow.api.sessionInfo(), coordinates: 'Setup-world pixels: +x right, +y down. Root/world origin is not necessarily the image corner. Use renderRig and its worldToImage matrix, or worldFromScreen for editor screenshots.',
        steps: RECIPES['rig-character'].steps, example: { parent: 'upper_arm_left', bone: { name: 'forearm_left', start: { x: -90, y: -130 }, end: { x: -105, y: -35 } } },
        note: 'Example coordinates are illustrative. Find the joints on the actual artwork. Keep root/control bones separate from deforming limb chains. Existing rigs are not changed automatically.' }
    },

    async addBoneBetween(parentName: string, opts: Parameters<typeof prepareBoneBetween>[2], expected: { projectId?: string; revision?: number } = {}) {
      try {
        await boot
        const s = useStore.getState(), info = workflow.api.sessionInfo()
        if (s.editorSession) return err('Apply or close the image editor before rigging')
        if (expected.projectId !== undefined && expected.projectId !== info.projectId) return err('Active project changed; read sessionInfo before retrying')
        if (expected.revision !== undefined && expected.revision !== info.revision) return err('Project was edited; read sessionInfo before retrying')
        const prepared = prepareBoneBetween(s.doc, parentName, opts)
        flushHistory()
        useStore.setState({ doc: prepared.doc, selectedBoneId: prepared.bone.id, mode: 'setup', playing: false, welcomeOpen: false })
        flushHistory()
        return { ok: true, name: prepared.bone.name, ...prepared.geometry, ...workflow.api.sessionInfo(), next: 'Continue the chain from this end point, then inspectRig and renderRig before binding.' }
      } catch (error) { return err(error instanceof Error ? error.message : String(error)) }
    },

    async inspectRig(options: Parameters<typeof inspectSetupRig>[1] = {}) {
      try { await boot; return { ok: true, ...inspectSetupRig(useStore.getState().doc, options), ...workflow.api.sessionInfo() } }
      catch (error) { return err(error instanceof Error ? error.message : String(error)) }
    },

    async renderRig(options: { size?: number; labels?: boolean } = {}) {
      try {
        await boot
        const s = useStore.getState(), { renderRigPng } = await import('./export')
        return { ok: true, ...await renderRigPng(s.doc, options, s.activeSkinId), ...workflow.api.sessionInfo() }
      } catch (error) { return err(error instanceof Error ? error.message : String(error)) }
    },

    addBone(parentName: string, opts: { name?: string; x?: number; y?: number; rotation?: number; length?: number } = {}): { ok: true; name: string; warning?: string } | Result {
      const s = useStore.getState()
      const parent = findBone(parentName)
      if (!parent) return err(`no bone named "${parentName}" to parent under`)
      if (opts.name && findBone(opts.name)) return err(`a bone named "${opts.name}" already exists`)
      const id = s.addBone(parent.id, { x: opts.x ?? 0, y: opts.y ?? 0, rotation: opts.rotation ?? 0 }, opts.length ?? 80)
      if (opts.name) useStore.getState().renameBone(id, opts.name)
      const made = useStore.getState().doc.bones.find((b) => b.id === id)!
      return { ok: true, name: made.name, ...(opts.rotation === undefined && made.length > 0 ? { warning: 'No direction supplied: this bone points along the parent X axis. For limb rigging, use addBoneBetween with actual joint endpoints, or setBoneEndpoints now, then renderRig to verify.' } : {}) }
    },

    splitBone(name: string, t = 0.5): { ok: true; newBone: string } | Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      if (b.length <= 2) return err(`"${name}" has no length to split`)
      const newId = useStore.getState().splitBone(b.id, t)
      if (!newId) return err('split failed')
      const nb = useStore.getState().doc.bones.find((x) => x.id === newId)!
      return { ok: true, newBone: nb.name }
    },

    setBoneEndpoints(name: string, opts: { start?: { x: number; y: number }; end?: { x: number; y: number }; keepChildren?: boolean }): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      if (!opts?.start && !opts?.end) return err('pass {start:{x,y}} and/or {end:{x,y}} (world coordinates)')
      useStore.getState().setBoneEndpoints(b.id, opts)
      return OK
    },

    reparentBone(name: string, newParentName: string): Result {
      const b = findBone(name)
      const p = findBone(newParentName)
      if (!b) return err(`no bone named "${name}"`)
      if (!p) return err(`no bone named "${newParentName}"`)
      useStore.getState().reparentBone(b.id, p.id)
      const after = useStore.getState().doc.bones.find((x) => x.id === b.id)
      return after?.parentId === p.id ? OK : err('reparent refused (would create a cycle)')
    },

    renameBone(name: string, newName: string): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      if (findBone(newName)) return err(`a bone named "${newName}" already exists`)
      useStore.getState().renameBone(b.id, newName)
      return OK
    },

    setBoneLength(name: string, length: number): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      if (!Number.isFinite(length) || length < 0) return err('length must be a non-negative number')
      useStore.getState().setBoneLength(b.id, length)
      return OK
    },

    deleteBone(name: string): Result {
      const b = findBone(name)
      if (!b) return err(`no bone named "${name}"`)
      if (b.id === 'root' || !b.parentId) return err('cannot delete the root bone')
      useStore.getState().deleteBone(b.id)
      return OK
    },

    setMode(mode: 'setup' | 'animate'): Result {
      if (mode !== 'setup' && mode !== 'animate') return err("mode must be 'setup' or 'animate'")
      useStore.getState().setMode(mode)
      return OK
    },

    setActiveAnimation(name: string): Result {
      const s = useStore.getState()
      const a = s.doc.animations.find((x) => x.name === name)
      if (!a) return err(`no animation named "${name}" (have: ${s.doc.animations.map((x) => x.name).join(', ') || 'none'})`)
      s.setActiveAnimation(a.id)
      if (s.mode !== 'animate') s.setMode('animate')
      return OK
    },

    async listMotionPresets() {
      const { PRESETS, detectRoles, presetAvailability, PART_LABELS } = await import('./motionPresets')
      const s = useStore.getState()
      const roles = detectRoles(s.doc)
      const boneName = (id?: string) => s.doc.bones.find((b) => b.id === id)?.name
      return {
        ok: true,
        presets: PRESETS.map((p) => ({ id: p.id, name: p.name, description: p.description, duration: p.duration, loop: p.loop, ...presetAvailability(s.doc, p, roles) })),
        roles: Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, Array.isArray(v) ? v.map(boneName) : boneName(v)])),
        parts: PART_LABELS,
      }
    },

    async applyMotionPreset(id: string, opts: { facing?: 1 | -1; strength?: number; speed?: number; name?: string; roles?: Record<string, string | string[]> } = {}) {
      const { detectRoles } = await import('./motionPresets')
      const { addPresetClip } = await import('./presetActions')
      const s = useStore.getState()
      let roles = undefined as ReturnType<typeof detectRoles> | undefined
      if (opts.roles) {
        roles = detectRoles(s.doc)
        const byName = (n: string) => {
          const b = s.doc.bones.filter((x) => x.name === n)
          if (b.length !== 1) throw new Error(`Bone ${n} is ${b.length ? 'ambiguous' : 'missing'}`)
          return b[0].id
        }
        for (const [part, v] of Object.entries(opts.roles)) (roles as Record<string, unknown>)[part] = Array.isArray(v) ? v.map(byName) : byName(v)
      }
      const anim = addPresetClip(id, { facing: opts.facing, strength: opts.strength, speed: opts.speed, name: opts.name, ...(roles ? { roles } : {}) })
      return { ok: true, animation: anim.name, duration: anim.duration, keyedBones: Object.keys(anim.tracks).length, note: 'Check it with renderClip(name) and adjust poses like any other clip.' }
    },

    createAnimation(name?: string): { ok: true; name: string } {
      const id = useStore.getState().createAnimation(name)
      const a = useStore.getState().doc.animations.find((x) => x.id === id)!
      return { ok: true, name: a.name }
    },

    setPlayhead(t: number): Result {
      if (!Number.isFinite(t)) return err('playhead must be a number (seconds)')
      useStore.getState().setPlayhead(t)
      return OK
    },

    play(): Result {
      const s = useStore.getState()
      if (s.mode !== 'animate') s.setMode('animate')
      useStore.setState({ playing: true })
      return OK
    },
    pause(): Result {
      useStore.setState({ playing: false })
      return OK
    },

    undo(): Result {
      historyUndo()
      return OK
    },
    redo(): Result {
      historyRedo()
      return OK
    },

    async loadExample(name: string, options: { asNew?: boolean } = {}) {
      try { await boot; return await openAgentExample(name, options) }
      catch (error) { return err(error instanceof Error ? error.message : String(error)) }
    },

    async exportSpineJson(version: '3.8' | '4.2' = '4.2'): Promise<string> {
      const { buildSpineSkeleton } = await import('./spineExport')
      return JSON.stringify(buildSpineSkeleton(useStore.getState().doc, version), null, 1)
    },

    /** The standalone test.html preview for the current doc — skeleton, PACKED atlas pages
     * (as data URLs inside), and player, exactly as a Spine bundle export ships it. Lets an
     * agent (or a test) verify the real packing pipeline end-to-end without downloads. */
    async buildTestHtml(version: '3.8' | '4.2' = '4.2'): Promise<string> {
      const { buildTestHtmlForDoc } = await import('./spineExport')
      return buildTestHtmlForDoc(useStore.getState().doc, version)
    },

    // ---- meshes & weights: make parts bend instead of staying rigid ----

    async autoMesh(slotNames?: string[], opts: { detail?: number; uniform?: number } = {}) {
      const s = useStore.getState()
      const targets = slotNames?.length
        ? slotNames.map((n) => s.doc.slots.find((sl) => sl.name === n))
        : s.doc.slots.filter((sl) => sl.imageId)
      const missing = slotNames?.filter((n) => !s.doc.slots.some((sl) => sl.name === n)) ?? []
      const ids = targets.filter((sl): sl is NonNullable<typeof sl> => !!sl && !!sl.imageId).map((sl) => sl.id)
      if (!ids.length) return err(missing.length ? `no slots named: ${missing.join(', ')}` : 'no parts with images to mesh')
      await s.autoTraceMeshes(ids, { detail: opts.detail ?? 60, uniform: opts.uniform ?? 40 })
      const after = useStore.getState().doc
      const meshed = ids
        .map((id) => after.slots.find((sl) => sl.id === id)!)
        .filter((sl) => sl.mesh)
        .map((sl) => ({ slot: sl.name, vertices: sl.mesh!.vertices.length, triangles: sl.mesh!.triangles.length / 3 }))
      return { ok: true, meshed, ...(missing.length ? { errors: missing.map((n) => `no slot named "${n}"`) } : {}) }
    },

    bindWeights(slotNames?: string[], maxInfluences = 2) {
      const s = useStore.getState()
      const targets = slotNames?.length
        ? slotNames.map((n) => s.doc.slots.find((sl) => sl.name === n)).filter((sl): sl is NonNullable<typeof sl> => !!sl)
        : s.doc.slots.filter((sl) => sl.mesh)
      const ids = targets.filter((sl) => sl.mesh).map((sl) => sl.id)
      if (!ids.length) return err('no meshed parts to bind (run autoMesh first)')
      s.bindMeshWeightsMany(ids, maxInfluences)
      useStore.getState().smoothAllWeightsMany(ids, 2)
      const after = useStore.getState().doc
      const bound = ids.map((id) => after.slots.find((sl) => sl.id === id)!).filter((sl) => sl.mesh?.weights).map((sl) => sl.name)
      return { ok: true, bound }
    },

    // ---- IK: aim limbs at targets instead of solving FK angles ----

    listIk() {
      const s = useStore.getState()
      const byId = new Map(s.doc.bones.map((b) => [b.id, b]))
      return (s.doc.ikConstraints ?? []).map((c) => ({
        name: c.name,
        bone: byId.get(c.boneId)?.name ?? '?',
        x: r2(c.x), y: r2(c.y),
        chain: c.chain ?? null,
        mix: c.mix ?? 1,
        flip: !!c.flip,
        stretch: !!c.stretch,
      }))
    },

    addIk(boneName: string) {
      const s = useStore.getState()
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      const before = new Set((s.doc.ikConstraints ?? []).map((c) => c.id))
      s.addIkConstraint(b.id)
      const made = (useStore.getState().doc.ikConstraints ?? []).find((c) => !before.has(c.id))
      if (!made) return err('could not add the IK constraint')
      return { ok: true, name: made.name, x: r2(made.x), y: r2(made.y) }
    },

    setIkTarget(ikName: string, x: number, y: number): Result {
      const s = useStore.getState()
      const con = (s.doc.ikConstraints ?? []).find((c) => c.name === ikName)
      if (!con) return err(`no IK constraint named "${ikName}" (have: ${(s.doc.ikConstraints ?? []).map((c) => c.name).join(', ') || 'none'})`)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return err('x and y must be numbers (world coordinates)')
      withRecording(() => useStore.getState().setIkTarget(con.id, x, y))
      return OK
    },

    setIkMix(ikName: string, mix: number): Result {
      const s = useStore.getState()
      const con = (s.doc.ikConstraints ?? []).find((c) => c.name === ikName)
      if (!con) return err(`no IK constraint named "${ikName}"`)
      if (!Number.isFinite(mix) || mix < 0 || mix > 1) return err('mix must be 0..1')
      s.setIkMix(con.id, mix)
      return OK
    },

    // ---- curves & linting ----

    setKeyEasing(boneName: string, time: number, easing: 'linear' | 'step' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bezier', bezier?: [number, number, number, number]): Result {
      const s = useStore.getState()
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      const anim = activeAnim()
      if (!anim) return err('no active animation')
      const key = anim.tracks[b.id]?.keys.find((k) => Math.abs(k.time - time) < 1e-3)
      if (!key) return err(`"${boneName}" has no key at t=${time} (see getKeys())`)
      const valid = ['linear', 'step', 'easeIn', 'easeOut', 'easeInOut', 'bezier']
      if (!valid.includes(easing)) return err(`easing must be one of: ${valid.join(', ')}`)
      if (easing === 'bezier' && (!bezier || bezier.length !== 4)) return err('bezier easing needs [x1,y1,x2,y2] control points')
      s.setKeyEasing(b.id, key.time, easing)
      if (easing === 'bezier' && bezier) useStore.getState().setKeyBezier(b.id, key.time, bezier)
      return OK
    },

    // ---- physics, blending, draw order ----

    /** Spring (sway) physics on a bone — automatic secondary motion for tails/hair/cloth/smoke.
     * Partial config merges over the bone's current spring (or sensible defaults); null removes. */
    setSpring(boneName: string, cfg: Partial<SpringConfig> | null): Result {
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      const s = useStore.getState()
      if (cfg === null) {
        s.setBoneSpring(b.id, null)
        return OK
      }
      for (const [k, v] of Object.entries(cfg)) {
        if (v !== undefined && !Number.isFinite(v)) return err(`spring ${k} must be a finite number (got ${v})`)
      }
      const base = (b as { spring?: SpringConfig }).spring ?? DEFAULT_SPRING
      s.setBoneSpring(b.id, { ...base, ...cfg })
      return OK
    },

    /** Global wind that drives spring bones (strength 0 = calm). */
    setWind(opts: { strength?: number; speed?: number }): Result {
      if (opts.strength !== undefined && !Number.isFinite(opts.strength)) return err('strength must be a number')
      if (opts.speed !== undefined && !Number.isFinite(opts.speed)) return err('speed must be a number')
      useStore.getState().setWind(opts)
      return OK
    },

    setBlend(slotName: string, blend: 'normal' | 'additive' | 'multiply' | 'screen'): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      const valid = ['normal', 'additive', 'multiply', 'screen']
      if (!valid.includes(blend)) return err(`blend must be one of: ${valid.join(', ')}`)
      s.setSlotBlend(slot.id, blend)
      return OK
    },

    /** Move a part one step back (-1) or front (+1) in draw order. Setup edits the rig;
     * animate mode KEYS the resulting draw order at the playhead. */
    reorderPart(slotName: string, dir: -1 | 1): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      if (dir !== -1 && dir !== 1) return err('dir must be -1 (back) or 1 (front)')
      s.reorderSlot(slot.id, dir)
      return OK
    },

    // ---- point + bounding-box attachments (game markers & hit areas) ----

    listPoints() {
      const s = useStore.getState()
      const byId = new Map(s.doc.bones.map((b) => [b.id, b.name]))
      const world = poseWorld(s.doc, null, 0)
      return (s.doc.points ?? []).map((p) => {
        const m = world.get(p.boneId)
        const [wx, wy] = m ? applyToPoint(m, p.x, p.y) : [p.x, p.y]
        const wrot = (m ? Math.atan2(m[1], m[0]) * (180 / Math.PI) : 0) + p.rotation
        return { name: p.name, bone: byId.get(p.boneId) ?? null, x: r2(wx), y: r2(wy), rotation: r2(wrot) }
      })
    },

    /** Add a point attachment at WORLD {x,y} (rotation in world degrees) on a bone. */
    addPoint(boneName: string, opts: { x: number; y: number; rotation?: number; name?: string }) {
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      if (!Number.isFinite(opts?.x) || !Number.isFinite(opts?.y)) return err('pass WORLD coords: {x, y}')
      const s = useStore.getState()
      const m = poseWorld(s.doc, null, 0).get(b.id)
      const [lx, ly] = m ? applyToPoint(invert(m), opts.x, opts.y) : [opts.x, opts.y]
      s.addPoint(b.id, lx, ly)
      const pts = useStore.getState().doc.points!
      const p = pts[pts.length - 1]
      if (opts.rotation !== undefined) {
        const wrot = m ? Math.atan2(m[1], m[0]) * (180 / Math.PI) : 0
        useStore.getState().setPointRotation(p.id, opts.rotation - wrot)
      }
      if (opts.name) useStore.getState().renamePoint(p.id, opts.name)
      return { ok: true, name: opts.name ?? p.name }
    },

    /** Move/re-aim a point attachment (WORLD coords; omitted fields stay put). */
    movePoint(name: string, opts: { x?: number; y?: number; rotation?: number }) {
      const s = useStore.getState()
      const p = (s.doc.points ?? []).find((x) => x.name === name)
      if (!p) return err(`no point named "${name}" (see listPoints())`)
      const m = poseWorld(s.doc, null, 0).get(p.boneId)
      const wrot = m ? Math.atan2(m[1], m[0]) * (180 / Math.PI) : 0
      const [cwx, cwy] = m ? applyToPoint(m, p.x, p.y) : [p.x, p.y]
      const [lx, ly] = m ? applyToPoint(invert(m), opts.x ?? cwx, opts.y ?? cwy) : [opts.x ?? cwx, opts.y ?? cwy]
      s.setPointPos(p.id, lx, ly)
      if (opts.rotation !== undefined) useStore.getState().setPointRotation(p.id, opts.rotation - wrot)
      return OK
    },

    deletePoint(name: string): Result {
      const s = useStore.getState()
      const p = (s.doc.points ?? []).find((x) => x.name === name)
      if (!p) return err(`no point named "${name}" (see listPoints())`)
      s.deletePoint(p.id)
      return OK
    },

    listBoxes() {
      const s = useStore.getState()
      const byId = new Map(s.doc.bones.map((b) => [b.id, b.name]))
      const world = poseWorld(s.doc, null, 0)
      return (s.doc.boundingBoxes ?? []).map((bb) => {
        const m = world.get(bb.boneId)
        return {
          name: bb.name,
          bone: byId.get(bb.boneId) ?? null,
          points: bb.points.map((p) => {
            const [wx, wy] = m ? applyToPoint(m, p.x, p.y) : [p.x, p.y]
            return { x: r2(wx), y: r2(wy) }
          }),
        }
      })
    },

    /** Add a bounding-box (hit area) on a bone. `points` are WORLD coords (≥3); omitted = a
     * default box around the bone. */
    addBox(boneName: string, opts: { name?: string; points?: { x: number; y: number }[] } = {}) {
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      if (opts.points && opts.points.length < 3) return err('a box polygon needs at least 3 points')
      const s = useStore.getState()
      s.addBoundingBox(b.id)
      const boxes = useStore.getState().doc.boundingBoxes!
      const bb = boxes[boxes.length - 1]
      const m = poseWorld(s.doc, null, 0).get(b.id)
      const local = opts.points?.map((p) => {
        const [lx, ly] = m ? applyToPoint(invert(m), p.x, p.y) : [p.x, p.y]
        return { x: r2(lx), y: r2(ly) }
      })
      if (opts.name || local) useStore.getState().patchBBox(bb.id, { name: opts.name, points: local })
      return { ok: true, name: opts.name ?? bb.name }
    },

    deleteBox(name: string): Result {
      const s = useStore.getState()
      const bb = (s.doc.boundingBoxes ?? []).find((x) => x.name === name)
      if (!bb) return err(`no box named "${name}" (see listBoxes())`)
      s.deleteBBox(bb.id)
      return OK
    },

    // ---- clipping masks ----

    /** Turn a part into a clipping MASK: a WORLD-space polygon (≥3 points) that hides whatever
     * falls outside it (inverse: inside) for the parts drawn AFTER it in draw order, up to
     * `endPart` (or the end). The masking part draws no image while it has a clip. */
    setClip(slotName: string, points: { x: number; y: number }[], opts: { endPart?: string | null; inverse?: boolean } = {}) {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      if (!Array.isArray(points) || points.length < 3) return err('pass at least 3 WORLD points [{x,y}, ...]')
      const m = poseWorld(s.doc, null, 0).get(slot.boneId)
      const local = points.map((p) => {
        const [lx, ly] = m ? applyToPoint(invert(m), p.x, p.y) : [p.x, p.y]
        return { x: r2(lx), y: r2(ly) }
      })
      s.setClipShape(slot.id, local)
      if (opts.inverse !== undefined) useStore.getState().setClipInverse(slot.id, opts.inverse)
      if (opts.endPart !== undefined) {
        if (opts.endPart === null) useStore.getState().setClipEndSlot(slot.id, null)
        else {
          const end = s.doc.slots.find((sl) => sl.name === opts.endPart)
          if (!end) return err(`no part named "${opts.endPart}" for endPart`)
          useStore.getState().setClipEndSlot(slot.id, end.id)
        }
      }
      return { ok: true, note: 'this part now draws as a mask (no image) — it clips the parts after it in draw order' }
    },

    clearClip(slotName: string): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      s.removeClip(slot.id)
      return OK
    },

    // ---- animation events (game-runtime markers) ----

    /** Add a named event at `time` in the ACTIVE clip, with an optional Spine-style payload. */
    addEvent(name: string, time: number, payload: { string?: string; int?: number; float?: number; audio?: string; volume?: number; balance?: number } = {}) {
      if (!name) return err('pass an event name')
      if (!Number.isFinite(time)) return err('time must be a number (seconds)')
      if (!activeAnim()) return err('no active animation (setActiveAnimation first)')
      const s = useStore.getState()
      s.addEvent(time, name)
      const anim = activeAnim()!
      const ev = [...(anim.events ?? [])].reverse().find((e) => e.name === name && Math.abs(e.time - time) < 1e-4)
      if (ev && (payload.string !== undefined || payload.int !== undefined || payload.float !== undefined || payload.audio !== undefined)) {
        useStore.getState().setEventPayload(ev.id, {
          stringValue: payload.string,
          intValue: payload.int,
          floatValue: payload.float,
          audioName: payload.audio,
          volume: payload.volume,
          balance: payload.balance,
        })
      }
      return { ok: true, time: ev?.time ?? time }
    },

    /** Delete event(s) by name in the active clip (all of them, or just the one at `time`). */
    deleteAnimEvent(name: string, time?: number): Result {
      const anim = activeAnim()
      if (!anim) return err('no active animation')
      const hits = (anim.events ?? []).filter((e) => e.name === name && (time === undefined || Math.abs(e.time - time) < 1e-4))
      if (!hits.length) return err(`no event named "${name}"${time !== undefined ? ` at t=${time}` : ''} (see getKeys().events)`)
      for (const e of hits) useStore.getState().deleteEvent(e.id)
      return OK
    },

    // ---- skins (per-part image override sets: outfits / characters) ----

    listSkins() {
      const s = useStore.getState()
      return (s.doc.skins ?? []).map((sk) => ({
        name: sk.name,
        active: sk.id === s.activeSkinId,
        overriddenParts: Object.keys(sk.attachments).length,
      }))
    },

    /** Switch the active skin by name (null = base). Renders and exports honor it. */
    setSkin(name: string | null): Result {
      const s = useStore.getState()
      if (name === null) {
        s.setActiveSkin(null)
        return OK
      }
      const sk = (s.doc.skins ?? []).find((k) => k.name === name)
      if (!sk) return err(`no skin named "${name}" (have: ${(s.doc.skins ?? []).map((k) => k.name).join(', ') || 'none'})`)
      s.setActiveSkin(sk.id)
      return OK
    },

    // ---- win-FX packs (one-click juice for slot symbols) ----

    async listFx() {
      const { FX_PACKS } = await import('./fx')
      return FX_PACKS.map((p) => ({ id: p.id, label: p.label, desc: p.desc }))
    },

    /** Apply a win-FX pack (see listFx). Idempotent — re-apply with new opts to retune. */
    async addFx(id: string, opts: { intensity?: number; count?: number; strength?: number; tint?: { r: number; g: number; b: number } } = {}) {
      const { FX_PACKS } = await import('./fx')
      const pack = FX_PACKS.find((p) => p.id === id)
      if (!pack) return err(`unknown FX "${id}" (have: ${FX_PACKS.map((p) => p.id).join(', ')})`)
      useStore.getState().addFx(pack.id, opts)
      return { ok: true, applied: pack.label, clip: pack.id === 'anticipation' ? 'anticipation' : 'win' }
    },

    /** Remove ONE FX pack's bones/slots/keys, leaving other packs intact. */
    async removeFx(id: string): Promise<Result> {
      const { FX_PACKS } = await import('./fx')
      const pack = FX_PACKS.find((p) => p.id === id)
      if (!pack) return err(`unknown FX "${id}" (have: ${FX_PACKS.map((p) => p.id).join(', ')})`)
      useStore.getState().removeFx(pack.id)
      return OK
    },

    attachSlot(slotName: string, boneName: string): Result {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      const b = findBone(boneName)
      if (!b) return err(`no bone named "${boneName}"`)
      s.setSlotBone(slot.id, b.id)
      return OK
    },

    recipes(name?: string) {
      if (!name) return { ok: true, recipes: Object.entries(RECIPES).map(([n, r]) => ({ name: n, summary: r.summary })) }
      const r = RECIPES[name]
      if (!r) return err(`no recipe "${name}" (have: ${Object.keys(RECIPES).join(', ')})`)
      return { ok: true, name, summary: r.summary, steps: r.steps }
    },

    /** Lint the document — same checks as the editor's Problems panel. */
    async validate() {
      const { findProblems } = await import('./engine/problems')
      const problems = findProblems(useStore.getState().doc)
      return {
        ok: true,
        problems: problems.map((p) => ({ severity: p.severity, title: p.title, detail: p.detail })),
        summary: problems.length ? `${problems.length} issue(s) — fix errors before exporting` : 'no problems found',
      }
    },

    // ---- asset library: inspect, clean up, and slice art without driving the editor UI ----

    listAssets() {
      const s = useStore.getState()
      return s.doc.images.map((img) => ({
        name: img.name,
        width: img.width,
        height: img.height,
        usedBy: s.doc.slots.filter((sl) => sl.imageId === img.id).map((sl) => sl.name),
      }))
    },

    async getAssetPng(name: string, maxSize = 512) {
      const img = useStore.getState().doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}"`)
      const { loadAssetCanvas } = await import('./engine/assetOps')
      let c = await loadAssetCanvas(img.src)
      const k = Math.min(1, maxSize / Math.max(c.width, c.height))
      if (k < 1) {
        const small = document.createElement('canvas')
        small.width = Math.max(1, Math.round(c.width * k))
        small.height = Math.max(1, Math.round(c.height * k))
        small.getContext('2d')!.drawImage(c, 0, 0, small.width, small.height)
        c = small
      }
      return { ok: true, name: img.name, width: img.width, height: img.height, previewScale: k, dataUrl: c.toDataURL('image/png') }
    },

    /** Copy an asset under a unique "name copy" name — edit the copy, keep the original. */
    duplicateAsset(name: string) {
      const s = useStore.getState()
      const img = s.doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}" (see listAssets())`)
      s.duplicateImage(img.id)
      const copy = useStore.getState().doc.images[useStore.getState().doc.images.length - 1]
      return { ok: true, name: copy.name }
    },

    async addAsset(name: string, dataUrl: string, opts: { addToScene?: boolean } = {}) {
      const s = useStore.getState()
      if (s.doc.images.some((i) => i.name === name)) return err(`an asset named "${name}" already exists`)
      const { loadAssetCanvas } = await import('./engine/assetOps')
      let c: HTMLCanvasElement
      try {
        c = await loadAssetCanvas(dataUrl)
      } catch {
        return err('could not decode that data URL as an image')
      }
      const id = 'img-' + Math.random().toString(36).slice(2, 9)
      s.addImage({ id, name, src: c.toDataURL('image/png'), width: c.width, height: c.height })
      if (opts.addToScene) useStore.getState().addSlot('root', id, name)
      return { ok: true, name, width: c.width, height: c.height }
    },

    async cleanAsset(
      name: string,
      opts: { removeBg?: boolean | { x: number; y: number }[]; tolerance?: number; cleanEdges?: number; trim?: boolean } = { removeBg: true, cleanEdges: 1, trim: false },
    ) {
      const s = useStore.getState()
      const img = s.doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}"`)
      const ops = await import('./engine/assetOps')
      let c = await ops.loadAssetCanvas(img.src)
      let removedPx = 0
      if (opts.removeBg) {
        removedPx = ops.removeBackground(c, {
          points: Array.isArray(opts.removeBg) ? opts.removeBg : undefined,
          tolerance: opts.tolerance ?? 40,
        })
      }
      if (opts.cleanEdges) ops.cleanEdges(c, opts.cleanEdges)
      if (opts.trim) c = ops.trimCanvas(c, 1)
      useStore.getState().updateImageAsset(img.id, c.toDataURL('image/png'), c.width, c.height)
      return { ok: true, name, removedPx, width: c.width, height: c.height }
    },

    async detectSprites(name: string, opts: { minSize?: number; gap?: number } = {}) {
      const img = useStore.getState().doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}"`)
      const ops = await import('./engine/assetOps')
      const c = await ops.loadAssetCanvas(img.src)
      return { ok: true, name, rects: ops.detectSpriteRects(c, opts) }
    },

    async sliceAsset(
      name: string,
      opts: { rects?: { x: number; y: number; w: number; h: number }[]; minSize?: number; gap?: number; addToScene?: boolean; deleteSheet?: boolean; skipText?: boolean } = {},
    ) {
      const s = useStore.getState()
      const img = s.doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}"`)
      const ops = await import('./engine/assetOps')
      const c = await ops.loadAssetCanvas(img.src)
      let skippedText = 0
      let rects: { x: number; y: number; w: number; h: number }[]
      if (opts.rects?.length) {
        rects = opts.rects
      } else {
        const detected = ops.detectSpriteRects(c, { minSize: opts.minSize, gap: opts.gap })
        // expression/asset sheets usually carry caption labels — skip them unless told not to
        rects = opts.skipText === false ? detected : detected.filter((r) => !r.textLike)
        skippedText = detected.length - rects.length
      }
      if (!rects.length) return err('no sprites found (try a smaller minSize, pass explicit rects, or skipText: false)')
      const pieces = ops.sliceRects(c, rects)
      const made: { name: string; rect: { x: number; y: number; w: number; h: number }; width: number; height: number }[] = []
      for (let i = 0; i < pieces.length; i++) {
        const pieceName = `${img.name}-${i + 1}`
        const id = 'img-' + Math.random().toString(36).slice(2, 9)
        useStore.getState().addImage({ id, name: pieceName, src: pieces[i].toDataURL('image/png'), width: pieces[i].width, height: pieces[i].height })
        if (opts.addToScene) useStore.getState().addSlot('root', id, pieceName)
        made.push({ name: pieceName, rect: rects[i], width: pieces[i].width, height: pieces[i].height })
      }
      if (opts.deleteSheet) useStore.getState().deleteImage(img.id)
      return { ok: true, pieces: made, ...(skippedText ? { skippedText } : {}) }
    },

    /** Swap the image a part shows. Setup mode changes the rig permanently; animate mode KEYS
     *  the swap at the playhead — `fade` (seconds) crossfades it in (0 = instant, right for
     *  blinks; ~0.15 melts mood changes). Pass null to show nothing. */
    swapImage(slotName: string, imageName: string | null, opts: { fade?: number; time?: number } = {}) {
      const s = useStore.getState()
      const slot = s.doc.slots.find((sl) => sl.name === slotName)
      if (!slot) return err(`no part named "${slotName}" (see getState().slots)`)
      let imageId: string | null = null
      if (imageName !== null) {
        const img = s.doc.images.find((i) => i.name === imageName)
        if (!img) return err(`no asset named "${imageName}" (see listAssets())`)
        imageId = img.id
      }
      if (s.mode === 'animate') {
        if (!activeAnim()) return err('no active animation (setActiveAnimation first, or setMode("setup") for a permanent swap)')
        if (opts.time !== undefined) {
          if (!Number.isFinite(opts.time)) return err('time must be a number (seconds)')
          s.setPlayhead(opts.time)
        }
        useStore.getState().keyAttachment(slot.id, imageId, opts.fade ?? 0)
        return { ok: true, keyed: true, time: useStore.getState().playhead, fade: opts.fade ?? 0 }
      }
      s.setSlotImage(slot.id, imageId)
      return { ok: true, keyed: false }
    },

    openImageEditor(name: string): Result {
      const img = useStore.getState().doc.images.find((i) => i.name === name)
      if (!img) return err(`no asset named "${name}"`)
      useStore.getState().openImageEditor(img.id)
      return OK
    },

    // world ↔ viewport coordinate conversion — for the rare interaction the API doesn't cover
    // (screen = world·zoom + pan, in CSS pixels relative to the stage canvas)
    screenFromWorld(x: number, y: number) {
      const cv = document.getElementById('kf-stage')
      if (!cv) return err('stage canvas not found (is the animator view open?)')
      const r = cv.getBoundingClientRect()
      const v = useStore.getState().view
      return { ok: true, clientX: r.left + x * v.zoom + v.panX, clientY: r.top + y * v.zoom + v.panY }
    },

    worldFromScreen(clientX: number, clientY: number) {
      const cv = document.getElementById('kf-stage')
      if (!cv) return err('stage canvas not found (is the animator view open?)')
      const r = cv.getBoundingClientRect()
      const v = useStore.getState().view
      return { ok: true, x: (clientX - r.left - v.panX) / v.zoom, y: (clientY - r.top - v.panY) / v.zoom }
    },
  }

  const g = globalThis as unknown as { keyframe: typeof api; __kfBanner?: boolean }
  g.keyframe = api
  // discoverability for agents poking at the console before reading any docs (once per page)
  if (!g.__kfBanner) {
    g.__kfBanner = true
    console.info(
      '🤖 window.keyframe — scripting API for AI agents. Start: keyframe.help() · keyframe.recipes() · docs: /llms.txt',
    )
  }
}
