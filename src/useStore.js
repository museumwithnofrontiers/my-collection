import { readonly, ref } from 'vue'
import { ForeignStoreError, STORAGE_KEY, emptyState, readState, update } from './store.js'

// The page's one copy of the stored collections, kept in step with the
// browser's storage: re-read before every change (store.js `update`), and
// when another tab writes (the `storage` event).

const state = ref(emptyState())
/** 'ok', 'foreign' (another schema is stored: nothing is changed), 'unavailable' (no storage: a private window may refuse it). */
const status = ref('ok')
/** Set when a write failed because the browser's storage is full. */
const full = ref(false)
let started = false

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function reload() {
  const s = storage()
  if (!s) {
    status.value = 'unavailable'
    return
  }
  try {
    state.value = readState(s)
    status.value = 'ok'
  } catch (error) {
    if (!(error instanceof ForeignStoreError)) throw error
    state.value = emptyState()
    status.value = 'foreign'
  }
}

function start() {
  if (started) return
  started = true
  reload()
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) reload()
  })
  // Ask the browser not to erase the collections under storage pressure. It
  // may say no (Safari's seven-day rule still applies): the page says to
  // export them.
  navigator.storage?.persist?.().catch(() => {})
}

const isQuotaError = (error) => error?.name === 'QuotaExceededError' || error?.code === 22 || error?.code === 1014

/**
 * Applies a change (store.js functions) to the stored collections and returns
 * its result. Refused (undefined) while the stored entry is not this page's.
 */
function change(fn) {
  const s = storage()
  if (!s || status.value !== 'ok') return undefined
  try {
    const { state: next, result } = update(s, fn)
    state.value = next
    full.value = false
    return result
  } catch (error) {
    if (isQuotaError(error)) {
      full.value = true
      reload()
      return undefined
    }
    if (error instanceof ForeignStoreError) {
      reload()
      return undefined
    }
    throw error
  }
}

/** Deletes everything this page stores, whatever its schema. */
function clearAll() {
  storage()?.removeItem(STORAGE_KEY)
  reload()
}

/** How much of the browser's storage the site uses: { usage, quota } in bytes, or null. */
async function estimate() {
  try {
    return (await navigator.storage?.estimate?.()) ?? null
  } catch {
    return null
  }
}

export function useStore() {
  start()
  return { state: readonly(state), status: readonly(status), full: readonly(full), change, clearAll, reload, estimate }
}
