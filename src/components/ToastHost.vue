<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useAppStore } from '../store/app'

const store = useAppStore()
let timer: number | undefined

onMounted(() => {
  timer = window.setInterval(() => store.tickToasts(100), 100)
})
onUnmounted(() => {
  if (timer !== undefined) window.clearInterval(timer)
})
</script>

<template>
  <div class="toast-host" data-testid="toast-host" aria-live="polite">
    <div
      v-for="toast in store.toasts"
      :key="toast.id"
      class="toast"
      :class="toast.kind"
      :data-testid="`toast-${toast.kind}`"
      @mouseenter="store.pauseToast(toast.id)"
      @mouseleave="store.resumeToast(toast.id)"
    >
      <span class="toast-text">
        {{ toast.message }}<template v-if="toast.count > 1">（×{{ toast.count }}）</template>
      </span>
      <button
        v-if="toast.undo"
        type="button"
        class="toast-action"
        data-testid="toast-undo"
        @click="toast.undo?.(); store.dismissToast(toast.id)"
      >撤销</button>
      <button type="button" class="toast-close" data-testid="toast-close" aria-label="关闭提示" @click="store.dismissToast(toast.id)">×</button>
    </div>
  </div>
</template>

<style scoped>
.toast-host {
  position: fixed;
  left: 50%;
  bottom: 48px;
  transform: translateX(-50%);
  z-index: 3000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  pointer-events: none;
  max-width: min(560px, calc(100vw - 32px));
}
.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card-bg);
  color: var(--text);
  box-shadow: 0 6px 18px rgba(0, 0, 0, .18);
  font-size: 12px;
  line-height: 1.4;
  animation: toast-in .16s ease-out;
}
.toast.error { border-color: var(--status-error); color: var(--status-error); }
.toast.warning { border-color: var(--status-warning, var(--status-error)); }
.toast.success { border-color: var(--status-ok); }
.toast-text { min-width: 0; }
.toast-action, .toast-close {
  border: 0;
  background: transparent;
  color: var(--primary);
  font: inherit;
  cursor: pointer;
  padding: 0 2px;
}
.toast-close { color: var(--text-2); font-size: 15px; line-height: 1; }
@keyframes toast-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .toast { animation: none; }
}
</style>