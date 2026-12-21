<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { FolderOpen, Square, Star, X, ChevronUp, ChevronDown, SlidersHorizontal } from 'lucide-vue-next'
import { NButton, NCheckbox, NDropdown, NPopover, NSelect, NModal } from 'naive-ui'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import type { Site } from '../types'
import * as api from '../api'
import ContextMenu from './ContextMenu.vue'
import SiteFavicon from './SiteFavicon.vue'
import SearchText from './SearchText.vue'
import { useTableLayout } from '../composables/useTableLayout'

const store = useAppStore()
const menu = ref<{ x: number; y: number } | null>(null)
const emit = defineEmits(['edit', 'check-site', 'move', 'tag', 'cleanup', 'import'])
const statusLabels = { ok:'正常', error:'页面异常', restricted:'访问受限', dead:'失效', unknown:'待检测' }
const columns = [
  { key:'name', label:'名称', width:170 }, { key:'url', label:'链接', width:188 },
  { key:'category', label:'分类', width:88 }, { key:'tags', label:'标签', width:100 },
  { key:'status', label:'状态', width:92 }, { key:'lastCheck', label:'检测时间', width:106 },
  { key:'note', label:'备注', width:128 },
] as const
const { layout, table, rowHeight, start, end, resize, reset } = useTableLayout()
const visible = computed(() => columns.filter(c => !layout.hidden.includes(c.key)))
const rows = computed(() => store.filteredSites.slice(start.value, end.value))
const selected = computed(() => new Set(store.selectedIds))
const selectedSites = computed(() => store.filteredSites.filter(s => selected.value.has(s.id)))
const categoryNames = computed(() => new Map(store.flatCategories.map(c => [c.id, c.name])))
const category = (s: Site) => categoryNames.value.get(s.categoryId ?? '') || '未分类'
const detail = ref<Site>()
const removing = ref<string[]>([])
const removableTags = computed(() => [...new Set(selectedSites.value.flatMap(s => s.tags))])
const removeOpen = ref(false)
const extra = [
  { label:'打开所选', key:'open' }, { label:'复制网址', key:'copy' },
  { label:'复制为 Markdown', key:'md' }, { label:'导出所选 Markdown', key:'export' },
  { label:'移除标签', key:'remove' }, { label:'切换星标', key:'star' },
]
function removeTags() {
  for (const site of selectedSites.value) {
    site.tags = site.tags.filter(t => !removing.value.includes(t))
    site.updatedAt = new Date().toISOString()
  }
  void store.refreshTags()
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
  if (sites.length > 1) opening.value = [...sites]
  else void store.openSites(sites)
}
function onRight(e: MouseEvent, siteId: string) {
  if (!selected.value.has(siteId)) store.selectOne(siteId)
  menu.value = { x: e.clientX, y: e.clientY }
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { menu.value = null; return }
  if (e.defaultPrevented || e.isComposing || document.querySelector('.n-modal,.n-dialog,.n-popover') ||
      (e.target as HTMLElement)?.closest?.('input,textarea,select,button,[contenteditable=true]')) return
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'a') { e.preventDefault(); store.selectAllVisible() }
    if (e.key.toLowerCase() === 'c' && selected.value.size) { e.preventDefault(); void copy('copy') }
    if (e.key.toLowerCase() === 'z') { e.preventDefault(); store.undoLast() }
    return
  }
  if (e.key === 'Delete') { e.preventDefault(); store.deleteSelectedToRecycle() }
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
onMounted(() => document.addEventListener('keydown', onKey))
onUnmounted(() => {
  document.removeEventListener('keydown', onKey)
  store.clearSelection()
})
watch(() => store.filteredSites, list => {
  if (!store.selectedIds.length) return
  const ids = new Set(list.map(s => s.id))
  store.selectedIds = store.selectedIds.filter(id => ids.has(id))
})
async function onAction(kind: string) {
  const sites = selectedSites.value
  const ids = sites.map(s => s.id)
  menu.value = null
  if (!ids.length) return
  if (kind === 'check') emit('check-site', ids)
  else if (kind === 'move') emit('move', ids)
  else if (kind === 'tag') emit('tag', ids)
  else if (kind === 'edit') emit('edit', sites[0])
  else if (kind === 'delete') store.deleteSites(ids)
  else if (kind === 'open') open(sites)
  else if (kind === 'detail') detail.value = sites[0]
  else if (kind === 'star') {
    const value = !sites.every(s => s.starred)
    for (const site of sites) { site.starred = value; site.updatedAt = new Date().toISOString() }
    void store.persist()
  } else if (kind === 'remove') { removing.value = []; removeOpen.value = true }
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
function onRowClick(e: MouseEvent, site: Site) {
  if (e.ctrlKey || e.metaKey) store.toggleSelect(site.id)
  else if (e.shiftKey) store.selectRange(site.id)
  else store.selectOne(site.id)
}
function onSiteDragStart(e: DragEvent, id: string) {
  if (!e.dataTransfer) return
  const ids = store.selectedIds.includes(id) && store.selectedIds.length > 1
    ? store.selectedIds.join(',')
    : id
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
  <div v-if="hasSelection || store.view.kind === 'dead'" class="batchbar sticky-bar">
    <template v-if="hasSelection">
      <b>已选 {{ store.selectedIds.length }} 项</b>
      <template v-if="store.checking">
        <n-button size="small" type="error" @click="store.cancelCheck()"><Square :size="14" /> 取消检测</n-button>
      </template>
      <template v-else>
        <n-button size="small" @click="emit('check-site', [...store.selectedIds])"><Square :size="14" /> 检测所选</n-button>
        <n-button size="small" @click="emit('move', [...store.selectedIds])">移动分类…</n-button>
        <n-button size="small" @click="emit('tag', [...store.selectedIds])">添加标签…</n-button>
        <n-dropdown trigger="click" :options="extra" @select="onAction"><n-button size="small">更多操作</n-button></n-dropdown>
        <n-button size="small" type="error" @click="store.deleteSites([...store.selectedIds])">删除所选</n-button>
      </template>
    </template>
    <n-button
      v-if="store.view.kind === 'dead'"
      size="small"
      :disabled="store.checking || !store.deadCount"
      @click="emit('cleanup')"
    >清理失效…</n-button>
    <n-button v-if="hasSelection" size="small" class="batch-cancel" @click="store.clearSelection()"><X :size="14" /> 取消选择</n-button>
  </div>
  <div class="table-wrap">
    <table ref="table" class="site-table library" :style="{ '--rh': rowHeight + 'px', minWidth: (68 + visible.reduce((n,c) => n + (layout.widths[c.key] ?? c.width), 0)) + 'px' }">
      <thead>
        <tr>
          <th class="controls">
            <n-checkbox :checked="allSelected" :indeterminate="someSelected" @update:checked="store.selectAllVisible()" />
            <n-popover trigger="click" placement="bottom-start">
              <template #trigger><button class="icon" aria-label="列表设置" title="列表设置"><SlidersHorizontal :size="14" /></button></template>
              <div class="column-menu">
                <b>列表密度</b>
                <n-select v-model:value="layout.height" :options="[{label:'紧凑',value:32},{label:'标准',value:40},{label:'舒适',value:48}]" />
                <b>显示列</b>
                <n-checkbox v-for="col in columns.slice(1)" :key="col.key" :checked="!layout.hidden.includes(col.key)"
                  @update:checked="v => layout.hidden = v ? layout.hidden.filter(x => x !== col.key) : [...layout.hidden, col.key]">{{ col.label }}</n-checkbox>
                <n-button size="small" @click="reset">恢复默认布局</n-button>
              </div>
            </n-popover>
          </th>
          <th v-for="col in visible" :key="col.key" :style="{width: (layout.widths[col.key] ?? col.width) + 'px'}"
            :class="{sortable:col.key !== 'tags'}"
            :aria-sort="store.sortKey === col.key ? (store.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
            @click="col.key !== 'tags' && store.toggleSort(col.key)">
            {{ col.label }}
            <component :is="store.sortDir === 'asc' ? ChevronUp : ChevronDown" v-if="store.sortKey === col.key" :size="12" />
            <span class="grip" title="拖动调整列宽" @pointerdown.stop.prevent="resize($event,col.key)" @click.stop />
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="start" aria-hidden="true"><td class="spacer" :colspan="visible.length+1" :style="{height:start*rowHeight+'px'}" /></tr>
        <tr v-for="s in rows" :key="s.id" :class="{ 'row-selected': selected.has(s.id) }"
          @click="onRowClick($event, s)" @dblclick="open([s])" @contextmenu.prevent="onRight($event, s.id)"
          @dragover="onRowDragOver" @drop="onRowDrop($event, s)">
          <td class="controls" @dblclick.stop>
            <n-checkbox :checked="selected.has(s.id)" @update:checked="store.toggleSelect(s.id)" @click.stop />
            <button class="icon" :class="{starred:s.starred}" :aria-pressed="!!s.starred" :title="s.starred ? '取消星标' : '添加星标'" @click.stop="store.toggleStar(s)">
              <Star :size="15" :fill="s.starred ? 'currentColor' : 'none'" />
            </button>
          </td>
          <td class="site-name" :class="{ 'name-dead': s.status === 'dead' }" draggable="true" @dragstart="onSiteDragStart($event, s.id)">
            <div class="name-cell">
              <SiteFavicon :path="s.faviconPath" :name="s.name" />
              <span class="name-text" :title="s.name"><SearchText :text="s.name" /></span>
            </div>
          </td>
          <td v-if="!layout.hidden.includes('url')" class="muted link-cell">
            <button class="link-text" :title="s.url" @click.stop="$event.detail < 2 && open([s])" @dblclick.stop><SearchText :text="s.url" /></button>
          </td>
          <td v-if="!layout.hidden.includes('category')" class="muted" :title="category(s)"><SearchText :text="category(s)" /></td>
          <td v-if="!layout.hidden.includes('tags')" :title="s.tags.join('、')"><span v-for="t in s.tags" :key="t" class="chip"><SearchText :text="t" /></span></td>
          <td v-if="!layout.hidden.includes('status')" :title="[s.checkReason, s.responseMs != null ? s.responseMs+' ms' : ''].filter(Boolean).join(' · ')">
            <span class="status" :class="['ok','restricted','error','dead'].includes(s.status) ? s.status : 'pending'"><span class="dot" />{{ statusLabels[s.status] }}</span>
          </td>
          <td v-if="!layout.hidden.includes('lastCheck')" class="muted">{{ s.lastCheck ? new Date(s.lastCheck).toLocaleDateString() : '—' }}</td>
          <td v-if="!layout.hidden.includes('note')" class="muted" :title="s.note"><SearchText :text="s.note || '—'" /></td>
        </tr>
        <tr v-if="end < store.filteredSites.length" aria-hidden="true"><td class="spacer" :colspan="visible.length+1" :style="{height:(store.filteredSites.length-end)*rowHeight+'px'}" /></tr>
      </tbody>
    </table>
    <n-modal :show="!!opening.length" preset="dialog" title="批量打开" positive-text="打开" negative-text="取消"
      @positive-click="store.openSites(opening); opening = []" @update:show="opening = []">
      即将在浏览器中打开 {{ opening.length }} 个网站。
    </n-modal>
    <n-modal v-model:show="removeOpen" preset="dialog" title="移除选中网站的标签" positive-text="移除" negative-text="取消" @positive-click="removeTags">
      <n-select v-model:value="removing" multiple :options="removableTags.map(t => ({label:t,value:t}))" />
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
      </div>
    </n-modal>
    <div v-if="store.filteredSites.length === 0" class="empty-state">
      <FolderOpen :size="48" :stroke-width="1.5" class="empty-icon" />
      <b v-if="store.data.sites.length === 0">还没有网站</b>
      <b v-else-if="store.view.kind === 'category' && store.view.id === UNCATEGORIZED_ID">所有站点都已分类</b>
      <b v-else-if="store.view.kind === 'category'">该分类下暂无站点</b>
      <b v-else>当前筛选没有结果</b>
      <span class="hint" v-if="store.data.sites.length === 0">点击右上角「添加」开始归集你的链接</span>
      <span class="hint" v-else>试着切换分类、标签或清空搜索</span>
      <n-button v-if="!store.data.sites.length" size="small" @click="emit('import')">导入现有书签</n-button>
    </div>
    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" @action="onAction" @close="menu = null" />
  </div>
</template>

<style scoped>
.library { table-layout:fixed; }
.library th { position:relative; height:46px; }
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
.batchbar { flex-wrap:wrap; margin-bottom:-46px; min-height:46px; padding:6px; gap:6px; }
.library { margin-top:0; }
.batchbar + .table-wrap .library thead { visibility:hidden; }
.batchbar + .table-wrap .library th { height:46px; }

.batchbar .batch-cancel { margin-left: auto; }
.name-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
