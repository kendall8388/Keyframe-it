import { defineConfig, type Plugin } from 'vite'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build as esbuild } from 'esbuild'

// Bundles the standalone runtime (src/runtime.ts + its engine deps) into a single
// IIFE string, exposed via `import runtimeSrc from 'virtual:spine-runtime'`. The HTML
// exporter embeds this string verbatim so an exported .html plays with no dependencies.
// Single source of truth: the same engine the editor renders with.
function spineRuntimeBundle(): Plugin {
  const virtualId = 'virtual:spine-runtime'
  const resolvedId = '\0' + virtualId
  return {
    name: 'spine-runtime-bundle',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    async load(id) {
      if (id !== resolvedId) return
      const result = await esbuild({
        entryPoints: [resolve(__dirname, 'src/runtime.ts')],
        bundle: true,
        format: 'iife',
        globalName: 'SpineStudioRuntime',
        platform: 'browser',
        target: 'es2019',
        minify: true,
        write: false,
        legalComments: 'none',
        // the exported script is a classic <script>, where bare `import.meta` is a syntax
        // error — strip the dev-only export hook so it's dead-code-eliminated away.
        define: { 'import.meta.env.DEV': 'false' },
      })
      return `export default ${JSON.stringify(result.outputFiles[0].text)}`
    },
  }
}

export default defineConfig({
  plugins: [react(), spineRuntimeBundle(), {
    name: 'public-clean-urls',
    configureServer(server) { server.middlewares.use((req, _res, next) => {
      if (req.url) { const url = new URL(req.url, 'http://localhost'); if (/^\/(examples(?:\/[a-z-]+)?|learn(?:\/[a-z-]+)?|docs(?:\/[a-z-]+)?|crew|share|studio|shares|updates|showcase|feedback|contribute|spine-alternative|pixi-spine|slot-symbol-animation)$/.test(url.pathname)) req.url = url.pathname + '.html' + url.search; else if (/^\/(sprite-puppeteer|meshforge|pixelforge)\/?$/.test(url.pathname)) req.url = url.pathname.replace(/\/$/, '') + '/index.html' + url.search }
      next()
    }) },
    configurePreviewServer(server) { server.middlewares.use((req, _res, next) => {
      if (req.url) { const url = new URL(req.url, 'http://localhost'); if (/^\/(examples(?:\/[a-z-]+)?|learn(?:\/[a-z-]+)?|docs(?:\/[a-z-]+)?|crew|share|studio|shares|updates|showcase|feedback|contribute|spine-alternative|pixi-spine|slot-symbol-animation)$/.test(url.pathname)) req.url = url.pathname + '.html' + url.search; else if (/^\/(sprite-puppeteer|meshforge|pixelforge)\/?$/.test(url.pathname)) req.url = url.pathname.replace(/\/$/, '') + '/index.html' + url.search }
      next()
    }) },
  }],
  // relative base so the build works at any path (GitHub Pages subdir, Netlify root, file://)
  base: './',
  server: { port: 5173 },
  build: {
    rolldownOptions: {
      input: {
        // the editor app + a standalone runtime sample page (built into dist as player.html)
        main: resolve(__dirname, 'index.html'),
        player: resolve(__dirname, 'player.html'),
      },
    },
  },
})
