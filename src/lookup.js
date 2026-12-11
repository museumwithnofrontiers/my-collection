import { LANGUAGE, SLUG, UUID } from './store.js'

// The card lookup (inventory-app #2427, #3036): the cards come from the
// public search route, the items asked for by full UUID, and the sites from
// this site's own `data/sites.json` (public/data/). A link that adds an item
// carries its reference only.
//
//   POST SEARCH_ROUTE
//     { filter: 'id IN ["<uuid>", …]', attributesToRetrieve: [<card fields>], limit: <ids in the batch> }
//     → { hits: [{ id, picture, sites: [{ site, path, name, url }], languages, texts: { <lang>: { name, summary } } }] }
//   sites.json
//     { sites: [{ slug, name, origin, item_path, … }] }
//
// The request carries item ids only. A page's address is rebuilt from
// sites.json (`<origin>/#<path>`): never taken from the answer's `url`.

/** The public search route (ADR 008, section 4): the only address this site asks besides its own files. */
export const SEARCH_ROUTE = 'https://search.metanull.eu/indexes/items/search'

/** The most ids one request asks for. */
export const BATCH_SIZE = 100

export class LookupUnavailableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LookupUnavailableError'
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const ROUTE = (path) => typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')

/**
 * A text as one line of plain text: Markdown's emphasis, link, heading,
 * quote and list markers and any HTML tag taken out, backslash escapes
 * resolved, white space runs made one space. The words stay as written.
 * The rules of the search exporter's `plainText()` (inventory-app,
 * scripts/exporters/search/src/core/lookup.ts): the index holds the name as
 * written, Markdown included.
 */
export function plainText(value) {
  return String(value ?? '')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?![\w_])/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The language a card is shown in: the one asked for, else English, else the first the item has (as the sites fall back, for the whole record). */
export function cardLanguage(texts, wanted) {
  const languages = Object.keys(texts ?? {}).sort()
  if (languages.includes(wanted)) return wanted
  if (languages.includes('en')) return 'en'
  return languages[0] ?? null
}

/**
 * The card of a lookup entry in `lang`, opened on `site` when it shows the
 * item, else on its home site (the first): `{ lang, title, description,
 * picture, site, path }`. Null when the entry has no text.
 */
export function cardOf(entry, lang, site) {
  if (!isObject(entry)) return null
  const shown = cardLanguage(entry.texts, lang)
  if (!shown) return null
  const text = entry.texts[shown]
  const links = (Array.isArray(entry.sites) ? entry.sites : []).filter((l) => isObject(l) && SLUG.test(l.site) && ROUTE(l.path))
  const link = links.find((l) => l.site === site) ?? links[0] ?? null
  return {
    lang: shown,
    title: String(text?.name ?? ''),
    description: String(text?.description ?? ''),
    picture: typeof entry.picture === 'string' && entry.picture.startsWith('https://') ? entry.picture : null,
    site: link?.site ?? null,
    path: link?.path ?? null,
  }
}

/** A page's address: the site's origin from sites.json, "/#" and the route; null for a site the list doesn't have. */
export function pageUrl(sites, site, path) {
  const entry = sites.get(site)
  if (!entry || !ROUTE(path)) return null
  return `${entry.origin}/#${path}`
}

/** The fields a card needs, in these languages: never the whole document. */
export function cardFields(languages) {
  return ['id', 'picture', 'sites', 'languages', ...languages.flatMap((l) => [`texts.${l}.name`, `texts.${l}.summary`])]
}

/** The request body for a batch of ids (full UUIDs, already checked) in these languages. */
export function searchBody(ids, languages) {
  return {
    filter: `id IN [${ids.map((id) => JSON.stringify(id)).join(', ')}]`,
    attributesToRetrieve: cardFields(languages),
    limit: ids.length,
  }
}

/**
 * A hit as a lookup entry: `{ picture, sites: [{ site, path }], texts: { <lang>: { name, description } }, languages }`.
 * The name is made plain text. The description is the `summary` (plain
 * text, mwnf.search/3), empty when the answer has none: no other field
 * stands in for it.
 */
export function entryOf(hit) {
  const texts = {}
  for (const [lang, text] of Object.entries(isObject(hit.texts) ? hit.texts : {})) {
    if (!LANGUAGE.test(lang) || !isObject(text) || typeof text.name !== 'string') continue
    texts[lang] = { name: plainText(text.name), description: typeof text.summary === 'string' ? text.summary : '' }
  }
  return {
    picture: typeof hit.picture === 'string' ? hit.picture : null,
    sites: (Array.isArray(hit.sites) ? hit.sites : []).filter(isObject).map((l) => ({ site: l.site, path: l.path })),
    texts,
    languages: (Array.isArray(hit.languages) ? hit.languages : []).filter((l) => LANGUAGE.test(String(l))).sort(),
  }
}

/**
 * A lookup client: `<base>sites.json` over `fetch`, read once, and the
 * cards from the search route, at most BATCH_SIZE ids a request.
 */
export function createLookup(base, { route = SEARCH_ROUTE, fetchImpl = (...args) => fetch(...args) } = {}) {
  let sitesPromise = null
  /** `<lang>:<id>` → entry, or null when the index doesn't return the id. */
  const cache = new Map()

  async function readJson(label, request) {
    let response
    try {
      response = await request()
    } catch (error) {
      throw new LookupUnavailableError(`${label}: ${error?.message ?? error}`)
    }
    if (!response?.ok) throw new LookupUnavailableError(`${label}: HTTP ${response?.status}`)
    try {
      return await response.json()
    } catch {
      throw new LookupUnavailableError(`${label}: not JSON`)
    }
  }

  /** Every site by slug: `{ name, origin }`, origins checked as plain https addresses. */
  function sites() {
    sitesPromise ??= readJson('sites.json', () => fetchImpl(`${base}sites.json`, { cache: 'no-cache' }))
      .then((file) => {
        const out = new Map()
        for (const s of Array.isArray(file?.sites) ? file.sites : []) {
          if (!isObject(s) || !SLUG.test(String(s.slug)) || typeof s.origin !== 'string') continue
          let origin
          try {
            origin = new URL(s.origin)
          } catch {
            continue
          }
          if (origin.protocol !== 'https:' || origin.search || origin.hash || origin.username || origin.password) continue
          out.set(s.slug, { name: typeof s.name === 'string' && s.name ? s.name : s.slug, origin: s.origin.replace(/\/+$/, '') })
        }
        return out
      })
      .catch((error) => {
        sitesPromise = null
        throw error
      })
    return sitesPromise
  }

  /** One request per batch of ids: id → entry, for every id the index returns. */
  async function search(ids, languages) {
    const found = new Map()
    const batches = []
    for (let i = 0; i < ids.length; i += BATCH_SIZE) batches.push(ids.slice(i, i + BATCH_SIZE))
    await Promise.all(
      batches.map(async (batch) => {
        const answer = await readJson('search', () =>
          fetchImpl(route, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(searchBody(batch, languages)),
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
          })
        )
        if (!Array.isArray(answer?.hits)) throw new LookupUnavailableError('search: no hits')
        const asked = new Set(batch)
        for (const hit of answer.hits) {
          if (isObject(hit) && asked.has(hit.id)) found.set(hit.id, entryOf(hit))
        }
      })
    )
    return found
  }

  /**
   * The entries of many ids in `lang` (id → entry, or null when the index
   * doesn't return it). The texts asked are the language wanted and
   * English; an item that has neither is asked again in its first language.
   * Throws LookupUnavailableError when the route doesn't answer.
   */
  async function entries(ids, lang) {
    const wanted = [...new Set([isLanguage(lang) ? lang : 'en', 'en'])]
    const key = (id) => `${wanted[0]}:${id}`
    const missing = [...new Set(ids.filter((id) => UUID.test(String(id)) && !cache.has(key(id))))]
    if (missing.length) {
      const found = await search(missing, wanted)
      // Neither the language wanted nor English: the first it has, one request per language.
      const byFirst = new Map()
      for (const [id, entry] of found) {
        const first = entry.languages[0]
        if (!Object.keys(entry.texts).length && first && !wanted.includes(first)) byFirst.set(first, [...(byFirst.get(first) ?? []), id])
      }
      await Promise.all(
        [...byFirst].map(async ([first, group]) => {
          for (const [id, entry] of await search(group, [first])) found.set(id, entry)
        })
      )
      for (const id of missing) cache.set(key(id), found.get(id) ?? null)
    }
    const out = new Map()
    for (const id of ids) out.set(id, cache.get(key(id)) ?? null)
    return out
  }

  /** The entry of one id in `lang`; null when the index doesn't return it. */
  async function entry(id, lang) {
    return (await entries([id], lang)).get(id) ?? null
  }

  return { sites, entry, entries }
}

/** Whether `lang` is a language code a link may carry. */
export function isLanguage(lang) {
  return LANGUAGE.test(String(lang ?? ''))
}
