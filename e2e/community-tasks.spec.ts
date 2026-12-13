import { expect, test, type Page } from '@playwright/test'

// Simulate a claim, a closure and a release without relying on live GitHub state.
async function community(page: Page) {
  await page.route('**/api/community', route => route.fulfill({ json: {
    states: { 'Keyframe-it/7': 'claimed', 'Keyframe-it/8': 'open', 'Keyframe-it/9': 'closed', 'Keyframe-it/10': 'open', 'meshforge/2': 'claimed' },
    stats: { stars: 12, contributors: 4, forks: 8 },
  }}))
}

test('spotlight cycles through confirmed unclaimed issues and skips closed and unknown ones', async ({ page }) => {
  await community(page)
  await page.goto('/')
  const spotlight = page.locator('[data-starter-spotlight]')
  const next = spotlight.getByRole('button', { name: 'Show next starter issue' })
  await expect(next).toBeVisible()
  const active = spotlight.locator('[data-starter]:visible')
  const first = await active.getAttribute('data-starter')
  await next.click()
  const second = await active.getAttribute('data-starter')
  expect([first, second].sort()).toEqual(['Keyframe-it/10', 'Keyframe-it/8'])
  await next.click()
  await expect(active).toHaveAttribute('data-starter', first!)
})

test('board refreshes stats, labels claimed work, hides closed tasks and prioritizes related issues', async ({ page }) => {
  await community(page)
  await page.goto('/contribute?tool=sprite-puppeteer#first-tasks')
  await expect(page.locator('[data-stat="stars"]')).toHaveText('12')
  await expect(page.locator('progress')).toHaveJSProperty('value', 4)
  await expect(page.locator('[data-issue="meshforge/2"] [data-issue-status]')).toHaveText('In progress')
  await expect(page.locator('[data-issue="Keyframe-it/9"]')).toBeHidden()
  await expect(page.locator('[data-issue]').first()).toHaveAttribute('data-issue', 'Keyframe-it/8')
  await expect(page.locator('.tool-task-note')).toContainText('Sprite Puppeteer')
  await expect(page.locator('a[href$="/discussions/11"]')).toBeVisible()

  await page.route('**/api/community', r => r.fulfill({ json: {states: {'Keyframe-it/7':'open'},stats:{contributors:10, stars:20, forks:4}} }))
  await page.reload()
  await expect(page.locator('.community-goal')).toContainText('Ten contributors reached')
  await expect(page.locator('[data-issue="Keyframe-it/7"] [data-issue-status]')).toBeHidden()
})

test('fallback keeps the task list accessible when GitHub is unavailable', async ({ page }) => {
  await page.route('**/api/community', r => r.abort())
  await page.goto('/contribute?tool=pixelforge#first-tasks')
  await expect(page.locator('.tool-task-note')).toContainText('PixelForge')
  await expect(page.locator('[data-task-source]')).toContainText('Check GitHub')
  await expect(page.locator('[data-issue="Keyframe-it/7"]')).toContainText('In progress')
  await page.goto('/')
  await expect(page.locator('[data-starter-fallback]')).toBeVisible()
})

test('tool menus and docs link back to relevant tasks', async ({ page }) => {
  for (const tool of ['keyframe-it', 'pixelforge', 'meshforge', 'sprite-puppeteer']) {
    const href = '/contribute?tool=' + tool + '#first-tasks'
    await page.goto('/docs/' + tool)
    await expect(page.getByRole('link', { name: /^Help improve/ })).toHaveAttribute('href', href)
    await page.goto(tool === 'keyframe-it' ? '/?editor=1' : '/' + tool)
    if (tool === 'keyframe-it') {
      await page.getByRole('button', { name: /Empty Project/ }).first().click()
      await page.getByRole('button', { name: 'Help & documentation' }).click()
      await expect(page.locator('.help-contribute')).toHaveAttribute('href', href)
      await page.keyboard.press('Escape')
      // The 2D editor keeps the shortcut in Help at all widths, but hides
      // its additional Studio switcher below 1360px.
      await page.setViewportSize({width: 1440, height: 900})
    }
    await page.locator('[data-studio-switch]:visible').first().click()
    await expect(page.locator('[data-contribute]')).toHaveAttribute('href', href)
    await expect(page.locator('[data-contribute]')).toHaveAttribute('target', '_blank')
  }
})
