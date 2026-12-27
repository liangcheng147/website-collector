<script setup lang="ts">
import { computed } from 'vue'
import { Square, AlertTriangle } from 'lucide-vue-next'
import { useAppStore } from '../store/app'

const store = useAppStore()

const percent = computed(() => {
  const total = store.progress.total || 0
  if (!total) return 0
  return Math.min(100, Math.round((store.progress.done / total) * 100))
})
const unchecked = computed(() => store.data.sites.filter(s => s.status === 'unknown').length)
const filtered = computed(() => {
  if (store.view.kind !== 'all' && store.view.kind !== 'recent' && store.view.kind !== 'frequent') return true
  return !!store.search.trim() ||
    store.filters.tags.length > 0 ||
    (store.filters.categoryId ?? null) !== null ||
    store.filters.status !== 'all' ||
    store.filters.timeRange !== 'all'
})

function showDead() {
  store.setView({ kind: 'dead' })
}
function clearFilters() {
  store.resetFilters()
  store.search = ''
  store.setView({ kind: 'all' })
}
function togglePause() {
  if (store.paused) store.resumeCheck()
  else store.pauseCheck()
}
function showSaveDetail() {
  store.flash(store.saveError || '未知保存错误', 10_000)
}
</script>

<template>
  <footer class="statusbar" data-testid="status-bar">
    <button
      v-if="store.saveError"
      type="button"
      class="save-error"
      data-testid="status-save-error"
      @click="showSaveDetail"
    >
      未保存
    </button>
    <button
      v-if="store.saveError"
      type="button"
      class="save-retry"
      data-testid="status-save-retry"
      :title="store.saveError"
      @click="store.persist()"
    >重试</button>

    <span class="stat total" data-testid="status-total">共 {{ store.data.sites.length }} 个</span>
    <button
      v-if="store.deadCount > 0"
      type="button"
      class="stat dead"
      data-testid="status-dead"
      :title="`失效 ${store.deadCount} 个，点击筛选`"
      @click="showDead"
    >失效 {{ store.deadCount }}</button>
    <span class="stat secondary" data-testid="status-unchecked">未检测 {{ unchecked }}</span>
    <span class="stat secondary last-check" data-testid="status-last-check">上次检测 {{ store.lastCheckTime }}</span>

    <template v-if="filtered">
      <span class="stat current" data-testid="status-current">当前 {{ store.filteredSites.length }} / {{ store.data.sites.length }}</span>
      <span v-if="store.selectedIds.length" class="stat selected" data-testid="status-selected">已选 {{ store.selectedIds.length }}</span>
      <button type="button" class="clear-filter" data-testid="status-clear-filter" @click="clearFilters">清除筛选</button>
    </template>

    <template v-if="store.checking">
      <span class="progress" data-testid="status-progress">
        <i :style="{ width: percent + '%' }" />
      </span>
      <span class="stat progress-text" data-testid="status-progress-text">
        {{ store.progress.done }}/{{ store.progress.total }} · {{ percent }}%
        <span v-if="store.pendingVerifications"> · 待复核 {{ store.pendingVerifications }}</span>
      </span>
      <button type="button" class="control" data-testid="status-pause" @click="togglePause">
        {{ store.paused ? '继续' : '暂停' }}
      </button>
      <button type="button" class="control" data-testid="status-cancel" @click="store.cancelCheck()">取消</button>
    </template>
    <span v-else-if="store.cancelled" class="stat cancelled">
      <Square :size="12" /> 已手动停止（{{ store.progress.done }}/{{ store.progress.total }}）
    </span>

    <span v-if="store.location.isFallback" class="stat pending-hint secondary">
      <AlertTriangle :size="12" /> 数据已存系统目录
    </span>
    <span v-if="store.connectivityError" class="stat pending-hint">
      <AlertTriangle :size="12" /> 网络断开，检测已中止
    </span>

    <span v-if="!store.saveError" class="stat saved" data-testid="status-saved">
      {{ store.saving ? '保存中…' : '已保存' }}
    </span>
  </footer>
</template>

<style scoped>
.statusbar {
  flex: none;
  height: 32px;
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  border-top: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-2);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
}
.stat, button { flex: none; }
button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
button:hover { color: var(--primary); }
.dead { color: var(--status-error); font-weight: 600; }
.current, .selected { color: var(--text); }
.clear-filter { color: var(--primary); }
.progress {
  flex: none;
  width: 96px;
  height: 4px;
  border-radius: 999px;
  background: var(--hover);
  overflow: hidden;
}
.progress i { display: block; height: 100%; background: var(--primary); transition: width .15s linear; }
.progress-text { color: var(--text); font-variant-numeric: tabular-nums; }
.control { color: var(--primary); }
.cancelled { display: inline-flex; align-items: center; gap: 4px; color: var(--status-warning, var(--text-2)); }
.pending-hint { display: inline-flex; align-items: center; gap: 4px; color: var(--status-warning, var(--status-error)); }
.save-error {
  order: -1;
  color: var(--status-error);
  font-weight: 600;
  border: 1px solid var(--status-error);
  border-radius: var(--radius-control);
  padding: 0 6px;
  height: 20px;
}
.save-retry {
  order: -1;
  color: var(--status-error);
  border: 1px solid var(--status-error);
  border-radius: var(--radius-control);
  padding: 0 6px;
  height: 20px;
}
.saved { margin-left: auto; color: var(--status-ok); }
@media (max-width: 900px) {
  .secondary { display: none; }
  .progress { width: 64px; }
}
</style>
