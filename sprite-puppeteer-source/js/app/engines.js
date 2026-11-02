'use strict';
/* Game-engine exports. Each builds on the packed sheet (export.js) and adds what that engine needs:
   Godot 4  – SpriteFrames resource, a ready scene with hurt/hit areas and a small helper script.
   Unity    – sheet pre-sliced into sprites (.meta), one clip per move with events, an Animator and a box script.
   GameMaker– one strip image per move (imports as frames) and a GML script for origins, boxes and events.
   Frames   – plain numbered PNGs per move.
   All of them carry the per-frame hurtboxes, hitboxes and events. */

const slugId = t => (t || 'sprite').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'sprite';
const pascal = t => slugId(t).split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('').replace(/^(\d)/, 'N$1') || 'Sprite';
const utf8 = s => new TextEncoder().encode(s);
const hex32 = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return [...b].map(v => v.toString(16).padStart(2, '0')).join(''); };
const num = v => +(+v).toFixed(4);

/* the universal per-frame data every format ships */
function gameData(r) {
  const anims = {}; let fi = 0;
  for (const l of r.layout) {
    const A = l.s.A, tag = l.s.tag, n = l.s.frames.length; const fr = r.json.frames.slice(fi, fi + n); fi += n;
    anims[tag] = { name: A.name, loop: !!A.loop, frameMs: Math.round(l.s.dur), fps: num(1000 / l.s.dur), size: { w: l.cw, h: l.ch }, pivot: { x: l.pvx, y: l.pvy }, ...(l.s.dir ? { facing: l.s.dir } : {}),
      frames: fr.map((f, i) => ({ durationMs: f.duration, sprite: `${tag}_${i}`, hurt: f.hurtbox, hit: f.hitboxes, events: f.events })) };
  }
  return { app: 'Sprite Puppeteer', version: 1, character: APP.baseName, scale: SET.scale, units: 'pixels at export scale, relative to the pivot (the ground point under the feet); x right, y down', animations: anims };
}
/* one PNG per frame, cropped to its move's cell */
async function framePng(l, i, r) {
  const c = document.createElement('canvas'); c.width = l.cw; c.height = l.ch; const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
  const [cx, cy, page] = l.cells[i]; x.drawImage(r.pages[page].canvas, cx, cy, l.cw, l.ch, 0, 0, l.cw, l.ch); return canvasBytes(c);
}

/* ---------------- Godot 4 ---------------- */
function godotFrames(r, base) {
  const subs = [], anims = []; let id = 0;
  for (const l of r.layout) {
    const ids = l.cells.map(([cx, cy, pg]) => { const sid = `AtlasTexture_${id++}`; subs.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("${pg + 1}_sheet")\nregion = Rect2(${cx}, ${cy}, ${l.cw}, ${l.ch})\nmargin = Rect2(${l.ssx}, ${l.ssy}, ${r.SW - l.cw}, ${r.SH - l.ch})\nfilter_clip = true\n`); return sid; });
    anims.push(`{\n"frames": [${ids.map((sid, i) => `{\n"duration": ${num((l.s.frames[i].duration ?? l.s.dur) / l.s.dur)},\n"texture": SubResource("${sid}")\n}`).join(', ')}],\n"loop": ${l.s.A.loop ? 'true' : 'false'},\n"name": &"${l.s.tag}",\n"speed": ${num(1000 / l.s.dur)}\n}`);
  }
  const ext = r.pages.map((P, k) => `[ext_resource type="Texture2D" path="${P.image}" id="${k + 1}_sheet"]`).join('\n');
  return `[gd_resource type="SpriteFrames" load_steps=${subs.length + r.pages.length + 1} format=3]\n\n${ext}\n\n${subs.join('\n')}\n[resource]\nanimations = [${anims.join(', ')}]\n`;
}
function godotScene(r, base) {
  const first = (r.layout.find(l => /^idle(_|$)/.test(l.s.tag)) || r.layout[0]).s.tag;
  return `[gd_scene load_steps=6 format=3]

[ext_resource type="SpriteFrames" path="${base}_frames.tres" id="1_frames"]
[ext_resource type="Script" path="sprite_puppeteer.gd" id="2_script"]
[ext_resource type="Script" path="${base}_data.gd" id="3_data"]

[sub_resource type="RectangleShape2D" id="RectangleShape2D_hurt"]
resource_local_to_scene = true
size = Vector2(16, 16)

[sub_resource type="RectangleShape2D" id="RectangleShape2D_hit"]
resource_local_to_scene = true
size = Vector2(8, 8)

[node name="${pascal(base)}" type="Node2D"]

[node name="Sprite" type="AnimatedSprite2D" parent="." node_paths=PackedStringArray("hurtbox", "hitbox")]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${first}"
autoplay = "${first}"
centered = false
offset = Vector2(${-r.pv.x}, ${-r.pv.y})
script = ExtResource("2_script")
data = ExtResource("3_data")
hurtbox = NodePath("../Hurtbox/Shape")
hitbox = NodePath("../Hitbox/Shape")

[node name="Hurtbox" type="Area2D" parent="."]

[node name="Shape" type="CollisionShape2D" parent="Hurtbox"]
shape = SubResource("RectangleShape2D_hurt")

[node name="Hitbox" type="Area2D" parent="."]

[node name="Shape" type="CollisionShape2D" parent="Hitbox"]
shape = SubResource("RectangleShape2D_hit")
disabled = true
`;
}
const GODOT_HELPER = `extends AnimatedSprite2D
## Sprite Puppeteer helper.
## Keeps the hurtbox and hitbox shapes in step with the frame that is showing, sends each move's
## events (footsteps, impacts, casts) as signals, and turns the character around its feet.

## A footstep, impact, cast… happening on this frame. info has type, x, y (and damage for hits).
signal anim_event(type: String, info: Dictionary)
## The hitbox has just switched on. info has x, y, w, h, type and damage.
signal hit_started(info: Dictionary)

## The <name>_data.gd file that came with the export.
@export var data: GDScript
@export var hurtbox: CollisionShape2D
@export var hitbox: CollisionShape2D
## Face left instead of right. Flips the sprite and the boxes around the feet.
@export var face_left := false:
	set(value):
		face_left = value
		_apply_facing()

var _anims: Dictionary = {}
var _pivot_x := 0.0
var _last_key := ""

func _ready() -> void:
	if data:
		_anims = data.get_script_constant_map().get("DATA", {}).get("animations", {})
	_pivot_x = -offset.x
	frame_changed.connect(_update)
	animation_changed.connect(_update)
	_apply_facing()

func _apply_facing() -> void:
	if not is_inside_tree():
		return
	flip_h = face_left
	offset.x = _pivot_x if face_left else -_pivot_x
	_last_key = ""
	_update()

## The data for the frame that is showing: hurt, hit (an array) and events.
func current_frame_data() -> Dictionary:
	var anim: Dictionary = _anims.get(String(animation), {})
	var frames: Array = anim.get("frames", [])
	if frame < frames.size():
		return frames[frame]
	return {}

func _update() -> void:
	var key := "%s:%d:%s" % [animation, frame, face_left]
	if key == _last_key:
		return
	_last_key = key
	var f := current_frame_data()
	var sx := -1.0 if face_left else 1.0
	_place(hurtbox, f.get("hurt"), sx)
	var hits: Array = f.get("hit", [])
	var was_on := hitbox != null and not hitbox.disabled
	_place(hitbox, hits[0] if hits.size() > 0 else null, sx)
	if hits.size() > 0 and not was_on:
		hit_started.emit(hits[0])
	for e in f.get("events", []):
		anim_event.emit(e.get("type", ""), e)

func _place(shape: CollisionShape2D, box, sx: float) -> void:
	if shape == null:
		return
	if box == null:
		shape.set_deferred("disabled", true)
		return
	if not (shape.shape is RectangleShape2D):
		shape.shape = RectangleShape2D.new()
	(shape.shape as RectangleShape2D).size = Vector2(box["w"], box["h"])
	shape.position = Vector2((box["x"] + box["w"] * 0.5) * sx, box["y"] + box["h"] * 0.5)
	shape.set_deferred("disabled", false)
`;
async function exportGodot(r, base) {
  const d = gameData(r);
  const readme = `Sprite Puppeteer → Godot 4

1. Copy this folder into your project (anywhere under res://).
2. Open ${base}.tscn. It is ready to use: drop it into a level, or instance it from code.
   - Sprite (AnimatedSprite2D) plays the moves: $Sprite.play("walk").
   - Hurtbox and Hitbox (Area2D) follow each frame. The hitbox only switches on around impacts.
   - Signals on Sprite: anim_event(type, info) for steps/impacts/casts, hit_started(info) when a hit lands.
   - Set face_left on Sprite to turn around (flips around the feet, boxes included).
3. The node's origin is the ground point under the feet.

Files
  ${r.pages.map(P => P.image).join(', ')}   the sheet${r.pages.length > 1 ? ' pages' : ''} (pixels stay sharp: the scene uses nearest filtering)
  ${base}_frames.tres    SpriteFrames with every move (${r.layout.length}) at its own speed
  ${base}_data.gd        hurtboxes, hitboxes and events per frame
  sprite_puppeteer.gd    the helper script on Sprite
`;
  return [
    ...r.pages.map(P => ({ name: P.image, data: P.png })), { name: `${base}_frames.tres`, data: utf8(godotFrames(r, base)) }, { name: `${base}.tscn`, data: utf8(godotScene(r, base)) },
    { name: `${base}_data.gd`, data: utf8(`extends RefCounted\n## Sprite Puppeteer data for ${base}: hurtboxes, hitboxes and events per frame.\n## ${d.units}\nconst DATA = ${JSON.stringify(d, null, 1)}\n`) },
    { name: 'sprite_puppeteer.gd', data: utf8(GODOT_HELPER) }, { name: 'README.txt', data: utf8(readme) }
  ];
}

/* ---------------- Unity ---------------- */
const YAML_HEAD = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n';
const ymlStr = s => /^[A-Za-z0-9_ .-]*$/.test(s) ? s : JSON.stringify(s);
function unityTextureMeta(guid, sprites, ppu) {
  const sp = sprites.map(s => `    - serializedVersion: 2
      name: ${s.name}
      rect:
        serializedVersion: 2
        x: ${s.x}
        y: ${s.y}
        width: ${s.w}
        height: ${s.h}
      alignment: 9
      pivot: {x: ${num(s.px)}, y: ${num(s.py)}}
      border: {x: 0, y: 0, z: 0, w: 0}
      outline: []
      physicsShape: []
      tessellationDetail: 0
      bones: []
      spriteID: ${s.sid}
      internalID: ${s.id}
      vertices: []
      indices:
      edges: []
      weights: []`).join('\n');
  return `fileFormatVersion: 2
guid: ${guid}
TextureImporter:
  internalIDToNameTable:
${sprites.map(s => `  - first:\n      213: ${s.id}\n    second: ${s.name}`).join('\n')}
  externalObjects: {}
  serializedVersion: 12
  mipmaps:
    mipMapMode: 0
    enableMipMap: 0
    sRGBTexture: 1
    linearTexture: 0
    fadeOut: 0
    borderMipMap: 0
    mipMapsPreserveCoverage: 0
    alphaTestReferenceValue: 0.5
    mipMapFadeDistanceStart: 1
    mipMapFadeDistanceEnd: 3
  bumpmap:
    convertToNormalMap: 0
    externalNormalMap: 0
    heightScale: 0.25
    normalMapFilter: 0
  isReadable: 0
  streamingMipmaps: 0
  streamingMipmapsPriority: 0
  vTOnly: 0
  grayScaleToAlpha: 0
  generateCubemap: 6
  cubemapConvolution: 0
  seamlessCubemap: 0
  textureFormat: 1
  maxTextureSize: 8192
  textureSettings:
    serializedVersion: 2
    filterMode: 0
    aniso: 1
    mipBias: 0
    wrapU: 1
    wrapV: 1
    wrapW: 1
  nPOTScale: 0
  lightmap: 0
  compressionQuality: 50
  spriteMode: 2
  spriteExtrude: 1
  spriteMeshType: 0
  alignment: 0
  spritePivot: {x: 0.5, y: 0.5}
  spritePixelsToUnits: ${ppu}
  spriteBorder: {x: 0, y: 0, z: 0, w: 0}
  spriteGenerateFallbackPhysicsShape: 0
  alphaUsage: 1
  alphaIsTransparency: 1
  spriteTessellationDetail: -1
  textureType: 8
  textureShape: 1
  singleChannelComponent: 0
  maxTextureSizeSet: 0
  compressionQualitySet: 0
  textureFormatSet: 0
  ignorePngGamma: 0
  applyGammaDecoding: 0
  platformSettings:
  - serializedVersion: 3
    buildTarget: DefaultTexturePlatform
    maxTextureSize: 8192
    resizeAlgorithm: 0
    textureFormat: -1
    textureCompression: 0
    compressionQuality: 50
    crunchedCompression: 0
    allowsAlphaSplitting: 0
    overridden: 0
    androidETC2FallbackOverride: 0
    forceMaximumCompressionQuality_BC6H_BC7: 0
  spriteSheet:
    serializedVersion: 2
    sprites:
${sp}
    outline: []
    physicsShape: []
    bones: []
    spriteID:
    internalID: 0
    vertices: []
    indices:
    edges: []
    weights: []
    secondaryTextures: []
    nameFileIdTable:
${sprites.map(s => `      ${s.name}: ${s.id}`).join('\n')}
  spritePackingTag:
  pSDRemoveMatte: 0
  pSDShowRemoveMatteOption: 0
  userData:
  assetBundleName:
  assetBundleVariant:
`;
}
const nativeMeta = (guid, main) => `fileFormatVersion: 2\nguid: ${guid}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: ${main}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`;
function unityClip(name, keys, fs, loop, events, durations = keys.map(() => fs)) {
  const ref = k => `{fileID: ${k.id}, guid: ${k.guid}, type: 3}`;
  let len = 0; const times = durations.map(d => { const t = len; len += d; return t; }); times.push(len); const all = [...keys, keys[keys.length - 1]];   // repeat the last sprite at the end so it gets its full time
  return `${YAML_HEAD}--- !u!74 &7400000
AnimationClip:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${ymlStr(name)}
  serializedVersion: 6
  m_Legacy: 0
  m_Compressed: 0
  m_UseHighQualityCurve: 1
  m_RotationCurves: []
  m_CompressedRotationCurves: []
  m_EulerCurves: []
  m_PositionCurves: []
  m_ScaleCurves: []
  m_FloatCurves: []
  m_PPtrCurves:
  - curve:
${all.map((k, i) => `    - time: ${num(times[i])}\n      value: ${ref(k)}`).join('\n')}
    attribute: m_Sprite
    path:
    classID: 212
    script: {fileID: 0}
  m_SampleRate: ${num(durations.some(d => Math.abs(d - fs) > 1e-7) ? 1000 : 1 / fs)}
  m_WrapMode: 0
  m_Bounds:
    m_Center: {x: 0, y: 0, z: 0}
    m_Extent: {x: 0, y: 0, z: 0}
  m_ClipBindingConstant:
    genericBindings:
    - serializedVersion: 2
      path: 0
      attribute: 0
      script: {fileID: 0}
      typeID: 212
      customType: 23
      isPPtrCurve: 1
    pptrCurveMapping:
${keys.map(k => `    - ${ref(k)}`).join('\n')}
  m_AnimationClipSettings:
    serializedVersion: 2
    m_AdditiveReferencePoseClip: {fileID: 0}
    m_AdditiveReferencePoseTime: 0
    m_StartTime: 0
    m_StopTime: ${num(len)}
    m_OrientationOffsetY: 0
    m_Level: 0
    m_CycleOffset: 0
    m_HasAdditiveReferencePose: 0
    m_LoopTime: ${loop ? 1 : 0}
    m_LoopBlend: 0
    m_LoopBlendOrientation: 0
    m_LoopBlendPositionY: 0
    m_LoopBlendPositionXZ: 0
    m_KeepOriginalOrientation: 0
    m_KeepOriginalPositionY: 1
    m_KeepOriginalPositionXZ: 0
    m_HeightFromFeet: 0
    m_Mirror: 0
  m_EditorCurves: []
  m_EulerEditorCurves: []
  m_HasGenericRootTransform: 0
  m_HasMotionFloatCurves: 0
  m_Events:${events.length ? '\n' + events.map(e => `  - time: ${num(e.time)}
    functionName: OnPuppetEvent
    data: ${ymlStr(e.type)}
    objectReferenceParameter: {fileID: 0}
    floatParameter: 0
    intParameter: 0
    messageOptions: 0`).join('\n') : ' []'}
`;
}
function unityController(name, clips) {
  const smId = 1107000000000000000n, stId = i => (1102000000000000000n + BigInt(i + 1)).toString();
  const first = Math.max(0, clips.findIndex(c => /^idle(_|$)/.test(c.name)));
  const states = clips.map((c, i) => `--- !u!1102 &${stId(i)}
AnimatorState:
  serializedVersion: 6
  m_ObjectHideFlags: 1
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${ymlStr(c.name)}
  m_Speed: 1
  m_CycleOffset: 0
  m_Transitions: []
  m_StateMachineBehaviours: []
  m_Position: {x: 50, y: 50, z: 0}
  m_IKOnFeet: 0
  m_WriteDefaultValues: 1
  m_Mirror: 0
  m_SpeedParameterActive: 0
  m_MirrorParameterActive: 0
  m_CycleOffsetParameterActive: 0
  m_TimeParameterActive: 0
  m_Motion: {fileID: 7400000, guid: ${c.guid}, type: 2}
  m_Tag:
  m_SpeedParameter:
  m_MirrorParameter:
  m_CycleOffsetParameter:
  m_TimeParameter:
`).join('');
  return `${YAML_HEAD}--- !u!91 &9100000
AnimatorController:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${ymlStr(name)}
  serializedVersion: 5
  m_AnimatorParameters: []
  m_AnimatorLayers:
  - serializedVersion: 5
    m_Name: Base Layer
    m_StateMachine: {fileID: ${smId}}
    m_Mask: {fileID: 0}
    m_Motions: []
    m_Behaviours: []
    m_BlendingMode: 0
    m_SyncedLayerIndex: -1
    m_DefaultWeight: 0
    m_IKPass: 0
    m_SyncedLayerAffectsTiming: 0
    m_Controller: {fileID: 9100000}
--- !u!1107 &${smId}
AnimatorStateMachine:
  serializedVersion: 6
  m_ObjectHideFlags: 1
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: Base Layer
  m_ChildStates:
${clips.map((c, i) => `  - serializedVersion: 1\n    m_State: {fileID: ${stId(i)}}\n    m_Position: {x: ${300 + (i % 4) * 220}, y: ${40 + Math.floor(i / 4) * 60}, z: 0}`).join('\n')}
  m_ChildStateMachines: []
  m_AnyStateTransitions: []
  m_EntryTransitions: []
  m_StateMachineTransitions: {}
  m_StateMachineBehaviours: []
  m_AnyStatePosition: {x: 50, y: 20, z: 0}
  m_EntryPosition: {x: 50, y: 120, z: 0}
  m_ExitPosition: {x: 50, y: 220, z: 0}
  m_ParentStateMachinePosition: {x: 800, y: 20, z: 0}
  m_DefaultState: {fileID: ${stId(first)}}
${states}`;
}
const UNITY_HELPER = `using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Events;

/// <summary>
/// Sprite Puppeteer helper. Keeps a hurtbox and a hitbox (BoxCollider2D) in step with the sprite that is
/// showing, and receives the events Sprite Puppeteer writes into its clips (steps, impacts, casts).
/// Put it next to the SpriteRenderer and Animator, and assign the _boxes.json file to Data.
/// </summary>
[RequireComponent(typeof(SpriteRenderer))]
public class SpritePuppeteerBoxes : MonoBehaviour
{
    public TextAsset data;
    public BoxCollider2D hurtbox;
    public BoxCollider2D hitbox;
    [Serializable] public class PuppetEvent : UnityEvent<string> { }
    /// <summary>Called with the event type ("impact", "step", "cast"…) as the clip reaches it.</summary>
    public PuppetEvent onEvent = new PuppetEvent();
    [Serializable] public class HitEvent : UnityEvent<int> { }
    /// <summary>Called with the damage when a hitbox switches on.</summary>
    public HitEvent onHitStart = new HitEvent();

#pragma warning disable 0649 // filled in by JsonUtility
    [Serializable] class Box { public float x, y, w, h; public string type; public int[] damage; }
    [Serializable] class Frame { public string sprite; public Box hurt; public Box[] hit; }
    [Serializable] class Data { public float pixelsPerUnit = 32; public Frame[] frames; }
#pragma warning restore 0649

    SpriteRenderer sr;
    Sprite last;
    bool lastFlip;
    float ppu = 32;
    readonly Dictionary<string, Frame> map = new Dictionary<string, Frame>();

    void Awake()
    {
        sr = GetComponent<SpriteRenderer>();
        if (data == null) return;
        var d = JsonUtility.FromJson<Data>(data.text);
        ppu = d.pixelsPerUnit > 0 ? d.pixelsPerUnit : 32;
        foreach (var f in d.frames) map[f.sprite] = f;
    }

    void LateUpdate()
    {
        var s = sr.sprite;
        if (s == last && sr.flipX == lastFlip) return;
        last = s; lastFlip = sr.flipX;
        Frame f = null;
        if (s != null) map.TryGetValue(s.name, out f);
        float sx = sr.flipX ? -1f : 1f;
        Place(hurtbox, f != null ? f.hurt : null, sx);
        var hit = f != null && f.hit != null && f.hit.Length > 0 ? f.hit[0] : null;
        bool wasOn = hitbox != null && hitbox.enabled;
        Place(hitbox, hit, sx);
        if (hit != null && hit.w > 0 && !wasOn) onHitStart.Invoke(hit.damage != null && hit.damage.Length > 0 ? hit.damage[hit.damage.Length - 1] : 0);
    }

    void Place(BoxCollider2D c, Box b, float sx)
    {
        if (c == null) return;
        c.enabled = b != null && b.w > 0;
        if (!c.enabled) return;
        c.offset = new Vector2((b.x + b.w * 0.5f) * sx, -(b.y + b.h * 0.5f)) / ppu;
        c.size = new Vector2(b.w, b.h) / ppu;
    }

    /// <summary>Animation events from the clips land here.</summary>
    public void OnPuppetEvent(string type) { onEvent.Invoke(type); }
}
`;
async function exportUnity(r, base) {
  const ppu = 32 * SET.scale; const pages = r.pages.map(P => ({ P, guid: hex32(), sprites: [], n: 0 }));
  const clips = [];
  for (const l of r.layout) {
    const ids = l.cells.map(([cx, cy, page], i) => {
      const pg = pages[page], H = pg.P.h;
      const id = 21300000 + 2 * pg.n++; // Unity's own numbering for sheet sprites
      pg.sprites.push({ name: `${l.s.tag}_${i}`, x: cx, y: H - cy - l.ch, w: l.cw, h: l.ch, px: l.pvx / l.cw, py: 1 - l.pvy / l.ch, id, sid: hex32() }); return { id, guid: pg.guid };
    });
    const fs = l.s.dur / 1000, events = [];
    let t = 0; l.s.frames.forEach(f => { f.events.forEach(e => events.push({ time: t, type: e.type })); t += (f.duration ?? l.s.dur) / 1000; });
    clips.push({ name: l.s.tag, guid: hex32(), text: unityClip(l.s.tag, ids, fs, l.s.A.loop, events, l.s.frames.map(f => (f.duration ?? l.s.dur) / 1000)) });
  }
  const nSprites = pages.reduce((a, p) => a + p.sprites.length, 0);
  const d = gameData(r), frames = [];
  for (const a of Object.values(d.animations)) for (const f of a.frames) frames.push({ sprite: f.sprite, hurt: f.hurt || { x: 0, y: 0, w: 0, h: 0 }, hit: f.hit.map(h => ({ x: h.x, y: h.y, w: h.w, h: h.h, type: h.type, damage: h.damage || [] })) });
  const ctlGuid = hex32();
  const readme = `Sprite Puppeteer → Unity (2021.3 or newer)

1. Copy this folder into Assets/. Unity slices ${pages.map(p => p.P.image).join(', ')} into ${nSprites} sprites by itself (Point filter, no compression, ${ppu} pixels per unit, pivots on the feet).
2. Make a GameObject with a SpriteRenderer and an Animator; set the Animator's Controller to ${base}.controller.
   Play a move with animator.Play("walk"). Every move is a state; the first one plays by default.
3. For boxes and events, add SpritePuppeteerBoxes to the same GameObject, set Data to ${base}_boxes.json,
   and give it two BoxCollider2D (set them to Is Trigger), one as Hurtbox and one as Hitbox.
   onEvent gets "step", "impact", "cast"… as the clips reach them; onHitStart gets the hit's damage.
   Turn the character with SpriteRenderer.flipX: the boxes follow.

Box data is in pixels relative to the feet; the script converts it using ${ppu} pixels per unit.
`;
  const files = pages.flatMap(p => [{ name: p.P.image, data: p.P.png }, { name: `${p.P.image}.meta`, data: utf8(unityTextureMeta(p.guid, p.sprites, ppu)) }]);
  for (const c of clips) files.push({ name: `Clips/${c.name}.anim`, data: utf8(c.text) }, { name: `Clips/${c.name}.anim.meta`, data: utf8(nativeMeta(c.guid, 7400000)) });
  files.push({ name: `${base}.controller`, data: utf8(unityController(base, clips)) }, { name: `${base}.controller.meta`, data: utf8(nativeMeta(ctlGuid, 9100000)) },
    { name: `${base}_boxes.json`, data: utf8(JSON.stringify({ pixelsPerUnit: ppu, frames })) },
    { name: 'SpritePuppeteerBoxes.cs', data: utf8(UNITY_HELPER) }, { name: 'README.txt', data: utf8(readme) });
  return files;
}

/* ---------------- GameMaker ---------------- */
async function exportGameMaker(r, base) {
  const b = slugId(base), files = [], anims = {};
  const d = gameData(r);
  for (const l of r.layout) {
    const tag = slugId(l.s.tag), n = l.s.frames.length, spr = `spr_${b}_${tag}`;
    if (l.cw * n > 16384 || l.ch > 4096) throw new Error('This GameMaker strip is too large. Choose a shorter animation or a lower pixel scale, or export sprite sheets instead.');
    const c = document.createElement('canvas'); c.width = l.cw * n; c.height = l.ch; const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    l.cells.forEach(([cx, cy, page], i) => x.drawImage(r.pages[page].canvas, cx, cy, l.cw, l.ch, i * l.cw, 0, l.cw, l.ch));
    files.push({ name: `sprites/${spr}_strip${n}.png`, data: await canvasBytes(c) });
    const a = d.animations[l.s.tag];
    anims[tag] = { sprite: spr, fps: a.fps, loop: a.loop, origin: [l.pvx, l.pvy], frames: a.frames.map(f => ({ durationMs: f.durationMs, ...(f.hurt ? { hurt: f.hurt } : {}), hit: f.hit.map(h => ({ x: h.x, y: h.y, w: h.w, h: h.h, damage: h.damage ? h.damage[h.damage.length - 1] : 0 })), events: f.events.map(e => ({ type: e.type, x: e.x, y: e.y })) })) };
  }
  const json = JSON.stringify({ animations: anims }).replace(/'/g, '\\u0027');
  const gml = `// Sprite Puppeteer: ${b}
// Call puppet_${b}_setup() once (for example in a controller object's Create event).
// It sets each sprite's origin to the feet and its speed, and loads the boxes and events.

function puppet_${b}_setup() {
	var d = json_parse(@'${json}');
	global.puppet_${b} = {};
	var names = variable_struct_get_names(d.animations);
	for (var i = 0; i < array_length(names); i++) {
		var a = d.animations[$ names[i]];
		var spr = asset_get_index(a.sprite);
		if (spr < 0) { show_debug_message("Sprite Puppeteer: sprite " + a.sprite + " is missing"); continue; }
		sprite_set_offset(spr, a.origin[0], a.origin[1]);
		sprite_set_speed(spr, a.fps, spritespeed_framespersecond);
		global.puppet_${b}[$ a.sprite] = a;
	}
}

// Advance with exact per-frame holds. Call once per Step, before reading boxes/events.
function puppet_${b}_advance(inst, elapsed_ms) {
	var a = global.puppet_${b}[$ sprite_get_name(inst.sprite_index)];
	if (is_undefined(a)) return;
	inst.image_speed = 0;
	var name = sprite_get_name(inst.sprite_index);
	if (!variable_instance_exists(inst, "puppet_clip") || inst.puppet_clip != name) { inst.puppet_clip = name; inst.puppet_time = 0; }
	var total = 0;
	for (var i = 0; i < array_length(a.frames); i++) total += a.frames[i].durationMs;
	inst.puppet_time += max(0, elapsed_ms);
	inst.puppet_time = a.loop ? inst.puppet_time mod total : min(inst.puppet_time, total - 0.0001);
	var t = inst.puppet_time, fi = 0;
	while (fi < array_length(a.frames) - 1 && t >= a.frames[fi].durationMs) { t -= a.frames[fi].durationMs; fi++; }
	inst.image_index = fi;
}

// Boxes for the frame an instance is showing, in room coordinates:
// { hurt: [left, top, right, bottom] or undefined, hits: [[left, top, right, bottom, damage], ...] }
// Works with image_xscale = -1 for facing left.
function puppet_${b}_boxes(inst) {
	var a = global.puppet_${b}[$ sprite_get_name(inst.sprite_index)];
	if (is_undefined(a)) return undefined;
	var f = a.frames[clamp(floor(inst.image_index), 0, array_length(a.frames) - 1)];
	var out = { hurt: undefined, hits: [] };
	if (variable_struct_exists(f, "hurt")) out.hurt = puppet_${b}_rect(inst, f.hurt);
	for (var i = 0; i < array_length(f.hit); i++) {
		var r = puppet_${b}_rect(inst, f.hit[i]);
		array_push(r, f.hit[i].damage);
		array_push(out.hits, r);
	}
	return out;
}

// Events (step, impact, cast...) on the frame the instance has just reached. Call it once per Step.
// Each event is { type, x, y } with x, y relative to the feet.
function puppet_${b}_events(inst) {
	var name = sprite_get_name(inst.sprite_index);
	var a = global.puppet_${b}[$ name];
	if (is_undefined(a)) return [];
	var fi = clamp(floor(inst.image_index), 0, array_length(a.frames) - 1);
	var key = name + ":" + string(fi);
	if (variable_instance_exists(inst, "puppet_last") && inst.puppet_last == key) return [];
	inst.puppet_last = key;
	return a.frames[fi].events;
}

function puppet_${b}_rect(inst, b) {
	var x1 = inst.x + b.x * inst.image_xscale, x2 = inst.x + (b.x + b.w) * inst.image_xscale;
	var y1 = inst.y + b.y * inst.image_yscale, y2 = inst.y + (b.y + b.h) * inst.image_yscale;
	return [min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)];
}
`;
  const readme = `Sprite Puppeteer → GameMaker

1. Drag everything in sprites/ into GameMaker's Asset Browser. Each file becomes one sprite with
   all its frames (the _stripN ending tells GameMaker how many), named spr_${b}_walk and so on.
2. Add a script asset and paste in scr_puppet_${b}.gml.
3. Call puppet_${b}_setup() once at game start. It puts every origin on the feet and sets the frame speeds.
4. In a Step event (the advance helper preserves individual frame holds):
     puppet_${b}_advance(id, delta_time / 1000);
     var boxes = puppet_${b}_boxes(id);   // hurt and hit rectangles in the room
     var events = puppet_${b}_events(id); // steps, impacts, casts on this frame
   Face left with image_xscale = -1; the boxes follow.
`;
  files.push({ name: `scr_puppet_${b}.gml`, data: utf8(gml) }, { name: `${b}_data.json`, data: utf8(JSON.stringify(d, null, 1)) }, { name: 'README.txt', data: utf8(readme) });
  return files;
}

/* ---------------- PNG frames ---------------- */
async function exportFramesZip(r, base) {
  const files = [];
  for (const l of r.layout) for (let i = 0; i < l.s.frames.length; i++) files.push({ name: `${l.s.tag}/${l.s.tag}_${String(i).padStart(3, '0')}.png`, data: await framePng(l, i, r) });
  files.push({ name: `${base}_data.json`, data: utf8(JSON.stringify(gameData(r), null, 1)) });
  return files;
}

/* ---------------- the Export button ---------------- */
const FORMATS = {
  sheet: { label: 'Sprite sheet + JSON', note: 'A .zip with the sheet PNG and Aseprite-style JSON: frame rects, durations, tags, pivot, hurtboxes, hitboxes and events. Most engines and tools read it.' },
  godot: { label: 'Godot 4', note: 'A .zip with a SpriteFrames resource, a ready scene (AnimatedSprite2D with hurt and hit areas) and a small helper script for boxes and events.' },
  unity: { label: 'Unity', note: 'A .zip for Assets/: the sheet pre-sliced into sprites, one animation clip per move with its events, an Animator controller and a box script.' },
  gm: { label: 'GameMaker', note: 'A .zip with one strip image per move (GameMaker splits it into frames on import) and a GML script that sets origins and reads boxes and events.' },
  frames: { label: 'PNG frames', note: 'A .zip with a folder of numbered PNGs per move, plus the boxes and events as JSON.' },
  spine: { label: 'Spine skeleton', note: 'A .zip with Spine 4.1 JSON, an atlas and its PNG: the bones and every move as keys, for Spine runtimes (Unity, Godot, GameMaker and more). Parts are cut out by bone, so it looks rigid next to the pixel export.' }
};
async function exportChosen() {
  const fmt = FORMATS[SET.format] ? SET.format : 'sheet';
  if (fmt === 'spine') { if (typeof FLIP === 'object' && FLIP.on) { toast('Spine needs a rigged character. Sprite-sheet characters export as sheets, Godot, Unity, GameMaker or PNG frames.', 5000); return; } return exportSpine(); }
  const entries = sheetEntries(), { zipBase, base } = exportNames(entries);
  const r = await packedExport(entries, base);
  const files = fmt === 'godot' ? await exportGodot(r, base) : fmt === 'unity' ? await exportUnity(r, base) : fmt === 'gm' ? await exportGameMaker(r, base) : fmt === 'frames' ? await exportFramesZip(r, base)
    : sheetFiles(r, base);
  await offerFile(`${zipBase}-${fmt === 'sheet' ? 'sheet' : fmt}.zip`, await makeZip(files), `${r.count} frames · ${r.pages.length > 1 ? r.pages.length + ' sheet pages' : r.w + '×' + r.h + ' px sheet'}`);
}
function syncFormatUI() {
  const f = FORMATS[SET.format] ? SET.format : 'sheet'; $('selFormat').value = f; $('fmtNote').textContent = FORMATS[f].note;
  $('bPreviewSheet').disabled = f === 'spine'; $('bPreviewSheet').title = f === 'spine' ? 'Choose a pixel export format to preview its packed sheet.' : 'Preview the exact sheet before downloading';
  $('bSheet').textContent = f === 'sheet' ? 'Sprite sheet + JSON' : `Export for ${FORMATS[f].label}`;
}
$('selFormat').addEventListener('change', e => { SET.format = e.target.value; saveSettings(); syncFormatUI(); });
$('cBoxes').checked = !!SET.boxes;
$('cBoxes').addEventListener('change', e => { SET.boxes = e.target.checked; saveSettings(); studio.dirty = true; });
$('bSheet').onclick = busy($('bSheet'), exportChosen);
syncFormatUI();
