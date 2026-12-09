import { LANGUAGE, SCHEMA, UUID, cleanName } from './store.js'

// An imported file is untrusted: anyone can hand a visitor one. What is kept
// of it is checked here before the visitor sees a summary and chooses to
// replace their collections or add to them (inventory-app #2427).
//
// - The schema must be this page's (`mwnf.my-collection/1`).
// - The file, the number of collections and of items are capped.
// - An item is kept only with an inventory UUID, a site of this site's list
//   (`sites.json`) and a two-letter language; anything else is dropped and
//   counted.
// - A card is kept as text only (title, description, language), capped: its
//   picture and address are dropped, and the next lookup rebuilds them. A
//   card never takes an address or a picture from anything but the lookup.
// - Other fields of a collection or an item are kept as they are, so a file
//   written by a later version of the page comes back whole.

export const FILE_MAX_BYTES = 5 * 1024 * 1024
export const COLLECTIONS_MAX = 500
export const ITEMS_MAX = 20000
const TITLE_MAX = 300
const DESCRIPTION_MAX = 600
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const capped = (value, max) => (typeof value === 'string' ? Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '')

/** The text of an imported card, nothing else; null when it has none. */
function cardText(card) {
  if (!isObject(card)) return null
  const title = capped(card.title, TITLE_MAX)
  if (!title) return null
  const out = { title, description: capped(card.description, DESCRIPTION_MAX) }
  if (typeof card.lang === 'string' && LANGUAGE.test(card.lang)) out.lang = card.lang
  return out
}

/**
 * What an imported file holds, as the page will keep it:
 * `{ ok: true, collections, items, dropped }`, or `{ ok: false, error }` with
 * `error` one of 'size', 'json', 'schema', 'shape', 'tooMany'.
 *
 * @param {string} text the file's content
 * @param {{ sites: Set<string>, size?: number, newId?: () => string, today?: string }} options
 */
export function readImport(text, { sites, size = text.length, newId = () => crypto.randomUUID(), today = new Date().toISOString().slice(0, 10) }) {
  if (size > FILE_MAX_BYTES) return { ok: false, error: 'size' }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, error: 'json' }
  }
  if (!isObject(value) || value.schema !== SCHEMA) return { ok: false, error: 'schema' }
  if (!Array.isArray(value.collections)) return { ok: false, error: 'shape' }
  if (value.collections.length > COLLECTIONS_MAX) return { ok: false, error: 'tooMany' }

  const dropped = { collections: 0, items: 0 }
  const seen = new Set()
  const collections = []
  let items = 0
  for (const raw of value.collections) {
    const name = isObject(raw) ? cleanName(raw.name) : ''
    if (!name || !Array.isArray(raw.items)) {
      dropped.collections++
      continue
    }
    const id = typeof raw.id === 'string' && UUID.test(raw.id) && !seen.has(raw.id) ? raw.id : newId()
    seen.add(id)
    const kept = []
    for (const item of raw.items) {
      const valid =
        isObject(item) &&
        typeof item.id === 'string' && UUID.test(item.id) &&
        typeof item.site === 'string' && sites.has(item.site) &&
        typeof item.lang === 'string' && LANGUAGE.test(item.lang) &&
        !kept.some((k) => k.id === item.id)
      if (!valid) {
        dropped.items++
        continue
      }
      kept.push({
        ...item,
        added: typeof item.added === 'string' && DAY.test(item.added) ? item.added : today,
        card: cardText(item.card),
      })
    }
    items += kept.length
    if (items > ITEMS_MAX) return { ok: false, error: 'tooMany' }
    const created = typeof raw.created === 'string' && !Number.isNaN(Date.parse(raw.created)) ? raw.created : new Date(`${today}T00:00:00Z`).toISOString()
    collections.push({ ...raw, id, name, created, items: kept })
  }
  return { ok: true, collections, items, dropped }
}
