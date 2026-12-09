import { describe, expect, it, vi } from 'vitest'
import { LookupUnavailableError, cardLanguage, cardOf, createLookup, pageUrl } from '../src/lookup.js'

const A = 'a11b1d80-b600-57d0-8847-691e4f4f087c'
const GONE = 'a1ffffff-b600-57d0-8847-691e4f4f087c'
const entry = {
  picture: 'https://inventory.example/pub/a.jpg',
  sites: [{ site: 'islamicart', path: `/item/${A}` }, { site: 'ceramics', path: `/item/${A}` }],
  texts: { ar: { name: 'زبدية', description: 'وصف' }, en: { name: 'Bowl', description: 'A bowl.' } },
}
const sitesFile = {
  schema: 'mwnf.search/2',
  sites: [
    { slug: 'ceramics', name: 'Ceramics', origin: 'https://example.org/ceramics' },
    { slug: 'islamicart', name: 'Discover Islamic Art', origin: 'https://example.org/islamicart/' },
    { slug: 'evil', name: 'Evil', origin: 'javascript:alert(1)' },
    { slug: 'Not A Slug', name: 'x', origin: 'https://example.org/x' },
  ],
}

function fakeFetch(files) {
  return vi.fn(async (url) => {
    const path = url.replace('/base/data/', '')
    if (!(path in files)) return { ok: false, status: 404, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => files[path] }
  })
}

describe('cardLanguage and cardOf', () => {
  it('shows the card in the language asked, else English, else the first, for the whole record', () => {
    expect(cardLanguage(entry.texts, 'ar')).toBe('ar')
    expect(cardLanguage(entry.texts, 'fr')).toBe('en')
    expect(cardLanguage({ fr: {}, de: {} }, 'it')).toBe('de')
    expect(cardLanguage({}, 'en')).toBeNull()
    expect(cardOf(entry, 'fr', 'ceramics')).toEqual({
      lang: 'en', title: 'Bowl', description: 'A bowl.', picture: 'https://inventory.example/pub/a.jpg', site: 'ceramics', path: `/item/${A}`,
    })
  })

  it('opens on the home site when the site asked does not show the item, and drops a picture that is not https', () => {
    expect(cardOf(entry, 'en', 'glass').site).toBe('islamicart')
    expect(cardOf({ ...entry, picture: 'javascript:x' }, 'en', 'ceramics').picture).toBeNull()
    expect(cardOf({ ...entry, sites: [{ site: 'ceramics', path: '//evil.test' }] }, 'en', 'ceramics').site).toBeNull()
  })
})

describe('createLookup', () => {
  it('reads sites.json once, keeping only slugs with plain https origins', async () => {
    const fetchImpl = fakeFetch({ 'sites.json': sitesFile })
    const lookup = createLookup('/base/data/', fetchImpl)
    const sites = await lookup.sites()
    expect([...sites.keys()]).toEqual(['ceramics', 'islamicart'])
    expect(pageUrl(sites, 'islamicart', `/item/${A}`)).toBe(`https://example.org/islamicart/#/item/${A}`)
    expect(pageUrl(sites, 'evil', '/x')).toBeNull()
    expect(pageUrl(sites, 'ceramics', '//evil.test')).toBeNull()
    await lookup.sites()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('finds an id in its lookup file, reading each file once; an id the file lacks is gone', async () => {
    const fetchImpl = fakeFetch({ 'lookup/a1.json': { schema: 'mwnf.search/2', items: { [A]: entry } } })
    const lookup = createLookup('/base/data/', fetchImpl)
    const found = await lookup.entries([A, GONE])
    expect(found.get(A)).toEqual(entry)
    expect(found.get(GONE)).toBeNull()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe('/base/data/lookup/a1.json')
    expect(await lookup.entry('not-a-uuid')).toBeNull()
  })

  it('says the lookup is unavailable when a file cannot be read, and tries again next time', async () => {
    let up = false
    const fetchImpl = vi.fn(async () => {
      if (!up) throw new TypeError('Failed to fetch')
      return { ok: true, json: async () => ({ items: { [A]: entry } }) }
    })
    const lookup = createLookup('/base/data/', fetchImpl)
    await expect(lookup.entry(A)).rejects.toBeInstanceOf(LookupUnavailableError)
    up = true
    expect(await lookup.entry(A)).toEqual(entry)
  })
})
