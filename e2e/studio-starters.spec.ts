import { expect, test } from '@playwright/test'

test('Sprout lesson starts a separate project and reload restores edited timing', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto('/sprite-puppeteer')
  await page.waitForFunction('APP.S && !FLIP.busy && !PROJ.busy && window.spritePuppeteer')
  await page.evaluate(() => (window as any).spritePuppeteer.loadSample('golem'))
  const previous = await page.evaluate(() => (window as any).spritePuppeteer.saveProject({ name: 'Previous starter test' }))
  await page.goto('/sprite-puppeteer?starter=sprout')
  await page.waitForFunction('FLIP.name === "Sprout Bot" && !FLIP.busy && PROJ.id && PROJ.savedAt > 0 && !location.search.includes("starter=")')
  expect(await page.evaluate('ANIMS.map(a=>a.id).sort()')).toEqual(['idle', 'walk'])
  expect(await page.evaluate('ANIM.idle.flip.durations')).toEqual([220, 140, 220, 140])
  const current = await page.evaluate('PROJ.id')
  expect(current).not.toBe(previous.projectId)
  await page.locator('#itabs [data-t=clips]').click()
  await page.locator('#clipFrames [data-frame="0"]').click()
  await page.locator('#clipHold').fill('500'); await page.locator('#bClipHold').click()
  await page.evaluate(() => (window as any).spritePuppeteer.saveProject())
  await page.reload()
  await page.waitForFunction('FLIP.name === "Sprout Bot" && !FLIP.busy && !PROJ.busy && PROJ.savedAt > 0')
  expect(await page.evaluate('PROJ.id')).toBe(current)
  expect(await page.evaluate('ANIM.idle.flip.durations[0]')).toBe(500)
  const projects = await page.evaluate(() => (window as any).spritePuppeteer.listProjects())
  expect(projects.projects.some((project: any) => project.id === previous.projectId && project.name === 'Previous starter test')).toBe(true)
  expect(errors).toEqual([])
})

test('starter import pauses when an existing character cannot save', async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put
    ;(window as any).__blockStarterWrites = false
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      if ((window as any).__blockStarterWrites) throw new DOMException('Test storage full', 'QuotaExceededError')
      return original.apply(this, args)
    }
  })
  await page.goto('/sprite-puppeteer')
  await page.waitForFunction('APP.S && !FLIP.busy && !PROJ.busy && typeof loadStudioStarter === "function"')
  await page.evaluate(() => (window as any).spritePuppeteer.loadSample('golem'))
  await page.evaluate('PROJ.name="Keep this character";PROJ.sig=null;PROJ.dirty=true;window.__blockStarterWrites=true')
  const pending = page.evaluate('loadStudioStarter("sprout")')
  await expect(page.locator('#dlgUnsaved')).toBeVisible()
  await page.locator('#bUnsavedStay').click()
  expect(await pending).toBe(false)
  expect(await page.evaluate('APP.baseName')).toBe('golem')
  expect(await page.evaluate('PROJ.name')).toBe('Keep this character')
})
