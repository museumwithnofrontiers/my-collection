import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeMessages } from '@museumwnf/viewer-core'
import { mountSite } from '@museumwnf/viewer-core/testing'
import { catalogues as sharedTexts } from '@museumwnf/viewer-i18n/mycollection'
import ownTexts from '../locales/en.json'
import config from '../src/dataset.config.js'
import { SEARCH_ROUTE } from '../src/lookup.js'
import { SCHEMA, STORAGE_KEY } from '../src/store.js'

const messages = mergeMessages(sharedTexts, { en: ownTexts })
const sites = { sites: [{ slug: 'islamicart', name: 'Discover Islamic Art', origin: 'https://museumwithnofrontiers.github.io/islamicart' }] }

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

/** Two saved items, each with its saved card copy. The lookup is kept for the page's life, so each test has its own ids. */
function save(a, b) {
  const copy = (id, title) => ({ lang: 'en', title, description: `${title}, saved.`, picture: null, site: 'islamicart', path: `/item/${id}` })
  const items = [a, b].map((id, i) => ({ id, site: 'islamicart', lang: 'en', added: '2026-12-11', card: copy(id, `Saved ${i + 1}`) }))
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: SCHEMA, collections: [{ id: 'c1', name: 'Favourites', created: '2026-12-11T00:00:00.000Z', items }] }))
  window.dispatchEvent(new window.StorageEvent('storage', { key: null }))
}

function stubRoute(answer) {
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (String(url).endsWith('/data/sites.json')) return { ok: true, json: async () => sites }
    if (url === SEARCH_ROUTE) return answer(JSON.parse(init.body))
    return { ok: false, status: 404 }
  }))
}

const hit = (id) => ({
  id,
  picture: 'https://inventory.example/pub/a.jpg',
  languages: ['en'],
  sites: [{ site: 'islamicart', path: `/item/${id}`, name: 'Discover Islamic Art', url: 'https://evil.test/#/x' }],
  texts: { en: { name: '*Bowl*', summary: 'A bowl from the index.' } },
})

async function mountHome() {
  const site = await mountSite(config, messages)
  await vi.waitFor(() => expect(site.host.querySelectorAll('.mc-card')).toHaveLength(2), { timeout: 15000 })
  return site
}
const titles = (host) => [...host.querySelectorAll('.mc-card__title')].map((e) => e.textContent.trim())

describe('the cards on the home page', () => {
  it('a full answer: every card from the index, its address rebuilt from sites.json', async () => {
    const [a, b] = ['10000000-0000-5000-8000-000000000001', '10000000-0000-5000-8000-000000000002']
    save(a, b)
    stubRoute(() => ({ ok: true, json: async () => ({ hits: [hit(a), hit(b)] }) }))
    const { app, host } = await mountHome()
    await vi.waitFor(() => expect(titles(host)).toEqual(['Bowl', 'Bowl']))
    expect(host.querySelector('.mc-card__description').textContent).toBe('A bowl from the index.')
    const href = host.querySelector('.mc-card__open a').getAttribute('href')
    expect(href).toBe(`https://museumwithnofrontiers.github.io/islamicart/#/en/item/${a.slice(-8)}`)
    expect(host.querySelector('.mc-card--gone')).toBeNull()
    app.unmount()
  }, 20000)

  it('a partial answer: an id the index does not return shows its saved copy', async () => {
    const [a, b] = ['20000000-0000-5000-8000-000000000001', '20000000-0000-5000-8000-000000000002']
    save(a, b)
    stubRoute(() => ({ ok: true, json: async () => ({ hits: [hit(a)] }) }))
    const { app, host } = await mountHome()
    await vi.waitFor(() => expect(titles(host)).toEqual(['Bowl', 'Saved 2']))
    expect(host.querySelectorAll('.mc-card--gone')).toHaveLength(1)
    expect(host.querySelector('.mc-card--gone .mc-card__description').textContent).toBe('Saved 2, saved.')
    app.unmount()
  }, 20000)

  it.each([
    ['no answer (network error)', '3', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an answer of 429', '4', () => ({ ok: false, status: 429, json: async () => ({}) })],
  ])('%s: every saved copy, and a note', async (_, n, answer) => {
    const [a, b] = [`${n}0000000-0000-5000-8000-000000000001`, `${n}0000000-0000-5000-8000-000000000002`]
    save(a, b)
    stubRoute(answer)
    const { app, host } = await mountHome()
    await vi.waitFor(() => expect(host.textContent).toContain(ownTexts['mycollection.lookup.offline']))
    expect(titles(host)).toEqual(['Saved 1', 'Saved 2'])
    expect(host.querySelector('.mc-card--gone')).toBeNull()
    app.unmount()
  }, 20000)
})
