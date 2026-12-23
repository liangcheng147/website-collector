<script setup lang="ts">
import type { Component } from 'vue'

withDefaults(defineProps<{
  icon: Component
  title: string
  hint?: string
  size?: number
}>(), { size: 44, hint: '' })
</script>

<template>
  <div class="empty-state" data-testid="empty-state">
    <component :is="icon" :size="size" :stroke-width="1.5" class="empty-icon" aria-hidden="true" />
    <b>{{ title }}</b>
    <span v-if="hint" class="hint">{{ hint }}</span>
    <div v-if="$slots.default" class="empty-actions">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 16px;
  text-align: center;
  color: var(--text-2);
}
.empty-icon { color: var(--text-2); opacity: .75; }
b { color: var(--text); font-size: 14px; font-weight: 600; }
.hint { font-size: 12px; max-width: 360px; line-height: 1.5; }
.empty-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-top: 4px; }
</style>