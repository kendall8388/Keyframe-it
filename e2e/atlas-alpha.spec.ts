import { test, expect, type Page } from '@playwright/test'

// Atlas ALPHA fidelity: the packed page's alpha profile must match the source art.
// Regression for the Example-Multiplier-Pop report — extrudeTile's padding bleed used
// to re-composite the whole tile onto itself, compounding semi-transparent alpha
// (2a−a² per pass) until soft glows became opaque slabs. The vitest parity suite
// synthesizes ideal atlas regions, so only a real-browser test can see packed PIXELS.

declare global {
  interface Window {
    keyframe: any
  }
}

async function boot(page: Page): Promise<void> {
  page.on('pageerror', (e) => { throw new Error('page error: ' + e) })
  await page.goto('/')
  await page.waitForFunction(() => !!window.keyframe, undefined, { timeout: 15_000 })
  const ready = await page.evaluate(() => window.keyframe.ready())
  if (!ready.ok) throw new Error(ready.error || 'The editor could not restore its project')
}

test('packed atlas pages preserve soft (semi-transparent) alpha', async ({ page }) => {
  await boot(page)
  const stats = await page.evaluate(async () => {
    const kf = window.keyframe
    const r = await kf.loadExample('gem') // procedural symbol with a soft radial glow
    if (!r.ok) throw new Error(r.error)

    const histo = async (dataUrl: string) => {
      const img = new Image()
      await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('decode')); img.src = dataUrl })
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const x = c.getContext('2d')!
      x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, c.width, c.height).data
      let opaque = 0, soft = 0
      for (let i = 3; i < d.length; i += 4) { const a = d[i]; if (a > 250) opaque++; else if (a > 5) soft++ }
      return { opaque, soft }
    }

    // expected profile: the union of every source asset's pixels
    let srcOpaque = 0, srcSoft = 0
    for (const name of kf.listAssets().map((a: { name: string }) => a.name)) {
      const png = await kf.getAssetPng(name)
      const h = await histo(typeof png === 'string' ? png : png.dataUrl)
      srcOpaque += h.opaque
      srcSoft += h.soft
    }

    // actual profile: every packed page inside the generated test.html
    const html: string = await kf.buildTestHtml('4.2')
    const pages = [...html.matchAll(/"pngDataUrl":"(data:image\/png;base64,[^"]+)"/g)].map((m) => m[1])
    if (!pages.length) throw new Error('no packed pages found in test.html')
    let pgOpaque = 0, pgSoft = 0
    for (const p of pages) {
      const h = await histo(p)
      pgOpaque += h.opaque
      pgSoft += h.soft
    }

    return {
      srcSoftPct: (100 * srcSoft) / (srcOpaque + srcSoft),
      pageSoftPct: (100 * pgSoft) / (pgOpaque + pgSoft),
      pages: pages.length,
    }
  })

  // the source must actually exercise the regression (a meaningfully soft asset mix)…
  expect(stats.srcSoftPct).toBeGreaterThan(15)
  // …and the packed pages must keep that softness. With the old bug the page soft share
  // collapsed to a few percent (glow pixels compounded to opaque).
  expect(Math.abs(stats.pageSoftPct - stats.srcSoftPct)).toBeLessThan(8)
})
