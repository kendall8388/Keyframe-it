// Publishes MeshForge's browser edition at /meshforge.
//
// meshforge-source/ is a copy of the MeshForge repo's front end (static/) plus its assets/
// (sample model, Meshy clip list). On this site there is no Python server: js/web/boot.js answers
// the app's /api calls in the page, jobs go straight from the visitor's browser to fal.ai with
// their own key, and the library lives in IndexedDB (see js/web/*.js and web-sw.js).
// This copies it into public/meshforge/ and adapts it for the site:
//   - <base href> so relative paths resolve at /meshforge/, and the browser-edition entry point
//     (js/web/boot.js) instead of the local server's js/main.js
//   - no executable inline scripts (the theme script moves to js/web/early.js) and no import map: the bare
//     'three' imports are rewritten to file paths, so the page runs under a CSP without
//     'unsafe-inline' (vercel.json, /meshforge rule)
//   - title, description, canonical and social tags; a "← Keyframe.it" link; Vercel Web Analytics
//   - js/web/site.js: the download fallback (api/mf-fetch.js) for result files whose host
//     doesn't allow cross-origin fetches
// Runs from predev and prebuild; public/meshforge/ is generated, so it's gitignored.
// Edit MeshForge in its own repo and copy static/ + assets/ here (see meshforge-source/README.md).
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { schemaScript } from './site-schema.mjs'

const SRC = 'meshforge-source'
const OUT = 'public/meshforge'
const PATH = '/meshforge'
const origin = 'https://www.keyframe.it.com'

if (!existsSync(`${SRC}/index.html`)) {
  console.warn(`MeshForge: ${SRC}/index.html not found, skipping.`)
  process.exit(0)
}

const title = 'MeshForge — image to 3D model, rigged, animated and turned into sprites'
const description =
  'Free browser tool from Keyframe.it: turn a photo or a prompt into a textured 3D model with your own fal.ai key, ' +
  'auto-rig and animate it, then render sprite sheets for Godot, Unity and Sprite Puppeteer. ' +
  'Viewer, retargeting, STL/USDZ/OBJ export and sprite packs work without a key.'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

let html = readFileSync(`${SRC}/index.html`, 'utf8')
const edit = (re, fn, what) => {
  if (!re.test(html)) throw new Error(`sync-meshforge: couldn't find ${what} in ${SRC}/index.html`)
  html = html.replace(re, fn)
}
const head = [
  `<base href="${PATH}/">`,
  `<script src="/theme.js"></script>`,  // the light/dark setting shared by every Keyframe.it Studio page
  `<link rel="stylesheet" href="/studio.css">`,  // Studio family colours and the tool switcher
  `<script defer src="/studio.js"></script>`,
  `<script src="js/web/early.js"></script>`,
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
].join('\n')
edit(/(<meta name="viewport"[^>]*>)/i, (m) => `${m}\n${head}`, 'the viewport <meta>')
edit(/<title>[^<]*<\/title>/i, () => `<title>${esc(title)}</title>`, '<title>')
// the inline theme script: early.js does the same from a file
edit(/<script>\s*\/\/ set the theme before first paint[\s\S]*?<\/script>\s*/i, () => '', 'the inline theme script')
edit(/<link rel="stylesheet" href="\/css\/app\.css">/, () => '<link rel="stylesheet" href="css/app.css">\n<link rel="stylesheet" href="css/web.css">', 'the stylesheet link')
edit(/<script type="importmap">[\s\S]*?<\/script>\s*/i, () => '', 'the import map')
edit(/<script type="module" src="\/js\/main\.js"><\/script>/, () =>
  `<script src="js/web/site.js"></script>\n<script type="module" src="js/web/boot.js"></script>\n<script defer src="/_vercel/insights/script.js"></script>`, 'the main.js script')
edit(/(<span class="tag">[^<]*<\/span>)/, (m) =>
  `${m}\n  <button data-studio-switch="meshforge">Keyframe.it Studio</button>\n  <a class="studio-docs" href="/docs/meshforge" target="_blank" rel="noopener" title="MeshForge docs and FAQ" aria-label="MeshForge docs and FAQ">?</a>`, 'the header tag line')
// Studio family: MeshForge's own tokens mapped onto the shared neutrals and font (its blue accent stays)
html = html.replace('</head>', `<style>:root,:root[data-theme]{--bg:var(--studio-bg);--panel:var(--studio-panel);--panel2:var(--studio-panel-2);--border:var(--studio-line);--text:var(--studio-ink);--muted:var(--studio-muted);--divider:var(--studio-line-2);--hover:var(--studio-panel-2);--hover-border:var(--studio-faint);--popover:color-mix(in srgb,var(--studio-panel) 94%,transparent);--popover-solid:var(--studio-panel);--toast-bg:var(--studio-panel)}body{font-family:var(--studio-font)}</style>\n</head>`)
// JSON-LD is a non-executable data block. Only exempt its exact MIME type as the first
// attribute; every other inline script (including modules and import maps) still fails.
if (/<script\b(?![^>]*\ssrc\s*=)(?!\s+type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json')(?=\s|>))[^>]*>/i.test(html)) {
  throw new Error('sync-meshforge: an executable inline <script> is left in index.html; the /meshforge CSP would block it')
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
for (const d of ['css', 'js', 'vendor', 'assets']) cpSync(`${SRC}/${d}`, `${OUT}/${d}`, { recursive: true })
cpSync(`${SRC}/web-sw.js`, `${OUT}/web-sw.js`)
writeFileSync(`${OUT}/index.html`, html)
writeFileSync(`${OUT}/js/web/site.js`,
  `// written by scripts/sync-meshforge.mjs: result files whose host blocks cross-origin fetches come through this site\nwindow.MESHFORGE_FETCH_PROXY = '/api/mf-fetch?url=';\n`)

// bare 'three' imports -> file paths (no import map, so no inline script)
let rewritten = 0
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { walk(p); continue }
    if (!p.endsWith('.js')) continue
    const src = readFileSync(p, 'utf8')
    const out = src
      .replace(/(from\s*|import\s*\(\s*|import\s+)(['"])three\/addons\//g, `$1$2${PATH}/vendor/jsm/`)
      .replace(/(from\s*|import\s*\(\s*|import\s+)(['"])three\2/g, `$1$2${PATH}/vendor/three.module.js$2`)
    if (out !== src) { writeFileSync(p, out); rewritten++ }
  }
}
walk(`${OUT}/js`)
walk(`${OUT}/vendor`)
console.log(`MeshForge: published ${SRC}/ -> ${OUT}/ (served at ${PATH}; ${rewritten} files had 'three' imports rewritten).`)
