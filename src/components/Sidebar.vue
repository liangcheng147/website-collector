<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { NDropdown } from 'naive-ui'
import {
  AlertTriangle, Trash2, Layers, Inbox, Star, History, Plus, Ellipsis, ChevronRight, ChevronDown,
  PanelLeftClose, PanelLeftOpen, FolderTree, Tags, Search, Settings2,
} from 'lucide-vue-next'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import { countCategories, filterCategoryTree, findCategoryAncestors } from '../store/tree'
import { tagColorClass } from '../utils/tagColors'
import type { View } from '../types'
import CategoryNode from './CategoryNode.vue'
import AddCategoryModal from './AddCategoryModal.vue'

const store = useAppStore()
const emit = defineEmits(['manage'])
const showAdd = ref(false)
const folded = computed(() => store.sidebarFolded)
const flyout = ref<'categories' | 'tags' | null>(null)

function setView(kind: View['kind'], id?: string) {
  store.setView({ kind, id })
}
function toggleFold() { store.toggleSidebarFold() }
function toggleFlyout(kind: 'categories' | 'tags') {
  flyout.value = flyout.value === kind ? null : kind
}
function onAllMenu(e: MouseEvent) { e.preventDefault(); showAdd.value = true }
function isCollapsed(g: string) { return store.settings.sidebarCollapsed.includes(g) }
function toggleGroup(g: string) {
  const cur = store.settings.sidebarCollapsed
  const next = cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g]
  void store.updateSettings({ sidebarCollapsed: next })
}

// ---- 自动展开当前分类的祖先路径；保留其他折叠记忆 ----
function expandCurrentPath() {
  if (store.view.kind !== 'category' || !store.view.id || store.view.id === UNCATEGORIZED_ID) return
  const ancestors = findCategoryAncestors(store.data.categories, store.view.id)
  if (!ancestors.length) return
  const collapsed = store.settings.collapsedCategories
  const remaining = collapsed.filter(id => !ancestors.includes(id))
  if (remaining.length !== collapsed.length) void store.updateSettings({ collapsedCategories: remaining })
}
watch(() => [store.view.kind, store.view.id], () => {
  expandCurrentPath()
  flyout.value = null
}, { immediate: true })

// ---- 拖放：站点/分类 ----
const allDrop = ref(false)
function onAllDragOver(e: DragEvent) {
  if (e.dataTransfer?.types.includes('application/x-cat-id')) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    allDrop.value = true
  }
}
function onAllDrop(e: DragEvent) {
  e.preventDefault()
  allDrop.value = false
  const catId = e.dataTransfer?.getData('application/x-cat-id')
  if (catId) store.moveCategory(catId, null)
}
const uncatDrop = ref(false)
function onUncatDragOver(e: DragEvent) {
  if (e.dataTransfer?.types.includes('application/x-site-id')) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    uncatDrop.value = true
  }
}
function onUncatDrop(e: DragEvent) {
  e.preventDefault()
  uncatDrop.value = false
  const raw = e.dataTransfer?.getData('application/x-site-id')
  if (raw) store.moveSites(raw.split(','), null)
}
const tagDrop = ref<string | null>(null)
function onTagDragStart(e: DragEvent, t: string) {
  if (!e.dataTransfer) return
  e.dataTransfer.setData('application/x-tag', t)
  e.dataTransfer.effectAllowed = 'copy'
}
function onTagDragOver(e: DragEvent, t: string) {
  if (e.dataTransfer?.types.includes('application/x-site-id')) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    tagDrop.value = t
  }
}
function onTagDrop(e: DragEvent, t: string) {
  e.preventDefault()
  tagDrop.value = null
  const raw = e.dataTransfer?.getData('application/x-site-id')
  if (raw) store.addTagsToSites(raw.split(','), [t])
}

const actions = [
  { label: '展开全部', key: 'expand' }, { label: '收起全部', key: 'collapse' },
  { label: '分类管理', key: 'manage' },
]
function categoryAction(key: string) {
  if (key === 'manage') { emit('manage'); return }
  if (isCollapsed('分类')) toggleGroup('分类')
  if (key === 'expand') store.expandAllCategories()
  else store.collapseAllCategories()
}
function created(id: string) {
  if (isCollapsed('分类')) toggleGroup('分类')
  setView('category', id)
  showAdd.value = false
}

// ---- 分类搜索：仅总数 > 15 时显示 ----
const hasCategorySearch = computed(() => countCategories(store.data.categories) > 15)
const categorySearchOpen = ref(false)
const categoryQuery = ref('')
const filteredCategories = computed(() => categoryQuery.value.trim()
  ? filterCategoryTree(store.data.categories, categoryQuery.value)
  : store.data.categories)
const forceCategoryExpanded = computed(() => !!categoryQuery.value.trim())
function toggleCategorySearch() {
  categorySearchOpen.value = !categorySearchOpen.value
  if (!categorySearchOpen.value) categoryQuery.value = ''
}

// ---- 历史视图 ----
const views = [
  { key: 'recent', label: '最近访问' }, { key: 'frequent', label: '经常访问' },
  { key: 'new', label: '最近添加' }, { key: 'idle', label: '90 天未访问' },
] as const
const activity = computed(() => views.find(v => v.key === store.view.kind))

// ---- 标签：组内最多 6 个，展开只改变显示数量，不另开浮层 ----
const limit = 6
const tagExpanded = ref(false)
const tagMoreEl = ref<HTMLElement>()
const rankedTags = computed(() => {
  const counts = new Map<string, number>()
  for (const site of store.data.sites)
    for (const tag of site.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...store.data.tags].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
})
const requiredTags = computed(() => {
  const set = new Set<string>()
  if (store.view.kind === 'tag' && store.view.id) set.add(store.view.id)
  for (const t of store.filters.tags) set.add(t)
  return set
})
/** 收起时实际显示：前 6 个，被选中但靠后的标签替换末尾未选项，不重复、不改库内顺序。 */
const collapsedTags = computed(() => {
  const tags = rankedTags.value
  if (tags.length <= limit) return tags
  const visible = tags.slice(0, limit)
  const required = requiredTags.value
  const missing = tags.filter(t => required.has(t) && !visible.includes(t))
  if (!missing.length) return visible
  const freeIdx: number[] = []
  visible.forEach((t, i) => { if (!required.has(t)) freeIdx.push(i) })
  const slots = freeIdx.slice(Math.max(0, freeIdx.length - missing.length))
  missing.forEach((t, i) => {
    if (i < slots.length) visible[slots[i]] = t
    else visible.push(t)
  })
  return visible
})
/** 无可折叠项时不显示展开按钮，避免出现 +0。 */
const canExpand = computed(() => rankedTags.value.length > collapsedTags.value.length)
const hiddenTagCount = computed(() => Math.max(0, rankedTags.value.length - collapsedTags.value.length))
/** 展开时保留收起顺序，后续标签按原排序继续自然换行。 */
const displayTags = computed(() => {
  if (!tagExpanded.value) return collapsedTags.value
  const base = collapsedTags.value
  return [...base, ...rankedTags.value.filter(t => !base.includes(t))]
})
function isTagActive(t: string) {
  return (store.view.kind === 'tag' && store.view.id === t) || store.filters.tags.includes(t)
}
function pickTag(t: string) {
  setView('tag', t)
}
/** 收起后若焦点落在已删除的标签上，移回仍可聚焦的展开按钮。 */
function restoreTagFocus() {
  if (document.activeElement && document.activeElement !== document.body) return
  tagMoreEl.value?.focus()
}
function toggleTagExpanded() {
  tagExpanded.value = !tagExpanded.value
  if (!tagExpanded.value) void nextTick(restoreTagFocus)
}
// 展开状态只记当前会话；换库、标签增删或已无可折叠项时回到默认。
watch(() => store.data.tags.join('\u0000'), () => { tagExpanded.value = false })
watch(canExpand, (v) => { if (!v) tagExpanded.value = false })
</script>

<template>
  <aside class="sidebar" :class="{ folded }" :data-folded="folded ? 'true' : 'false'">
    <template v-if="folded">
      <nav class="sidebar-rail" data-testid="sidebar-rail" aria-label="折叠侧栏">
        <button class="rail-btn" data-testid="side-fold-toggle" title="展开侧栏（Ctrl+B）" aria-label="展开侧栏" @click="toggleFold">
          <PanelLeftOpen :size="17" />
        </button>
        <button class="rail-btn" :class="{ active: store.view.kind === 'all' }" data-testid="side-rail-all" title="全部网站" aria-label="全部网站" @click="setView('all')">
          <Layers :size="17" />
        </button>
        <button class="rail-btn" :class="{ active: store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID, 'drop-over': uncatDrop }" data-testid="side-rail-uncat" title="未分类" aria-label="未分类"
          @click="setView('category', UNCATEGORIZED_ID)" @dragover="onUncatDragOver" @dragleave="uncatDrop = false" @drop="onUncatDrop">
          <Inbox :size="17" />
        </button>
        <button class="rail-btn" :class="{ active: store.view.kind === 'stars' }" data-testid="side-rail-stars" title="星标收藏" aria-label="星标收藏" @click="setView('stars')">
          <Star :size="17" />
        </button>
        <n-dropdown trigger="click" :options="[...views]" @select="key => setView(key)">
          <button class="rail-btn" :class="{ active: !!activity }" data-testid="side-rail-history" :title="activity?.label ?? '访问与添加'" :aria-label="activity?.label ?? '访问与添加'">
            <History :size="17" />
          </button>
        </n-dropdown>
        <button class="rail-btn" :class="{ active: flyout === 'categories' }" data-testid="side-rail-categories" title="分类" aria-label="分类" :aria-expanded="flyout === 'categories'" @click="toggleFlyout('categories')">
          <FolderTree :size="17" />
        </button>
        <button class="rail-btn" :class="{ active: flyout === 'tags' }" data-testid="side-rail-tags" title="标签" aria-label="标签" :aria-expanded="flyout === 'tags'" @click="toggleFlyout('tags')">
          <Tags :size="17" />
        </button>
        <div class="rail-spacer" />
        <button class="rail-btn" :class="{ active: store.view.kind === 'dead' }" data-testid="side-rail-dead" title="失效链接" aria-label="失效链接" @click="setView('dead')">
          <AlertTriangle :size="17" /><span v-if="store.deadCount" class="rail-badge">{{ store.deadCount }}</span>
        </button>
        <button class="rail-btn" :class="{ active: store.view.kind === 'recycle' }" data-testid="side-rail-recycle" title="回收站" aria-label="回收站" @click="setView('recycle')">
          <Trash2 :size="17" /><span v-if="store.trashedSites.length" class="rail-badge">{{ store.trashedSites.length }}</span>
        </button>
        <button class="rail-btn" data-testid="side-rail-manage" title="管理" aria-label="管理" @click="emit('manage')">
          <Settings2 :size="17" />
        </button>
      </nav>
      <div v-if="flyout" class="side-flyout" data-testid="side-flyout" role="dialog" :aria-label="flyout === 'categories' ? '分类' : '标签'">
        <div class="flyout-head">
          <b>{{ flyout === 'categories' ? '分类' : '标签' }}</b>
          <button class="flyout-close" aria-label="关闭浮层" @click="flyout = null"><ChevronRight :size="14" /></button>
        </div>
        <div v-if="flyout === 'categories'" class="flyout-body">
          <CategoryNode v-for="c in store.data.categories" :key="c.id" :cat="c" :depth="0" :force-expanded="true" />
        </div>
        <div v-else class="flyout-body flyout-tags">
          <button v-for="t in rankedTags" :key="t" class="flyout-tag" :class="[tagColorClass(store.tagColors[t]), { active: store.view.kind === 'tag' && store.view.id === t }]"
            :title="t" :data-tag="t" @click="pickTag(t)">{{ t }}</button>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="sidebar-head">
        <button class="side-fold-btn" data-testid="side-fold-toggle" title="折叠侧栏（Ctrl+B）" aria-label="折叠侧栏" @click="toggleFold">
          <PanelLeftClose :size="16" />
        </button>
      </div>
      <div class="sidebar-top">
        <button class="side-row" :class="{ active: store.view.kind === 'all', 'drop-over': allDrop }"
          @click="setView('all')" @contextmenu.prevent="onAllMenu"
          @dragover="onAllDragOver" @dragleave="allDrop = false" @drop="onAllDrop">
          <Layers :size="16" />全部网站<span class="cnt">{{ store.data.sites.length }}</span>
        </button>
        <button class="side-row" :class="{ active: store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID, 'drop-over': uncatDrop }"
          @click="setView('category', UNCATEGORIZED_ID)" @dragover="onUncatDragOver" @dragleave="uncatDrop = false" @drop="onUncatDrop">
          <Inbox :size="16" />未分类<span class="cnt">{{ store.uncategorizedCount }}</span>
        </button>
      </div>
      <div class="sidebar-scroll">
        <button class="side-row" :class="{ active: store.view.kind === 'stars' }" @click="setView('stars')">
          <Star :size="16" />星标收藏<span class="cnt">{{ store.data.sites.filter(s => s.starred).length }}</span>
        </button>
        <n-dropdown trigger="click" :options="[...views]" @select="key => setView(key)">
          <button class="side-row" :class="{ active: !!activity }" data-testid="side-history"><History :size="16" />{{ activity?.label ?? '访问与添加' }}<ChevronDown class="cnt" :size="13" /></button>
        </n-dropdown>
        <div class="group-head">
          <button class="group-label" :aria-expanded="!isCollapsed('分类')" @click="toggleGroup('分类')">
            <ChevronRight v-if="isCollapsed('分类')" :size="13" /><ChevronDown v-else :size="13" />我的分类
          </button>
          <button v-if="hasCategorySearch" class="group-btn" data-testid="category-search-toggle" title="搜索分类" aria-label="搜索分类" :aria-expanded="categorySearchOpen" @click="toggleCategorySearch">
            <Search :size="14" />
          </button>
          <button class="group-btn" title="新建分类" aria-label="新建分类" @click="showAdd = true"><Plus :size="16" /></button>
          <n-dropdown trigger="click" :options="actions" @select="categoryAction">
            <button class="group-btn" title="分类操作" aria-label="分类操作"><Ellipsis :size="16" /></button>
          </n-dropdown>
        </div>
        <input v-if="categorySearchOpen" v-model="categoryQuery" class="category-search" data-testid="category-search" type="search" placeholder="搜索分类" aria-label="搜索分类" />
        <template v-if="!isCollapsed('分类')">
          <CategoryNode v-for="c in filteredCategories" :key="c.id" :cat="c" :depth="0" :force-expanded="forceCategoryExpanded" />
          <div v-if="categoryQuery.trim() && !filteredCategories.length" class="category-empty">没有匹配的分类</div>
        </template>
        <div class="sidebar-tags" data-testid="sidebar-tags">
          <button class="group-label" :aria-expanded="!isCollapsed('标签')" @click="toggleGroup('标签')">
            <ChevronRight v-if="isCollapsed('标签')" :size="13" /><ChevronDown v-else :size="13" />标签
            <span>{{ store.data.tags.length }}</span>
          </button>
          <div v-if="!isCollapsed('标签')" id="sidebar-tag-list" class="tag-list" data-testid="tag-list">
            <button v-for="t in displayTags" :key="t" :title="t" class="tag-chip"
              data-ctx="tag" :data-tag="t"
              :class="[tagColorClass(store.tagColors[t]), { active: isTagActive(t), 'drop-over': tagDrop === t }]"
              draggable="true" @click="setView('tag', t)" @dragstart="onTagDragStart($event, t)"
              @dragover="onTagDragOver($event, t)" @dragleave="tagDrop = null" @drop="onTagDrop($event, t)">
              {{ t }}
            </button>
            <button v-if="canExpand" ref="tagMoreEl" class="tag-more" :aria-expanded="tagExpanded" aria-controls="sidebar-tag-list" data-testid="tag-more" @click="toggleTagExpanded">
              {{ tagExpanded ? '收起' : '展开全部 +' + hiddenTagCount }}
            </button>
          </div>
        </div>
      </div>
      <div class="sidebar-foot">
        <button class="side-row" :class="{ active: store.view.kind === 'dead' }" @click="setView('dead')">
          <AlertTriangle :size="16" />失效链接<span class="cnt" :class="{ warning: store.deadCount }">{{ store.deadCount }}</span>
        </button>
        <button class="side-row" :class="{ active: store.view.kind === 'recycle' }" @click="setView('recycle')">
          <Trash2 :size="16" />回收站<span class="cnt">{{ store.trashedSites.length }}</span>
        </button>
        <div class="side-foot-actions">
          <button class="side-action" data-testid="side-manage" title="管理分类、标签、重复链接和链接健康" @click="emit('manage')"><Settings2 :size="14" />管理中心</button>
        </div>
      </div>
    </template>

    <AddCategoryModal v-if="showAdd" :parent-id="null" @created="created" @close="showAdd = false" />
  </aside>
</template>
