import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const shoulder = { x: -60, y: -100 }, elbow = { x: -85, y: -15 }, wrist = { x: -55, y: 70 }
const upperName = 'upper_arm_left', foreName = 'forearm_left'
async function boot(page: Page) {
  await page.goto('/?example=gem')
  await page.waitForFunction(() => !!(window as any).keyframe)
  expect((await page.evaluate(() => (window as any).keyframe.ready())).ok).toBe(true)
  await page.evaluate(() => { const api = (window as any).keyframe; api.pause(); api.setMode('setup') })
  return page.evaluate(() => (window as any).keyframe.sessionInfo())
}
function closePoint(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 7); expect(actual.y).toBeCloseTo(expected.y, 7)
}
async function projectJson(page: Page) {
  const result = await page.evaluate(() => (window as any).keyframe.exportArtifact({ format: 'project' }))
  expect(result.ok).toBe(true)
  return JSON.parse(Buffer.from(result.artifact.dataUrl.split(',')[1], 'base64').toString('utf8'))
}

test('joint-to-joint rigging adds two connected angled segments and renders accurate setup geometry without changing the editor', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  const initial = await boot(page), source = await projectJson(page)
  const guide = await page.evaluate(() => (window as any).keyframe.rigGuide())
  expect(guide.ok).toBe(true); expect(guide.coordinates).toContain('+y down')
  const upper = await page.evaluate(({ name, start, end, expected }) => (window as any).keyframe.addBoneBetween('root', { name, start, end }, expected), { name: upperName, start: shoulder, end: elbow, expected: { projectId: initial.projectId, revision: initial.revision } })
  expect(upper.ok).toBe(true); expect(upper.projectId).toBe(initial.projectId)
  closePoint(upper.start, shoulder); closePoint(upper.end, elbow)
  const fore = await page.evaluate(({ name, start, end, parent, expected }) => (window as any).keyframe.addBoneBetween(parent, { name, start, end }, expected), { name: foreName, parent: upperName, start: elbow, end: wrist, expected: { projectId: upper.projectId, revision: upper.revision } })
  expect(fore.ok).toBe(true); expect(fore.projectId).toBe(initial.projectId)
  const afterAdd = await projectJson(page)
  expect(afterAdd.bones.length).toBe(source.bones.length + 2)
  expect({ ...afterAdd, bones: [] }).toEqual({ ...source, bones: [] })
  const report = await page.evaluate(() => (window as any).keyframe.inspectRig({ anatomy: 'humanoid' }))
  expect(report.ok).toBe(true)
  const upperBone = report.bones.find((bone: any) => bone.name === upperName), foreBone = report.bones.find((bone: any) => bone.name === foreName)
  closePoint(upperBone.start, shoulder); closePoint(upperBone.end, elbow)
  closePoint(foreBone.start, elbow); closePoint(foreBone.end, wrist)
  expect(foreBone.parent).toBe(upperName); expect(foreBone.parentTipGap).toBeCloseTo(0, 7)
  expect(report.issues.filter((issue: any) => issue.bones?.includes(upperName) || issue.bones?.includes(foreName))).toEqual([])
  const setup = await page.evaluate(({ upper, fore }) => ({ upper: (window as any).keyframe.getBone(upper), fore: (window as any).keyframe.getBone(fore) }), { upper: upperName, fore: foreName })
  expect(Math.abs(setup.upper.setup.rotation)).toBeGreaterThan(10)
  expect(Math.abs(setup.fore.setup.rotation)).toBeGreaterThan(10)

  // Put the editor into a different animated pose: the inspection view must still use setup joints.
  const clip = await page.evaluate(upper => {
    const api = (window as any).keyframe
    const result = api.buildAnimation({ name: 'Rig inspection pose', duration: 1, poses: [{ time: 0, bones: { [upper]: { rotation: 20 } } }, { time: 1, bones: { [upper]: { rotation: 70 } } }] })
    api.pause(); api.setPlayhead(.37); return result
  }, upperName)
  expect(clip.ok).toBe(true)
  const frameBefore = await page.evaluate(() => (window as any).keyframe.renderFrame({ size: 256 }))
  expect(frameBefore.ok).toBe(true)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const canvasBefore = await page.locator('#kf-stage').screenshot()
  const beforeRead = { doc: await projectJson(page), state: await page.evaluate(() => (window as any).keyframe.getState()), session: await page.evaluate(() => (window as any).keyframe.sessionInfo()) }
  const rendered = await page.evaluate(() => (window as any).keyframe.renderRig({ size: 768, labels: true }))
  expect(rendered.ok).toBe(true); expect(rendered.projectId).toBe(initial.projectId)
  expect(rendered.worldToImage).toHaveLength(6); expect(rendered.worldToImage.every(Number.isFinite)).toBe(true)
  const renderedUpper = rendered.bones.find((bone: any) => bone.name === upperName), renderedFore = rendered.bones.find((bone: any) => bone.name === foreName)
  closePoint(renderedUpper.start, shoulder); closePoint(renderedUpper.end, elbow)
  closePoint(renderedFore.start, elbow); closePoint(renderedFore.end, wrist)
  const png = Buffer.from(rendered.dataUrl.split(',')[1], 'base64')
  const image = await sharp(png).raw().ensureAlpha().toBuffer({ resolveWithObject: true })
  expect([image.info.width, image.info.height]).toEqual([768, 768])
  const matrix = rendered.worldToImage as number[], project = (p: { x: number; y: number }) => ({ x: matrix[0] * p.x + matrix[2] * p.y + matrix[4], y: matrix[1] * p.x + matrix[3] * p.y + matrix[5] })
  function hasColorNear(point: { x: number; y: number }, color: number[]) {
    for (let y = Math.round(point.y) - 3; y <= Math.round(point.y) + 3; y++) for (let x = Math.round(point.x) - 3; x <= Math.round(point.x) + 3; x++) {
      if (x < 0 || y < 0 || x >= image.info.width || y >= image.info.height) continue
      const offset = (y * image.info.width + x) * 4
      if (color.every((value, channel) => Math.abs(image.data[offset + channel] - value) <= 12)) return true
    }
    return false
  }
  for (const bone of [renderedUpper, renderedFore]) {
    const midpoint = project({ x: (bone.start.x + bone.end.x) / 2, y: (bone.start.y + bone.end.y) / 2 })
    expect(hasColorNear(midpoint, [114, 214, 255])).toBe(true)
  }
  expect(hasColorNear(project(shoulder), [255, 211, 110])).toBe(true)
  expect(hasColorNear(project(wrist), [114, 214, 255])).toBe(true)
  let visible = 0
  for (let offset = 0; offset < image.data.length; offset += 4) if (Math.abs(image.data[offset] - 17) + Math.abs(image.data[offset + 1] - 19) + Math.abs(image.data[offset + 2] - 27) > 50) visible++
  expect(visible).toBeGreaterThan(1000)
  expect(await projectJson(page)).toEqual(beforeRead.doc)
  expect(await page.evaluate(() => (window as any).keyframe.getState())).toEqual(beforeRead.state)
  expect(await page.evaluate(() => (window as any).keyframe.sessionInfo())).toEqual(beforeRead.session)
  const frameAfter = await page.evaluate(() => (window as any).keyframe.renderFrame({ size: 256 }))
  expect(frameAfter.dataUrl).toBe(frameBefore.dataUrl)
  const canvasAfter = await page.locator('#kf-stage').screenshot({ path: 'test-results/agent-rig-editor.png' })
  expect(await sharp(canvasAfter).raw().toBuffer()).toEqual(await sharp(canvasBefore).raw().toBuffer())
  await writeFile('test-results/agent-rig-setup.png', png)
  await testInfo.attach('Setup rig overlay', { body: png, contentType: 'image/png' })
  expect(errors).toEqual([])
})

test('invalid fields and stale rig requests leave no partial bone, and low-level bones warn when direction is omitted', async ({ page }) => {
  const initial = await boot(page)
  const created = await page.evaluate(({ name, start, end }) => (window as any).keyframe.addBoneBetween('root', { name, start, end }), { name: upperName, start: shoulder, end: elbow })
  expect(created.ok).toBe(true)
  const before = await projectJson(page), session = await page.evaluate(() => (window as any).keyframe.sessionInfo())
  const rejected = await page.evaluate(async ({ stale, project }) => {
    const api = (window as any).keyframe, segment = { name: 'must_not_appear', start: { x: 10, y: -20 }, end: { x: 30, y: 20 } }
    return Promise.all([
      api.addBoneBetween('root', { ...segment, bones: [] }),
      api.addBoneBetween('root', { ...segment, start: { x: NaN, y: 1 } }),
      api.addBoneBetween('root', { ...segment, end: segment.start }),
      api.addBoneBetween('root', segment, { projectId: project, revision: stale }),
      api.addBoneBetween('root', segment, { projectId: 'another-project' }),
    ])
  }, { stale: initial.revision, project: initial.projectId })
  expect(rejected).toHaveLength(5); expect(rejected.every((result: any) => result.ok === false && typeof result.error === 'string')).toBe(true)
  expect(await projectJson(page)).toEqual(before)
  expect(await page.evaluate(() => (window as any).keyframe.sessionInfo())).toEqual(session)
  const legacy = await page.evaluate(() => (window as any).keyframe.addBone('root', { name: 'legacy_direction_check', x: 100, y: -50, length: 60 }))
  expect(legacy.ok).toBe(true); expect(legacy.warning).toContain('parent X axis')
  expect(legacy.warning).toContain('addBoneBetween')
  expect((await page.evaluate(() => (window as any).keyframe.sessionInfo())).projectId).toBe(initial.projectId)
})
