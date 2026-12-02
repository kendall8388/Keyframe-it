# Covered source availability

The remesher's shipped notice identifies **Eigen 3.3.7**, compiled with
`EIGEN_MPL2_ONLY`. A copy of the corresponding upstream source distribution is
included at [sources/eigen-3.3.7.tar.gz](sources/eigen-3.3.7.tar.gz). Eigen's files
retain their original notices and licenses; applicable MPL text is also available
in [licenses/Eigen-3.3.7-MPL-2.0.txt](licenses/Eigen-3.3.7-MPL-2.0.txt).

Upstream source:
https://github.com/eigenteam/eigen-git-mirror/tree/3.3.7

Archive SHA-256:
`a8d87c8df67b0404e97bcef37faf3b140ba467bc060e2b883192165b319cea8d`

This source offer follows the version declared by the existing binary notice.
It does not claim that the entire composite WASM binary has been independently
reproduced. The original Instant Meshes/xatlas patches, build recipe and precise
Zig/WASI toolchain revisions are not available in this checkout. Recovering them
is a remaining reproducibility task, documented in the release audit.
