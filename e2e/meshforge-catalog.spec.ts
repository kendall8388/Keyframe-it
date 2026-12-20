import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.setTimeout(180_000)
test.use({ viewport: { width: 1024, height: 760 }, launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

// Keep software WebGL responsive in CI. The full orc is covered in the starter test.
test.beforeEach(async ({ page }) => {
  await page.route('**/assets/examples/orc.glb', route => route.fulfill({
    path: 'meshforge-source/assets/sample.glb', contentType: 'model/gltf-binary',
  }))
})

test('MeshForge shows direct-only generators, live pricing, rigging and reference tools', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const calls: string[] = []
  await page.route(/^https:\/\/[^/]*fal\.(ai|run|media)\//, route => {
    calls.push(route.request().url())
    return route.abort()
  })
  await page.goto('/meshforge/')
  await expect(page.locator('.modelCard:visible')).toHaveCount(17, { timeout: 25000 })
  await expect(page.locator('.tierHead:visible')).toHaveCount(5)
  await page.click('#tabDirect')
  await expect(page.locator('.modelCard:visible')).toHaveCount(6)
  await expect(page.locator('#generateBtn')).toBeDisabled()
  await page.fill('#directPrompt', 'Armored forest ranger')
  await page.selectOption('.modelCard.sel [name=workflow]', 'animate')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$1.12')
  await page.selectOption('.modelCard.sel [name=finish]', '8k')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$1.32')
  await page.click('[data-key="hunyuan-36"] .mhead')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$2.00')
  await page.selectOption('.modelCard.sel [name=finish]', 'bare')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$0.80')
  await page.click('#tabImage')
  await page.click('[data-key="hunyuan-36"] .mhead')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$0.60')
  const art = { name: 'front.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }
  await page.setInputFiles('#fileInput', art)
  await page.locator('[data-view="left"]').click()
  await page.setInputFiles('#viewInput', art)
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$0.80')
  await page.getByText('☁ Rig / Animate', { exact: true }).click()
  await page.selectOption('#rigService', 'hyper')
  await page.selectOption('#boneTemplate', 'custom')
  await expect(page.locator('#rigAnatomy')).toBeVisible()
  await expect(page.locator('#clipList')).toBeHidden()
  await page.click('#modalCancel')
  await page.getByRole('button', { name: 'Motion', exact: true }).click()
  await expect(page.locator('#modalGo')).toBeDisabled()
  await page.click('#modalCancel')
  await page.getByText('🎨 Retexture', { exact: true }).click()
  await page.selectOption('#styleMode', 'image')
  await page.setInputFiles('#styleFile', art)
  await page.click('#modalGo')
  // Creating the local job copies the model and reference into IndexedDB before
  // closing the dialog. Software WebGL can delay these writes on a busy runner.
  await expect(page.locator('#modal')).toBeHidden({ timeout: 25_000 })
  await expect(page.locator('.job.sel')).toContainText('Meshy N1', { timeout: 25_000 })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.click('[data-tab=make]')
  await page.click('#tabDirect')
  await page.click('[data-key="meshy-75"] .mhead')
  await page.selectOption('.modelCard.sel [name=workflow]', 'animate')
  await expect(page.locator('.modelCard.sel .price')).toHaveText('$1.52')
  await expect(page.locator('#generateBtn')).toBeInViewport()
  expect(await page.locator('#left').evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy()
  expect(calls).toEqual([])
  expect(errors).toEqual([])
})

test('a single Meshy request generates, rigs and animates with the quoted settings', async ({ page }) => {
  const requests: { url: string, body: unknown }[] = []
  const sample = readFileSync('meshforge-source/assets/sample.glb')
  await page.route(/^https:\/\/[^/]*fal\.(ai|run|media)\//, route => {
    const request = route.request(), url = request.url()
    if (url === 'https://queue.fal.run/meshy/t2.5/text-to-3d') {
      requests.push({ url, body: request.postDataJSON() })
      return route.fulfill({ json: { status_url: 'https://queue.fal.run/status', response_url: 'https://queue.fal.run/result' } })
    }
    if (url.startsWith('https://queue.fal.run/status')) return route.fulfill({ json: { status: 'COMPLETED' } })
    if (url.endsWith('/result')) return route.fulfill({ json: {
      animation_glb: { url: 'https://v3.fal.media/move.glb' },
      model_glb: { url: 'https://v3.fal.media/still.glb' },
    } })
    if (url.endsWith('.glb')) return route.fulfill({ body: sample, contentType: 'model/gltf-binary' })
    return route.abort()
  })
  await page.addInitScript(() => sessionStorage.setItem('meshforge.falKey', 'mock-test:never-leave-test'))
  await page.goto('/meshforge/')
  await expect(page.locator('.modelCard.sel')).toBeVisible({ timeout: 25000 })
  await page.click('#tabDirect')
  const estimate = await page.evaluate(async () => {
    const api = (window as any).meshforge
    const catalog = await api.listGenerators()
    const quote = await api.generateModel({ prompt: 'hero', options: { animate: true } }).catch((e: Error) => e.message)
    return { count: catalog.generators.length, quote }
  })
  expect(estimate.count).toBe(17)
  expect(estimate.quote).toContain('$1.12')
  await page.fill('#directPrompt', 'A toy soldier')
  await page.click('[data-key="meshy-t25"] .mhead')
  await page.selectOption('.modelCard.sel [name=workflow]', 'animate')
  await page.selectOption('.modelCard.sel [name=clip]', '0')
  await expect(page.locator('#generateBtn')).toContainText('$0.92')
  await page.click('#generateBtn')
  await expect(page.locator('.job.sel').filter({ hasText: 'A toy soldier' }).locator('.dot.done')).toBeVisible({ timeout: 35000 })
  expect(requests).toHaveLength(1)
  expect(requests[0].body).toMatchObject({ prompt: 'A toy soldier', mode: 'full', enable_rigging: true, enable_animation: true, animation_action_id: 0 })
  const job = await page.evaluate(async () => (await (await fetch('/api/jobs')).json()).find((j: any) => j.model === 'meshy-t25'))
  expect(job.est_cost_usd).toBe(0.92)
  expect(job.input_image).toBeNull()
  expect(job.files.glb).toBe('model.glb')
})

test('Hunyuan joint names map to the corresponding limb segments', async ({ page }) => {
  await page.goto('/crew')
  const roles = await page.evaluate(async () => {
    const { Bone, Group } = await import('/meshforge/vendor/three.module.js')
    const { describe } = await import('/meshforge/js/anim-import.js')
    const root = new Group()
    for (const name of ['Pelvis', 'L_Collar', 'L_Shoulder', 'L_Elbow', 'L_Wrist', 'L_Hip', 'L_Knee', 'L_Ankle', 'L_Foot']) {
      const bone = new Bone()
      bone.name = name
      root.add(bone)
    }
    return Object.fromEntries([...describe(root).byRole].map(([role, bone]) => [role, bone.name]))
  })
  expect(roles).toMatchObject({ hips: 'Pelvis', l_shoulder: 'L_Collar', l_upperarm: 'L_Shoulder',
    l_forearm: 'L_Elbow', l_hand: 'L_Wrist', l_thigh: 'L_Hip', l_calf: 'L_Knee', l_foot: 'L_Ankle', l_toe: 'L_Foot' })
})
