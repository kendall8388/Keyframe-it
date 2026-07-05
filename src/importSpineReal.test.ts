// Validates the Spine importer against the REAL runtime using an official Spine editor export
// (Spineboy 4.2, downloaded into public/__spinetest — gitignored, so these tests skip when the
// files aren't present). spine-core computes ground-truth world transforms; our imported doc
// must reproduce them (mirrored: doc x = worldX, doc y = -worldY).
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { core, makeAtlasFromText } from './testkit'
import { parseAtlas, spineToDoc } from './importSpine'
import { poseWorld } from './engine/pose'

const DIR = 'public/__spinetest'
const have = existsSync(`${DIR}/spineboy-pro.json`)

describe.skipIf(!have)('spine import vs real runtime (spineboy 4.2)', () => {
  const skelJson = have ? JSON.parse(readFileSync(`${DIR}/spineboy-pro.json`, 'utf8')) : {}
  const atlasText = have ? readFileSync(`${DIR}/spineboy.atlas`, 'utf8') : ''

  // ground truth: spine-core
  const sd = have
    ? new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlasFromText(atlasText))).readSkeletonData(skelJson)
    : null!
  const skeleton = have ? new core.Skeleton(sd) : null!

  // ours: the actual importer (no page images → attachments come back imageless, which is fine
  // here; bones/slots/animations/IK are all still built)
  const { doc } = have ? spineToDoc(skelJson, parseAtlas(atlasText), new Map(), 'spineboy') : { doc: null! }
  const boneIdByName = have ? new Map(doc.bones.map((b) => [b.name, b.id])) : new Map()

  const CHECK = ['hip', 'torso', 'head', 'front-thigh', 'front-shin', 'front-foot', 'rear-thigh', 'rear-shin', 'rear-foot', 'gun']

  it('reproduces the setup-pose world positions (FK + IK)', () => {
    skeleton.setToSetupPose()
    skeleton.updateWorldTransform(core.Physics.update) // spine-core applies constraints at setup too
    const world = poseWorld(doc, null, 0) // ours: FK + imported IK constraints
    for (const name of CHECK) {
      const gt = skeleton.findBone(name)!
      const m = world.get(boneIdByName.get(name)!)!
      expect(Math.hypot(m[4] - gt.worldX, m[5] - -gt.worldY), `${name} drift`).toBeLessThan(2)
    }
  })

  it('imports the IK constraints', () => {
    expect(doc.ikConstraints?.length).toBe((skelJson.ik as unknown[]).length)
    const walk = doc.animations.find((a) => a.name === 'walk')!
    // walk animates the leg IK target bones → the constraint must carry sampled target keys
    expect(Object.keys(walk.ikTracks ?? {}).length).toBeGreaterThan(0)
  })

  it('stays close to the runtime through a walk frame (FK + IK)', () => {
    const state = new core.AnimationState(new core.AnimationStateData(sd))
    skeleton.setToSetupPose()
    state.setAnimation(0, 'walk', true)
    state.update(0.3)
    state.apply(skeleton)
    skeleton.updateWorldTransform(core.Physics.update)

    const walk = doc.animations.find((a) => a.name === 'walk')!
    const world = poseWorld(doc, walk, 0.3)
    // bezier curves import exactly and IK targets are frame-rate sampled; the residual is
    // spineboy's ANIMATED IK softness (unsupported — static per constraint), which eases the
    // knee near full extension: worst case ~10 units on a ~700-unit character (~1%)
    for (const name of ['hip', 'front-foot', 'rear-foot', 'front-shin', 'rear-shin']) {
      const gt = skeleton.findBone(name)!
      const m = world.get(boneIdByName.get(name)!)!
      expect(Math.hypot(m[4] - gt.worldX, m[5] - -gt.worldY), `${name} drift`).toBeLessThan(12)
    }
  })

  it('recovers flat-region placement from mesh attachments (fit + atlas scale)', () => {
    // the atlas is packed at scale 0.5 — every fitted part must come back ~2x
    const bySlot = (n: string) => doc.slots.find((s) => s.name === n)!
    for (const n of ['head', 'torso', 'front-thigh']) {
      expect(Math.abs(bySlot(n).offset.scaleX), `${n} scaleX`).toBeGreaterThan(1.8)
      expect(Math.abs(bySlot(n).offset.scaleX), `${n} scaleX`).toBeLessThan(2.2)
    }
    // region attachments get the same logical-size correction
    expect(bySlot('gun').offset.scaleX).toBeGreaterThan(1.8)
  })

  it('attachment swap keys carry the swapped-in attachment placement', () => {
    // idle swaps front-fist → front-fist-open, whose x/size differ from the setup (closed) fist
    const idle = doc.animations.find((a) => a.name === 'idle')!
    const fist = doc.slots.find((s) => s.name === 'front-fist')!
    const key = idle.attachmentTracks![fist.id].keys[0]
    expect(key.offset).toBeDefined()
    expect(key.offset!.x).toBeCloseTo(39.57, 1)
    expect(key.offset!.x).not.toBeCloseTo(fist.offset.x, 1)
  })
})

// Broad sweep across the official Spine example exports — each stresses different features.
// Asserts the WORST bone drift at setup and in one animation frame. Known residuals:
// stretchyman rides on unimported path constraints; celestial's swing and raptor's roar lean on
// physics / animated IK softness (both approximated); dragon's flap hits the one-easing-per-key
// limit on fast multi-channel moves.
const SWEEP = [
  // raptor's walk/roar animate IK softness (approximated) — jump exercises the leg IK without it
  { dir: 'raptor', json: 'raptor-pro.json', atlas: 'raptor.atlas', setupMax: 2, anim: 'jump', animMax: 15 },
  { dir: 'goblins', json: 'goblins-pro.json', atlas: 'goblins.atlas', setupMax: 1, anim: 'walk', animMax: 2 },
  { dir: 'coin', json: 'coin-pro.json', atlas: 'coin.atlas', setupMax: 1, anim: 'animation', animMax: 2 },
  { dir: 'dragon', json: 'dragon-ess.json', atlas: 'dragon.atlas', setupMax: 1, anim: 'flying', animMax: 35 },
  { dir: 'owl', json: 'owl-pro.json', atlas: 'owl.atlas', setupMax: 1, anim: 'idle', animMax: 2 },
  // stretchyman is ALL path constraints (skinned splines, chainScale) — residual is our
  // single-dominant-bone binding of path points vs Spine's full multi-bone weights
  { dir: 'stretchyman', json: 'stretchyman-pro.json', atlas: 'stretchyman.atlas', setupMax: 12, anim: 'idle', animMax: 12 },
  { dir: 'celestial-circus', json: 'celestial-circus-pro.json', atlas: 'celestial-circus.atlas', setupMax: 1, anim: 'eyeblink', animMax: 2 },
]

describe('spine import sweep vs real runtime', () => {
  for (const c of SWEEP) {
    const p = `${DIR}/${c.dir}`
    it.skipIf(!existsSync(`${p}/${c.json}`))(`${c.dir}: setup ≤ ${c.setupMax}, ${c.anim} ≤ ${c.animMax}`, () => {
      const skelJson = JSON.parse(readFileSync(`${p}/${c.json}`, 'utf8'))
      const atlasText = readFileSync(`${p}/${c.atlas}`, 'utf8')
      const sd = new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlasFromText(atlasText))).readSkeletonData(skelJson)
      const skeleton = new core.Skeleton(sd)
      const { doc } = spineToDoc(skelJson, parseAtlas(atlasText), new Map(), c.dir)
      const byName = new Map(doc.bones.map((b) => [b.name, b.id]))
      const worst = (world: Map<string, unknown>) => {
        let w = 0
        for (const gt of skeleton.bones) {
          const m = world.get(byName.get(gt.data.name) ?? '') as number[] | undefined
          if (m) w = Math.max(w, Math.hypot(m[4] - gt.worldX, m[5] - -gt.worldY))
        }
        return w
      }
      skeleton.setToSetupPose()
      skeleton.updateWorldTransform(core.Physics.update)
      expect(worst(poseWorld(doc, null, 0)), 'setup').toBeLessThan(c.setupMax)

      const anim = doc.animations.find((a) => a.name === c.anim)!
      const t = anim.duration * 0.4
      const state = new core.AnimationState(new core.AnimationStateData(sd))
      skeleton.setToSetupPose()
      state.setAnimation(0, c.anim, true)
      state.update(t)
      state.apply(skeleton)
      skeleton.updateWorldTransform(core.Physics.update)
      expect(worst(poseWorld(doc, anim, t)), c.anim).toBeLessThan(c.animMax)
    })
  }
})

// A second real-world export: an all-mesh knight rig with four 2-bone IK chains (arms + legs)
// and bone-timeline-only animations. Same ground-truth comparison against spine-core.
const KDIR = `${DIR}/knight`
const haveKnight = existsSync(`${KDIR}/CharacterSpineAnimation_01.json`)

describe.skipIf(!haveKnight)('spine import vs real runtime (knight 4.2)', () => {
  const skelJson = haveKnight ? JSON.parse(readFileSync(`${KDIR}/CharacterSpineAnimation_01.json`, 'utf8')) : {}
  const atlasText = haveKnight ? readFileSync(`${KDIR}/CharacterAnimation_01.atlas.txt`, 'utf8') : ''
  const sd = haveKnight
    ? new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlasFromText(atlasText))).readSkeletonData(skelJson)
    : null!
  const skeleton = haveKnight ? new core.Skeleton(sd) : null!
  const { doc } = haveKnight ? spineToDoc(skelJson, parseAtlas(atlasText), new Map(), 'knight') : { doc: null! }
  const boneIdByName = haveKnight ? new Map(doc.bones.map((b) => [b.name, b.id])) : new Map()
  // IK chain bones: arms bone9/10 + bone4/5, legs bone13/14 + bone16/17, plus torso/hands/feet
  const CHECK = ['bone', 'bone9', 'bone10', 'bone4', 'bone5', 'bone13', 'bone14', 'bone16', 'bone17']

  const drift = (world: Map<string, unknown>, name: string) => {
    const gt = skeleton.findBone(name)!
    const m = world.get(boneIdByName.get(name)!) as number[]
    return Math.hypot(m[4] - gt.worldX, m[5] - -gt.worldY)
  }

  it('reproduces the setup pose (FK + 4 IK chains)', () => {
    skeleton.setToSetupPose()
    skeleton.updateWorldTransform(core.Physics.update)
    const world = poseWorld(doc, null, 0)
    for (const name of CHECK) expect(drift(world, name), `${name} drift`).toBeLessThan(2)
  })

  it.each(['SwordAttak01', 'Walk', 'Run'])('tracks the runtime through %s', (animName) => {
    const state = new core.AnimationState(new core.AnimationStateData(sd))
    skeleton.setToSetupPose()
    state.setAnimation(0, animName, true)
    state.update(0.3)
    state.apply(skeleton)
    skeleton.updateWorldTransform(core.Physics.update)
    const anim = doc.animations.find((a) => a.name === animName)!
    const world = poseWorld(doc, anim, 0.3)
    // our keyframes carry ONE easing for the whole transform (Spine curves each channel
    // separately), so fast multi-channel moves (the sword swing) drift ~7 units mid-segment
    for (const name of CHECK) expect(drift(world, name), `${animName} ${name} drift`).toBeLessThan(10)
  })
})
