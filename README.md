# 🦴 Keyframe.it.com
A browser-based **2D skeletal (bone) animation** editor. Build a rig from images and
bones, pose it, keyframe transforms on a timeline, and play the animation back — all in
the browser, saved to a simple custom JSON format.

## Run

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production build to dist/  (≈74 KB gzipped, zero runtime deps)
npm run preview   # serve the production build locally
```

## AI animate (text → keyframes)

**✨ AI Animate** lets you describe a motion ("wave hello", "idle breathing", "jump") and
have Claude generate keyframes on your current rig, which you can then refine. It calls the
Anthropic API **directly from your browser** using your own API key (stored locally, never
sent anywhere else) and the `claude-opus-4-8` model with structured outputs. Get a key at
console.anthropic.com. The model is told your bone names, hierarchy, and setup poses, and
returns per-bone keyframes that become a new animation. Pick the **model** (Opus 4.8 for
best quality, Sonnet 4.6 for balanced, Haiku 4.5 for fastest/cheapest) and toggle the
**thinking** quality boost; the dialog shows a live **estimated cost per generation**
(roughly $0.07–$0.31 on Opus with thinking, down to under a cent on Haiku — billed to your
own key, token-based, no subscription). The model is prompted with real animation
principles (anticipation, follow-through, overlap, weight, ease-and-hold), is told which
bones are core/limb/secondary so it trails hair and cloth behind the body, and sets
**per-keyframe easing** (not a uniform smooth curve) so accents and settles land — then you
refine in the graph editor. Animation quality depends heavily on the rig: pivots at the true
joints and clean parts animate far better than a rig with a misplaced bone.

## AI rig (image → skeleton + parts)

**✨ AI Rig** turns a character image into a *starting rig* for you to refine. Pick an
image and tell it what kind it is — **one flat image**, **parts on a transparent
background**, or **a part sheet** — and Claude (vision) places a bone skeleton at the
character's joints, slices each body part out onto its bone, sets the back-to-front draw
order, and (on by default) adds a **mesh + skin weights** so parts bend cleanly. It builds a
**production-style skeleton** — a segmented spine (hips → spine → chest → neck → head),
clavicles, two-segment limbs, and short **secondary chains** for hair, capes, scarves and
other flowing bits (so they can follow through when animated). The AI also tags each part
with how deformable it is, which sets the mesh: **rigid** props (armor, weapons) stay crisp
with no mesh, **normal** parts get a 3×3 grid, and **soft** parts (hair, cloth, the torso)
get a fine 5×5 mesh weighted *across their bone chain* so they bend smoothly. In Basic mode
(where parts aren't tagged), only clearly-soft parts (hair, cloth, capes…) get a mesh — hard
parts like armor, boots and limbs stay **rigid** so they pose cleanly with no skin warping.
If a rig still warps when you pose it, the Inspector shows a **🧊 Make all parts rigid**
button that strips every mesh in one click (the rig is FK — bones move their parts; meshes
are only for soft deformation). **Auto mesh + weight is off by default** — rigs come out as
rigid cutouts that pose cleanly; turn it on only if you want soft skin deformation. A **detail**
setting controls ambition: **Basic** (default) asks for a smaller, more reliable skeleton —
best for one-shot results — while **Rich** requests the full production skeleton above.
Parts the model boxes on empty space are dropped automatically (no invisible phantom slots).

**Sketch the skeleton yourself (most reliable).** Locating joints is the AI's weakest task, so
you can do it instead: tick **"Sketch the skeleton myself"**, then click on your image to drop
joints — each new joint chains from the last, and clicking an existing joint lets you branch a
new limb from it (e.g. both arms off the chest). When you rig, those joint positions are sent to
Claude as **fixed** — it only names the bones and slices the parts onto them, so the skeleton is
exactly what you drew and can't drift off the body. You can also **drag a joint** to
fine-tune it after placing.

**Nudge a part back into place.** In Setup mode with the **Select** tool, click a part in
the Hierarchy and a yellow handle appears at its anchor — drag it to slide that part's art
wherever it belongs (handy for fixing a slice the AI boxed in the wrong spot). A **clean-up pass** (also on by default) trims empty margins off each slice
and flood-fills a solid background away from the corners, so parts come out tighter and
less boxy (parts are re-centered after trimming, so they stay in place). The clean-up only
flood-fills a background it's confident is solid (uniform corners) with a tight color
tolerance, so it won't eat dark artwork on a dark backdrop. For a flat assembled image it
also **feathers the rectangular seams** — where a part's box cuts straight through the body
(e.g. an arm overlapping the torso), that edge is faded so it blends into the part behind
instead of showing a hard rectangle. The result loads
as a new project; nothing is pixel-perfect — it's a rough
rig you adjust (nudge bones, retouch the slices, repaint weights) and then animate, by
hand or with **AI Animate**. **For the best rig, feed it a character in a neutral A- or
T-pose**, facing forward with arms and legs apart, on a plain or transparent background —
dynamic action poses, overlapping limbs, and busy backgrounds produce a rougher skeleton. Same API-key handling as AI Animate (your key, stored
locally, called directly); same **model**/**thinking**/**estimated cost** controls
(roughly $0.08–$0.33 per rig on Opus with thinking — the image adds input tokens).

## Poser (pose-to-pose animation)

**🤸 Poser** lets you animate by key poses instead of by hand-keying channels. Arrange the
character into a pose, **📸 Capture** it, repeat for a few poses, then **Build animation** —
the tool interpolates between them in order (and loops back to the first if you want), giving
you a finished animation you can refine in the timeline. **Apply** loads a saved pose back
onto the rig to view or tweak. Only bones that actually change between poses get keyed, so
the result stays clean.

## Import from Photoshop (PSD)

Separate your character's parts onto **layers in Photoshop**, then either drag the `.psd`
onto the canvas or use **🗂 Import PSD…**. Every visible layer is added to the scene as its
own part, positioned exactly where it sits in the PSD — so the character assembles itself.
With **🦴/layer** checked (the default), each layer also gets its **own bone** at the part's
centre, and bones are **auto-parented by name** into a real hierarchy — e.g. `foreArmL`
becomes a child of `upperArmL`, `handL` a child of `foreArmL`, the leg chain
thigh → shin → foot, hair under head, limbs under the torso. Naming is fuzzy (it copes with
`Left Upper Arm`, `upperArmL`, even typos), and anything it can't place stays under the root.
Re-parenting keeps every part exactly where it was. Unchecked, all parts attach to the root
and you rig bones over them yourself. Groups are flattened to their layers. The **import mode** (dropdown by the button) controls how much rigging happens:
**Parts only** (just the slots under root — rig it entirely yourself), **A bone per layer**
(each part on its own movable bone, flat), or **Auto-rig hierarchy** (bones auto-parented by
name — the default).

**Let the AI rig your imported parts.** Once the parts are in the scene (from a PSD or any
import), open **✨ AI Rig** and pick the **⚡ Parts already in the scene** option — Claude reads
the named, positioned parts, places a bone skeleton at the joints, and attaches each part to a
bone, *without moving any artwork*. It's the cleanest way to rig: the parts are already
perfectly separated, so the AI only has to figure out the skeleton. Soft parts (hair, cloth)
are auto-meshed and skinned so they deform; everything else stays rigid for clean posing. (PSD parsing uses the `ag-psd` library — the only other runtime dependency besides
the Anthropic SDK, and it's loaded on demand so it doesn't bloat the base app.)

## Projects & autosave

Work **autosaves to your browser** (IndexedDB) as you edit — a refresh never loses it.
**📁 Projects** opens the library: rename the current project, **Save now**, start a **New
project**, or open/delete any saved one.

**☰ Menu → 💾 Save** (or **Ctrl/Cmd+S**) writes a `.json` for sharing or backup. The first save
(or **💾 Save As…**) lets you **name the file** — on browsers that support it (Chrome/Edge) the
native **Save As** dialog opens so you pick the folder; elsewhere it downloads. After that,
**Save** re-writes the **same file with no dialog** (it remembers the file handle). The chosen
name becomes the project name, and starting a New project / opening another file forgets the
target so you never overwrite the wrong file. Illegal filename characters are stripped.

## Deploy

The build uses a relative base path, so `dist/` works at any URL — a GitHub Pages
subpath, a Netlify/Vercel root, even opened from disk.

- **GitHub Pages (automatic):** push this folder to a GitHub repo, then in
  *Settings → Pages* set **Source = GitHub Actions**. The included
  `.github/workflows/deploy.yml` builds and publishes on every push to `main`.

  ```bash
  git init && git add . && git commit -m "Spine Studio"
  git branch -M main
  git remote add origin https://github.com/<you>/spine-studio.git
  git push -u origin main
  ```

- **Netlify / Vercel:** point it at the repo with build command `npm run build` and
  publish directory `dist`. Or drag the `dist/` folder onto Netlify Drop.

- **Any static host / S3 / itch.io:** upload the contents of `dist/`.

## Concepts

- **Bone** — a node in a transform hierarchy (`x, y, rotation, scaleX, scaleY` relative
  to its parent). Bones inherit their parent's transform (forward kinematics). With the
  **Select** tool, a selected bone shows a gizmo: a blue **rotation ring** (drag to rotate,
  hold **Shift** to snap to 15°) and two green **scale handles** along the bone's axes (drag
  to squash/stretch). A live readout shows the angle or scale while you drag. Drag the bone
  body to move it, or the tip to aim it. With a bone selected, **arrow keys** nudge it
  (Shift = ×10) and **`,` / `.`** rotate it ±1° (Shift = ±15°). **Re-parent** a bone by dragging
  its row onto another bone in the Hierarchy panel — its world position is preserved.
- **Slot** — binds an image to a bone with a local offset and a draw order. The Inspector's
  **✏️ Edit…** button opens a **layered part editor**:
  - **Tools** — **brush** & **eraser** with adjustable **size *and* hardness** (soft, feathered
    edges through to hard), a live brush-size cursor, **💧 eyedropper** (pick a colour from the
    image), **✨ magic-erase** (flood-remove a colour), **🪄 magic-wand select** (click to select a
    similar-colour region), **🪣 fill** (flood-fill a region), **🅒 clone stamp** (alt-click a
    source, paint to copy), and **🪢 lasso select** (freeform region). Any selection (wand or lasso)
    can be *delete-inside* / *keep-only*, and confines the brush/eraser/fill/clone to it.
  - **✥ Move tool** (`V`) — grab the active layer and drag to reposition it.
  - **⛶ Transform** (`T`, or the *Transform layer* button) — a toggleable free-transform on the
    active layer: drag the **corner handles to scale**, the **top handle to rotate**, or **inside to
    move**. **Enter / ✓ Apply** bakes it; **Esc / ✕ Cancel** discards.
  - **Foreground / background colour swatches** sit at the bottom of the tool strip — **click one to
    open an in-app colour picker** (saturation/value square, hue slider, hex field, preset chips).
    **X** swaps, **D** resets to black/white.
  - **Layers** — add / duplicate / reorder / merge / delete layers, toggle visibility, set
    per-layer opacity, and choose a **blend mode** (Normal, Multiply, Screen, Overlay, Darken,
    Lighten, Dodge, Burn, Hard/Soft light, Difference, Hue/Saturation/Color/Luminosity, Add) — so a
    shading layer can multiply onto the art beneath it. Draw a pocket on its own layer over a coat,
    then **⤴ Save layer as new image** to pull it out as its own movable, recolourable asset — or
    **💾 Apply (flatten)** to bake every layer down into the one image.
  - **Effects** (per layer) — **▢ outline** (coloured stroke) and **◍ drop shadow**, with an
    adjustable width.
  - **Canvas** — **⌑ trim** transparent margins or **⤢ expand** by a margin so art can extend
    further out; plus **flip H/V** and **brightness / contrast / saturation** — each centred at **0**
    (drag left to reduce, right to increase, range −100…+100) with an editable number you can read
    or type to match settings across parts, and **↺** to reset to 0. All with undo.
  - **Zoom & navigator** — zoom in on fine detail with the **－ / Fit / ＋** controls, the zoom
    slider, or the **mouse wheel** (zooms toward the cursor). When zoomed in, drag with the
    **🖐 Pan** tool or drag the rectangle in the **navigator** thumbnail to move around. Painting
    stays pixel-accurate at any zoom.
  - **Full-screen, Photoshop-style workspace** — the editor takes over the whole window in a
    three-column layout: a **tool strip on the left**, the **canvas in the centre** (it fills the
    whole area, with the document floating on a dark workspace and a checkerboard behind transparent
    pixels), and the **navigator + layers + options on the right**. Zooming enlarges the *document*
    while the canvas area stays put, and you pan around it. Use the **🦴 Studio / 🖼 Image Editor**
    tabs in the top bar to flip back to the rig/animation workspace and back again — your edit
    session stays open the whole time (a **“Editing …”** chip in the Studio toolbar jumps you back
    in). **💾 Apply** flattens and returns to the Studio; **Cancel** discards.
  - **Keyboard shortcuts** — `B` brush, `E` eraser, `G` fill, `W` magic-erase, `S` clone, `L` lasso,
    `H` pan; **hold `Space`** to pan temporarily; `[` / `]` shrink/grow the brush; `Ctrl/⌘ +` / `-`
    zoom, `Ctrl/⌘ 0` fit; `Ctrl/⌘ Z` undo; `Esc` clears a selection or pops back to the Studio.
  - The **navigator** pops out into its own **floating panel** (click **🧭 Navigator & zoom** in the
    right panel) that hovers over the canvas — it holds the thumbnail *and* the zoom controls
    (− / Fit / + / slider), so they only take space when you want them.
  - More shortcuts: `V` move, `T` transform, `I` eyedropper, `W` magic-wand, `K` magic-erase,
    `X` swap colours, `D` default colours.
- **Editing images anywhere** — the part editor isn't tied to the slicer. The **🖼 Image Studio**
  button (top-right, next to *AI & Create*) opens the image browser to pick, import or edit any
  asset (or jumps straight back into an editing session you minimised). The same hub is on
  **Menu → 🖼 Images / Edit…**; from there click any image to edit it, **import** new images, or
  start from a **blank canvas**. The same editor also opens from the **Slice
  Sheet** dialog via **✏️ Edit sheet…** so you can clean up a whole sprite sheet *before* slicing.
- **Image** — an imported PNG/JPG stored inline (data URL) in the document.
- **Animation** — a named clip with a duration and per-bone tracks of keyframes. Each
  keyframe stores the bone's full local transform; values interpolate between keys.

## Easiest start

- The app opens on the built-in **🐱 Cat** — a layered cartoon character (head, torso, tail,
  arms, legs as separate parts). Click any part on the canvas to select it and drag to
  arrange it; select a part in the hierarchy and use **⤓ Replace image…** to swap in your own
  art. Reload it any time from **✨ AI & Create → 🐱 Cat (example character)**.
- Or just **drag an image file onto the canvas** — it instantly becomes a bone with that
  image attached, placed where you dropped it. Drop a part, select it, drop the next part
  to attach it as a child.

## Build a character from the Cat

1. **🐱 Cat (example character)** — a layered character (parts on the root bone) to learn on.
2. For each body part: select its slot, **⤓ Replace image…**, pick your art.
3. Drag parts on the canvas to arrange them, or adjust the slot `offset` in the Inspector. Add
   bones with **🦴 Add Bone** and re-parent parts to build a skeleton, then pose with **⛓ IK**.
4. Key your own moves with **● REC** in Animate mode (or flag a single bone's **◆ auto-key**).

## Workflow

1. **Setup mode** — build the rig.
   - **Drag & drop** image files onto the canvas to auto-create bones with art (easiest),
     or use the **Add Bone** tool: drag from a parent bone to create a child (drag
     direction = rotation, length = bone length).
   - **Import Images…**, then select a bone and **+ Slot** to attach an image manually.
     Adjust the slot offset in the Inspector.
   - **Select** tool: drag a bone's joint to move it, drag its tip to rotate.
2. **Animate mode** — create an animation (**+ New** in the timeline). With **● REC** on,
   posing a bone auto-keys it at the playhead (or press **◆ Key**). Move the playhead,
   pose again, repeat. Press **▶ Play** to preview. Double-click a keyframe to delete it.
   Toggle **● REC** off to move bones without recording.
3. **Save / Open** — the whole document serializes to JSON (see `src/types.ts`).

## Tools

| Tool | What it does |
| --- | --- |
| **Select** | Click a bone to select; drag its joint to move, drag its tip to rotate. |
| **Add Bone** | Drag from a parent bone to create a child bone. |
| **✛ Origin** | Move a bone's pivot without moving the artwork — the part's image **and** its child bones recompensate so the rig stays put visually. Perfect after a PSD import: drag a leg's pivot from the part centre up to the hip joint (or an arm's to the shoulder) so it rotates correctly. |
| **⛓ IK** | Drag the end bone of a limb and the whole chain follows (FABRIK). The chain auto-stops at the body, so grabbing a hand bends only that arm, not the torso. Works for 2-bone arms/legs and longer chains (tails, tentacles). Drag the **purple pole handle** (or use **⟲ Flip IK bend** in the Inspector) to control which way the elbow/knee bends. **Persistent IK targets:** select the end bone and **⛓ Add IK target** in the Inspector to pin a draggable green target — the limb reaches it *every frame*, so a hand/foot stays put even as you move or animate the body. Targets are **keyable**: in Animate mode with **● REC** on, dragging a target keys its position (shown as an ⛓ row in the timeline) so a foot can plant then lift — and the keyed trajectory is **ghosted in the viewport** (a green dashed path through the target keys) so you can see the motion arc. The AI scene-rig auto-adds targets to hands/feet. |
| **⬚ Mesh** | Free-form deformation + skinning. In a slot's Inspector, choose **⬚ Grid mesh** or **✎ Trace shape** (custom outline — only that shape draws). Drag the yellow vertices with the Mesh tool to bend the drawing. **🦴 Bind to bones** auto-weights the mesh to nearby bones so it bends *automatically* when the skeleton moves (linear-blend skinning); clear weights to hand-deform again. **Weight painting:** on a skinned mesh, pick a **paint** bone in the Inspector — the vertices show a blue→red heatmap of their weight to it; click/drag vertices to add weight, Shift to remove. |
| **▱ Box** | Bounding boxes — hit-detection polygons attached to a bone. Add one from a bone's Inspector (**▱ Box**), then drag the green vertices; **+ point** adds vertices. Stored in the JSON; not drawn in exports. |
| **∿ Path** | A spline (Catmull-Rom) bones can follow. Add one from a bone's Inspector (**∿ Path**), drag the purple points. Then on any bone, pick **+ constrain to path…** and a **pos** slider (0→1) slides the bone along the curve, oriented to the tangent. With **● REC** on, moving the slider keys the position (motion along a path). |

## Animation controls

- **● REC** — in Animate mode, posing a bone auto-keys it at the playhead.
- **Easing** per keyframe: linear, ease in / out / in-out, step (hold), or a **custom
  cubic-bezier curve** (pick "custom curve…" to open a draggable curve editor with
  presets and overshoot support). Select a keyframe (click its diamond) first.
- **Copy / Paste** keyframes (including their easing) to the playhead.
- **Onion skin** — faint blue (previous) / orange (next) ghosts of the pose around the
  playhead, to see your arcs.
- **Labeled time ruler** with tick marks; the playhead readout shows seconds and the frame
  number. Set the project **fps** in the timeline header — it drives the frame readout and is
  the default for export.
- **Clip library** — the **🎬 Clips ▾** menu lists every animation; switch, **duplicate** (⧉),
  **reorder** (↑/↓), or **delete** (✕) each one.
- **Root travel** — the **travel** field moves the character in X across the clip (a linear
  ramp on the root), turning an in-place walk cycle into one that crosses the screen.
- **Events** — press **⚑ Event** to drop a named marker (footstep, sfx…) at the playhead; they
  appear on an **⚑ events** row (click to select & rename, double-click to delete) and are
  saved in the document JSON for a game runtime to react to.
- **Pose tools** (timeline header): **⧉ Pose** copies the whole skeleton pose, **⎘ Pose**
  pastes it at the playhead, and **⇄ Mirror** flips the current pose left↔right (matching
  `…L`/`…R` and `Left`/`Right` bone names) — great for symmetric walk/idle cycles.
- **🚶 Make Cycle** — author one stride in the first half of a clip, then click this to fill
  the second half with a mirrored, offset copy and close the loop — turning a single stride
  into a full walk/run cycle (mirrors bone *and* IK-target keys).
- **Per-clip IK** — each animation has an **IK** toggle (when the rig has IK targets); turn it
  off to play a clip as pure FK without removing the targets other clips use.
- **⛓→🦴 Bake IK** — converts the active clip's IK motion into plain bone keyframes and turns
  IK off for *that clip only*, so it exports/plays identically without the solver while other
  clips keep their IK targets.
- Double-click a keyframe to delete it.
- **Mesh / FFD animation** — in Animate mode with **● REC** on, drag mesh vertices (Mesh
  tool) at different times to animate a deformation (a blink, a ripple). Green diamonds on
  the slot's **▦** row in the timeline are the deform keyframes.
- **Multi-vertex editing** — with the Mesh tool you can shape several vertices at once:
  **box-select** (drag on empty space to rubber-band a group; selected vertices turn cyan), then
  drag any of them to **move the group** together. Or set a **soft** radius in the Inspector for
  **proportional editing** — grabbing one vertex pulls nearby vertices with a smooth falloff (a
  magnet), great for organic deformation. Works in setup and (with REC) keys the deform.

### Auto-mesh & multi-mesh tools

- **✨ Auto-mesh** — in a slot's **Mesh** section, one click traces a mesh that follows the
  image's **alpha outline** and fills the inside with an even, **Delaunay** triangulation (the
  outline is resampled to uniform spacing and the interior uses a staggered grid), so triangles
  are smooth and equilateral rather than thin slivers. **Detail** controls outline fidelity;
  **Uniform** controls vertex density so the mesh bends more naturally at joints.
- **✏️ Guides** — draw freehand **topology guide strokes** over a part (e.g. an edge loop across a
  knee or elbow); **✨ Auto-mesh with guides** then seeds extra vertices along your strokes so the
  mesh follows them, giving you control over where it bends.
- **Work on many meshes at once** — **Ctrl/⌘-click** parts in the Hierarchy to multi-select them;
  a batch panel appears with **✨ Auto-mesh all · 🦴 Auto-weight · Smooth · Prune · Weld · Clear**,
  so you can trace, bind, smooth, prune small weights, weld coincident vertices, and clear across
  every selected mesh in one click instead of one-by-one.

## Sliders (apply an animation as a constraint)

A **🎚 Slider** (Toolbar → **🎚 Sliders**) is a constraint that applies a specific **frame of
another animation** on top of your current pose — its bone tracks *and* its deform
(blend-shape) tracks — mixed by an amount you choose. It lets you **reuse an animation,
drive complex motion from one bone, and mix/morph blend shapes without copy-pasting keys.**

The panel is a **floating, draggable side panel** (no dark backdrop) — drag its header to move
it, and the character stays fully visible and interactive while you scrub.

- **Manual** — pick a source animation and scrub its **frame**; the pose updates live.
- **Bone-driven** — choose a **control bone** + property (rotation / x / y / scaleX / scaleY)
  and an input range; the bone's value maps to the slider's frame (e.g. a dial bone that
  rotates 0→360° scrubs a 0→60-frame animation), so one bone automates the whole motion.
- **Keyable** — in Animate mode, **◆ Key frame at playhead** records the slider's frame in
  the current clip (a **🎚 row** appears in the timeline). The clip reuses the underlying
  animation by just keying the slider — no copied keys.
- **mix** blends the slider's effect 0–100%, so you can layer or morph between poses.

Sliders apply everywhere the rig renders — editor, the embeddable runtime player, and GIF /
sheet / video export — and round-trip through the JSON format (`sliders` + `sliderTracks`).

## Transform constraints (one bone drives another)

A **🔗 Transform constraint** (Toolbar → **🔗 Transform**) maps a **source** bone's properties
onto a **target** bone's — even **across types**, so translating a bone can rotate or scale
another. Each constraint has one or more **mappings**, each remapping the source property's
`[in min, in max]` range onto the target property's `[out min, out max]` range (properties:
rotation / x / y / scaleX / scaleY). The result blends onto the target by **mix**.

This drives mechanical rigs and automatic motion with almost no keyframes — a control bone that
rolls/unrolls a scroll, sprites that flip by facing direction, linkages, gauges, and dials. The
panel is the same floating, draggable style as Sliders (no backdrop, so the rig stays visible),
**mix is keyable** in an animation (a **🔗 row** appears in the timeline), and constraints apply
in the editor, runtime player, and export. JSON: `transformConstraints` + `transformTracks`.

> **Try it:** on a rig with two animations, open **🎚 Sliders**, add a slider that applies one
> clip's frame on top of the other, and drag it — the two motions blend independently.

## Controls

| Action | Input |
| --- | --- |
| Pan | Space + drag, middle-mouse drag, or drag empty canvas |
| Zoom | Mouse wheel (zooms toward cursor) |
| Select bone | Click its joint/tip |
| Move / rotate bone | Drag joint / drag tip |
| Delete selected bone | Delete / Backspace |
| Undo / Redo | Ctrl+Z / Ctrl+Shift+Z (also ↶ ↷ in the toolbar) |

Undo/redo coalesces a continuous drag into a single step.

## Runtime player (embed animations anywhere)

`src/runtime.ts` is a **standalone, dependency-free player** — no editor, no React, no store.
It loads a saved JSON document and plays its animations on a canvas, using the same
pose/skin/mesh engine the editor renders with (so playback matches exactly). Use it to run
your animations live in a game or website.

```ts
import { createPlayer } from './runtime'

const doc = await fetch('character.json').then((r) => r.json())
const canvas = document.querySelector('canvas')!
const player = await createPlayer(canvas, doc, {
  animation: 'idle',     // name or id; defaults to the first
  autoplay: true,
  loop: true,
  speed: 1,
  background: null,      // null = transparent
  skin: null,            // a skin id, or null for the base
  fit: 'contain',        // auto-frames the character to the canvas
  onEvent: (name, ev, animName) => {   // fires as playback crosses an event
    if (name === 'footstepL' || name === 'footstepR') playStepSound()
  },
})

player.play()
player.pause()
player.seek(0.5)
player.setAnimation('wave')
player.setSpeed(2)
player.setSkin('skinId')

// blending & layering
player.crossfade('run', 0.3)   // smoothly transition walk → run over 0.3s
player.mixTo('run', 0.5)        // hold a 50/50 blend (manual control)
player.setLayer('aim', 1.0)     // add an 'aim' pose on top of the base (additive)
player.setLayer(null)           // clear the layer

player.destroy()
```

### Sample player page

A ready-to-run embed lives at **`player.html`** (built into `dist/player.html`). Open it after
`npm run build`, or visit `/player.html` on the dev server. It loads the built-in template,
shows a button per clip, has play/pause · loop · speed · **Load .json**, and plays a short
**WebAudio click on each footstep event** — a working reference for wiring `onEvent` to sound.
Drop in any character you saved from the editor.

## Document format

The saved `.json` is a single self-contained document (art embedded as data URLs). The format
is **versioned and documented** in **[FORMAT.md](FORMAT.md)** — including the animation/event
schema and the texture-atlas JSON — so external loaders can read it stably. Additive (optional)
fields don't bump the version; `parseDoc` accepts older files unchanged and loads newer ones
forward-compatibly (unknown fields ignored).

It only imports the pure engine (`engine/pose`, `engine/skin`, `engine/mesh`, `math`), so it
bundles small and runs without the editor UI.

## Architecture

```
src/
  types.ts            Document data model (the custom JSON format)
  math.ts             2D affine matrix helpers
  store.ts            Zustand store — all document state + mutations
  io.ts               JSON export / import
  engine/
    pose.ts           Sample animation tracks, resolve world matrices (FK)
    imageCache.ts     Decode imported images, File -> ImageAsset
  components/
    Viewport.tsx      Canvas rendering + pointer interaction
    Toolbar.tsx       Modes, tools, import, save/open
    Hierarchy.tsx     Bone/slot tree
    Inspector.tsx     Numeric transform editing
    Timeline.tsx      Animation selection, scrubbing, keyframes
```

## Skins

A **skin** is a swappable set of per-slot images — different outfits or characters sharing
one skeleton + animations. In the **Hierarchy** panel's *Skin* bar, **+** creates a skin and
makes it active; while a skin is active, changing a slot's image (or **⤓ Replace image…**)
records the change *in that skin* instead of the base. Switch the dropdown back to **default**
to edit the base. Exports render the active skin.

## Export

**⬇ Export** renders the active animation to a shareable file — all dependency-free,
rendered off-screen and auto-framed to the character:

- **🎞 GIF** — animated GIF (built-in encoder), looping, transparent background.
- **🧩 Sprite sheet** — every frame tiled into one PNG grid.
- **🧱 Texture atlas** — all parts packed into one PNG + a JSON of frame rects. Each part is
  **trimmed** of its transparent margins (the JSON records each frame's `offset` and
  `sourceSize` so a runtime can place it correctly), shrinking the atlas. Pick a **resolution**
  (1× / 2× / 3×) to export crisp **retina** atlases; the JSON's `scale` field tells the runtime
  the multiplier.
- **🎬 WebM video** — recorded via `MediaRecorder` (needs a background color).
- **🧱 Atlas** — packs all images into one atlas PNG + a coordinates JSON (the standard
  way games load sprites efficiently). Doesn't need an animation.
- **🗂 PSD (layers)** — exports the character's setup pose as a layered Photoshop file: **one
  positioned layer per part** (rotation- and mesh-aware), plus a flattened composite. Open it in
  Photoshop / Krita / Procreate to repaint parts, then bring it back via **🗂 Import PSD** — a
  clean round-trip. Doesn't need an animation.
- **🌐 HTML** — one **self-contained** `.html` file you can double-click to open in any
  browser, or drop on a web host. The runtime engine, the skeleton, and every image
  (already embedded as data URLs) are inlined into the page — no server, no asset files,
  no dependencies. Choose the default clip, canvas size, transparent/solid background, and
  whether to embed **player controls** (clip buttons, play/pause, loop, speed, and a skin
  switcher when the rig has skins) or just autoplay a clean loop. Doesn't need an animation.

Pick FPS, size, background, or atlas padding in the export dialog. The HTML export reuses
the same [runtime player](#runtime-player-embed-animations-anywhere) the editor renders with,
bundled inline — so an exported page plays back pixel-identical to the editor.

## Problems view

The toolbar's **⚠ Problems** button (with a live count badge) opens a panel that gathers
every project issue in one place, so you don't have to hunt through the tree:

- **Errors** (red) — things that break rendering: a part on a deleted bone or image, a bone
  with a missing parent or a parent **cycle**, an invalid (NaN/∞) transform.
- **Warnings** (yellow) — correctness issues: duplicate bone/part/animation names, an empty
  animation, mesh weights on a deleted bone, orphaned animation tracks, broken
  slider/path/IK/transform constraints, a zero-scale bone.
- **Info** (blue) — tidy-ups: a part with no image, an unused image asset.

**Click any row to jump** straight to the offending item (selects the bone/part, switches to
the animation, or opens the image browser). Most problems carry a **one-click fix** —
reparent to root, detach a missing image, prune dead weights, rename uniquely, remove an
orphaned track, and so on. **✓ Fix all safe** applies every error + correctness-warning fix
at once (tidy-up *info* fixes stay opt-in). Every fix is a normal undoable edit.

## Sprite-sheet slicer

**✂ Slice Sheet…** opens a part sheet in a modal and cuts it into named images:

- **✨ Auto-detect** finds every sprite automatically (flood-fills connected pixels; works on
  transparent **or** solid-colour backgrounds) and boxes each one.
- **▦ Grid** slices a uniform `cols × rows` grid, skipping empty cells.
- **Draw** a box by dragging; **click** a box to select it, then **drag to move** or **drag its
  corner to resize**. Rename or delete any box in the side list.
- **Trim each part to its content** crops every slice to its non-transparent bounds, so parts
  come out tight regardless of how loosely you boxed them.
- **Add as** chooses what to do with the parts:
  - **✚ Parts in the scene (on root)** *(default)* — each part is added to the **scene** as a slot
    on the root bone, laid out where it sat on the sheet. They show up in the **Hierarchy** and
    on the canvas immediately (and in the **🖼 Images** library), ready to rig.
  - **🦴 Parts + a bone each (auto-rig)** — same, but every part also gets its own bone and the
    names are wired into a hierarchy.
  - **🧍 Assembled character (by name)** — name parts like `head`, `torso`, `upperArmL`,
    `foreArmL`, `handL`, `thighR`, `footR`… and they're **arranged into a standing humanoid**
    on a full skeleton (arm chains `upperArm→foreArm→hand`, leg chains `thigh→shin→foot`),
    sized from the parts — a finished starting figure to refine instead of scattered pieces.
  - **📦 Image library only (no scene)** — store the slices as assets without touching the scene.
    Add them later from **🖼 Images** (each has a **✚ Scene** button) or a bone's **+ Slot**.

> Previously the default only stored loose images, which made sliced parts seem to "vanish" —
> they were in the library but not the scene. The default now puts them straight into the scene.

## Hierarchy: hide, lock & per-bone auto-key

Hover any row in the **Hierarchy** for quick per-object controls:

- **👁 Hide** (parts) — hides the part **everywhere**: the editor viewport, exports, and the
  runtime player (like Spine's slot visibility). Hidden parts also drop out of the auto-framing
  bounds, so they don't leave empty space.
- **🔒 Lock** (parts and bones) — a locked part can't be picked, moved, or mesh-edited on the
  canvas; a locked bone can't be selected or posed. Great for pinning a finished limb out of the
  way while you work on another.
- **◆ Auto-key** (bones, in Animate mode) — flags a single bone to **always** write a keyframe when
  posed, even when the global **● REC** is off. Handy for tweaking one part's motion without
  arming recording for the whole rig.

## Structured data

`scripts/site-schema.mjs` generates the Studio identity, application records, page
types and breadcrumbs. The normal build publishes this JSON-LD into every sitemap
page, including the three standalone tools. Update app facts in that shared model;
do not hand-edit the generated schema blocks. Public FAQ markup comes from the
same content used to render the questions and answers.

`npm run test:schema` tests serialization and validation failure cases.
`npm run validate:schema` checks generated pages; add `-- --dist` to check the
production build. Validation also runs automatically during `npm run build` and
rejects broken references, inconsistent identities, missing metadata and malformed
JSON. It checks this site's schema contract, not eligibility for Google rich results.
Ratings, reviews and publication dates require verified source content before adding.

## Status

Implemented: bone rigging, image slots, setup posing, drag-&-drop auto-rigging, a built-in
example, guided onboarding, Record mode, keyframe animation with easing (linear / ease
in-out / step) + copy-paste, onion skinning, playback, save/load, **Move Origin** (pivot
editing), **FABRIK IK** (any chain length, auto-stops at the body), a **sprite-sheet
slicer**, and **undo/redo** (Ctrl+Z, drag-coalesced), **IK bend control**, a **cubic-bezier
curve editor** (custom easing with overshoot), an **idle character template** with one-click
art replacement, **export** to GIF / sprite sheet / WebM, **meshes + free-form deformation**
(textured triangles, grid or traced shapes), **FFD animation**, **bone weights/skinning**
(with a **weight brush** — strength, size, erase, soft falloff, and a **smooth/blur** mode),
**PSD import** (drop a `.psd` and every layer drops in as a positioned part),
**bounding boxes**, **skins** (swappable attachment sets), **paths** (spline constraints),
and **texture-atlas packing**. This covers Spine's full headline feature list, all built
from scratch with a custom JSON format and no runtime dependencies.
