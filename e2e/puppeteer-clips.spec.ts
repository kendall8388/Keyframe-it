import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'
import { readFile } from 'node:fs/promises'

async function open(page: Page) {
  await page.goto('/sprite-puppeteer')
  await page.waitForFunction('APP.S && FLIP.on && !FLIP.busy && typeof syncSheetTools === "function"')
}
async function image() {
  const colors = ['#e04040', '#40b050', '#4060e0', '#e0c040', '#9040c0', '#40c0c0', '#e08040', '#e0e0e0']
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="74" height="54">${colors.map((color, i) => `<g fill="${color}" transform="translate(${2 + i % 4 * 18},${2 + Math.floor(i / 4) * 26})"><rect x="5" y="2" width="6" height="6"/><rect x="3" y="9" width="10" height="13"/></g>`).join('')}</svg>`)).png().toBuffer()
}
async function gridImport(page: Page) {
  await page.locator('#fGridSheet').setInputFiles({ name: 'grid-hero.png', mimeType: 'image/png', buffer: await image() })
  await expect(page.locator('#dlgGridImport')).toBeVisible()
  await page.locator('#gridRows').fill('2'); await page.locator('#gridMargin').fill('2'); await page.locator('#gridGap').fill('2')
  await expect(page.locator('#gridNote')).toContainText('16×24 cells')
  await page.locator('#bGridRows').click()
  await page.locator('#bGridCreate').click()
  await page.waitForFunction('FLIP.name === "grid-hero" && !FLIP.busy')
}
function unzip(input: string | Buffer) {
  const zip = typeof input === 'string' ? Buffer.from(input.split(',')[1], 'base64') : input, files = new Map<string, Buffer>()
  let offset = 0
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18), n = zip.readUInt16LE(offset + 26), extra = zip.readUInt16LE(offset + 28)
    const name = zip.subarray(offset + 30, offset + 30 + n).toString(), start = offset + 30 + n + extra
    files.set(name, zip.subarray(start, start + size)); offset = start + size
  }
  return files
}
async function timedImport(page: Page) {
  const png = (await image()).toString('base64'), duration = [40, 120, 280, 60]
  await page.evaluate(async ({ png, duration }) => {
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
    const json = { frames: duration.map((ms, i) => ({ filename: `idle_${i}.png`, frame: { x: 2 + i * 18, y: 2, w: 16, h: 24 }, duration: ms })), meta: { image: 'sheet.png', frameTags: [{ name: 'idle_E', from: 0, to: 3, direction: 'pingpong' }] } }
    await (window as any).loadSheetFiles([new File([bytes], 'sheet.png', { type: 'image/png' }), new File([JSON.stringify(json)], 'sheet.json', { type: 'application/json' })])
  }, { png, duration })
  await page.waitForFunction('FLIP.on && !FLIP.busy && studio.ctl.anim.flip.frames === 6')
}

test('PNG grid importer validates before replacement, and clip edits preserve artwork across reload', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  await open(page)
  await page.locator('#fGridSheet').setInputFiles({ name: 'grid-hero.png', mimeType: 'image/png', buffer: await image() })
  await page.locator('#gridRows').fill('3'); await page.locator('#gridMargin').fill('2'); await page.locator('#gridGap').fill('2')
  await expect(page.locator('#bGridCreate')).toBeDisabled()
  expect(await page.evaluate('FLIP.name')).toBe('orc')
  await page.locator('#gridRows').fill('2'); await page.locator('#bGridRows').click()
  await page.locator('#gridClips .grid-clip-row').nth(1).locator('select').selectOption('S')
  await page.screenshot({ path: 'test-results/puppeteer-grid-import-desktop.png' })
  await page.locator('#bGridCreate').click()
  await page.waitForFunction('FLIP.name === "grid-hero" && !FLIP.busy')
  expect(await page.evaluate('ANIMS.map(a=>a.id).sort()')).toEqual(['idle', 'walk'])
  const art = await page.evaluate('projectRecord().images[0]')
  expect(Buffer.from(art.split(',')[1], 'base64')).toEqual(await image())
  await page.locator('#clipStart').fill('2'); await page.locator('#clipEnd').fill('4'); await page.locator('#clipOrder').selectOption('reverse'); await page.locator('#bClipApply').click()
  await page.locator('#clipHold').fill('350'); await page.locator('#bClipHold').click()
  expect(await page.evaluate('studio.ctl.anim.flip.sequence')).toEqual([3, 2, 1])
  expect(await page.evaluate('studio.ctl.anim.flip.durations[0]')).toBe(350)
  await page.screenshot({ path: 'test-results/puppeteer-clips-desktop.png' })
  const result = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'sheet', moves: 'current' }))
  const json = JSON.parse([...unzip(result.artifact.dataUrl)].find(([name]) => name.endsWith('.json'))![1].toString())
  expect(json.frames.map((f: any) => Math.round(f.duration))).toEqual([350, 83, 83])
  await page.evaluate(() => (window as any).spritePuppeteer.saveProject())
  await page.reload(); await page.waitForFunction('FLIP.name === "grid-hero" && !FLIP.busy && !PROJ.busy')
  expect(await page.evaluate('studio.ctl.anim.flip.sequence')).toEqual([3, 2, 1])
  expect(await page.evaluate('projectRecord().images[0]')).toBe(art)
  await page.locator('#itabs [data-t="clips"]').click(); await page.locator('#bClipReset').click()
  expect(await page.evaluate('studio.ctl.anim.flip.sequence')).toEqual([0, 1, 2, 3])
  expect(await page.evaluate('studio.ctl.anim.flip.durations.map(Math.round)')).toEqual([83, 83, 83, 83])
  expect(errors).toEqual([])
})

test('Aseprite holds and ping-pong order survive sheet, GIF, Godot, Unity and GameMaker exports', async ({ page }) => {
  await open(page); await timedImport(page)
  expect(await page.evaluate('studio.ctl.anim.flip.sequence')).toEqual([0, 1, 2, 3, 2, 1])
  expect(await page.evaluate('studio.ctl.anim.flip.durations')).toEqual([40, 120, 280, 60, 280, 120])
  expect(await page.evaluate('flipIndex(studio.ctl.anim,.15)')).toBe(1)
  expect(await page.evaluate('flipIndex(studio.ctl.anim,.17)')).toBe(2)
  for (const format of ['sheet', 'godot', 'unity', 'gm', 'gif']) {
    const result = await page.evaluate(format => (window as any).spritePuppeteer.exportFile({ format, moves: 'current' }), format)
    if (format === 'gif') {
      const gif = await sharp(Buffer.from(result.artifact.dataUrl.split(',')[1], 'base64'), { animated: true }).metadata()
      expect(gif.delay).toEqual([40, 120, 280, 60, 280, 120]); continue
    }
    const files = unzip(result.artifact.dataUrl)
    if (format === 'sheet') {
      const json = JSON.parse([...files].find(([name]) => name.endsWith('.json'))![1].toString())
      expect(json.frames.map((f: any) => f.duration)).toEqual([40, 120, 280, 60, 280, 120])
      const png = await sharp([...files].find(([name]) => name.endsWith('.png'))![1]).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const pixel = (f: any) => { const offset = ((f.frame.y + 3) * png.info.width + f.frame.x + 4) * 4; return [...png.data.subarray(offset, offset + 3)] }
      expect(pixel(json.frames[0])).toEqual([224, 64, 64]); expect(pixel(json.frames[1])).toEqual([64, 176, 80]); expect(pixel(json.frames[1])).toEqual(pixel(json.frames[5]))
    }
    if (format === 'godot') expect([...files].find(([name]) => name.endsWith('_frames.tres'))![1].toString()).toContain('"duration": 1.8667')
    if (format === 'unity') expect([...files].find(([name]) => name.endsWith('.anim'))![1].toString()).toContain('- time: 0.44')
    if (format === 'gm') {
      const data = JSON.parse([...files].find(([name]) => name.endsWith('_data.json'))![1].toString())
      expect(data.animations.idle.frames.map((f: any) => f.durationMs)).toEqual([40, 120, 280, 60, 280, 120])
      expect([...files].find(([name]) => name.endsWith('.gml'))![1].toString()).toContain('_advance(inst, elapsed_ms)')
    }
  }
})

test('frame-range hitboxes and events persist, draw on stage, and appear in engine data', async ({ page }) => {
  await open(page); await timedImport(page)
  await page.locator('#itabs [data-t="boxes"]').click()
  await page.locator('#boxFrom').fill('2'); await page.locator('#boxTo').fill('3')
  await page.locator('#boxX').fill('-4'); await page.locator('#boxY').fill('-15'); await page.locator('#boxW').fill('8'); await page.locator('#boxH').fill('15'); await page.locator('#bBoxApply').click()
  await page.locator('#boxFrom').fill('2'); await page.locator('#boxTo').fill('3'); await page.locator('#bEventAdd').click()
  const result = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'sheet', moves: 'current' }))
  const json = JSON.parse([...unzip(result.artifact.dataUrl)].find(([name]) => name.endsWith('.json'))![1].toString())
  expect(json.frames[1].hurtbox).toEqual({ x: -4, y: -15, w: 8, h: 15 })
  expect(json.frames[2].hurtbox).toEqual(json.frames[1].hurtbox)
  expect(json.frames[1].events.some((e: any) => e.type === 'step')).toBe(true)
  expect(json.frames[0].events.some((e: any) => e.type === 'step')).toBe(false)
  await page.locator('#boxKind').selectOption('hit'); await page.locator('#bDrawBox').click()
  const area = await page.locator('#view').boundingBox()
  await page.mouse.move(area!.x + area!.width * .4, area!.y + area!.height * .4); await page.mouse.down()
  await page.mouse.move(area!.x + area!.width * .55, area!.y + area!.height * .6, { steps: 4 }); await page.mouse.up()
  expect(await page.evaluate('Object.values(APP.frameEdits).some(e=>e.hit?.length)')).toBe(true)
  await page.evaluate(() => (window as any).spritePuppeteer.saveProject())
  await page.reload(); await page.waitForFunction('FLIP.on && !PROJ.busy && APP.frameEdits && Object.keys(APP.frameEdits).length')
  const godot = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'godot', moves: 'current' }))
  const data = [...unzip(godot.artifact.dataUrl)].find(([name]) => name.endsWith('_data.gd'))![1].toString()
  expect(data).toContain('"type": "step"'); expect(data).toContain('"x": -4')
})

test('selected-animation preview matches the downloaded sheet and guides stay out of exported pixels', async ({ page }) => {
  const errors: string[] = []; page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()) });
  await page.setViewportSize({ width: 390, height: 844 }); await open(page); await gridImport(page)
  await expect.poll(async () => page.evaluate('(()=>{const a=vctx.getImageData(0,0,view.width,view.height).data;return Array.from(a).some((v,i)=>i%4===0 && v>100)})()')).toBe(true)
  expect(errors).toEqual([])
  await page.locator('#itabs [data-t="export"]').click(); await page.locator('#segWhich [data-v="selected"]').click()
  await page.locator('#bSelectNoMoves').click()
  await expect(page.locator('#exportEstimate')).toContainText('0 animations')
  await page.locator('#exportChoices input[value="walk"]').check()
  await page.evaluate('window.__exports = 0;document.addEventListener("puppeteer:usage",e=>{if(e.detail.name==="puppeteer_export_complete")window.__exports++})')
  await page.locator('#bPreviewSheet').click(); await expect(page.locator('#dlgSheetPreview')).toBeVisible()
  await expect(page.locator('#previewInfo')).toContainText('4 frames')
  expect(await page.evaluate('window.__exports')).toBe(0)
  expect(await page.evaluate('document.documentElement.scrollWidth<=innerWidth')).toBe(true)
  const packed = await page.evaluate('window.__previewRef=SHEET_PREVIEW.r;Array.from(SHEET_PREVIEW.r.png)')
  await page.screenshot({ path: 'test-results/puppeteer-sheet-preview-mobile.png', fullPage: true })
  const download = page.waitForEvent('download'); await page.locator('#bPreviewDownload').click()
  const files = unzip(await readFile((await (await download).path())!)), json = JSON.parse([...files].find(([name]) => name.endsWith('.json'))![1].toString())
  expect(json.meta.frameTags.map((t: any) => t.name)).toEqual(['walk'])
  expect([...files].find(([name]) => name.endsWith('.png'))![1]).toEqual(Buffer.from(packed))
  expect(await page.evaluate('SHEET_PREVIEW.r === window.__previewRef')).toBe(true)
})

test('projectile release can move to an exact frame and stays active in Play', async ({ page }) => {
  const errors: string[] = []; page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()) })
  await open(page)
  await page.evaluate(() => (window as any).spritePuppeteer.setView({ set: 'side', dir: 'E' }))
  await page.evaluate(() => (window as any).spritePuppeteer.playMove('axe_throw', { play: false }))
  await page.locator('#itabs [data-t="boxes"]').click()
  await page.locator('#boxFrom').fill('3'); await page.locator('#boxTo').fill('3')
  await page.locator('#frameEventType').selectOption('throw'); await page.locator('#bEventAdd').click()
  expect(await page.evaluate('studio.ctl.anim.events.filter(e=>e.type==="throw").map(e=>e.f)')).toEqual([2])
  expect(await page.evaluate('studio.ctl.anim.flip.proj.rel')).toBe(2)
  const result = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'sheet', moves: 'current' }))
  const json = JSON.parse([...unzip(result.artifact.dataUrl)].find(([name]) => name.endsWith('.json'))![1].toString())
  expect(json.frames.flatMap((f: any, i: number) => f.events.filter((e: any) => e.type === 'throw').map(() => i))).toEqual([2])
  await page.evaluate(() => (window as any).spritePuppeteer.trigger('axe_throw'))
  await expect.poll(() => page.evaluate('!!play.ctl.lastFlip?.proj')).toBe(true)
  expect(errors).toEqual([])
})

test('rigged box overrides mirror into directional exports and retain events after reload', async ({ page }) => {
  await open(page)
  await page.evaluate(() => (window as any).spritePuppeteer.loadSample('golem'))
  await page.evaluate(() => (window as any).spritePuppeteer.setSettings({ fps: 8, speed: 2 }))
  await page.evaluate(() => (window as any).spritePuppeteer.playMove('idle', { play: false }))
  await page.locator('#itabs [data-t="boxes"]').click()
  await page.locator('#boxX').fill('3'); await page.locator('#boxY').fill('-15'); await page.locator('#boxW').fill('7'); await page.locator('#boxH').fill('15'); await page.locator('#bBoxApply').click()
  await page.locator('#bEventAdd').click()
  const result = await page.evaluate(() => (window as any).spritePuppeteer.exportFile({ format: 'sheet', moves: 'current', dirs: '4' }))
  const files = unzip(result.artifact.dataUrl), pages = [...files].filter(([name]) => name.endsWith('.json')).map(([, data]) => JSON.parse(data.toString()))
  const frames = pages.flatMap(p => p.frames), right = frames.find((f: any) => f.filename === 'idle_right 0.png'), left = frames.find((f: any) => f.filename === 'idle_left 0.png')
  expect(right.hurtbox).toEqual({ x: 3, y: -15, w: 7, h: 15 }); expect(left.hurtbox).toEqual({ x: -10, y: -15, w: 7, h: 15 })
  expect(right.events.some((e: any) => e.type === 'step')).toBe(true)
  await page.evaluate(() => (window as any).spritePuppeteer.saveProject()); await page.reload()
  await page.waitForFunction('APP.S && !FLIP.on && !PROJ.busy && Object.keys(APP.frameEdits || {}).length')
  expect(await page.evaluate('ANIM.idle.events.some(e=>e.type==="step" && e.manual)')).toBe(true)
})
