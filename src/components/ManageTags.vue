<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { NButton, NCheckbox, NDropdown, NInput, NSelect, useDialog } from 'naive-ui'
import type { DropdownOption } from 'naive-ui'
import { useAppStore } from '../store/app'
import { TAG_COLOR_IDS, TAG_COLOR_LABELS, tagColorClass } from '../utils/tagColors'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import type { TagColorId, TagStat } from '../types'
import ManageTagDialog from './ManageTagDialog.vue'

const props = defineProps<{ search: string }>()
const emit = defineEmits<{ (e: 'update:search', v: string): void; (e: 'back'): void }>()
const store = useAppStore()
const dialog = useDialog()

const filter = ref<'all' | 'used' | 'unused' | 'colored'>('all')
const sortKey = ref<'name' | 'siteCount' | 'categoryCount'>('siteCount')
const sortDir = ref<'asc' | 'desc'>('desc')
const selected = ref<string[]>([])
const activeName = ref<string | null>(null)
const editing = ref<{ name: string; value: string } | null>(null)
const dialogState = ref<{ mode: 'add' | 'batch' | 'merge' | 'delete'; selectedTags: string[] } | null>(null)

const searchText = computed({
  get: () => props.search,
  set: (v: string) => emit('update:search', v),
})

const rows = computed<TagStat[]>(() => {
  const q = props.search.trim().toLowerCase()
  let list = store.tagStats.filter(t => !q || t.name.toLowerCase().includes(q))
  if (filter.value === 'used') list = list.filter(t => t.used)
  else if (filter.value === 'unused') list = list.filter(t => !t.used)
  else if (filter.value === 'colored') list = list.filter(t => t.color !== 'default')
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    const primary = sortKey.value === 'name'
      ? a.name.localeCompare(b.name, 'zh')
      : a[sortKey.value] - b[sortKey.value]
    if (primary !== 0) return primary * dir
    return a.name.localeCompare(b.name, 'zh')
  })
})

const allSelected = computed(() => rows.value.length > 0 && rows.value.every(t => selected.value.includes(t.name)))
const someSelected = computed(() => selected.value.length > 0 && !allSelected.value)
const unusedCount = computed(() => store.tagStats.filter(t => !t.used).length)
const summary = computed(() => `显示 ${rows.value.length} / ${store.data.tags.length} 个标签 · ${unusedCount.value} 个未使用`)

function toggleSort(key: 'name' | 'siteCount' | 'categoryCount') {
  if (sortKey.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    sortKey.value = key
    sortDir.value = key === 'name' ? 'asc' : 'desc'
  }
}
function toggleSelect(name: string) {
  selected.value = selected.value.includes(name)
    ? selected.value.filter(x => x !== name)
    : [...selected.value, name]
}
function selectAll() {
  selected.value = allSelected.value ? [] : rows.value.map(t => t.name)
}
function onRowClick(e: MouseEvent, row: TagStat) {
  if ((e.target as HTMLElement).closest('button,input,.n-checkbox,.n-dropdown')) return
  activeName.value = row.name
  if (e.ctrlKey || e.metaKey) toggleSelect(row.name)
  else selected.value = [row.name]
}
function startEdit(row: TagStat) {
  editing.value = { name: row.name, value: row.name }
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('[data-testid="tag-edit-input"] input')?.focus()
  })
}
function saveEdit() {
  if (!editing.value) return
  const oldName = editing.value.name
  const newName = editing.value.value.trim()
  editing.value = null
  if (!newName) { store.flash('请填写标签名称'); return }
  if (newName === oldName) return
  if (store.data.tags.includes(newName)) {
    const d = dialog.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: '标签重名',
      content: `标签「${newName}」已存在，是否合并到该标签？`,
      positiveText: '合并',
      negativeText: '取消',
      onPositiveClick: () => {
        store.renameTag(oldName, newName)
        store.flash('已合并同名标签')
        d.destroy()
      },
    })
    return
  }
  store.renameTag(oldName, newName)
}
function cancelEdit() { editing.value = null }
function onNameKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); saveEdit() }
  else if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
}
function colorOptions(row: TagStat): DropdownOption[] {
  return TAG_COLOR_IDS.map(id => ({
    label: `${TAG_COLOR_LABELS[id]}${row.color === id ? ' ✓' : ''}`,
    key: id,
  }))
}
function setColor(name: string, key: string) {
  store.setTagColor(name, key as TagColorId)
}
function rowMenuOptions(): DropdownOption[] {
  return [
    { label: '重命名', key: 'rename' },
    { label: '合并到…', key: 'merge' },
    { type: 'divider', key: 'd1' },
    { label: '删除', key: 'delete' },
  ]
}
function onRowAction(key: string, row: TagStat) {
  if (key === 'rename') startEdit(row)
  else if (key === 'merge') openDialog('merge', [row.name])
  else if (key === 'delete') openDialog('delete', [row.name])
}
function openDialog(mode: 'add' | 'batch' | 'merge' | 'delete', tags: string[] = selected.value) {
  dialogState.value = { mode, selectedTags: mode === 'add' || mode === 'batch' ? [] : tags }
}
function filterByTag(name: string) {
  // 跨页「查看」：退出旧范围，只应用该标签，不带入无关筛选
  store.resetFilters()
  store.search = ''
  store.setView({ kind: 'all' })
  store.setTagFilter([name])
  emit('back')
}
function cleanUnused() {
  const ids = store.tagStats.filter(t => !t.used).map(t => t.name)
  if (!ids.length) return
  const d = dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '清理未使用标签',
    content: `将删除 ${ids.length} 个没有关联网站的标签。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => {
      store.deleteTags(ids)
      d.destroy()
    },
  })
}
</script>

<template>
  <div class="manage-page" data-testid="manage-tags">
    <div class="manage-toolbar">
      <n-input v-model:value="searchText" class="manage-search" data-testid="manage-search" placeholder="搜索标签" clearable />
      <n-select v-model:value="filter" class="manage-filter" data-testid="tag-filter" :options="[
        { label: '全部标签', value: 'all' },
        { label: '已使用', value: 'used' },
        { label: '未使用', value: 'unused' },
        { label: '已设颜色', value: 'colored' },
      ]" />
      <n-button size="small" type="primary" data-testid="tag-add" @click="openDialog('add')">新建标签</n-button>
      <n-button size="small" data-testid="tag-batch" @click="openDialog('batch')">批量加/去标签</n-button>
      <n-button size="small" :disabled="!unusedCount" data-testid="tag-clean-unused" @click="cleanUnused">清理未使用</n-button>
      <span class="manage-summary">{{ summary }}</span>
    </div>

    <div v-if="selected.length" class="manage-batchbar" data-testid="tag-batchbar">
      <b>已选 {{ selected.length }} 个</b>
      <n-button size="small" @click="openDialog('batch')">加/去标签</n-button>
      <n-button size="small" :disabled="selected.length < 2" @click="openDialog('merge')">合并</n-button>
      <n-button size="small" type="error" @click="openDialog('delete')">删除</n-button>
      <n-button size="small" quaternary @click="selected = []">取消选择</n-button>
    </div>

    <div class="manage-table-wrap">
      <table class="manage-table" data-testid="tag-table">
        <thead>
          <tr>
            <th class="controls"><n-checkbox :checked="allSelected" :indeterminate="someSelected" @update:checked="selectAll" /></th>
            <th class="color-col">颜色</th>
            <th class="sortable" @click="toggleSort('name')">标签 <span v-if="sortKey === 'name'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></th>
            <th class="num sortable" @click="toggleSort('siteCount')">网站数 <span v-if="sortKey === 'siteCount'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></th>
            <th class="num sortable" @click="toggleSort('categoryCount')">分类数 <span v-if="sortKey === 'categoryCount'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span></th>
            <th class="actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.name"
            :data-tag-name="row.name"
            :class="{ 'row-selected': selected.includes(row.name), 'row-active': activeName === row.name }"
            @click="onRowClick($event, row)"
            @dblclick="startEdit(row)"
          >
            <td class="controls"><n-checkbox :checked="selected.includes(row.name)" @update:checked="toggleSelect(row.name)" @click.stop /></td>
            <td class="color-col">
              <n-dropdown :options="colorOptions(row)" @select="key => setColor(row.name, key)">
                <button class="tag-color-dot" :class="tagColorClass(row.color)" :title="'标签颜色：' + TAG_COLOR_LABELS[row.color]" aria-label="设置标签颜色" @click.stop />
              </n-dropdown>
            </td>
            <td class="name-cell">
              <n-input
                v-if="editing?.name === row.name"
                v-model:value="editing.value"
                size="small"
                data-testid="tag-edit-input"
                @keydown="onNameKeydown"
                @blur="saveEdit"
              />
              <span v-else class="row-name" @dblclick.stop="startEdit(row)">{{ row.name }}</span>
            </td>
            <td class="num"><button class="count-link" @click.stop="filterByTag(row.name)">{{ row.siteCount }}</button></td>
            <td class="num">{{ row.categoryCount }}</td>
            <td class="actions">
              <n-dropdown :options="rowMenuOptions()" @select="key => onRowAction(key, row)">
                <button class="icon" aria-label="标签操作" @click.stop>⋯</button>
              </n-dropdown>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="6" class="empty-cell">没有匹配的标签</td></tr>
        </tbody>
      </table>
    </div>

    <ManageTagDialog
      v-if="dialogState"
      :mode="dialogState.mode"
      :selected-tags="dialogState.selectedTags"
      @close="dialogState = null"
    />
  </div>
</template>
