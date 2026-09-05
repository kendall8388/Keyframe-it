# First edits, exports, checkpoints and sharing

The homepage now leads into `/?example=gem&lesson=gem`: change the gem's middle pose, play the result, and export it. The lesson changes ordinary timeline keys and supports Undo. Lesson progress survives reloads. Quick Start can launch the lesson again in a new project.

Checkpoints beside the project tabs save named, full-quality versions in IndexedDB. Opening one creates a separate project tab. Browser storage is local and can be cleared; project JSON remains the portable backup. Checkpoints are separate from autosave and are never pruned automatically.

Export presets cover Spine 4.2/PixiJS 8, Spine 3.8/legacy PixiJS, generic game-engine sprite sheets, HTML, and GIF. Sprite sheets include frame-coordinate JSON; the sheet preset does not generate a native Godot or Unity project. The export dialog checks missing artwork, duplicate Spine names, inverse masks and large raster exports. An optional 12-pose contact sheet flags empty or edge-touching samples. It is a sampled check, not a guarantee of every frame or runtime compatibility.

Framing now includes deformed/weighted meshes, skin placements, crossfade layers and spring poses, sampled at export frame rate (up to 7200 samples). Spine bake FPS now uses the dialog's value. Weighted FFD is exported in influence-local coordinates and easing is sampled through the editor's deform evaluator. Real Spine 4.2 JSON and binary runtime tests compare exported vertices against the editor.

Hosted shares use `/api/share` and `/s/:id`. The connected public Vercel Blob store authenticates automatically with `BLOB_STORE_ID` and Vercel OIDC; a legacy `BLOB_READ_WRITE_TOKEN` is also supported. All clips and flattened preview artwork are uploaded only after the user opts in. Each share has server-rendered Open Graph metadata with a PNG thumbnail. Social services choose whether/when to show or refresh that thumbnail. Shares are immutable, public to anyone with a link, and have no owner dashboard or revocation UI. An offline fragment-link option remains available.

Uploads are limited to 64 KB compressed snapshot tokens, 2 MB expanded documents, and 400 KB encoded thumbnails. The server revalidates embedded images and document structure, rejects decompression bombs and inappropriate thumbnail headers/dimensions, and uses content-derived IDs for safe retries. A per-instance burst limit supplements the Vercel firewall; it is not a durable, account-wide quota. Monitor Blob usage and configure platform rate limits if public upload volume grows.

The homepage compares the original gem illustration with its finished animation and explains the guided editor workflow. No customer testimonials or user artwork have been invented, and no community posts were sent in this release.

Validation: 134 editor tests, 2 server-upload tests, production build, and browser checks of the guided GIF export, sampled preview, checkpoint persistence and restoration into a separate tab. Live hosted-share verification is performed after deployment.
