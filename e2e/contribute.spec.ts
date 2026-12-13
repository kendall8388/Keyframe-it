import { expect, test, type Page } from '@playwright/test'
import tasks from '../content/contributor-tasks.json' with { type: 'json' }

const studio = 'https://github.com/kendall8388/Keyframe-it'

async function checkContributions(page: Page) {
  const cards = page.locator('.contribution-task')
  await expect(cards).toHaveCount(tasks.length)
  const urls = await cards.locator('.contribution-task-link').evaluateAll(links => links.map(link => link.getAttribute('href')))
  expect(urls).toEqual(tasks.map(task => task.issueUrl))
  expect(new Set(urls).size).toBe(tasks.length)
  for (const completed of [1, 4]) expect(urls).not.toContain(`${studio}/issues/${completed}`)
  for (const [i, task] of tasks.entries()) {
    const card = cards.nth(i)
    await expect(card.locator('.contribution-effort')).toHaveText(`${task.difficulty} · ${task.estimate}`)
    const link = card.getByRole('link', { name: task.title })
    await expect(link).toHaveAttribute('href', /^https:\/\/github\.com\/kendall8388\/(Keyframe-it|meshforge)\/issues\/\d+$/)
    await expect(link).toHaveAttribute('rel', /noopener/)
  }
  for (const [author, pr] of [['KushalRaut', 5], ['dnstroupe', 6]] as const) {
    const credit = page.locator('#credits .community-card').filter({ hasText: `@${author}` })
    await expect(credit.getByRole('link', { name: `@${author}` })).toHaveAttribute('href', `https://github.com/${author}`)
    await expect(credit.locator('.community-pr')).toHaveAttribute('href', `${studio}/pull/${pr}`)
  }
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px contribution path`, () => {
    test.use({ viewport })
    test('takes a visitor from the home banner to real starter tasks and a playable demo', async ({ page, request }) => {
      await page.goto('/')
      const banner = page.getByRole('complementary', { name: 'Keyframe Studio is now open source', exact: true })
      await banner.getByRole('link', { name: 'Help build the Studio', exact: false }).click()
      await expect(page).toHaveURL(/\/contribute$/)
      await expect(page.getByRole('heading', { name: /Help build the next frame/ })).toBeVisible()
      await checkContributions(page)
      const video = page.locator('video')
      await expect(video).toHaveAttribute('controls', '')
      expect(await video.getAttribute('autoplay')).toBeNull()
      expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true)
      const poster = await request.get((await video.getAttribute('poster'))!)
      expect(poster.status()).toBe(200)
      await video.evaluate((element: HTMLVideoElement) => element.play())
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(1280)
      await video.evaluate((element: HTMLVideoElement) => element.pause())
      await page.getByRole('link', { name: /Find your first task/ }).click()
      await expect(page).toHaveURL(/\/contribute#first-tasks$/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: `test-results/contribute-${viewport.width}.png` })
    })
  })
}

test('contribution instructions and issue links work without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:4173/contribute')
  await expect(page.getByRole('heading', { name: /Pick one little thing/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Studio setup and contribution guide' })).toHaveAttribute('href', 'https://github.com/kendall8388/Keyframe-it/blob/main/CONTRIBUTING.md')
  await checkContributions(page)
  await context.close()
})
