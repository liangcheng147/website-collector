<script setup lang="ts">
import { statusLabels } from '../services/health'
import CheckDetail from './CheckDetail.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Activity, FolderOpen, Square, Star, X, ChevronUp, ChevronDown, SlidersHorizontal, Ellipsis, StickyNote } from 'lucide-vue-next'
import { NButton, NCheckbox, NDropdown, NPopover, NSelect, NModal } from 'naive-ui'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import type { Site } from '../types'
import * as api from '../api'
import SiteFavicon from './SiteFavicon.vue'
import EmptyState from './EmptyState.vue'
import SearchText from './SearchText.vue'
import { useTableLayout } from '../composables/useTableLayout'
import { TABLE_COLUMNS } from '../composables/tableColumns'
import { useContextMenuStore } from '../store/contextMenu'
import { simplifyUrl, formatCheckTime, formatCheckTitle, statusReason } from '../utils/siteFormat'
import { tagColorClass } from '../utils/tagColors'
import { useRiskConfirm } from '../composables/useRiskConfirm'

const store = useAppStore()
const menuStore = useContextMenuStore()
const { requestDelete, requestStar } = useRiskConfirm()
const emit = defineEmits(['edit', 'check-site', 'move', 'tag', 'cleanup', 'import', 'add', 'list-settings'])
const emptyTitle = computed(() => {
  if (!store.data.sites.length) return '还没有网站'
  if (store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID) return '所有站点都已分类'
  if (store.view.kind === 'category') return '该分类下暂无站点'
  if (store.view.kind === 'stars') return '还没有星标收藏'
  if (store.view.kind === 'recent' || store.view.kind === 'frequent') return '还没有访问记录'
  return '当前筛选没有结果'
})
const emptyHint = computed(() => {
  if (!store.data.sites.length) return '添加第一个网站，或导入已有书签开始归集'
  if (store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID) return '未分类已清空，可以回到全部视图继续浏览'
  if (store.view.kind === 'category') return '把新网站直接添加到这个分类'
  if (store.view.kind === 'stars') return '在列表中点击星标即可收藏重要网站'
  if (store.view.kind === 'recent' || store.view.kind === 'frequent') return '打开网站后，这里会显示最近的访问'
  return '试着切换分类、标签，或清除搜索与筛选'
})
function clearEmptyFilters() {
  store.resetFilters()
  store.search = ''
  store.setView({ kind: 'all' })
}

const draggingIds = ref<string[]>([])
function onRowDragEnd() {
  draggingIds.value = []
}
function onTableDragOver(event: DragEvent) {
  const wrap = table.value?.parentElement
  if (!wrap || !event.dataTransfer?.types.includes('application/x-site-id')) return
  const rect = wrap.getBoundingClientRect()
  const edge = 40
  if (event.clientY < rect.top + edge) wrap.scrollTop -= 12
  else if (event.clientY > rect.bottom - edge) wrap.scrollTop += 12
}
const columns = TABLE_COLUMNS
const { layout, table, rowHeight, available, narrow, start, end, resize, reset } = useTableLayout()
const comfortable = computed(() => rowHeight.value >= 56)
// Width adaptation is transient. Don't persist hidden columns or touch user widths.
const visible = computed(() => columns.filter(({ key }) => {
  if (layout.hidden.includes(key)) return false
  if (key === 'url') return !comfortable.value
  if (key === 'note' || key === 'lastCheck') return available.value >= 1000
  if (key === 'tags') return available.value >= 520
  if (key === 'category') return available.value >= 400
  return true
}))
const shown = computed(() => new Set(visible.value.map(c => c.key)))
function widthFor(c: typeof columns[number]) {
  if (layout.widths[c.key]) return layout.widths[c.key]
  if (available.value < 660) {
    if (c.key === 'category') return 80
    if (c.key === 'tags') return 110
    if (c.key === 'name') return Math.min(172, Math.max(88, available.value - 412))
  }
  if (c.key === 'name' && available.value >= 800 && available.value < 830) return 180
  return c.width
}
function domain(url: string) {
  try { return new URL(url).host } catch { return url }
}
const rows = computed(() => store.filteredSites.slice(start.value, end.value))
const selected = computed(() => new Set(store.selectedIds))
const selectedSites = computed(() => store.filteredSites.filter(s => selected.value.has(s.id)))
const categoryNames = computed(() => new Map(store.flatCategories.map(c => [c.id, c.name])))
const category = (s: Site) => categoryNames.value.get(s.categoryId ?? '') || '未分类'
const detail = ref<Site>()
const columnMenuOpen = ref(false)
const batchMenuOpen = ref(false)
const removing = ref<string[]>([])
const removableTags = computed(() => [...new Set(selectedSites.value.flatMap(s => s.tags))])
const removeOpen = ref(false)
const extra = [
  { label:'打开所选', key:'open' }, { label:'复制网址', key:'copy' },
  { label:'复制为 Markdown', key:'md' }, { label:'导出所选 Markdown', key:'export' },
  { label:'移除标签', key:'remove' }, { label:'切换星标', key:'star' },
]
const compactBatch = computed(() => available.value < (store.view.kind === 'dead' ? 750 : 650))
const batchOptions = computed(() => compactBatch.value ? [
  { label: '移动分类…', key: 'move' },
  { label: '添加标签…', key: 'tag' },
  ...extra,
  { label: '删除所选', key: 'delete' },
  ...(store.view.kind === 'dead' ? [{ label: '清理失效…', key: 'cleanup' }] : []),
] : extra)
function removeTags() {
  const ids = selectedSites.value.map(s => s.id)
  if (ids.length && removing.value.length) store.removeTagsFromSites(ids, removing.value)
  removing.value = []
  removeOpen.value = false
}
async function copy(kind: string) {
  try {
    await navigator.clipboard.writeText(selectedSites.value.map(s => kind === 'name' ? s.name :
      kind === 'md' ? '[' + s.name + '](' + s.url + ')' : s.url).join('\n'))
    store.flash('已复制')
  } catch { store.flash('无法写入剪贴板') }
}
const opening = ref<Site[]>([])
function open(sites: Site[]) {
  if (!sites.length) return
  if (sites.length > 1) opening.value = [...sites]
  else void store.openSites(sites)
}
function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing) return
  const target = e.target as HTMLElement | null
  const editable = !!target?.closest?.('input,textarea,select,[contenteditable=true]')
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !editable) {
    e.preventDefault(); store.undoLast(); return
  }
  if (document.querySelector('.n-modal,.n-dialog,.n-popover') || editable ||
      target?.closest?.('button')) return
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'a') { e.preventDefault(); store.selectAllVisible() }
    if (e.key.toLowerCase() === 'c' && selected.value.size) { e.preventDefault(); void copy('copy') }
    return
  }
  if (e.key === 'Delete') { e.preventDefault(); requestDelete([...store.selectedIds], () => store.clearSelection()) }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    store.selectRelative(e.key === 'ArrowDown' ? 'down' : 'up')
    const parent = table.value?.closest('main')
    if (parent && store.filteredSites.length > 100) {
      const index = store.filteredSites.findIndex(s => s.id === store.activeId)
      const top = index * rowHeight.value
      if (top < parent.scrollTop || top + 120 > parent.scrollTop + parent.clientHeight) parent.scrollTop = top
    }
  }
  if (e.key === 'Enter') open(selectedSites.value)
  if (e.key === 'F2' && selectedSites.value.length) emit('edit', selectedSites.value[0])
}
function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (!columnMenuOpen.value && !batchMenuOpen.value)) return
  e.preventDefault()
  e.stopPropagation()
  columnMenuOpen.value = false
  batchMenuOpen.value = false
}
onMounted(() => {
  document.addEventListener('keydown', onKey)
  window.addEventListener('keydown', onEscape, true)
})
onUnmounted(() => {
  document.removeEventListener('keydown', onKey)
  window.removeEventListener('keydown', onEscape, true)
  store.clearSelection()
})
watch(() => store.filteredSites, list => {
  if (!store.selectedIds.length) return
  const ids = new Set(list.map(s => s.id))
  const next = store.selectedIds.filter(id => ids.has(id))
  if (next.length !== store.selectedIds.length) store.selectedIds = next
})
async function onAction(kind: string) {
  const sites = selectedSites.value
  const ids = sites.map(s => s.id)
  if (!ids.length) return
  if (kind === 'check') emit('check-site', ids)
  else if (kind === 'move') emit('move', ids)
  else if (kind === 'tag') emit('tag', ids)
  else if (kind === 'edit') emit('edit', sites[0])
  else if (kind === 'delete') requestDelete(ids)
  else if (kind === 'cleanup') emit('cleanup')
  else if (kind === 'open') open(sites)
  else if (kind === 'detail') detail.value = sites[0]
  else if (kind === 'star') requestStar(ids)
  else if (kind === 'remove') { removing.value = []; removeOpen.value = true }
  else if (kind === 'export') {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const path = await save({ defaultPath:'归集所选.md', filters:[{ name:'Markdown', extensions:['md'] }] })
      if (path) { await api.exportSelected(path, sites); store.flash('已导出所选') }
    } catch (e) { store.flash('导出失败：' + e) }
  } else await copy(kind)
}
const allSelected = computed(() => store.filteredSites.length > 0 && selected.value.size === store.filteredSites.length)
const someSelected = computed(() => selected.value.size > 0 && !allSelected.value)
const hasSelection = computed(() => selected.value.size > 0)
watch([hasSelection, () => store.checking], () => { batchMenuOpen.value = false })
const showBatchRow = computed(() => hasSelection.value || store.view.kind === 'dead')
const selectLabel = computed(() => allSelected.value ? '取消全选' : '全选当前列表')
function onRowClick(e: MouseEvent, site: Site) {
  if (e.ctrlKey || e.metaKey) store.toggleSelect(site.id)
  else if (e.shiftKey) store.selectRange(site.id)
  else store.selectOne(site.id)
}
function onRowMore(e: MouseEvent, site: Site) {
  e.preventDefault()
  e.stopPropagation()
  let ids: string[]
  if (store.selectedIds.includes(site.id)) {
    const visibleIds = new Set(store.filteredSites.map(s => s.id))
    ids = store.selectedIds.filter(id => visibleIds.has(id))
    if (!ids.length) ids = [site.id]
  } else {
    store.selectOne(site.id)
    ids = [site.id]
  }
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  menuStore.openMenu({ kind: 'site', ids, anchorId: site.id }, rect.left, rect.bottom)
}
function openLink(e: MouseEvent, sites: Site[]) {
  e.stopPropagation()
  // 双击时浏览器会先触发两次 click：只让第一次打开，避免重复打开。
  if (e.detail > 1) return
  open(sites)
}
function quickCategory(e: MouseEvent, site: Site) {
  e.preventDefault()
  e.stopPropagation()
  store.setView({ kind: 'all' })
  store.filters.categoryId = site.categoryId ?? UNCATEGORIZED_ID
}
function quickTag(e: MouseEvent, tag: string) {
  e.preventDefault()
  e.stopPropagation()
  // 单选快捷筛选：保留当前分类/搜索/状态/时间与主视图，只替换标签条件
  store.quickTag(tag)
}
function onSiteDragStart(e: DragEvent, id: string) {
  if (!e.dataTransfer) return
  const ids = store.selectedIds.includes(id) && store.selectedIds.length > 1
    ? store.selectedIds.join(',')
    : id
  draggingIds.value = ids.split(',')
  e.dataTransfer.setData('application/x-site-id', ids)
  e.dataTransfer.effectAllowed = 'move'
}
function onRowDrop(e: DragEvent, site: Site) {
  const tag = e.dataTransfer?.getData('application/x-tag')
  if (tag) store.addTagsToSites([site.id], [tag])
}
function onRowDragOver(e: DragEvent) {
  if (e.dataTransfer?.types.includes('application/x-tag')) {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  }
}
</script>

<template>
  <div class="table-wrap" :class="{ 'empty-library-view': !store.filteredSites.length }" data-ctx="site-blank" @dragover="onTableDragOver">
    <div v-if="showBatchRow" class="batchbar header-batchbar" role="toolbar" aria-label="批量操作">
      <n-checkbox v-if="store.filteredSites.length" :checked="allSelected" :indeterminate="someSelected"
        :aria-label="selectLabel" :title="selectLabel" @update:checked="store.selectAllVisible()" />
      <template v-if="hasSelection">
        <b>已选 {{ store.selectedIds.length }} 项</b>
        <template v-if="store.checking">
          <n-button size="small" type="error" @click="store.cancelCheck()"><Square :size="14" /> 取消检测</n-button>
        </template>
        <template v-else>
          <n-button size="small" @click="emit('check-site', [...store.selectedIds])"><Activity :size="14" /> 检测所选</n-button>
          <n-button v-if="!compactBatch" size="small" @click="emit('move', [...store.selectedIds])">移动分类…</n-button>
          <n-button v-if="!compactBatch" size="small" @click="emit('tag', [...store.selectedIds])">添加标签…</n-button>
          <n-dropdown v-model:show="batchMenuOpen" trigger="click" :options="batchOptions" @select="onAction"><n-button size="small">更多操作</n-button></n-dropdown>
          <n-button v-if="!compactBatch" size="small" type="error" @click="requestDelete([...store.selectedIds])">删除所选</n-button>
        </template>
      </template>
      <n-button
        v-if="store.view.kind === 'dead' && (!hasSelection || !compactBatch)"
        size="small"
        :disabled="store.checking || !store.deadCount"
        @click="emit('cleanup')"
      >清理失效…</n-button>
      <n-button v-if="hasSelection" size="small" class="batch-cancel" aria-label="取消选择" title="取消选择" @click="store.clearSelection()">
        <X :size="14" /><span v-if="available >= 450">取消选择</span>
      </n-button>
    </div>
    <table v-show="store.filteredSites.length" ref="table" class="site-table library" :data-density="rowHeight === 32 ? 'compact' : rowHeight >= 56 ? 'comfortable' : 'standard'" :style="{ '--rh': rowHeight + 'px', minWidth: (68 + 34 + visible.reduce((n,c) => n + widthFor(c), 0)) + 'px' }">
      <thead>
        <tr :class="{ 'is-batch-hidden': showBatchRow }">
          <th class="controls">
            <n-checkbox v-if="!showBatchRow" :checked="allSelected" :indeterminate="someSelected" :aria-label="selectLabel"
              :title="selectLabel" @update:checked="store.selectAllVisible()" />
            <n-popover v-model:show="columnMenuOpen" trigger="click" placement="bottom-start">
              <template #trigger><button class="icon" aria-label="列表设置" title="列表设置"><SlidersHorizontal :size="14" /></button></template>
              <div class="column-menu">
                <b>列表密度</b>
                <n-select v-model:value="layout.height" :options="[{label:'紧凑',value:32},{label:'标准',value:40},{label:'舒适',value:56}]" />
                <b>显示列</b>
                <n-checkbox v-for="col in columns.slice(1)" :key="col.key" :checked="!layout.hidden.includes(col.key)"
                  @update:checked="v => layout.hidden = v ? layout.hidden.filter(x => x !== col.key) : [...layout.hidden, col.key]">{{ col.label }}</n-checkbox>
                <n-button size="small" data-testid="btn-reset-table-layout" @click="reset">恢复表格布局</n-button>
                <n-button size="small" quaternary data-testid="btn-full-list-settings" @click="columnMenuOpen = false; emit('list-settings')">完整列表设置…</n-button>
              </div>
            </n-popover>
          </th>
          <th v-for="col in visible" :key="col.key" :style="{width: widthFor(col) + 'px'}"
            :class="{sortable:col.key !== 'tags'}"
            :aria-sort="store.sortKey === col.key ? (store.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
            @click="col.key !== 'tags' && store.toggleSort(col.key)">
            {{ col.label }}
            <component :is="store.sortDir === 'asc' ? ChevronUp : ChevronDown" v-if="store.sortKey === col.key" :size="12" />
            <span class="grip" title="拖动调整列宽" @pointerdown.stop.prevent="resize($event,col.key)" @click.stop />
          </th>
          <th class="row-actions-head" aria-hidden="true"></th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="start" aria-hidden="true"><td class="spacer" :colspan="visible.length+2" :style="{height:start*rowHeight+'px'}" /></tr>
        <tr v-for="s in rows" :key="s.id" :class="{ 'row-selected': selected.has(s.id), 'is-active': store.activeId === s.id, 'is-dragging': draggingIds.includes(s.id) }"
          data-ctx="site" :data-site-id="s.id"
          @dragend="onRowDragEnd"
          @click="onRowClick($event, s)" @dblclick="open([s])"
          @dragover="onRowDragOver" @drop="onRowDrop($event, s)">
          <td class="controls" @dblclick.stop>
            <n-checkbox :checked="selected.has(s.id)" @update:checked="store.toggleSelect(s.id)" @click.stop />
            <button v-if="store.settings.showStarColumn !== false" class="icon" :class="{starred:s.starred}" :aria-pressed="!!s.starred" :title="s.starred ? '取消星标' : '添加星标'" @click.stop="store.toggleStar(s)">
              <Star :size="15" :fill="s.starred ? 'currentColor' : 'none'" />
            </button>
          </td>
          <td class="site-name" :class="{ 'name-dead': s.status === 'dead', 'comfortable-name': comfortable }" draggable="true" @dragstart="onSiteDragStart($event, s.id)">
            <div class="name-cell">
              <SiteFavicon v-if="store.settings.showSiteIcons !== false" :path="s.faviconPath" :name="s.name" />
              <div class="name-stack">
                <span class="name-text" :title="s.name"><SearchText :text="s.name" /></span>
                <button v-if="comfortable && !layout.hidden.includes('url')" class="name-url link-text" :title="s.url" @click="openLink($event, [s])" @dblclick.stop>
                  <SearchText :text="store.settings.simplifyUrl === false ? s.url : narrow ? domain(s.url) : simplifyUrl(s.url)" />
                </button>
              </div>
            </div>
          </td>
          <td v-if="shown.has('url')" class="muted link-cell">
            <button class="link-text" :title="s.url" @click="openLink($event, [s])" @dblclick.stop><SearchText :text="store.settings.simplifyUrl === false ? s.url : simplifyUrl(s.url)" /></button>
          </td>
          <td v-if="shown.has('category')" class="muted">
            <button class="quick-link category-quick" :title="category(s)" @click="quickCategory($event, s)" @dblclick.stop><SearchText :text="category(s)" /></button>
          </td>
          <td v-if="shown.has('tags')" class="tags-cell" :title="s.tags.join('、')">
            <button v-for="t in s.tags.slice(0, 2)" :key="t" class="chip tag-quick" :class="tagColorClass(store.tagColors[t])" :title="'筛选标签：' + t" @click="quickTag($event, t)" @dblclick.stop><SearchText :text="t" /></button>
            <span v-if="s.tags.length > 2" class="chip-more-wrap" @click.stop @dblclick.stop>
              <n-popover trigger="click" placement="bottom-start">
                <template #trigger>
                  <button class="chip chip-more" :title="s.tags.join('、')" :aria-label="'查看全部 ' + s.tags.length + ' 个标签'" @click.stop @dblclick.stop>+{{ s.tags.length - 2 }}</button>
                </template>
                <div class="tag-pop">
                  <button v-for="t in s.tags" :key="t" class="chip tag-quick" :class="tagColorClass(store.tagColors[t])" @click="quickTag($event, t)" @dblclick.stop><SearchText :text="t" /></button>
                </div>
              </n-popover>
            </span>
          </td>
          <td v-if="shown.has('status')" class="status-cell" :title="[statusLabels[s.status], statusReason(s)].filter(Boolean).join(' · ')">
            <span class="status" :class="['ok','restricted','error','dead','suspect'].includes(s.status) ? s.status : 'pending'"><span class="dot" />{{ statusLabels[s.status] }}</span>
            <span v-if="statusReason(s)" class="status-detail">{{ statusReason(s) }}</span>
          </td>
          <td v-if="shown.has('lastCheck')" class="muted check-time" :title="formatCheckTitle(s.lastCheck)">{{ formatCheckTime(s.lastCheck) }}</td>
          <td v-if="shown.has('note')" class="muted note-cell" :title="s.note">
            <template v-if="s.note">
              <StickyNote :size="13" class="note-icon" />
              <span class="note-summary"><SearchText :text="s.note" /></span>
            </template>
            <SearchText v-else text="—" />
          </td>
          <td class="row-actions" @dblclick.stop>
            <button class="row-more icon" title="更多操作" aria-label="更多操作" @click="onRowMore($event, s)" @dblclick.stop><Ellipsis :size="16" /></button>
          </td>
        </tr>
        <tr v-if="end < store.filteredSites.length" aria-hidden="true"><td class="spacer" :colspan="visible.length+2" :style="{height:(store.filteredSites.length-end)*rowHeight+'px'}" /></tr>
      </tbody>
    </table>
    <n-modal v-model:show="removeOpen" preset="dialog" title="移除选中网站的标签" positive-text="移除" negative-text="取消" :close-focusable="false" @positive-click="removeTags">
      <n-select v-model:value="removing" multiple :options="removableTags.map(t => ({label:t,value:t}))" />
    </n-modal>
    <n-modal :show="!!opening.length" preset="dialog" title="批量打开" positive-text="打开" negative-text="取消" :close-focusable="false"
      @positive-click="store.openSites(opening); opening = []" @update:show="opening = []">
      即将在浏览器中打开 {{ opening.length }} 个网站。
    </n-modal>
    <n-modal :show="!!detail" preset="dialog" title="网站信息" @update:show="detail = undefined">
      <div v-if="detail" class="details">
        <b>{{ detail.name }}</b>
        <p>{{ detail.url }}</p>
        <p>{{ detail.note }}</p>
        <p>添加时间 {{ detail.createdAt ? new Date(detail.createdAt).toLocaleString() : '—' }}</p>
        <p>修改时间 {{ detail.updatedAt ? new Date(detail.updatedAt).toLocaleString() : '—' }}</p>
        <p>最近访问 {{ detail.lastVisit ? new Date(detail.lastVisit).toLocaleString() : '—' }} · {{ detail.visits || 0 }} 次</p>
        <p>检测结果 {{ statusLabels[detail.status] }} {{ detail.checkReason }} {{ detail.responseMs != null ? detail.responseMs+' ms' : '' }}</p>
        <CheckDetail :site="detail" />
      </div>
    </n-modal>
    <div v-if="draggingIds.length" class="drag-count" data-testid="drag-count">
      拖动 {{ draggingIds.length }} 项到分类
    </div>
    <EmptyState v-if="store.filteredSites.length === 0" :icon="FolderOpen" :title="emptyTitle" :hint="emptyHint">
      <n-button v-if="store.data.sites.length === 0" size="small" type="primary" data-testid="empty-add" @click="emit('add')">添加网站</n-button>
      <n-button v-if="store.data.sites.length === 0" size="small" data-testid="empty-import" @click="emit('import')">导入书签</n-button>
      <n-button v-else-if="store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID" size="small" data-testid="empty-all" @click="store.setView({ kind: 'all' })">查看全部</n-button>
      <n-button v-else-if="store.view.kind === 'category'" size="small" type="primary" data-testid="empty-add-category" @click="emit('add', { categoryId: store.view.id })">添加到此分类</n-button>
      <n-button v-else-if="store.view.kind === 'stars' || store.view.kind === 'recent' || store.view.kind === 'frequent'" size="small" data-testid="empty-browse" @click="store.setView({ kind: 'all' })">浏览全部</n-button>
      <n-button v-else size="small" data-testid="empty-clear" @click="clearEmptyFilters">清除筛选</n-button>
    </EmptyState>
  </div>
</template>

<style scoped>
.table-wrap { position: relative; --header-height:46px; }
.empty-library-view { display:flex; align-items:center; justify-content:center; min-height:100%; min-width:0; }
.empty-library-view .empty-state { margin:0; width:100%; padding:24px 12px; background:transparent; border:0; white-space:normal; }
.empty-library-view .header-batchbar { position:absolute; top:0; inset-inline:0; margin:0; }
.library { table-layout:fixed; width:100%; }
.library thead { position:sticky; top:0; z-index:5; background:var(--side); }
/* 遮住滚动容器顶部留白，避免行内容露在固定栏上方。 */
.library thead, .header-batchbar { box-shadow:0 -12px var(--bg), 0 1px var(--line); }
.library th { position:relative; height:var(--header-height); }
.library td { height:var(--rh); padding-block:0; }
.library td.spacer { border:none; padding:0; }
.library .controls { padding-inline:6px; text-align:center; width:66px; white-space:nowrap; }
.icon,.library .link-text { padding:0; height:24px; border:0; background:transparent; color:var(--text-2); }
.icon { vertical-align:middle; margin-left:6px; width:20px; }
.starred { color:var(--status-star); }
.library .link-text { text-align:left; width:100%; border-radius:0; }
.library .link-text:hover { text-decoration:underline; color:var(--primary); }
.grip { position:absolute; top:20%; bottom:20%; right:0; width:7px; border-right:1px solid var(--border); cursor:col-resize; touch-action:none; }
.grip:hover { border-color:var(--primary); }
.column-menu { display:grid; gap:6px; min-width:140px; }
.details { overflow-wrap:anywhere; line-height:2; }
.header-batchbar {
  /* 和隐藏的表头共用一行，切换选择时不改变滚动位置。 */
  position:sticky; top:0; left:0; z-index:6; height:var(--header-height);
  margin:0 0 calc(-1 * var(--header-height));
  flex-wrap:nowrap; overflow-x:auto; padding:0 10px 0 0; gap:8px; white-space:nowrap;
  background:var(--bg); border-bottom:1px solid var(--line); animation:none;
}
.header-batchbar > * { flex-shrink:0; }
.header-batchbar > .n-checkbox {
  position:sticky; left:0; z-index:1; background:var(--bg);
  padding:0 4px 0 15px; height:100%; align-items:center;
}
.header-batchbar .batch-cancel { margin-left:auto; }
.library thead tr.is-batch-hidden { visibility:hidden; pointer-events:none; }
.name-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.name-stack { display:flex; flex-direction:column; min-width:0; flex:1; line-height:1.25; }
.name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comfortable-name .name-cell { gap:10px; }
.name-url { font-size:12px; color:var(--text-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.quick-link { padding:0; border:0; background:transparent; color:inherit; font:inherit; cursor:pointer; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:left; }
.quick-link:hover { color:var(--primary); text-decoration:underline; }
.tags-cell { overflow:hidden; }
.tags-cell .chip { border:0; cursor:pointer; font-family:inherit; line-height:1.6; max-width:92px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; vertical-align:middle; }
.tags-cell > .chip { max-width:calc((100% - 34px) / 2); padding-inline:5px; }
.tags-cell .chip-more { padding-inline:3px; color:var(--text-2); }
.chip-more-wrap { display:inline-block; vertical-align:middle; }
.tag-pop { display:flex; flex-wrap:wrap; gap:4px; max-width:260px; padding:2px; }
.status-cell { white-space:nowrap; }
.library .status.ok { color:var(--fg); }
.library .status.ok .dot { background:var(--status-ok); }
.library .name-url { height:18px; color:var(--mut); }
.library .link-cell .link-text { color:var(--mut); }
.library .link-cell .link-text:hover { color:var(--primary); }
.library .tags-cell .chip { padding-block:1px; border-radius:5px; }
.library td:not(.spacer) { border-bottom-color:color-mix(in srgb, var(--line) 75%, transparent); }
.status-detail { display:block; font-size:11px; color:var(--text-2); line-height:1.2; margin-top:1px; max-width:160px; overflow:hidden; text-overflow:ellipsis; }
.check-time { font-variant-numeric:tabular-nums; }
.note-cell { max-width:220px; }
.note-icon { vertical-align:-2px; margin-right:4px; color:var(--text-2); }
.note-summary { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.row-actions-head,.row-actions { width:34px; padding:0 !important; text-align:center; }
.row-actions { overflow:visible !important; }
.row-more { margin:0; opacity:0; transition:opacity .12s var(--ease); }
.library tbody tr:hover .row-more,
.library tbody tr:focus-within .row-more,
.row-more:focus-visible { opacity:1; }
[data-density="compact"] .status-detail { display:none; }
[data-density="compact"] .note-icon { display:none; }
.drag-count {
  position: fixed;
  left: 50%;
  bottom: 88px;
  transform: translateX(-50%);
  z-index: 2500;
  padding: 6px 12px;
  border: 1px solid var(--primary);
  border-radius: 999px;
  background: var(--card-bg);
  color: var(--primary);
  font-size: 12px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, .18);
  pointer-events: none;
}
.is-dragging { opacity: .55; }
</style>
