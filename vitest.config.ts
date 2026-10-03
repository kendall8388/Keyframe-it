import { defineConfig } from 'vitest/config'

// Test setup: node environment (the engine/export/import layer under test is pure —
// canvas-dependent code paths like buildSpineAtlas/extrudeTile are deliberately NOT tested here).
// Spine-compatibility tests parse our exports with the real @esotericsoftware/spine-core runtime.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'pixelforge-source/tests/**/*.test.mjs'],
    environment: 'node',
  },
})
