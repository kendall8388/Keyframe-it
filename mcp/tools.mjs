// Schemas are advertised to clients and validated before dispatch.
const str = { type: 'string', minLength: 1 }
const bool = { type: 'boolean' }
const number = (minimum, maximum) => ({ type: 'number', minimum, maximum })
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum })
const object = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
const transform = { ...object(Object.fromEntries(['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'].map(k => [k, { type: 'number' }]))), minProperties: 1 }
const bones = { type: 'object', minProperties: 1, additionalProperties: transform }
const expected = object({ projectId: str, revision: integer(0, Number.MAX_SAFE_INTEGER) })
const textProperties = {
  str, font: str, size: number(1, 1024), bold: bool, italic: bool, outline: number(0, 100), fill: str, stroke: str,
  x: number(-16384, 16384), y: number(-16384, 16384), vertical: bool, distH: number(-100, 100), distV: number(-100, 100),
  warp: object({ kind: { enum: ['arc', 'arch', 'bulge', 'shellL', 'shellU', 'flag', 'wave', 'fish', 'rise', 'fisheye', 'inflate', 'squeeze', 'twist'] }, bend: number(-100, 100) }, ['kind', 'bend']),
}
const text = object(textProperties, ['str', 'font', 'size', 'bold', 'italic', 'outline', 'fill', 'stroke', 'x', 'y'])
const layerChange = { oneOf: [
  { ...object({ action: { const: 'add' }, name: str, src: str, text }, ['action', 'name']), oneOf: [{ required: ['src'], not: { required: ['text'] } }, { required: ['text'], not: { required: ['src'] } }] },
  object({ action: { const: 'update' }, id: str, patch: { ...object({ name: str, visible: bool, locked: bool, opacity: number(0, 1), mode: { enum: ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'hue', 'saturation', 'color', 'luminosity', 'lighter'] }, text: object(textProperties) }), minProperties: 1 } }, ['action', 'id', 'patch']),
  object({ action: { const: 'move' }, id: str, targetId: str, above: bool }, ['action', 'id', 'targetId', 'above']),
  object({ action: { const: 'delete' }, id: str }, ['action', 'id']),
] }
const tool = (name, description, inputSchema = object(), method, args = () => []) => ({ name, description, inputSchema, method, args })
export const definitions = [
  tool('keyframe_open', 'Open or resume a saved editor session in a dedicated Chrome profile. Call first; waits for project restoration.', object({ url: str })),
  tool('keyframe_methods', 'List scripting methods; read recipes through keyframe_call for rigging workflows.', object(), 'help'),
  tool('keyframe_call', 'Call a scripting method using positional arguments. Read keyframe_methods first. Mutations are saved; image results appear inline.', object({ method: str, args: { type: 'array' } }, ['method'])),
  tool('keyframe_screenshot', 'Show the editor UI. Prefer contact sheets to assess animation.'),
  tool('keyframe_session', 'Read active project, readiness and revision. Supply expected to edit tools to reject stale edits.', object(), 'sessionInfo'),
  tool('keyframe_list_projects', 'List projects saved in this connector profile.', object(), 'listProjects'),
  tool('keyframe_open_project', 'Save the active project and open a saved project by ID.', object({ projectId: str }, ['projectId']), 'openProject', a => [a.projectId]),
  tool('keyframe_save', 'Wait for the active project to commit to browser storage.', object(), 'saveProject'),
  tool('keyframe_build_animation', 'Build a complete clip atomically. Partial transforms carry forward from setup. loop:true copies the first pose to the end. replace:true replaces a clip and all its tracks. FPS is project-wide.', object({ spec: object({ name: str, duration: number(.05, 120), fps: integer(1, 60), loop: bool, replace: bool,
    poses: { type: 'array', minItems: 1, maxItems: 2048, items: object({ time: number(0, 120), bones, easing: { enum: ['linear', 'step', 'easeIn', 'easeOut', 'easeInOut', 'bezier'] }, bezier: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 } }, ['time', 'bones']) },
  }, ['name', 'duration', 'poses']), expected }, ['spec']), 'buildAnimation', a => [a.spec, a.expected]),
  tool('keyframe_configure_animation', 'Set clip duration and project FPS. Rejects shortening past keys/events.', object({ animation: str, duration: number(.05, 120), fps: integer(1, 60), expected }, ['animation']), 'configureAnimation', a => [a.animation, { duration: a.duration, fps: a.fps }, a.expected]),
  tool('keyframe_apply_pose', 'Apply bone transforms at a time in the active clip. Validates all names and values before editing. Use build_animation for a whole clip.', object({ bones, time: number(0, 120) }, ['bones']), 'applyPose', a => [a.bones, a.time === undefined ? {} : { time: a.time }]),
  tool('keyframe_contact_sheet', 'Show sampled frames with timestamps, empty frames and edge-touch warnings. Uses a fixed camera fitted to the clip; warnings indicate possible clipping.', object({ animation: str, samples: integer(2, 24), size: integer(64, 512) }), 'renderContactSheet', a => [a.animation, { samples: a.samples, size: a.size }]),
  tool('keyframe_check_animation', 'Check endpoint discontinuities, sampled invisible parts and rig problems. Warnings can be intentional; also review rendered frames.', object({ animation: str, samples: integer(2, 60) }), 'inspectAnimation', a => [a.animation, { samples: a.samples }]),
  tool('keyframe_export', 'Write an editable project JSON, animated GIF or Spine ZIP to disk. Returns an MCP resource and local path. Spine ZIP includes atlas, textures and a preview.', object({ format: { enum: ['project', 'gif', 'spine'] }, animation: str, version: { enum: ['3.8', '4.2'] }, binary: bool, size: integer(64, 1024), fps: integer(1, 60) }, ['format']), 'exportArtifact', a => [a]),
  tool('keyframe_image_layers', 'List editable image layers and stable IDs in bottom-to-top order.', object({ asset: str }, ['asset']), 'getImageLayers', a => [a.asset]),
  tool('keyframe_image_layer_png', 'Show one image layer as a PNG.', object({ asset: str, id: str }, ['asset', 'id']), 'getImageLayerPng', a => [a.asset, a.id]),
  tool('keyframe_edit_image_layers', 'Atomically add text or embedded image layers, edit properties/text, reorder or delete layers. Updates composite and editable layers. Close the human image editor first.', object({ asset: str, operations: { type: 'array', minItems: 1, maxItems: 100, items: layerChange }, expected }, ['asset', 'operations']), 'editImageLayers', a => [a.asset, a.operations, a.expected]),
  tool('keyframe_open_result', 'Save the project and show it in visible Chrome with the connector profile. Export project JSON to transfer to your usual browser.'),
]
/* ---------- Sprite Puppeteer (www.keyframe.it.com/sprite-puppeteer): pixel-art sprites, rigged or sprite-sheet ---------- */
const pp = (name, description, inputSchema = object(), method, args = () => []) => ({ ...tool(name, description, inputSchema, method, args), target: 'puppeteer' })
const dir8 = { enum: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] }
const ppKey = object({ t: number(0, 6), ease: { enum: ['io', 'out', 'in', 'lin', 'snap', 'back', 'hold'] }, pose: { type: 'object', additionalProperties: { type: 'number' } } }, ['t'])
const ppEvent = object({ t: number(0, 6), type: { enum: ['impact', 'slam', 'cast', 'step', 'launch', 'land', 'cheer'] }, at: str }, ['t', 'type'])
const ppSettings = { ...object({
  bg: { enum: ['crypt', 'checker', 'plain', 'green'] }, fps: integer(1, 60), scale: integer(1, 8), speed: number(0.25, 2), intensity: number(0.4, 1.6), glow: number(0, 1.5),
  hitStop: number(0, 0.16), overshoot: number(0, 1), follow: number(0, 1), fx: bool, smear: bool, stepped: bool, bones: bool, exportFx: bool, dummy: bool,
  format: { enum: ['sheet', 'godot', 'unity', 'gm', 'frames', 'spine'] }, which: { enum: ['one', 'all'] }, dirs: { enum: ['view', '4', '8'] },
  outline: { enum: ['off', 'repair', 'add'] }, rotsprite: { enum: ['auto', 'on', 'off'] }, facing: { enum: [1, -1] },
}), minProperties: 1 }
definitions.push(
  pp('puppeteer_open', 'Open Sprite Puppeteer (pixel-art sprite rigging, animation and play-testing) in the connector profile; optionally load a sample: "orc" or "knight" (sprite sheets: side, isometric, top-down) or "golem" (rigged). Returns the character state. Call first.', object({ sample: { enum: ['orc', 'knight', 'golem'] } })),
  pp('puppeteer_methods', 'List every Sprite Puppeteer scripting method with arguments, plus recipes. Reach methods without a named tool through puppeteer_call.', object(), 'help'),
  pp('puppeteer_call', 'Call any window.spritePuppeteer method with positional arguments. Read puppeteer_methods first. Image results appear inline; exports become files.', object({ method: str, args: { type: 'array' } }, ['method'])),
  pp('puppeteer_state', 'Current character: kind (rigged or sprite-sheet), moves, camera set and direction or views, settings, project.', object(), 'getState'),
  pp('puppeteer_play_move', 'Show a move on the stage, optionally from a time or paused.', object({ move: str, time: number(0, 60), play: bool }, ['move']), 'playMove', a => [a.move, { time: a.time, play: a.play }]),
  pp('puppeteer_set_view', 'Sprite sheets: camera set (side, iso8, topdown8, topdown4…) and direction (S = facing down). Rigged: drawn view (side, front, back, fq, bq). Both: facing 1 (right) or -1 (left).', { ...object({ set: str, dir: dir8, view: str, facing: { enum: [1, -1] } }), minProperties: 1 }, 'setView', a => [a]),
  pp('puppeteer_settings', 'Change settings through the panel: background (checker is transparent in exports), fps, pixel scale, speed, exaggeration, effects, export format, one/all moves, 4/8 directions.', ppSettings, 'setSettings', a => [a]),
  pp('puppeteer_move_guide', 'Rigged characters: pose channels with units, ranges and rest values, animation conventions, eases, events and the JSON shape for puppeteer_create_move. Read before creating a move.', object(), 'moveGuide'),
  pp('puppeteer_create_move', 'Rigged characters: add a keyframed move. keys list only channels that differ from rest; a loop flows back to its first key. replace: an existing custom move id to overwrite (keeps its id and hotkey).', object({
    spec: object({ name: str, dur: number(0.2, 6), loop: bool, keys: { type: 'array', minItems: 1, maxItems: 64, items: ppKey }, events: { type: 'array', maxItems: 32, items: ppEvent } }, ['dur', 'keys']), replace: str }, ['spec']), 'createMove', a => [a.spec, { replace: a.replace }]),
  pp('puppeteer_contact_sheet', 'A labelled grid of a move\'s frames (cells about 220 px): the way to judge a move. Defaults to the current move.', object({ move: str, samples: integer(1, 36), scale: number(0.1, 6), columns: integer(1, 12) }), 'renderContactSheet', a => [a]),
  pp('puppeteer_render_frame', 'One frame of a move as a PNG, transparent unless background:true.', object({ move: str, frame: integer(0, 9999), time: number(0, 60), scale: integer(1, 8), background: bool }), 'renderFrame', a => [a]),
  pp('puppeteer_load_image', 'Load a sprite from the local disk as a new rigged character (PNG, GIF, WebP, JPEG, .aseprite/.ase or .psd; layers keep their names). The skeleton auto-fits; check with puppeteer_contact_sheet.', object({ path: str, name: str }, ['path']), 'loadImage'),
  pp('puppeteer_export', 'Write an export to disk: sheet (PNG + Aseprite-style JSON), godot, unity, gm (GameMaker), frames (PNG zip), spine (rigged only), gif (one move) or project (.puppet.json). moves: current or all; dirs: view, 4 or 8.', object({ format: { enum: ['sheet', 'godot', 'unity', 'gm', 'frames', 'spine', 'gif', 'project'] }, move: str, moves: { enum: ['current', 'all'] }, dirs: { enum: ['view', '4', '8'] } }, ['format']), 'exportFile', a => [a]),
  pp('puppeteer_list_projects', 'List Sprite Puppeteer projects saved in this connector profile.', object(), 'listProjects'),
  pp('puppeteer_open_project', 'Open a saved Sprite Puppeteer project by ID.', object({ projectId: str }, ['projectId']), 'openProject', a => [a.projectId]),
  pp('puppeteer_save', 'Save the current character as a project, optionally naming it.', object({ name: str }), 'saveProject', a => [{ name: a.name }]),
  pp('puppeteer_screenshot', 'Show the Sprite Puppeteer page. Prefer puppeteer_contact_sheet to judge motion.'),
  pp('puppeteer_open_result', 'Save and show Sprite Puppeteer in visible Chrome with the connector profile, so the user can keep working.'),
)
/* ---------- MeshForge (www.keyframe.it.com/meshforge): 3D models — rig, animate, props, sprites ---------- */
const mf = (name, description, inputSchema = object(), method, args = () => []) => ({ ...tool(name, description, inputSchema, method, args), target: 'meshforge' })
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }
const views = { type: 'array', minItems: 1, maxItems: 7, items: { enum: ['front', 'threeQuarter', 'side', 'right', 'left', 'back', 'top'] } }
const rot = object({ yaw: { type: 'number' }, pitch: { type: 'number' }, roll: { type: 'number' } })
const boneTarget = { anyOf: [object({ aim: vec3, twist: { type: 'number' } }, ['aim']), object({ rot }, ['rot']), object({ rest: { const: true } }, ['rest'])] }
const mfKey = object({ t: number(0, 60), ease: { enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'step'] }, root: object({ move: vec3, turn: rot }), bones: { type: 'object', additionalProperties: boneTarget } }, ['t'])
const shape = { type: 'object', description: 'Character space: {box:{min,max}} | {sphere:{center,radius}} | {capsule:{a,b,radius}} | {piece:[x,y,z]} | {any:[…]}, optional minus' }
definitions.push(
  mf('meshforge_open', 'Open MeshForge (3D models: rig in the browser, animate from keyframe specs, prop bones, sprite sheets) in the connector profile, optionally opening a library model by id or name. A new profile starts with the example orc (rigged, 18 clips). Call first.', object({ model: str })),
  mf('meshforge_methods', 'List every MeshForge scripting method (window.meshforge) with arguments, plus recipes. Reach methods without a named tool through meshforge_call.', object(), 'help'),
  mf('meshforge_call', 'Call any window.meshforge method with positional arguments. Read meshforge_methods first. Images appear inline; exports become files.', object({ method: str, args: { type: 'array' } }, ['method'])),
  mf('meshforge_state', 'The open model (rigged? bone count, height), its animations, what is playing, any rig draft, unsaved changes.', object(), 'getState'),
  mf('meshforge_models', 'The MeshForge library in this connector profile: id, name, label (how it was made), status.', object(), 'listModels'),
  mf('meshforge_open_model', 'Open a library model in the viewer by id or name.', object({ model: str }, ['model']), 'openModel', a => [a.model]),
  mf('meshforge_import_model', 'Add a .glb from the local disk to the library and open it.', object({ path: str, name: str }, ['path'])),
  mf('meshforge_generate', 'Image → textured 3D model on the user\'s own fal.ai key (PAID unless MeshForge is in demo mode: ask the user first and pass confirmCost:true). image: a local PNG/JPEG/WebP path. Then meshforge_wait.', object({ image: str, model: str, options: { type: 'object' }, confirmCost: bool }, ['image'])),
  mf('meshforge_wait', 'Wait for a generation job to finish (up to timeout seconds), then meshforge_open_model.', object({ id: str, timeout: integer(5, 900) }, ['id']), 'waitForModel', a => [a.id, { timeout: a.timeout }]),
  mf('meshforge_skeleton', 'The open model\'s bones: name, parent, role, joint position and rest aim, in character space (+x right, +y up from the floor, +z forward; metres).', object(), 'getSkeleton'),
  mf('meshforge_animation_guide', 'How to write an animation spec (aim/rot/root/ease, grounding, anatomy, timing) plus the skeleton. Read before meshforge_build_animation.', object(), 'animationGuide'),
  mf('meshforge_build_animation', 'Keyframe spec → animation on the open rig, played at once. Bones take {aim:[x,y,z], twist} (point the bone that way, character space), {rot:{yaw,pitch,roll}} (degrees from rest) or {rest:true}. root.move [x,y,z] metres (feet are kept on the floor; y = jump height). Returns warnings and measurements. replace:true overwrites a clip of the same name.', object({
    spec: object({ name: str, duration: number(0.05, 60), loop: bool, fps: integer(5, 60), ground: { enum: ['auto', 'none'] }, keys: { type: 'array', minItems: 1, maxItems: 500, items: mfKey } }, ['name', 'duration', 'keys']), replace: bool }, ['spec']), 'buildAnimation', a => [a.spec, { replace: a.replace }]),
  mf('meshforge_contact_sheet', 'Frames of an animation from the front and side (or other views) in one labelled image: the way to judge motion.', object({ animation: str, samples: integer(2, 16), views, size: integer(96, 384) }), 'renderContactSheet', a => [a]),
  mf('meshforge_render_frame', 'One picture of the open model, optionally at a time in an animation, from a view (default threeQuarter).', object({ animation: str, time: number(0, 60), view: { enum: ['front', 'threeQuarter', 'side', 'right', 'left', 'back', 'top'] }, size: integer(128, 1024) }), 'renderFrame', a => [a]),
  mf('meshforge_inspect', 'Numbers for an animation: feet vs floor, foot sliding, loop gap, which bones move, hips travel.', object({ animation: str, samples: integer(2, 120) }, ['animation']), 'inspectAnimation', a => [a.animation, { samples: a.samples }]),
  mf('meshforge_start_rig', 'Rig the open model in the browser (free): a template skeleton (humanoid, humanoid_tail for lizard/shark folk, quadruped or chain) fitted to the mesh. Over ~150k triangles, meshforge_reduce first. facing: which way the model looks in its own space. Then meshforge_render_rig.', object({ template: { enum: ['humanoid', 'humanoid_tail', 'quadruped', 'chain'] }, facing: { enum: ['+z', '-z', '+x', '-x'] } }), 'startRig', a => [a]),
  mf('meshforge_render_rig', 'The model from the front and side with the draft joints drawn on it over a measuring grid (read coordinates off it). Props show purple; pass select to preview a selection in orange.', object({ views, size: integer(256, 1024), select: shape }), 'renderRig', a => [a]),
  mf('meshforge_set_joints', 'Move draft joints: {jointName: [x, y, z]} in character space. mirror (default true) moves the left/right twin too. Joints belong INSIDE the body.', object({ joints: { type: 'object', minProperties: 1, additionalProperties: vec3 }, mirror: bool }, ['joints']), 'setRigJoints', a => [a.joints, { mirror: a.mirror }]),
  mf('meshforge_free_arm', 'On a rig draft, before binding: cut an arm the model has fused to its body (a sleeve grown into a robe, an arm resting on the side) free along the crease, from the armpit down, and close both sides, so the arm can be raised without dragging the body\'s skin. side "L" | "R" (the character\'s own); from: where the cut starts, as a fraction down the upper arm (default 0.35). Leaves the model alone and says why if no clean cut exists. Undo with meshforge_call {method:"restoreArm", args:[{side}]}.', object({ side: { enum: ['L', 'R'] }, from: number(0, 0.9) }, ['side']), 'freeArm', a => [a]),
  mf('meshforge_add_prop', 'Give a prop (axe, sword, shield, staff, lantern) its own rigid bone under parent (usually a hand). Works on a rig draft or on a model already rigged (MeshForge or Meshy). The selection grows along the prop automatically; check with meshforge_render_rig (draft) or meshforge_contact_sheet. On a draft, hold:"hang" first moves a prop that stands apart (a lantern on the ground) into the hand, its top in the fist and the rest hanging below; holdAt:[x,y,z] names the point of the prop to put in the fist instead.', object({ name: str, parent: str, select: shape, grow: bool, hold: { enum: ['hang'] }, holdAt: vec3 }, ['parent', 'select']), 'addProp', a => [a]),
  mf('meshforge_bind_rig', 'Build the bones and automatic skin weights from the draft: method "heat" (bone heat, as Blender\'s automatic weights; default) or "nearest" (quicker). Existing animations are retargeted where the skeletons can be matched. Returns a weight check; then meshforge_flex_test.', object({ method: { enum: ['heat', 'nearest'] } }), 'bindRig', a => [a]),
  mf('meshforge_fix_weights', 'Find skin that follows the wrong limb (a hand moving part of a foot) and hand it to the bone it sits by. Returns what was fixed and a fresh check.', object(), 'fixWeights'),
  mf('meshforge_flex_test', 'Add a temporary clip (not saved) bending each limb, the spine, head and tail in turn; then meshforge_contact_sheet {animation:"Flex test", samples:12} to spot bad weights.', object(), 'flexTest'),
  mf('meshforge_preset_animation', 'Free ready-made motion fitted to the open rig: cycles walk | run | idle (bipeds, four-legged rigs, tails) and actions punch | swipe | kick | hit | jump | death | taunt (two-legged rigs). Multipliers speed, stride, arms (for actions: strength), bounce, tail (1 = default). Returns measurements.', object({ kind: { enum: ['walk', 'run', 'idle', 'punch', 'swipe', 'kick', 'hit', 'jump', 'death', 'taunt'] }, speed: number(0.25, 4), stride: number(0, 3), arms: number(0, 3), bounce: number(0, 3), tail: number(0, 3), name: str }), 'buildPresetAnimation', a => [a]),
  mf('meshforge_reduce', 'Free polygon reduction in the browser to about `triangles` (UVs, textures, rig weights and animations carry over); maxTexture (e.g. 2048) also scales textures down. Then meshforge_save with asNew:true to keep it as a copy.', object({ triangles: integer(500, 2000000), maxTexture: integer(256, 8192) }, ['triangles']), 'reduceModel', a => [a]),
  mf('meshforge_remesh', 'Free remesh: rebuild the open model as one clean, even mesh of about `triangles` (default 30000) with fresh UVs and its texture baked across (texSize 1024 | 2048 | 4096). Drops any rig: rig it again after. Then meshforge_save with asNew:true.', object({ triangles: integer(1000, 100000), texSize: { enum: [1024, 2048, 4096] } }), 'remeshModel', a => [a]),
  mf('meshforge_save', 'Save the open model (rig and animations) to the MeshForge library. A model saved from MeshForge before is updated; a generated or imported one gets a new entry.', object({ name: str, asNew: bool }), 'saveProject', a => [a]),
  mf('meshforge_export', 'Write the open model with every animation as a .glb to disk.', object({ format: { enum: ['glb'] } }), 'exportFile', a => [{ format: a.format || 'glb' }]),
  mf('meshforge_screenshot', 'Show the MeshForge page. Prefer meshforge_contact_sheet or meshforge_render_rig to judge work.'),
  mf('meshforge_open_result', 'Save (if changed) and show MeshForge in visible Chrome with the connector profile, so the user can keep working.'),
)
export const advertisedTools = definitions.map(({ method, args, target, ...definition }) => definition)
