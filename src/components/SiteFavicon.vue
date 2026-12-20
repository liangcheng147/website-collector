<script setup lang="ts">
import { ref, watch } from 'vue'
import { faviconDataUrl } from '../composables/useFavicon'

const props = withDefaults(defineProps<{ name?: string; path?: string | null; size?: number }>(), { name: '', path: null, size: 18 })
const src = ref<string | null>(null)

watch(
  () => props.path,
  async (path) => {
    src.value = null
    if (!path) return
    const value = await faviconDataUrl(path)
    if (props.path === path) src.value = value
  },
  { immediate: true },
)
</script>

<template>
  <img v-if="src" class="site-favicon" :style="{ width: props.size + 'px', height: props.size + 'px' }" :src="src" alt="" data-testid="site-favicon" />
  <span v-else class="site-favicon site-favicon-placeholder" :style="{ width: props.size + 'px', height: props.size + 'px' }" data-testid="site-favicon-placeholder" aria-hidden="true">{{ name?.slice(0,1).toUpperCase() }}</span>
</template>

<style scoped>
.site-favicon {
  border-radius: var(--radius-sm);
  object-fit: contain;
  flex: none;
}

.site-favicon-placeholder {
  display: inline-grid;
  place-items:center;
  color:var(--text);
  font-size:11px;
  background: var(--border-2);
}
</style>
