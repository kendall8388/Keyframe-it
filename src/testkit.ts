// Shared helpers for the test suite (not a test file itself). Builds minimal-but-valid
// SkeletonDocs and parses exported skeletons with the REAL @esotericsoftware/spine-core
// runtime, so "it exports" means "the Spine runtime actually loads it".
import * as core from '@esotericsoftware/spine-core'
import type { SkeletonDoc, Slot, Transform } from './types'

export const setup = (over: Partial<Transform> = {}): Transform => ({
  x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0, ...over,
})

export const bone = (id: string, parentId: string | null, over: Partial<Transform> = {}, length = 50) => ({
  id, name: id, parentId, length, setup: setup(over),
})

export const slot = (id: string, boneId: string, imageId: string | null, order: number, over: Partial<Slot> = {}): Slot => ({
  id, name: id, boneId, imageId, order, offset: setup(), ...over,
} as Slot)

export const image = (id: string, w = 32, h = 32) => ({ id, name: id, src: '', width: w, height: h })

/** A minimal valid doc — root bone only; extend via overrides. */
export const doc = (over: Partial<SkeletonDoc> = {}): SkeletonDoc => ({
  version: 1,
  name: 'test',
  bones: [bone('root', null)],
  slots: [],
  images: [],
  animations: [],
  fps: 30,
  ...over,
})

// spine-core's Texture is abstract; regions only need dimensions in headless tests.
class FakeTexture extends core.Texture {
  setFilters() {}
  setWraps() {}
  dispose() {}
}

/** Build a TextureAtlas whose pages resolve to fake textures. `regions` lists image names+sizes. */
export function makeAtlas(regions: { name: string; w: number; h: number }[] = []): core.TextureAtlas {
  let text = 'page.png\nsize: 2048,2048\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'
  for (const r of regions) text += `${r.name}\n  bounds: 0, 0, ${r.w}, ${r.h}\n`
  const atlas = new core.TextureAtlas(text)
  for (const p of atlas.pages) p.setTexture(new FakeTexture({ width: 2048, height: 2048 } as never))
  return atlas
}

/** Build a TextureAtlas from a REAL .atlas file's text (fake textures, headless). */
export function makeAtlasFromText(text: string): core.TextureAtlas {
  const atlas = new core.TextureAtlas(text)
  for (const p of atlas.pages) p.setTexture(new FakeTexture({ width: p.width || 2048, height: p.height || 2048 } as never))
  return atlas
}

/** Parse an exported skeleton JSON object with the real runtime's JSON reader. */
export function parseJson(skel: Record<string, unknown>, regions: { name: string; w: number; h: number }[] = []) {
  return new core.SkeletonJson(new core.AtlasAttachmentLoader(makeAtlas(regions))).readSkeletonData(skel)
}

/** Parse exported binary bytes with the real runtime's binary reader. */
export function parseBinary(bytes: Uint8Array, regions: { name: string; w: number; h: number }[] = []) {
  return new core.SkeletonBinary(new core.AtlasAttachmentLoader(makeAtlas(regions))).readSkeletonData(bytes)
}

export { core }
