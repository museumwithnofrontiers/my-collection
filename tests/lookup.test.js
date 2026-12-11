import { describe, expect, it, vi } from 'vitest'
import {
  BATCH_SIZE, LookupUnavailableError, SEARCH_ROUTE, cardLanguage, cardOf, createLookup, entryOf, pageUrl, plainText, searchBody,
} from '../src/lookup.js'

const A = 'a11b1d80-b600-57d0-8847-691e4f4f087c'
const B = 'b22c2e91-c711-58e1-9958-7a2f5f5f198d'
const GONE = 'a1ffffff-b600-57d0-8847-691e4f4f087c'
const ROUTE = 'https://search.example/indexes/items/search'

const entry = {
  picture: 'https://inventory.example/pub/a.jpg',
  sites: [{ site: 'islamicart', path: `/item/${A}` }, { site: 'ceramics', path: `/item/${A}` }],
  texts: { ar: { name: 'زبدية', description: 'وصف' }, en: { name: 'Bowl', description: 'A bowl.' } },
}
const hitOf = (id, texts, extra = {}) => ({
  id,
  picture: 'https://inventory.example/pub/a.jpg',
  sites: [
    { site: 'islamicart', path: `/item/${id}`, name: 'Discover Islamic Art', url: 'https://evil.test/#/x' },
    { site: 'ceramics', path: `/item/${id}`, name: 'Ceramics', url: 'https://evil.test/#/y' },
  ],
  languages: Object.keys(texts),
  texts,
  ...extra,
})
const sitesFile = {
  schema: 'mwnf.search/2',
  sites: [
    { slug: 'ceramics', name: 'Ceramics', origin: 'https://example.org/ceramics' },
    { slug: 'islamicart', name: 'Discover Islamic Art', origin: 'https://example.org/islamicart/' },
    { slug: 'evil', name: 'Evil', origin: 'javascript:alert(1)' },
    { slug: 'Not A Slug', name: 'x', origin: 'https://example.org/x' },
  ],
}

/** A search route over `index` (id → hit): answers `id IN [...]` with the attributes asked for, as Meilisearch does. */
function fakeRoute(index, { status = 200 } = {}) {
  return vi.fn(async (url, init) => {
    if (url === '/base/data/sites.json') return { ok: true, status: 200, json: async () => sitesFile }
    if (url !== ROUTE) return { ok: false, status: 404, json: async () => ({}) }
    if (status !== 200) return { ok: false, status, json: async () => ({ message: 'Too many requests' }) }
    const body = JSON.parse(init.body)
    const ids = JSON.parse(body.filter.replace(/^id IN /, ''))
    const hits = ids.filter((id) => id in index).slice(0, body.limit).map((id) => pick(index[id], body.attributesToRetrieve))
    return { ok: true, status: 200, json: async () => ({ hits }) }
  })
}
function pick(hit, attributes) {
  const out = {}
  for (const attribute of attributes) {
    const [top, lang, field] = attribute.split('.')
    if (!lang) {
      if (top in hit) out[top] = hit[top]
    } else if (hit.texts?.[lang]?.[field] !== undefined) {
      out.texts ??= {}
      out.texts[lang] ??= {}
      out.texts[lang][field] = hit.texts[lang][field]
    }
  }
  return out
}
const searches = (fetchImpl) => fetchImpl.mock.calls.filter(([url]) => url === ROUTE)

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

describe('plainText', () => {
  it('takes Markdown and HTML out of a name, keeping the words as written', () => {
    expect(plainText('*Mosque of the Sultan, Cairo*')).toBe('Mosque of the Sultan, Cairo')
    expect(plainText('**Bowl** with _birds_ and [a link](https://x.test)')).toBe('Bowl with birds and a link')
    expect(plainText('# Title\n> quoted\n- item')).toBe('Title quoted item')
    expect(plainText('Plate <em>with</em>  no. \\# 3')).toBe('Plate with no. # 3')
    expect(plainText('snake_case_name and 2*3*4')).toBe('snake_case_name and 2*3*4')
    expect(plainText('![alt text](https://x.test/a.jpg)')).toBe('alt text')
  })

  it('follows the search exporter on its own cases', () => {
    expect(plainText('**Mill**  \nA water mill.')).toBe('Mill A water mill.')
    expect(plainText('## Title\n> quoted\n- one\n- two')).toBe('Title quoted one two')
    expect(plainText('<p>Bowl</p><script>x</script>')).toBe('Bowl x')
    expect(plainText('2\\*3 is __six__')).toBe('2*3 is six')
    expect(plainText('Table and two chairs (*Peškuns*)')).toBe('Table and two chairs (Peškuns)')
    expect(plainText('2 * 3 * 4, snake_case_name, 5*6')).toBe('2 * 3 * 4, snake_case_name, 5*6')
  })
})

describe('entryOf', () => {
  it('keeps the card fields, the name as plain text and the summary as the description; no summary, no description', () => {
    const e = entryOf(hitOf(A, { en: { name: '*Bowl*', summary: 'A bowl.' }, fr: { name: 'Bol' } }))
    expect(e.texts).toEqual({ en: { name: 'Bowl', description: 'A bowl.' }, fr: { name: 'Bol', description: '' } })
    // The answer's url and name are not kept: the address is rebuilt from sites.json.
    expect(e.sites).toEqual([{ site: 'islamicart', path: `/item/${A}` }, { site: 'ceramics', path: `/item/${A}` }])
  })
})

describe('searchBody', () => {
  it('asks for the ids by full UUID and the card fields only, the limit the batch size', () => {
    expect(searchBody([A, B], ['fr', 'en'])).toEqual({
      filter: `id IN ["${A}", "${B}"]`,
      attributesToRetrieve: ['id', 'picture', 'sites', 'languages', 'texts.fr.name', 'texts.fr.summary', 'texts.en.name', 'texts.en.summary'],
      limit: 2,
    })
  })

  it('is the route the site asks by default', () => {
    expect(SEARCH_ROUTE).toBe('https://search.metanull.eu/indexes/items/search')
  })
})

describe('createLookup', () => {
  it('reads sites.json once, keeping only slugs with plain https origins', async () => {
    const fetchImpl = fakeRoute({})
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    const sites = await lookup.sites()
    expect([...sites.keys()]).toEqual(['ceramics', 'islamicart'])
    expect(pageUrl(sites, 'islamicart', `/item/${A}`)).toBe(`https://example.org/islamicart/#/item/${A}`)
    expect(pageUrl(sites, 'evil', '/x')).toBeNull()
    expect(pageUrl(sites, 'ceramics', '//evil.test')).toBeNull()
    await lookup.sites()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('a full answer: every id has its entry, in one POST that carries the ids only', async () => {
    const fetchImpl = fakeRoute({
      [A]: hitOf(A, { ar: { name: 'زبدية', summary: 'وصف' }, en: { name: '*Bowl*', summary: 'A bowl.' } }),
      [B]: hitOf(B, { en: { name: 'Jug', summary: 'A jug.' } }),
    })
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    const found = await lookup.entries([A, B], 'ar')
    expect(cardOf(found.get(A), 'ar', 'ceramics')).toMatchObject({ lang: 'ar', title: 'زبدية', description: 'وصف', site: 'ceramics', path: `/item/${A}` })
    expect(cardOf(found.get(B), 'ar', 'glass')).toMatchObject({ lang: 'en', title: 'Jug', description: 'A jug.', site: 'islamicart' })
    expect(searches(fetchImpl)).toHaveLength(1)
    const [, init] = searches(fetchImpl)[0]
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('omit')
    expect(JSON.parse(init.body)).toEqual(searchBody([A, B], ['ar', 'en']))
    // Asked again in the same language: from memory.
    await lookup.entries([A], 'ar')
    expect(searches(fetchImpl)).toHaveLength(1)
  })

  it('a partial answer: an id the index does not return is null; an item in neither language is asked in its first', async () => {
    const fetchImpl = fakeRoute({ [A]: hitOf(A, { tr: { name: 'Kase', summary: '' }, de: { name: 'Schale' } }) })
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    const found = await lookup.entries([A, GONE, 'not-a-uuid'], 'fr')
    expect(found.get(GONE)).toBeNull()
    expect(found.get('not-a-uuid')).toBeNull()
    expect(cardOf(found.get(A), 'fr', 'ceramics')).toMatchObject({ lang: 'de', title: 'Schale', description: '' })
    expect(searches(fetchImpl).map(([, init]) => JSON.parse(init.body))).toEqual([
      searchBody([A, GONE], ['fr', 'en']),
      searchBody([A], ['de']),
    ])
  })

  it('asks at most BATCH_SIZE ids a request', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `00000000-0000-5000-8000-${String(i).padStart(12, '0')}`)
    const fetchImpl = fakeRoute(Object.fromEntries(ids.map((id) => [id, hitOf(id, { en: { name: id } })])))
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    const found = await lookup.entries(ids, 'en')
    expect([...found.values()].every(Boolean)).toBe(true)
    expect(searches(fetchImpl).map(([, init]) => JSON.parse(init.body).limit)).toEqual([BATCH_SIZE, BATCH_SIZE, 50])
  })

  it('no answer (network error): the route is unavailable, and is asked again next time', async () => {
    let up = false
    const route = fakeRoute({ [A]: hitOf(A, { en: { name: 'Bowl' } }) })
    const fetchImpl = vi.fn(async (url, init) => {
      if (!up) throw new TypeError('Failed to fetch')
      return route(url, init)
    })
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    await expect(lookup.entries([A], 'en')).rejects.toBeInstanceOf(LookupUnavailableError)
    up = true
    expect((await lookup.entry(A, 'en')).texts.en.name).toBe('Bowl')
  })

  it.each([429, 500])('an answer of %i: the route is unavailable', async (status) => {
    const fetchImpl = fakeRoute({ [A]: hitOf(A, { en: { name: 'Bowl' } }) }, { status })
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    await expect(lookup.entries([A], 'en')).rejects.toThrow(`search: HTTP ${status}`)
  })

  it('asks nothing for no ids', async () => {
    const fetchImpl = fakeRoute({})
    const lookup = createLookup('/base/data/', { route: ROUTE, fetchImpl })
    expect((await lookup.entries([], 'en')).size).toBe(0)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
