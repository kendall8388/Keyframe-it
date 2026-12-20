import {test,expect} from '@playwright/test'
import sharp from 'sharp'

test.beforeEach(async({page})=>{
  page.on('pageerror',err=>{throw err})
  await page.goto('/pixelforge?starter=sprout')
  await page.waitForFunction('window.pixelforge?.getState().frames===8')
  await page.evaluate('pixelforge.ready()')
})

test('variable delays survive sheet, GIF and Puppeteer',async({page})=>{
  const expected=[220,140,220,140,100,100,100,100]
  expect(await page.evaluate("pixelforge.exportFile('sheet',{download:false}).then(r=>Object.values(r.json.frames).map(f=>f.duration))")).toEqual(expected)
  const gif=await page.evaluate<string>("pixelforge.exportFile('gif',{download:false}).then(r=>r.dataUrl)")
  expect((await sharp(Buffer.from(gif.split(',')[1],'base64'),{animated:true}).metadata()).delay).toEqual(expected)
  await page.evaluate('pixelforge.sendToPuppeteer()')
  await page.waitForURL('**/sprite-puppeteer**')
  await page.waitForFunction('typeof FLIP!=="undefined" && FLIP.on && !FLIP.busy && ANIM.idle?.flip')
  expect(await page.evaluate('ANIM.idle.flip.durations')).toEqual(expected.slice(0,4))
})

test('duplicate, drag, change hold, save and reload',async({page})=>{
  await page.click('#tb-finish')
  await page.click('#pfGhost')
  await page.click('#pfDup')
  await expect(page.locator('#strip button')).toHaveCount(9)
  await page.fill('#pfHold','310')
  await page.fill('#pfX','2')
  await page.click('#pfApply')
  await page.waitForFunction('pixelforge.getState().delays[1]===310')
  await page.locator('#strip button').nth(1).dragTo(page.locator('#strip button').nth(2))
  await page.waitForFunction('pixelforge.getState().delays[2]===310')
  await page.evaluate('pixelforge.saveProject()')
  await page.reload()
  await page.waitForFunction('window.pixelforge?.getState().frames===9')
  expect(await page.evaluate('pixelforge.getState().delays[2]')).toEqual(310)
})

test('compare, swap, recolour and export tiles',async({page})=>{
  await page.click('#pfCompare')
  await expect(page.locator('#pfChoices button')).toHaveCount(10)
  await page.locator('#pfChoices button').first().click()
  await page.locator('#tabs button').nth(2).click()
  await page.click('#pfSwap')
  await page.locator('#pfChoices button').nth(1).click()
  await page.click('#pfReplace')
  await page.evaluate('pixelforge.ready()')
  expect(await page.evaluate('pixelforge.getPalette()')).toContain('#ec597d')
  await page.click('#tb-file')
  await page.click('#pfTiles')
  await page.selectOption('#pfTileSize','16')
  await expect(page.locator('#pfTerrain')).toHaveAttribute('width','64')
  const dl=page.waitForEvent('download')
  await page.click('#pfGetTerrain')
  expect((await dl).suggestedFilename()).toBe('terrain.zip')
})

test('detect grid and name rows',async({page})=>{
  const cells=Array.from({length:7},(_,i)=>'<rect x="'+(7+18*(i%4))+'" y="'+(5+18*Math.floor(i/4))+'" width="7" height="10"/>')
  const buffer=await sharp(Buffer.from('<svg width="74" height="38" xmlns="http://www.w3.org/2000/svg">'+cells.join('')+'</svg>')).png().toBuffer()
  await page.locator('#fileIn').setInputFiles({name:'grid.png',mimeType:'image/png',buffer})
  await expect(page.locator('#slCols')).toHaveValue('4')
  await expect(page.locator('#pfGap')).toHaveValue('2')
  await expect(page.locator('#pfCells')).toContainText('Blank cells 8')
  await page.fill('#pfNames','idle, walk')
  await page.click('#slOk')
  await page.waitForFunction('pixelforge.getState().frames===7')
  expect(await page.evaluate('pixelforge.getState().tags[1].name')).toBe('walk')
})
