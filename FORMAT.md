# Spine Studio document format

The editor's **Save** writes a single JSON file describing the whole skeleton, its art, and
its animations. This is the canonical, stable format — load it with the bundled runtime
(`createPlayer`) or your own engine.

## Versioning

The top-level `version` field is the **format version** (currently **1**). The rule:

- **Additive, optional fields do not bump the version.** Everything added since v1 (IK,
  events, root motion, per-clip flags, …) is optional — a loader written for v1 can ignore
  unknown fields and still render correctly.
- A bump only happens for a change that would **break** older loaders. `parseDoc` accepts any
  `version ≤ FORMAT_VERSION`, and a *newer* file loads with a console warning (its unknown
  fields are ignored).

Coordinates are screen-space: **+x right, +y down**. Rotation is **degrees, clockwise**, with
0 pointing along +x. All transforms are **relative to the parent bone**.

## Top level — `SkeletonDoc`

```jsonc
{
  "version": 1,
  "name": "My Character",
  "fps": 30,                 // optional, default 30
  "bones":  [ Bone ],
  "slots":  [ Slot ],        // draw order = ascending `order`
  "images": [ ImageAsset ],
  "animations": [ Animation ],
  "skins":         [ Skin ],            // optional — swappable attachment sets
  "paths":         [ Path ],            // optional — spline constraints
  "pathConstraints": [ PathConstraint ],// optional
  "ikConstraints": [ IkConstraint ],    // optional — persistent IK targets
  "sliders":       [ Slider ],          // optional — apply a frame of another animation
  "transformConstraints": [ TransformConstraint ], // optional — bone property→property maps
  "boundingBoxes": [ BoundingBox ],     // optional — hit polygons (not drawn)
  "poses":         [ Pose ]             // optional — named pose snapshots
}
```

All optional fields are additive — older files (without `sliders` etc.) load unchanged.

### `Bone`
```jsonc
{ "id": "upperArmL", "name": "upperArmL", "parentId": "chest" | null,
  "length": 70, "setup": Transform }
```
`Transform` = `{ "x", "y", "rotation", "scaleX", "scaleY" }`.

### `Slot`
```jsonc
{ "id": "...", "name": "handL", "boneId": "handL", "imageId": "img-3" | null,
  "offset": Transform, "order": 5, "mesh": Mesh? }
```
A `Mesh` (optional, for free-form deform / skinning) holds `vertices`, `uvs`, `triangles`,
`cols`, `rows`, and optional per-vertex `weights` (`{ boneId, weight, bindX, bindY }[][]`).

### `ImageAsset`
```jsonc
{ "id": "img-3", "name": "handL", "src": "data:image/png;base64,…",
  "width": 30, "height": 30 }
```
Art is embedded inline as a data URL, so the document is self-contained.

Images edited in Image Studio may also have an optional `editorDocument` (version 1).
It stores the canvas `width`/`height`, `activeId`, and a bottom-to-top `layers` array.
Each layer contains its `id`, `name`, `visible`, `locked`, `opacity`, blend `mode`, a
full-canvas PNG `src`, and optional editable `text` styling/position. The regular image
`src` remains the finished composite used by renderers and exports. `sourceFingerprint`
detects a composite replaced outside the editor, so stale layers are not reopened.
Apply saves this editing data in the project; Cancel discards the current session.
Layer PNGs increase project size. Custom font files remain in the editor's local font
library and must be installed again when editing text on another device.

### `Animation`
```jsonc
{
  "id": "walk", "name": "walk", "duration": 1.0,
  "tracks": { "<boneId>": { "boneId", "keys": [ Keyframe ] } },
  "deformTracks":     { "<slotId>": { … } },   // optional — mesh vertex animation
  "constraintTracks": { "<id>": { … } },        // optional — path-constraint position
  "ikTracks":         { "<ikId>": { "ikId", "keys": [ {time,x,y,easing} ] } }, // optional
  "sliderTracks":     { "<sliderId>": { "sliderId", "keys": [ {time,frame,easing} ] } }, // optional
  "transformTracks":  { "<constraintId>": { "constraintId", "keys": [ {time,mix,easing} ] } }, // optional
  "ikEnabled": true,                            // optional, default true
  "rootMotion": { "x": 110, "y": 0 },           // optional — root travel over the clip
  "events": [ AnimEvent ]                       // optional
}
```
A `Keyframe` = `{ "time", "value": Transform, "easing", "bezier"? }` where `easing` is one
of `linear | step | easeIn | easeOut | easeInOut | bezier` (`bezier` uses the 4-number
`bezier` control points).

### `AnimEvent`
```jsonc
{ "id": "...", "time": 0.5, "name": "footstepR" }
```
Named markers your runtime can react to — the bundled player fires
`onEvent(name, event, animationName)` as playback crosses them.

### `IkConstraint`
```jsonc
{ "id": "...", "name": "handL IK", "boneId": "handL",
  "x": 120, "y": 55, "chain": 2?, "flip": false? }
```
The chain ending at `boneId` reaches toward `(x, y)` each frame (FABRIK). When `ikTracks`
has a track for this id, the target position is animated.

### `Slider`
```jsonc
{ "id": "...", "name": "blink", "animationId": "blinkAnim",
  "frame": 0.4,            // current frame (seconds) of the applied animation
  "mix": 1,               // 0..1 blend amount onto the pose
  "boneId": "ctrl"?,       // optional control bone driving the frame
  "property": "rotation"?, // rotation | x | y | scaleX | scaleY
  "inMin": 0?, "inMax": 360? }  // control range mapped to frame 0..duration
```
A slider applies frame `frame` of animation `animationId` (its keyed bone tracks **and**
deform/blend-shape tracks) on top of the current pose, mixed by `mix`. The frame is taken
from a main animation's `sliderTracks` if keyed there; else from the bone driver
(`property` of `boneId` mapped `inMin..inMax → 0..duration`); else the manual `frame`.

### `TransformConstraint`
```jsonc
{ "id": "...", "name": "scroll-roll", "sourceId": "handle", "targetId": "scroll",
  "mix": 1,                // 0..1 blend onto the target
  "mappings": [
    { "from": "x", "to": "rotation", "inMin": 0, "inMax": 100, "outMin": 0, "outMax": 180 }
  ],
  "sourceLocal": true,     // optional, default true — read source in local vs world space
  "targetLocal": true,     // optional, default true — write target in local vs world space
  "additive": false,       // optional — add the mapped value instead of blending toward it
  "clamp": false }         // optional — clamp each mapped value to its [outMin,outMax]
```
Maps a source bone's properties onto a target bone's — even across types
(`from`/`to` ∈ `rotation | x | y | scaleX | scaleY | shearX | shearY`). Each mapping linearly
remaps the source property's `[inMin,inMax]` onto the target's `[outMin,outMax]`; results blend
onto the target by `mix` (or add, when `additive`). Source/target can be read/written in local or
world space, and outputs optionally clamped. When `transformTracks` has a track for this id, `mix`
is animated. (Shear is also a `Transform` field: optional `shearX`/`shearY` in degrees, default 0.)

## Atlas export (`<name>_atlas.json`)

The **🧱 Texture atlas** export writes a packed PNG plus this JSON. Each part is trimmed of
its transparent margins; `offset` and `sourceSize` let you place the trimmed sprite back:

```jsonc
{
  "atlas": "My Character_atlas.png",
  "size": { "w": 488, "h": 141 },
  "frames": [
    { "name": "handL", "id": "img-3",
      "x": 0, "y": 0, "w": 24, "h": 22,          // packed rect in the atlas
      "offset": { "x": 3, "y": 4 },              // trimmed-from top-left
      "sourceSize": { "w": 30, "h": 30 } }       // original part size
  ]
}
```
