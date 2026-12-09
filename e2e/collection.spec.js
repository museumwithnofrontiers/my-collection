import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

// add → collection → export → delete everything → import (inventory-app
// #2427), on the built site with its own lookup. The item is the first the
// built lookup holds, opened from its home site.
const lookupDir = join(import.meta.dirname, '../dist/data/lookup')
const [id, entry] = readdirSync(lookupDir)
  .flatMap((file) => Object.entries(JSON.parse(readFileSync(join(lookupDir, file), 'utf-8')).items))
  .find(([, e]) => e.texts.en)
const site = entry.sites[0].site
const title = entry.texts.en.name

test('add an item, see it in a collection, export it and import it back', async ({ page }) => {
  await page.goto(`./#/add?site=${site}&id=${id}&lang=en`)
  await expect(page.locator('.mc-card--preview .mc-card__title')).toHaveText(title)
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
  const open = collection.locator('.mc-card__open a')
  await expect(open).toHaveAttribute('href', new RegExp(`^https://[^#]+/#${entry.sites[0].path}$`))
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

test('refuses an id the lookup does not hold, and a link with no id', async ({ page }) => {
  await page.goto(`./#/add?site=${site}&id=00000000-0000-5000-8000-000000000000&lang=en`)
  await expect(page.getByRole('alert')).toHaveText('This item cannot be added: no Museum With No Frontiers website shows it.')
  await page.goto('./#/add?site=x&id=javascript:alert(1)&lang=en')
  await expect(page.getByRole('alert')).toHaveText('This link does not name an item.')
})
