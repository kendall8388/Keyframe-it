import { defineConfig } from '@playwright/test'

// E2E smoke suite: drives the PRODUCTION build (dist/ via `vite preview`) through the
// window.keyframe agent API and asserts on real pixels — the class of bug unit tests
// can't see (render regressions, palette bugs, store/UI drift). Run `npm run build` first.
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
