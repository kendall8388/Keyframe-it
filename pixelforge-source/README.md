# PixelForge

Pictures and animations → pixel art, in the browser. Served at `/pixelforge` on keyframe.it.com
(Keyframe.it Studio). Nothing is uploaded: decoding, conversion and export all run on the page.

## Layout

- `index.html`, `css/app.css`: the page. Light and dark tokens; the shared setting comes from `/theme.js`.
- `js/core/`: the conversion, as plain ES modules. It has no DOM, so it runs in the worker
  (`js/worker.js`), on the page as a fallback, and in Node for tests.
  - `color.js`: sRGB ↔ linear ↔ Oklab, palettes for matching.
  - `resample.js`: layout (fit / crop / stretch / one scale for mixed sizes), area and
    "main colour" shrinking, pixel-grid detection.
  - `filters.js`: Oklab colour adjustments, Kuwahara smoothing, edge-aware background removal.
  - `quantize.js`: histogram, k-means++ in Oklab with kept colours, best-N of a fixed palette.
  - `dither.js`: position-tied ordered dithers (steady in animation), error diffusion,
    smooth-area mask.
  - `cleanup.js`: stray pixels, silhouette nubs and notches, outlines (outside / inside / selout).
  - `pipeline.js`: `run(frames, settings, { animated })` → one palette plus indexed frames. Also
    `DEFAULTS`, `normalize`, `trimRects`, `frameSizer`.
- `js/app/`: the page.
  - `main.js`: state, inspector, history, touch-ups, export, hand-overs.
  - `view.js`: the stage canvas.
  - `io.js`: files, GIFs, sheets with JSON, grid slicing.
  - `gif.js`, `zip.js`, `exporter.js`: output.
  - `handoff.js`: IndexedDB hand-overs, shared with the 2D editor, Sprite Puppeteer and MeshForge.
  - `agent.js`: `window.pixelforge`.
  - `presets.js`: the Looks.
- `tests/core.test.mjs`: Vitest, run with the site's `npm test`.

## Publishing

`scripts/sync-pixelforge.mjs` copies this folder into `public/pixelforge/` (gitignored) on
`predev` and `prebuild`. It adds `<base href>`, the theme script and toggle, meta tags, the
"← Keyframe.it Studio" link and analytics. Edit the tool here, never in `public/pixelforge/`.
`vercel.json` gives `/pixelforge` its own CSP, which allows module workers and Google Fonts.

## Hand-overs

These use IndexedDB `keyframe-handoff`, store `bundles`, key `next`.

- In: `/pixelforge#from-studio` takes kind `pixelforge`, which holds pictures or sheets as PNG + JSON.
  - The editor sends them from Menu → Send to PixelForge.
  - MeshForge sends them from its sprite dialog with "Then open in PixelForge".
- Out: `/sprite-puppeteer#from-keyframe` receives one of two kinds:
  - An animation as kind `sheets`, in `name/pixel/<set>/<sheet>.png` + `.json`, with tags named
    `<move>_<compass>`.
  - A still as kind `image`, which Puppeteer loads ready to rig.
