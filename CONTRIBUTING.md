# Contributing to Keyframe.it Studio

Fork the repository, make a branch and open a pull request against `main`.
The maintainer reviews proposed changes to the official Studio; merging into
`main` triggers its Vercel deployment. Changes in your fork do not alter the
official site. Use mock providers and delivery services in contribution checks.

Use Node.js 24 LTS and `npm ci`. Run `npm run dev` for the local site, `npm test`
for editor checks, and `npm run build` before proposing a change. Browser checks
use the production build: `npx playwright install chromium`, then `npm run e2e`.
The MCP connector has its own lockfile and tests: `cd mcp`, `npm ci`, `npm test`.

Edit the four tools in their source locations:

- `src/`: the 2D editor, landing-page behavior and shared editor APIs.
- `sprite-puppeteer-source/`, `meshforge-source/`, `pixelforge-source/`: tool sources.
- `content/` and `scripts/site-*.mjs`: documentation and generated page inputs.
- `public/studio*.js`: the shared local project hub, transfers and backups.
- `tools/quadmesh/`: MeshForge remesher C++ wrappers, patches, shims and build instructions.

The build generates public HTML and copies the three tool source directories into
`public/`. Do not edit those generated copies as the source of a change. Include
tracked generated pages when a content change regenerates them.

Keep changes focused. Describe the user-facing problem, resulting behavior and
relevant checks. Include screenshots for visual changes. Tests should verify
meaningful behavior, especially storage failures, file formats and exported pixels.
Preserve the local/no-account workflow and the site's existing four-tool accents.

Use mock delivery for feedback/showcase tests. Do not send test messages, start
paid model jobs, publish artwork, or include provider/share-management keys in a
pull request. See [SECURITY.md](SECURITY.md) for private vulnerability reports.

By contributing, you confirm that you have permission to contribute your work
under the repository's applicable license. Preserve third-party notices and add
the source/license of any dependency or artwork you introduce. The project's MIT
license does not give permission to relicense someone else's software or art.
