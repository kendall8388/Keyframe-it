import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

async function currentTransfers(context: BrowserContext) {
  // Read current source so these checks can run while the complete Studio build is prepared.
  await context.route('**/studio-transfers.js', route => route.fulfill({ contentType: 'application/javascript', body: readFileSync('public/studio-transfers.js', 'utf8') }))
  await context.route('**/sprite-puppeteer/js/app/bridge.js', route => route.fulfill({ contentType: 'application/javascript', body: readFileSync('sprite-puppeteer-source/js/app/bridge.js', 'utf8') }))
}
async function core(page: Page) {
  await page.goto('/crew')
  await page.addScriptTag({ url: '/studio-transfers.js' })
}

test('queued transfers keep separate files until each destination acknowledges import', async ({ page, context }) => {
  await currentTransfers(context); await core(page)
  const result = await page.evaluate(async () => {
    const transfers = (window as any).KeyframeTransfers
    const [a, b] = await Promise.all(['A', 'B'].map(name => transfers.put({ kind: 'sheets', from: 'keyframe', name, files: [{ path: `${name}.png`, type: 'image/png', data: new Blob([name]) }] })))
    const pickedB = await transfers.take(['sheets'], b.id)
    const before = await transfers.list()
    await transfers.complete(b.id, { projectId: 'saved-B' })
    const pickedA = await transfers.take(['sheets'], a.id)
    return { a, b, before, after: await transfers.list(), textA: await pickedA.files[0].data.text(), textB: await pickedB.files[0].data.text() }
  })
  expect(result.a.id).not.toBe(result.b.id)
  expect(result.a.targetHref).toContain(`transfer=${result.a.id}`)
  expect(result.before).toHaveLength(2)
  expect(result.textA).toBe('A'); expect(result.textB).toBe('B')
  expect(result.after.find((h: any) => h.id === result.b.id)).toMatchObject({ status: 'imported', receipt: { projectId: 'saved-B' } })
  expect(result.after.every((h: any) => !('files' in h))).toBe(true)
  const files = await page.evaluate(async (ids: string[]) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open('keyframe-handoff', 1); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error) })
    try { return await Promise.all(ids.map(id => new Promise(resolve => { const q = db.transaction('bundles').objectStore('bundles').get(id); q.onsuccess = () => resolve(q.result.files?.length || 0) }))) } finally { db.close() }
  }, [result.a.id, result.b.id])
  expect(files).toEqual([1, 0])
})

test('failed destination save retains the transfer and retry imports and saves the original files', async ({ page, context }) => {
  await currentTransfers(context); await core(page)
  await context.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'projects' && sessionStorage.getItem('block-transfer-save') === '1') throw new DOMException('Quota reached', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  const image = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="48"><rect x="10" y="2" width="12" height="12" fill="#66bb99"/><rect x="6" y="15" width="20" height="30" fill="#66bb99"/></svg>')).png().toBuffer()
  const transfer = await page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
    const h = await (window as any).KeyframeTransfers.put({ kind: 'image', from: 'studio', name: 'Retry hero', files: [{ path: 'hero.png', type: 'image/png', data: new Blob([bytes], { type: 'image/png' }) }] })
    sessionStorage.setItem('block-transfer-save', '1'); return h
  }, image.toString('base64'))
  await page.goto(transfer.targetHref)
  await expect.poll(() => page.evaluate(async id => (await (window as any).KeyframeTransfers.list()).find((h: any) => h.id === id)?.status, transfer.id)).toBe('failed')
  await expect(page.locator('#saveStatus')).toContainText('Couldn’t save')
  const retry = await page.evaluate(async id => (window as any).KeyframeTransfers.retry(id), transfer.id)
  const destination = await context.newPage(); await destination.goto(retry)
  await destination.waitForFunction('APP.S && PROJ.savedAt > 0 && !PROJ.busy && PROJ.ok')
  const receipt = await destination.evaluate(async id => (await (window as any).KeyframeTransfers.list()).find((h: any) => h.id === id), transfer.id)
  expect(receipt.status).toBe('imported'); expect(receipt.receipt.projectId).toBeTruthy()
  expect(receipt.attempts).toBe(2)
  expect(await destination.evaluate('APP.baseName')).toBe('hero')
})

test('legacy pending transfers migrate without upgrading the database or losing files', async ({ page, context }) => {
  await currentTransfers(context); await core(page)
  const result = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const q = indexedDB.open('keyframe-handoff', 1); q.onupgradeneeded = () => q.result.createObjectStore('bundles'); q.onsuccess = () => resolve(q.result) })
    await new Promise<void>((resolve, reject) => { const tx = db.transaction('bundles', 'readwrite'); tx.objectStore('bundles').put({ kind: 'image', from: 'pixelforge', name: 'Old tab', createdAt: Date.now() - 86400000, files: [{ path: 'old.png', type: 'image/png', data: new Blob(['old art']) }] }, 'next'); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) })
    const transfers = (window as any).KeyframeTransfers, before = await transfers.list(), href = await transfers.retry('legacy'), claimed = await transfers.take(['image'], 'legacy')
    const old = await new Promise(resolve => { const q = db.transaction('bundles').objectStore('bundles').get('next'); q.onsuccess = () => resolve(q.result) })
    db.close(); return { before, href, id: claimed.id, original: await claimed.files[0].data.text(), oldExists: !!old, version: 1 }
  })
  expect(result.before[0].id).toBe('legacy'); expect(result.href).toContain('transfer=legacy')
  expect(result.id).toMatch(/^t_/); expect(result.original).toBe('old art'); expect(result.oldExists).toBe(false)
})

test('interrupted imports become retryable without losing their files', async ({ page, context }) => {
  await currentTransfers(context); await core(page)
  const result = await page.evaluate(async () => {
    const api = (window as any).KeyframeTransfers, h = await api.put({ kind: 'pixelforge', from: 'studio', name: 'Interrupted', files: [{ path: 'sprite.png', data: new Blob(['pixels']), type: 'image/png' }] })
    await api.take(['pixelforge'], h.id)
    const db = await new Promise<IDBDatabase>(resolve => { const q = indexedDB.open('keyframe-handoff', 1); q.onsuccess = () => resolve(q.result) })
    await new Promise<void>(resolve => { const tx = db.transaction('bundles', 'readwrite'), store = tx.objectStore('bundles'), q = store.get(h.id); q.onsuccess = () => store.put({ ...q.result, updatedAt: Date.now() - 130000 }, h.id); tx.oncomplete = () => resolve() }); db.close()
    const stale = (await api.list())[0], href = await api.retry(h.id), retried = await api.take(['pixelforge'], h.id)
    return { stale, href, text: await retried.files[0].data.text() }
  })
  expect(result.stale.status).toBe('failed'); expect(result.stale.canRetry).toBe(true)
  expect(result.text).toBe('pixels'); expect(result.href).toContain('/pixelforge?transfer=')
})
