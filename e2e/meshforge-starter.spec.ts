import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('only an explicit MeshForge starter restores a deleted example, without replacing an existing model', async ({ page }) => {
  // Test the real local storage/backend without requiring a GPU or making paid provider requests.
  await page.route('**/meshforge/js/web/backend.js', route => route.fulfill({ contentType: 'application/javascript', body: readFileSync('meshforge-source/js/web/backend.js', 'utf8') }))
  await page.route('https://**.fal.run/**', () => { throw new Error('Bundled starters must not request a paid generation') })
  await page.goto('/crew')
  const result = await page.evaluate(async () => {
    const backend = await import('/meshforge/js/web/backend.js'), data = await import('/meshforge/js/web/db.js')
    const first = await backend.seedExample()
    await data.del('jobs', backend.EXAMPLE_ID); await data.delJobFiles(backend.EXAMPLE_ID)
    const ordinary = await backend.seedExample(), absent = await data.get('jobs', backend.EXAMPLE_ID)
    const explicit = await backend.seedExample({ force: true }), restored = await data.get('jobs', backend.EXAMPLE_ID), glb = await data.getFile(backend.EXAMPLE_ID, 'model.glb')
    await data.modify('jobs', backend.EXAMPLE_ID, model => ({ ...model, name: 'My existing model title' }))
    const existing = await backend.seedExample({ force: true }), kept = await data.get('jobs', backend.EXAMPLE_ID)
    return { first, ordinary, absent: !!absent, explicit, status: restored.status, cost: restored.est_cost_usd, magic: new DataView(await glb.slice(0, 4).arrayBuffer()).getUint32(0, true), existing, title: kept.name }
  })
  expect(result.first).toBe('ea0000000001'); expect(result.ordinary).toBe(null); expect(result.absent).toBe(false)
  expect(result.explicit).toBe('ea0000000001'); expect(result.status).toBe('done'); expect(result.cost).toBe(0); expect(result.magic).toBe(0x46546c67)
  expect(result.existing).toBe(null); expect(result.title).toBe('My existing model title')
})
