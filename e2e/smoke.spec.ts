import { test, expect, type Page } from '@playwright/test'

// Smoke suite: drives the built app through window.keyframe (the agent scripting API)
// and asserts on numbers and pixels. Every scenario here is a regression class that has
// actually bitten us: render pipeline breaks, GIF palette bugs, store/UI drift, slicer
// misfires. Tests are independent — each boots a fresh page.

declare global {
  interface Window {
    keyframe: any
  }
}

/** Load the app and wait for the agent API. Uncaught page errors fail the test. */
async function boot(page: Page): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/')
  await page.waitForFunction(() => !!window.keyframe, undefined, { timeout: 15_000 })
  const ready = await page.evaluate(() => window.keyframe.ready())
  if (!ready.ok) throw new Error(ready.error || 'The editor could not restore its project')
  return errors
}

/** loadExample resolves when the doc is actually in (the API awaits the async fetch).
 *  Note: the monkey ships with animations, so the editor lands in ANIMATE mode. */
async function loadMonkey(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const r = await window.keyframe.loadExample('monkey')
    if (!r.ok) throw new Error(r.error)
    if (r.bones < 5) throw new Error('example loaded but looks empty')
  })
}

test('app boots and the agent API is live', async ({ page }) => {
  const errors = await boot(page)
  const info = await page.evaluate(() => {
    const kf = window.keyframe
    return { methods: Object.keys(kf).length, help: Object.keys(kf.help()).length, describe: kf.describe() }
  })
  expect(info.methods).toBeGreaterThan(40)
  expect(info.help).toBeGreaterThan(40)
  expect(info.describe).toBeTruthy()
  expect(errors).toEqual([])
})

test('monkey example renders real pixels', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const stats = await page.evaluate(async () => {
    const kf = window.keyframe
    const frame = await kf.renderFrame({ size: 256 })
    if (!frame.ok) throw new Error(frame.error)
    const decode = (dataUrl: string) =>
      new Promise<ImageData>((res, rej) => {
        const im = new Image()
        im.onload = () => {
          const c = document.createElement('canvas')
          c.width = im.naturalWidth
          c.height = im.naturalHeight
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(im, 0, 0)
          res(g.getImageData(0, 0, c.width, c.height))
        }
        im.onerror = () => rej(new Error('decode failed'))
        im.src = dataUrl
      })
    const img = await decode(frame.dataUrl)
    let opaque = 0
    const hues = new Set<number>()
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] > 200) {
        opaque++
        // coarse color bucket: proves we rendered art, not a flat rectangle
        hues.add(((img.data[i] >> 5) << 6) | ((img.data[i + 1] >> 5) << 3) | (img.data[i + 2] >> 5))
      }
    }
    const total = img.width * img.height
    const state = kf.getState()
    return { opaque, total, colorBuckets: hues.size, bones: state.bones.length, slots: state.slots.length }
  })
  expect(stats.bones).toBeGreaterThan(5)
  expect(stats.slots).toBeGreaterThan(3)
  // character art should cover a meaningful part of the frame, in more than a few colors
  expect(stats.opaque / stats.total).toBeGreaterThan(0.05)
  expect(stats.colorBuckets).toBeGreaterThan(5)
  expect(errors).toEqual([])
})

test('poseBone moves world transforms by the expected amount', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(() => {
    const kf = window.keyframe
    kf.setMode('setup')
    const state = kf.getState()
    const b = state.bones.find((x: any) => x.parent)!
    const bone = b.name
    const before = kf.getWorldTransforms()[bone].rotation
    // setup mode: local == setup, so an absolute local rotation of setup+30 must move
    // the bone's world rotation by exactly 30° (its parent is untouched)
    const posed = kf.poseBone(bone, { rotation: b.setup.rotation + 30 })
    const after = kf.getWorldTransforms()[bone].rotation
    // world-rotation delta, normalized to (-180, 180]
    let delta = after - before
    while (delta > 180) delta -= 360
    while (delta <= -180) delta += 360
    return { bone, posed, delta }
  })
  expect(r.posed.ok).toBe(true)
  expect(Math.abs(r.delta - 30)).toBeLessThan(0.5)
  expect(errors).toEqual([])
})

test('applyPose keys bones in animate mode; undo removes the keys', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  await page.evaluate(() => {
    const kf = window.keyframe
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-keys')
    kf.setActiveAnimation(anim.name)
  })
  // let history coalescing (350ms) close the createAnimation entry, so undo below
  // removes only the pose keys
  await page.waitForTimeout(500)
  const r = await page.evaluate(() => {
    const kf = window.keyframe
    const bone = kf.getState().bones.find((b: any) => b.parent)!.name
    const posed = kf.applyPose({ [bone]: { rotation: 20 } }, { time: 0.3 })
    const keys = kf.getKeys('e2e-keys')
    kf.undo()
    const after = kf.getKeys('e2e-keys')
    return { bone, posed, keys, after }
  })
  expect(r.posed.ok).toBe(true)
  expect(r.keys.tracks[r.bone]?.some((k: any) => Math.abs(k.time - 0.3) < 1e-6)).toBe(true)
  expect(r.after.ok).toBe(true) // the clip survived the undo — only the keys went
  expect(r.after.tracks[r.bone]?.some((k: any) => Math.abs(k.time - 0.3) < 1e-6) ?? false).toBe(false)
  expect(errors).toEqual([])
})

test('keyed pose actually changes the rendered frame', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-motion')
    kf.setActiveAnimation(anim.name)
    const bones = kf.getState().bones.filter((b: any) => b.parent).slice(0, 3)
    const rest: any = {}
    for (const b of bones) rest[b.name] = { rotation: b.setup.rotation }
    kf.applyPose(rest, { time: 0 })
    const moved: any = {}
    for (const b of bones) moved[b.name] = { rotation: b.setup.rotation + 35 }
    kf.applyPose(moved, { time: 0.5 })
    const a = await kf.renderFrame({ time: 0, animation: 'e2e-motion', size: 192 })
    const b = await kf.renderFrame({ time: 0.5, animation: 'e2e-motion', size: 192 })
    const decode = (dataUrl: string) =>
      new Promise<ImageData>((res, rej) => {
        const im = new Image()
        im.onload = () => {
          const c = document.createElement('canvas')
          c.width = im.naturalWidth
          c.height = im.naturalHeight
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(im, 0, 0)
          res(g.getImageData(0, 0, c.width, c.height))
        }
        im.onerror = () => rej(new Error('decode failed'))
        im.src = dataUrl
      })
    const ia = await decode(a.dataUrl)
    const ib = await decode(b.dataUrl)
    let changed = 0
    const n = Math.min(ia.data.length, ib.data.length)
    for (let i = 0; i < n; i += 4) {
      if (
        Math.abs(ia.data[i] - ib.data[i]) > 24 ||
        Math.abs(ia.data[i + 1] - ib.data[i + 1]) > 24 ||
        Math.abs(ia.data[i + 3] - ib.data[i + 3]) > 24
      )
        changed++
    }
    return { changed, total: n / 4 }
  })
  // rotating three bones by 35° must move a visible chunk of pixels
  expect(r.changed / r.total).toBeGreaterThan(0.01)
  expect(errors).toEqual([])
})

test('GIF clip matches the PNG frame — palette regression guard', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-gif')
    kf.setActiveAnimation(anim.name)
    const bone = kf.getState().bones.find((b: any) => b.parent)!
    kf.applyPose({ [bone.name]: { rotation: bone.setup.rotation } }, { time: 0 })
    kf.applyPose({ [bone.name]: { rotation: bone.setup.rotation + 25 } }, { time: 0.5 })
    const png = await kf.renderFrame({ time: 0, animation: 'e2e-gif', size: 192 })
    const gif = await kf.renderClip('e2e-gif', { fps: 8, size: 192 })
    const decode = (dataUrl: string) =>
      new Promise<ImageData>((res, rej) => {
        const im = new Image()
        im.onload = () => {
          const c = document.createElement('canvas')
          c.width = im.naturalWidth
          c.height = im.naturalHeight
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(im, 0, 0)
          res(g.getImageData(0, 0, c.width, c.height))
        }
        im.onerror = () => rej(new Error('decode failed'))
        im.src = dataUrl
      })
    const p = await decode(png.dataUrl) // ground truth
    const g = await decode(gif.dataUrl) // browser shows an animated GIF's FIRST frame
    if (p.width !== g.width || p.height !== g.height) return { sizeMismatch: [p.width, p.height, g.width, g.height] }
    let n = 0,
      err = 0,
      alphaDisagree = 0,
      darkCount = 0,
      darkBlueShift = 0
    for (let i = 0; i < p.data.length; i += 4) {
      const pa = p.data[i + 3],
        ga = g.data[i + 3]
      if (pa < 10 !== ga < 10) alphaDisagree++
      if (pa > 200 && ga > 200) {
        n++
        err += (Math.abs(p.data[i] - g.data[i]) + Math.abs(p.data[i + 1] - g.data[i + 1]) + Math.abs(p.data[i + 2] - g.data[i + 2])) / 3
        // the old fixed-palette bug turned near-black into rgb(0,0,85)
        if (Math.max(p.data[i], p.data[i + 1], p.data[i + 2]) < 40) {
          darkCount++
          darkBlueShift += g.data[i + 2] - g.data[i]
        }
      }
    }
    return {
      frames: gif.frames,
      mae: err / Math.max(1, n),
      alphaDisagreePct: alphaDisagree / (p.width * p.height),
      darkCount,
      darkBlueShift: darkCount ? darkBlueShift / darkCount : 0,
    }
  })
  expect(r.sizeMismatch).toBeUndefined()
  expect(r.frames).toBeGreaterThan(3)
  expect(r.mae).toBeLessThan(15) // adaptive 255-color palette: small quantization error only
  expect(r.alphaDisagreePct).toBeLessThan(0.02) // transparency survives the round trip
  if (r.darkCount! > 30) expect(r.darkBlueShift).toBeLessThan(30) // blacks stay black, not blue
  expect(errors).toEqual([])
})

test('sheet slicing skips caption labels, keeps the art', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    // synthesize an expression-sheet lookalike: two heads on green, captions underneath
    const c = document.createElement('canvas')
    c.width = 520
    c.height = 200
    const g = c.getContext('2d')!
    g.fillStyle = '#00b140'
    g.fillRect(0, 0, 520, 200)
    g.fillStyle = '#f2c9a0'
    g.beginPath()
    g.arc(120, 80, 55, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.arc(360, 80, 55, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#1a1a1a'
    g.font = 'bold 28px sans-serif'
    g.textAlign = 'center'
    g.fillText('EXCITED', 120, 178)
    g.fillText('WINK LEFT', 360, 178)
    await kf.addAsset('e2e-sheet', c.toDataURL('image/png'))
    await kf.cleanAsset('e2e-sheet', { removeBg: true, trim: false })
    const detected = await kf.detectSprites('e2e-sheet')
    const sliced = await kf.sliceAsset('e2e-sheet', { addToScene: true })
    return { detected, sliced, assets: kf.listAssets() }
  })
  expect(r.detected.ok).toBe(true)
  const art = r.detected.rects.filter((x: any) => !x.textLike)
  const text = r.detected.rects.filter((x: any) => x.textLike)
  expect(art).toHaveLength(2) // the two heads
  expect(text.length).toBeGreaterThanOrEqual(2) // the captions
  expect(r.sliced.ok).toBe(true)
  expect(r.sliced.pieces).toHaveLength(2)
  expect(r.sliced.skippedText).toBeGreaterThanOrEqual(2)
  const names = r.assets.map((a: any) => a.name)
  expect(names).toContain('e2e-sheet-1')
  expect(names).toContain('e2e-sheet-2')
  expect(errors).toEqual([])
})

test('swapImage: permanent in setup, keyed with crossfade in animate', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('setup')
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    const g = c.getContext('2d')!
    g.fillStyle = '#c03050'
    g.fillRect(0, 0, 64, 64)
    await kf.addAsset('e2e-face-a', c.toDataURL('image/png'), { addToScene: true })
    g.fillStyle = '#3050c0'
    g.fillRect(0, 0, 64, 64)
    await kf.addAsset('e2e-face-b', c.toDataURL('image/png'))
    const setup = kf.swapImage('e2e-face-a', 'e2e-face-b')
    const slotNow = kf.getState().slots.find((sl: any) => sl.name === 'e2e-face-a')
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-swap')
    kf.setActiveAnimation(anim.name)
    const keyed = kf.swapImage('e2e-face-a', 'e2e-face-a', { fade: 0.15, time: 0.4 })
    const missing = kf.swapImage('e2e-face-a', 'nope')
    const badSlot = kf.swapImage('nope', 'e2e-face-b')
    return { setup, slotNow, keyed, missing, badSlot }
  })
  expect(r.setup).toEqual({ ok: true, keyed: false })
  expect(r.slotNow.image).toBe('e2e-face-b')
  expect(r.keyed.ok).toBe(true)
  expect(r.keyed.keyed).toBe(true)
  expect(r.keyed.time).toBeCloseTo(0.4, 5)
  expect(r.keyed.fade).toBeCloseTo(0.15, 5)
  expect(r.missing.ok).toBe(false)
  expect(r.missing.error).toContain('no asset named')
  expect(r.badSlot.ok).toBe(false)
  expect(r.badSlot.error).toContain('no part named')
  expect(errors).toEqual([])
})

test('autoMesh + bindWeights produce meshes and a clean validate', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('setup')
    const meshed = await kf.autoMesh()
    const bound = await kf.bindWeights()
    const state = kf.getState()
    const lint = await kf.validate()
    return { meshed, bound, hasMesh: state.slots.filter((s: any) => s.hasMesh).length, lint }
  })
  expect(r.meshed.ok).toBe(true)
  expect(r.meshed.meshed.length).toBeGreaterThan(2)
  for (const m of r.meshed.meshed) {
    expect(m.vertices).toBeGreaterThan(3)
    expect(m.triangles).toBeGreaterThan(1)
  }
  expect(r.bound.ok).toBe(true)
  expect(r.hasMesh).toBeGreaterThan(2)
  expect(r.lint.ok).toBe(true)
  expect(r.lint.problems.filter((p: any) => p.severity === 'error')).toEqual([])
  expect(errors).toEqual([])
})

test('Spine JSON export reflects the document', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-export')
    kf.setActiveAnimation(anim.name)
    const bone = kf.getState().bones.find((b: any) => b.parent)!
    kf.applyPose({ [bone.name]: { rotation: bone.setup.rotation + 15 } }, { time: 0.25 })
    const json = await kf.exportSpineJson('4.2')
    const state = kf.getState()
    return { parsed: JSON.parse(json), state }
  })
  expect(r.parsed.bones.length).toBe(r.state.bones.length)
  expect(r.parsed.slots.length).toBeGreaterThan(0)
  expect(Object.keys(r.parsed.animations)).toContain('e2e-export')
  expect(errors).toEqual([])
})

test('tintPart keys colors, getKeys exposes them, clearColorTrack rescues', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(() => {
    const kf = window.keyframe
    kf.setMode('animate')
    const anim = kf.createAnimation('e2e-tint')
    kf.setActiveAnimation(anim.name)
    const part = kf.getState().slots.find((sl: any) => sl.image)!.name
    // the exact failure mode that stalled a real agent: an alpha-0 colour key hiding a part
    const keyed = kf.tintPart(part, { r: 1, g: 1, b: 1, a: 0 }, { time: 0.2 })
    const keys = kf.getKeys('e2e-tint')
    const seen = keys.slotTracks?.[part]?.color
    const cleared = kf.clearColorTrack(part)
    const after = kf.getKeys('e2e-tint')
    kf.setMode('setup')
    const staticTint = kf.tintPart(part, { r: 1, g: 0.5, b: 0.5 })
    const slotColor = kf.getState().slots.find((sl: any) => sl.name === part)
    return { part, keyed, seen, cleared, afterHasColor: !!after.slotTracks?.[part]?.color, staticTint }
  })
  expect(r.keyed.ok).toBe(true)
  expect(r.keyed.keyed).toBe(true)
  // getKeys makes the invisible visible: the alpha-0 key is right there
  expect(r.seen).toHaveLength(1)
  expect(r.seen[0].a).toBe(0)
  expect(Math.abs(r.seen[0].time - 0.2)).toBeLessThan(1e-6)
  expect(r.cleared.ok).toBe(true)
  expect(r.afterHasColor).toBe(false)
  expect(r.staticTint).toEqual({ ok: true, keyed: false })
  expect(errors).toEqual([])
})

test('deleteBone never destroys art — parts reattach, pixels unchanged', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(async () => {
    const kf = window.keyframe
    kf.setMode('setup')
    const s = kf.getState()
    // a LEAF bone that carries a part (nothing else depends on it)
    const leafBones = s.bones.filter((b: any) => b.parent && !s.bones.some((x: any) => x.parent === b.name))
    const slot = s.slots.find((sl: any) => sl.image && leafBones.some((b: any) => b.name === sl.bone))!
    const boneName = slot.bone
    const parentName = s.bones.find((b: any) => b.name === boneName)!.parent
    const before = await kf.renderFrame({ size: 192 })
    const del = kf.deleteBone(boneName)
    const after = await kf.renderFrame({ size: 192 })
    const s2 = kf.getState()
    const survivor = s2.slots.find((sl: any) => sl.name === slot.name)
    const decode = (dataUrl: string) =>
      new Promise<ImageData>((res, rej) => {
        const im = new Image()
        im.onload = () => {
          const c = document.createElement('canvas')
          c.width = im.naturalWidth
          c.height = im.naturalHeight
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(im, 0, 0)
          res(g.getImageData(0, 0, c.width, c.height))
        }
        im.onerror = () => rej(new Error('decode failed'))
        im.src = dataUrl
      })
    const ia = await decode(before.dataUrl)
    const ib = await decode(after.dataUrl)
    let changed = 0
    const total = Math.min(ia.data.length, ib.data.length) / 4
    for (let i = 0; i < total * 4; i += 4) {
      if (Math.abs(ia.data[i] - ib.data[i]) > 24 || Math.abs(ia.data[i + 3] - ib.data[i + 3]) > 24) changed++
    }
    return {
      slotName: slot.name, boneName, parentName, del,
      slotCountSame: s2.slots.length === s.slots.length,
      survivorBone: survivor?.bone ?? null,
      changedPct: changed / total,
      sizeSame: ia.width === ib.width && ia.height === ib.height,
    }
  })
  expect(r.del.ok).toBe(true)
  expect(r.slotCountSame).toBe(true) // the part was NOT deleted with its bone
  expect(r.survivorBone).toBe(r.parentName) // it moved up to the parent
  expect(r.sizeSame).toBe(true)
  expect(r.changedPct).toBeLessThan(0.005) // ...and its world placement didn't move a pixel
  expect(errors).toEqual([])
})

test('checkpoint / revertTo restores a deleted bone', async ({ page }) => {
  const errors = await boot(page)
  await loadMonkey(page)
  const r = await page.evaluate(() => {
    const kf = window.keyframe
    kf.setMode('setup')
    const before = kf.getState().bones.map((b: any) => b.name)
    // a leaf bone: nothing else has it as parent
    const leaf = before.find((n: string) => !kf.getState().bones.some((b: any) => b.parent === n))!
    kf.checkpoint('e2e-cp')
    const del = kf.deleteBone(leaf)
    const during = kf.getState().bones.map((b: any) => b.name)
    const revert = kf.revertTo('e2e-cp')
    const after = kf.getState().bones.map((b: any) => b.name)
    return { leaf, del, revert, gone: !during.includes(leaf), back: after.includes(leaf), same: after.length === before.length }
  })
  expect(r.del.ok).toBe(true)
  expect(r.gone).toBe(true)
  expect(r.revert.ok).toBe(true)
  expect(r.back).toBe(true)
  expect(r.same).toBe(true)
  expect(errors).toEqual([])
})
