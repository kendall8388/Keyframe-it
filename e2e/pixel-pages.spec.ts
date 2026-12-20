import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import sharp from 'sharp'

for(const [path,source,extension] of [
  ['image-to-pixel-art','pixelforge-noir-before.webp','png'],
  ['gif-to-pixel-art','sprout/sprout-gameboy.gif','gif'],
  ['sprite-sheet-maker','sprout/sprout-pico8.gif','zip']
]){
  test(path+' creates a local download on mobile',async({page})=>{
    page.on('pageerror',err=>{throw err})
    await page.setViewportSize({width:375,height:800})
    await page.goto('/'+path+'.html')
    await page.locator('#convert input').setInputFiles('dist/'+source)
    await page.click('#convert button')
    await expect(page.locator('#convert output')).toContainText('frame')
    await expect(page.locator('#convert a')).toBeVisible()
    const dl=page.waitForEvent('download')
    await page.click('#convert a')
    const result=readFileSync(await (await dl).path())
    if(extension==='zip') expect(result.includes(Buffer.from('sprite.json'))).toBe(true)
    else {
      const data=await sharp(result,{animated:true}).metadata()
      expect(data.width).toBe(48)
      if(extension==='gif') expect(data.delay).toEqual([220,140,220,140,100,100,100,100])
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })
}

test('gallery remix uses the same palette and dimensions as the download',async({page})=>{
  await page.goto('/gallery/sprout-gameboy.html')
  await page.getByRole('link',{name:/Remix in Studio/}).click()
  await page.waitForFunction('window.pixelforge?.getState().frames===8')
  await page.evaluate('pixelforge.ready()')
  expect(await page.evaluate('pixelforge.getState().look')).toBe('gameboy')
  expect(await page.evaluate('pixelforge.getPalette()')).toEqual(readFileSync('dist/sprout/sprout-gameboy.hex','utf8').trim().split('\n').map(c=>'#'+c))
})
