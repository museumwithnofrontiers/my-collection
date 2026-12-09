import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeMessages } from '@museumwnf/viewer-core'
import { mountSite } from '@museumwnf/viewer-core/testing'
import { catalogues as sharedTexts } from '@museumwnf/viewer-i18n/mycollection'
import ownTexts from '../locales/en.json'
import config from '../src/dataset.config.js'

const messages = mergeMessages(sharedTexts, { en: ownTexts })

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

// The add link a site's item sheet opens (viewer-core's myCollectionAddUrl,
// ADR 009): the item's language as the address's prefix, the full UUID in
// the query. The language may be one this site's interface doesn't offer.
describe('the add link', () => {
  // 5.x names the language as the prefix; a 3.x link named it `?lang=`.
  it.each([
    ['a link', '9fd48483-0b67-5b2a-9c7f-1c6f2d8f7a11', (id) => `#/fa/add?site=islamicart&id=${id}`],
    ['a 3.x link', '3c1a77e0-52d4-5f0e-8b1a-0e6c9d2f4b22', (id) => `#/add?site=islamicart&id=${id}&lang=fa`],
  ])('saves the item in the language %s names, which the interface does not offer', async (_, id, address) => {
    const data = {
      'sites.json': { sites: [{ slug: 'islamicart', name: 'Discover Islamic Art', origin: 'https://museumwithnofrontiers.github.io/islamicart' }] },
      [`lookup/${id.slice(0, 2)}.json`]: {
        items: {
          [id]: {
            texts: { fa: { name: 'کاسه', description: '' }, en: { name: 'Bowl', description: '' } },
            sites: [{ site: 'islamicart', path: `/item/${id}` }],
          },
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const file = Object.keys(data).find((name) => String(url).endsWith(`/${name}`))
      return file ? { ok: true, json: async () => data[file] } : { ok: false, status: 404 }
    }))
    // The page's store re-reads the emptied storage, as when another tab clears it.
    window.dispatchEvent(new window.StorageEvent('storage', { key: null }))
    const { app, host, router } = await mountSite(config, messages, address(id))
    await vi.waitFor(() => expect(host.querySelector('.mc-card--preview')).not.toBeNull(), { timeout: 15000 })
    // The interface negotiated a language it offers; the item is saved in
    // the one the link named.
    expect(router.currentRoute.value.path).toBe('/add')
    const name = host.querySelector('.mc-add__form input[type="text"]')
    name.value = 'Bowls'
    name.dispatchEvent(new window.Event('input'))
    await vi.waitFor(() => expect(host.querySelector('.mc-add__form button').disabled).toBe(false))
    host.querySelector('.mc-add__form').dispatchEvent(new window.Event('submit'))
    await vi.waitFor(() => expect(host.querySelector('.mc-saved')).not.toBeNull())
    const stored = JSON.parse(window.localStorage.getItem('mwnf.my-collection'))
    expect(stored.collections[0].items[0]).toMatchObject({ id, site: 'islamicart', lang: 'fa' })
    // The full UUID stays: it is a command, not a record's address.
    expect(router.currentRoute.value.query.id).toBe(id)
    app.unmount()
  }, 20000)
})
