import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const origin = 'https://www.keyframe.it.com'
const paths = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => new URL(match[1]).pathname)

test('every public route serves its own connected structured data', async ({ request }) => {
  for (const path of paths) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    const html = await response.text()
    const scripts = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    expect(scripts, path).toHaveLength(1)
    const graph = JSON.parse(scripts[0][1])['@graph']
    expect(graph.some((node: Record<string, unknown>) => node['@id'] === `${origin}${path}#webpage`), path).toBe(true)
    expect(graph.some((node: Record<string, unknown>) => node['@id'] === `${origin}/#organization`), path).toBe(true)
  }
})

test('breadcrumbs navigate the docs hierarchy and schema survives browser parsing', async ({ page }) => {
  await page.goto('/docs/meshforge')
  const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumb', exact: true })
  await expect(breadcrumbs.getByRole('link', { name: 'Docs', exact: true })).toHaveAttribute('href', '/docs')
  await expect(breadcrumbs.locator('[aria-current="page"]')).toHaveText('MeshForge docs')
  const article = await page.locator('#site-schema').evaluate(node => JSON.parse(node.textContent || '{}')['@graph'].find((entry: Record<string, unknown>) => entry['@type'] === 'TechArticle'))
  expect(article.about['@id']).toBe(`${origin}/meshforge#app`)
  await breadcrumbs.getByRole('link', { name: 'Docs', exact: true }).click()
  await expect(page).toHaveURL(/\/docs$/)
  await expect(page.getByRole('heading', { name: 'How everything works.', exact: true })).toBeVisible()

  await page.goto('/slot-symbol-animation')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).not.toContainText('&amp;')
  await page.screenshot({ path: 'test-results/schema-breadcrumb-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/learn/animate-a-character')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/schema-breadcrumb-mobile.png' })
})
