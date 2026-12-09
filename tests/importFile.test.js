import { describe, expect, it } from 'vitest'
import { COLLECTIONS_MAX, FILE_MAX_BYTES, ITEMS_MAX, readImport } from '../src/importFile.js'

const A = 'a11b1d80-b600-57d0-8847-691e4f4f087c'
const B = 'b22b1d80-b600-57d0-8847-691e4f4f087c'
const C = 'c33b1d80-b600-57d0-8847-691e4f4f087c'
const sites = new Set(['ceramics', 'islamicart'])
const options = { sites, newId: () => 'new-id', today: '2026-12-09' }
const file = (collections, schema = 'mwnf.my-collection/1') => JSON.stringify({ schema, collections })

describe('readImport', () => {
  it('keeps a valid export, unknown fields included', () => {
    const result = readImport(file([{ id: C, name: 'Mine', created: '2026-01-01T00:00:00.000Z', colour: 'red', items: [
      { id: A, site: 'ceramics', lang: 'en', added: '2026-02-03', note: 'x', card: { lang: 'en', title: 'Bowl', description: 'A bowl.' } },
    ] }]), options)
    expect(result.ok).toBe(true)
    expect(result.items).toBe(1)
    expect(result.collections[0]).toMatchObject({ id: C, name: 'Mine', colour: 'red' })
    expect(result.collections[0].items[0]).toEqual({ id: A, site: 'ceramics', lang: 'en', added: '2026-02-03', note: 'x', card: { lang: 'en', title: 'Bowl', description: 'A bowl.' } })
  })

  it.each([
    ['not json', 'json'],
    ['[]', 'schema'],
    [file([], 'mwnf.my-collection/2'), 'schema'],
    [JSON.stringify({ schema: 'mwnf.my-collection/1' }), 'shape'],
  ])('refuses %j (%s)', (text, error) => {
    expect(readImport(text, options)).toEqual({ ok: false, error })
  })

  it('refuses a file over the size cap, too many collections or too many items', () => {
    expect(readImport('{}', { ...options, size: FILE_MAX_BYTES + 1 })).toEqual({ ok: false, error: 'size' })
    const many = Array.from({ length: COLLECTIONS_MAX + 1 }, (_, i) => ({ name: `c${i}`, items: [] }))
    expect(readImport(file(many), options)).toEqual({ ok: false, error: 'tooMany' })
    const items = Array.from({ length: ITEMS_MAX + 1 }, (_, i) => ({ id: `${i.toString(16).padStart(8, '0')}-b600-57d0-8847-691e4f4f087c`, site: 'ceramics', lang: 'en' }))
    expect(readImport(file([{ name: 'big', items }]), options)).toEqual({ ok: false, error: 'tooMany' })
  })

  it('drops and counts an item with no UUID, an unknown site, a bad language or a second copy', () => {
    const result = readImport(file([{ id: C, name: 'Mine', items: [
      { id: A, site: 'ceramics', lang: 'en' },
      { id: 'mwnf3:objects:1', site: 'ceramics', lang: 'en' },
      { id: B, site: 'https://evil.test', lang: 'en' },
      { id: B, site: 'elsewhere', lang: 'en' },
      { id: B, site: 'ceramics', lang: 'javascript:' },
      { id: A, site: 'islamicart', lang: 'fr' },
      'nonsense',
    ] }, { name: '', items: [] }, { name: 'No items' }]), options)
    expect(result.ok).toBe(true)
    expect(result.collections[0].items.map((i) => i.id)).toEqual([A])
    expect(result.dropped).toEqual({ collections: 2, items: 6 })
  })

  it("keeps a card's text only: never an address or a picture from the file", () => {
    const result = readImport(file([{ id: C, name: 'Mine', items: [
      { id: A, site: 'ceramics', lang: 'en', added: 'yesterday', card: { title: '<img src=x onerror=alert(1)>', description: 'd'.repeat(5000), picture: 'https://tracker.test/p.gif', url: 'javascript:alert(1)', site: 'evil', path: '//evil.test' } },
    ] }]), options)
    const item = result.collections[0].items[0]
    expect(item.card).toEqual({ title: '<img src=x onerror=alert(1)>', description: 'd'.repeat(600) })
    expect(item.added).toBe('2026-12-09')
  })

  it('gives a collection a new id when its id is not a UUID or repeats one', () => {
    const result = readImport(file([{ id: 'x', name: 'One', items: [] }, { id: C, name: 'Two', items: [] }, { id: C, name: 'Three', items: [] }]), options)
    expect(result.collections.map((c) => c.id)).toEqual(['new-id', C, 'new-id'])
  })
})
