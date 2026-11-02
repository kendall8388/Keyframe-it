// Checks the relationships this site publishes, rather than attempting to implement
// the Schema.org vocabulary. Accepts HTML in memory so failures can be tested offline.
export const SITE_ORIGIN = 'https://www.keyframe.it.com'

const pageTypes = new Set(['WebPage', 'CollectionPage', 'AboutPage', 'FAQPage', 'ItemPage', 'ProfilePage', 'ContactPage', 'SearchResultsPage'])
const asArray = value => value == null ? [] : Array.isArray(value) ? value : [value]
const hasType = (node, types) => asArray(node?.['@type']).some(type => types.has(type))
const text = value => typeof value === 'string' && value.trim().length > 0
const decodeAttribute = value => value.replace(/&(?:amp|quot|apos|lt|gt);/g, match => ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' })[match])

function attributes(tag) {
  const values = {}
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    values[match[1].toLowerCase()] = decodeAttribute(match[2] ?? match[3] ?? match[4])
  }
  return values
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  return value
}

function walk(value, visit) {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) { value.forEach(item => walk(item, visit)); return }
  visit(value)
  Object.values(value).forEach(item => walk(item, visit))
}

function absolute(value, base) {
  try { return new URL(value, base).href } catch { return null }
}

/**
 * @param {{ pages: { url: string, html: string, file?: string }[], origin?: string, applicationIds?: string[] }} input
 * @returns {{ errors: string[], pageCount: number, blockCount: number, entityCount: number }}
 */
export function validateSchemaArtifacts({ pages, origin = SITE_ORIGIN, applicationIds = [] }) {
  const errors = []
  const knownUrls = new Set(pages.map(page => page.url))
  const definitions = new Map()
  const parsedPages = []
  let blockCount = 0
  const report = (page, message) => errors.push(`${page.url}: ${message}`)
  const websiteId = `${origin}/#website`
  const organizationId = `${origin}/#organization`

  for (const page of pages) {
    const canonicalTags = [...page.html.matchAll(/<link\b[^>]*>/gi)].map(match => attributes(match[0])).filter(attrs => attrs.rel?.toLowerCase().split(/\s+/).includes('canonical'))
    if (canonicalTags.length !== 1) report(page, `expected one canonical link, found ${canonicalTags.length}`)
    const canonical = canonicalTags[0]?.href
    if (canonical !== page.url) report(page, `canonical must equal its sitemap URL (${canonical ?? 'missing'})`)
    try {
      const parsed = new URL(canonical)
      if (parsed.origin !== origin || parsed.search || parsed.hash) report(page, 'canonical must use the production origin without a query or fragment')
    } catch { report(page, 'canonical must be an absolute URL') }

    const roots = []
    const nodes = []
    const references = new Set()
    for (const match of page.html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (attributes(match[1]).type?.toLowerCase() !== 'application/ld+json') continue
      blockCount++
      let root
      try { root = JSON.parse(match[2]) } catch (error) { report(page, `malformed JSON-LD: ${error.message}`); continue }
      roots.push(root)
      if (!root || typeof root !== 'object' || Array.isArray(root) || !Array.isArray(root['@graph'])) {
        report(page, 'JSON-LD must contain an @graph array')
        continue
      }
      if (!['https://schema.org', 'https://schema.org/', 'http://schema.org', 'http://schema.org/'].includes(root['@context'])) report(page, 'JSON-LD must use the Schema.org context')
      walk(root, node => {
        nodes.push(node)
        if ('aggregateRating' in node || 'review' in node) report(page, 'ratings and reviews require genuine published evidence; none are configured for this site')
        if (!('@id' in node)) return
        if (!text(node['@id'])) { report(page, 'entity @id must be a nonempty string'); return }
        const id = absolute(node['@id'], page.url)
        if (!id) { report(page, `invalid entity @id ${node['@id']}`); return }
        references.add(id)
        const properties = Object.keys(node).filter(key => !['@id', '@context'].includes(key))
        if (!properties.length) return
        const previous = definitions.get(id)
        if (!previous) definitions.set(id, { node: { ...node }, page })
        else {
          for (const key of properties) {
            if (key in previous.node && JSON.stringify(stable(previous.node[key])) !== JSON.stringify(stable(node[key]))) {
              report(page, `conflicting definition for ${id} property ${key} (also defined on ${previous.page.url})`)
            } else previous.node[key] = node[key]
          }
        }
      })
    }
    if (!roots.length) report(page, 'missing JSON-LD')
    for (const id of [websiteId, organizationId]) if (!references.has(id)) report(page, `graph must reference ${id}`)
    const webpageId = `${page.url}#webpage`
    const webpage = nodes.find(node => absolute(node['@id'], page.url) === webpageId && hasType(node, pageTypes))
    if (!webpage) report(page, `missing page entity ${webpageId}`)
    else {
      if (webpage.url !== page.url) report(page, 'page entity url must equal canonical')
      if (!text(webpage.name)) report(page, 'page entity requires a name')
      if (!asArray(webpage.isPartOf).some(ref => absolute(typeof ref === 'string' ? ref : ref?.['@id'], page.url) === websiteId)) report(page, 'page entity must be part of the Studio website')
    }

    const breadcrumbs = nodes.filter(node => asArray(node['@type']).includes('BreadcrumbList'))
    const path = new URL(page.url).pathname
    if (path !== '/' && breadcrumbs.length !== 1) report(page, `expected one breadcrumb list, found ${breadcrumbs.length}`)
    for (const breadcrumb of breadcrumbs) {
      const items = breadcrumb.itemListElement
      const segments = path.split('/').filter(Boolean)
      const expected = [`${origin}/`, ...segments.map((_, index) => `${origin}/${segments.slice(0, index + 1).join('/')}`)]
      if (!Array.isArray(items) || items.length !== expected.length) { report(page, 'breadcrumbs must cover Home and each path level'); continue }
      items.forEach((item, index) => {
        if (item?.['@type'] !== 'ListItem' || item.position !== index + 1 || !text(item.name)) report(page, `invalid breadcrumb item at position ${index + 1}`)
        const target = typeof item?.item === 'string' ? item.item : item?.item?.['@id']
        if (target !== expected[index]) report(page, `breadcrumb ${index + 1} must point to ${expected[index]}`)
        if (!knownUrls.has(target)) report(page, `breadcrumb ${index + 1} points to a URL outside the sitemap: ${target}`)
      })
    }
    parsedPages.push({ page, references })
  }

  for (const { page, references } of parsedPages) {
    for (const id of references) {
      if (new URL(id).origin === origin && !definitions.has(id)) report(page, `unresolved entity reference ${id}`)
    }
  }
  for (const [id, type] of [[websiteId, 'WebSite'], [organizationId, 'Organization']]) {
    if (!asArray(definitions.get(id)?.node['@type']).includes(type)) errors.push(`Site graph requires ${type} definition ${id}`)
  }
  for (const id of applicationIds) {
    const app = definitions.get(id)?.node
    const fail = message => errors.push(`${id}: ${message}`)
    if (!app || !hasType(app, new Set(['SoftwareApplication', 'WebApplication']))) { fail('missing application entity'); continue }
    for (const field of ['name', 'url', 'applicationCategory', 'operatingSystem']) {
      if (!asArray(app[field]).some(text)) fail(`application requires ${field}`)
    }
    const appUrl = absolute(app.url, origin)
    if (!appUrl || new URL(appUrl).origin !== origin || !knownUrls.has(`${origin}${new URL(appUrl).pathname}`)) fail('application url must point to a known Studio page')
    if (!asArray(app.offers).some(offer => offer?.['@type'] === 'Offer' && (offer.price === 0 || offer.price === '0') && /^[A-Z]{3}$/.test(offer.priceCurrency))) fail('application requires a free base Offer with a currency')
  }
  return { errors, pageCount: pages.length, blockCount, entityCount: definitions.size }
}
