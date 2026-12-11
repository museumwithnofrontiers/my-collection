import { computed, ref, watch } from 'vue'
import { useLocale } from '@museumwnf/viewer-core'
import { cardOf, createLookup, pageUrl } from './lookup.js'
import { itemIds, refreshCards } from './store.js'
import { useStore } from './useStore.js'

// The cards: shown at once from the copy each saved item keeps, then
// refreshed from the search route in the visitor's language (inventory-app
// #2427, #3036). An id the index doesn't return is "no longer available",
// shown with its copy. When the route doesn't answer (no network, an error,
// 429), the copies are shown as they are.

/** Where sites.json is: this site's data/ (public/data/). */
export const DATA_URL = `${import.meta.env.BASE_URL}data/`

let lookup = null
export function useLookup() {
  lookup ??= createLookup(DATA_URL)
  return lookup
}


export function useCards() {
  const { state, change } = useStore()
  const locale = useLocale()
  const lookup = useLookup()
  const sites = ref(new Map())
  /** id → lookup entry, or null when the index doesn't return it. */
  const entries = ref(new Map())
  /** 'loading', 'ready' or 'offline'. */
  const status = ref('loading')

  async function refresh() {
    const ids = itemIds(state.value)
    try {
      const [siteList, found] = await Promise.all([lookup.sites(), lookup.entries(ids, locale.value)])
      sites.value = siteList
      entries.value = found
      status.value = 'ready'
      // Keep the copies up to date, in the language they are shown in now.
      const cards = new Map()
      for (const collection of state.value.collections) {
        for (const item of collection.items) {
          const entry = found.get(item.id)
          if (entry) cards.set(item.id, cardOf(entry, locale.value, item.site))
        }
      }
      if ([...cards.values()].some(Boolean)) change((s) => refreshCards(s, cards))
    } catch {
      status.value = 'offline'
    }
  }

  watch([locale, () => itemIds(state.value).join()], refresh, { immediate: true })

  /** What a saved item shows: its card, its page's address, its site's name, whether it is gone. */
  function view(item) {
    const entry = entries.value.get(item.id)
    const gone = status.value === 'ready' && entries.value.has(item.id) && entry === null
    const card = (entry && cardOf(entry, locale.value, item.site)) || item.card || null
    const site = card?.site ?? null
    return {
      card,
      gone,
      url: !gone && site ? pageUrl(sites.value, site, card.path) : null,
      siteName: site ? (sites.value.get(site)?.name ?? null) : null,
    }
  }

  return { status: computed(() => status.value), sites, view, refresh }
}
