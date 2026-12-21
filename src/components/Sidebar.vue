<script setup lang="ts">
import { computed, ref } from 'vue'
import { NDropdown } from 'naive-ui'
import { AlertTriangle, Trash2, Layers, Inbox, Star, History, Plus, Ellipsis, ChevronRight, ChevronDown } from 'lucide-vue-next'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import type { View } from '../types'
import CategoryNode from './CategoryNode.vue'
import AddCategoryModal from './AddCategoryModal.vue'
const store = useAppStore()
const showAdd = ref(false)
function setView(kind: View['kind'], id?: string) { store.view = { kind, id } }
function onAllMenu(e: MouseEvent) { e.preventDefault(); showAdd.value = true }
function isCollapsed(g: string) { return store.settings.sidebarCollapsed.includes(g) }
function toggleGroup(g: string) {
  const cur = store.settings.sidebarCollapsed
  const next = cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g]
  store.updateSettings({ sidebarCollapsed: next })
}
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
  if (raw) {
    store.moveSites(raw.split(','), null)
  }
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
  if (raw) {
    store.addTagsToSites(raw.split(','), [t])
  }
}
const emit = defineEmits(['manage'])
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
const views = [
  { key:'recent', label:'最近访问' }, { key:'frequent', label:'经常访问' },
  { key:'new', label:'最近添加' }, { key:'idle', label:'90 天未访问' },
] as const
const activity = computed(() => views.find(v => v.key === store.view.kind))
const limit = 6
const expanded = ref(false)
const rankedTags = computed(() => {
  const counts = new Map<string, number>()
  for (const site of store.data.sites)
    for (const tag of site.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...store.data.tags].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
})
const visibleTags = computed(() => {
  const tags = rankedTags.value
  if (expanded.value || tags.length <= limit) return tags
  const visible = tags.slice(0, limit)
  const active = store.view.kind === 'tag' && store.view.id
  if (active && tags.includes(active) && !visible.includes(active)) visible[limit - 1] = active
  return visible
})
</script>

<template>
  <aside class="sidebar">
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
      <button class="side-row" :class="{active: store.view.kind === 'stars'}" @click="setView('stars')">
        <Star :size="16" />星标收藏<span class="cnt">{{ store.data.sites.filter(s => s.starred).length }}</span>
      </button>
      <n-dropdown trigger="click" :options="[...views]" @select="key => setView(key)">
        <button class="side-row" :class="{active:activity}"><History :size="16" />{{ activity?.label ?? '访问与添加' }}<ChevronDown class="cnt" :size="13" /></button>
      </n-dropdown>
      <div class="group-head">
        <button class="group-label" :aria-expanded="!isCollapsed('分类')" @click="toggleGroup('分类')">
          <ChevronRight v-if="isCollapsed('分类')" :size="13" /><ChevronDown v-else :size="13" />我的分类
        </button>
        <button class="group-btn" title="新建分类" aria-label="新建分类" @click="showAdd = true"><Plus :size="16" /></button>
        <n-dropdown trigger="click" :options="actions" @select="categoryAction">
          <button class="group-btn" title="分类操作" aria-label="分类操作"><Ellipsis :size="16" /></button>
        </n-dropdown>
      </div>
      <template v-if="!isCollapsed('分类')">
        <CategoryNode v-for="c in store.data.categories" :key="c.id" :cat="c" :depth="0" />
      </template>
      <div class="sidebar-tags">
        <button class="group-label" :aria-expanded="!isCollapsed('标签')" @click="toggleGroup('标签')">
          <ChevronRight v-if="isCollapsed('标签')" :size="13" /><ChevronDown v-else :size="13" />标签
          <span>{{ store.data.tags.length }}</span>
        </button>
        <div v-if="!isCollapsed('标签')" class="tag-list">
          <button v-for="t in visibleTags" :key="t" :title="t" class="tag-chip"
            data-ctx="tag" :data-tag="t"
            :class="{ active: store.view.kind === 'tag' && store.view.id === t, 'drop-over': tagDrop === t }"
            draggable="true" @click="setView('tag', t)" @dragstart="onTagDragStart($event, t)"
            @dragover="onTagDragOver($event, t)" @dragleave="tagDrop = null" @drop="onTagDrop($event, t)">
            {{ t }}
          </button>
          <button v-if="store.data.tags.length > limit" class="tag-more" :aria-expanded="expanded" @click="expanded = !expanded">
            {{ expanded ? '收起' : '更多 +' + (store.data.tags.length - limit) }}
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
    </div>
    <AddCategoryModal v-if="showAdd" :parent-id="null" @created="created" @close="showAdd = false" />
  </aside>
</template>
