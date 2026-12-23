<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, ChevronDown, Folder, FolderOpen } from 'lucide-vue-next'
import { useAppStore } from '../store/app'
import type { Category, View } from '../types'
const store = useAppStore()
const props = withDefaults(defineProps<{ cat: Category; depth: number; forceExpanded?: boolean }>(), { forceExpanded: false })
const dragOver = ref(false)
const collapsed = computed(() => !props.forceExpanded && store.settings.collapsedCategories.includes(props.cat.id))
const count = computed(() => store.categoryCounts[props.cat.id] ?? 0)

function setView(kind: View['kind'], id?: string) { store.view = { kind, id } }
function onCatDragStart(e: DragEvent) {
  if (!e.dataTransfer) return
  e.dataTransfer.setData('application/x-cat-id', props.cat.id)
  e.dataTransfer.effectAllowed = 'move'
}
function onDrop(e: DragEvent) {
  e.preventDefault()
  dragOver.value = false
  const raw = e.dataTransfer?.getData('application/x-site-id')
  if (raw) {
    store.moveSites(raw.split(','), props.cat.id)
    return
  }
  const catId = e.dataTransfer?.getData('application/x-cat-id')
  if (catId) store.moveCategory(catId, props.cat.id)
}
function onDragOver(e: DragEvent) {
  const types = e.dataTransfer?.types ?? []
  if (types.includes('application/x-site-id') || types.includes('application/x-cat-id')) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    dragOver.value = true
  }
}
function onDragLeave() { dragOver.value = false }
</script>

<template>
  <div class="tree-node" :style="{ '--depth': depth }">
    <div
      :class="['row', 'tree-row', { 'is-child': depth > 0, 'has-children': cat.children.length > 0, active: store.view.kind === 'category' && store.view.id === cat.id, 'drop-over': dragOver }]"
      data-ctx="category"
      :data-category-id="cat.id"
      :data-depth="depth"
      draggable="true"
      @click="setView('category', cat.id)"
      @dragstart="onCatDragStart($event)"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <span v-if="depth > 0" class="tree-guide" aria-hidden="true"></span>
      <button v-if="cat.children.length" class="collapse-arrow" :aria-expanded="!collapsed" :aria-label="'切换子分类 ' + cat.name"
        @click.stop="store.toggleCategoryCollapse(cat.id)">
        <ChevronRight v-if="collapsed" :size="13" /><ChevronDown v-else :size="13" />
      </button>
      <span v-else class="arrow-space" />
      <button class="tree-name" :title="cat.name">
        <component :is="cat.children.length && !collapsed ? FolderOpen : Folder" v-if="depth === 0" :size="16" />
        <span>{{ cat.name }}</span>
        <span v-if="store.settings.showCategoryCounts !== false && (count > 0 || store.settings.hideZeroCounts === false)" class="cnt">{{ count }}</span>
      </button>
    </div>
    <div class="children" v-if="!collapsed">
      <CategoryNode v-for="cc in cat.children" :key="cc.id" :cat="cc" :depth="depth + 1" :force-expanded="forceExpanded" />
    </div>
  </div>
</template>
