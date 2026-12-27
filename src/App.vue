<script setup lang="ts">
import { useSchedule } from './composables/useSchedule'
import { computed, defineAsyncComponent, h, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  NConfigProvider, NDialogProvider, NMessageProvider, NButton, NInput, NSelect,
  darkTheme, zhCN, dateZhCN,
} from 'naive-ui'
import type { DialogProviderInst } from 'naive-ui'
import { useAppStore, UNCATEGORIZED_ID } from './store/app'
import type { MenuTarget } from './store/contextMenu'
import { collectCategoryIds } from './store/tree'
import { resolveTheme, buildThemeOverrides } from './theme'
import * as api from './api'
import { markBootError, showMainWindowOnce } from './services/boot'
import TitleBar from './components/TitleBar.vue'
import BootSkeleton from './components/BootSkeleton.vue'
import ContextMenuHost from './components/ContextMenuHost.vue'
import AddCategoryModal from './components/AddCategoryModal.vue'
import SiteDetailModal from './components/SiteDetailModal.vue'
import TopBar from './components/TopBar.vue'
import Sidebar from './components/Sidebar.vue'
import SiteTable from './components/SiteTable.vue'
import StatusBar from './components/StatusBar.vue'
import RecycleView from './components/RecycleView.vue'
import AddEditModal from './components/AddEditModal.vue'
const ImportExportModal = defineAsyncComponent(() => import('./components/ImportExportModal.vue'))
const SettingsModal = defineAsyncComponent(() => import('./components/SettingsModal.vue'))
import PickCategoryModal from './components/PickCategoryModal.vue'
import AddTagsModal from './components/AddTagsModal.vue'
import DeadCleanupModal from './components/DeadCleanupModal.vue'
const ManageView = defineAsyncComponent(() => import('./components/ManageView.vue'))
import CommandPalette from './components/CommandPalette.vue'
import QuickAddWindow from './components/QuickAddWindow.vue'
import ToastHost from './components/ToastHost.vue'
import DataDirPanel from './components/DataDirPanel.vue'
import type { Category, Site, View, DataMode } from './types'
import { checkForUpdate } from './updater'
import { CANCEL_FOCUS_DIALOG } from './utils/confirm'
import { useRiskConfirm } from './composables/useRiskConfirm'
import { useAppClose } from './composables/useAppClose'
import { listen } from '@tauri-apps/api/event'
import {
  useSidebarResize,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
} from './composables/useSidebarResize'

const store = useAppStore()
const quickAddMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('quick') === '1'
const dialogProvider = ref<DialogProviderInst | null>(null)
const { requestDelete, requestStar } = useRiskConfirm(dialog)
const { requestClose, requestExit } = useAppClose(dialog)
if (!quickAddMode) useSchedule()
// 与 store.applyAppearance 读同一个 resolveTheme 与系统偏好，保证 data-theme 与 Naive 主题一致
const theme = computed(() => resolveTheme(store.appearanceSettings, store.systemDark))
const themeOverrides = computed(() => buildThemeOverrides(theme.value.palette, theme.value.dark))
const loading = ref(true)
const skeleton = ref(false)
const slowBoot = ref(false)
let skeletonTimer: number | undefined
let slowTimer: number | undefined
let unlistenClose: (() => void) | undefined
let unlistenTray: (() => void) | undefined
let unlistenDataChanged: (() => void) | undefined
let unlistenMigration: (() => void) | undefined
let trayRefreshTimer: number | undefined
const bootStart = typeof performance !== 'undefined' ? performance.now() : Date.now()
let viewSaveTimer: number | undefined
watch(() => [store.view.kind, store.view.id] as const, () => {
  if (!store.settingsReady) return
  const saved = store.settings.lastView
  if (saved?.kind === store.view.kind && (saved?.id ?? null) === (store.view.id ?? null)) return
  if (viewSaveTimer !== undefined) window.clearTimeout(viewSaveTimer)
  viewSaveTimer = window.setTimeout(() => {
    viewSaveTimer = undefined
    void store.rememberView()
  }, 250)
})
watch(() => store.revision, () => {
  if (!store.settings.trayEnabled) return
  if (trayRefreshTimer !== undefined) window.clearTimeout(trayRefreshTimer)
  trayRefreshTimer = window.setTimeout(() => {
    trayRefreshTimer = undefined
    void api.refreshTrayMenu().catch(() => {})
  }, 500)
})
/** 动效偏好：跟随系统 / 轻量 / 关闭，映射到 html[data-motion] */
function applyMotion() {
  const setting = store.settings.motion ?? 'system'
  const systemReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  document.documentElement.dataset.motion = setting === 'system' ? (systemReduced ? 'reduce' : 'full') : setting
}
watch(() => store.settings.motion, applyMotion, { immediate: true })
const modal = ref<'' | 'add' | 'import' | 'settings'>('')
const importExportTab = ref<'import' | 'export'>('import')
function openImportExport(tab: 'import' | 'export' = 'import') {
  importExportTab.value = tab
  modal.value = 'import'
}
const editing = ref<Site | undefined>()
const modalDefaultCategoryId = ref<string | null>(null)
const addBatch = ref(false)
const addClipboard = ref<string | undefined>(undefined)
const pickIds = ref<string[]>([])
const tagIds = ref<string[]>([])
const deadCleanup = ref(false)
const manage = ref(false)
const manageViewRef = ref<{ focusSettings: () => void } | null>(null)
const homeScrollTop = ref(0)
function closeSettings() {
  modal.value = ''
  // 设置关闭后回到刚才的管理页，焦点还给齿轮
  void nextTick(() => manageViewRef.value?.focusSettings())
}
function openManage() {
  const el = document.querySelector<HTMLElement>('.content')
  homeScrollTop.value = el?.scrollTop ?? 0
  manage.value = true
}
function closeManage() {
  manage.value = false
  void nextTick(() => {
    const el = document.querySelector<HTMLElement>('.content')
    if (el) el.scrollTop = homeScrollTop.value
  })
}
const paletteOpen = ref(false)
const siteDetail = ref<Site | undefined>(undefined)
const settingsSection = ref<string | undefined>(undefined)
/** 统一打开设置：列表入口直接定位「列表与显示」，普通齿轮保持默认分区。 */
function openSettings(section?: string) {
  settingsSection.value = section
  modal.value = 'settings'
}
const addCategoryParent = ref<string | null | undefined>(undefined)
const {
  width: sidebarWidth,
  dragging: sidebarDragging,
  onPointerDown: onSidebarPointerDown,
  onDoubleClick: onSidebarDoubleClick,
  onKeydown: onSidebarKeydown,
} = useSidebarResize(() => store.settings.zoom / 100)
function openAdd(options: { categoryId?: string | null; batch?: boolean; clipboard?: string } = {}) {
  editing.value = undefined
  modalDefaultCategoryId.value = options.categoryId !== undefined
    ? options.categoryId
    : (store.view.kind === 'category' && store.view.id && store.view.id !== UNCATEGORIZED_ID ? store.view.id : null)
  addBatch.value = options.batch ?? false
  addClipboard.value = options.clipboard
  modal.value = 'add'
}
function openEdit(site?: Site) {
  if (!site) return
  const reopen = modal.value === 'add'
  editing.value = site
  addBatch.value = false
  addClipboard.value = undefined
  if (reopen) {
    // 添加弹窗已打开时先卸载，避免沿用旧表单状态。
    modal.value = ''
    void nextTick(() => { modal.value = 'add' })
  } else {
    modal.value = 'add'
  }
}
async function switchDataDir() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ directory: true })
    if (!path) return
    await api.setDataDir(String(path))
    await store.init()
  } catch (e) {
    store.flash('切换数据目录失败：' + e, 8000)
  }
}
const dataDirBusy = ref(false)
async function chooseDataDir(mode: DataMode, dir: string | null) {
  dataDirBusy.value = true
  try {
    await store.chooseDataDir(mode, dir)
  } catch (e) {
    store.flash('切换数据目录失败：' + e, 8000)
  } finally {
    dataDirBusy.value = false
  }
}
async function reconnectDataDir() {
  dataDirBusy.value = true
  try {
    await store.reconnectDataDir()
  } finally {
    dataDirBusy.value = false
  }
}
async function exitAfterDataError() {
  try {
    await api.exitApp()
  } catch {
    window.close()
  }
}
async function openDataDir() {
  try {
    await api.openDataDir()
  } catch (e) {
    store.flash('打开数据目录失败：' + e)
  }
}
function nextPaint(): Promise<void> {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
    else setTimeout(resolve, 0)
  })
}

function dialog() { return dialogProvider.value }
function sitesByIds(ids: string[]): Site[] {
  const set = new Set(ids)
  return store.data.sites.filter(s => set.has(s.id))
}
function recycleSitesByIds(ids: string[]): Site[] {
  const set = new Set(ids)
  return store.data.recycleBin.map(t => t.site).filter(s => set.has(s.id))
}
function findCategory(id: string): Category | undefined {
  const walk = (list: Category[]): Category | undefined => {
    for (const c of list) {
      if (c.id === id) return c
      const hit = walk(c.children)
      if (hit) return hit
    }
    return undefined
  }
  return walk(store.data.categories)
}
function categorySiteIds(id: string): string[] {
  const ids = new Set(collectCategoryIds(store.data.categories, id))
  return store.data.sites.filter(s => s.categoryId && ids.has(s.categoryId)).map(s => s.id)
}
function tagSiteIds(name: string): string[] {
  return store.data.sites.filter(s => s.tags.includes(name)).map(s => s.id)
}
async function copyText(text: string, label = '已复制') {
  try {
    await navigator.clipboard.writeText(text)
    store.flash(label)
  } catch {
    store.flash('无法写入剪贴板')
  }
}
function copySites(kind: 'url' | 'name' | 'md', sites: Site[]) {
  const text = sites.map(s => kind === 'name' ? s.name : kind === 'md' ? `[${s.name}](${s.url})` : s.url).join('\n')
  void copyText(text)
}
async function exportSites(sites: Site[]) {
  if (!sites.length) return
  try {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const path = await save({ defaultPath: '归集所选.md', filters: [{ name: 'Markdown', extensions: ['md'] }] })
    if (path) {
      await api.exportSelected(path, sites)
      store.flash('已导出所选')
    }
  } catch (e) {
    store.flash('导出失败：' + e)
  }
}
function confirmOpen(sites: Site[]) {
  if (sites.length <= 1) { void store.openSites(sites); return }
  dialog()?.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '批量打开',
    content: `即将在浏览器中打开 ${sites.length} 个网站。`,
    positiveText: '打开',
    negativeText: '取消',
    onPositiveClick: () => { void store.openSites(sites) },
  })
}
function renameCategory(cat: Category) {
  const name = ref(cat.name)
  dialog()?.warning({
    title: '重命名分类',
    style: { width: 'min(520px, 92%)' },
    content: () => h('div', { class: 'modal-content' }, [
      h(NInput, {
        value: name.value,
        'onUpdate:value': (v: string) => { name.value = v },
        placeholder: '分类名',
      }),
      h('p', { class: 'muted' }, '修改后所有子分类与网站归属保持不变。'),
    ]),
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: () => {
      const v = name.value.trim()
      if (!v) return false
      store.renameCategory(cat.id, v)
    },
  })
}
function moveCategory(cat: Category) {
  const blocked = new Set(collectCategoryIds(store.data.categories, cat.id))
  const options = store.flatCategories
    .filter(c => !blocked.has(c.id) && c.depth < 2)
    .map(c => ({ label: '\u3000'.repeat(c.depth) + c.name, value: c.id }))
  const target = ref<string | null>(null)
  dialog()?.warning({
    title: '移动分类',
    style: { width: 'min(520px, 92%)' },
    content: () => h('div', { class: 'modal-content' }, [
      h(NSelect, {
        value: target.value ?? '',
        options: [{ label: '顶层', value: '' }, ...options],
        'onUpdate:value': (v: string | number | null) => { target.value = v ? String(v) : null },
      }),
      h('p', { class: 'muted' }, '不会移动网站；分类最多保持 3 层。'),
    ]),
    positiveText: '移动',
    negativeText: '取消',
    onPositiveClick: () => { store.moveCategory(cat.id, target.value) },
  })
}
function deleteCategory(cat: Category) {
  const d = dialog()?.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '删除分类',
    style: { width: 'min(520px, 92%)' },
    content: () => h('div', { class: 'modal-content' }, [
      h('div', { class: 'modal-cols' }, [
        h('div', null, [
          h('p', { class: 'muted' }, `删除「${cat.name}」及其子分类，其中网站如何处理？`),
          h('div', { class: 'actions', style: 'justify-content:flex-start; flex-wrap:wrap' }, [
            h(NButton, { secondary: true, onClick: () => d?.destroy() }, () => '取消'),
            h(NButton, { onClick: () => { store.deleteCategory(cat.id, 'move-to-uncategorized'); d?.destroy() } }, () => '网站移入未分类'),
            h(NButton, { type: 'error', onClick: () => { store.deleteCategory(cat.id, 'delete-sites'); d?.destroy() } }, () => '连同网站删除'),
          ]),
        ]),
        h('div', { class: 'help' }, [
          h('label', null, '风险提示'),
          h('p', { class: 'muted' }, '「连同网站删除」会把该分类下所有网站移入回收站，可在回收站恢复。'),
        ]),
      ]),
    ]),
    positiveText: '',
    negativeText: '',
  })
}
function renameTag(name: string) {
  const next = ref(name)
  dialog()?.warning({
    title: '重命名标签',
    style: { width: 'min(520px, 92%)' },
    content: () => h('div', { class: 'modal-content' }, [
      h(NInput, {
        value: next.value,
        'onUpdate:value': (v: string) => { next.value = v },
        placeholder: '标签名',
      }),
      h('p', { class: 'muted' }, '所有引用该标签的网站会一起更新。'),
    ]),
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: () => {
      const v = next.value.trim()
      if (!v || v === name) return false
      store.renameTag(name, v)
    },
  })
}
function mergeTag(name: string) {
  const target = ref('')
  dialog()?.warning({
    title: '合并标签',
    style: { width: 'min(520px, 92%)' },
    content: () => h('div', { class: 'modal-content' }, [
      h(NInput, {
        value: target.value,
        'onUpdate:value': (v: string) => { target.value = v },
        placeholder: '目标标签名（可新建）',
      }),
      h('p', { class: 'muted' }, `「${name}」会并入目标标签，网站上的重复标签会自动去重。`),
    ]),
    positiveText: '合并',
    negativeText: '取消',
    onPositiveClick: () => {
      const v = target.value.trim()
      if (!v || v === name) return false
      store.mergeTags([name], v)
    },
  })
}
function deleteTag(name: string) {
  dialog()?.error({
    ...CANCEL_FOCUS_DIALOG,
    title: '删除标签',
    content: `确定删除标签「${name}」？只会移除标签关联，不会删除网站。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => { store.deleteTags([name]) },
  })
}
function checkCategory(cat: Category) {
  const ids = categorySiteIds(cat.id)
  if (!ids.length) { store.flash('该分类下没有可检测的网站'); return }
  void store.checkSelected(ids)
}
function checkTag(name: string) {
  const ids = tagSiteIds(name)
  if (!ids.length) { store.flash('该标签下没有可检测的网站'); return }
  void store.checkSelected(ids)
}
function exportCategory(cat: Category) {
  const ids = categorySiteIds(cat.id)
  if (!ids.length) { store.flash('该分类下没有可导出的网站'); return }
  void exportSites(sitesByIds(ids))
}
function applyRestoreRecycle(ids: string[]) {
  const conflicts = store.restoreSites(ids)
  if (!conflicts.length) return
  dialog()?.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '恢复时发现相同网址',
    content: `已恢复 ${ids.length - conflicts.length} 条，另有 ${conflicts.length} 条重复。可合并备注和标签、保留两条，或关闭并留在回收站。`,
    positiveText: '合并备注和标签',
    negativeText: '保留两条',
    onPositiveClick: () => { store.restoreSites(conflicts, 'merge') },
    onNegativeClick: () => { store.restoreSites(conflicts, 'keep') },
  })
}
function restoreRecycle(ids: string[]) {
  if (!ids.length) return
  dialog()?.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '恢复站点',
    content: `确定恢复选中的 ${ids.length} 项？恢复后回到主页，原分类不存在时归入未分类。`,
    positiveText: '恢复',
    negativeText: '取消',
    onPositiveClick: () => { applyRestoreRecycle(ids) },
  })
}
function permanentDelete(ids: string[]) {
  if (!ids.length) return
  dialog()?.error({
    ...CANCEL_FOCUS_DIALOG,
    title: '彻底删除',
    content: `确定永久删除选中的 ${ids.length} 项？此操作不可恢复。`,
    positiveText: '彻底删除',
    negativeText: '取消',
    onPositiveClick: () => { store.permanentlyDeleteSites(ids) },
  })
}
async function addFromClipboard() {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (!text) { store.flash('剪贴板没有文本'); return }
    const tokens = text.split(/\s+/).filter(Boolean)
    if (tokens.length > 1) openAdd({ batch: true, clipboard: text })
    else openAdd({ clipboard: text })
  } catch {
    store.flash('无法读取剪贴板，请手动粘贴', 5000)
  }
}
function onCategoryCreated(id: string) {
  addCategoryParent.value = undefined
  store.view = { kind: 'category', id }
}
function onContextAction(kind: string, target: MenuTarget) {
  if (target.kind === 'site') {
    const sites = sitesByIds(target.ids)
    if (!sites.length) return
    if (kind === 'open') confirmOpen(sites)
    else if (kind === 'star') requestStar(target.ids)
    else if (kind === 'copy-url') copySites('url', sites)
    else if (kind === 'copy-name') copySites('name', sites)
    else if (kind === 'copy-md') copySites('md', sites)
    else if (kind === 'edit') openEdit(sites[0])
    else if (kind === 'move') pickIds.value = target.ids
    else if (kind === 'tag') tagIds.value = target.ids
    else if (kind === 'check') void store.checkSelected(target.ids)
    else if (kind === 'export') void exportSites(sites)
    else if (kind === 'detail') siteDetail.value = sites[0]
    else if (kind === 'delete') requestDelete(target.ids)
    return
  }
  if (target.kind === 'category') {
    const cat = findCategory(target.id)
    if (!cat) return
    if (kind === 'add-site') openAdd({ categoryId: cat.id })
    else if (kind === 'add-sub') addCategoryParent.value = cat.id
    else if (kind === 'rename') renameCategory(cat)
    else if (kind === 'move-category') moveCategory(cat)
    else if (kind === 'check-category') checkCategory(cat)
    else if (kind === 'export-category') exportCategory(cat)
    else if (kind === 'delete-category') deleteCategory(cat)
    return
  }
  if (target.kind === 'tag') {
    if (kind === 'rename-tag') renameTag(target.name)
    else if (kind === 'merge-tag') mergeTag(target.name)
    else if (kind === 'check-tag') checkTag(target.name)
    else if (kind === 'delete-tag') deleteTag(target.name)
    return
  }
  if (target.kind === 'recycle') {
    const sites = recycleSitesByIds(target.ids)
    if (kind === 'restore') restoreRecycle(target.ids)
    else if (kind === 'copy-recycle-url') void copyText(sites.map(s => s.url).join('\n'))
    else if (kind === 'permanent-delete') permanentDelete(target.ids)
    return
  }
  if (target.kind === 'site-blank') {
    if (kind === 'add-site') openAdd()
    else if (kind === 'add-batch') openAdd({ batch: true })
    else if (kind === 'add-clipboard') void addFromClipboard()
    else if (kind === 'select-all') store.selectAllVisible()
    else if (kind === 'list-settings') openSettings('list')
  }
}
function onPaletteView(view: View) {
  manage.value = false
  store.setView(view)
}
/** 面板打开时 Esc 只由面板自己关闭，避免顺带清空后台弹窗/选择状态。 */
function onTrayAction(payload: unknown) {
  const action = (payload as { action?: string } | null)?.action
  if (!action) return
  if (action === 'open') { void api.focusMainWindow(); return }
  if (action === 'quick-add') { void api.openQuickAdd(false); return }
  if (action === 'clipboard-add') { void api.openQuickAdd(true); return }
  if (action === 'check-all') { void store.checkAll(); return }
  if (action === 'settings') {
    void api.focusMainWindow().then(() => openSettings()).catch(() => store.flash('无法打开设置'))
    return
  }
  if (action === 'quit') {
    if (store.saveError || store.saving) {
      void api.focusMainWindow().then(() => requestExit()).catch(() => store.flash('请先打开主窗口处理保存状态'))
    } else void requestExit()
    return
  }
  if (action === 'open-site') {
    const id = (payload as { id?: string }).id
    const site = id ? store.data.sites.find(s => s.id === id) : undefined
    if (site) void store.openSites([site])
  }
}
function onKey(e: KeyboardEvent) {
  // 添加与编辑窗口自行处理 Esc，避免全局关闭绕过未保存确认。
  if (e.key !== 'Escape' || paletteOpen.value || modal.value === 'add') return
  // 顶层对话框或设置内嵌面板打开时，Esc 只由它们自己处理
  if (document.querySelector('.n-dialog, [data-testid="backup-manager"], [data-testid="migration-panel"]')) return
  modal.value = ''
  pickIds.value = []
  tagIds.value = []
  deadCleanup.value = false
  store.clearSelection()
}
function onGlobalKey(e: KeyboardEvent) {
  if (loading.value || store.loadError || modal.value === 'import') return
  if (e.isComposing || e.keyCode === 229) return
  const target = e.target as HTMLElement | null
  const editable = !!target?.closest?.('input,textarea,select,[contenteditable=true]')
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.isComposing) {
    e.preventDefault()
    store.toggleSidebarFold()
    return
  }
  if ((e.ctrlKey || e.metaKey) && !modal.value && !paletteOpen.value && !document.querySelector('.n-modal')) {
    if (e.key.toLowerCase() === 'n' && !editable) {
      e.preventDefault()
      if (e.shiftKey) openAdd({ batch: true })
      else openAdd()
      return
    }
    if (e.key.toLowerCase() === 'f') {
      e.preventDefault()
      const search = manage.value
        ? document.querySelector<HTMLInputElement>('[data-testid="manage-search"] input')
        : document.querySelector<HTMLInputElement>('[data-testid="search-input"] input')
      search?.focus()
      return
    }
    if ((e.key === ',' || e.code === 'Comma') && !editable) {
      e.preventDefault()
      openSettings()
      return
    }
  }
  // Ctrl+K / Cmd+K 全局可用：焦点在输入框内也照常打开（浏览器默认行为被拦下）
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault()
    paletteOpen.value = !paletteOpen.value
    return
  }
  onKey(e)
}
onMounted(async () => {
  if (quickAddMode) return
  document.addEventListener('keydown', onGlobalKey)
  try {
    unlistenClose = await listen('app-close-requested', () => { requestClose() })
  } catch { /* 浏览器或旧后端没有原生关闭事件 */ }
  try {
    unlistenTray = await listen('tray-action', (event) => onTrayAction(event.payload))
  } catch { /* 浏览器或旧后端没有托盘事件 */ }
  try {
    unlistenDataChanged = await listen('data-changed', () => { void store.applyExternalChange() })
  } catch { /* 浏览器或旧后端没有数据变更事件 */ }
  try {
    unlistenMigration = await listen('migration-completed', () => {
      void store.init()
      void store.refreshLocation()
    })
  } catch { /* 旧后端没有迁移事件 */ }
  store.startSystemThemeWatch()
  const elapsed = typeof performance !== 'undefined' ? performance.now() - bootStart : 0
  skeletonTimer = window.setTimeout(() => { skeleton.value = true }, Math.max(0, 300 - elapsed))
  slowTimer = window.setTimeout(() => { slowBoot.value = true }, Math.max(0, 2000 - elapsed))
  try {
    await store.init()
  } catch (e) {
    // init 内部已隔离单项失败；这里只兜住不可预期的异常，保证窗口不会永久隐藏。
    store.loadError = String(e)
    markBootError(e)
  } finally {
    loading.value = false
    skeleton.value = false
    slowBoot.value = false
    if (skeletonTimer !== undefined) window.clearTimeout(skeletonTimer)
    if (slowTimer !== undefined) window.clearTimeout(slowTimer)
    await nextTick()
    await nextPaint()
    document.documentElement.classList.remove('startup')
    try { await api.restoreWindowState() } catch { /* 浏览器或旧后端没有窗口状态 */ }
    await showMainWindowOnce()
    if (store.settings.trayEnabled) void api.refreshTrayMenu().catch(() => {})
  }
  if (store.settings.autoCheckUpdate) {
    // 更新检查放到首屏之后，避免和首帧绘制、收藏读取抢时间。
    window.setTimeout(() => {
      void checkForUpdate().then(res => {
        if (res.ok && res.update) store.flash(`发现新版本 v${res.update.version}，请到设置 → 关于中更新`, 6000)
      })
    }, 0)
  }
})
onUnmounted(() => {
  document.removeEventListener('keydown', onGlobalKey)
  unlistenClose?.()
  unlistenTray?.()
  unlistenDataChanged?.()
  unlistenMigration?.()
  if (trayRefreshTimer !== undefined) window.clearTimeout(trayRefreshTimer)
  store.stopSystemThemeWatch()
  if (viewSaveTimer !== undefined) window.clearTimeout(viewSaveTimer)
  if (skeletonTimer !== undefined) window.clearTimeout(skeletonTimer)
  if (slowTimer !== undefined) window.clearTimeout(slowTimer)
})
</script>

<template>
  <!-- abstract：不渲染包裹元素，保住 #app > .app 的 height:100% 链 -->
  <!-- preflight-style-disabled：跳过 Naive 全局 reset，且不用 n-global-style（透明窗口会露白） -->
  <QuickAddWindow v-if="quickAddMode" />
  <template v-else>
  <n-config-provider
    abstract
    preflight-style-disabled
    :theme="theme.dark ? darkTheme : null"
    :theme-overrides="themeOverrides"
    :locale="zhCN"
    :date-locale="dateZhCN"
  >
    <n-dialog-provider ref="dialogProvider">
      <n-message-provider>
        <div class="app">
          <TitleBar />
          <ContextMenuHost @action="onContextAction" />
          <TopBar
            v-if="!loading && !store.loadError && !manage"
            @add="openAdd"
            @add-batch="openAdd({ batch: true })"
            @add-clipboard="addFromClipboard"
            @add-category="addCategoryParent = null"
            @import-export="openImportExport"
            @settings="openSettings()"
            @cancel-check="store.cancelCheck"
            @check-scope="(scope) => store.checkByScope(scope)"
            @palette="paletteOpen = true"
            @open-data-dir="openDataDir"
          />
          <div class="body" :class="{ folded: store.sidebarFolded }" :style="{ gridTemplateColumns: store.sidebarFolded ? '48px 1fr' : sidebarWidth + 'px 1fr' }">
            <div v-if="loading" class="boot-screen" role="status" data-testid="boot-screen">
              <BootSkeleton v-if="skeleton" />
              <div v-if="slowBoot" class="boot-slow" data-testid="boot-slow">正在读取收藏…</div>
            </div>
            <div v-else-if="store.loadError" role="alert" class="load-error" data-testid="load-error">
              <b>读取失败，已停止写入。</b>
              <span>{{ store.loadError }}</span>
              <DataDirPanel
                :location="store.location"
                :busy="dataDirBusy"
                @choose="chooseDataDir"
                @reconnect="reconnectDataDir"
                @exit="exitAfterDataError"
              />
              <div class="load-error-actions">
                <button data-testid="btn-retry-load" @click="store.init()">重试</button>
                <button data-testid="btn-switch-data-dir" @click="switchDataDir">切换数据目录</button>
                <button data-testid="btn-restore-backup" @click="openSettings()">从设置恢复备份</button>
              </div>
            </div>
            <ManageView v-else-if="manage" ref="manageViewRef" @back="closeManage" @dead-cleanup="deadCleanup = true" @settings="openSettings()" @open="(s) => void store.openSites([s])" @edit="openEdit" @add="openAdd" />
            <template v-else>
              <Sidebar @manage="openManage" />
              <main class="content">
                <DataDirPanel
                  v-if="store.dataBlocked"
                  :location="store.location"
                  :busy="dataDirBusy"
                  @choose="chooseDataDir"
                  @reconnect="reconnectDataDir"
                  @exit="exitAfterDataError"
                />
                <RecycleView v-if="store.view.kind === 'recycle'" />
                <SiteTable v-else @import="modal = 'import'" @add="openAdd" @edit="openEdit" @check-site="(ids: string[]) => ids.length === 1 ? store.checkOne(ids[0]) : store.checkSelected(ids)" @move="pickIds = $event" @tag="tagIds = $event" @cleanup="deadCleanup = true" @list-settings="openSettings('list')" />
              </main>
              <div
                v-if="!store.sidebarFolded"
                class="sidebar-resizer"
                :class="{ dragging: sidebarDragging }"
                data-testid="sidebar-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="调整侧栏宽度"
                :aria-valuemin="SIDEBAR_MIN_WIDTH"
                :aria-valuemax="SIDEBAR_MAX_WIDTH"
                :aria-valuenow="sidebarWidth"
                tabindex="0"
                :style="{ left: sidebarWidth + 'px' }"
                @pointerdown="onSidebarPointerDown"
                @dblclick="onSidebarDoubleClick"
                @keydown="onSidebarKeydown"
              />
            </template>
          </div>
          <StatusBar v-if="!loading && !store.loadError" />
          <ToastHost />
          <AddEditModal
            v-if="modal === 'add'"
            :editing="editing"
            :default-category-id="modalDefaultCategoryId"
            :initial-batch="addBatch"
            :initial-clipboard="addClipboard"
            @close="modal = ''; addBatch = false; addClipboard = undefined"
            @edit-existing="openEdit"
          />
          <ImportExportModal v-if="modal === 'import'" :initial-tab="importExportTab" @close="modal = ''" />
          <SettingsModal v-if="modal === 'settings'" :initial-section="settingsSection" @close="closeSettings" />
          <PickCategoryModal v-if="pickIds.length" :site-ids="pickIds" @close="pickIds = []" />
          <AddTagsModal v-if="tagIds.length" :site-ids="tagIds" @close="tagIds = []" />
          <DeadCleanupModal v-if="deadCleanup" @close="deadCleanup = false" />
          <SiteDetailModal v-if="siteDetail" :site="siteDetail" @close="siteDetail = undefined" />
          <AddCategoryModal
            v-if="addCategoryParent !== undefined"
            :parent-id="addCategoryParent"
            @created="onCategoryCreated"
            @close="addCategoryParent = undefined"
          />
          <CommandPalette
            v-if="paletteOpen"
            @close="paletteOpen = false"
            @add="openAdd"
            @import-export="openImportExport"
            @check-all="store.checkAll"
            @settings="openSettings()"
            @manage="openManage"
            @cleanup="deadCleanup = true"
            @view="onPaletteView"
          />
        </div>
      </n-message-provider>
    </n-dialog-provider>
  </n-config-provider>
  </template>
</template>

<style scoped>
.load-error { grid-column:1/-1; padding:24px; display:flex; flex-direction:column; gap:8px; }
.load-error-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:4px; }
.load-error-actions button {
  height:32px; padding:0 12px; border:1px solid var(--border); border-radius:var(--radius-control);
  background:var(--bg); color:var(--text); cursor:pointer;
}
.load-error-actions button:hover { border-color:var(--primary); color:var(--primary); }
.boot-screen { grid-column:1/-1; position:relative; min-height:0; display:flex; flex-direction:column; }
.boot-screen > * { flex:1; min-height:0; }
.boot-slow {
  position:absolute; left:0; right:0; bottom:0; padding:16px; text-align:center;
  color:var(--text-2); background:var(--bg); border-top:1px solid var(--line);
}
.body { position: relative; flex: 1; min-height: 0; display: grid; }
.body > * { min-height: 0; }
.content { overflow: auto; padding: 12px; background: var(--bg); }

.sidebar-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 6px;
  transform: translateX(-3px);
  cursor: col-resize;
  touch-action: none;
  background: transparent;
  z-index: 20;
}
.sidebar-resizer:hover,
.sidebar-resizer.dragging { background: var(--primary); }
.sidebar-resizer:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
</style>
