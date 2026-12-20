// Generate public/llms-full.txt: llms.txt plus the full text of every static content
// page and references for interactive tools. The sitemap drives both files so
// clients without JavaScript can discover all public routes.
//
// Runs as part of `npm run build` (prebuild hook).
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

import { APPLICATIONS, ORIGIN } from './site-schema.mjs'

const PUBLIC = join(process.cwd(), 'public')
const sitemap = readFileSync(join(PUBLIC, 'sitemap.xml'), 'utf8')
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => {
  const { pathname, origin } = new URL(url)
  if (origin !== ORIGIN) throw Error('Unexpected sitemap origin')
  const app = APPLICATIONS.find(a => a.path === pathname)
  const file = pathname === '/' ? 'index.html' : pathname === '/player' ? 'player.html' : join(PUBLIC, pathname + (app ? '/index.html' : '.html'))
  const html = readFileSync(file, 'utf8')
  const title = (html.match(/<title>([^<]+)<\/title>/)?.[1] || pathname).replaceAll('&amp;', '&')
  return { url, title, html, app }
})

/** Crude but sufficient HTML -> text: keep headings/list structure, drop markup. */
function pageText(html) {
  const body = html.split(/<main\b[^>]*>/i)[1]?.split('</main>')[0] ?? html
  return body
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<h1[^>]*>/gi, '\n## ')
    .replace(/<h2[^>]*>/gi, '\n### ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|ul|ol|tr|h1|h2|li|pre)>/gi, '\n')
    .replace(/<td[^>]*>|<th[^>]*>/gi, ' | ')
    .replace(/<br\s*\/?>|<\/a>|<\/span>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
    .replace(/\n{3,}/g, '\n\n')
}

const summaryPath = join(PUBLIC, 'llms.txt')
const marker = '## Public page index'
const summary = readFileSync(summaryPath, 'utf8').split(marker)[0].trimEnd()
const index = pages.map(({title,url}) => `- [${title}](${url})`).join('\n')
const short = summary + '\n\n' + marker + '\n\n' + index + '\n'
writeFileSync(summaryPath, short)
const parts = [short, '\n---\n\n# Public pages and tool references\n']
for (const { title, url, html, app } of pages) {
  // Use app descriptions and the complete guides below instead of hidden dialogs and form defaults.
  const reference = app ? [app.description, ...app.features.map(f => '- ' + f), 'Guide: ' + ORIGIN + '/docs/' + app.slug].join('\n') : ''
  const body = app && app.path !== '/' ? reference : [reference, pageText(html)].filter(Boolean).join('\n\n')
  parts.push(`\n---\n\n# ${title}\nSource: ${url}\n\n${body}\n`)
}

const out = parts.join('\n')
writeFileSync(join(PUBLIC, 'llms-full.txt'), out)
console.log(`llms-full.txt: ${(out.length / 1024).toFixed(1)} KB (llms.txt + ${pages.length} pages)`)
