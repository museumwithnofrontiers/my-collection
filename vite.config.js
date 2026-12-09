import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { defineViewerConfig } from '@museumwnf/viewer-core/vite'

const viewerConfig = defineViewerConfig({
  dataPackage: '@museumwnf/search-data',
  plugins: [vue(), lookupData()],
})

// The card lookup (inventory-app #2427): the package's sites.json,
// manifest.json and lookup/<00-ff>.json, published with this site's pages
// under data/, so the site reads only its own package. Served from the
// installed package in development. A package without a lookup (before
// search-data 2.1.0) cannot build this site.
function lookupData() {
  const root = dirname(createRequire(import.meta.url).resolve('@museumwnf/search-data/manifest.json'))
  const files = () => {
    if (!existsSync(join(root, 'lookup'))) {
      throw new Error('@museumwnf/search-data has no lookup/: My Collection needs search-data 2.1.0 or later.')
    }
    return ['sites.json', 'manifest.json', ...readdirSync(join(root, 'lookup')).filter((f) => /^[0-9a-f]{2}\.json$/.test(f)).map((f) => `lookup/${f}`)]
  }
  return {
    name: 'my-collection-lookup',
    configureServer(server) {
      const served = new Set(files())
      server.middlewares.use((req, res, next) => {
        const base = server.config.base ?? '/'
        const path = (req.url ?? '').split('?')[0]
        const file = path.startsWith(`${base}data/`) ? path.slice(`${base}data/`.length) : null
        if (!file || !served.has(file)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(readFileSync(join(root, file)))
      })
    },
    generateBundle() {
      for (const file of files()) this.emitFile({ type: 'asset', fileName: `data/${file}`, source: readFileSync(join(root, file)) })
    },
  }
}

export default defineConfig({
  // GitHub Pages serves the site under /<repo>/; the deploy workflow sets
  // BASE_PATH accordingly. Local dev and root deployments use /.
  base: process.env.BASE_PATH ?? '/',
  ...viewerConfig,
  // Vitest runs the unit tests only: the Playwright specs in e2e/ run with
  // `npm run e2e` (e2e.yml), and Vitest cannot load them.
  test: { ...viewerConfig.test, include: ['tests/**/*.test.js'] },
})
