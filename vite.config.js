import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { defineViewerConfig } from '@museumwnf/viewer-core/vite'

// My Collection has no data package (inventory-app #3036): its cards come
// from the public search route and its site list from public/data/sites.json,
// published with its pages under data/. viewer-core still reads a package
// through the `@inventory-data` alias; it points at a folder that holds no
// JSON, so viewer-core finds no manifest and no entity, and the site's own
// `languages` (src/dataset.config.js) apply.
const viewerConfig = defineViewerConfig({
  dataPackage: 'none',
  plugins: [vue()],
})
viewerConfig.resolve.alias['@inventory-data'] = fileURLToPath(new URL('./src/no-data-package', import.meta.url))

export default defineConfig({
  // GitHub Pages serves the site under /<repo>/; the deploy workflow sets
  // BASE_PATH accordingly. Local dev and root deployments use /.
  base: process.env.BASE_PATH ?? '/',
  ...viewerConfig,
  // Vitest runs the unit tests only: the Playwright specs in e2e/ run with
  // `npm run e2e` (e2e.yml), and Vitest cannot load them.
  test: { ...viewerConfig.test, include: ['tests/**/*.test.js'] },
})
