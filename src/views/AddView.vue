<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { requestedLanguage, siteLink, useI18n, useLocale } from '@museumwnf/viewer-core'
import { cardOf, pageUrl } from '../lookup.js'
import { LANGUAGE, SLUG, UUID, addItem, collectionsWith, createCollection } from '../store.js'
import { useLookup } from '../useCards.js'
import { useStore } from '../useStore.js'

// `#/<code>/add?site=<slug>&id=<inventory uuid>`, the link a site's item
// sheet opens in a new tab (viewer-core's myCollectionAddUrl). It carries the
// reference only: the full UUID, a command and not a record's address
// (ADR 009), and the item's language as the address's prefix, which this
// site's interface may not offer (`requestedLanguage`). A 3.x link's `?lang=`
// is read the same way. The item is looked up before anything is shown; an
// unknown id or site is refused. Nothing is saved until the visitor picks or
// creates a collection and clicks Save (inventory-app #2427).
const { t } = useI18n()
const locale = useLocale()
const route = useRoute()
const router = useRouter()
const store = useStore()
const { state, status: storeStatus } = store
const lookup = useLookup()

const reference = computed(() => {
  const id = String(route.query.id ?? '').toLowerCase()
  const site = String(route.query.site ?? '')
  const lang = String(route.query.lang ?? requestedLanguage(router) ?? '')
  return UUID.test(id) && SLUG.test(site) ? { id, site, lang: LANGUAGE.test(lang) ? lang : locale.value } : null
})

/** 'loading', 'ready', 'bad' (the link names no item), 'unknown' (the lookup or the site list doesn't have it), 'offline'. */
const status = ref('loading')
const entry = ref(null)
const sites = ref(new Map())

watch(
  [reference, locale],
  async ([wanted, lang], previous) => {
    if (!wanted) {
      status.value = 'bad'
      return
    }
    // A new language keeps the page as it is until its card arrives.
    const before = previous?.[0]
    if (wanted.id !== before?.id || wanted.site !== before?.site) status.value = 'loading'
    try {
      const [list, found] = await Promise.all([lookup.sites(), lookup.entry(wanted.id, lang)])
      sites.value = list
      entry.value = found
      status.value = found && list.has(wanted.site) ? 'ready' : 'unknown'
    } catch {
      status.value = 'offline'
    }
  },
  { immediate: true }
)

// The card in the visitor's language now, opened on the site the link came from when it shows the item.
const card = computed(() => (status.value === 'ready' ? cardOf(entry.value, locale.value, reference.value.site) : null))
const url = computed(() => (card.value ? pageUrl(sites.value, card.value.site, card.value.path) : null))
const siteName = computed(() => (card.value ? (sites.value.get(card.value.site)?.name ?? '') : ''))
const already = computed(() => (reference.value ? collectionsWith(state.value, reference.value.id) : []))

const NEW = '__new__'
const target = ref('')
const newName = ref('')
watch(
  () => state.value.collections.length,
  (n) => {
    if (!target.value) target.value = n ? state.value.collections[0].id : NEW
  },
  { immediate: true }
)

const saved = ref('')
function save() {
  const wanted = reference.value
  let name = ''
  const result = store.change((s) => {
    let id = target.value
    if (id === NEW) id = createCollection(s, newName.value)
    name = s.collections.find((c) => c.id === id)?.name ?? ''
    return addItem(s, id, { id: wanted.id, site: wanted.site, lang: wanted.lang, card: card.value })
  })
  if (result === 'added' || result === 'exists') {
    saved.value = `${result === 'added' ? t('mycollection.add.saved') : t('mycollection.add.already')} ${name}`
    newName.value = ''
    target.value = state.value.collections.find((c) => c.name === name)?.id ?? target.value
  }
}
const canSave = computed(() => storeStatus.value === 'ok' && (target.value !== NEW || newName.value.trim() !== ''))
</script>

<template>
  <div class="mc-page mc-add">
    <p v-if="status === 'loading'" class="mc-note">{{ t('core.status.loading') }}</p>
    <p v-else-if="status === 'bad'" class="mc-alert" role="alert">{{ t('mycollection.add.badLink') }}</p>
    <p v-else-if="status === 'unknown'" class="mc-alert" role="alert">{{ t('mycollection.add.unknown') }}</p>
    <p v-else-if="status === 'offline'" class="mc-alert" role="alert">{{ t('mycollection.add.offline') }}</p>

    <template v-if="card">
      <article class="mc-card mc-card--preview" :lang="card.lang">
        <div class="mc-card__picture">
          <img v-if="card.picture" :src="card.picture" alt="" referrerpolicy="no-referrer" />
        </div>
        <div class="mc-card__body">
          <h2 class="mc-card__title">{{ card.title }}</h2>
          <p v-if="card.description" class="mc-card__description">{{ card.description }}</p>
          <p v-if="siteName" class="mc-card__site">{{ siteName }}</p>
          <p v-if="url" class="mc-card__open">
            <a :href="siteLink(url)" target="_blank" rel="noopener noreferrer">{{ t('mycollection.item.open') }} {{ siteName }}</a>
          </p>
        </div>
      </article>

      <p v-if="already.length" class="mc-note mc-already">{{ t('mycollection.add.already') }} {{ already.map((c) => c.name).join(', ') }}</p>
      <p v-if="storeStatus === 'foreign'" class="mc-alert" role="alert">{{ t('mycollection.storage.foreign') }}</p>
      <p v-if="storeStatus === 'unavailable'" class="mc-alert" role="alert">{{ t('mycollection.storage.unavailable') }}</p>

      <form v-if="storeStatus === 'ok'" class="mc-add__form" @submit.prevent="save">
        <label for="mc-target">{{ t('mycollection.add.pick') }}</label>
        <select id="mc-target" v-model="target" class="mc-select">
          <option v-for="c in state.collections" :key="c.id" :value="c.id">{{ c.name }}</option>
          <option :value="NEW">{{ t('mycollection.add.newCollection') }}</option>
        </select>
        <input
          v-if="target === NEW"
          v-model="newName"
          type="text"
          maxlength="120"
          :aria-label="t('mycollection.collection.namePlaceholder')"
          :placeholder="t('mycollection.collection.namePlaceholder')"
        />
        <button type="submit" class="mc-button" :disabled="!canSave">{{ t('mycollection.add.save') }}</button>
      </form>
      <p v-if="saved" class="mc-note mc-saved" role="status">{{ saved }}</p>
    </template>

    <p class="mc-back"><RouterLink :to="{ name: 'home' }">{{ t('mycollection.add.seeCollections') }}</RouterLink></p>
  </div>
</template>
