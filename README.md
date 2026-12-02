# Keyframe.it Studio

Four browser tools for game art and animation, available at [keyframe.it.com](https://www.keyframe.it.com/).

- **Keyframe.it:** 2D skeletal animation, image layers, meshes and Spine-format exports.
- **Sprite Puppeteer:** rig sprites, edit animation clips, play-test characters and export for game engines.
- **MeshForge:** view, rig and animate 3D models, then render sprite sheets. Optional AI generation uses your own provider key.
- **PixelForge:** convert pictures and animation to pixel art, adjust palettes and touch up pixels.

The original Python-server edition of MeshForge is also MIT licensed in its own
[audited public repository](https://github.com/kendall8388/meshforge).

Projects and artwork are normally processed and saved locally in the browser. Your Studio brings saved projects, assets, transfers and backups together. Optional AI services, hosted previews and submitted feedback make the network requests described in the app.

## License

Keyframe-authored code and owner-cleared original artwork are **MIT licensed**. Sprout Bot is **CC0**. Third-party dependencies and vendor files retain their own licenses; official Spine runtimes have separate terms.

Read [LICENSE](LICENSE), [LICENSE-SCOPE.md](LICENSE-SCOPE.md), [ASSETS_LICENSE.md](ASSETS_LICENSE.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the [release audit](RELEASE-AUDIT.md). The quad-remesher's recovered C++ sources, patches, shims and pinned build instructions are in [tools/quadmesh](tools/quadmesh/README.md). A Zig 0.16.0 rebuild reproduced the shipped WASM byte-for-byte; [the build record](release/remesher-source.json) documents the checked environment, inputs and smoke tests. Third-party components retain their own terms.

## Run locally

Use **Node.js 24 LTS** (minimum 22.12) and npm.

```sh
npm ci
npm run dev
```

The site starts at http://localhost:5173/. No account or provider key is required for local editing, sample projects, rigging or exports. AI generation requires your own provider account and may incur charges.

For independent deployments, copy `.env.example` to `.env.local` and configure your own services. Its blank feedback key disables feedback delivery. Never commit populated credentials or use a `VITE_` variable for a server secret.

```sh
npm run build
npm run preview
```

`dist/` contains the production site. The normal build generates documentation/pages, starter assets and the served copies of the three additional tools. Edit their source directories, not the generated copies in `public/`.

## Checks

```sh
npm test
npm run test:schema
npm run build
npx playwright install chromium
npm run e2e
```

Some interoperability suites import the official `@esotericsoftware/spine-core` development package. Review its separate license before using those tests; the package is not the editor's own player. Fixture-dependent tests skip when the gitignored fixture files are absent.

MCP connector:

```sh
cd mcp
npm ci
npm test
```

See [mcp/README.md](mcp/README.md) for Claude/other MCP clients and persistent browser profiles. Provider keys and private project/share files must stay out of contributions.

## Deployment and forks

The official site deploys `main` through Vercel. Self-hosted forks should use their own:

- Domain, branding, canonical/schema URLs and advertising decisions. Production URLs are currently configured in `scripts/build-discovery.mjs`, `scripts/site-schema.mjs`, public discovery content and server origin checks.
- Web3Forms feedback destination (`VITE_WEB3FORMS_KEY`). Set an explicitly empty value to disable it; the source includes the official site's public fallback identifier for the official deployment.
- Vercel Blob store for optional hosted shares and feedback attachments (`BLOB_STORE_ID` with supported OIDC configuration, or server-only `BLOB_READ_WRITE_TOKEN`). The local Vite server does not emulate Vercel serverless endpoints.
- Provider keys entered in the browser for optional AI features. Do not bake them into bundles or source.

Update the server origin checks when changing the deployment domain. Keep provider keys and share-management keys private. Vercel custom-event reporting is disabled by default for the Hobby-compatible workflow; no billing upgrade is required to use the Studio.

The license does not imply endorsement of a fork by Keyframe.it, GetQuickSigns or credited supporters.

## Help and contributions

- [Documentation](https://www.keyframe.it.com/docs) and [practical lessons](https://www.keyframe.it.com/learn)
- [CONTRIBUTING.md](CONTRIBUTING.md): source locations, workflow and checks
- [SECURITY.md](SECURITY.md): private security reporting
- [FORMAT.md](FORMAT.md): editable project format
- [Feedback](https://www.keyframe.it.com/feedback) and [support the project](https://buymeacoffee.com/0daygames)
