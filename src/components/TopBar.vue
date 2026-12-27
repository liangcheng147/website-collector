<script setup lang="ts">
import { computed, reactive, ref, watch, onUnmounted, onMounted } from 'vue'
import type { HTMLAttributes } from 'vue'
import { NInput, NSelect, NButton, NPopover, NDropdown } from 'naive-ui'
import {
  Ellipsis, Plus, Settings, Square, Activity, Search, SlidersHorizontal, Trash2,
  ChevronDown, ChevronRight,
} from 'lucide-vue-next'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import { SEARCH_HISTORY_CLEARED_EVENT } from '../store/settings'
import type { CheckScope, FilterStatus, FilterTimeRange } from '../types'

const store = useAppStore()
const emit = defineEmits([
  'cancel-check', 'add', 'add-batch', 'add-clipboard', 'add-category',
  'import-export', 'settings', 'check-scope',
  'palette', 'open-data-dir',
])

const scopeOptions = [
  { label: '全部', value: 'all' },
  { label: '当前分类', value: 'category' },
  { label: '当前标签', value: 'tag' },
  { label: '所选', value: 'selected' },
  { label: '长期未检测', value: 'stale' },
]
function setCheckScope(v: string | number | null) {
  if (v === '' || v === null || v === undefined) return
  void store.updateSettings({ checkScope: String(v) as CheckScope })
}
function runCheck() {
  if (store.checking) { emit('cancel-check'); return }
  emit('check-scope', store.settings.checkScope)
}

// ---- 搜索：Ctrl+F 聚焦，最近搜索与清除入口；输入法组合态不截断 ----
const q = ref(store.search)
const historyKey = 'collector-search-history'
const recent = ref<string[]>([])
const recentSearchEnabled = computed(() => store.settings.recentSearch !== false)
try {
  const loaded = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
  if (Array.isArray(loaded)) recent.value = loaded.filter(v => typeof v === 'string').slice(0, 6)
} catch { /* optional */ }
const recentOpen = ref(false)
let blurTimer: ReturnType<typeof setTimeout> | undefined
function persistRecent() {
  try { localStorage.setItem(historyKey, JSON.stringify(recent.value)) } catch { /* optional */ }
}
function saveRecent(value?: string) {
  if (!recentSearchEnabled.value) { recent.value = []; return }
  const term = value?.trim()
  if (value !== undefined && !term) return
  recent.value = term ? [term, ...recent.value.filter(t => t !== term)].slice(0, 6) : []
  persistRecent()
}
function clearRecent() {
  recent.value = []
  persistRecent()
}
function onSearchFocus() {
  if (!recentSearchEnabled.value) return
  if (blurTimer) clearTimeout(blurTimer)
  recentOpen.value = true
}
function onSearchBlur() {
  saveRecent(q.value)
  if (blurTimer) clearTimeout(blurTimer)
  blurTimer = setTimeout(() => { recentOpen.value = false }, 150)
}
function useRecent(word: string) {
  q.value = word
  store.search = word
  saveRecent(word)
  recentOpen.value = false
}
function onSearchEnter(e: KeyboardEvent) {
  if (e.isComposing) return
  saveRecent(q.value)
  recentOpen.value = false
}
function reset() {
  store.resetFilters()
  q.value = store.search = ''
  store.setView({ kind: 'all' })
}
watch(() => store.search, text => { q.value = text })
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, (v) => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { store.search = v }, 95)
})
const filterOpen = ref(false)
const filterBtnEl = ref<{ $el?: unknown } | null>(null)
/** 弹层宽度按可用视口收敛，窄屏或高倍缩放时不超出窗口。 */
const filterWidth = ref(330)
function syncFilterWidth() {
  filterWidth.value = Math.max(240, Math.min(330, window.innerWidth - 24))
}
/** 四个下拉菜单的展开态：Esc 先关菜单，再关筛选层。 */
const menuOpen = reactive({ category: false, tags: false, status: false, time: false })
function anyMenuOpen() {
  return menuOpen.category || menuOpen.tags || menuOpen.status || menuOpen.time
}
function closeMenus() {
  menuOpen.category = menuOpen.tags = menuOpen.status = menuOpen.time = false
}
/** 低频的保存/应用区默认折叠；每次打开筛选层都回到折叠，不清空已生效条件与已保存方案。 */
const savedOpen = ref(false)
watch(filterOpen, (open) => { if (open) savedOpen.value = false })
function onSaveEnter(e: KeyboardEvent) {
  // 输入法组词阶段不要误触发保存
  if (e.isComposing) return
  saveCurrentFilter()
}
function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !filterOpen.value) return
  e.preventDefault()
  e.stopPropagation()
  if (anyMenuOpen()) {
    closeMenus()
    return
  }
  filterOpen.value = false
  const el = filterBtnEl.value?.$el
  if (el instanceof HTMLElement) el.focus()
}
onUnmounted(() => {
  if (timer) clearTimeout(timer)
  if (blurTimer) clearTimeout(blurTimer)
  window.removeEventListener('keydown', onEscape, true)
  window.removeEventListener('resize', syncFilterWidth)
  window.removeEventListener(SEARCH_HISTORY_CLEARED_EVENT, clearRecent)
})
// 输入法组合结束后再写入延迟检索，避免拼音组合期间结果闪烁
function onSearchInput(value: string) {
  if (store.search === value) return
  q.value = value
}
onMounted(() => {
  window.addEventListener('keydown', onEscape, true)
  window.addEventListener('resize', syncFilterWidth)
  window.addEventListener(SEARCH_HISTORY_CLEARED_EVENT, clearRecent)
  syncFilterWidth()
  // 供输入法组合态测试/事件监听保留
  void onSearchInput
})

// ---- 组合筛选：分类 + 标签多选（OR）+ 状态 + 时间 ----
const tagFilter = computed<string[]>({
  get: () => store.filters.tags,
  set: (v) => { store.setTagFilter(Array.isArray(v) ? v.map(String) : []) },
})
const tagOptions = computed(() => store.data.tags.map((t) => ({ label: t, value: t })))
const tagMenuProps = { 'data-testid': 'tag-filter-menu' } as HTMLAttributes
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
  { label: '疑似失效', value: 'suspect' },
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

// ---- 添加下拉 / 更多菜单 ----
const addMenuOptions = [
  { type: 'item' as const, label: '批量添加', key: 'batch', props: { 'data-testid': 'add-menu-batch' } as HTMLAttributes },
  { type: 'item' as const, label: '从剪贴板添加', key: 'clipboard', props: { 'data-testid': 'add-menu-clipboard' } as HTMLAttributes },
  { type: 'item' as const, label: '新建分类', key: 'category', props: { 'data-testid': 'add-menu-category' } as HTMLAttributes },
]
const moreMenuOptions = [
  { type: 'item' as const, label: '导入', key: 'import', props: { 'data-testid': 'btn-import-export' } as HTMLAttributes },
  { type: 'item' as const, label: '导出', key: 'export', props: { 'data-testid': 'btn-export' } as HTMLAttributes },
  { type: 'item' as const, label: '命令面板', key: 'palette', props: { 'data-testid': 'btn-open-palette' } as HTMLAttributes },
  { type: 'item' as const, label: '打开数据目录', key: 'data-dir', props: { 'data-testid': 'btn-open-data-dir' } as HTMLAttributes },
]
function onAddMenu(key: string) {
  if (key === 'batch') emit('add-batch')
  else if (key === 'clipboard') emit('add-clipboard')
  else if (key === 'category') emit('add-category')
}
function onMoreMenu(key: string) {
  if (key === 'import' || key === 'export') emit('import-export', key)
  else if (key === 'palette') emit('palette')
  else if (key === 'data-dir') emit('open-data-dir')
}
</script>

<template>
  <header class="topbar" role="toolbar" aria-label="主页工具栏">
    <div class="search-wrap">
      <n-input
        v-model:value="q"
        class="topbar-search"
        data-testid="search-input"
        placeholder="搜索名称、网址、备注、分类或标签…"
        clearable
        aria-label="搜索收藏"
        @focus="onSearchFocus"
        @blur="onSearchBlur"
        @keydown.enter="onSearchEnter"
      >
        <template #prefix><Search :size="16" class="topbar-icon" /></template>
      </n-input>
      <div v-if="recentOpen && recent.length && recentSearchEnabled" class="search-history" data-testid="search-history" role="listbox" aria-label="最近搜索">
        <span class="history-title">最近搜索</span>
        <button
          v-for="word in recent"
          :key="word"
          type="button"
          class="history-chip"
          role="option"
          :title="word"
          @mousedown.prevent
          @click="useRecent(word)"
        >{{ word }}</button>
        <button type="button" class="history-clear" data-testid="search-history-clear" @mousedown.prevent @click="clearRecent">清除</button>
      </div>
    </div>

    <n-popover v-model:show="filterOpen" trigger="click" placement="bottom-start" :width="filterWidth">
      <template #trigger>
        <n-button
          ref="filterBtnEl"
          class="topbar-btn filter-btn"
          quaternary
          data-testid="filter-toggle"
          title="筛选"
          :aria-label="store.activeFilterCount ? `筛选，已生效 ${store.activeFilterCount} 项` : '筛选'"
          :type="store.activeFilterCount ? 'primary' : 'default'"
        ><SlidersHorizontal :size="16" /><span class="btn-label">筛选</span><span v-if="store.activeFilterCount" class="filter-badge" data-testid="filter-count">{{ store.activeFilterCount }}</span></n-button>
      </template>
      <div class="filter-panel" data-testid="filter-panel">
        <div class="filter-head">
          <b>组合筛选</b>
          <span class="filter-active" data-testid="filter-active-count">已生效 {{ store.activeFilterCount }} 项</span>
          <n-button quaternary size="tiny" data-testid="filter-reset" @click="reset">重置</n-button>
        </div>
        <label class="filter-label" id="filter-label-category">分类</label>
        <n-select v-model:value="categoryFilter" v-model:show="menuOpen.category" data-testid="filter-category" size="small" :options="categoryFilterOptions" aria-labelledby="filter-label-category" />
        <label class="filter-label" id="filter-label-tags">标签（任一匹配）</label>
        <n-select
          v-model:value="tagFilter"
          v-model:show="menuOpen.tags"
          multiple
          data-testid="tag-filter"
          :options="tagOptions"
          size="small"
          :menu-props="tagMenuProps"
          aria-labelledby="filter-label-tags"
          placeholder="选择标签"
        />
        <label class="filter-label" id="filter-label-status">状态</label>
        <n-select v-model:value="statusFilter" v-model:show="menuOpen.status" data-testid="filter-status" size="small" :options="statusOptions" aria-labelledby="filter-label-status" />
        <label class="filter-label" id="filter-label-time">时间</label>
        <n-select v-model:value="timeFilter" v-model:show="menuOpen.time" data-testid="filter-time" size="small" :options="timeOptions" aria-labelledby="filter-label-time" />
        <div class="filter-saved">
          <button
            type="button"
            class="filter-saved-toggle"
            data-testid="filter-saved-toggle"
            :aria-expanded="savedOpen"
            aria-controls="filter-saved-body"
            @click="savedOpen = !savedOpen"
          >
            <ChevronRight v-if="!savedOpen" :size="13" /><ChevronDown v-else :size="13" />
            保存与应用筛选方案（{{ store.savedFilters.length }}）
          </button>
          <div v-if="savedOpen" id="filter-saved-body" class="filter-saved-body">
            <div class="filter-save">
              <n-input
                v-model:value="newFilterName"
                data-testid="filter-name"
                size="small"
                placeholder="筛选名称"
                @keyup.enter="onSaveEnter"
              />
              <n-button size="small" type="primary" data-testid="filter-save" @click="saveCurrentFilter">保存</n-button>
            </div>
            <div v-if="store.savedFilters.length" class="saved-list">
              <div v-for="f in store.savedFilters" :key="f.id" class="saved-row">
                <span class="saved-name" :title="f.name" :aria-label="'筛选方案 ' + f.name">{{ f.name }}</span>
                <n-button quaternary size="tiny" :data-testid="'filter-apply-' + f.id" @click="store.applySavedFilter(f.id)">应用</n-button>
                <n-button quaternary size="tiny" :data-testid="'filter-delete-' + f.id" @click="store.deleteSavedFilter(f.id)"><Trash2 :size="12" /></n-button>
              </div>
            </div>
            <p v-else class="filter-saved-empty">还没有保存的筛选方案</p>
          </div>
        </div>
      </div>
    </n-popover>

    <div class="segmented check-segmented">
      <n-button
        class="seg-main"
        :type="store.checking ? 'error' : 'default'"
        data-testid="btn-check-all"
        :title="store.checking ? '取消检测' : '按当前范围检测'"
        @click="runCheck"
      ><component :is="store.checking ? Square : Activity" :size="16" /><span class="btn-label">{{ store.checking ? '取消检测' : '检测' }}</span></n-button>
      <n-select
        class="scope-select"
        data-testid="check-scope"
        :value="store.settings.checkScope"
        :options="scopeOptions"
        :disabled="store.checking"
        :menu-props="{ class: 'scope-menu' }"
        aria-label="检测范围"
        @update:value="setCheckScope"
      />
    </div>

    <div class="segmented add-segmented">
      <n-button type="primary" class="seg-main" data-testid="btn-add" title="添加站点" @click="emit('add')">
        <Plus :size="16" /><span class="btn-label">添加</span>
      </n-button>
      <n-dropdown trigger="click" :options="addMenuOptions" @select="onAddMenu">
        <n-button type="primary" class="seg-arrow" data-testid="btn-add-more" title="更多添加方式" aria-label="更多添加方式">
          <ChevronDown :size="14" />
        </n-button>
      </n-dropdown>
    </div>

    <n-dropdown trigger="click" :options="moreMenuOptions" @select="onMoreMenu">
      <n-button class="topbar-btn more-btn" quaternary data-testid="btn-more" title="更多" aria-label="更多">
        <Ellipsis :size="18" /><span class="btn-label">更多</span>
      </n-button>
    </n-dropdown>

    <n-button
      class="topbar-btn settings-btn"
      quaternary
      data-testid="btn-settings"
      title="设置"
      aria-label="设置"
      @click="emit('settings')"
    ><Settings :size="16" /></n-button>
  </header>
</template>

<style scoped>
.search-wrap { position:relative; flex:1; min-width:120px; }
.search-wrap :deep(.topbar-search) { width:100%; }
.search-history {
  position:absolute; left:0; right:0; top:calc(100% + 4px); z-index:30;
  display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:8px 10px;
  background:var(--bg); border:1px solid var(--line); border-radius:var(--radius-overlay);
  box-shadow:var(--shadow-md);
}
.history-title { font-size:12px; color:var(--text-2); font-weight:600; }
.history-chip, .history-clear {
  height:24px; padding:0 8px; font-size:12px; border-radius:var(--radius-chip);
  border:1px solid var(--line); background:var(--side); color:var(--text);
}
.history-chip { max-width:160px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.history-clear { margin-left:auto; border-color:transparent; background:transparent; color:var(--text-2); }
.history-clear:hover { color:var(--primary); background:var(--hover); }
.segmented :deep(.n-button__content), .topbar-btn :deep(.n-button__content) { gap:5px; }
.segmented .seg-main { padding-inline:12px; }
.segmented .seg-arrow { border-left:1px solid color-mix(in srgb, currentColor 38%, transparent); }
.check-segmented .seg-main { position:relative; }
.check-segmented .seg-main:hover, .check-segmented .seg-main:focus-visible { z-index:1; }
.segmented { display:inline-flex; align-items:center; flex:none; }
.segmented .seg-main { border-top-right-radius:0; border-bottom-right-radius:0; }
.segmented .seg-arrow { border-top-left-radius:0; border-bottom-left-radius:0; padding:0 8px; margin-left:0; }
.scope-select { width:120px; margin-left:-1px; flex:none; }
.scope-select :deep(.n-base-selection .n-base-selection__border),
.scope-select :deep(.n-base-selection .n-base-selection__state-border) { border-top-left-radius:0; border-bottom-left-radius:0; }
.scope-select :deep(.n-base-selection) { border-top-left-radius:0; border-bottom-left-radius:0; height:34px; }
.scope-select :deep(.n-base-selection-label) { font-size:13px; }
:global(.scope-menu) { min-width:144px; }
.topbar-btn { flex:none; }
.filter-active { font-size:12px; color:var(--text-2); margin-right:auto; margin-left:8px; }
.filter-panel :deep(.n-select) { width:100%; }
.recent { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:12px; color:var(--text-2); }
@media (max-width: 1199px) {
  :global(.topbar) { gap:6px; padding:8px 10px; }
}
@media (max-width: 999px) {
  .filter-btn .btn-label, .more-btn .btn-label { display:none; }
  /* 窄窗先缩搜索区，不缩小检测范围文字 */
  .search-wrap { min-width: 80px; }
  .scope-select { width: 120px; }
}
</style>
