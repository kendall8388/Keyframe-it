# MeshForge (browser edition) on keyframe.it.com

This folder is a copy of the MeshForge repo's front end: its `static/` folder plus `assets/`
(the sample model and Meshy's clip list). `scripts/sync-meshforge.mjs` publishes it at
`/meshforge` on every dev/build run (into `public/meshforge/`, which is gitignored).

MeshForge's own repo runs the same front end against a local Python server (`app.py`) that holds
a fal.ai key in `.env`. Here there is no server:

- `js/web/boot.js` (the entry point on this site) answers the app's `/api/...` calls in the page,
  with `js/web/backend.js`, a browser port of `app.py` + `providers.py`.
- Jobs go straight from the visitor's browser to fal.ai with **their own key** (`js/web/key.js`,
  the 🔑 button from `js/web/keyui.js`). Without a key it runs in demo mode with the sample model.
- The library lives in IndexedDB (`js/web/db.js`); `web-sw.js` serves its files to `<img>`,
  texture loads and download links under the same URLs the server uses.
- `js/web/puppeteer.js` adds "Then open in Sprite Puppeteer / PixelForge" to the sprite dialog.
- Result files are fetched from fal's CDN directly; hosts that block that go through
  `api/mf-fetch.js` (an allow-listed download relay; it never sees the key).

To update: change MeshForge in its own repo, then copy `static/` and `assets/` over this folder.
Keep `js/web/providers.js` in step with `providers.py` (models, prices, payloads).

The free quad-remesher's recovered C++ sources, dependency patches, compatibility
shims and pinned build instructions live in [../tools/quadmesh/](../tools/quadmesh/README.md).
Its build is separate from the ordinary site build, which uses the checked-in WASM.
