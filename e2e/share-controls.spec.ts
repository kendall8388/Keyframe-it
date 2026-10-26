import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const managementToken = 'ab'.repeat(32)
const id = createHash('sha256').update(managementToken).digest('hex').slice(0,32)
const backup = JSON.stringify({ app:'Keyframe.it Studio private share keys', version:1, shares:[{ id, title:'My <finished> loop', createdAt:Date.UTC(2026,9,25), status:'published', managementToken }] })

test('private share keys restore, unpublishing needs confirmation and secrets stay out of public links',async({page})=>{
  let deletes=0
  await page.route('**/api/share?*',async route=>{
    expect(route.request().url()).not.toContain(managementToken)
    if(route.request().method()==='DELETE'){
      deletes++;expect(route.request().postDataJSON()).toEqual({managementToken})
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,id,status:'unpublished'})})
    }else await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({token:'valid_test_token'})})
  })
  await page.goto('/shares')
  await expect(page.locator('#managed-shares')).toContainText('Your next creation could go here')
  await page.locator('#share-keys-file').setInputFiles({name:'keyframe-private-share-keys.json',mimeType:'application/json',buffer:Buffer.from(backup)})
  await expect(page.locator('#managed-shares')).toContainText('My <finished> loop')
  const href=await page.getByRole('link',{name:'Open preview'}).getAttribute('href')
  expect(href).toBe(`https://www.keyframe.it.com/s/${id}`)
  expect(await page.locator('body').innerText()).not.toContain(managementToken)
  await page.getByRole('button',{name:'Unpublish…',exact:true}).click()
  await page.getByRole('button',{name:'Keep it published'}).click();expect(deletes).toBe(0)
  await page.getByRole('button',{name:'Unpublish…',exact:true}).click()
  await page.getByRole('button',{name:'Unpublish this link',exact:true}).click()
  await expect(page.locator('#managed-shares-status')).toContainText('Unpublished.')
  expect(deletes).toBe(1)
  await expect(page.locator('#managed-shares .eyebrow')).toHaveText('Unpublished')
  await expect(page.getByRole('link',{name:'Open preview'})).toHaveCount(0)
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Back up private share keys'}).click()
  const file=await download;expect(file.suggestedFilename()).toBe('keyframe-private-share-keys.json')
  const saved=JSON.parse(await readFile((await file.path())!,'utf8'));expect(saved.shares[0].managementToken).toBe(managementToken)
  await page.reload();await expect(page.locator('#managed-shares .eyebrow')).toHaveText('Unpublished')
})

test('failed authorization keeps the saved record and the management page fits mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/share?*',route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:'This browser does not have the management key for that link.'})}))
  await page.goto('/shares')
  await page.locator('#share-keys-file').setInputFiles({name:'keys.json',mimeType:'application/json',buffer:Buffer.from(backup)})
  await page.getByRole('button',{name:'Unpublish…',exact:true}).click();await page.getByRole('button',{name:'Unpublish this link',exact:true}).click()
  await expect(page.locator('#managed-shares-status')).toContainText('does not have the management key')
  await expect(page.locator('#managed-shares .eyebrow')).toHaveText('Published preview')
  expect(await page.evaluate('document.documentElement.scrollWidth<=innerWidth')).toBe(true)
  await page.screenshot({path:'test-results/share-manager-mobile.png',fullPage:true})
})
