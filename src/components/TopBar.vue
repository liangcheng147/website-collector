<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import type { HTMLAttributes } from 'vue'
import { NInput, NSelect, NButton, NPopover } from 'naive-ui'
import { Plus, LayoutGrid, Settings, Square, Activity, Search, SlidersHorizontal, Trash2 } from 'lucide-vue-next'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import type { CheckScope, FilterStatus, FilterTimeRange } from '../types'

const store = useAppStore()
const emit = defineEmits(['cancel-check', 'add', 'import-export', 'settings', 'manage', 'check-scope'])

const scopeOptions = [
  { label: '全部', value: 'all' },
  { label: '当前分类', value: 'category' },
  { label: '当前标签', value: 'tag' },
  { label: '所选', value: 'selected' },
]
function setCheckScope(v: string | number | null) {
  if (v === '' || v === null || v === undefined) return
  void store.updateSettings({ checkScope: String(v) as CheckScope })
}
function runCheck() {
  if (store.checking) { emit('cancel-check'); return }
  emit('check-scope', store.settings.checkScope)
}

const q = ref(store.search)
const historyKey = 'collector-search-history'
const recent = ref<string[]>([])
try {
  const loaded = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
  if (Array.isArray(loaded)) recent.value = loaded.filter(v => typeof v === 'string').slice(0, 6)
} catch { /* optional */ }
function saveRecent(value?: string) {
  const term = value?.trim()
  if (value !== undefined && !term) return
  recent.value = term ? [term,...recent.value.filter(t => t !== term)].slice(0,6) : []
  try { localStorage.setItem(historyKey, JSON.stringify(recent.value)) } catch { /* optional */ }
}
function reset() {
  store.resetFilters()
  q.value = store.search = ''
  store.setView({ kind:'all' })
}
watch(() => store.search, text => { q.value = text })
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, (v) => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { store.search = v }, 95)
})
onUnmounted(() => { if (timer) clearTimeout(timer) })

// 标签多选（OR）；沿用既有 tag-filter / tag-filter-menu 选择器，避免破坏 e2e
const tagFilter = computed<string[]>({
  get: () => store.filters.tags,
  set: (v) => { store.setTagFilter(Array.isArray(v) ? v.map(String) : []) },
})
const tagOptions = computed(() => store.data.tags.map((t) => ({ label: t, value: t })))
const tagMenuProps = { 'data-testid': 'tag-filter-menu' } as HTMLAttributes

// 组合筛选面板
const categoryFilter = computed<string>({
  get: () => store.filters.categoryId ?? '',
  set: (v) => { store.filters.categoryId = v === '' ? null : String(v) },
})
const categoryFilterOptions = computed(() => [
  { label: '全部分类', value: '' },
  { label: '未分类', value: UNCATEGORIZED_ID },
  ...store.flatCategories.map((c) => ({ label: `${'　'.repeat(c.depth)}${c.name}`, value: c.id })),
])
const statusOptions: { label: string; value: FilterStatus }[] = [
  { label: '全部状态', value: 'all' },
  { label: '正常', value: 'ok' },
  { label: '访问受限', value: 'restricted' },
  { label: '页面异常', value: 'error' },
  { label: '失效', value: 'dead' },
  { label: '待检测', value: 'unknown' },
]
const timeOptions: { label: string; value: FilterTimeRange }[] = [
  { label: '全部时间', value: 'all' },
  { label: '最近 7 天检查', value: '7d' },
  { label: '最近 30 天检查', value: '30d' },
  { label: '从未检查', value: 'never' },
]
const statusFilter = computed<FilterStatus>({
  get: () => store.filters.status,
  set: (v) => { store.filters.status = v as FilterStatus },
})
const timeFilter = computed<FilterTimeRange>({
  get: () => store.filters.timeRange,
  set: (v) => { store.filters.timeRange = v as FilterTimeRange },
})

const newFilterName = ref('')
function saveCurrentFilter() {
  store.search = q.value
  if (store.saveFilter(newFilterName.value)) newFilterName.value = ''
}
</script>

<template>
  <header class="topbar">
    <n-input
      v-model:value="q"
      class="topbar-search"
      data-testid="search-input"
      placeholder="搜索名称、网址、备注、分类或标签…"
      clearable @blur="saveRecent(q)" @keydown.enter="saveRecent(q)"
    >
      <template #prefix><Search :size="14" class="topbar-icon" /></template>
    </n-input>
    <n-select
      v-model:value="tagFilter"
      multiple
      data-testid="tag-filter"
      :options="tagOptions"
      class="topbar-select"
      :menu-props="tagMenuProps"
      placeholder="标签"
    />
    <n-popover trigger="click" placement="bottom-start" :width="320">
      <template #trigger>
        <n-button
          quaternary
          size="small"
          data-testid="filter-toggle"
          :type="store.activeFilterCount ? 'primary' : 'default'"
        ><SlidersHorizontal :size="14" /> 筛选<span v-if="store.activeFilterCount" class="filter-badge">{{ store.activeFilterCount }}</span></n-button>
      </template>
      <div class="filter-panel" data-testid="filter-panel">
        <div class="filter-head">
          <b>组合筛选</b>
          <n-button quaternary size="tiny" data-testid="filter-reset" @click="reset">重置</n-button>
        </div>
        <div v-if="recent.length" class="recent">最近搜索
          <n-button v-for="word in recent" :key="word" size="tiny" :title="word" @click="q = word">{{ word.slice(0,14) }}</n-button>
          <n-button text size="tiny" @click="saveRecent()">清空</n-button>
        </div>
        <label class="filter-label" id="filter-label-category">分类</label>
        <n-select v-model:value="categoryFilter" data-testid="filter-category" size="small" :options="categoryFilterOptions" aria-labelledby="filter-label-category" />
        <label class="filter-label" id="filter-label-status">状态</label>
        <n-select v-model:value="statusFilter" data-testid="filter-status" size="small" :options="statusOptions" aria-labelledby="filter-label-status" />
        <label class="filter-label" id="filter-label-time">时间</label>
        <n-select v-model:value="timeFilter" data-testid="filter-time" size="small" :options="timeOptions" aria-labelledby="filter-label-time" />
        <div class="filter-save">
          <n-input
            v-model:value="newFilterName"
            data-testid="filter-name"
            size="small"
            placeholder="筛选名称"
            @keyup.enter="saveCurrentFilter"
          />
          <n-button size="small" type="primary" data-testid="filter-save" @click="saveCurrentFilter">保存</n-button>
        </div>
        <div v-if="store.savedFilters.length" class="saved-list">
          <div v-for="f in store.savedFilters" :key="f.id" class="saved-row">
            <span class="saved-name" :title="f.name">{{ f.name }}</span>
            <n-button quaternary size="tiny" :data-testid="'filter-apply-' + f.id" @click="store.applySavedFilter(f.id)">应用</n-button>
            <n-button quaternary size="tiny" :data-testid="'filter-delete-' + f.id" @click="store.deleteSavedFilter(f.id)"><Trash2 :size="12" /></n-button>
          </div>
        </div>
      </div>
    </n-popover>
    <n-select
      class="topbar-select"
      data-testid="check-scope"
      :value="store.settings.checkScope"
      :options="scopeOptions"
      :disabled="store.checking"
      aria-label="检测范围"
      @update:value="setCheckScope"
    />
    <n-button
      :type="store.checking ? 'error' : 'default'"
      data-testid="btn-check-all"
      @click="runCheck"
    ><component :is="store.checking ? Square : Activity" :size="14" /> {{ store.checking ? '取消检测' : '检测' }}</n-button>
    <n-button type="primary" data-testid="btn-add" @click="$emit('add')"><Plus :size="14" /> 添加</n-button>
    <n-button quaternary data-testid="btn-manage" @click="emit('manage')"><LayoutGrid :size="14" /> 管理</n-button>
    <n-button quaternary data-testid="btn-import-export" @click="emit('import-export')">导入/导出</n-button>
    <n-button quaternary data-testid="btn-settings" aria-label="设置" @click="$emit('settings')"><Settings :size="14" /></n-button>
  </header>
</template>
<style scoped>
.recent { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:12px; color:var(--text-2); }
</style>
