// The visitor's collections (inventory-app #2427): one versioned JSON entry in
// this site's localStorage. Nothing leaves the browser; MWNF keeps nothing.
//
//   localStorage['mwnf.my-collection'] = {
//     schema: 'mwnf.my-collection/1',
//     collections: [
//       { id, name, created, items: [{ id, site, lang, added, card }] },
//     ],
//   }
//
// `card` is a copy of the last lookup result (title, description, picture,
// the site and route that open it), so a card shows at once and while the
// lookup can't be reached. It only ever comes from the lookup.
//
// Rules:
// - Unknown fields, at any level, are kept as they were read: a later
//   version's data survives an older page.
// - Every change re-reads the stored entry first, so two tabs never undo each
//   other's work; the `storage` event refreshes the others (useStore.js).
// - An entry of another schema is never overwritten: the page shows it as
//   unreadable and changes nothing until the visitor deletes it.
//
// Every function here is pure or takes the storage it works on, so the tests
// need no browser.

export const SCHEMA = 'mwnf.my-collection/1'
export const STORAGE_KEY = 'mwnf.my-collection'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const LANGUAGE = /^[a-z]{2}$/

/** The longest collection name kept, in characters. */
export const NAME_MAX = 120

/** A store the page cannot read: another schema, or not JSON. */
export class ForeignStoreError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ForeignStoreError'
  }
}

export function emptyState() {
  return { schema: SCHEMA, collections: [] }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * The state a stored text holds: an empty one for nothing stored, the parsed
 * entry for this schema. Collections and items that are not objects are left
 * out of what the page shows but nothing is rewritten until a change is made.
 * Throws ForeignStoreError for anything else.
 */
export function parseState(text) {
  if (text === null || text === undefined || text === '') return emptyState()
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new ForeignStoreError('The stored collections are not JSON.')
  }
  if (!isObject(value) || value.schema !== SCHEMA) {
    throw new ForeignStoreError(`The stored collections are of schema ${JSON.stringify(value?.schema)}, not ${SCHEMA}.`)
  }
  if (!Array.isArray(value.collections)) value.collections = []
  value.collections = value.collections.filter(isObject)
  for (const collection of value.collections) {
    if (!Array.isArray(collection.items)) collection.items = []
    collection.items = collection.items.filter(isObject)
  }
  return value
}

/** The stored state; throws ForeignStoreError when it is not this page's. */
export function readState(storage) {
  return parseState(storage.getItem(STORAGE_KEY))
}

/**
 * Applies `change` to the state as stored now and writes it back. `change`
 * receives the state and may return a value, which `update` returns. A
 * QuotaExceededError (the browser's storage is full) is thrown as it is,
 * with nothing written.
 */
export function update(storage, change) {
  const state = readState(storage)
  const result = change(state)
  storage.setItem(STORAGE_KEY, JSON.stringify(state))
  return { state, result }
}

/** A collection name as kept: one line, trimmed, at most NAME_MAX characters. */
export function cleanName(name) {
  return Array.from(String(name ?? '').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('')
}

export const findCollection = (state, id) => state.collections.find((c) => c.id === id) ?? null

/** The collections that hold the item. */
export function collectionsWith(state, itemId) {
  return state.collections.filter((c) => c.items.some((item) => item.id === itemId))
}

export function createCollection(state, name, { id = crypto.randomUUID(), now = new Date() } = {}) {
  const clean = cleanName(name)
  if (!clean) throw new Error('A collection needs a name.')
  state.collections.push({ id, name: clean, created: now.toISOString(), items: [] })
  return id
}

export function renameCollection(state, id, name) {
  const collection = findCollection(state, id)
  const clean = cleanName(name)
  if (!collection || !clean) return false
  collection.name = clean
  return true
}

export function deleteCollection(state, id) {
  const before = state.collections.length
  state.collections = state.collections.filter((c) => c.id !== id)
  return state.collections.length < before
}

/**
 * Adds an item to a collection: `{ id, site, lang, card }`, dated today.
 * Returns 'added', 'exists' (the collection holds it already) or 'missing'
 * (no such collection).
 */
export function addItem(state, collectionId, { id, site, lang, card }, now = new Date()) {
  if (!UUID.test(id) || !SLUG.test(site) || !LANGUAGE.test(lang)) throw new Error('Not an item reference.')
  const collection = findCollection(state, collectionId)
  if (!collection) return 'missing'
  if (collection.items.some((item) => item.id === id)) return 'exists'
  collection.items.push({ id, site, lang, added: now.toISOString().slice(0, 10), card })
  return 'added'
}

export function removeItem(state, collectionId, itemId) {
  const collection = findCollection(state, collectionId)
  if (!collection) return false
  const before = collection.items.length
  collection.items = collection.items.filter((item) => item.id !== itemId)
  return collection.items.length < before
}

/**
 * Copies an item, as it is (its unknown fields included), into another
 * collection; with `move`, takes it out of the first. Returns 'done',
 * 'exists' (the target holds it already; a move still takes it out of the
 * source) or 'missing'.
 */
export function copyItem(state, fromId, toId, itemId, { move = false } = {}) {
  const from = findCollection(state, fromId)
  const to = findCollection(state, toId)
  const item = from?.items.find((i) => i.id === itemId)
  if (!from || !to || !item || fromId === toId) return 'missing'
  const exists = to.items.some((i) => i.id === itemId)
  if (!exists) to.items.push(structuredClone(item))
  if (move) from.items = from.items.filter((i) => i.id !== itemId)
  return exists ? 'exists' : 'done'
}

/** Replaces the cached card of every copy of the items in `cards` (id → card). */
export function refreshCards(state, cards) {
  let changed = 0
  for (const collection of state.collections) {
    for (const item of collection.items) {
      const card = cards.get(item.id)
      if (card && JSON.stringify(card) !== JSON.stringify(item.card)) {
        item.card = card
        changed++
      }
    }
  }
  return changed
}

/** Every item id the collections hold, once. */
export function itemIds(state) {
  return [...new Set(state.collections.flatMap((c) => c.items.map((i) => i.id)).filter((id) => UUID.test(id)))]
}

/** The export: the whole stored entry, unknown fields included, and its file name. */
export function exportFile(state, now = new Date()) {
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  return { name: `my-collection-${day}.json`, text: `${JSON.stringify(state, null, 2)}\n` }
}

/**
 * Merges imported collections into the state ("Add to mine"): a collection
 * whose id the state holds already adds the items it lacks; another is added
 * whole.
 */
export function mergeCollections(state, collections) {
  for (const incoming of collections) {
    const current = findCollection(state, incoming.id)
    if (!current) {
      state.collections.push(structuredClone(incoming))
      continue
    }
    for (const item of incoming.items) {
      if (!current.items.some((i) => i.id === item.id)) current.items.push(structuredClone(item))
    }
  }
}
