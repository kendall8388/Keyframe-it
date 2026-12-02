// Generate public/llms-full.txt: llms.txt plus the full text of every static content
// page, in one fetch. AI crawlers (GPTBot, ClaudeBot, PerplexityBot) execute zero
// JavaScript, so this is the only way they see the whole product in one pass — and
// generating it means it can never drift from the pages it summarizes.
//
// Runs as part of `npm run build` (prebuild hook).
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const PUBLIC = join(process.cwd(), 'public')
const PAGES = [
  ['contribute.html', 'https://www.keyframe.it.com/contribute'],
  ['updates.html', 'https://www.keyframe.it.com/updates'],
  ['showcase.html', 'https://www.keyframe.it.com/showcase'],
  ['spine-alternative.html', 'https://www.keyframe.it.com/spine-alternative'],
  ['pixi-spine.html', 'https://www.keyframe.it.com/pixi-spine'],
  ['slot-symbol-animation.html', 'https://www.keyframe.it.com/slot-symbol-animation'],
]
for (const group of ['examples', 'guides']) {
  const entries = JSON.parse(readFileSync(`content/${group}.json`, 'utf8'))
  const directory = group === 'guides' ? 'learn' : 'examples'
  PAGES.push([`${directory}.html`, `https://www.keyframe.it.com/${directory}`])
  for (const entry of entries) PAGES.push([`${directory}/${entry.id}.html`, `https://www.keyframe.it.com/${directory}/${entry.id}`])
}

/** Crude but sufficient HTML -> text: keep headings/list structure, drop markup. */
function pageText(html) {
  const body = html.split('<main>')[1]?.split('</main>')[0] ?? html
  return body
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<h1[^>]*>/gi, '\n## ')
    .replace(/<h2[^>]*>/gi, '\n### ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|ul|ol|tr|h1|h2|li|pre)>/gi, '\n')
    .replace(/<td[^>]*>|<th[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
    .replace(/\n{3,}/g, '\n\n')
}

const parts = [readFileSync(join(PUBLIC, 'llms.txt'), 'utf8').trim()]
parts.push('\n\n---\n\n# Full page content\n')
parts.push(
  'The sections below are the complete text of the site\'s content pages, inlined so an\n' +
  'assistant can answer questions about Keyframe.it from a single fetch.\n',
)
for (const [file, url] of PAGES) {
  const html = readFileSync(join(PUBLIC, file), 'utf8')
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? file
  parts.push(`\n---\n\n# ${title}\nSource: ${url}\n\n${pageText(html)}\n`)
}

const out = parts.join('\n')
writeFileSync(join(PUBLIC, 'llms-full.txt'), out)
console.log(`llms-full.txt: ${(out.length / 1024).toFixed(1)} KB (llms.txt + ${PAGES.length} pages)`)
