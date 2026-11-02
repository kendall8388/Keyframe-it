// Publishes Sprite Puppeteer (sprite-puppeteer-source/) as a static page at /sprite-puppeteer.
//
// sprite-puppeteer-source/ is the tool's own source tree: plain browser scripts that open straight
// from index.html. This copies the parts a browser needs (index.html, css/, js/) into
// public/sprite-puppeteer/, which Vite ships verbatim, and adapts index.html for the site:
//   - <base href> so its relative css/ and js/ paths resolve whether the URL is
//     /sprite-puppeteer or /sprite-puppeteer/ (Vercel serves both)
//   - title, description, canonical and social tags, so the page is indexable and shareable
//   - a "← Keyframe.it" link in its header, back to the main site
//   - Vercel Web Analytics, so the page shows up next to the editor's traffic
// Not copied: dist/ (single-file build), tools/, README.md and assets/golem.png (the sample golem is
// inlined in js/data/golem.js).
//
// Runs from predev and prebuild; public/sprite-puppeteer/ is generated, so it's gitignored.
// Edit the tool in sprite-puppeteer-source/, never in public/sprite-puppeteer/.
// Its fonts come from Google Fonts, which vercel.json's CSP allows on /sprite-puppeteer only.
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { schemaScript } from './site-schema.mjs'

const SRC = 'sprite-puppeteer-source'
const OUT = 'public/sprite-puppeteer'
const PATH = '/sprite-puppeteer'
const origin = 'https://www.keyframe.it.com'

if (!existsSync(`${SRC}/index.html`)) {
  console.warn(`Sprite Puppeteer: ${SRC}/index.html not found, skipping (the toolbar link will 404).`)
  process.exit(0)
}

const title = 'Sprite Puppeteer — rig, animate and play-test pixel-art sprites'
const description =
  'Free browser tool from Keyframe.it: load a pixel-art sprite, drop a skeleton on it, and play or export walks, attacks and deaths. ' +
  'Aseprite and PSD import, sprite-sheet characters, an arena to play-test in, and exports for Godot, Unity, GameMaker and Spine. Sample golem, orc and knight included.'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

let html = readFileSync(`${SRC}/index.html`, 'utf8')
// Each edit anchors on markup in the tool's index.html. If the tool's markup changes, fail loudly
// rather than ship a page that silently lost its <base> (which would break every script).
const edit = (re, fn, what) => {
  if (!re.test(html)) throw new Error(`sync-sprite-puppeteer: couldn't find ${what} in ${SRC}/index.html`)
  html = html.replace(re, fn)
}

const head = [
  `<base href="${PATH}/">`,
  `<script src="/theme.js"></script>`,  // the light/dark setting shared by every Keyframe.it Studio page
  `<link rel="stylesheet" href="/studio.css">`,  // Studio family colours and the tool switcher
  `<script defer src="/studio.js"></script>`,
  `<meta name="description" content="${esc(description)}">`,
  `<link rel="canonical" href="${origin}${PATH}">`,
  `<meta property="og:type" content="website">`,
  `<meta property="og:site_name" content="Keyframe.it Studio">`,
  `<meta property="og:title" content="${esc(title)}">`,
  `<meta property="og:description" content="${esc(description)}">`,
  `<meta property="og:url" content="${origin}${PATH}">`,
  `<meta property="og:image" content="${origin}/og-image.png">`,
  `<meta name="twitter:card" content="summary_large_image">`,
  `<meta name="puppeteer-events" content="${process.env.PUPPETEER_CUSTOM_EVENTS === '1' ? 'enabled' : 'disabled'}">`,
  schemaScript({ path: PATH, title, description }),
  `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">`,
  `<style>.kf-home{font:500 12px/1 var(--f-mono);color:var(--muted);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:7px 11px;white-space:nowrap}.kf-home:hover{color:var(--ink);border-color:var(--faint)}.kf-home:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.kf-theme{font:16px/1 system-ui;color:var(--muted);background:none;border:1px solid var(--line);border-radius:999px;width:32px;height:28px;cursor:pointer;flex:none}.kf-theme:hover{color:var(--ink);border-color:var(--faint)}</style>`,
].join('\n')

// <base> must come before the first relative URL, so it goes right after the viewport meta
edit(/(<meta name="viewport"[^>]*>)/i, (m) => `${m}\n${head}`, 'the viewport <meta>')
edit(/<title>[^<]*<\/title>/i, () => `<title>${esc(title)}</title>`, '<title>')
edit(
  /(<div class="brand">[\s\S]*?<\/div>)/,
  (m) => `${m}\n    <button data-studio-switch="puppeteer">Keyframe.it Studio</button>`,
  'the header brand',
)
edit(/(<div class="meta" id="meta">[^<]*<\/div>)/, (m) => `${m}\n    <a class="studio-docs" href="/docs/sprite-puppeteer" target="_blank" rel="noopener" title="Sprite Puppeteer docs and FAQ" aria-label="Sprite Puppeteer docs and FAQ">?</a>\n    <button class="kf-theme" type="button" data-theme-toggle aria-label="Switch between light and dark mode">◐</button>`, 'the header meta')
// Studio family: the shared neutrals and font over Sprite Puppeteer's own tokens (its orange accent and
// pixel display font stay). Last in <head> so it wins over css/app.css.
edit(/<\/head>/i, () => `<style>:root,:root[data-theme]{--bg:var(--studio-bg);--panel:var(--studio-panel);--panel-2:var(--studio-panel-2);--ink:var(--studio-ink);--muted:var(--studio-muted);--faint:var(--studio-faint);--line:var(--studio-line);--line-2:var(--studio-line-2);--f-body:var(--studio-font);--f-mono:var(--studio-mono)}</style>\n</head>`, '</head>')
edit(/<\/body>/i, () => `<script src="/sprite-puppeteer-site.js"></script>\n<script defer src="/_vercel/insights/script.js"></script>\n</body>`, '</body>')

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
cpSync(`${SRC}/css`, `${OUT}/css`, { recursive: true })
cpSync(`${SRC}/js`, `${OUT}/js`, { recursive: true })
writeFileSync(`${OUT}/index.html`, html)
console.log(`Sprite Puppeteer: published ${SRC}/ -> ${OUT}/ (served at ${PATH}).`)
