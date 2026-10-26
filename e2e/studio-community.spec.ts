import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
const updates = JSON.parse(readFileSync('content/updates.json', 'utf8')) as Array<{ tools: string[] }>

// Delivery is always mocked: these tests never send messages or publish submissions.
test('feedback prefills a tool, sends selected context without artwork, and retains a failed draft', async ({ page }) => {
  const deliveries: any[] = []
  await page.route('https://api.web3forms.com/submit', async route => {
    deliveries.push(route.request().postDataJSON())
    await route.fulfill({ status: deliveries.length === 1 ? 503 : 200, contentType: 'application/json', body: JSON.stringify(deliveries.length === 1 ? { message: 'Test service unavailable' } : { success: true }) })
  })
  await page.route('**/api/feedback', () => { throw new Error('No artwork should upload without a selection') })
  await page.goto('/feedback?tool=sprite-puppeteer&type=bug')
  await expect(page.locator('select[name=tool]')).toHaveValue('sprite-puppeteer')
  await expect(page.locator('select[name=kind]')).toHaveValue('bug')
  await page.locator('textarea[name=message]').fill('Mock bug report: changing the frame produced an unexpected result.')
  await page.locator('button[type=submit]').click()
  await expect(page.locator('[data-form-status]')).toContainText('Could not send')
  await expect(page.locator('textarea[name=message]')).toHaveValue(/Mock bug report/)
  await page.locator('button[type=submit]').click()
  await expect(page.locator('[data-form-status]')).toContainText('your message was sent')
  expect(deliveries).toHaveLength(2)
  expect(deliveries[1].attachments).toBe('(none)')
  expect(deliveries[1].app_context).toContain('sprite-puppeteer')
  expect(deliveries[1].app_context).toContain('Browser:')
  expect(deliveries[1].message).toContain('Mock bug report')
})

test('showcase requires a tool and publication consent, and remix permission stays separate', async ({ page }) => {
  const deliveries: any[] = []
  await page.route('https://api.web3forms.com/submit', async route => { deliveries.push(route.request().postDataJSON()); await route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }) })
  await page.goto('/showcase')
  await expect(page.getByText('The showcase is ready for its first creations.')).toBeVisible()
  await page.locator('input[name=title]').fill('Mock showcase example')
  await page.locator('input[name=creator]').fill('Test creator')
  await page.locator('input[name=project_url]').fill('https://example.com/mock-project')
  await page.locator('textarea[name=message]').fill('A test-only submission. Nothing is delivered.')
  await page.locator('button[type=submit]').click()
  expect(deliveries).toHaveLength(0)
  await page.locator('input[name=publication_consent]').check()
  await page.locator('button[type=submit]').click()
  await expect(page.locator('[data-form-status]')).toContainText('Choose at least one')
  expect(deliveries).toHaveLength(0)
  await page.locator('input[name=tools][value=pixelforge]').check()
  await page.locator('button[type=submit]').click()
  await expect(page.locator('[data-form-status]')).toContainText('It has not been published')
  expect(deliveries).toHaveLength(1)
  expect(deliveries[0].review_status).toContain('do not publish automatically')
  expect(deliveries[0].remix_permission).toBe('No remix permission granted.')
  expect(deliveries[0].editable_project_url).toBe('(not provided)')
  await expect(page.locator('input[name=remix_url]')).toBeHidden()
})

test('attachments only upload on submit, and partial upload failure does not send an incomplete message', async ({ page }) => {
  let uploads = 0, deliveries = 0
  await page.route('**/api/feedback', async route => { uploads++; await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"links":[],"skipped":1}' }) })
  await page.route('https://api.web3forms.com/submit', async route => { deliveries++; await route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' }) })
  await page.goto('/feedback')
  await page.locator('textarea[name=message]').fill('Mock attachment report')
  await page.locator('[data-form-files]').setInputFiles({ name: 'test-context.txt', mimeType: 'text/plain', buffer: Buffer.from('test context only') })
  expect(uploads).toBe(0)
  await page.locator('button[type=submit]').click()
  await expect(page.locator('[data-form-status]')).toContainText('Your message has not been sent')
  expect(uploads).toBe(1); expect(deliveries).toBe(0)
  await expect(page.locator('[data-form-file-list]')).toContainText('test-context.txt')
  await expect(page.locator('textarea[name=message]')).toHaveValue('Mock attachment report')
})

test('updates filter and community forms fit phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/updates')
  await page.locator('[data-update-filter=pixelforge]').click()
  await expect(page.locator('[data-update-status]')).toHaveText(`${updates.filter(entry => entry.tools.includes('pixelforge')).length} update${updates.filter(entry => entry.tools.includes('pixelforge')).length === 1 ? '' : 's'} shown`)
  await page.locator('[data-update-filter=sprite-puppeteer]').click()
  await expect(page.locator('[data-update-status]')).toHaveText(`${updates.filter(entry => entry.tools.includes('sprite-puppeteer')).length} updates shown`)
  for (const path of ['/updates', '/showcase', '/feedback']) {
    await page.goto(path)
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true)
  }
  await page.screenshot({ path: 'test-results/studio-feedback-mobile.png', fullPage: true })
})
