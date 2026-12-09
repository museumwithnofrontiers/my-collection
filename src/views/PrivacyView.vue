<script setup>
import { RouterLink } from 'vue-router'
import { md, useI18n } from '@museumwnf/viewer-core'

// What is kept, where, how to delete it, and why to export it
// (inventory-app #2427). The note is this site's own text, in Markdown.
const { t } = useI18n()
</script>

<template>
  <div class="mc-page mc-privacy">
    <!-- eslint-disable-next-line vue/no-v-html -- the site's own Markdown text, rendered by viewer-core's md -->
    <div class="mc-privacy__body" v-html="md(t('mycollection.privacy.body'))"></div>
    <p class="mc-back"><RouterLink :to="{ name: 'home' }">{{ t('mycollection.add.seeCollections') }}</RouterLink></p>
  </div>
</template>
