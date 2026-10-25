// Publishes PixelForge (pixelforge-source/) as a static page at /pixelforge.
//
// pixelforge-source/ is the tool's own source tree: an index.html with ES modules (js/app for the
// page, js/core for the conversion, which also runs in a worker and in Node for tests). This copies
// what a browser needs (index.html, css/, js/) into public/pixelforge/, which Vite ships verbatim,
// and adapts index.html for the site:
//   - <base href> so its relative paths resolve whether the URL is /pixelforge or /pixelforge/
//   - the shared light/dark setting (/theme.js), with a toggle in the header
//   - description, canonical and social tags, so the page is indexable and shareable
//   - a "← Keyframe.it Studio" link in its header, back to the main site
//   - Vercel Web Analytics
// Runs from predev and prebuild; public/pixelforge/ is generated, so it's gitignored.
// Edit the tool in pixelforge-source/, never in public/pixelforge/.
// Its fonts come from Google Fonts, which vercel.json's CSP allows on /pixelforge only.
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { schemaScript } from './site-schema.mjs'

const SRC = 'pixelforge-source'
const OUT = 'public/pixelforge'
const PATH = '/pixelforge'
const origin = 'https://www.keyframe.it.com'

if (!existsSync(`${SRC}/index.html`)) {
  console.warn(`PixelForge: ${SRC}/index.html not found, skipping.`)
  process.exit(0)
}

const title = 'PixelForge — turn pictures and animations into pixel art'
const description =
  'Free browser tool from Keyframe.it Studio: turn a picture, photo, render, GIF or sprite sheet into clean pixel art. ' +
  'Palettes (PICO-8, Endesga, Game Boy or your own), steady flicker-free animation, dithering, outlines, touch-ups, and exports as PNG, GIF and sprite sheets. Nothing is uploaded.'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

let html = readFileSync(`${SRC}/index.html`, 'utf8')
const edit = (re, fn, what) => {
  if (!re.test(html)) throw new Error(`sync-pixelforge: couldn't find ${what} in ${SRC}/index.html`)
  html = html.replace(re, fn)
}

const head = [
  `<base href="${PATH}/">`,
  `<script src="/theme.js"></script>`,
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
  schemaScript({ path: PATH, title, description }),
  `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">`,
  `<style>.kf-home{font:500 12px/1 var(--f-mono);color:var(--muted);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:7px 11px;white-space:nowrap}.kf-home:hover{color:var(--ink);border-color:var(--faint)}.kf-home:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.kf-theme{font:16px/1 system-ui;color:var(--muted);background:none;border:1px solid var(--line);border-radius:999px;width:32px;height:28px;cursor:pointer;flex:none}.kf-theme:hover{color:var(--ink);border-color:var(--faint)}</style>`,
].join('\n')

edit(/(<meta name="viewport"[^>]*>)/i, (m) => `${m}\n${head}`, 'the viewport <meta>')
edit(/<title>[^<]*<\/title>/i, () => `<title>${esc(title)}</title>`, '<title>')
edit(
  /(<div class="brand">[\s\S]*?<\/div>)/,
  (m) => `${m}\n    <button data-studio-switch="pixelforge">Keyframe.it Studio</button>`,
  'the header brand',
)
edit(/(<button class="btn ghost" id="bAI"[^>]*>[^<]*<\/button>)/, (m) => `${m}\n    <a class="studio-docs" href="/docs/pixelforge" target="_blank" rel="noopener" title="PixelForge docs and FAQ" aria-label="PixelForge docs and FAQ">?</a>\n    <button class="kf-theme" type="button" data-theme-toggle aria-label="Switch between light and dark mode">◐</button>`, 'the AI button')
// Studio family: the shared neutrals and font over PixelForge's own tokens (its pink accent and pixel
// display font stay). Last in <head> so it wins over css/app.css.
edit(/<\/head>/i, () => `<style>:root,:root[data-theme]{--bg:var(--studio-bg);--panel:var(--studio-panel);--panel-2:var(--studio-panel-2);--ink:var(--studio-ink);--muted:var(--studio-muted);--faint:var(--studio-faint);--line:var(--studio-line);--line-2:var(--studio-line-2);--f-body:var(--studio-font);--f-mono:var(--studio-mono)}</style>\n</head>`, '</head>')
edit(/<\/body>/i, () => `<script defer src="/_vercel/insights/script.js"></script>\n</body>`, '</body>')

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
cpSync(`${SRC}/css`, `${OUT}/css`, { recursive: true })
cpSync(`${SRC}/js`, `${OUT}/js`, { recursive: true })
writeFileSync(`${OUT}/index.html`, html)
console.log(`PixelForge: published ${SRC}/ -> ${OUT}/ (served at ${PATH}).`)
