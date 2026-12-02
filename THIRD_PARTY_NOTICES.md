# Third-party notices

Keyframe.it-authored code and original assets use MIT except where a file has a
separate notice. Dependencies and vendor code retain their own terms. This file
is an inventory, not a replacement for those license texts.

## Browser vendor files

| Component | Included files | License and notice |
| --- | --- | --- |
| Three.js r160 | `meshforge-source/vendor/three.module.js`, accompanying `jsm/` modules | MIT; `third-party/licenses/three-r160-MIT.txt` |
| fflate 0.6.9 | `vendor/jsm/libs/fflate.module.js` | MIT; `third-party/licenses/fflate-0.6.9-MIT.txt` |
| meshoptimizer 1.3 | `vendor/jsm/libs/meshopt_simplifier.module.js`, including its embedded WASM | MIT; `third-party/licenses/meshoptimizer-1.3-MIT.txt` |
| xatlas / xatlasjs 0.2.0 | `vendor/jsm/libs/xatlas*.js`, `xatlas.wasm` | MIT; adjacent `xatlas.LICENSE.txt` and `third-party/licenses/xatlasjs-0.2.0-MIT.txt` |
| N8AO 2.0.1 | `vendor/jsm/libs/N8AO.module.js` | The upstream package's CC0 dedication is included in `third-party/licenses/N8AO-2.0.1-LICENSE.txt` and the adjacent license. Preserve the original header, including its CC0/ISC description. |

Paths beginning with `vendor/` above are relative to `meshforge-source/`.
Three imports are rewritten for the browser build. The xatlas module header
records environment-neutral initialization and CSP closure changes. The N8AO
header records that unused postprocessing-package imports were stubbed. Keep
these modification notices. Exact notice download URLs and SHA-256 hashes are
recorded in `release/license-sources.json`.

## Quad remesher binary

`meshforge-source/vendor/quadmesh/quadmesh.wasm` is a composite binary with its own
adjacent `LICENSES.txt`. The root MIT license does not replace its component terms:

- Instant Meshes: BSD, full text in the adjacent notice.
- xatlas: MIT, full text in the adjacent notice.
- Eigen 3.3.7: MPL-2.0; declared built with `EIGEN_MPL2_ONLY`. See
  `third-party/licenses/Eigen-3.3.7-MPL-2.0.txt` and [the source notice](third-party/SOURCE-NOTICE.md).
- pcg32: Apache-2.0 as identified by the shipped binary notice. The full Apache
  text is in `third-party/licenses/Apache-2.0.txt`. The historical upstream URL is
  unavailable; exact revision remains a provenance follow-up.
- dset: zlib, full text in the adjacent notice.
- Zig's WASI libc/libc++: the shipped notice identifies MIT / Apache-2.0 with
  LLVM exception. Apache/LLVM texts are included under `third-party/licenses/`.

The complete original remesher build recipe and exact toolchain revisions are
not in this checkout. The wrapper remains available, and the declared upstream
Eigen source is supplied, but **the binary is not currently reproducible from this
repository alone**. This limitation must not be represented as a reproducible MIT
implementation of every remesher component. Preserve the existing binary notice.

## Installed dependencies

Both npm lockfiles preserve dependency identities, versions and license metadata.
The generated `release/dependency-licenses.json` inventories all locked packages,
including optional platform packages. Preserve their licenses when distributing
copies, bundles, containers or binaries; a metadata inventory alone is not a full
binary-distribution notice bundle.

The `sharp` image-processing build tool includes libvips and platform packages
with LGPL and other component notices. They are build dependencies, not a blanket
license change to generated artwork or to the Studio. The individual installed
packages contain their applicable notices. Lightning CSS, when installed, uses
MPL-2.0; retain its source and notice obligations when redistributing that tool.

## Official Spine runtime interoperability

The editor's own engine and `src/runtime.ts` are Keyframe code. The installed
`@esotericsoftware/spine-core` package is used by interoperability tests through
`src/testkit.ts`. Generated Spine preview HTML can load `pixi-spine` or
`@esotericsoftware/spine-pixi-v8` from a CDN. Those runtime libraries are not
relicensed by this project's MIT license.

The locked spine-core package carries an April 5, 2025 license, reproduced in
`third-party/licenses/Spine-core-4.2.119.txt`. Review the exact version's terms and
Esoteric's requirements before using or distributing official runtime-based
tests/players. Current terms may differ; the audit does not assume newer terms
apply retroactively. Exporting a file format is distinct from incorporating a
licensed implementation of its runtime.

- [Spine runtime licensing](https://esotericsoftware.com/spine-runtimes-license)
- [Spine editor licensing](https://esotericsoftware.com/spine-editor-license)
- [Mozilla MPL source obligations](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)
