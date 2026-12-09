import { describe, expect, it } from 'vitest'
import {
  ForeignStoreError, SCHEMA, STORAGE_KEY, addItem, cleanName, collectionsWith, copyItem, createCollection,
  deleteCollection, emptyState, exportFile, itemIds, mergeCollections, parseState, readState, refreshCards,
  removeItem, renameCollection, update,
} from '../src/store.js'

const A = 'a11b1d80-b600-57d0-8847-691e4f4f087c'
const B = 'b22b1d80-b600-57d0-8847-691e4f4f087c'
const card = { lang: 'en', title: 'Bowl', description: 'A bowl.', picture: null, site: 'ceramics', path: `/item/${A}` }

/** A localStorage stand-in. */
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  }
}

describe('parseState', () => {
  it('starts empty when nothing is stored', () => {
    expect(parseState(null)).toEqual(emptyState())
    expect(emptyState().schema).toBe('mwnf.my-collection/1')
  })

  it('refuses another schema or a text that is not JSON, so the page overwrites nothing', () => {
    expect(() => parseState('{"schema":"mwnf.my-collection/2","collections":[]}')).toThrow(ForeignStoreError)
    expect(() => parseState('not json')).toThrow(ForeignStoreError)
    expect(() => parseState('[]')).toThrow(ForeignStoreError)
  })

  it('keeps unknown fields at every level', () => {
    const stored = { schema: SCHEMA, future: 1, collections: [{ id: 'c1', name: 'A', items: [{ id: A, note: 'x' }], colour: 'red' }] }
    const state = parseState(JSON.stringify(stored))
    expect(state.future).toBe(1)
    expect(state.collections[0].colour).toBe('red')
    expect(state.collections[0].items[0].note).toBe('x')
  })
})

describe('update', () => {
  it('re-reads the stored entry before each change, so another tab\'s change is kept', () => {
    const storage = memoryStorage()
    update(storage, (s) => createCollection(s, 'Mine', { id: 'c1' }))
    // Another tab writes in between.
    const other = readState(storage)
    createCollection(other, 'Theirs', { id: 'c2' })
    storage.setItem(STORAGE_KEY, JSON.stringify(other))
    const { state } = update(storage, (s) => renameCollection(s, 'c1', 'Mine, renamed'))
    expect(state.collections.map((c) => c.name)).toEqual(['Mine, renamed', 'Theirs'])
    expect(JSON.parse(storage.getItem(STORAGE_KEY)).collections).toHaveLength(2)
  })

  it('writes nothing over an entry of another schema', () => {
    const foreign = '{"schema":"mwnf.my-collection/9","collections":[]}'
    const storage = memoryStorage({ [STORAGE_KEY]: foreign })
    expect(() => update(storage, (s) => createCollection(s, 'x'))).toThrow(ForeignStoreError)
    expect(storage.getItem(STORAGE_KEY)).toBe(foreign)
  })

  it('writes nothing when the storage is full', () => {
    const storage = memoryStorage()
    storage.setItem = () => {
      const error = new Error('full')
      error.name = 'QuotaExceededError'
      throw error
    }
    expect(() => update(storage, (s) => createCollection(s, 'x'))).toThrow(/full/)
  })
})

describe('collections', () => {
  it('creates, renames and deletes, with a clean one-line name', () => {
    const s = emptyState()
    const id = createCollection(s, '  Ceramics\n of Egypt ', { id: 'c1', now: new Date('2026-12-09T10:00:00Z') })
    expect(s.collections[0]).toEqual({ id: 'c1', name: 'Ceramics of Egypt', created: '2026-12-09T10:00:00.000Z', items: [] })
    expect(() => createCollection(s, '   ')).toThrow()
    expect(renameCollection(s, id, 'Pottery')).toBe(true)
    expect(renameCollection(s, id, ' ')).toBe(false)
    expect(s.collections[0].name).toBe('Pottery')
    expect(deleteCollection(s, id)).toBe(true)
    expect(s.collections).toEqual([])
    expect(cleanName('x'.repeat(500))).toHaveLength(120)
  })
})

describe('items', () => {
  const withTwo = () => {
    const s = emptyState()
    createCollection(s, 'One', { id: 'c1' })
    createCollection(s, 'Two', { id: 'c2' })
    return s
  }

  it('adds an item once per collection, dated, and says where it already is', () => {
    const s = withTwo()
    const now = new Date('2026-12-09T10:00:00Z')
    expect(addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'en', card }, now)).toBe('added')
    expect(addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'en', card }, now)).toBe('exists')
    expect(addItem(s, 'nope', { id: A, site: 'ceramics', lang: 'en', card }, now)).toBe('missing')
    expect(s.collections[0].items).toEqual([{ id: A, site: 'ceramics', lang: 'en', added: '2026-12-09', card }])
    expect(collectionsWith(s, A).map((c) => c.name)).toEqual(['One'])
  })

  it('refuses a reference that is not a UUID, a slug and a language', () => {
    const s = withTwo()
    expect(() => addItem(s, 'c1', { id: 'mwnf3:objects:1', site: 'ceramics', lang: 'en' })).toThrow()
    expect(() => addItem(s, 'c1', { id: A, site: 'https://evil.test', lang: 'en' })).toThrow()
    expect(() => addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'english' })).toThrow()
  })

  it('removes, copies and moves an item, with its unknown fields', () => {
    const s = withTwo()
    addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'en', card })
    addItem(s, 'c1', { id: B, site: 'ceramics', lang: 'en', card })
    s.collections[0].items[0].note = 'mine'
    expect(copyItem(s, 'c1', 'c2', A)).toBe('done')
    expect(s.collections[1].items[0].note).toBe('mine')
    expect(copyItem(s, 'c1', 'c2', A)).toBe('exists')
    expect(copyItem(s, 'c1', 'c2', B, { move: true })).toBe('done')
    expect(s.collections[0].items.map((i) => i.id)).toEqual([A])
    expect(s.collections[1].items.map((i) => i.id)).toEqual([A, B])
    expect(removeItem(s, 'c2', A)).toBe(true)
    expect(itemIds(s)).toEqual([A, B])
  })

  it('refreshes every copy of a card', () => {
    const s = withTwo()
    addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'en', card })
    addItem(s, 'c2', { id: A, site: 'ceramics', lang: 'en', card })
    const fresh = { ...card, title: 'Bowl with birds' }
    expect(refreshCards(s, new Map([[A, fresh]]))).toBe(2)
    expect(refreshCards(s, new Map([[A, fresh]]))).toBe(0)
    expect(s.collections.every((c) => c.items[0].card.title === 'Bowl with birds')).toBe(true)
  })
})

describe('export and merge', () => {
  it('exports the whole entry, unknown fields included, as my-collection-YYYY-MM-DD.json', () => {
    const s = { ...emptyState(), future: true }
    const file = exportFile(s, new Date(2026, 11, 9))
    expect(file.name).toBe('my-collection-2026-12-09.json')
    expect(JSON.parse(file.text)).toEqual(s)
  })

  it('adds to mine: new collections whole, items a known collection lacks', () => {
    const s = emptyState()
    createCollection(s, 'One', { id: 'c1' })
    addItem(s, 'c1', { id: A, site: 'ceramics', lang: 'en', card })
    mergeCollections(s, [
      { id: 'c1', name: 'One', items: [{ id: A, site: 'x', lang: 'en' }, { id: B, site: 'ceramics', lang: 'fr' }] },
      { id: 'c9', name: 'Nine', items: [] },
    ])
    expect(s.collections.map((c) => c.id)).toEqual(['c1', 'c9'])
    expect(s.collections[0].items.map((i) => [i.id, i.site])).toEqual([[A, 'ceramics'], [B, 'ceramics']])
  })
})
