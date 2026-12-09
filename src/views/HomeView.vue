<script setup>
import { computed, onMounted, ref, shallowRef } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from '@museumwnf/viewer-core'
import ItemCard from '../components/ItemCard.vue'
import { FILE_MAX_BYTES, readImport } from '../importFile.js'
import {
  copyItem, createCollection, deleteCollection, exportFile, mergeCollections, removeItem, renameCollection,
} from '../store.js'
import { fill, useCards, useLookup } from '../useCards.js'
import { useStore } from '../useStore.js'

// The visitor's collections (inventory-app #2427): create, rename and delete
// them; remove, move and copy items; export, import and delete everything.
// Nothing here leaves the browser except the export file the visitor saves.
const { t } = useI18n()
const store = useStore()
const { state, status, full } = store
const cards = useCards()
const lookup = useLookup()

const collections = computed(() => state.value.collections)
const others = (id) => collections.value.filter((c) => c.id !== id).map((c) => ({ id: c.id, name: c.name }))

// ── Collections ───────────────────────────────────────────────────────────
const newName = ref('')
function create() {
  if (store.change((s) => createCollection(s, newName.value))) newName.value = ''
}

const renaming = ref(null)
const renameText = ref('')
function startRename(collection) {
  renaming.value = collection.id
  renameText.value = collection.name
}
function saveRename() {
  store.change((s) => renameCollection(s, renaming.value, renameText.value))
  renaming.value = null
}

function remove(collection) {
  if (collection.items.length > 0 && !window.confirm(fill(t('mycollection.collection.deleteConfirm'), { count: collection.items.length }))) return
  store.change((s) => deleteCollection(s, collection.id))
}

// ── Items ─────────────────────────────────────────────────────────────────
const notice = ref('')
const removeFrom = (collectionId, itemId) => store.change((s) => removeItem(s, collectionId, itemId))
function copyTo(collectionId, itemId, targetId, move) {
  const result = store.change((s) => copyItem(s, collectionId, targetId, itemId, { move }))
  const name = collections.value.find((c) => c.id === targetId)?.name ?? ''
  notice.value = result === 'exists' ? fill(t('mycollection.add.already'), { names: name }) : ''
}

// ── Export, import, delete everything ─────────────────────────────────────
function download() {
  const { name, text } = exportFile(state.value)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// The checked file, as plain data (not a reactive proxy: it is cloned into the store).
const pending = shallowRef(null)
const importError = ref('')
async function choose(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  importError.value = ''
  pending.value = null
  if (!file) return
  if (file.size > FILE_MAX_BYTES) {
    importError.value = t('mycollection.import.errorSize')
    return
  }
  let sites
  try {
    sites = new Set((await lookup.sites()).keys())
  } catch {
    importError.value = t('mycollection.lookup.offline')
    return
  }
  const result = readImport(await file.text(), { sites, size: file.size })
  if (!result.ok) {
    importError.value =
      result.error === 'size' ? t('mycollection.import.errorSize')
        : result.error === 'tooMany' ? t('mycollection.import.errorTooMany')
          : t('mycollection.import.errorFormat')
    return
  }
  pending.value = result
}
function applyImport(mode) {
  const incoming = pending.value.collections
  store.change((s) => {
    if (mode === 'replace') s.collections = structuredClone(incoming)
    else mergeCollections(s, incoming)
  })
  pending.value = null
  notice.value = t('mycollection.import.done')
}

function clearAll() {
  if (window.confirm(t('mycollection.data.deleteAllConfirm'))) store.clearAll()
}

// ── Storage ───────────────────────────────────────────────────────────────
// No hard limit: a warning once the site uses most of what the browser gives it.
const nearlyFull = ref(false)
onMounted(async () => {
  const e = await store.estimate()
  nearlyFull.value = Boolean(e?.quota) && e.usage / e.quota > 0.8
})
</script>

<template>
  <div class="mc-page">
    <p class="mc-intro">{{ t('mycollection.home.intro') }}</p>
    <p class="mc-privacy-link"><RouterLink :to="{ name: 'privacy' }">{{ t('mycollection.privacy.link') }}</RouterLink></p>

    <p v-if="status === 'foreign'" class="mc-alert" role="alert">{{ t('mycollection.storage.foreign') }}</p>
    <p v-if="status === 'unavailable'" class="mc-alert" role="alert">{{ t('mycollection.storage.unavailable') }}</p>
    <p v-if="full" class="mc-alert" role="alert">{{ t('mycollection.storage.full') }}</p>
    <p v-else-if="nearlyFull" class="mc-alert">{{ t('mycollection.storage.warning') }}</p>
    <p v-if="cards.status.value === 'offline' && collections.length" class="mc-note">{{ t('mycollection.lookup.offline') }}</p>
    <p v-if="notice" class="mc-note" role="status">{{ notice }}</p>

    <form v-if="status === 'ok'" class="mc-new" @submit.prevent="create">
      <label for="mc-new-name">{{ t('mycollection.collection.new') }}</label>
      <input id="mc-new-name" v-model="newName" type="text" maxlength="120" :placeholder="t('mycollection.collection.namePlaceholder')" />
      <button type="submit" class="mc-button" :disabled="!newName.trim()">{{ t('mycollection.collection.create') }}</button>
    </form>

    <p v-if="status === 'ok' && !collections.length" class="mc-empty">{{ t('mycollection.home.empty') }}</p>

    <section v-for="collection in collections" :key="collection.id" class="mc-collection" :data-collection="collection.id">
      <header class="mc-collection__header">
        <form v-if="renaming === collection.id" class="mc-rename" @submit.prevent="saveRename">
          <label class="mc-visually-hidden" :for="`rename-${collection.id}`">{{ t('mycollection.collection.rename') }}</label>
          <input :id="`rename-${collection.id}`" v-model="renameText" type="text" maxlength="120" />
          <button type="submit" class="mc-button">{{ t('mycollection.collection.save') }}</button>
          <button type="button" class="mc-button mc-button--quiet" @click="renaming = null">{{ t('mycollection.collection.cancel') }}</button>
        </form>
        <h2 v-else class="mc-collection__name">{{ collection.name }}</h2>
        <span class="mc-collection__count">{{ fill(t('mycollection.collection.count'), { count: collection.items.length }) }}</span>
        <span class="mc-collection__tools">
          <button type="button" class="mc-button mc-button--quiet" @click="startRename(collection)">{{ t('mycollection.collection.rename') }}</button>
          <button type="button" class="mc-button mc-button--quiet" @click="remove(collection)">{{ t('mycollection.collection.delete') }}</button>
        </span>
      </header>
      <p v-if="!collection.items.length" class="mc-empty">{{ t('mycollection.collection.empty') }}</p>
      <div class="mc-cards">
        <ItemCard
          v-for="item in collection.items"
          :key="item.id"
          :item="item"
          :view="cards.view(item)"
          :others="others(collection.id)"
          @remove="removeFrom(collection.id, $event)"
          @move="(id, target) => copyTo(collection.id, id, target, true)"
          @copy="(id, target) => copyTo(collection.id, id, target, false)"
        />
      </div>
    </section>

    <section class="mc-data">
      <h2>{{ t('mycollection.data.title') }}</h2>
      <p>
        <button type="button" class="mc-button" :disabled="!collections.length" @click="download">{{ t('mycollection.data.export') }}</button>
        <label class="mc-button mc-file">
          {{ t('mycollection.data.import') }}
          <input type="file" accept="application/json,.json" class="mc-visually-hidden" @change="choose" />
        </label>
        <button type="button" class="mc-button mc-button--danger" @click="clearAll">{{ t('mycollection.data.deleteAll') }}</button>
      </p>
      <p v-if="importError" class="mc-alert" role="alert">{{ importError }}</p>
      <div v-if="pending" class="mc-import" role="dialog" aria-modal="false" :aria-label="t('mycollection.data.import')">
        <p>{{ fill(t('mycollection.import.summary'), { collections: pending.collections.length, items: pending.items }) }}</p>
        <ul class="mc-import__list">
          <li v-for="c in pending.collections" :key="c.id">{{ c.name }} ({{ c.items.length }})</li>
        </ul>
        <p v-if="pending.dropped.items || pending.dropped.collections">{{ fill(t('mycollection.import.dropped'), { count: pending.dropped.items + pending.dropped.collections }) }}</p>
        <p v-if="collections.length">
          {{ t('mycollection.import.exportFirstHint') }}
          <button type="button" class="mc-button mc-button--quiet" @click="download">{{ t('mycollection.import.exportFirst') }}</button>
        </p>
        <p>
          <button type="button" class="mc-button" @click="applyImport('add')">{{ t('mycollection.import.add') }}</button>
          <button type="button" class="mc-button mc-button--danger" @click="applyImport('replace')">{{ t('mycollection.import.replace') }}</button>
          <button type="button" class="mc-button mc-button--quiet" @click="pending = null">{{ t('mycollection.collection.cancel') }}</button>
        </p>
      </div>
    </section>
  </div>
</template>
