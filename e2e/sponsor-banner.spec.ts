import { expect, test } from '@playwright/test'

const destinations = [
  'https://getquicksigns.com/shop/',
  'https://getquicksigns.com/neon-signs/',
  'https://getquicksigns.com/product/custom-printed-acrylic-sign/',
  'https://getquicksigns.com/product/custom-vinyl-banners/',
  'https://getquicksigns.com/product/custom-printed-corrugated-sign/',
]

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px sponsor placement`, () => {
    test.use({ viewport })
    test('shows the right artwork and product link for every ad, without shifting the layout', async ({ page }) => {
      await page.goto('/')
      const banner = page.getByRole('region', { name: 'GetQuickSigns advertisements', exact: true })
      await banner.scrollIntoViewIfNeeded()
      await page.getByRole('button', { name: 'Pause ad rotation', exact: true }).click()
      const stage = banner.locator('.sponsor-stage')
      const bounds = (await stage.boundingBox())!
      expect(bounds.width).toBeLessThanOrEqual(viewport.width === 390 ? 320 : 970)
      expect(bounds.width / bounds.height).toBeCloseTo(viewport.width === 390 ? 3.2 : 3.88, 1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect(await banner.evaluate(el => el.previousElementSibling?.classList.contains('support-band') && el.previousElementSibling?.previousElementSibling?.classList.contains('studio-hero') && el.nextElementSibling?.id === 'tools')).toBe(true)

      for (let index = 0; index < 5; index++) {
        const active = banner.locator('[data-sponsor-slide]:not([hidden])')
        await expect(active).toHaveCount(1)
        await expect(active.locator('a')).toHaveAttribute('href', destinations[index])
        await expect(active.locator('a')).toHaveAttribute('target', '_blank')
        await expect(active.locator('img')).toBeVisible()
        await expect.poll(() => active.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
        expect(await active.locator('img').evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(viewport.width === 390 ? '-mobile' : '-desktop')
        const nextBounds = (await stage.boundingBox())!
        expect(nextBounds.height).toBeCloseTo(bounds.height, 1)
        if (!index) await banner.screenshot({ path: `test-results/getquicksigns-${viewport.width}.png` })
        await page.getByRole('button', { name: 'Next GetQuickSigns ad', exact: true }).click()
        await expect(banner.locator('[data-sponsor-counter]')).toHaveText(`${(index + 1) % 5 + 1} / 5`)
      }
      await page.getByRole('button', { name: 'Previous GetQuickSigns ad', exact: true }).click()
      await expect(banner.locator('[data-sponsor-counter]')).toHaveText('5 / 5')
    })
  })
}

test('rotates while visible and holds the link steady on hover, focus and pause', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  const banner = page.locator('[data-sponsor-banner]')
  const counter = banner.locator('[data-sponsor-counter]')
  await banner.scrollIntoViewIfNeeded()
  await page.mouse.move(5, 5)
  await expect(banner.locator('[data-sponsor-controls]')).toBeVisible()
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('2 / 5')
  await banner.locator('[data-sponsor-slide]:not([hidden]) a').hover()
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('2 / 5')
  await page.mouse.move(5, 5)
  await page.clock.fastForward(8100)
  await expect(counter).toHaveText('3 / 5')
  await banner.locator('[data-sponsor-slide]:not([hidden]) a').focus()
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('3 / 5')
  await page.getByRole('button', { name: 'Pause ad rotation', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Start ad rotation', exact: true })).toBeVisible()
  await page.clock.fastForward(16000)
  await expect(counter).toHaveText('3 / 5')
})

test('keeps a focused ad visible if the user returns to it during a slow manual change', async ({ page }) => {
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  await page.route('**/sponsors/getquicksigns/02-neon*', async route => { await blocked; await route.continue() })
  await page.goto('/')
  const banner = page.locator('[data-sponsor-banner]')
  await banner.scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Next GetQuickSigns ad', exact: true }).click()
  const originalLink = banner.locator('[data-sponsor-slide]:not([hidden]) a')
  await originalLink.focus()
  release()
  await expect(banner.locator('[data-sponsor-slide] img').nth(1)).toHaveJSProperty('complete', true)
  await expect(originalLink).toBeFocused()
  await expect(originalLink).toBeVisible()
  await expect(banner.locator('[data-sponsor-counter]')).toHaveText('1 / 5')
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
  test('starts paused and still allows manual navigation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.clock.install()
    await page.goto('/')
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    const banner = page.locator('[data-sponsor-banner]')
    await banner.scrollIntoViewIfNeeded()
    await expect(page.getByRole('button', { name: 'Start ad rotation', exact: true })).toBeVisible()
    await page.clock.fastForward(20000)
    await expect(banner.locator('[data-sponsor-counter]')).toHaveText('1 / 5')
    await page.getByRole('button', { name: 'Next GetQuickSigns ad', exact: true }).click()
    await expect(banner.locator('[data-sponsor-counter]')).toHaveText('2 / 5')
  })
})
