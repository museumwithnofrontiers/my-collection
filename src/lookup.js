import { LANGUAGE, SLUG, UUID } from './store.js'

// The card lookup (inventory-app #2427): this site's own copy of its
// package's `lookup/<00-ff>.json` and `sites.json`, published with its pages
// under data/ (vite.config.js). It is the only source of a card: a link that
// adds an item carries its reference only.
//
//   lookup/<first two hex characters of the id>.json
//     { schema, items: { <id>: { picture, sites: [{ site, path }], texts: { <lang>: { name, description } } } } }
//   sites.json
//     { sites: [{ slug, name, origin, item_path, … }] }
//
// A page's address is rebuilt from sites.json (`<origin>/#<path>`): never
// taken from anywhere else.

export class LookupUnavailableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LookupUnavailableError'
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const ROUTE = (path) => typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')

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

/**
 * A lookup client over `fetch`, reading `<base>sites.json` and
 * `<base>lookup/<xx>.json`, each file once.
 */
export function createLookup(base, fetchImpl = (...args) => fetch(...args)) {
  const files = new Map()
  let sitesPromise = null

  async function getJson(path) {
    let response
    try {
      response = await fetchImpl(`${base}${path}`, { cache: 'no-cache' })
    } catch (error) {
      throw new LookupUnavailableError(`${path}: ${error?.message ?? error}`)
    }
    if (!response.ok) throw new LookupUnavailableError(`${path}: HTTP ${response.status}`)
    try {
      return await response.json()
    } catch {
      throw new LookupUnavailableError(`${path}: not JSON`)
    }
  }

  /** Every site by slug: `{ name, origin }`, origins checked as plain https addresses. */
  function sites() {
    sitesPromise ??= getJson('sites.json')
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

  function file(prefix) {
    if (!files.has(prefix)) {
      files.set(
        prefix,
        getJson(`lookup/${prefix}.json`).catch((error) => {
          files.delete(prefix)
          throw error
        })
      )
    }
    return files.get(prefix)
  }

  /** The lookup entry of an id; null when the lookup doesn't hold it. Throws LookupUnavailableError when it can't be read. */
  async function entry(id) {
    if (!UUID.test(String(id))) return null
    const items = (await file(id.slice(0, 2)))?.items
    return isObject(items) && isObject(items[id]) ? items[id] : null
  }

  /** The entries of many ids (id → entry, or null when gone), reading each file once. */
  async function entries(ids) {
    const out = new Map()
    await Promise.all(ids.map(async (id) => out.set(id, await entry(id))))
    return out
  }

  return { sites, entry, entries }
}

/** Whether `lang` is a language code a link may carry. */
export const isLanguage = (lang) => LANGUAGE.test(String(lang ?? ''))
