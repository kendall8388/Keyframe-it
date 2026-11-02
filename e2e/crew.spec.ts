import { expect, test } from '@playwright/test'

for (const width of [320, 390, 720, 768, 1280]) {
  test(`crew page and homepage links work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/')
    const invite = page.locator('.crew-invite')
    await invite.locator('.crew-invite-button').click()
    await expect(page).toHaveURL(/\/crew$/)
    await expect(page.getByRole('heading', { name: 'The Keyframe Crew.', exact: true })).toBeVisible()
    expect(await page.locator('#crew-title').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.keyframe.it.com/crew')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    const credit = page.locator('.crew-credit-list')
    await expect(credit.getByRole('heading', { name: 'denysIvankov', exact: true })).toBeVisible()
    await expect(credit).toContainText('Monthly supporter')
    await expect(credit.locator('.crew-member-badge')).toHaveText('Timeline Legend')
    const portrait = credit.locator('.crew-credit-avatar img')
    await expect(portrait).toHaveAttribute('src', '/crew/timeline-legend.webp')
    await portrait.scrollIntoViewIfNeeded()
    await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    await credit.screenshot({ path: `test-results/crew-credit-${width}.png` })
    await expect(credit).toContainText('The first in our crew')
    await expect(page.locator('.crew-level')).toHaveCount(4)
    for (const image of await page.locator('.crew-level-art img').all()) {
      await image.scrollIntoViewIfNeeded()
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
      const box = (await image.boundingBox())!
      expect(box.width / box.height).toBeCloseTo(5 / 3, 1)
    }
    for (const link of await page.getByRole('link', { name: /^Join the Keyframe Crew/ }).all()) {
      await expect(link).toHaveAttribute('href', 'https://buymeacoffee.com/0daygames/membership')
      await expect(link).toHaveAttribute('target', '_blank')
    }
    await page.getByRole('button', { name: 'Give the crew a cheer' }).click()
    await expect(page.getByRole('status')).toHaveText('A big pixel-powered thank-you to the crew!')
    await expect(page.locator('.crew-confetti')).toHaveCount(0, { timeout: 3000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(errors).toEqual([])

    await page.evaluate(() => document.documentElement.dataset.theme = 'light')
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `test-results/crew-${width}-light.png`, fullPage: true })
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark')
    await page.screenshot({ path: `test-results/crew-${width}-dark.png`, fullPage: true })
    await page.locator('.crew-hero').screenshot({ path: `test-results/crew-hero-${width}.png` })
    await page.goto('/')
    await page.locator('.crew-invite').screenshot({ path: `test-results/crew-invite-${width}.png` })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('crew cheers respect reduced motion and navigation works without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/crew')
  await page.getByRole('button', { name: 'Give the crew a cheer' }).click()
  await expect(page.locator('.crew-confetti')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('thank-you to the crew')
  expect(await page.locator('.crew-track i').evaluate(el => getComputedStyle(el).animationName)).toBe('none')
  await context.close()

  const staticContext = await browser.newContext({ baseURL, javaScriptEnabled: false })
  const staticPage = await staticContext.newPage()
  await staticPage.goto('/crew')
  await expect(staticPage.getByRole('heading', { name: 'denysIvankov', exact: true })).toBeVisible()
  await expect(staticPage.getByRole('button', { name: 'Give the crew a cheer' })).toHaveCount(0)
  await expect(staticPage.getByRole('link', { name: /^Join the Keyframe Crew/ }).first()).toBeVisible()
  await staticContext.close()
})
