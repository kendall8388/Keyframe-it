import { expect, test, type Page } from '@playwright/test'

async function ready(page: Page) {
  await page.waitForFunction(() => !!(window as any).keyframe)
  const result = await page.evaluate(() => (window as any).keyframe.ready())
  expect(result.ok).toBe(true)
  return page.evaluate(() => (window as any).keyframe.sessionInfo())
}
const tabIds = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('kf:openTabs') || '{}').tabs.map((t: any) => t.id) as string[])
const clipName = 'Keep this agent animation'
async function addClip(page: Page) {
  const result = await page.evaluate(name => (window as any).keyframe.buildAnimation({ name, duration: 1, loop: true, poses: [{ time: 0, bones: { root: { y: 0 } } }, { time: .5, bones: { root: { y: -18 } } }] }), clipName)
  expect(result.ok).toBe(true)
}

test('fifty repeated agent example requests keep one edited character, while asNew explicitly opens one copy', async ({ page }) => {
  await page.goto('/?example=gem')
  const initial = await ready(page), before = await tabIds(page)
  await addClip(page)
  const result = await page.evaluate(async ({ original, name }) => {
    const api = (window as any).keyframe
    const reopened = await api.openProject(original)
    if (!reopened.ok || !api.getState().animations.some((a: any) => a.name === name)) throw new Error('Reopening the active project rolled back its latest animation')
    for (let i = 0; i < 50; i++) {
      const opened = await api.loadExample('gem')
      if (!opened.ok) throw new Error(opened.error)
      if (api.sessionInfo().projectId !== original) throw new Error(`Example request ${i + 1} created another character`)
      if (!api.getState().animations.some((a: any) => a.name === name)) throw new Error('An existing animation was replaced')
    }
    await api.saveProject()
    return api.sessionInfo()
  }, { original: initial.projectId, name: clipName })
  expect(result.projectId).toBe(initial.projectId)
  expect(await tabIds(page)).toEqual(before)
  const fresh = await page.evaluate(async () => {
    const api = (window as any).keyframe, opened = await api.loadExample('gem', { asNew: true })
    if (!opened.ok) throw new Error(opened.error)
    await api.saveProject(); return api.sessionInfo()
  })
  expect(fresh.projectId).not.toBe(initial.projectId)
  expect((await tabIds(page)).length).toBe(before.length + 1)
  await page.evaluate(id => (window as any).keyframe.openProject(id), initial.projectId)
  expect(await page.evaluate(name => (window as any).keyframe.getState().animations.some((a: any) => a.name === name), clipName)).toBe(true)
})

test('reload, repeated example navigation and saved-project links resume the same edited project', async ({ page }) => {
  await page.goto('/?example=gem')
  const initial = await ready(page)
  await addClip(page); await page.evaluate(() => (window as any).keyframe.saveProject())
  const before = await tabIds(page)
  for (const target of ['reload', '/?example=gem', '/?example=gem', `/?editor=1&project=${initial.projectId}`]) {
    if (target === 'reload') await page.reload(); else await page.goto(target)
    expect((await ready(page)).projectId).toBe(initial.projectId)
    expect(await tabIds(page)).toEqual(before)
    expect(await page.evaluate(name => (window as any).keyframe.getState().animations.some((a: any) => a.name === name), clipName)).toBe(true)
  }
})

async function fiftySavedTabs(page: Page) {
  await page.goto('/crew')
  await page.evaluate(async () => {
    const records = Array.from({ length: 50 }, (_, index) => ({ id: `session-project-${index}`, name: `Saved character ${index}`, updatedAt: Date.now(), doc: { version: 1, name: `Saved character ${index}`, bones: [{ id: 'root', name: 'root', parentId: null, length: 0, setup: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } }], slots: [], images: [], animations: [], fps: 30 } }))
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('spine-studio', 1); q.onupgradeneeded = () => q.result.createObjectStore('projects', { keyPath: 'id' }); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error) })
    await new Promise<void>((resolve, reject) => { const tx = db.transaction('projects', 'readwrite'); records.forEach(record => tx.objectStore('projects').put(record)); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }); db.close()
    localStorage.setItem('kf:openTabs', JSON.stringify({ tabs: records.map(({ id, name }) => ({ id, name })), active: records[25].id }))
    localStorage.setItem('spine-studio:lastProject', records[25].id)
  })
  await page.goto('/?editor=1'); await ready(page)
  await expect(page.locator('.proj-tab')).toHaveCount(50)
}

test('Close other tabs saves active edits, survives reload and keeps all fifty saved projects', async ({ page }) => {
  await fiftySavedTabs(page); await addClip(page)
  const initial = await page.evaluate(() => (window as any).keyframe.sessionInfo())
  const button = page.getByRole('button', { name: 'Close other tabs', exact: true })
  await expect(button).toBeVisible()
  await expect(button).toHaveAttribute('title', /Saved projects stay/)
  await button.click()
  await expect(page.locator('.proj-tab')).toHaveCount(1)
  expect((await tabIds(page))).toEqual([initial.projectId])
  expect((await page.evaluate(() => (window as any).keyframe.listProjects())).projects).toHaveLength(50)
  await page.reload(); expect((await ready(page)).projectId).toBe(initial.projectId)
  await expect(page.locator('.proj-tab')).toHaveCount(1)
  expect(await page.evaluate(name => (window as any).keyframe.getState().animations.some((a: any) => a.name === name), clipName)).toBe(true)
  expect((await page.evaluate(() => (window as any).keyframe.listProjects())).projects).toHaveLength(50)
})

test('Close other tabs stays reachable on mobile and a failed save keeps every tab open', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.transaction.db.name === 'spine-studio' && (window as any).__blockSessionSave) throw new DOMException('Test browser storage full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await fiftySavedTabs(page); await page.setViewportSize({ width: 390, height: 844 })
  const button = page.getByRole('button', { name: 'Close other tabs', exact: true })
  await expect(button).toBeInViewport()
  await page.locator('.proj-tabs').evaluate(element => { element.scrollLeft = element.scrollWidth })
  await expect(button).toBeInViewport()
  await page.screenshot({ path: 'test-results/agent-tabs-mobile.png' })
  await page.evaluate(() => { (window as any).__blockSessionSave = true })
  await button.click()
  await expect(page.getByText('Could not save this project. No tabs were closed.', { exact: false })).toBeVisible()
  await expect(page.locator('.proj-tab')).toHaveCount(50)
  expect((await tabIds(page))).toHaveLength(50)
  await page.evaluate(() => { (window as any).__blockSessionSave = false })
  await button.click(); await expect(page.locator('.proj-tab')).toHaveCount(1)
  expect((await page.evaluate(() => (window as any).keyframe.listProjects())).projects).toHaveLength(50)
})
