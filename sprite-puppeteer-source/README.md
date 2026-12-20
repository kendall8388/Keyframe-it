# Sprite Puppeteer

Rig and animate pixel-art characters in the browser. Load a PNG (or several layers), place the skeleton, and play or export walks, attacks, deaths and more.

## Run it

Double-click `index.html`. It opens in your browser straight from this folder: no install and no server.

`dist/sprite-puppeteer.html` is the same tool squeezed into one file. Use it to send the tool to someone or keep a copy anywhere.

## Folder layout

```
index.html          page markup; loads the scripts below in order
css/app.css         all styles (light and dark themes)
js/data/golem.js    the sample stone golem and the joint template used for auto-rigging
js/data/orc.js      the sample orc (sprite sheets as a project record), read only when you open it
js/data/orc-hd-*.js the orc's HD look, one file per camera set, read only when you pick HD
js/data/knight*.js  the sample knight, the same way (pixel record + HD per camera set)
js/core/            engine: maths, image loading, skinning, drawing
  util.js           maths, easing, keyframes, 2D matrices
  sprite.js         pixel-grid detection, background removal, palettes, layers, glow, outline colour
  mesh.js           bone weights, the deforming mesh, cloth and jiggle, final bone matrices
  render.js         pixel buffer, rasteriser, RotSprite-style smooth rotation, stray-pixel clean-up
js/rig/bodies.js    body types (humanoid, four-legged, serpent, winged, blob), IK, joint limits, auto-fit
js/anim/            the moves
  core.js           registry, styles and feel presets, hit-stop, shared helpers
  humanoid.js       gait engine, walks, runs, attacks, kicks, reactions, magic, deaths
  creatures.js      moves for the other body types
  custom.js         your own moves (keyframes) and touch-ups on built-in moves
  fx.js             particles and event effects (dust, sparks, orbs, crumble, dissolve)
js/app/             the interface
  scene.js          settings, the animation controller, scene drawing, backdrops
  ui-base.js        loading sprites and layers, rig setup, layout
  studio.js         preview loop, style picker, skeleton drawing and joint dragging
  paint.js          part painting (prop, cloth, jiggle, bind)
  timeline.js       timeline strip and HUD
  play.js           play mode
  arena.js          arena stages (platforms, top-down) and the sparring partner
  controls.js       tabs and inspector controls, rig file save and load
  history.js        undo and redo
  editor.js         Edit tab: pose by dragging joints, keys, touch-ups, onion skin, motion paths
  pixels.js         pixel fixes painted onto single frames
  ai.js             "Describe a move" (optional fal.ai key or Claude host)
  face.js           blinks, open mouths, winces and swap-art layers
  outfits.js        outfits (saved layer sets), recolours and the all-looks export
  views.js          side, front, back and ¾ views; 4- and 8-direction export
  importers.js      Aseprite and PSD (Photoshop, Krita, Procreate…) layered import
  parts.js          cut-out parts: export the character cut up by bone, load edited parts back
  clip-model.js     source-frame sequences, variable timing, frame annotations and export selection
  sheet-tools.js    clip thumbnails, trim/reverse/holds, hitbox drawing and event markers
  grid-import.js    PNG grid import without JSON, with clip/direction assignment
  export-preview.js exact packed-page preview and reuse for downloads
  flip.js           sprite-sheet characters: a folder of rendered sheets played frame by frame
  projects.js       project library with autosave, and project files
  boxes.js          hurtboxes, hitboxes and per-frame events
  export.js         frame rendering, sheet packing (pages up to 4096 px), GIF, zip
  engines.js        Godot, Unity, GameMaker and PNG-frame exports
  spine.js          Spine skeleton export
  itabs.js          the tabs along the top of the right-hand panel
  zoom.js           stage zoom and pan
  agent.js          window.spritePuppeteer: the scripting API for AI agents (see below)
  bridge.js         hand-over to and from the Keyframe.it editor on keyframe.it.com (see Exporting for a game)
  boot.js           start-up and main loop
tools/build.py      rebuilds the files in dist/ after you edit the source
assets/golem.png    the sample golem as a normal image
```

The scripts are plain browser scripts that share one scope, so they have to load in the order listed in `index.html`. A new feature goes in its own file, added to that list.

## After editing

Run `python3 tools/build.py` to refresh `dist/`. You only need this for the single-file copy. `index.html` always runs the current source.

## Editing moves

The **Edit** tab poses any frame by dragging the coloured joints.

- On your own moves (under *My moves*) each drag sets a keyframe. Add, delete and ease keys, add impact or footstep events, and set the length, loop and hotkey.
- On built-in moves a drag records a touch-up that blends into the frames around it. Use **Copy as a new move** to take a built-in move apart freely.
- **Mirror** flips a pose left to right (front-facing art). **Swap sides** exchanges left and right limbs (side-view cycles).
- Onion skin and motion paths help you spot pops and bad arcs. Undo and redo cover rig, paint and edit changes (Ctrl+Z, Ctrl+Shift+Z).
- **Describe a move** drafts keyframes from a sentence. Use your own fal.ai key for a paid request or the built-in Claude host on claude.ai. Only text and pose channels are submitted.

Your moves and touch-ups are kept in this browser and saved inside rig files.

## First launch

The tool opens the sample orc, in the isometric view facing down, playing Idle on the checkerboard. The **Pixel / HD** switch on the stage swaps its look: Pixel is 128 px pixel art, HD the same renders as 256 px painted frames. HD loads the selected camera on demand from `js/data/orc-hd-<set>.js`; other cameras load only when selected. After that it reopens the last character you worked on. A link ending in `#orc`, `#knight` or `#golem` opens that sample.

## Scripting API for AI agents

`window.spritePuppeteer` lets an agent do everything without clicking: load a sample or its own art, pick the camera set and direction, play moves, see them as contact sheets, draft keyframed moves (rigged characters), change settings and export any format. Every method is async and returns JSON; `spritePuppeteer.help()` lists them with arguments and recipes. The Keyframe.it MCP server (`npx keyframe-mcp`) exposes it as `puppeteer_*` tools. Exports an agent asks for come back as data instead of downloads.

## Zoom and the panel tabs

- **Zoom:** the mouse wheel zooms at the pointer; **+** and **−** zoom on the character; **0** or the zoom label goes back to the whole stage. The buttons sit in the preview toolbar above the stage. Levels land on whole-pixel sizes so pixel art stays even.
- **Pan:** drag the stage in Animate. In Rig and Edit, drag an empty spot (joints and painting keep their drags), or drag with the middle mouse button anywhere. In Play the view follows your character.
- **Panel tabs:** the right-hand panel shows one group of cards at a time. Animate has Moves, Polish, Export, Looks and Sprite; Rig has Skeleton, Parts, Face & FX and Sprite; Edit has Pose, Pixels and Describe; Play has Arena and Controls. Each mode remembers the tab you left it on. Arrow keys move between tabs.

## Starting, saving and exporting

The start bar exposes **Use my sprite**, **Import sprite sheets** and the three samples.
**Frame character** centers the current animation at a useful pixel-aligned zoom; **Fit**
returns to the whole stage. Saving status is visible under the start bar, alongside a
project-file backup action. Failed browser writes stay pending and replacing a character
requires saving successfully or explicitly discarding changes.

Exports show a workload estimate and a cancellable progress dialog. Rendering, trimming,
GIF encoding and archive creation yield to browser input. Oversized individual frames and
jobs over the frame-memory budget fail before a file is handed off. Single animations can
span multiple 4096px sheet pages; frame pivots, hitboxes and events are preserved.

HD sample files load per camera. Loaded looks remain in project backups so switching looks
does not throw away the other cameras. The optional standalone one-file build still carries
all bundled artwork for offline use.

Usage events contain only allowlisted formats, character kinds and bundled sample IDs.
The deployed site leaves reporting disabled on Hobby. After choosing a supported custom-event
plan, set the Vercel build variable `PUPPETEER_CUSTOM_EVENTS=1` and redeploy. Do Not Track and
Global Privacy Control disable this reporting. No images, filenames, project names or IDs
are included in usage events. Ordinary page-view analytics keep their existing behavior.

## Sheet clips, boxes and export previews

**Slice PNG sheet…** imports a grid without JSON. Set rows, columns, margin, spacing and
frame rate, then name clips by their numbered cell ranges and directions. Aseprite JSON
imports retain individual frame durations and forward/reverse/ping-pong tag order.

The **Clips** tab trims a sheet clip by source frame, changes playback order/looping and
sets frame holds. All edits reference the original artwork and can be reset. The
**Boxes & events** tab draws or numerically adjusts a hurtbox/hitbox over a frame range,
removes/restores automatic boxes, and adds/clears/restores frame events. A configured
projectile release can be moved to one frame. Project files carry these annotations.

**Frames → Choose…** exports selected animations. **Preview packed sheet…** displays the
actual pages with dimensions, PNG sizes, transparency and optional pivot guides. Guides
are never burned into exports. The same packed result is reused for download while the
character/settings stay unchanged. Spine exports use a separate skeleton/atlas path.

Each exported frame carries its own duration. Godot and Unity resources retain holds;
the GameMaker README shows the advance helper needed to play them. GIF delays use the
format's 10 ms precision. Sheet thumbnails are capped at 256; the full timeline and
exports still include every frame.

## Projects

Every character saves itself in the browser as you work: all its views, joints, painted parts, moves, styles, outfits and fixes. The **Projects** button in the header lists your characters. From there you can open, rename, duplicate or delete them, or start a new one. The tool reopens the last character when you come back.

**Save project file** writes everything to one `.puppet.json`, and **Open project file** reads it back, in any browser. Storage in a browser belongs to that browser alone. The copy on claude.ai and the copy opened from this folder each keep their own library, so use project files to move characters between them.

## Aseprite and PSD files

Load an `.aseprite`/`.ase` or `.psd` file the same way as a PNG. Every visible layer becomes a sprite layer and keeps its name, so the usual name rules pick roles: `cape` becomes cloth, `sword` a prop, `eyes-closed` swap art, and so on. Hidden layers and hidden groups are skipped. From Aseprite the first frame is used, and tags named `side`, `front`, `back`, `front 3/4` or `back 3/4` each become a view. PSDs can be 8 or 16 bit, RGB or grayscale, as saved by Photoshop, Krita, Procreate, Photopea or GIMP.

## Cut-out parts (no more stretching)

Animating one flat picture has to stretch pixels at the joints, and a limb that moves away leaves nothing behind it. Games avoid this by drawing the character in parts, one layer per bone, each drawn whole. The tool does the cutting for you:

1. Rig the character, then click **Export parts** in the Rig tab's *Cut-out parts* card, as Aseprite or PSD. Each bone gets its own layer ("Forearm L", "Head"…). Other parts keep a tag, like `smoke [jiggle Head]` or `sword [prop Forearm R front]`. At every joint, the part drawn behind already has a starter overlap. A hidden **guides** layer circles each joint, and a hidden **reference** layer shows the whole sprite.
2. In your art program, paint each part out to its joint circles and under its neighbours: the side of the torso behind an arm, the top of a thigh under the hips. Keep the layer names and the canvas size.
3. Click **Load parts back**. The joints stay where they were, and every part moves as a solid piece.

Loading the export back without changes already stops the stretching. Painting the hidden areas is what makes it look hand-drawn. Any layered file whose layers are named after bones loads the same way, and the *Rigid part* role is in the layer list too.

## Sprite-sheet characters

Click **Sample orc** in the Sprite card (or in Projects) to see one: an orc rendered in Blender with 18 moves and a thrown axe, in side, isometric and top-down views. **Sample knight** is a sword-and-shield knight with 14 isometric moves (block, dodge, shield bash, spin slash, death…) plus walk, run, idle and attack in side and top-down views. Some of its isometric moves were rendered in HD only; their pixel look is the HD frames at half size in the pixel look's palette.

Already have every move drawn or rendered (from Blender, Aseprite or any sheet exporter)? Click **Load sprite sheets…** in the Sprite card and pick the folder, or drop the folder on the stage. The frames play exactly as drawn: nothing is rigged, bent or stretched.

- **What it reads:** a `manifest.json` listing camera sets, moves, looks, cell sizes and pivots, or, without one, each sheet's JSON (TexturePacker or Aseprite, hash or array, with `frameTags` such as `walk_SE`). Folders name the rest: `pixel/topdown8/orc_topdown8_walk.json` is the *pixel* look, *topdown8* camera.
- **Camera and direction:** pick the camera set and direction in the Sprite card. A side view drawn facing right is mirrored for left, and a missing diagonal uses its mirror or the nearest drawn direction.
- **What gets added:** events from the sheet notes and from the frames themselves (the impact frame or frames, take-off and landing from the jump arc, the thud of a fall), hurtboxes from the solid body in each frame and hitboxes from what reaches past the idle pose (all round it for a spin). They go into every export like a rigged character's.
- **Thrown things:** a sheet named like `axe_projectile` is a projectile, not a move. A throw whose notes name it ("leaves the hand on frame 6 … caught on frame 13") launches it on that frame from the hand, and brings it back when it is caught. It flies, hits the dummy or the sparring partner in Play, and shows in the preview and the GIF. Sheet exports leave it out of the thrower's frames (in a game it is its own sprite) and add a `throw` event naming it; the projectile exports as its own animation.
- **Moves your movement plays:** crouch-walks, backing away and sidesteps (`crouch_walk`, `walk_back`, `shuffle_left`, `shuffle_right`) have no key in Play. Hold ↓ to crouch and add ← → to sneak. With the sparring partner in the arena you keep facing it: moving away backs off, and in top-down moving sideways sidesteps.
- **Looping moves** that are not movement (a spin attack, a cheer, Hover, a looping move of your own) play twice in Play, then stop, and any other move or an arrow key takes over straight away. Knocking the sparring partner out plays the cheer.
- **Arena:** the platform and training stages use the side view; the top-down stage switches to a top-down or isometric set and walks in its eight drawn directions.
- **Exports:** sheet + JSON, Godot, Unity, GameMaker and PNG frames, with 4 or 8 directions taken from the current camera set. Spine needs a rig, so it is off for these characters.
- **Projects:** the character saves like any other, with the current look's sheets inside the project.

Rig, Edit, styles, outfits and exaggeration are for rigged sprites, so they are hidden while a sheet character is loaded. **Load PNG…** or **Sample golem** goes back.

## Arena

In the **Play** tab, pick a stage:

- **Training room:** the single screen with the dummy.
- **Platforms:** ledges sized to your jump. Jump onto them and walk off them.
- **Top-down:** move in eight directions. Front, back and ¾ views are used as the character turns.

Tick **Sparring partner** to add a tinted copy of your character that walks up and attacks. Hits between the two use the same hurtboxes and hitboxes as the exports, so you can see how moves trade before they go into a game.

## Exporting for a game

Pick a **Format** in the Export card. Every format carries a hurtbox, hitboxes and events for each frame, measured from the feet. Tick *Show hit and hurt boxes* to see them on the stage.

- **Sprite sheet + JSON:** a PNG and Aseprite-style JSON. Big exports are split into pages of up to 4096 px.
- **Godot 4:** a SpriteFrames resource and a ready `.tscn` scene. The scene has an AnimatedSprite2D, Hurtbox and Hitbox areas, and a helper script that moves the boxes each frame. It sends `anim_event` and `hit_started` signals and turns the character around its feet.
- **Unity:** the sheet comes pre-sliced into sprites (point filter, pivots on the feet). You also get one clip per move with its events, an Animator controller and `SpritePuppeteerBoxes.cs` for the colliders.
- **GameMaker:** one `_stripN` image per move, so each imports as a sprite with all its frames. A GML script sets origins and speeds, and reads the boxes and events.
- **PNG frames:** numbered PNGs in a folder per move.
- **Spine skeleton:** Spine 4.1 JSON, an atlas and a PNG, for any Spine runtime. The sprite is cut into one part per bone, so bends show as rigid joints.

Each zip has a README with the steps for that engine.

**Keyframe.it.** On keyframe.it.com the two tools share a character back and forth through the browser's storage (bridge.js; the editor's side is `src/handoff.ts`):

- In the Keyframe.it editor, *Menu → Send to Sprite Puppeteer* renders the chosen clips as sprite sheets and opens `/sprite-puppeteer#from-keyframe`, which loads them as a sprite-sheet character.
- Here, *Open in Keyframe.it* (Export card, rigged characters) sends every move as a Spine skeleton to `/?from=puppeteer`, which opens it in the editor as bones and clips.

The button only shows on keyframe.it.com, where the editor is next door.

## Pixel fixes

In the **Edit** tab, pause on a frame and press **Paint pixels**. Use the pencil, eraser and colour picker to fix single pixels on that frame. Fixes belong to that move, style and frame, and go into every pixel export. They're saved in rig files and can be undone.

## Faces and swap art

In the **Rig** tab, the *Face* card lets you paint over the eyes and the mouth. Blinks then close the eyes from the top with the skin colour around them, and shouts, roars and casts open the mouth. **Auto expressions** adds idle blinks, winces on hits and open mouths on impacts.

For hand-drawn versions, load an extra layer and set its role to **Swap art** (names like `eyes-closed.png`, `mouth-open.png`, `hand-open-left.png` or `alt.png` are picked up automatically). A swap layer only shows while its channel is on: blink, mouth, left or right hand, or alternate. All five channels can be keyed in the Edit tab.

## Outfits and colours

Hide layers with the dot buttons in the Sprite panel and save the combination as an outfit ("No cape", "Unarmed"). A recolour groups the sprite's colours; change a swatch and the whole group follows, keeping its shading. **Export all looks** makes one sheet for every outfit and recolour.

## Directions

Add front, back and ¾ views of the same character in the Sprite panel. Each view has its own joints, and they all share the moves, styles, outfits and recolours. Front and back views step in place for walks and runs. Set *Directions* in Export to 4 or 8 to pack every direction into one sheet (tags like `walk_down`, `walk_left`); left is the side view mirrored, and a missing ¾ view falls back to the front or back view.

## Rig files

**Save rig .json** stores joints, painted parts, face marks, layer roles, cloth settings, chosen styles, outfits, recolours, your moves, touch-ups and pixel fixes for the view you're on. Version 4 files save parts in a newer format that includes jiggle parts. Older version 3 files still load.
