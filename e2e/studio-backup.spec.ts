import { expect, test, type Page, type BrowserContext } from '@playwright/test'
import { readFileSync } from 'node:fs'

async function prepare(page: Page, context: BrowserContext) {
  for (const name of ['studio-data.js', 'studio-backup.js']) await context.route(`**/${name}`, route => route.fulfill({ contentType: 'application/javascript', body: readFileSync(`public/${name}`, 'utf8') }))
  await page.goto('/crew')
  await page.evaluate(async () => {
    const configs = [
      ['spine-studio', ['projects']], ['sprite-puppeteer', ['projects', 'list']], ['meshforge-web', ['jobs', 'files', 'clips', 'concepts']],
      ['pixelforge-projects', ['projects']], ['keyframe-studio', ['assets']],
    ] as const
    const binary = new Uint8Array([5, 6, 7, 8])
    const rows: Record<string, Record<string, Array<[string, any]>>> = {
      'spine-studio': { projects: [['kf-original', { id: 'kf-original', name: 'Original rig', updatedAt: 100, doc: { name: 'Original rig', bones: [{ id: 'root', setup: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } }], slots: [], images: [], animations: [{ id: 'idle', name: 'Idle', duration: 1, tracks: {} }], extra: { bytes: new Uint8Array([9, 8, 7]).subarray(1), vectors: new Float32Array([1.25, -2.5]), palette: new Uint8ClampedArray([0, 128, 255]), buffer: binary.buffer, view: new DataView(binary.buffer, 1, 2), map: new Map([['palette', new Uint16Array([5, 500])]]), set: new Set(['walk', 'idle']), date: new Date('2026-01-02T03:04:05.000Z'), empty: undefined } } }]] },
      'sprite-puppeteer': {
        projects: [['pp-original', { id: 'pp-original', name: 'Original puppet', updated: 200, kind: 'project', body: 'humanoid', views: { side: { images: [], names: ['hero.png'], rig: { joints: { root: [2, 3] }, paints: new Uint8Array([1, 2]) } } }, frameEdits: { idle: { hit: [[1, -10, 7, 8]], events: [{ type: 'step' }] } } }]],
        list: [['pp-original', { id: 'pp-original', name: 'Original puppet', updated: 200, thumb: '', views: 1, body: 'humanoid' }]],
      },
      'meshforge-web': {
        jobs: [
          ['aaa111aaa111', { id: 'aaa111aaa111', name: 'Original model', status: 'done', created_at: 100, finished_at: 101, files: { glb: 'model.glb', thumbnail: 'thumbnail.webp' } }],
          ['bbb222bbb222', { id: 'bbb222bbb222', name: 'Unfinished model', status: 'generating', created_at: 102, source_job: 'aaa111aaa111', files: {}, resume: { waiting: true }, fal: { status_url: 'https://example.invalid/already-submitted' } }],
        ],
        files: [['aaa111aaa111/model.glb', new Blob([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], { type: 'model/gltf-binary' })], ['aaa111aaa111/thumbnail.webp', new Blob(['thumbnail'], { type: 'image/webp' })]],
        clips: [['ccc333ccc333', { id: 'ccc333ccc333', name: 'Walk', duration: 1, bones: ['hips'], tracks: [{ name: 'hips.position', times: new Float32Array([0, .5, 1]), values: new Float32Array([0, 1, 0, 0, 2, 0, 0, 1, 0]) }] }]],
        concepts: [['concept-100000-0.webp', { file: 'concept-100000-0.webp', prompt: 'Original concept', created_at: 100, blob: new Blob(['concept art'], { type: 'image/webp' }) }]],
      },
      'pixelforge-projects': { projects: [['px-original', { id: 'px-original', name: 'Original pixel project', updatedAt: 300, doc: { name: 'Original pixel project', kind: 'animation', frames: [{ w: 2, h: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]) }], tags: [{ name: 'idle', from: 0, to: 0 }] }, settings: { size: { width: 64 } }, editStore: [new Map([['result-key', new Int32Array([-1, 17])]])], editVer: [1], look: 'gameboy', thumbnail: '' }]] },
      'keyframe-studio': { assets: [['asset-original', { id: 'asset-original', name: 'Original asset.png', type: 'image/png', size: 11, createdAt: 400, blob: new Blob(['asset bytes'], { type: 'image/png' }) }]] },
    }
    for (const [name, stores] of configs) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const q = indexedDB.open(name, 1); q.onupgradeneeded = () => { for (const store of stores) q.result.createObjectStore(store, store === 'files' ? undefined : { keyPath: store === 'concepts' ? 'file' : 'id' }) }; q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error) })
      await new Promise<void>((resolve, reject) => { const tx = db.transaction([...stores], 'readwrite'); for (const [store, entries] of Object.entries(rows[name])) for (const [key, value] of entries) { const objectStore = tx.objectStore(store); objectStore.keyPath ? objectStore.put(value) : objectStore.put(value, key) } tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }); db.close()
    }
    ;(window as any).__studioBackupModules = { data: await import('/studio-data.js'), backup: await import('/studio-backup.js') }
  })
}

test('all five native libraries restore as independent copies with their binary data and references intact', async ({ page, context }) => {
  await prepare(page, context)
  const result = await page.evaluate(async () => {
    const { data, backup } = (window as any).__studioBackupModules, blob = await backup.createStudioBackup()
    const original = (await data.readStore('keyframe', 'projects'))[0]; original.value.name = 'Changed after backup'
    await data.writeRows('keyframe', { projects: [original] })
    const restored = await backup.restoreStudioBackup(blob), libraries = {}
    for (const [tool, lib] of Object.entries(data.LIBRARIES) as any) {
      const stores = {}; for (const store of lib.stores) stores[store] = await data.readStore(tool, store); libraries[tool] = stores
    }
    const kf = libraries['keyframe'].projects, kfCopy = kf.find(row => row.key !== 'kf-original'), extra = kfCopy.value.doc.extra
    const pp = libraries['puppeteer'], ppCopy = pp.projects.find(row => row.key !== 'pp-original')
    const mf = libraries['meshforge'], originalIds = ['aaa111aaa111', 'bbb222bbb222'], copiedJobs = mf.jobs.filter(row => !originalIds.includes(row.key)), done = copiedJobs.find(row => row.value.status === 'done'), failed = copiedJobs.find(row => row.value.status === 'failed')
    const copiedFile = mf.files.find(row => row.key === done.key + '/model.glb'), concept = mf.concepts.find(row => row.key !== 'concept-100000-0.webp'), clip = mf.clips.find(row => row.key !== 'ccc333ccc333')
    const px = libraries['pixelforge'].projects.find(row => row.key !== 'px-original'), asset = libraries['studio'].assets.find(row => row.key !== 'asset-original')
    const types = { bytes: extra.bytes instanceof Uint8Array, vectors: extra.vectors instanceof Float32Array, palette: extra.palette instanceof Uint8ClampedArray, buffer: extra.buffer instanceof ArrayBuffer, view: extra.view instanceof DataView, map: extra.map instanceof Map, set: extra.set instanceof Set, date: extra.date instanceof Date, undefined: Object.hasOwn(extra, 'empty') && extra.empty === undefined }
    const snapshot = {
      restored, counts: { kf: kf.length, pp: pp.projects.length, ppList: pp.list.length, jobs: mf.jobs.length, files: mf.files.length, clips: mf.clips.length, concepts: mf.concepts.length, px: libraries['pixelforge'].projects.length, assets: libraries['studio'].assets.length },
      originalName: kf.find(row => row.key === 'kf-original').value.name, copiedName: kfCopy.value.name, copiedIds: [kfCopy.key, ppCopy.key, done.key, px.key, asset.key], types,
      extra: { bytes: [...extra.bytes], vectors: [...extra.vectors], palette: [...extra.palette], buffer: [...new Uint8Array(extra.buffer)], view: extra.view.getUint16(0, false), map: [...extra.map.get('palette')], set: [...extra.set], date: extra.date.toISOString() },
      puppet: { linkedList: pp.list.some(row => row.key === ppCopy.key && row.value.id === ppCopy.key), boxes: ppCopy.value.frameEdits.idle.hit },
      model: { parent: failed.value.source_job, parentId: done.key, failed: failed.value.status, resume: failed.value.resume, originalRunning: mf.jobs.find(row => row.key === 'bbb222bbb222').value.status, bytes: [...new Uint8Array(await copiedFile.value.arrayBuffer())], mime: copiedFile.value.type, clipTimes: [...clip.value.tracks[0].times], clipTyped: clip.value.tracks[0].times instanceof Float32Array, conceptKey: concept.key, conceptFile: concept.value.file, conceptType: concept.value.blob.type, conceptText: await concept.value.blob.text() },
      pixel: { rgba: [...px.value.doc.frames[0].data], typed: px.value.doc.frames[0].data instanceof Uint8ClampedArray, editMap: px.value.editStore[0] instanceof Map, editPixels: [...px.value.editStore[0].get('result-key')] },
      asset: { text: await asset.value.blob.text(), type: asset.value.blob.type, name: asset.value.name },
    }
    // Also prove an archive restores into a completely empty browser's native databases.
    for (const lib of Object.values(data.LIBRARIES) as any) await new Promise<void>((resolve, reject) => { const q = indexedDB.deleteDatabase(lib.db); q.onsuccess = () => resolve(); q.onerror = () => reject(q.error) })
    const emptyRestore = await backup.restoreStudioBackup(blob), afterEmpty = await data.listStudioProjects()
    return { ...snapshot, emptyRestore, emptyProjects: afterEmpty.projects.length }
  })
  expect(result.restored.sort()).toEqual(['keyframe', 'meshforge', 'pixelforge', 'puppeteer', 'studio'])
  expect(result.counts).toEqual({ kf: 2, pp: 2, ppList: 2, jobs: 4, files: 4, clips: 2, concepts: 2, px: 2, assets: 2 })
  expect(result.originalName).toBe('Changed after backup'); expect(result.copiedName).toBe('Original rig · restored')
  expect(new Set(result.copiedIds).size).toBe(5)
  expect(Object.values(result.types).every(Boolean)).toBe(true)
  expect(result.extra).toEqual({ bytes: [8, 7], vectors: [1.25, -2.5], palette: [0, 128, 255], buffer: [5, 6, 7, 8], view: 0x0607, map: [5, 500], set: ['walk', 'idle'], date: '2026-01-02T03:04:05.000Z' })
  expect(result.puppet).toEqual({ linkedList: true, boxes: [[1, -10, 7, 8]] })
  expect(result.model.parent).toBe(result.model.parentId); expect(result.model.failed).toBe('failed'); expect(result.model.resume).toBeUndefined(); expect(result.model.originalRunning).toBe('generating')
  expect(result.model.bytes).toEqual([0x67, 0x6c, 0x54, 0x46]); expect(result.model.mime).toBe('model/gltf-binary'); expect(result.model.clipTyped).toBe(true); expect(result.model.clipTimes).toEqual([0, .5, 1])
  expect(result.model.conceptKey).toBe(result.model.conceptFile); expect(result.model.conceptKey).toMatch(/\.webp$/); expect(result.model.conceptType).toBe('image/webp'); expect(result.model.conceptText).toBe('concept art')
  expect(result.pixel).toEqual({ rgba: [255, 0, 0, 255, 0, 255, 0, 255], typed: true, editMap: true, editPixels: [-1, 17] })
  expect(result.asset).toEqual({ text: 'asset bytes', type: 'image/png', name: 'Original asset · restored.png' })
  expect(result.emptyRestore).toHaveLength(5); expect(result.emptyProjects).toBe(5)
})

test('damaged or truncated backup ZIPs are rejected before any library is changed', async ({ page, context }) => {
  await prepare(page, context)
  const result = await page.evaluate(async () => {
    const { data, backup } = (window as any).__studioBackupModules, blob = await backup.createStudioBackup(), original = new Uint8Array(await blob.arrayBuffer()), end = new DataView(original.buffer, original.length - 22), central = end.getUint32(16, true)
    const badPayload = original.slice(), payload = new DataView(badPayload.buffer); const start = 30 + payload.getUint16(26, true) + payload.getUint16(28, true); badPayload[start] ^= 1
    const badDirectory = original.slice(); badDirectory[central + 16] ^= 1
    const badCount = original.slice(); new DataView(badCount.buffer).setUint16(badCount.length - 22 + 10, end.getUint16(10, true) + 1, true)
    const variants = [new Blob([badPayload]), blob.slice(0, blob.size - 22), blob.slice(0, central), new Blob([badDirectory]), new Blob([badCount])]
    const results = []
    for (const variant of variants) { try { await backup.restoreStudioBackup(variant); results.push({ rejected: false }) } catch (error) { results.push({ rejected: true, message: error.message }) } }
    const wrongManifest = await backup.storedZip([{ name: 'manifest.json', blob: new Blob([JSON.stringify({ app: 'Other app', version: 1, records: [] })]) }])
    try { await backup.restoreStudioBackup(wrongManifest); results.push({ rejected: false }) } catch (error) { results.push({ rejected: true, message: error.message }) }
    const counts = {}; for (const [tool, lib] of Object.entries(data.LIBRARIES) as any) { const store = tool === 'meshforge' ? 'jobs' : tool === 'studio' ? 'assets' : 'projects'; counts[tool] = (await data.readStore(tool, store)).length }
    return { results, counts }
  })
  expect(result.results).toHaveLength(6); expect(result.results.every((r: any) => r.rejected && r.message)).toBe(true)
  expect(result.counts).toEqual({ keyframe: 1, puppeteer: 1, meshforge: 2, pixelforge: 1, studio: 1 })
})
