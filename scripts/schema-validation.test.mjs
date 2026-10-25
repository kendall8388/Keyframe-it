import test from 'node:test'
import assert from 'node:assert/strict'
import { SITE_ORIGIN as origin, validateSchemaArtifacts } from './schema-validation.mjs'

const website = `${origin}/#website`
const organization = `${origin}/#organization`
const appId = `${origin}/#app-keyframe-it`

function fixture() {
  const app = {
    '@id': appId, '@type': 'SoftwareApplication', name: 'Keyframe.it', url: `${origin}/?editor=1`,
    applicationCategory: 'MultimediaApplication', operatingSystem: 'Any modern browser',
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
  }
  return ['/', '/docs', '/docs/keyframe-it'].map(path => {
    const url = origin + path
    const segments = path.split('/').filter(Boolean)
    const graph = [
      { '@id': organization, '@type': 'Organization', name: 'Keyframe.it Studio', url: `${origin}/` },
      { '@id': website, '@type': 'WebSite', name: 'Keyframe.it Studio', url: `${origin}/`, publisher: { '@id': organization } },
      { '@id': `${url}#webpage`, '@type': path === '/docs/keyframe-it' ? 'WebPage' : 'CollectionPage', name: path, url, isPartOf: { '@id': website }, about: { '@id': appId } },
    ]
    if (path === '/') graph.push(app)
    else graph.push({
      '@id': `${url}#breadcrumb`, '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
        ...segments.map((segment, index) => ({ '@type': 'ListItem', position: index + 2, name: segment, item: `${origin}/${segments.slice(0, index + 1).join('/')}` })),
      ],
    })
    return { url, graph }
  })
}

function artifacts(pages) {
  return pages.map(({ url, graph }) => ({ url, html: `<link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>` }))
}

const validate = pages => validateSchemaArtifacts({ pages: artifacts(pages), applicationIds: [appId] })

test('validates connected pages, hierarchy and an application defined on a different page', () => {
  const result = validate(fixture())
  assert.deepEqual(result.errors, [])
  assert.equal(result.pageCount, 3)
  assert.equal(result.blockCount, 3)
  assert.equal(result.entityCount, 8)
})

test('fails malformed JSON instead of silently ignoring the block', () => {
  const pages = artifacts(fixture())
  pages[0].html = pages[0].html.replace('"@graph":', '"@graph" ')
  const { errors } = validateSchemaArtifacts({ pages })
  assert(errors.some(error => error.includes('malformed JSON-LD')))
})

test('rejects a canonical on a staging origin and an incorrect canonical path', () => {
  const pages = artifacts(fixture())
  pages[1].html = pages[1].html.replace(`href="${origin}/docs"`, 'href="https://preview.example/docs"')
  pages[2].html = pages[2].html.replace(`href="${origin}/docs/keyframe-it"`, `href="${origin}/docs/other"`)
  const { errors } = validateSchemaArtifacts({ pages })
  assert(errors.some(error => error.includes('production origin')))
  assert.equal(errors.filter(error => error.includes('canonical must equal its sitemap URL')).length, 2)
})

test('rejects conflicting definitions for a shared entity', () => {
  const pages = fixture()
  pages[1].graph[0].name = 'An unrelated company'
  assert(validate(pages).errors.some(error => error.includes(`conflicting definition for ${organization} property name`)))
})

test('rejects unresolved entity references even when another page uses the same broken ID', () => {
  const pages = fixture()
  pages[1].graph[2].about = { '@id': `${origin}/#missing-application` }
  pages[2].graph[2].about = { '@id': `${origin}/#missing-application` }
  assert.equal(validate(pages).errors.filter(error => error.includes('unresolved entity reference')).length, 2)
})

test('rejects breadcrumbs that skip a parent, misnumber items, or link to an unknown URL', () => {
  const pages = fixture()
  pages[2].graph.at(-1).itemListElement[1] = { '@type': 'ListItem', position: 4, name: 'Other', item: `${origin}/unknown` }
  const { errors } = validate(pages)
  assert(errors.some(error => error.includes('invalid breadcrumb item at position 2')))
  assert(errors.some(error => error.includes(`breadcrumb 2 must point to ${origin}/docs`)))
  assert(errors.some(error => error.includes('outside the sitemap')))
  pages[2].graph.at(-1).itemListElement.splice(1, 1)
  assert(validate(pages).errors.some(error => error.includes('cover Home and each path level')))
})

test('requires a stable page ID and a connection to the website', () => {
  const pages = fixture()
  pages[1].graph[2]['@id'] = `${origin}/docs#wrong`
  delete pages[2].graph[2].isPartOf
  const { errors } = validate(pages)
  assert(errors.some(error => error.includes(`missing page entity ${origin}/docs#webpage`)))
  assert(errors.some(error => error.includes('page entity must be part of the Studio website')))
})

test('requires real application details and a free base offer, without requiring ratings', () => {
  const pages = fixture()
  const app = pages[0].graph.at(-1)
  delete app.operatingSystem
  app.offers.price = 9
  const { errors } = validate(pages)
  assert(errors.some(error => error.includes('application requires operatingSystem')))
  assert(errors.some(error => error.includes('requires a free base Offer')))
  assert(!errors.some(error => /\bratings?\b/i.test(error)))
})

test('rejects unconfigured review or rating claims', () => {
  const pages = fixture()
  pages[0].graph.at(-1).aggregateRating = { '@type': 'AggregateRating', ratingValue: 5, ratingCount: 100 }
  assert(validate(pages).errors.some(error => error.includes('genuine published evidence')))
})

test('requires schema on every sitemap page, not only the homepage', () => {
  const pages = artifacts(fixture())
  pages[2].html = `<link rel="canonical" href="${pages[2].url}">`
  assert(validateSchemaArtifacts({ pages }).errors.some(error => error.includes(`${pages[2].url}: missing JSON-LD`)))
})
