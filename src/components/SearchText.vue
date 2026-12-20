<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '../store/app'
const props = defineProps<{ text: string }>()
const store = useAppStore()
const parts = computed(() => {
  if (!store.search.trim()) return []
  const terms = store.search.trim().split(/\s+/).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return props.text.split(new RegExp('(' + terms.join('|') + ')', 'ig'))
})
</script>
<template>
  <template v-if="!parts.length">{{ text }}</template>
  <template v-for="(p,i) in parts" :key="i"><mark v-if="i%2">{{ p }}</mark><template v-else>{{ p }}</template></template>
</template>
<style scoped>
mark { background:var(--primary-t); color:var(--primary); font-weight:700; }
</style>
