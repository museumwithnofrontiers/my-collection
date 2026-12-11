import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { SEARCH_ROUTE, plainText } from '../src/lookup.js'

// add → collection → export → delete everything → import (inventory-app
// #2427, #3036), on the built site, its cards from the live search route.
// The edge answers CORS for the sites' origin only, not for localhost, so
// the page's requests to the route are passed through Playwright
// (`route.fetch()`), unchanged, and answered with a CORS header: the card
// still comes from the index. The test needs the route to answer.
// The item is the first the index returns that has an English name and
// summary and a site sites.json lists, opened from its first site.
const sites = new Set(JSON.parse(readFileSync(join(import.meta.dirname, '../public/data/sites.json'), 'utf-8')).sites.map((s) => s.slug))
let id, site, title, summary, path

test.beforeAll(async () => {
  const response = await fetch(SEARCH_ROUTE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: '', attributesToRetrieve: ['id', 'sites', 'texts.en.name', 'texts.en.summary'], limit: 50 }),
  })
  expect(response.ok, `the search route answers (HTTP ${response.status})`).toBe(true)
  const hit = (await response.json()).hits.find((h) => h.texts?.en?.name && h.texts.en.summary && sites.has(h.sites?.[0]?.site))
  expect(hit, 'the index returns an item with an English name and summary').toBeTruthy()
  id = hit.id
  site = hit.sites[0].site
  path = hit.sites[0].path
  title = plainText(hit.texts.en.name)
  summary = hit.texts.en.summary
})

test.beforeEach(async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type' }
  await page.route(SEARCH_ROUTE, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const response = await route.fetch()
    return route.fulfill({ response, headers: { ...response.headers(), ...cors } })
  })
})

test('add an item, see it in a collection, export it and import it back', async ({ page }) => {
  await page.goto(`./#/add?site=${site}&id=${id}&lang=en`)
  await expect(page.locator('.mc-card--preview .mc-card__title')).toHaveText(title)
  // The card's description is the item's summary (mwnf.search/3).
  await expect(page.locator('.mc-card--preview .mc-card__description')).toHaveText(summary)
  // Nothing is saved before the visitor clicks Save.
  expect(await page.evaluate(() => window.localStorage.getItem('mwnf.my-collection'))).toBeNull()

  await page.getByPlaceholder('Name of the collection').fill('Favourites')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.mc-saved')).toHaveText('Saved in: Favourites')

  await page.reload()
  await expect(page.locator('.mc-already')).toHaveText('Already in: Favourites')

  await page.getByRole('link', { name: 'See my collections' }).click()
  const collection = page.locator('.mc-collection')
  await expect(collection.locator('.mc-collection__name')).toHaveText('Favourites')
  await expect(collection.locator('.mc-card__title')).toHaveText(title)
  await expect(collection.locator('.mc-card__description')).toHaveText(summary)
  const open = collection.locator('.mc-card__open a')
  await expect(open).toHaveAttribute('href', new RegExp(`^https://[^#]+/#/en${path.replace(id, id.slice(-8))}$`))
  await expect(open).toHaveAttribute('target', '_blank')

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).first().click()])
  expect(download.suggestedFilename()).toMatch(/^my-collection-\d{4}-\d{2}-\d{2}\.json$/)
  const exported = JSON.parse(readFileSync(await download.path(), 'utf-8'))
  expect(exported.schema).toBe('mwnf.my-collection/1')
  expect(exported.collections[0].items[0]).toMatchObject({ id, site, lang: 'en' })

  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page.locator('.mc-collection')).toHaveCount(0)
  await expect(page.getByText('You have no collection yet.')).toBeVisible()

  await page.locator('input[type=file]').setInputFiles(await download.path())
  await expect(page.locator('.mc-import')).toContainText('This file holds: Collections: 1 · Items: 1')
  await page.getByRole('button', { name: 'Replace mine' }).click()
  await expect(collection.locator('.mc-card__title')).toHaveText(title)
})

test('refuses an id the index does not return, and a link with no id', async ({ page }) => {
  await page.goto(`./#/add?site=${site}&id=00000000-0000-5000-8000-000000000000&lang=en`)
  await expect(page.getByRole('alert')).toHaveText('This item cannot be added: no Museum With No Frontiers website shows it.')
  await page.goto('./#/add?site=x&id=javascript:alert(1)&lang=en')
  await expect(page.getByRole('alert')).toHaveText('This link does not name an item.')
})
