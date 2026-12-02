import { expect, test } from '@playwright/test'

const artwork = ['pixel-pal', 'keyframe-keeper', 'timeline-legend', 'keyframe-whale']

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px Crew carousel`, () => {
    test.use({ viewport })
    test('puts the Crew first and shows every membership image without cropping or shifting', async ({ page }) => {
      await page.goto('/')
      const carousel = page.getByRole('region', { name: 'Keyframe Crew membership images', exact: true })
      await carousel.getByRole('button', { name: 'Pause membership image rotation', exact: true }).click()
      const bounds = (await carousel.boundingBox())!
      expect(await page.locator('main').evaluate(main => {
        const sections = Array.from(main.children)
        return sections[0]?.classList.contains('support-band') && sections[1]?.classList.contains('studio-hero') && sections[2]?.hasAttribute('data-sponsor-banner') && sections[3]?.id === 'tools'
      })).toBe(true)

      for (let index = 0; index < artwork.length; index++) {
        const active = carousel.locator('[data-crew-slide]:not([hidden])')
        await expect(active).toHaveCount(1)
        await expect(active.locator('a')).toHaveAttribute('href', '/crew')
        const image = active.locator('img')
        await expect(image).toBeVisible()
        // A click starts an asynchronous decode before the active slide changes.
        // Wait for the requested image before measuring the visible slide.
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(`/crew/${artwork[index]}`)
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
        const native = await image.evaluate((img: HTMLImageElement) => ({ width: img.naturalWidth, height: img.naturalHeight, src: img.currentSrc }))
        expect(native.src).toContain(`/crew/${artwork[index]}`)
        const displayedRatio = await image.evaluate((img: HTMLImageElement) => img.clientWidth / img.clientHeight)
        expect(displayedRatio).toBeCloseTo(native.width / native.height, 2)
        expect((await carousel.boundingBox())!.height).toBeCloseTo(bounds.height, 1)
        await expect(carousel.locator('[data-crew-counter]')).toHaveText(`${index + 1} / 4`)
        await carousel.getByRole('button', { name: 'Next membership image', exact: true }).click()
      }
      await expect(carousel.locator('[data-crew-counter]')).toHaveText('1 / 4')
      await carousel.getByRole('button', { name: 'Previous membership image', exact: true }).click()
      await expect(carousel.locator('[data-crew-counter]')).toHaveText('4 / 4')
      await expect(carousel.locator('[data-crew-announcement]')).toContainText('Keyframe Whale')
      await carousel.screenshot({ path: `test-results/crew-carousel-${viewport.width}.png` })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

      // The advertisement carousel remains a separate set of links and controls.
      const ads = page.getByRole('region', { name: 'GetQuickSigns advertisements', exact: true })
      await ads.getByRole('button', { name: 'Pause ad rotation', exact: true }).click()
      await expect(ads.locator('[data-sponsor-counter]')).toHaveText('1 / 5')
      await ads.getByRole('button', { name: 'Next GetQuickSigns ad', exact: true }).click()
      await expect(ads.locator('[data-sponsor-counter]')).toHaveText('2 / 5')
      await expect(carousel.locator('[data-crew-counter]')).toHaveText('4 / 4')
      await carousel.getByRole('button', { name: 'Next membership image', exact: true }).click()
      await expect(carousel.locator('[data-crew-counter]')).toHaveText('1 / 4')
      await expect(ads.locator('[data-sponsor-counter]')).toHaveText('2 / 5')
    })
  })
}

test('membership artwork rotates every eight seconds and stays steady while hovered, focused or paused', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  const carousel = page.locator('[data-crew-carousel]')
  const counter = carousel.locator('[data-crew-counter]')
  await expect(carousel.locator('[data-crew-controls]')).toBeVisible()
  await page.mouse.move(5, 5)
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('2 / 4')

  await carousel.locator('[data-crew-slide]:not([hidden]) a').hover()
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('2 / 4')
  await page.mouse.move(5, 5)
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('3 / 4')

  await carousel.locator('[data-crew-slide]:not([hidden]) a').focus()
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('3 / 4')
  await carousel.getByRole('button', { name: 'Pause membership image rotation', exact: true }).click()
  await page.locator('.brand-link').focus()
  await page.mouse.move(5, 5)
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('3 / 4')

  await carousel.getByRole('button', { name: 'Start membership image rotation', exact: true }).click()
  await page.locator('.brand-link').focus()
  await page.mouse.move(5, 5)
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('4 / 4')
})

test('offscreen and hidden pages do not advance membership images', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  const carousel = page.locator('[data-crew-carousel]')
  const counter = carousel.locator('[data-crew-counter]')
  await expect(carousel.locator('[data-crew-controls]')).toBeVisible()
  await page.locator('#tools').scrollIntoViewIfNeeded()
  await expect.poll(() => carousel.evaluate(el => el.getBoundingClientRect().bottom <= 0)).toBe(true)
  await page.clock.fastForward(20000)
  await expect(counter).toHaveText('1 / 4')

  await carousel.scrollIntoViewIfNeeded()
  await page.mouse.move(5, 5)
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('2 / 4')
  // Headless browsers do not reliably background tabs; supply that browser state explicitly.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward(20000)
  await expect(counter).toHaveText('2 / 4')
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('3 / 4')
})

test('reduced motion keeps the first image still and the first Crew link also works without JavaScript', async ({ page, browser, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  await page.goto('/')
  const carousel = page.locator('[data-crew-carousel]')
  await expect(carousel.getByRole('button', { name: 'Start membership image rotation', exact: true })).toBeVisible()
  await page.mouse.move(5, 5)
  await page.clock.fastForward(20000)
  await expect(carousel.locator('[data-crew-counter]')).toHaveText('1 / 4')
  await carousel.getByRole('button', { name: 'Next membership image', exact: true }).click()
  await expect(carousel.locator('[data-crew-counter]')).toHaveText('2 / 4')
  await expect(carousel.locator('[data-crew-announcement]')).toContainText('Keyframe Keeper')

  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
  const staticPage = await context.newPage()
  await staticPage.goto('/')
  const staticCarousel = staticPage.getByRole('region', { name: 'Keyframe Crew membership images', exact: true })
  const firstSlide = staticCarousel.locator('[data-crew-slide]:not([hidden])')
  await expect(firstSlide).toHaveCount(1)
  await expect(firstSlide.locator('img')).toBeVisible()
  await expect.poll(() => firstSlide.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(staticCarousel.locator('[data-crew-controls]')).toBeHidden()
  await firstSlide.locator('a').click()
  await expect(staticPage).toHaveURL(/\/crew$/)
  await expect(staticPage.getByRole('heading', { name: 'The Keyframe Crew.', exact: true })).toBeVisible()
  await context.close()
})
