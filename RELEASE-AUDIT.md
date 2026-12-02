# MIT release audit — December 2, 2026

**Decision:** release Keyframe.it-authored code and owner-cleared original assets
under MIT, preserving third-party licenses and the limitations below. This is an
initial release audit, not a legal opinion or a comprehensive penetration test.

## Scope and evidence

- Source baseline: `5122cbfc8b87ada83da56a84ecc018c20ff1dda2`, after fetching the
  current GitHub refs. All 271 reachable commits were scanned. The release adds
  documentation and audited dependency updates on top of that baseline.
- Gitleaks 8.30.1 was obtained from the official release and its archive SHA-256
  was checked against the publisher's checksums. History used `--log-opts=--all`;
  a separate scan checked an isolated tracked-file snapshot, with archive and
  decoding depth 2. Reports were redacted and kept outside the repository.
- Two generic-key matches were manually classified as deliberately public:
  IndexNow's domain-verification value and Web3Forms' browser form destination.
  Exact historical fingerprints, with explanations, are in `.gitleaksignore`.
  No unresolved provider/account credential matches were found in this scope.
- The owner explicitly confirmed ownership and authorized release of all bundled
  original sample art, models, Crew illustrations and advertising assets.
- All locked npm packages and primary original asset groups are inventoried in
  `release/dependency-licenses.json` and `release/asset-inventory.json`.
- Source/download URLs and hashes for collected notices and the Eigen source
  archive are in `release/license-sources.json`. Sanitized security results are
  in `release/security-summary.json`.

GitHub Actions logs, issue attachments, external service accounts, browser-local
projects and other repositories were not comprehensively security-audited. Git
history includes the owner's original author metadata; it was not rewritten.

## Completed release preparation

- Added root MIT license, explicit license scope and original asset licensing.
  Sprout Bot keeps its existing CC0 dedication.
- Preserved separate third-party terms and added complete applicable notice
  texts for the identified vendor packages and compiled components.
- Included the upstream Eigen 3.3.7 source archive named by the remesher notice.
- Recovered the original remesher C++ wrappers, dependency patches, shims and
  build recipe from the nested original MeshForge project. Added a pinned,
  checksum-verified Studio build and reproduced the shipped WASM byte-for-byte
  with Zig 0.16.0 on Windows. See the recovery validation below.
- Added contributor instructions, private security reporting, example environment
  configuration and ignores for deployment credentials/private audit artifacts.
- Updated the README for all four tools, current setup, licenses and fork setup.
  Removed the obsolete proprietary-editor description from launch material.
- Applied compatible security patches, upgraded the vulnerable PSD parser/build
  tools, and added a targeted compatible-major Zod override for a vulnerable
  transitive pin in `@vercel/cli-config`.
- Updated the build configuration for Vite 8 and CI to Node.js 24 with read-only
  repository permissions. Explicit esbuild is retained for the project's own
  standalone runtime/page generation.
- An explicitly blank feedback key now disables delivery consistently in both
  the editor and generated community pages, including values in `.env.local`.
- Corrected one older atlas browser fixture to await the documented editor
  `ready()` state; the pixel-fidelity assertions were retained.

## Validation

| Check | Result |
| --- | --- |
| Root npm advisory audit after patches | 0 reported vulnerabilities |
| MCP npm advisory audit after patches | 0 reported vulnerabilities |
| Editor/unit tests | 216 passed; 24 fixture-dependent tests skipped |
| MCP connector tests | 14 passed |
| Node schema/community/asset/share checks | 30 passed |
| Production browser suite | 75 passed |
| Production build and schema validation | Passed |

Automated tests used fresh browser contexts and mocked feedback/share delivery.
They did not send real messages or start paid model generations. Advisory results
are a point-in-time check and do not establish that every dependency is risk-free.

### Remesher recovery validation (December 2, 2026)

The initial audit missed the nested original `meshforge/tools/quadmesh/` directory.
All nine recovered files are now included, with the original README/build recipe
preserved separately. [release/remesher-source.json](release/remesher-source.json)
records their exact hashes, pinned upstream archives, compiler checksum and build
result. No environment files, user projects or unrelated original-repo changes
were imported. The standalone Python-server repository remains separate from the
Studio browser edition.

| Check | Result |
| --- | --- |
| Recovered files against originals | All nine identical |
| Recovered-source credential scan | 0 matches |
| Pinned source archive checksums / patches | Passed; both patches apply without fuzz |
| Zig 0.16.0 Windows compiler archive | Official SHA-256 verified |
| Full WASM rebuild | Passed; 663,139 bytes, SHA-256 identical to original and shipped binaries |
| Ordinary/adaptive remesh and UV checks | Passed for both shipped and rebuilt modules |

The application's checked-in binary was left unchanged. The historical recipe
did not name exact dependency commits or the Zig patch version; the new pinned
recipe provides an environment that demonstrably recreates the shipped bytes.
Cross-platform build determinism and other compiler versions were not tested.

## Remaining follow-ups and distribution boundaries

1. **Official Spine runtimes:** the editor's own engine/player are Keyframe code.
   Official runtime interoperability tests and generated CDN previews have
   separate Esoteric terms. The installed package's April 2025 notice is included;
   this audit does not assume newer terms apply retroactively or that MIT
   supersedes either version. Review the terms for a particular runtime use.
2. **Independent deployments:** forks need their own domains, canonical/schema
   URLs, server origin checks, feedback destinations, infrastructure and keys.
   The license does not imply an official service or supporter endorsement.
3. **Dependency maintenance:** remove the Zod override once the upstream pin is
   patched; keep checking both lockfiles. Preserve third-party notices when
   distributing dependencies, standalone players or containers.

Useful primary references:

- https://choosealicense.com/licenses/mit/
- https://docs.web3forms.com/getting-started/faq
- https://www.indexnow.org/documentation
- https://www.mozilla.org/en-US/MPL/2.0/FAQ/
- https://esotericsoftware.com/spine-runtimes-license
- https://esotericsoftware.com/spine-editor-license
- https://github.com/gitleaks/gitleaks

Regenerate the lockfile/asset inventories with
`node scripts/audit-release-inventory.mjs` after changing dependencies or assets.
Keep raw audit reports and any credentials out of commits.
