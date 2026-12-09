import { defineConfig } from '@playwright/test'

// The end-to-end smoke test (e2e/): the built site, served as GitHub Pages
// serves it, in Chromium. `npm run build` first.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  use: { baseURL: 'http://localhost:4173/my-collection/', acceptDownloads: true },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort --base /my-collection/',
    url: 'http://localhost:4173/my-collection/',
    reuseExistingServer: false,
  },
})
