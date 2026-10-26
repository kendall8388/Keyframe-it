import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'

const fixture = () => sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="24"><rect x="5" y="1" width="6" height="6" fill="#72c6a0"/><rect x="3" y="8" width="10" height="10" fill="#31476c"/><path d="M4 18h3v6H4zm5 0h3v6H9z" fill="#e4b357"/></svg>')).png().toBuffer()
const pixelState = (page: Page) => page.evaluate(() => (window as any).pixelforge.getState())
async function openPixels(page: Page, path = '/pixelforge') {
  await page.goto(path)
  await page.waitForFunction(() => !!(window as any).pixelforge && !!(window as any).pixelForgeProjects)
  await expect(page.locator('#pfUnsaved')).not.toBeVisible()
}
async function savePixels(page: Page, name = 'Painted studio hero') {
  const png = await fixture()
  await page.evaluate(async ({ source, name }) => {
    const pf = (window as any).pixelforge
    await pf.loadImage(source, { name })
    await pf.setSettings({ size: { width: 48, lock: true, pad: 0, trim: false }, resample: 'nearest', background: { mode: 'off' }, dither: { style: 'none' }, cleanup: { strays: false, silhouette: false }, outline: { style: 'none' } })
    await pf.setPalette(['#72c6a0', '#31476c', '#e4b357', '#ff00dd'])
    await pf.paint([{ x: 47, y: 71, color: '#ff00dd' }])
    if (!(await (window as any).pixelForgeProjects.save(true))) throw new Error('Pixel project did not save')
  }, { source: `data:image/png;base64,${png.toString('base64')}`, name })
  return page.evaluate(() => ({ id: (window as any).pixelForgeProjects.id as string, name: (window as any).pixelforge.getState().name as string }))
}

test('PixelForge saves enlarged artwork and exact touch-ups, then restores them from a recent-project link', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await openPixels(page)
  const project = await savePixels(page)
  const original = await page.evaluate(() => (window as any).pixelforge.renderPreview({ scale: 1 }))
  const pixels = await sharp(Buffer.from(original.split(',')[1], 'base64')).raw().ensureAlpha().toBuffer({ resolveWithObject: true })
  expect([pixels.info.width, pixels.info.height]).toEqual([48, 72])
  expect([...pixels.data.subarray((71 * 48 + 47) * 4, (71 * 48 + 48) * 4)]).toEqual([255, 0, 221, 255])
  await page.reload()
  await page.waitForFunction(id => (window as any).pixelForgeProjects?.id === id && !(window as any).pixelforge.getState().busy, project.id)
  const restored = await pixelState(page)
  expect(restored.name).toBe(project.name); expect(restored.settings.size.width).toBe(48)
  expect(restored.resultSize).toEqual([48, 72]); expect(restored.touchedFrames).toEqual([0])
  expect(await page.evaluate(() => (window as any).pixelforge.renderPreview({ scale: 1 }))).toBe(original)
  await page.goto('/studio')
  const card = page.locator('#studio-projects .hub-project').filter({ has: page.getByRole('heading', { name: project.name, exact: true }) })
  await expect(card).toBeVisible()
  const href = await card.getByRole('link', { name: 'Continue editing' }).getAttribute('href')
  expect(href).toBe(`/pixelforge?project=${project.id}`)
  await openPixels(page, href!)
  await page.waitForFunction(id => (window as any).pixelForgeProjects?.id === id, project.id)
  expect(await page.evaluate(() => (window as any).pixelforge.renderPreview({ scale: 1 }))).toBe(original)
  expect(errors).toEqual([])
})

test('replacing a PixelForge picture with an imported palette or sample preserves the previous project settings', async ({ page }) => {
  await openPixels(page); const project = await savePixels(page, 'Keep my custom palette')
  const settings = (await pixelState(page)).settings
  await page.locator('#fileIn').setInputFiles([
    { name: 'Replacement.png', mimeType: 'image/png', buffer: await fixture() },
    { name: 'Replacement.gpl', mimeType: 'text/plain', buffer: Buffer.from('GIMP Palette\nName: Test\nColumns: 2\n#\n255 0 0 Red\n0 0 255 Blue\n') },
  ])
  await expect.poll(async () => (await pixelState(page)).name).toBe('Replacement')
  await page.evaluate(async id => { await (window as any).pixelforge.ready(); await (window as any).pixelForgeProjects.open(id) }, project.id)
  expect((await pixelState(page)).settings).toEqual(settings)
  // Exercise the existing sample action even when the empty-stage panel is hidden.
  await page.locator('#eSample').evaluate((button: HTMLButtonElement) => button.click())
  await expect.poll(async () => (await pixelState(page)).name).toBe('noir')
  await page.evaluate(async id => { await (window as any).pixelforge.ready(); await (window as any).pixelForgeProjects.open(id) }, project.id)
  expect((await pixelState(page)).settings).toEqual(settings)
  expect((await pixelState(page)).touchedFrames).toEqual([0])
})

test('PixelForge keeps current artwork when browser storage fails and replacing it is declined', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.transaction.db.name === 'pixelforge-projects' && (window as any).__blockPixelWrites) throw new DOMException('Test storage full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await openPixels(page); const project = await savePixels(page, 'Keep this unsaved touch-up')
  const original = await page.evaluate(async () => {
    await (window as any).pixelforge.paint([{ x: 0, y: 0, color: '#ff00dd' }])
    ;(window as any).__blockPixelWrites = true
    return (window as any).pixelforge.renderPreview({ scale: 1 })
  })
  await page.locator('#fileIn').setInputFiles({ name: 'Do not replace.png', mimeType: 'image/png', buffer: await fixture() })
  await expect(page.locator('#pfUnsaved')).toBeVisible()
  await page.locator('#pfStay').click()
  await expect(page.locator('#pfUnsaved')).not.toBeVisible()
  expect((await pixelState(page)).name).toBe(project.name)
  expect(await page.evaluate(() => (window as any).pixelForgeProjects.id)).toBe(project.id)
  expect(await page.evaluate(() => (window as any).pixelforge.renderPreview({ scale: 1 }))).toBe(original)
  await expect(page.locator('#pfSaveStatus')).toContainText('Couldn’t save')
  const pending = page.evaluate(async source => {
    try { await (window as any).pixelforge.loadImage(source, { name: 'Rejected agent rename' }); return 'unexpected success' }
    catch (error) { return error.message as string }
  }, `data:image/png;base64,${(await fixture()).toString('base64')}`)
  await expect(page.locator('#pfUnsaved')).toBeVisible()
  await page.locator('#pfStay').click()
  expect(await pending).not.toBe('unexpected success')
  expect((await pixelState(page)).name).toBe(project.name)
  expect(await page.evaluate(() => (window as any).pixelforge.renderPreview({ scale: 1 }))).toBe(original)
})

test('Studio lists native libraries, filters projects and continues the selected saved rig and puppet', async ({ page, context }) => {
  await page.goto('/sprite-puppeteer')
  await page.waitForFunction('APP.S && !FLIP.busy && !PROJ.busy && window.spritePuppeteer')
  await page.evaluate(() => (window as any).spritePuppeteer.loadSample('golem'))
  const puppet = await page.evaluate(() => (window as any).spritePuppeteer.saveProject({ name: 'Hub puppet hero' }))
  await page.goto('/studio')
  await page.evaluate(async source => {
    const data = await import('/studio-data.js')
    await data.writeRows('keyframe', { projects: [{ value: { id: 'hub-rig', name: 'Hub rig hero', updatedAt: Date.now(), doc: { version: 1, name: 'Hub rig hero', bones: [{ id: 'root', name: 'root', parentId: null, length: 0, setup: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } }], slots: [], images: [{ id: 'source', name: 'hero.png', src: source, width: 16, height: 24 }], animations: [] } } }] })
    await data.writeRows('meshforge', { jobs: [{ value: { id: '012345abcdef', name: 'Hub model hero', status: 'done', created_at: Date.now() / 1000, files: {} } }] })
  }, `data:image/png;base64,${(await fixture()).toString('base64')}`)
  await page.getByRole('button', { name: 'Refresh libraries' }).click()
  await expect(page.locator('#studio-projects .hub-project')).toHaveCount(3)
  const rig = page.locator('#studio-projects [data-tool=keyframe]'), puppetCard = page.locator('#studio-projects [data-tool=puppeteer]')
  await expect(rig).toContainText('Hub rig hero'); await expect(puppetCard).toContainText('Hub puppet hero')
  await expect(page.locator('#studio-projects [data-tool=meshforge] a')).toHaveAttribute('href', '/meshforge?project=012345abcdef')
  const puppetHref = await puppetCard.getByRole('link', { name: 'Continue editing' }).getAttribute('href')
  expect(puppetHref).toBe(`/sprite-puppeteer?project=${puppet.projectId}`)
  await page.locator('#studio-filters [data-tool=keyframe]').click()
  await expect(page.locator('#studio-projects .hub-project')).toHaveCount(1)
  await page.locator('#studio-filters [data-tool=all]').click()
  await page.getByRole('searchbox', { name: 'Find a project' }).fill('puppet')
  await expect(page.locator('#studio-projects .hub-project')).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Find a project' }).fill('')
  const popupEvent = context.waitForEvent('page'); await rig.getByRole('link', { name: 'Continue editing' }).click()
  const editor = await popupEvent
  await editor.waitForFunction(() => !!(window as any).keyframe)
  await editor.evaluate(() => (window as any).keyframe.ready())
  expect(await editor.evaluate(() => (window as any).keyframe.sessionInfo())).toMatchObject({ projectId: 'hub-rig', projectName: 'Hub rig hero' })
  await editor.close()
  await page.goto(puppetHref!)
  await page.waitForFunction(`window.spritePuppeteer && PROJ.id === ${JSON.stringify(puppet.projectId)} && !PROJ.busy`)
  expect(await page.evaluate(() => (window as any).spritePuppeteer.getState())).toMatchObject({ character: 'Hub puppet hero', project: { id: puppet.projectId } })
})

test('asset shelf uploads locally, pins original artwork and reuses it in a saved PixelForge project on mobile', async ({ page }) => {
  await openPixels(page); const project = await savePixels(page, 'Shelf source hero')
  await page.goto('/studio')
  await page.setViewportSize({ width: 390, height: 844 })
  const projectCard = page.locator('#studio-projects .hub-project').filter({ has: page.getByRole('heading', { name: project.name, exact: true }) })
  await projectCard.getByRole('button', { name: 'Pin source image' }).click()
  const pinned = page.locator('#studio-assets .hub-project').filter({ hasText: `Source: ${project.name}` })
  await expect(pinned).toContainText('From PixelForge')
  const downloadEvent = page.waitForEvent('download'); await pinned.getByRole('button', { name: 'Download original' }).click()
  const download = await downloadEvent, pinnedPixels = await sharp((await download.path())!).raw().ensureAlpha().toBuffer()
  expect(pinnedPixels).toEqual(await sharp(await fixture()).raw().ensureAlpha().toBuffer())
  await page.locator('#studio-assets-file').setInputFiles({ name: 'Shelf sprite.png', mimeType: 'image/png', buffer: await fixture() })
  const uploaded = page.locator('#studio-assets .hub-project').filter({ has: page.getByRole('heading', { name: 'Shelf sprite.png', exact: true }) })
  await expect(uploaded).toBeVisible(); await expect(page.locator('#studio-assets .hub-project')).toHaveCount(2)
  expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true)
  await page.locator('#assets h2').click()
  await page.screenshot({ path: 'test-results/studio-hub-mobile.png', fullPage: true })
  await uploaded.getByRole('button', { name: 'Use in PixelForge' }).click()
  await page.waitForURL(/\/pixelforge/)
  await page.waitForFunction(() => (window as any).pixelForgeProjects?.id && (window as any).pixelforge.getState().name === 'Shelf sprite.png')
  const imported = await pixelState(page)
  expect(imported.sourceSize).toEqual([16, 24]); expect(imported.lastError).toBeNull()
  const newId = await page.evaluate(() => (window as any).pixelForgeProjects.id)
  expect(newId).not.toBe(project.id)
  await page.goto('/studio')
  await expect(page.locator('#studio-transfers')).toContainText('Imported and saved')
  await expect(page.locator('#studio-transfers a')).toHaveAttribute('href', `/pixelforge?project=${newId}`)
  await expect(page.locator('#studio-assets .hub-project')).toHaveCount(2)
})
