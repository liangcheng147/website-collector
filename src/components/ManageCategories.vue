<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { NButton, NCheckbox, NDropdown, NInput, NSelect, useDialog } from 'naive-ui'
import type { DropdownOption } from 'naive-ui'
import { useAppStore } from '../store/app'
import { filterCategoryTree } from '../store/tree'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import type { Category } from '../types'
import ManageCategoryDialog from './ManageCategoryDialog.vue'

const props = defineProps<{ search: string }>()
const emit = defineEmits<{ (e: 'update:search', v: string): void; (e: 'back'): void }>()
const store = useAppStore()
const dialog = useDialog()

const filter = ref<'all' | 'top' | 'child' | 'empty'>('all')
const collapsed = ref<Set<string>>(new Set())
const selected = ref<string[]>([])
const activeId = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editingName = ref('')
const dragId = ref<string | null>(null)
const dropTarget = ref<{ id: string; position: 'before' | 'inside' | 'after' } | null>(null)
const dialogState = ref<{ mode: 'add' | 'move' | 'merge' | 'delete'; selectedIds: string[]; presetParentId?: string | null } | null>(null)

const searchText = computed({
  get: () => props.search,
  set: (v: string) => emit('update:search', v),
})

interface Row {
  id: string
  name: string
  depth: number
  parentId: string | null
  siteCount: number
  directChildCount: number
  empty: boolean
}

const rows = computed<Row[]>(() => {
  const tree = filterCategoryTree(store.data.categories, props.search)
  const out: Row[] = []
  const walk = (list: typeof tree, depth: number, parentId: string | null) => {
    for (const c of list) {
      const stat = store.categoryStats[c.id]
      out.push({
        id: c.id,
        name: c.name,
        depth,
        parentId,
        siteCount: stat?.siteCount ?? 0,
        directChildCount: c.children.length,
        empty: stat?.empty ?? true,
      })
      if (!collapsed.value.has(c.id) || props.search.trim()) walk(c.children, depth + 1, c.id)
    }
  }
  walk(tree, 0, null)
  return out
})

const filteredRows = computed(() => {
  if (filter.value === 'top') return rows.value.filter(r => r.depth === 0)
  if (filter.value === 'child') return rows.value.filter(r => r.depth > 0)
  if (filter.value === 'empty') return rows.value.filter(r => r.empty)
  return rows.value
})

const selectedRoots = computed(() => selected.value.filter(id =>
  !selected.value.some(other => other !== id && collectIds(store.data.categories, other).includes(id)),
))

const allSelected = computed(() => filteredRows.value.length > 0 && filteredRows.value.every(r => selected.value.includes(r.id)))
const someSelected = computed(() => selected.value.length > 0 && !allSelected.value)
const summary = computed(() => `显示 ${filteredRows.value.length} / ${store.flatCategories.length} 个分类 · ${store.data.sites.length} 个网站`)

function collectIds(list: Category[], id: string): string[] {
  const out: string[] = []
  const walk = (nodes: Category[]) => {
    for (const c of nodes) {
      if (c.id === id) {
        const collect = (n: Category) => {
          out.push(n.id)
          n.children.forEach(collect)
        }
        collect(c)
        return
      }
      walk(c.children)
    }
  }
  walk(list)
  return out
}

function toggleCollapse(id: string) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}
function expandAll() { collapsed.value = new Set() }
function collapseAll() {
  const next = new Set<string>()
  const walk = (list: { id: string; children: unknown[] }[]) => {
    for (const c of list) {
      if (c.children.length) next.add(c.id)
      walk(c.children as { id: string; children: unknown[] }[])
    }
  }
  walk(store.data.categories)
  collapsed.value = next
}
function toggleSelect(id: string) {
  selected.value = selected.value.includes(id)
    ? selected.value.filter(x => x !== id)
    : [...selected.value, id]
}
function selectAll() {
  selected.value = allSelected.value ? [] : filteredRows.value.map(r => r.id)
}
function onRowClick(e: MouseEvent, row: Row) {
  if ((e.target as HTMLElement).closest('button,input,.n-checkbox,.n-dropdown')) return
  activeId.value = row.id
  if (e.ctrlKey || e.metaKey) toggleSelect(row.id)
  else if (e.shiftKey) {
    const ids = filteredRows.value.map(r => r.id)
    const from = ids.indexOf(activeId.value ?? row.id)
    const to = ids.indexOf(row.id)
    if (from >= 0 && to >= 0) selected.value = ids.slice(Math.min(from, to), Math.max(from, to) + 1)
    else selected.value = [row.id]
  } else selected.value = [row.id]
}
function parentName(row: Row) {
  return store.flatCategories.find(c => c.id === row.parentId)?.name ?? '—'
}
function startEdit(row: Row) {
  editingId.value = row.id
  editingName.value = row.name
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('[data-testid="category-edit-input"] input')?.focus()
  })
}
function saveEdit() {
  if (!editingId.value) return
  const result = store.renameCategory(editingId.value, editingName.value)
  if (result.ok) editingId.value = null
  else store.flash(result.error ?? '重命名失败')
}
function cancelEdit() { editingId.value = null }
function onNameKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); saveEdit() }
  else if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
}
function onDragStart(e: DragEvent, row: Row) {
  dragId.value = row.id
  e.dataTransfer?.setData('text/plain', row.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDragOver(e: DragEvent, row: Row) {
  if (!dragId.value || dragId.value === row.id) return
  e.preventDefault()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const y = e.clientY - rect.top
  const position = y < rect.height * 0.25 ? 'before' : y > rect.height * 0.75 ? 'after' : 'inside'
  dropTarget.value = { id: row.id, position }
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}
function onDrop(e: DragEvent) {
  e.preventDefault()
  const id = dragId.value
  const target = dropTarget.value
  resetDrag()
  if (!id || !target) return
  const result = store.moveCategoryRelative(id, target.id, target.position)
  if (!result.ok) store.flash(result.error ?? '移动失败')
}
function onDragEnd() { resetDrag() }
function resetDrag() { dragId.value = null; dropTarget.value = null }
function dropClass(row: Row) {
  if (dropTarget.value?.id !== row.id) return ''
  return `drop-${dropTarget.value.position}`
}
function openDialog(mode: 'add' | 'move' | 'merge' | 'delete', ids: string[] = selectedRoots.value, presetParentId: string | null = null) {
  dialogState.value = { mode, selectedIds: ids, presetParentId }
}
function rowMenuOptions(row: Row): DropdownOption[] {
  return [
    { label: '重命名', key: 'rename' },
    { label: '新建子分类', key: 'add-child', disabled: row.depth >= 2 },
    { label: '移动', key: 'move' },
    { label: '合并到…', key: 'merge' },
    { type: 'divider', key: 'd1' },
    { label: '删除', key: 'delete' },
  ]
}
function onRowAction(key: string, row: Row) {
  if (key === 'rename') startEdit(row)
  else if (key === 'add-child') openDialog('add', [], row.id)
  else if (key === 'move') openDialog('move', [row.id])
  else if (key === 'merge') openDialog('merge', [row.id])
  else if (key === 'delete') openDialog('delete', [row.id])
}
function filterByCategory(row: Row) {
  store.setView({ kind: 'category', id: row.id })
  store.filters.categoryId = row.id
  emit('back')
}
function cleanEmpty() {
  const ids = store.emptyCategoryIds
  if (!ids.length) return
  const d = dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '清理空分类',
    content: `将删除 ${ids.length} 个自身及所有后代都没有网站的分类。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => {
      store.deleteCategories(ids, 'move-to-uncategorized')
      d.destroy()
    },
  })
}
</script>

<template>
  <div class="manage-page" data-testid="manage-categories">
    <div class="manage-toolbar">
      <n-input v-model:value="searchText" class="manage-search" data-testid="manage-search" placeholder="搜索分类" clearable />
      <n-select v-model:value="filter" class="manage-filter" data-testid="category-filter" :options="[
        { label: '全部分类', value: 'all' },
        { label: '顶级分类', value: 'top' },
        { label: '子级分类', value: 'child' },
        { label: '空分类', value: 'empty' },
      ]" />
      <n-button size="small" @click="expandAll">展开全部</n-button>
      <n-button size="small" @click="collapseAll">收起全部</n-button>
      <n-button size="small" type="primary" data-testid="category-add" @click="openDialog('add')">添加分类</n-button>
      <n-button size="small" :disabled="!store.emptyCategoryIds.length" data-testid="category-clean-empty" @click="cleanEmpty">清理空分类</n-button>
      <span class="manage-summary">{{ summary }}</span>
    </div>

    <div v-if="selected.length" class="manage-batchbar" data-testid="category-batchbar">
      <b>已选 {{ selected.length }} 个</b>
      <n-button size="small" @click="openDialog('move')">移动</n-button>
      <n-button size="small" @click="openDialog('merge')">合并</n-button>
      <n-button size="small" type="error" @click="openDialog('delete')">删除</n-button>
      <n-button size="small" quaternary @click="selected = []">取消选择</n-button>
    </div>

    <div class="manage-table-wrap">
      <table class="manage-table" data-testid="category-table">
        <thead>
          <tr>
            <th class="controls"><n-checkbox :checked="allSelected" :indeterminate="someSelected" @update:checked="selectAll" /></th>
            <th>名称</th>
            <th class="num">网站数</th>
            <th class="num">子分类</th>
            <th>父级</th>
            <th class="actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in filteredRows"
            :key="row.id"
            :data-category-id="row.id"
            :class="[dropClass(row), { 'row-selected': selected.includes(row.id), 'row-active': activeId === row.id }]"
            draggable="true"
            @click="onRowClick($event, row)"
            @dblclick="startEdit(row)"
            @dragstart="onDragStart($event, row)"
            @dragover="onDragOver($event, row)"
            @drop="onDrop($event)"
            @dragend="onDragEnd"
          >
            <td class="controls"><n-checkbox :checked="selected.includes(row.id)" @update:checked="toggleSelect(row.id)" @click.stop /></td>
            <td class="name-cell" :style="{ paddingLeft: row.depth * 16 + 'px' }">
              <button v-if="row.directChildCount" class="chev" :aria-label="collapsed.has(row.id) ? '展开' : '收起'" @click.stop="toggleCollapse(row.id)">{{ collapsed.has(row.id) ? '▸' : '▾' }}</button>
              <span v-else class="chev-space" />
              <n-input
                v-if="editingId === row.id"
                v-model:value="editingName"
                size="small"
                data-testid="category-edit-input"
                @keydown="onNameKeydown"
                @blur="saveEdit"
              />
              <span v-else class="row-name" @dblclick.stop="startEdit(row)">{{ row.name }}</span>
            </td>
            <td class="num"><button class="count-link" @click.stop="filterByCategory(row)">{{ row.siteCount }}</button></td>
            <td class="num">{{ row.directChildCount }}</td>
            <td class="muted">{{ parentName(row) }}</td>
            <td class="actions">
              <n-dropdown :options="rowMenuOptions(row)" @select="key => onRowAction(key, row)">
                <button class="icon" aria-label="分类操作" @click.stop>⋯</button>
              </n-dropdown>
            </td>
          </tr>
          <tr v-if="!filteredRows.length"><td colspan="6" class="empty-cell">没有匹配的分类</td></tr>
        </tbody>
      </table>
    </div>

    <ManageCategoryDialog
      v-if="dialogState"
      :mode="dialogState.mode"
      :selected-ids="dialogState.selectedIds"
      :preset-parent-id="dialogState.presetParentId"
      @close="dialogState = null"
    />
  </div>
</template>
