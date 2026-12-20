import { existsSync, readFileSync, readdirSync } from 'node:fs'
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
  const summary = readFileSync(resolve(publicRoot, 'llms.txt'), 'utf8')
  const full = readFileSync(resolve(publicRoot, 'llms-full.txt'), 'utf8').replaceAll('\r\n', '\n')
  const robots = readFileSync(resolve(publicRoot, 'robots.txt'), 'utf8')
  if (!robots.includes('Sitemap: ' + SITE_ORIGIN + '/sitemap.xml') || !/User-agent: \*\s+Allow: \/\s/.test(robots)) throw Error('Check robots.txt and sitemap access')
  for (const url of urls) {
    if (!summary.includes('](' + url + ')') || !full.includes('Source: ' + url + '\n')) throw Error('Missing AI reference for ' + url)
  }
  for (const file of readdirSync(publicRoot, {recursive:true}).filter(f => f.endsWith('.html'))) {
    const html = readFileSync(resolve(publicRoot,file),'utf8')
    if (!html.includes('application/ld+json')) throw Error('Missing structured data in ' + file)
    if (/<meta[^>]*\bcontent=["'][^"']*noindex/i.test(html)) continue
    const path = '/' + file.replaceAll('\\','/').replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '')
    if (!urls.includes(SITE_ORIGIN + path)) throw Error('Missing public page in sitemap: ' + path)
  }
  const images = new Set()
  for (const [,src] of sitemap.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)) {
    const image = new URL(src)
    if (image.origin !== SITE_ORIGIN || !existsSync(resolve(publicRoot, '.'+image.pathname))) throw Error('Missing sitemap image '+src)
  }
  const pages = urls.map(url => {
    const parsed = new URL(url)
    if (parsed.origin !== SITE_ORIGIN || parsed.search || parsed.hash) throw new Error(`Invalid sitemap URL: ${url}`)
    const pathname = parsed.pathname
    const candidates = pathname === '/'
      ? [resolve(dist ? 'dist/index.html' : 'index.html')]
      : !dist && pathname === '/player' ? [resolve('player.html')]
      : [resolve(publicRoot, `.${pathname}.html`), resolve(publicRoot, `.${pathname}/index.html`)]
    const file = candidates.find(existsSync)
    if (!file) throw new Error(`No generated HTML found for ${url}: ${candidates.join(', ')}`)
    const html = readFileSync(file,'utf8')
    const card = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1]
    if (!card?.startsWith(SITE_ORIGIN+'/social/') || images.has(card) ||
        !existsSync(resolve(publicRoot, '.'+new URL(card).pathname))) throw Error('Missing or duplicate preview '+url)
    images.add(card)
    return { url, html, file }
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
