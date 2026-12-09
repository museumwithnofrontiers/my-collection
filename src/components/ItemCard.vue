<script setup>
import { computed, ref } from 'vue'
import { useI18n } from '@museumwnf/viewer-core'
import { fill } from '../useCards.js'

// One saved item: its picture, title, description, site and the way to open
// it, from the card (lookup, else the saved copy). Every text is shown as
// plain text, never as HTML (inventory-app #2427).
const props = defineProps({
  item: { type: Object, required: true },
  view: { type: Object, required: true },
  /** The other collections, for move and copy: [{ id, name }]. */
  others: { type: Array, default: () => [] },
})
const emit = defineEmits(['remove', 'move', 'copy'])
const { t } = useI18n()

const target = ref('')
const card = computed(() => props.view.card)
const title = computed(() => card.value?.title || t('mycollection.item.untitled'))
</script>

<template>
  <article class="mc-card" :class="{ 'mc-card--gone': view.gone }" :lang="card?.lang || undefined">
    <div class="mc-card__picture">
      <img v-if="card?.picture" :src="card.picture" alt="" loading="lazy" referrerpolicy="no-referrer" />
    </div>
    <div class="mc-card__body">
      <p v-if="view.gone" class="mc-card__gone">{{ t('mycollection.item.gone') }}</p>
      <h3 class="mc-card__title">{{ title }}</h3>
      <p v-if="card?.description" class="mc-card__description">{{ card.description }}</p>
      <p v-if="view.siteName" class="mc-card__site">{{ view.siteName }}</p>
      <p v-if="view.url" class="mc-card__open">
        <a :href="view.url" target="_blank" rel="noopener noreferrer">{{ fill(t('mycollection.item.open'), { site: view.siteName ?? '' }) }}</a>
      </p>
    </div>
    <div class="mc-card__actions">
      <button type="button" class="mc-button mc-button--quiet" @click="emit('remove', item.id)">{{ t('mycollection.item.remove') }}</button>
      <template v-if="others.length">
        <label class="mc-visually-hidden" :for="`target-${item.id}`">{{ t('mycollection.item.target') }}</label>
        <select :id="`target-${item.id}`" v-model="target" class="mc-select">
          <option value="" disabled>{{ t('mycollection.item.target') }}</option>
          <option v-for="o in others" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <button type="button" class="mc-button mc-button--quiet" :disabled="!target" @click="emit('move', item.id, target)">{{ t('mycollection.item.move') }}</button>
        <button type="button" class="mc-button mc-button--quiet" :disabled="!target" @click="emit('copy', item.id, target)">{{ t('mycollection.item.copy') }}</button>
      </template>
    </div>
  </article>
</template>
