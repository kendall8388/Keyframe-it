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
export const advertisedTools = definitions.map(({ method, args, target, ...definition }) => definition)
