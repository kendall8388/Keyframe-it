import { useMemo, useRef, useState } from 'react'
import { useDialogFocus } from './useDialogFocus'
import { useStore } from '../store'

// ---- documentation content (grounded in the actual features) ----------------

type Block =
  | { t: 'p'; text: string }
  | { t: 'sub'; text: string }
  | { t: 'steps'; items: string[] }
  | { t: 'list'; items: string[] }
  | { t: 'tip'; text: string }
  | { t: 'keys'; items: { k: string; d: string }[] }
  | { t: 'links'; items: { href: string; label: string; d: string }[] }

interface DocSection {
  id: string
  icon: string
  title: string
  blocks: Block[]
}

const SECTIONS: DocSection[] = [
  {
    id: 'start', icon: '🚀', title: 'Getting started',
    blocks: [
      { t: 'p', text: 'Keyframe.it is a 2D skeletal animation editor for game-ready sprites — especially slot-machine / game symbols. You build a skeleton over your art, pose and animate it, then export to pixi-spine (or GIF, sprite sheet, video).' },
      { t: 'sub', text: 'Start a project' },
      { t: 'list', items: [
        'New Slot Symbol — a blank square cell to drop art into. Bigger authors crisper; you can shrink later.',
        'Character / Monkey example — a fully rigged character with clips to explore and learn from.',
        'Slot symbols (gem, coin, seven…) — ready-made starters.',
        'Empty project — just a root bone, build from scratch.',
      ] },
      { t: 'p', text: 'Reopen this start screen any time by clicking the Keyframe.it logo (top-left).' },
      { t: 'tip', text: 'Your work autosaves to this browser. Find past work under the menu → 📁 Projects…' },
    ],
  },
  {
    id: 'saving', icon: '💾', title: 'Saving & backups',
    blocks: [
      { t: 'p', text: 'Every change autosaves to this browser. Browsers can clear a site’s saved data when the disk runs low, so keep a copy of work you care about on your computer too.' },
      { t: 'list', items: [
        'Ctrl+S (⌘S) saves the project as a .json file. In Chrome and Edge you pick the file once; after that Ctrl+S writes straight into it, even after a reload (the browser may ask once to allow editing the file again).',
        'Ctrl+Shift+S saves as a new file. Ctrl+O opens a project file, and Ctrl+S then saves back into that same file.',
        'The chip beside the project tabs shows where you stand: 💾 Save a copy (browser only), ● name (changes not in the file yet) or ✓ name (the file is up to date). Click it to save.',
        'Projects (menu → 📁 Projects…) shows whether the browser has agreed to keep your projects, and “Back up all projects” downloads every project as .json files in one .zip.',
        'After a long stretch of edits with no file copy, a reminder offers to save one.',
      ] },
    ],
  },
  {
    id: 'images', icon: '🖼', title: 'Images & assets',
    blocks: [
      { t: 'p', text: 'Every visible part is an image asset placed on a slot. Bring art in several ways:' },
      { t: 'list', items: [
        'Import Images… — one or more PNGs; drag-drop also works.',
        'Import PSD… — every layer becomes a part. Choose Parts only, a bone per layer, or auto-rig hierarchy in the menu.',
        'Slice Sheet… — cut parts out of a sprite/part sheet with ▭ Box, ⬭ Oval, ➰ Lasso, or 🪄 Wand (one click selects a part along its colour edge — tolerance sets how much). Ctrl+drag = perfect circle / square. Shift+click/drag ADDS a region to the selected part, Alt CARVES one out — combine several picks into one part. Works on library images too: click ✂ on any image in Images / Edit…, or use ✂ Apply & Slice in the image editor.',
        'Import Spine… — bring in an existing Spine export (see “Importing Spine”).',
      ] },
      { t: 'sub', text: 'Image editor' },
      { t: 'p', text: 'Open Images / Edit… for a full editor: layers with blend modes & opacity, brushes (Brush / Pencil / Ink), a bezier 🖋 Pen for paths & curves, editable 🅣 Text layers, fills & gradients, draw-shape tools, clone stamp, effects (outline / shadow), colour adjustments, and its own Undo/Redo. Selections: lasso, polygon, rect, ellipse, custom-shape stamp, magic wand, and a select brush — then Copy/Cut → layer, Transform (move / scale / rotate), Grow / Shrink / Feather / Stroke, or fill.' },
      { t: 'list', items: [
        '🅣 Text: click to place an editable “T:” layer — font (or upload your own .ttf/.otf/.woff2), size, bold/italic, thick outline, 13 warp styles (Arc, Bulge, Flag, Twist…), vertical stacking, and perspective/lean distortion. Reselect with the Text tool to re-edit live.',
        '🪞 Mirror (brush/eraser options) paints symmetrically across the vertical centre — ideal for faces and other symmetrical parts; a dashed guide marks the axis.',
        'Shift+click draws a straight line from the end of your previous stroke (classic Photoshop behaviour).',
        'Clean edges defringes magic-wand halos; flip / rotate / resize / trim live in the right panel.',
      ] },
      { t: 'tip', text: 'Fuzzy edges on export? They come from atlas edge-bleed — Clean edges and the exporter’s edge extrusion handle most of it.' },
    ],
  },
  {
    id: 'rigging', icon: '🦴', title: 'Bones & rigging',
    blocks: [
      { t: 'p', text: 'A bone is a pivot. Parts attached to a bone move/rotate/scale with it, and child bones inherit their parent’s motion — so rotating a hip swings the whole leg (forward kinematics).' },
      { t: 'sub', text: 'Build a skeleton' },
      { t: 'steps', items: [
        'Select a part in the Hierarchy or viewport.',
        'Add a bone for it (it’s created at the part’s pivot, as a child of the part’s current bone).',
        'Position each bone so its origin sits at the joint.',
        'Attach parts to bones — drag a slot row onto a bone row in the Hierarchy, or right-click for “Attach selected parts → bone”. Multi-select to batch.',
      ] },
      { t: 'p', text: 'The setup pose is the rig’s rest position. Re-attaching a part to a different bone preserves its on-screen position.' },
      { t: 'tip', text: 'Prefer fewer, well-placed bones. You can also let AI place a starting skeleton — see “AI rig”, or hand the job to your own agent via “Use with your AI”.' },
    ],
  },
  {
    id: 'posing', icon: '🎯', title: 'Posing & the gizmo',
    blocks: [
      { t: 'p', text: 'Select a bone or part and use the on-canvas gizmo to move, rotate, and scale it.' },
      { t: 'list', items: [
        'Drag the ring to rotate, the axis handles to scale on one axis, the gold circle for uniform (even) scale.',
        'Flip H / Flip V (in the Inspector) mirror a part by negating its scale — the gizmo handles stay correct when flipped.',
        'Lock a bone/part so it can’t be picked or moved by accident.',
      ] },
      { t: 'list', items: [
        'shearX / shearY (in the bone Inspector) skew a bone — great for isometric/2.5D perspective (e.g. scale ~0.86 + ~20° shear). Keyframeable like rotation/scale, and exported to Spine.',
      ] },
      { t: 'tip', text: 'For grounded characters, keep feet planted — animate with IK rather than scaling the body, so feet don’t float.' },
    ],
  },
  {
    id: 'draworder', icon: '🗂', title: 'Slots & draw order',
    blocks: [
      { t: 'p', text: 'Each part is a slot with a draw order (back-to-front). Reorder slots in the Hierarchy to control what’s in front.' },
      { t: 'p', text: 'When parts cross depth during a motion (a hand passing the face, a head turn), key the draw order at that time so occlusion changes mid-animation. AI animations add these automatically when needed.' },
      { t: 'tip', text: 'Each part has a tint (light) colour and an optional dark ◑ colour (“tint black”) so light and dark areas tint separately — great for metallic/shine looks. Both keyframe and export to Spine; the in-editor dark preview is approximate.' },
    ],
  },
  {
    id: 'animation', icon: '🎬', title: 'Animation & timeline',
    blocks: [
      { t: 'p', text: 'An animation (clip) is a set of keyframes over time. Pose the rig at a time, and a keyframe records each moved bone’s transform.' },
      { t: 'sub', text: 'Workflow' },
      { t: 'steps', items: [
        'Create or pick a clip, set its duration.',
        'Scrub the playhead, pose the rig, key the change.',
        'Set each key’s easing — easeInOut (smooth), easeOut (impacts/lands), easeIn (wind-ups), linear, step (snap/hold).',
        'Play to preview; loop for cyclic motion.',
      ] },
      { t: 'list', items: [
        'Transport controls jump to start/end and to the next/previous keyframe.',
        'The timeline IS a dope sheet — keys per bone and per property (deform, swaps, draw order, IK, sliders…). Shift+drag to box-select keys across rows, then drag any selected key to retime the whole group, or use ⟷ scale to stretch/compress the selection’s timing (speed a section up or slow it down). Collapse sub-tracks with ☰ Compact.',
        'Delete a keyframe with the ✕ Delete button (next to Copy/Paste) once one is selected, by double-clicking any key dot on a track, or by box-selecting several and deleting them together.',
        'Cyclic clips (idle, walk) must loop — the pose at the end should equal the pose at time 0.',
        'Layers (🎚 in the timeline header) preview one clip on top of another — e.g. an “aim” clip over a “run” clip, where the overlay only affects the bones it keyframes. It’s a preview aid; export still writes separate clips your runtime plays on multiple tracks.',
        '⚑ Event marks a moment your game engine should react to (footstep, hit, sfx). Select it to set int/float/string payloads, or an audio cue name + volume/pan — Keyframe.it doesn’t play the sound, it just exports the cue so your engine can.',
        '✨ Win FX (panel or ▦ Panels menu) drops ready-made, keyframed effect packs into the “win” clip — glow pulses, sparkles, coin bursts, payline light streaks, ⚡ electric arcs, star bursts, orbiting sparkles and more. Each is re-applyable and removable; counts are adjustable per pack.',
      ] },
      { t: 'tip', text: 'Uniform easeInOut everywhere is what makes animation look floaty. Vary easing deliberately for snap and weight.' },
    ],
  },
  {
    id: 'presets', icon: '🎞', title: 'Motion presets',
    blocks: [
      { t: 'p', text: 'Ready-made moves for any rig: Idle, Walk, Run, Jump, Attack, Hit, Knock-out, and for symbols and props Bounce, Pulse, Float, Wobble and Spin win. Open them from ✨ Presets in the timeline header or Menu → 🎬 Motion Presets…' },
      { t: 'list', items: [
        'Each preset becomes a new clip of ordinary keyframes, so you can retime and tweak any pose afterwards. Undo removes it in one step.',
        'Presets find body parts from bone names (thigh_L, upperArmR, pelvis, head, tail1…). “Near” limbs are the side drawn in front. If a move bends the wrong bone, open “Bones used” and pick the right one.',
        'Faces sets which way the character walks. Strength scales every swing and bob; Speed shortens or lengthens the clip.',
        'Walk and Run need two legs; Attack needs an arm. The symbol presets work on any rig, even a single bone.',
      ] },
      { t: 'tip', text: 'Treat a preset as a first draft: add your character’s personality with a few keys of your own (a head tilt, a longer anticipation).' },
    ],
  },
  {
    id: 'graph', icon: '📈', title: 'Graph editor',
    blocks: [
      { t: 'p', text: 'The Graph editor (a tab in the bottom dock) shows each channel as a curve. Drag keys and bezier handles to shape timing precisely — overshoot, anticipation, a sharp “whip”.' },
      { t: 'p', text: 'Time zoom is shared with the timeline, so both stay in sync.' },
    ],
  },
  {
    id: 'mesh', icon: '🕸', title: 'Meshes & weights',
    blocks: [
      { t: 'p', text: 'A mesh lets a part bend and flex instead of moving rigidly. Weights bind each mesh vertex to one or more bones, so the art deforms as bones move (skinning).' },
      { t: 'list', items: [
        'Only mesh parts that actually need to bend/squash/wave — rigid pivoted parts pose more cleanly.',
        'Single-bone weighting = rigid (no warp). Spreading weight across a far-swinging bone is what causes ugly warping.',
        'Free-form deform (FFD) keys the mesh vertices directly for shapes a skeleton can’t make.',
        'Per-attachment meshes: a slot can hold a different mesh for each image it swaps to (frame-by-frame mesh animation). In the Inspector’s Mesh section pick “edit mesh of” → an image, then Add mesh — each frame gets its own shape, weights and deform, and exports as separate Spine mesh attachments.',
      ] },
      { t: 'tip', text: 'If a meshed hand warps during a swing, re-bind it fully to its own hand bone so it stays rigid.' },
    ],
  },
  {
    id: 'markers', icon: '⌖', title: 'Hit-boxes & anchor points',
    blocks: [
      { t: 'p', text: 'Two non-drawn helpers can be attached to bones — they move with the rig but never render, and both export to Spine for your game to read.' },
      { t: 'sub', text: '▱ Bounding boxes (hit-boxes)' },
      { t: 'p', text: 'With the ▱ Box tool, click a part (selects its bone), then “＋ Add box” and drag the green points to shape a polygon. Click an edge to add a point, Alt-click (or right-click) a point to remove it. Runtimes use bounding boxes for hit detection — a hurt-box on a symbol, a click target, a collision shape.' },
      { t: 'sub', text: '⌖ Point attachments (anchors)' },
      { t: 'p', text: 'With the ⌖ Point tool, click to drop an anchor point on the selected bone (or the part under the cursor); drag to reposition and set its facing in the tool bar. A point is a bone-anchored position + rotation your game reads at runtime — a muzzle-flash origin, a pickup/spawn point, a trail emitter. Points export to Spine and round-trip back through Import Spine.' },
      { t: 'tip', text: 'Both are counted in the 📊 Metrics panel so you can see how many a rig carries.' },
    ],
  },
  {
    id: 'ik', icon: '🦿', title: 'IK (planted limbs)',
    blocks: [
      { t: 'p', text: 'Inverse kinematics keeps a foot or hand at a world target while the body moves over it — essential for believable walks and any grounded, leaning, or pushing pose.' },
      { t: 'list', items: [
        'Animate the IK target; the limb bones follow automatically (don’t also hand-key them).',
        'Mix blends IK influence from 0% (free FK) to 100% (full IK). Turn on REC and drag the mix slider to key it over a clip — fade IK in/out mid-animation (e.g. a foot that plants, then swings free).',
        'Softness eases the reach near full extension so the limb doesn’t snap straight.',
        'Stretch lets a chain elongate to reach a far target; volume-preserve squashes the other axis (squash & stretch).',
        'For free limbs in the air (waves, kicks), leave IK off and rotate the limb bones directly.',
      ] },
    ],
  },
  {
    id: 'springs', icon: '🌿', title: 'Springs / autosway',
    blocks: [
      { t: 'p', text: 'A spring on a bone makes its rotation lag toward the posed value — free, natural secondary motion for floppy parts (tails, ears, hair, cloth) that responds to the body’s movement and ambient wind.' },
      { t: 'list', items: [
        'Tune stiffness (higher = snappier), damping (higher = less bouncy), and wind response.',
        'In a chain, make tips floppier (lower stiffness) than their base.',
        'Spring only genuinely floppy parts — never limbs, hands, feet, head, or the core.',
      ] },
      { t: 'tip', text: 'Put secondary parts (hair, tails, cloth) on springs instead of hand-keying them — the body motion whips them naturally, and the sway bakes to keys on export.' },
      { t: 'p', text: 'By default springs are baked into keyframes on export, so the result matches the editor exactly. In the Spine 4.2 export you can instead tick “Springs → live physics” to emit them as real Spine physics constraints (re-simulated at runtime) — handy if you want to keep tweaking the physics in Spine, though it won’t match the editor preview exactly.' },
    ],
  },
  {
    id: 'constraints', icon: '🔗', title: 'Constraints & sliders',
    blocks: [
      { t: 'sub', text: 'Transform constraints' },
      { t: 'p', text: 'Map one bone’s property onto another’s (cross-type) — e.g. translating a control bone rotates or scales a target — remapped through a range and blended by a mix amount.' },
      { t: 'sub', text: 'Path constraints' },
      { t: 'p', text: 'Constrain a bone to a position along a spline path, optionally oriented to the tangent.' },
      { t: 'sub', text: 'Sliders' },
      { t: 'p', text: 'A slider applies a chosen frame of another animation on top of the current pose, mixed in. Drive it manually, key it over a clip, or wire it to a control bone / on-canvas joystick — great for reusing motion or blending shapes.' },
    ],
  },
  {
    id: 'use-with-ai', icon: '🤖', title: 'Use with your AI',
    blocks: [
      { t: 'p', text: 'Keyframe.it is built to be driven by an AI agent. Anything you can do by hand — slicing a sheet, rigging bones, meshing and weighting, keyframing, adding FX, exporting — an agent can do through the editor’s scripting API, working in this very tab while you watch.' },
      { t: 'sub', text: 'Getting started' },
      { t: 'steps', items: [
        'Open the 🤖 menu → “Use with your AI…” and copy the prompt it gives you.',
        'Paste it into Claude Code, Claude Desktop, Cursor, ChatGPT agent mode — anything that can drive a browser.',
        'It reads keyframe.it.com/llms.txt for the full API, then works directly in your editor.',
      ] },
      { t: 'sub', text: 'Why it works well' },
      { t: 'list', items: [
        '150+ methods covering the whole pipeline, with recipes that encode the right order of operations for rigging, meshing, idle loops and walk cycles.',
        'The agent can SEE its work: renderFrame and renderClip hand back real images, so it judges motion instead of guessing.',
        'Everything is undoable and checkpointed — ask it to checkpoint before an experiment and roll back if you don’t like the result.',
      ] },
      { t: 'tip', text: 'Exploring by hand? Open the browser console and run keyframe.help() for the same API listing.' },
    ],
  },
  {
    id: 'ai-animate', icon: '✨', title: 'AI animate',
    blocks: [
      { t: 'p', text: 'Describe a motion and Claude generates keyframes for your rig — applying real animation principles (anticipation, follow-through, arcs), plus springs, draw order, image swaps, color/tint, and IK where useful. Find it under the 🧠 AI menu.' },
      { t: 'sub', text: 'Symbol pack' },
      { t: 'p', text: 'In AI animate, switch to 🎰 Symbol pack to generate the full slot-symbol set — idle, win, drop, destroy — in one click. Idle loops, win pops with overshoot, drop falls and squash-lands, destroy collapses and fades fully out. Each lands as its own refinable clip.' },
      { t: 'sub', text: 'Setup' },
      { t: 'list', items: [
        'Paste an Anthropic API key (console.anthropic.com). It’s stored only in this browser and calls Claude directly; generations are billed to your key.',
        'Pick a model (Opus = best, Sonnet = balanced, Haiku = fastest). “Higher quality (thinking)” improves motion at extra cost.',
        'Build or load a rig first — AI animate needs bones to move.',
      ] },
      { t: 'list', items: [
        'Refine conversationally: after a generation, type an adjustment ("bouncier", "slower settle") in the ↻ Refine box — the updated clip replaces the previous one, and repeat refinements are cheap (the rig prompt is cached).',
        'The 🎰 Symbol pack generates its four clips mostly in parallel, so it takes roughly the time of two generations, not four.',
      ] },
      { t: 'tip', text: 'Generate, then refine: AI gives a strong first pass you adjust with ↻ Refine or tweak in the timeline — no need to start from a blank clip.' },
    ],
  },
  {
    id: 'ai-rig', icon: '🪄', title: 'AI rig',
    blocks: [
      { t: 'p', text: 'AI rig from image places a skeleton on a character and slices the parts onto it — a rough starting rig you refine and animate. Find it under the 🧠 AI menu.' },
      { t: 'list', items: [
        'Best input: one character in a neutral A/T-pose, facing forward, limbs apart, plain/transparent background.',
        'Sketch the skeleton yourself for the most reliable result — you place the joints, AI slices parts onto them.',
        'Scene rig (⚡) rigs parts already in the scene (e.g. from a PSD import) without needing an image.',
        'Auto mesh + weight is optional — off gives rigid parts that pose more cleanly.',
      ] },
    ],
  },
  {
    id: 'import-spine', icon: '🦴', title: 'Importing Spine',
    blocks: [
      { t: 'p', text: 'Menu → 🦴 Import Spine… brings an existing Spine 3.8/4.x export into Keyframe.it. Select its .json, .atlas, and .png together. Binary .skel files can’t be read: re-export from Spine with JSON as the format.' },
      { t: 'p', text: 'It rebuilds bones (rotation, translation, scale, shear, inherit rules), slots (colour, dark/tint-black colour, blend mode), region art, point attachments, and per-clip animations — bone, colour (incl. two-colour), attachment-swap, and draw-order timelines. Named events import with their int/float/string/audio payloads.' },
      { t: 'p', text: 'Meshes come in as real deformable meshes (geometry, UVs, triangles and bone weights) with their deform timelines. Skins import as skins. IK constraints, transform constraints and path constraints (with their paths) are rebuilt with their mix timelines, and Spine 4.2 physics constraints come in as bone springs. Clipping masks import too.' },
      { t: 'sub', text: 'Not yet imported (warned on import)' },
      { t: 'list', items: [
        'Clipping and sequence timelines (the masks themselves import; their keyed changes don’t).',
        'Bone-weighted clipping masks.',
      ] },
      { t: 'tip', text: 'Great for the “export placed art from Spine → rig & animate here” workflow, or to refine AI-generated Spine JSON.' },
    ],
  },
  {
    id: 'export', icon: '⬇', title: 'Exporting',
    blocks: [
      { t: 'p', text: 'Menu → ⬇ Export… offers several outputs:' },
      { t: 'list', items: [
        'Spine bundle (.json + .atlas + .png) — loads directly in pixi-spine and other Spine runtimes; every clip is baked so IK, springs, and constraints transfer faithfully. Includes a self-contained test.html you can double-click to preview.',
        'Large projects automatically split across multiple texture pages (.png, _2.png, _3.png…) so no single atlas texture exceeds the safe 2048×2048 GPU limit — all pages are referenced in the one .atlas file.',
        'A 2× resolution option supersamples the texture for crisp high-DPI output.',
        'Point attachments (⌖ Point tool) export as Spine points — invisible bone-anchored markers with a position + facing your game reads at runtime to spawn muzzle flashes, pickups, or trail emitters. They round-trip through Import Spine too.',
        'Binary skeleton (.skel): tick it in the Spine 4.2 export for a compact binary skeleton instead of .json — noticeably smaller and faster for the runtime to load. It loads the same way in spine-pixi-v8; the bundled test.html still previews it.',
        'GIF, sprite sheet, and video need an animation; Atlas, HTML, and PSD work without one.',
        'Package Project (.zip) bundles the project + all images to share with teammates.',
        'Menu → 🕹 Send to Sprite Puppeteer renders the clips you pick as sprite sheets (one scale for all, so moves line up) and opens them in Sprite Puppeteer as a character: play-test it in the arena, then export for Godot, Unity or GameMaker. The way back: in Sprite Puppeteer, Export → Open in Keyframe.it brings a rigged sprite here as bones and clips.',
      ] },
      { t: 'tip', text: 'Keep the .json, .atlas, and .png together in the same folder when loading the bundle in your game.' },
    ],
  },
  {
    id: 'problems', icon: '⚠️', title: 'Problems & metrics',
    blocks: [
      { t: 'p', text: 'The Problems panel flags issues that would break an export or look wrong — empty parts (a slot with no image/clip), duplicate names, sliders pointing at a missing animation, and similar.' },
      { t: 'tip', text: 'Aim for zero problems before exporting — each one names the part/clip involved so you can jump straight to it.' },
      { t: 'sub', text: '📊 Metrics' },
      { t: 'p', text: 'The 📊 Metrics panel (add it from the ▦ Panels menu) shows live counts for the rig — bones, slots, images, meshes, mesh vertices, weighted meshes, constraints, spring bones, bounding boxes, points — plus a rough draw-call estimate and per-clip timeline/keyframe totals. Handy for keeping a symbol lightweight: mesh vertices are the main cost, and additive/multiply/screen slots break draw-call batching.' },
    ],
  },
  {
    id: 'support', icon: '☕', title: 'Support & feedback',
    blocks: [
      { t: 'p', text: 'The ☕ coffee button (top-right, next to the Problems button) is the home for supporting the project and sending us feedback.' },
      { t: 'list', items: [
        'Buy me a coffee — optional donations that fund development. Thank you!',
        'Suggest a feature — tell us what you’d like to see.',
        'Report a bug — describe what happened; include steps if you can.',
      ] },
      { t: 'p', text: 'Suggestions and bug reports go straight to the developers. Leave your email if you’d like a reply (it’s optional).' },
      { t: 'tip', text: 'Use the buttons at the bottom of this Help window to jump straight to the feedback form.' },
    ],
  },
  {
    id: 'shortcuts', icon: '⌨', title: 'Keyboard shortcuts',
    blocks: [
      { t: 'p', text: 'Shortcuts are context-aware — the viewport, timeline, graph editor, and image editor each own their own keys. Most viewport keys are ignored while you’re typing in a field.' },
      { t: 'sub', text: 'Anywhere' },
      { t: 'keys', items: [
        { k: 'Ctrl/⌘ + S', d: 'Save project' },
        { k: 'Ctrl/⌘ + Z', d: 'Undo' },
        { k: 'Ctrl/⌘ + Shift + Z  ·  Ctrl + Y', d: 'Redo' },
      ] },
      { t: 'sub', text: 'Viewport — posing & camera' },
      { t: 'keys', items: [
        { k: 'Space (tap)', d: 'Play / pause the animation' },
        { k: 'Space (hold) + drag', d: 'Pan the canvas' },
        { k: '+ / −', d: 'Zoom in / out' },
        { k: '0', d: 'Reset zoom to 100%' },
        { k: 'F', d: 'Frame the whole skeleton' },
        { k: 'Arrows', d: 'Nudge selected bone (Shift = ×10)' },
        { k: ', / .', d: 'Rotate selected bone ∓1° (Shift = ±15°)' },
        { k: 'M', d: 'Mirror the current pose left↔right' },
        { k: 'Shift + click a part', d: 'Setup: add/remove it from the multi-selection' },
        { k: 'Shift + drag empty space', d: 'Setup: rubber-band select parts — drag any selected part to move them all together' },
        { k: 'Selection box grips', d: 'Multi-selection: circle above the box rotates the group around its center (Shift = 15° steps), corner square scales it (Shift = 0.1 steps)' },
        { k: '[ / ]', d: 'Send selected part back / forward in draw order' },
        { k: 'Shift + K', d: 'Key constrained — bake the post-IK/constraint pose into keyframes' },
        { k: 'Delete / Backspace', d: 'Delete the selected bone' },
        { k: 'Esc', d: 'Exit the active tool back to Select' },
      ] },
      { t: 'sub', text: 'Timeline / dope sheet' },
      { t: 'keys', items: [
        { k: 'Wheel', d: 'Zoom the time axis' },
        { k: 'Shift + Wheel', d: 'Pan the visible time window' },
        { k: 'Alt + drag a key', d: 'Retime freely, ignoring frame snap' },
        { k: 'Shift + drag a track', d: 'Box-select keys across rows' },
        { k: 'Drag selection', d: 'Retime the whole box-selection together' },
        { k: '⟷ scale (drag)', d: 'Stretch / compress the selection’s timing (Alt = no snap)' },
      ] },
      { t: 'sub', text: 'Graph editor (click the curve area first)' },
      { t: 'keys', items: [
        { k: 'Ctrl/⌘ + C  /  V', d: 'Copy selected keys / paste at the playhead' },
        { k: 'Arrow ← / →', d: 'Nudge selected keys ∓1 frame (Shift = 5)' },
        { k: 'Delete / Backspace', d: 'Delete selected keys' },
        { k: 'Alt', d: 'Insert / drag without frame snapping' },
      ] },
      { t: 'sub', text: 'Image editor (full-screen)' },
      { t: 'keys', items: [
        { k: 'B / E / G / R', d: 'Cycle a tool group: Brush→Pencil→Pen · Eraser→Magic erase · Fill→Gradient · Draw rect→ellipse→line→shape stamp (long-press a toolbar slot for the menu)' },
        { k: 'V A Y W K S L P M O U Q I H', d: 'Move · Pen (paths) · Text · Wand · Magic erase · Clone · Lasso · Polygon · Rect select · Ellipse select · Shape select · Select brush · Eyedropper · Pan' },
        { k: 'A (Pen) workflow', d: 'Click places corner points, click-DRAG pulls out curves; drag a point to move, Alt-drag to reshape its curve, Backspace removes the last, Enter makes a selection — or Fill / Stroke the path from the tool options' },
        { k: 'Y (Text) workflow', d: 'Click the canvas to place, type in the tool options (font / size / bold / italic / outline / warp), Enter or ✔ Place makes an EDITABLE “T:” layer. Reselect a T: layer with the Text tool to change wording, style, warp (Arc, Arch, Bulge, Shells, Flag, Wave, Fish, Rise, Fish eye, Inflate, Squeeze, Twist — bend sets how much, negative flips), ↕ vertical stacking, h-dist perspective, v-dist lean — or drag it, all live. Painting on it with other tools turns it into plain pixels. ⬆ Font… loads your own .ttf / .otf / .woff2 (kept locally)' },
        { k: 'Gradient / Line drags', d: 'Gradient paints foreground → background along the drag; Line draws at brush size — Shift snaps both to 45°. Draw tools clip to the selection when one is active' },
        { k: 'M / O + drag', d: 'Rectangle / ellipse select (Shift = perfect square / circle) — e.g. circle a knob, then ⭱ New asset to make it its own image in the library, or Cut → layer' },
        { k: 'U + drag', d: 'Custom shape select — upload any PNG silhouette once, then stamp its alpha as the selection (Shift keeps its proportions)' },
        { k: 'Enter / Backspace / Esc', d: 'Close / remove last point / cancel a polygon-lasso outline' },
        { k: 'Q + drag', d: 'Select brush — paint a selection (Alt removes from it)' },
        { k: 'Ctrl/⌘ + J', d: 'Copy the selection to a new layer (Shift = cut)' },
        { k: 'Ctrl/⌘ + D', d: 'Deselect' },
        { k: 'Ctrl/⌘ + A', d: 'Select all' },
        { k: 'Ctrl/⌘ + Shift + I', d: 'Invert the selection' },
        { k: 'Right-click canvas', d: 'Context menu: deselect / invert / grow / shrink / feather / stroke / transform / copy & cut to layer / fill / delete' },
        { k: '[ / ]', d: 'Brush size down / up' },
        { k: 'X', d: 'Swap foreground / background colour' },
        { k: 'D', d: 'Reset to default black / white' },
        { k: 'T', d: 'Transform the selection (or the layer when nothing is selected) — Enter applies, Esc cancels' },
        { k: 'Ctrl/⌘ + + / − / 0', d: 'Zoom in / out / fit' },
        { k: 'Esc', d: 'Clear selection, or exit the image editor' },
      ] },
      { t: 'tip', text: 'Most buttons also show their shortcut in the tooltip when you hover them.' },
      { t: 'sub', text: 'Scripting & AI agents' },
      { t: 'tip', text: 'The editor exposes a scripting API on window.keyframe (open the browser console and run window.keyframe.help()). Read the document as JSON, pose and key bones by name, move the playhead, and export Spine JSON — handy for power users, test scripts, and AI browser agents like Claude. Edits are undoable and update the UI live.' },
      { t: 'sub', text: 'Guides' },
      { t: 'links', items: [
        { href: 'https://www.keyframe.it.com/pixi-spine', label: 'Load your export in PixiJS', d: 'the full workflow plus copy-paste spine-pixi-v8 code' },
        { href: 'https://www.keyframe.it.com/slot-symbol-animation', label: 'Slot symbol animation', d: 'idle / win / drop / destroy clips and the win-FX library' },
        { href: 'https://www.keyframe.it.com/spine-alternative', label: 'Coming from Spine?', d: 'what maps across, and what differs' },
        { href: 'https://www.keyframe.it.com/llms.txt', label: 'llms.txt', d: 'the scripting API reference for AI agents' },
      ] },
    ],
  },
  {
    id: 'tips', icon: '💡', title: 'Tips & workspace',
    blocks: [
      { t: 'list', items: [
        'Ctrl+S saves (re-saves to the same file once you’ve saved before).',
        'Work autosaves to this browser; reopen past projects from menu → 📁 Projects…',
        'The ▦ Panels menu (top-left) shows/hides every panel — Hierarchy, Outliner, Assets, Inspector, Timeline, Graph, Sliders, Transform, Win FX, Poser, Transitions and 📊 Metrics. Panels dock into side/bottom zones and can be tabbed; save arrangements as named layout presets.',
        'Refreshing reopens your last session from autosave — to get an updated bundled example, re-load it from the start screen.',
      ] },
    ],
  },
]

// ---- rendering --------------------------------------------------------------

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case 'p': return <p>{b.text}</p>
    case 'sub': return <h4 className="help-sub">{b.text}</h4>
    case 'tip': return <div className="help-tip">💡 {b.text}</div>
    case 'list': return <ul>{b.items.map((it, i) => <li key={i}>{it}</li>)}</ul>
    case 'links': return (
      <ul className="help-links">
        {b.items.map((it, i) => (
          <li key={i}>
            <a href={it.href} target="_blank" rel="noreferrer">{it.label}</a> — {it.d}
          </li>
        ))}
      </ul>
    )
    case 'steps': return <ol>{b.items.map((it, i) => <li key={i}>{it}</li>)}</ol>
    case 'keys': return (
      <dl className="help-keys">
        {b.items.map((it, i) => (
          <div className="help-key-row" key={i}>
            <dt><kbd>{it.k}</kbd></dt>
            <dd>{it.d}</dd>
          </div>
        ))}
      </dl>
    )
  }
}

const blockText = (b: Block): string =>
  'text' in b
    ? b.text
    : b.items
        .map((it) => {
          if (typeof it === 'string') return it
          if ('k' in it) return `${it.k} ${it.d}`
          return `${it.label} ${it.d}` // links: searchable by title + description
        })
        .join(' ')
const sectionText = (s: DocSection) => (s.title + ' ' + s.blocks.map(blockText).join(' ')).toLowerCase()

export function HelpModal() {
  const open = useStore((s) => s.helpOpen)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog,open)
  const close = () => useStore.getState().setHelpOpen(false)
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState(SECTIONS[0].id)

  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => (q ? SECTIONS.filter((s) => sectionText(s).includes(q)) : SECTIONS), [q])
  // the section to show: keep the current one if it still matches, else the first match
  const active = (filtered.find((s) => s.id === activeId) ?? filtered[0]) ?? null

  if (!open) return null

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} className="modal help-modal" role="dialog" aria-label="Help and documentation" aria-modal="true" onKeyDown={e=>{e.stopPropagation();if(e.key === 'Escape') close()}}>
        <div className="modal-head">
          <span>❓ Help &amp; Documentation</span>
          <a className="help-online" href="/docs/keyframe-it" target="_blank" rel="noopener" title="The full guide and FAQ on the website">Online docs &amp; FAQ ↗</a>
          <button className="ob-x" aria-label="Close help" onClick={close}>✕</button>
        </div>
        <div className="help-search">
          <input
            autoFocus
            placeholder="Search the docs…  (springs, IK, export, symbol pack…)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="help-body">
          <nav className="help-nav">
            {filtered.length === 0 && <div className="help-empty">No matches.</div>}
            {filtered.map((s) => (
              <button
                key={s.id}
                className={active && s.id === active.id ? 'on' : ''}
                onClick={() => setActiveId(s.id)}
              >
                <span className="help-nav-ic">{s.icon}</span> {s.title}
              </button>
            ))}
          </nav>
          <div className="help-content">
            {active ? (
              <>
                <h3>{active.icon} {active.title}</h3>
                {active.id === 'start' && <button className="on" onClick={() => { close(); useStore.getState().setQuickStartOpen(true) }}>Open the quick start guide</button>}
                {active.blocks.map((b, i) => <BlockView key={i} b={b} />)}
              </>
            ) : (
              <div className="help-empty">Nothing matches “{query}”.</div>
            )}
          </div>
        </div>
        <div className="help-foot">
          <a className="help-contribute" href="/contribute?tool=keyframe-it#first-tasks" target="_blank" rel="noopener">Help improve the 2D editor ↗</a>
          <button onClick={() => { close(); useStore.getState().openFeedback('suggestion') }}>💡 Suggest a feature</button>
          <button onClick={() => { close(); useStore.getState().openFeedback('bug') }}>🐞 Report a bug</button>
        </div>
      </div>
    </div>
  )
}
