import { test, expect } from '@playwright/test'

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`homepage orc pair uses calm ${reducedMotion === 'reduce' ? 'static posters' : 'idle loops'} at desktop and mobile sizes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/')
      const section = page.locator('.puppeteer-section')
      await section.scrollIntoViewIfNeeded()
      const previews = section.locator('picture img')
      await expect(previews).toHaveCount(2)
      for (const [index, look] of ['pixel', 'hd'].entries()) {
        const image = previews.nth(index)
        const suffix = reducedMotion === 'reduce' ? 'still' : 'idle'
        await expect.poll(() => image.evaluate((img: HTMLImageElement, filename) => img.complete && img.naturalWidth > 0 && img.currentSrc.endsWith(filename), `sprite-puppeteer-orc-${look}-${suffix}.webp`)).toBe(true)
        await expect(image).toHaveAttribute('width', '216')
        await expect(image).toHaveAttribute('height', '174')
      }
      const oldSpinPreview = section.locator('img[src="/sprite-puppeteer-orc-pixel.webp"],img[src="/sprite-puppeteer-orc-hd.webp"]')
      await expect(oldSpinPreview).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })
}
