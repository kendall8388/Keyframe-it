import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITE_ORIGIN, validateSchemaArtifacts } from './schema-validation.mjs'

const dist = process.argv.includes('--dist')
const publicRoot = dist ? 'dist' : 'public'
const sitemapFile = resolve(publicRoot, 'sitemap.xml')

try {
  const sitemap = readFileSync(sitemapFile, 'utf8')
  const urls = [...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(match => match[1].trim())
  if (!urls.length) throw new Error('Sitemap contains no URLs')
  if (new Set(urls).size !== urls.length) throw new Error('Sitemap contains duplicate URLs')
  const pages = urls.map(url => {
    const parsed = new URL(url)
    if (parsed.origin !== SITE_ORIGIN || parsed.search || parsed.hash) throw new Error(`Invalid sitemap URL: ${url}`)
    const pathname = parsed.pathname
    const candidates = pathname === '/'
      ? [resolve(dist ? 'dist/index.html' : 'index.html')]
      : [resolve(publicRoot, `.${pathname}.html`), resolve(publicRoot, `.${pathname}/index.html`)]
    const file = candidates.find(existsSync)
    if (!file) throw new Error(`No generated HTML found for ${url}: ${candidates.join(', ')}`)
    return { url, html: readFileSync(file, 'utf8'), file }
  })
  const result = validateSchemaArtifacts({ pages, applicationIds: [
    `${SITE_ORIGIN}/#app-keyframe-it`,
    `${SITE_ORIGIN}/sprite-puppeteer#app`,
    `${SITE_ORIGIN}/meshforge#app`,
    `${SITE_ORIGIN}/pixelforge#app`,
  ] })
  if (result.errors.length) {
    console.error(`Schema validation failed with ${result.errors.length} issue(s):\n${result.errors.map(error => `  - ${error}`).join('\n')}`)
    process.exitCode = 1
  } else console.log(`Schema: ${result.pageCount} pages, ${result.blockCount} JSON-LD blocks and ${result.entityCount} entities validated${dist ? ' in dist' : ''}.`)
} catch (error) {
  console.error(`Schema validation failed: ${error.message}`)
  process.exitCode = 1
}
