import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'

async function openTool(page: Page) {
  await page.goto('/sprite-puppeteer')
  await page.waitForFunction('typeof APP !== "undefined" && APP.S && FLIP.on && !FLIP.busy && typeof frameCharacter === "function"')
  await expect(page.locator('#bQuickImage')).toBeVisible()
}
async function ownSprite(page: Page) {
  const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="80"><g fill="#66bb99"><rect x="17" y="3" width="14" height="16"/><rect x="13" y="20" width="22" height="30"/><rect x="5" y="22" width="7" height="30"/><rect x="36" y="22" width="7" height="30"/><rect x="13" y="50" width="9" height="26"/><rect x="26" y="50" width="9" height="26"/></g></svg>')).png().toBuffer()
  await page.locator('#fImg').setInputFiles({ name: 'private-character-name.png', mimeType: 'image/png', buffer: png })
}
function zipFiles(dataUrl: string) {
  const zip = Buffer.from(dataUrl.split(',')[1], 'base64'), files = new Map<string, Buffer>()
  let offset = 0
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    expect(zip.readUInt16LE(offset + 8)).toBe(0)
    const size = zip.readUInt32LE(offset + 18), nameLength = zip.readUInt16LE(offset + 26), extra = zip.readUInt16LE(offset + 28)
    const name = zip.subarray(offset + 30, offset + 30 + nameLength).toString()
    const start = offset + 30 + nameLength + extra
    files.set(name, zip.subarray(start, start + size)); offset = start + size
  }
  return files
}

test('first-use controls, character framing, own-image saving and restore work', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await openTool(page)
  await expect(page.locator('#bQuickSheets')).toBeVisible()
  await expect(page.locator('#quickSample')).toBeVisible()
  await expect.poll(() => page.evaluate('ZOOM.z')).toBeGreaterThan(1)
  await page.locator('#bZoomFit').click()
  expect(await page.evaluate('ZOOM.z')).toBe(1)
  await page.locator('#bFrameCharacter').click()
  expect(await page.evaluate('ZOOM.z')).toBeGreaterThan(1)
  await ownSprite(page)
  await expect(page.locator('#tab-rig')).toBeVisible()
  await expect(page.locator('#saveStatus')).toHaveText('Saved in this browser', { timeout: 15000 })
  const id = await page.evaluate('PROJ.id')
  expect(id).toBeTruthy()
  await page.reload()
  await page.waitForFunction('APP.S && !PROJ.busy && PROJ.id')
  expect(await page.evaluate('PROJ.id')).toBe(id)
  await expect(page.locator('#saveStatus')).toHaveText('Saved in this browser')
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/puppeteer-workflow-desktop.png' })
})

test('failed storage stays visible and cannot silently replace the current character', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    ;(window as any).__blockWrites = true
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if ((window as any).__blockWrites) throw new DOMException('Storage quota reached', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await openTool(page)
  await ownSprite(page)
  await expect(page.locator('#saveStatus')).toContainText('Couldn’t save', { timeout: 15000 })
  const before = await page.evaluate('APP.baseName')
  await page.locator('#quickSample').selectOption('knight')
  await expect(page.locator('#dlgUnsaved')).toBeVisible()
  expect(await page.evaluate('APP.baseName')).toBe(before)
  const download = page.waitForEvent('download')
  await page.locator('#bUnsavedBackup').click()
  expect((await download).suggestedFilename()).toMatch(/\.puppet\.json$/)
  await expect(page.locator('#dlgUnsaved')).toBeVisible()
  await page.locator('#bUnsavedStay').click()
  expect(await page.evaluate('APP.baseName')).toBe(before)
  await page.evaluate('(window.__blockWrites = false)')
  await page.locator('#bRetrySave').click()
  await expect(page.locator('#saveStatus')).toHaveText('Saved in this browser')
})

test('HD fetches only requested camera files and backups retain the other camera sets', async ({ page }) => {
  const requested: string[] = []
  page.on('request', request => { if (/orc-hd-.*\.js/.test(request.url())) requested.push(new URL(request.url()).pathname.split('/').pop()!) })
  await openTool(page)
  await page.locator('#lookbar [data-look="hd"]').click()
  await page.waitForFunction('FLIP.style === "hd" && !FLIP.busy')
  expect(requested).toEqual(['orc-hd-iso8.js'])
  await page.locator('#itabs [data-t="sprite"]').click()
  await page.locator('#flipSets [data-set="side"]').click()
  await page.waitForFunction('FLIP.set === "side" && !FLIP.busy')
  expect(requested.sort()).toEqual(['orc-hd-iso8.js', 'orc-hd-side.js'])
  const record = await page.evaluate('(()=>{const p=projectRecord();return {sets:Object.values(p.flip.sets).map(s=>Object.keys(s.anims).length),images:p.images.length,looks:Array.from(new Set(Object.values(p.flip.sets).flatMap(s=>Object.values(s.anims).flatMap(a=>Object.keys(a.looks)))))}})()')
  expect(record.sets).toHaveLength(4)
  expect(record.sets.every((count: number) => count > 0)).toBe(true)
  expect(record.looks.sort()).toEqual(['hd', 'pixel'])
  await page.evaluate(() => (window as any).spritePuppeteer.saveProject())
  await page.reload()
  await page.waitForFunction('FLIP.on && FLIP.style === "hd" && FLIP.set === "side" && !FLIP.busy && !PROJ.busy')
  await page.evaluate(() => (window as any).spritePuppeteer.setLook('pixel'))
  await page.evaluate(() => (window as any).spritePuppeteer.setView({ set: 'topdown8', dir: 'N' }))
  expect(await page.evaluate('FLIP.style + "/" + FLIP.set + "/" + FLIP.dir')).toBe('pixel/topdown8/N')
  expect(requested.filter(name => name.includes('topdown'))).toEqual([])
})

test('engine packages and GIF retain real animation data and decode successfully', async ({ page }) => {
  await openTool(page)
  for (const format of ['sheet', 'godot', 'unity', 'gm', 'frames', 'gif']) {
    const result = await page.evaluate(async format => (window as any).spritePuppeteer.exportFile({ format, move: 'attack', moves: 'current' }), format)
    expect(result.ok).toBe(true)
    if (format === 'gif') {
      const metadata = await sharp(Buffer.from(result.artifact.dataUrl.split(',')[1], 'base64'), { animated: true }).metadata()
      expect(metadata.pages).toBeGreaterThan(1)
      expect(metadata.width).toBeGreaterThan(0)
      continue
    }
    const files = zipFiles(result.artifact.dataUrl)
    expect(files.size).toBeGreaterThan(1)
    if (format === 'godot') expect([...files.keys()].some(name => name.endsWith('.tscn'))).toBe(true)
    if (format === 'unity') expect([...files.keys()].some(name => name.endsWith('.anim'))).toBe(true)
    if (format === 'gm') expect([...files.keys()].some(name => name.endsWith('.gml'))).toBe(true)
    if (format === 'frames') expect([...files.keys()].filter(name => name.endsWith('.png')).length).toBeGreaterThan(1)
    if (format === 'sheet') {
      const json = JSON.parse([...files].find(([name]) => name.endsWith('.json'))![1].toString())
      const png = [...files].find(([name]) => name.endsWith('.png'))![1]
      const metadata = await sharp(png).metadata()
      expect(metadata.width).toBe(json.meta.size.w)
      expect(metadata.height).toBe(json.meta.size.h)
      expect(json.frames.some((frame: any) => frame.hitboxes.length > 0)).toBe(true)
      expect(json.frames.some((frame: any) => frame.events.length > 0)).toBe(true)
      expect(json.meta.pivot).toHaveProperty('x')
    }
  }
})

test('keyboard cancellation stops an export without a download or changes to the character', async ({ page }) => {
  await openTool(page)
  await page.locator('#itabs [data-t="export"]').click()
  await page.locator('#segWhich [data-v="all"]').click()
  const before = await page.evaluate('JSON.stringify({name:APP.baseName,style:FLIP.style,camera:FLIP.set,dir:FLIP.dir,which:SET.which,move:studio.ctl.anim.id})')
  let downloads = 0; page.on('download', () => downloads++)
  await page.locator('#bSheet').click()
  await expect(page.locator('#dlgExportProgress')).toBeVisible()
  await page.locator('#bCancelExport').press('Space')
  await expect(page.locator('#dlgExportProgress')).not.toBeVisible()
  await expect(page.locator('#expNote')).toContainText('Export cancelled')
  expect(await page.evaluate('JSON.stringify({name:APP.baseName,style:FLIP.style,camera:FLIP.set,dir:FLIP.dir,which:SET.which,move:studio.ctl.anim.id})')).toBe(before)
  expect(downloads).toBe(0)
})

test('concurrent agent exports cannot steal an artifact or trigger a download', async ({ page }) => {
  await openTool(page)
  let downloads = 0; page.on('download', () => downloads++)
  const result = await page.evaluate(async () => {
    const api = (window as any).spritePuppeteer
    const exports = await Promise.allSettled([api.exportFile({ format: 'sheet', move: 'idle' }), api.exportFile({ format: 'godot', move: 'idle' })])
    return exports.map(result => result.status === 'fulfilled' ? { status: result.status, name: result.value.artifact.name } : { status: result.status, message: result.reason.message })
  })
  expect(result[0].status).toBe('fulfilled')
  expect(result[0].name).toMatch(/sheet\.zip$/)
  expect(result[1].status).toBe('rejected')
  expect(result[1].message).toContain('export is running')
  expect(downloads).toBe(0)
  expect(await page.evaluate('EXPORT_JOB')).toBe(null)
})

test('rigged Spine export still includes bones, clips and a valid atlas image', async ({ page }) => {
  await openTool(page)
  await page.evaluate(() => (window as any).spritePuppeteer.loadSample('golem'))
  const result = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'spine', move: 'idle', moves: 'current' }))
  const files = zipFiles(result.artifact.dataUrl)
  const json = JSON.parse([...files].find(([name]) => name.endsWith('.json'))![1].toString())
  expect(json.skeleton.spine).toMatch(/^4\.1/)
  expect(json.bones.length).toBeGreaterThan(5)
  expect(json.animations.idle).toBeTruthy()
  expect([...files.keys()].some(name => name.endsWith('.atlas'))).toBe(true)
  const image = await sharp([...files].find(([name]) => name.endsWith('.png'))![1]).metadata()
  expect(image.width).toBeGreaterThan(0)
  expect(image.width).toBeLessThanOrEqual(4096)
})

test('a single animation splits across bounded pages and engine references follow the frame pages', async ({ page }) => {
  await openTool(page)
  const result = await page.evaluate(`(async()=>{const scale=SET.scale;try{SET.scale=1024;const A={id:'long',name:'Long',loop:false,events:[]},rgba=new Uint8ClampedArray(16).fill(255),s={A,tag:'long',W:2,H:2,px:1,ground:2,dur:80,face:1,frames:Array.from({length:5},()=>({rgba,events:[],boxes:{hurt:null,hit:[]}}))};const r=await packSheet([s],'bounded');const unity=await exportUnity(r,'bounded');return {sizes:r.pages.map(p=>[p.w,p.h]),cells:r.layout[0].cells,godot:godotFrames(r,'bounded'),unity:unity.filter(f=>f.name.endsWith('.png.meta')).map(f=>new TextDecoder().decode(f.data))}}finally{SET.scale=scale}})()`)
  expect(result.sizes.length).toBe(2)
  expect(result.sizes.every((size: number[]) => size.every(value => value <= 4096))).toBe(true)
  expect(result.cells[4][2]).toBe(1)
  expect(result.godot).toContain('ExtResource("2_sheet")')
  expect(result.unity[1]).toContain('long_4')
})

test('quick controls fit phones and usage events contain only allowed categories', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openTool(page)
  await expect(page.locator('#bQuickImage')).toBeVisible()
  expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true)
  const detail = await page.evaluate(`(()=>{let detail;document.addEventListener('puppeteer:usage',e=>detail=e.detail,{once:true});puppeteerEvent('export_complete',{format:'godot',kind:'private-character-name',sample:'private-file',name:'secret'});return detail})()`)
  expect(detail).toEqual({ name: 'puppeteer_export_complete', properties: { format: 'godot' } })
  await expect(page.locator('meta[name=puppeteer-events]')).toHaveAttribute('content', 'disabled')
  const toolbar = await page.locator('.stage-toolbar').boundingBox(), stage = await page.locator('#stage').boundingBox()
  expect(toolbar!.y + toolbar!.height).toBeLessThanOrEqual(stage!.y)
  await page.screenshot({ path: 'test-results/puppeteer-workflow-mobile.png', fullPage: true })
})
