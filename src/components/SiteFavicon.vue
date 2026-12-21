<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { faviconDataUrl } from '../composables/useFavicon'

const props = withDefaults(defineProps<{ name?: string; path?: string | null; size?: number }>(), { name: '', path: null, size: 18 })
const src = ref<string | null>(null)
let idleId: number | null = null
let timeoutId: number | null = null

function schedule(fn: () => void) {
  if (typeof requestIdleCallback === 'function') {
    idleId = requestIdleCallback(() => fn())
  } else {
    timeoutId = window.setTimeout(fn, 0)
  }
}

watch(
  () => props.path,
  (path) => {
    src.value = null
    if (!path) return
    // 图标读取延后到首屏之后，避免启动时与收藏读取争 IPC。
    schedule(async () => {
      const value = await faviconDataUrl(path)
      if (props.path === path) src.value = value
    })
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (idleId !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleId)
  if (timeoutId !== null) window.clearTimeout(timeoutId)
})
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
