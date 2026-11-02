import test from 'node:test'
import assert from 'node:assert/strict'
import { ORIGIN, ORGANIZATION_ID, WEBSITE_ID, schemaForPage, schemaScript, withSchema } from './site-schema.mjs'

const options = (path, extra = {}) => ({ path, title: 'A useful page', description: 'A page about making game art.', ...extra })
const graphNode = (graph, id) => graph['@graph'].find(node => node['@id'] === id)
const parseScript = html => JSON.parse(html.match(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i)[1])

test('serializes script-looking description text as data without closing the JSON-LD element', () => {
  const description = 'Your art </script><script>window.injected = true</script> & “pixels”'
  const html = schemaScript(options('/crew', { description }))
  assert.equal((html.match(/<script\b/gi) ?? []).length, 1)
  assert.equal((html.match(/<\/script\s*>/gi) ?? []).length, 1)
  assert.equal(graphNode(parseScript(html), `${ORIGIN}/crew#webpage`).description, description)
})

test('regenerating schema removes legacy blocks, preserves application scripts and is idempotent', () => {
  const runtime = '<script type="module" src="/src/main.tsx"></script><script>window.appReady = true;</script>'
  const legacy = '<script type="application/ld+json">{"@type":"SoftwareApplication","name":"Old editor"}</script>'
  const anotherLegacy = "<script id='old-faq' type='application/ld+json'>{\"@type\":\"FAQPage\"}</script>"
  const source = `<html><head><title>Studio</title>${legacy}${runtime}${anotherLegacy}</head><body>Art goes here.</body></html>`
  const once = withSchema(source, options('/'))
  assert.equal(withSchema(once, options('/')), once)
  assert.equal((once.match(/type="application\/ld\+json"/g) ?? []).length, 1)
  assert(once.includes(runtime))
  assert(once.includes('<body>Art goes here.</body>'))
  assert(!once.includes('Old editor'))
  assert(!once.includes('old-faq'))
  const revised = withSchema(once, options('/', { title: 'Updated studio' }))
  assert.equal(graphNode(parseScript(revised), `${ORIGIN}/#webpage`).name, 'Updated studio')
})

test('home, tool and tutorial pages retain one Studio identity and stable page relationships', () => {
  const routes = ['/', '/meshforge', '/learn/animate-a-character']
  const graphs = routes.map(path => schemaForPage(options(path)))
  for (let index = 0; index < graphs.length; index++) {
    const graph = graphs[index]
    assert.deepEqual(graphNode(graph, ORGANIZATION_ID), graphNode(graphs[0], ORGANIZATION_ID))
    assert.deepEqual(graphNode(graph, WEBSITE_ID), graphNode(graphs[0], WEBSITE_ID))
    const page = graphNode(graph, `${ORIGIN}${routes[index]}#webpage`)
    assert.equal(page.url, ORIGIN + routes[index])
    assert.equal(page.isPartOf['@id'], WEBSITE_ID)
    assert.equal(page.publisher['@id'], ORGANIZATION_ID)
  }
  const tutorial = graphNode(graphs[2], `${ORIGIN}/learn/animate-a-character#article`)
  assert.equal(tutorial['@type'], 'TechArticle')
  assert.equal(tutorial.mainEntityOfPage['@id'], `${ORIGIN}/learn/animate-a-character#webpage`)
  assert.equal(tutorial.publisher['@id'], ORGANIZATION_ID)
  assert.equal(tutorial.about['@id'], `${ORIGIN}/#app-keyframe-it`)
})

test('the Studio collection describes each tool once and tool pages reuse those same app identities', () => {
  const home = schemaForPage(options('/'))
  const apps = home['@graph'].filter(node => node['@type'] === 'WebApplication')
  assert.deepEqual(apps.map(app => app.name).sort(), ['Keyframe.it', 'MeshForge', 'PixelForge', 'Sprite Puppeteer'])
  assert.equal(new Set(apps.map(app => app['@id'])).size, 4)
  const collection = graphNode(home, `${ORIGIN}/#collection`)
  assert.equal(collection.numberOfItems, 4)
  assert.deepEqual(new Set(collection.itemListElement.map(item => item.item['@id'])), new Set(apps.map(app => app['@id'])))
  for (const [name, path] of [['Sprite Puppeteer', '/sprite-puppeteer'], ['MeshForge', '/meshforge'], ['PixelForge', '/pixelforge']]) {
    const tool = schemaForPage(options(path))
    const homeApp = apps.find(app => app.name === name)
    assert.deepEqual(graphNode(tool, homeApp['@id']), homeApp)
    assert.equal(graphNode(tool, `${ORIGIN}${path}#webpage`).mainEntity['@id'], homeApp['@id'])
    assert.equal(homeApp.url, ORIGIN + path)
    assert.equal(homeApp.publisher['@id'], ORGANIZATION_ID)
    assert.equal(homeApp.isAccessibleForFree, true)
    assert.equal(Number(homeApp.offers.price), 0)
    assert.equal(homeApp.offers.priceCurrency, 'USD')
    assert(homeApp.featureList.length > 0)
    assert(!('aggregateRating' in homeApp))
  }
  const meshforge = apps.find(app => app.name === 'MeshForge')
  assert.match(meshforge.description, /viewer.*rigging.*animation.*exports are free/i)
  assert.match(meshforge.description, /generating.*own paid fal\.ai key/i)
})

test('FAQ content becomes readable answers while encoded script-like text remains inert JSON data', () => {
  const html = schemaScript(options('/docs/faq', { faq: [
    ['Can I use &quot;my art&quot;?', '<p>Bring <b>your own</b> key &amp; keep it private.</p>'],
    ['What about markup?', '<p>Try &lt;/script&gt; &lt;script&gt; safely.</p>'],
  ] }))
  const faq = graphNode(parseScript(html), `${ORIGIN}/docs/faq#webpage`)
  assert.equal(faq['@type'], 'FAQPage')
  assert.equal(faq.mainEntity[0].name, 'Can I use "my art"?')
  assert.equal(faq.mainEntity[0].acceptedAnswer.text, 'Bring your own key & keep it private.')
  assert.equal(faq.mainEntity[1].acceptedAnswer.text, 'Try </script> <script> safely.')
  assert.equal((html.match(/<script\b/gi) ?? []).length, 1)
  assert.equal((html.match(/<\/script\s*>/gi) ?? []).length, 1)
})
