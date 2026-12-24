<script setup lang="ts">
import { ref, shallowRef, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import type { Component } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import {
  NModal, NSelect, NSlider, NSwitch, NProgress, NButton,
  NInput, NText, NSpace, NAlert, useDialog,
  NRadioGroup, NRadioButton, NCheckbox,
} from 'naive-ui'
import { CircleCheck, Monitor, Moon, Sun, Settings2, Palette as PaletteIcon, Eye, List, Star, RefreshCw, Database, Wrench, Keyboard, Info } from 'lucide-vue-next'
import * as api from '../api'
import { sameLibraryStamp } from '../services/persistence'
import * as updater from '../updater'
import { PALETTES, resolveTheme, type Palette } from '../theme'
import { useAppStore } from '../store/app'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import { resetTableLayout, tableLayout } from '../composables/useTableLayout'
import { TABLE_COLUMNS } from '../composables/tableColumns'
import { resetSidebarWidth } from '../composables/useSidebarResize'
import MigrationModal from './MigrationModal.vue'
import BackupManagerModal from './BackupManagerModal.vue'
import MaintenancePanel from './MaintenancePanel.vue'
import { SEARCH_HISTORY_CLEARED_EVENT } from '../store/settings'
import appIcon from '../../src-tauri/icons/128x128.png'
import type { BackupInfo, CheckScope, Settings, DataUsage, MigrationPackagePreview } from '../types'
const emit = defineEmits(['close'])
const store = useAppStore()
const dialog = useDialog()
const filePath = ref('')
const msg = ref('')
const props = defineProps<{ initialSection?: string }>()
const navEl = ref<HTMLElement | null>(null)
/** 顶层对话框（恢复默认/重置等确认）打开时，Esc 只关对话框，不关设置弹窗。 */
const dialogOpen = ref(false)
const SECTIONS = [
  { key: 'general', label: '常规', desc: '窗口记忆、浏览位置与更新', icon: Settings2 },
  { key: 'theme', label: '外观与主题', desc: '主题、显示模式与预览', icon: PaletteIcon },
  { key: 'display', label: '显示', desc: '界面缩放与站点图标', icon: Eye },
  { key: 'list', label: '列表与显示', desc: '列表偏好、标签与布局', icon: List },
  { key: 'favorites', label: '收藏与行为', desc: '自动标题、剪贴板与保护', icon: Star },
  { key: 'check', label: '检查', desc: '自动检查与检测策略', icon: RefreshCw },
  { key: 'storage', label: '数据存储', desc: '数据目录、备份与访问记录', icon: Database },
  { key: 'maintenance', label: '维护与修复', desc: '完整性检查、图标与历史清理', icon: Wrench },
  { key: 'shortcuts', label: '快捷键', desc: '应用内按键与全局快速收藏', icon: Keyboard },
  { key: 'about', label: '关于', desc: '版本、更新与诊断', icon: Info },
] as const
type SectionKey = typeof SECTIONS[number]['key']
/** 从列表设置等入口打开时直接定位分区；普通齿轮保持默认「外观与主题」。 */
const section = ref<SectionKey>(props.initialSection && SECTIONS.some(i => i.key === props.initialSection) ? props.initialSection as SectionKey : 'theme')
const currentSection = computed(() => SECTIONS.find(item => item.key === section.value) ?? SECTIONS[0])
type SliderKey = 'zoom' | 'checkInterval' | 'retryCount' | 'concurrency' | 'backupLimit' | 'checkHistoryLimit'
const sliderDrafts = ref<Partial<Record<SliderKey, number>>>({})
function sliderValue(key: SliderKey, fallback: number): number {
  const draft = sliderDrafts.value[key]
  return draft === undefined ? fallback : draft
}
function previewSlider(key: SliderKey, value: number) {
  sliderDrafts.value = { ...sliderDrafts.value, [key]: value }
  if (key === 'zoom') store.previewZoom(value)
}
function clearSliderDraft(key: SliderKey) {
  if (!(key in sliderDrafts.value)) return
  const next = { ...sliderDrafts.value }
  delete next[key]
  sliderDrafts.value = next
}
function commitSlider(key: SliderKey) {
  const value = sliderDrafts.value[key]
  if (value === undefined) return
  clearSliderDraft(key)
  if (key === 'zoom') store.clearZoomPreview()
  void store.updateSettings({ [key]: value })
}
onMounted(async () => {
  filePath.value = await api.getDataFilePath()
  appVersion.value = await getVersion()
  void store.refreshLocation().catch(() => {})
  void refreshUsage()
  await refreshBackups()
  void api.isAutostartEnabled().then(v => { autoStart.value = v }).catch(() => {})
  void api.isTrayAvailable().then(v => { trayAvailable.value = v }).catch(() => {})
  void api.isGlobalShortcutRegistered().then(v => { globalShortcutRegistered.value = v }).catch(() => {})
})
onMounted(() => { store.startSystemThemeWatch(); window.addEventListener('keydown', onWindowKeydown) })
onBeforeUnmount(() => {
  store.cancelAppearancePreview()
  store.clearZoomPreview()
  store.stopSystemThemeWatch()
  window.removeEventListener('keydown', onWindowKeydown)
})
const appVersion = ref('')
const updateState = ref<'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'ready' | 'error'>('idle')
// shallowRef, not ref: an Update is a Tauri Resource, and Resource keeps its
// resource id in a real private field. ref() would wrap it in a deep reactive
// Proxy, and reading that private field through a Proxy fails the brand check
// with "Cannot read private member from an object whose class did not declare
// it" -- which is what broke downloadAndInstall().
const updateInfo = shallowRef<updater.Update | null>(null)
const userAgent = navigator.userAgent
const downloadPct = ref(0)
const downloadKnown = ref(false)
const updateMsg = ref('')

const themeModeOptions: { label: string; value: Settings['theme']; icon: Component }[] = [
  { label: '浅色', value: 'light', icon: Sun },
  { label: '深色', value: 'dark', icon: Moon },
  { label: '跟随系统', value: 'system', icon: Monitor },
]
const appearanceMessage = ref('')
const appearanceError = ref(false)
const applyingAppearance = ref(false)
const resolvedTheme = computed(() => resolveTheme(store.appearanceSettings, store.systemDark))
const appearance = computed(() => store.appearanceSettings)
const isDark = computed(() => resolvedTheme.value.dark)
const activePalette = computed(() => resolvedTheme.value.palette)
const SWATCH_KEYS = ['rail', 'railActive', 'p', 'tag', 'fg'] as const
function clearAppearanceMessage() {
  appearanceMessage.value = ''
  appearanceError.value = false
}
type WarnOptions = Parameters<typeof dialog.warning>[0]
/** 统一包装确认对话框：打开期间禁用设置弹窗自身的 Esc 关闭，关闭后恢复。 */
function warn(options: WarnOptions) {
  dialogOpen.value = true
  const done = () => { dialogOpen.value = false }
  dialog.warning({
    ...options,
    // Esc 关闭时不能立刻复位：设置弹窗的 Esc 监听在同一事件里仍会读到该标志
    onAfterLeave: () => { done(); void options.onAfterLeave?.() },
    onClose: () => { done(); void options.onClose?.() },
    onEsc: () => { options.onEsc?.() },
    onMaskClick: (e: MouseEvent) => { done(); options.onMaskClick?.(e) },
    onPositiveClick: (e: MouseEvent) => { done(); return options.onPositiveClick?.(e) },
    onNegativeClick: (e: MouseEvent) => { done(); return options.onNegativeClick?.(e) },
  })
}
function previewAppearance(patch: Partial<Pick<Settings, 'theme' | 'palette'>>) {
  clearAppearanceMessage()
  store.previewAppearance(patch)
}
function previewThemeMode(mode: Settings['theme']) {
  previewAppearance({ theme: mode })
}
function previewPalette(id: string) {
  previewAppearance({ palette: id })
}
/** 切换分区：外观页有未应用预览时，先让用户选择放弃预览或留在本页。 */
function selectSection(key: SectionKey) {
  if (key === section.value) return
  if (section.value === 'theme' && store.appearancePreview) {
    warn({
      ...CANCEL_FOCUS_DIALOG,
      title: '放弃未应用的外观预览？',
      content: '切换分区会放弃尚未应用的外观预览；已保存的设置、收藏和其他页面不受影响。',
      positiveText: '放弃预览并切换',
      negativeText: '留在本页',
      onPositiveClick: () => {
        store.cancelAppearancePreview()
        section.value = key
      },
    })
    return
  }
  section.value = key
}
function resetAppearance() {
  warn({
    ...CANCEL_FOCUS_DIALOG,
    title: '恢复默认外观',
    content: '仅将本页主题与显示模式恢复为默认值（应用前仍可预览）。不会修改收藏、分类、标签、访问记录、备份或其他设置。',
    positiveText: '恢复默认',
    negativeText: '取消',
    onPositiveClick: () => {
      clearAppearanceMessage()
      store.previewAppearance({ theme: 'system', palette: 'graphite' })
    },
  })
}
function applySectionDefaults(key: Exclude<SectionKey, 'theme'>) {
  if (key === 'general') {
    void store.updateSettings({ autoCheckUpdate: true, restoreLastView: true, closeAction: 'exit', startHidden: false, trayEnabled: false })
      .then(() => api.refreshTrayMenu()).catch(() => {})
  } else if (key === 'display') {
    clearSliderDraft('zoom')
    store.clearZoomPreview()
    void store.updateSettings({ zoom: 100 })
  } else if (key === 'list') {
    resetLayout()
    void store.updateSettings({
      showSiteIcons: true,
      simplifyUrl: true,
      showStarColumn: true,
      starFirst: true,
      showCategoryCounts: true,
      hideZeroCounts: true,
    })
  } else if (key === 'favorites') {
    void store.updateSettings({
      autoTitle: true,
      autoFetchFavicon: true,
      clipboardPrompt: true,
      inheritCategory: true,
      duplicateWarning: true,
      recordVisits: true,
      recentSearch: true,
      singleDeleteUndo: true,
      batchConfirm: true,
    })
  } else if (key === 'check') {
    for (const k of ['checkInterval', 'retryCount', 'concurrency', 'checkHistoryLimit'] as SliderKey[]) clearSliderDraft(k)
    void store.updateSettings({
      autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
      staleOnly: false, checkHistoryLimit: 5,
    })
  } else if (key === 'storage') {
    clearSliderDraft('backupLimit')
    void store.updateSettings({ backupLimit: 30, backupFrequency: 'daily', recordVisits: true })
  } else if (key === 'shortcuts') {
    void store.updateSettings({ quickAddEnabled: false, quickAddShortcut: 'Ctrl+Alt+N' })
  }
}
function resetSection() {
  if (section.value === 'theme') { resetAppearance(); return }
  const key = section.value as Exclude<SectionKey, 'theme'>
  const name = SECTIONS.find(s => s.key === key)?.label ?? ''
  warn({
    ...CANCEL_FOCUS_DIALOG,
    title: `恢复「${name}」默认值`,
    content: '仅恢复本页的设置项，不会删除收藏、分类、标签、访问记录或备份，也不会改动其他分区的设置。',
    positiveText: '恢复默认',
    negativeText: '取消',
    onPositiveClick: () => applySectionDefaults(key),
  })
}
async function applyAppearance() {
  if (applyingAppearance.value) return
  applyingAppearance.value = true
  clearAppearanceMessage()
  try {
    const result = await store.applyAppearancePreview()
    if (result.ok) {
      appearanceMessage.value = '外观已应用'
    } else {
      appearanceError.value = true
      appearanceMessage.value = `保存失败：${result.error}，可再次点击「应用外观」重试`
    }
  } finally {
    applyingAppearance.value = false
  }
}
function closeModal() {
  store.cancelAppearancePreview()
  store.clearZoomPreview()
  emit('close')
}
/** 顶层对话框或设置内嵌面板打开时，Esc 只关闭顶层，不关设置弹窗。 */
function onWindowKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // 对话框自己处理 Esc；dialogOpen 在离场动画结束后才复位
  if (dialogOpen.value) return
  if (backupManagerOpen.value) {
    e.preventDefault()
    backupManagerOpen.value = false
  } else if (migrationOpen.value) {
    e.preventDefault()
    migrationOpen.value = false
  } else {
    closeModal()
  }
}
function cardVars(p: Palette) {
  const t = p[isDark.value ? 'dark' : 'light']
  return {
    '--card-bg': t.bg,
    '--card-side': t.side,
    '--card-line': t.line,
    '--card-fg': t.fg,
    '--card-mut': t.mut,
    '--card-p': t.p,
    '--card-soft': t.soft,
    '--card-rail': t.rail,
    '--card-rail-active': t.railActive,
    '--card-rail-muted': t.railMuted,
    '--card-chip': `${p.chip}px`,
  }
}
function swatchesFor(p: Palette) {
  const t = p[isDark.value ? 'dark' : 'light']
  return SWATCH_KEYS.map(key => t[key])
}
const autoCheckUpdate = computed({
  get: () => store.settings.autoCheckUpdate,
  set: (v: boolean) => { store.updateSettings({ autoCheckUpdate: v }) },
})
function toggleAutoCheck() {
  store.updateSettings({ autoCheckUpdate: !store.settings.autoCheckUpdate })
}
const restoreLastView = computed({
  get: () => store.settings.restoreLastView !== false,
  set: (v: boolean) => { store.updateSettings({ restoreLastView: v }) },
})
function toggleRestoreLastView() {
  store.updateSettings({ restoreLastView: !restoreLastView.value })
}
function setCloseAction(value: string | number | null) {
  if (value === null || value === undefined) return
  void store.updateSettings({ closeAction: String(value) as 'exit' | 'ask' })
}
function toggleAutoFetchFavicon() {
  store.updateSettings({ autoFetchFavicon: !store.settings.autoFetchFavicon })
}
type FavoritePreferenceKey = 'autoTitle' | 'clipboardPrompt' | 'inheritCategory' | 'duplicateWarning' | 'recentSearch' | 'singleDeleteUndo' | 'batchConfirm'
function setFavoritePreference(key: FavoritePreferenceKey, value: boolean) {
  void store.updateSettings({ [key]: value })
}
function clearSearchHistory() {
  try { localStorage.removeItem('collector-search-history') } catch { /* optional */ }
  window.dispatchEvent(new Event(SEARCH_HISTORY_CLEARED_EVENT))
  store.flash('已清除最近搜索')
}
const ignoredSites = computed(() => store.data.sites.filter(s => s.checkIgnored))
function unignoreSite(id: string) {
  store.toggleCheckIgnored(id)
}
const quickAddEnabled = computed({
  get: () => !!store.settings.quickAddEnabled,
  set: (v: boolean) => { void applyQuickAddEnabled(v) },
})
const globalShortcutRegistered = ref(false)
async function applyQuickAddEnabled(enabled: boolean) {
  const shortcut = quickAddDraft.value.trim() || 'Ctrl+Alt+N'
  const result = await api.setGlobalShortcut(enabled, shortcut).catch(e => ({ ok: false, error: String(e) }))
  if (!result.ok) {
    quickAddError.value = result.error || '全局快捷键注册失败'
    globalShortcutRegistered.value = false
    await store.updateSettings({ quickAddEnabled: false })
    return
  }
  quickAddError.value = ''
  globalShortcutRegistered.value = enabled
  await store.updateSettings({ quickAddEnabled: enabled })
}
const autoStart = ref(false)
const trayAvailable = ref(false)
const trayEnabled = computed({
  get: () => !!store.settings.trayEnabled,
  set: (v: boolean) => {
    void store.updateSettings({ trayEnabled: v }).then(() => api.refreshTrayMenu()).catch(() => {})
  },
})
async function setAutoStart(value: boolean) {
  try {
    await api.setAutostart(value)
    autoStart.value = value
  } catch (e) {
    store.flash('开机启动设置失败：' + e)
  }
}
const quickAddDraft = ref(store.settings.quickAddShortcut ?? 'Ctrl+Alt+N')
const quickAddError = ref('')
watch(() => store.settings.quickAddShortcut, v => { quickAddDraft.value = v ?? 'Ctrl+Alt+N' })
// 键盘切换后保证当前项在左栏可视区内（只做纵向滚动，不产生横向滚动）
watch(section, async () => {
  await nextTick()
  navEl.value?.querySelector<HTMLElement>('[aria-current="page"]')
    ?.scrollIntoView({ block: 'nearest' })
})
const RESERVED_SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'Ctrl+N', label: '单个添加' },
  { keys: 'Ctrl+Shift+N', label: '批量添加' },
  { keys: 'Ctrl+F', label: '当前搜索' },
  { keys: 'Ctrl+K', label: '命令面板' },
  { keys: 'Ctrl+B', label: '侧栏' },
  { keys: 'Ctrl+,', label: '设置' },
]
function shortcutKey(value: string): string {
  return value.split('+').map(part => part.trim().toUpperCase()).filter(Boolean).sort().join('+')
}
function validateQuickAddShortcut(value: string): string {
  const parts = value.split('+').map(part => part.trim()).filter(Boolean)
  if (parts.length < 2) return '至少包含一个修饰键（Ctrl 或 Alt）和一个按键'
  const upper = parts.map(part => part.toUpperCase())
  if (!upper.includes('CTRL') && !upper.includes('ALT')) return '至少包含 Ctrl 或 Alt'
  if (new Set(upper).size !== upper.length) return '修饰键或按键重复'
  const key = upper[upper.length - 1]
  if (!/^[A-Z0-9]$/.test(key) && !/^F([1-9]|1[0-2])$/.test(key) && key !== ',') return '按键格式不受支持'
  const conflict = RESERVED_SHORTCUTS.find(item => shortcutKey(item.keys) === shortcutKey(value))
  if (conflict) return `与「${conflict.label}」的 ${conflict.keys} 冲突`
  return ''
}
function commitQuickAddShortcut() {
  const value = quickAddDraft.value.trim()
  const error = validateQuickAddShortcut(value)
  quickAddError.value = error
  if (error) return
  void api.setGlobalShortcut(store.settings.quickAddEnabled === true, value)
    .then(result => {
      if (!result.ok) {
        quickAddError.value = result.error || '全局快捷键注册失败'
        globalShortcutRegistered.value = false
        return
      }
      globalShortcutRegistered.value = store.settings.quickAddEnabled === true
      return store.updateSettings({ quickAddShortcut: value })
    })
    .catch(e => { quickAddError.value = '全局快捷键注册失败：' + e })
}
type ListPreferenceKey = 'showSiteIcons' | 'simplifyUrl' | 'showStarColumn' | 'starFirst' | 'showCategoryCounts' | 'hideZeroCounts'
function setListPreference(key: ListPreferenceKey, value: boolean) {
  void store.updateSettings({ [key]: value })
}
function resetLayout() {
  // 只恢复表格行高、列宽与列显隐；侧栏宽度与排序各有独立动作
  resetTableLayout()
}
function resetSidebar() {
  resetSidebarWidth()
}
function resetSort() {
  store.resetSort()
}
const densityOptions = [
  { label: '紧凑（32px）', value: 32 },
  { label: '标准（40px）', value: 40 },
  { label: '舒适（56px）', value: 56 },
]
function toggleColumn(key: string, checked: boolean) {
  if (key === 'name') return
  tableLayout.hidden = checked
    ? tableLayout.hidden.filter(k => k !== key)
    : [...new Set([...tableLayout.hidden, key])]
}
// 检查策略：统一走 updateSettings，直接写 store.settings 不会持久化
const autoCheck = computed({
  get: () => store.settings.autoCheck,
  set: (v: boolean) => {
    const patch: Partial<Settings> = { autoCheck: v }
    if (v && !store.settings.checkInterval) patch.checkInterval = 10080
    store.updateSettings(patch)
  },
})
function setCheckInterval(v: number | null) {
  if (v === null) return
  clearSliderDraft('checkInterval')
  void store.updateSettings({ checkInterval: v })
}
function setCheckScope(v: string | number | null) {
  if (v === null || v === undefined) return
  store.updateSettings({ checkScope: String(v) as CheckScope })
}
function toggleAutoCheckSites() {
  const next = !store.settings.autoCheck
  const patch: Partial<Settings> = { autoCheck: next }
  if (next && !store.settings.checkInterval) patch.checkInterval = 10080
  store.updateSettings(patch)
}
const checkScopeOptions = [
  { label: '全部站点', value: 'all' },
  { label: '当前分类', value: 'category' },
  { label: '当前标签', value: 'tag' },
  { label: '所选站点', value: 'selected' },
]
async function checkNow() {
  updateState.value = 'checking'; updateMsg.value = ''
  const res = await updater.checkForUpdate()
  if (!res.ok) { updateState.value = 'error'; updateMsg.value = '检查失败：' + res.error; return }
  if (res.update) { updateInfo.value = res.update; updateState.value = 'available' }
  else { updateState.value = 'none'; updateMsg.value = '已是最新版本' }
}
async function installNow() {
  const update = updateInfo.value
  if (!update) return
  updateState.value = 'downloading'; downloadPct.value = 0; downloadKnown.value = false
  try {
    await updater.downloadAndInstall(update, (p) => {
      if (p.finished) { downloadPct.value = 100; downloadKnown.value = false; return }
      const total = p.total ?? 0
      if (total > 0) { downloadKnown.value = true; downloadPct.value = Math.min(100, Math.round((p.downloaded / total) * 100)) }
    })
    updateState.value = 'ready'
  } catch (e) { updateState.value = 'error'; updateMsg.value = '下载失败：' + e }
}
async function doRelaunch() { await updater.relaunchApp() }
async function openDir() {
  try { await api.openDataDir(); msg.value = '已打开数据目录' } catch (e) { msg.value = '打开失败：' + e }
}
const dataDirBusy = ref(false)
const backupDirBusy = ref(false)
const migrationOpen = ref(false)
const backupManagerOpen = ref(false)
const exportBusy = ref(false)
const exportIcons = ref(true)
const exportBackups = ref(true)
const exportMsg = ref('')
const packagePreview = ref<MigrationPackagePreview | null>(null)
const packageBusy = ref(false)
async function importMigrationPackage() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ multiple: false, filters: [{ name: '迁移包', extensions: ['zip'] }] })
    if (!path) return
    packageBusy.value = true
    packagePreview.value = await api.inspectMigrationPackage(String(path))
    exportMsg.value = '迁移包校验通过，尚未写入'
  } catch (e) {
    packagePreview.value = null
    exportMsg.value = '迁移包校验失败：' + e
  } finally {
    packageBusy.value = false
  }
}
async function applyMigrationPackage() {
  const preview = packagePreview.value
  if (!preview) return
  if (!window.confirm('应用迁移包会先备份当前库，再合并收藏并导入图标与备份。继续？')) return
  try {
    packageBusy.value = true
    const report = await api.applyMigrationPackage(preview.tempDir)
    await store.init()
    await store.refreshLocation()
    packagePreview.value = null
    exportMsg.value = `已应用迁移包，当前 ${report.siteCount} 条收藏`
  } catch (e) {
    exportMsg.value = '应用迁移包失败，已保留当前库：' + e
  } finally {
    packageBusy.value = false
  }
}
async function exportMigrationPackage() {
  try {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const target = await save({ defaultPath: 'website-collector-migration.zip' })
    if (!target) return
    exportBusy.value = true
    const report = await api.exportMigrationPackage(String(target), exportIcons.value, exportBackups.value)
    exportMsg.value = `已导出 ${report.siteCount} 条收藏到 ${target}`
  } catch (e) {
    exportMsg.value = '导出失败：' + e
  } finally {
    exportBusy.value = false
  }
}
const usage = ref<DataUsage | null>(null)
const MODE_LABEL: Record<'standard' | 'portable' | 'custom', string> = {
  standard: '标准目录（系统用户目录）',
  portable: '便携目录（软件旁 data/）',
  custom: '自定义目录',
}
function modeLabel(mode: 'standard' | 'portable' | 'custom'): string {
  return MODE_LABEL[mode] ?? mode
}
async function refreshUsage() {
  try {
    usage.value = await api.getDataUsage()
  } catch {
    usage.value = null
  }
}
async function copyDataPath() {
  try {
    await navigator.clipboard.writeText(filePath.value)
    msg.value = '已复制数据文件路径'
  } catch (e) {
    msg.value = '复制失败：' + e
  }
}
async function resetDataDir() {
  dataDirBusy.value = true
  try {
    await store.chooseDataDir('standard', null)
    msg.value = '已恢复标准目录'
  } catch (e) {
    msg.value = '恢复默认失败：' + e
  } finally {
    dataDirBusy.value = false
  }
}
async function chooseBackupDir() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ directory: true })
    if (!path) return
    backupDirBusy.value = true
    usage.value = await api.setBackupDir(String(path))
    await refreshBackups()
    msg.value = '已更改备份目录'
  } catch (e) {
    msg.value = '更改备份目录失败：' + e
  } finally {
    backupDirBusy.value = false
  }
}
async function resetBackupDir() {
  backupDirBusy.value = true
  try {
    usage.value = await api.setBackupDir(null)
    await refreshBackups()
    msg.value = '已恢复默认备份目录'
  } catch (e) {
    msg.value = '恢复默认备份目录失败：' + e
  } finally {
    backupDirBusy.value = false
  }
}
async function openBackupDir() {
  try {
    await api.openBackupDir()
    msg.value = '已打开备份目录'
  } catch (e) {
    msg.value = '打开备份目录失败：' + e
  }
}
async function onModeChange(mode: 'standard' | 'portable' | 'custom') {
  if (mode === 'custom') { await chooseCustomDir(); return }
  dataDirBusy.value = true
  try {
    await store.chooseDataDir(mode, null)
    msg.value = mode === 'standard' ? '已切换到标准目录' : '已切换到便携目录'
  } catch (e) { msg.value = '切换失败：' + e } finally { dataDirBusy.value = false }
}
async function chooseCustomDir() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ directory: true })
    if (!path) return
    dataDirBusy.value = true
    await store.chooseDataDir('custom', String(path))
    msg.value = '已切换到自定义目录'
  } catch (e) { msg.value = '选择目录失败：' + e } finally { dataDirBusy.value = false }
}
async function useCandidate(path: string) {
  dataDirBusy.value = true
  try {
    await store.chooseDataDir('custom', path)
    msg.value = '已使用该目录'
  } catch (e) { msg.value = '切换失败：' + e } finally { dataDirBusy.value = false }
}
async function reconnectDataDir() {
  dataDirBusy.value = true
  try {
    await store.reconnectDataDir()
    msg.value = store.location.status === 'ok' ? '数据目录已恢复' : store.location.message
  } catch (e) { msg.value = '重连失败：' + e } finally { dataDirBusy.value = false }
}
function formatTime(ms: number): string {
  if (!ms) return '未知'
  try { return new Date(ms).toLocaleString() } catch { return '未知' }
}
const APP_NAME = 'SiteCollector'
const REPO_URL = 'https://github.com/liangcheng147/website-collector'
const ISSUES_URL = `${REPO_URL}/issues`
const RELEASES_URL = `${REPO_URL}/releases`
function openExternal(url: string) { void api.openLink(url) }
const copyHint = ref('')
async function copyDiagnostics() {
  const text = `${APP_NAME} v${appVersion.value}\nUser-Agent: ${userAgent}`
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(text)
    copyHint.value = '已复制诊断信息'
  } catch {
    copyHint.value = '复制失败，请手动复制'
  }
}

/** 与 Rust `data::MAX_BACKUPS` 保持一致；保留策略在备份目录侧强制执行。 */
const MAX_LOCAL_BACKUPS = computed(() => store.settings.backupLimit ?? 30)
const BACKUP_FREQUENCY_OPTIONS = [
  { label: '每天', value: 'daily' },
  { label: '每周', value: 'weekly' },
  { label: '每月', value: 'monthly' },
]
const MOTION_OPTIONS = [
  { label: '跟随系统', value: 'system' },
  { label: '轻量动效', value: 'light' },
  { label: '关闭动效', value: 'off' },
]
function clearVisits() {
  warn({
    ...CANCEL_FOCUS_DIALOG,
    title: '清除访问记录',
    content: '将清除所有站点的访问次数和最近访问时间。已有备份不受影响。',
    positiveText: '清除', negativeText: '取消', onPositiveClick: () => store.clearHistory(),
  })
}
const backups = ref<BackupInfo[]>([])
const backupBusy = ref(false)
const backupMsg = ref('')
const BACKUP_KIND_LABEL: Record<string, string> = {
  auto: '自动',
  manual: '手动',
  snapshot: '操作前',
  unknown: '未知',
}
function backupKindLabel(kind: string): string {
  return BACKUP_KIND_LABEL[kind] ?? kind
}
async function toggleBackupLock(b: BackupInfo) {
  try {
    backupBusy.value = true
    await api.setBackupLock(b.path, !b.locked)
    await refreshBackups()
    backupMsg.value = b.locked ? '已解锁备份' : '已锁定备份，自动清理不会删除'
  } catch (e) {
    backupMsg.value = '操作失败：' + e
  } finally {
    backupBusy.value = false
  }
}
function removeBackup(b: BackupInfo) {
  if (b.locked) {
    backupMsg.value = '该备份已锁定，请先解锁再删除'
    return
  }
  warn({
    title: '删除备份',
    content: `删除 ${b.fileName}？删除后无法恢复。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        backupBusy.value = true
        await api.deleteBackup(b.path)
        await refreshBackups()
        backupMsg.value = '已删除备份'
      } catch (e) {
        backupMsg.value = '删除失败：' + e
      } finally {
        backupBusy.value = false
      }
    },
  })
}
/** 恢复确认/执行保护：防止重复点击弹多个确认框或并发恢复。 */
const restoreBusy = ref(false)
const restoringPath = ref('')

function resetRestoreGuard() {
  // 恢复仍在执行时（restoringPath 已置位）不解除保护，由 finally 统一复位。
  if (restoringPath.value) return
  restoreBusy.value = false
}

async function refreshBackups() {
  try { backups.value = await api.listBackups() }
  catch (e) { backupMsg.value = '读取备份失败：' + e }
}
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${Math.round(bytes / 1024 / 1024)} MB`
}
function formatBackupTime(ms: number): string {
  return new Date(ms).toLocaleString()
}
async function makeBackup() {
  if (backupBusy.value) return
  backupBusy.value = true
  backupMsg.value = ''
  try {
    await api.createBackup()
    backupMsg.value = '已创建备份'
    await refreshBackups()
  } catch (e) { backupMsg.value = '备份失败：' + e }
  finally { backupBusy.value = false }
}
function askRestore(b: BackupInfo) {
  // 确认框打开期间也占用保护位，重复点击不会叠加多个对话框。
  if (store.saving || store.saveError || store.checking || store.checkingConnection) { backupMsg.value = '请先完成检测和保存'; return }
  if (restoreBusy.value) return
  restoreBusy.value = true
  restoringPath.value = ''
  const previewStamp = api.getDataStamp(b.path).catch(() => null)
  warn({
    ...CANCEL_FOCUS_DIALOG,
    title: '恢复备份',
    content: `确定用 ${b.fileName}（${formatBackupTime(b.createdAt)}）覆盖当前数据？恢复前会自动为当前数据创建一份快照。`,
    positiveText: '恢复',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (restoringPath.value) return false // 已有恢复在途，忽略重复确认
      restoringPath.value = b.path
      try {
        const expected = await previewStamp
        if (!expected) { backupMsg.value = '无法获取可靠指纹，已停止恢复'; return false }
        if (store.saving || store.checking || store.saveError ||
            (store.libraryStamp && !sameLibraryStamp(store.libraryStamp, expected))) {
          backupMsg.value = '收藏已变化或正在保存，请重新加载后再恢复'
          return false
        }
        const restored = await api.restoreBackup(b.path, expected)
        store.replaceDataFromBackup(restored.data, restored.stamp)
        backupMsg.value = `已恢复备份：${b.fileName}`
        await refreshBackups()
      } catch (e) { backupMsg.value = '恢复失败：' + e }
      finally { restoreBusy.value = false; restoringPath.value = '' }
    },
    onNegativeClick: resetRestoreGuard,
    onMaskClick: resetRestoreGuard,
    onEsc: resetRestoreGuard,
    onClose: resetRestoreGuard,
  })
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    title="设置"
    to="body"
    :mask-closable="true"
    :close-on-esc="false"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(860px, 92vw)', height: 'min(620px, calc(90vh / var(--overlay-scale, 1)))' }"
    content-style="padding: 0; overflow: hidden; display: flex; flex-direction: column; min-height: 0; flex: 1"
    data-testid="modal-settings"
    @update:show="closeModal"
  >
    <div class="settings-shell">
      <nav ref="navEl" class="settings-nav" aria-label="设置分区">
        <button
          v-for="item in SECTIONS"
          :key="item.key"
          type="button"
          class="settings-nav-btn"
          :class="{ active: section === item.key }"
          :aria-current="section === item.key ? 'page' : undefined"
          :data-testid="'settings-tab-' + item.key"
          :title="item.label"
          @click="selectSection(item.key)"
        >
          <component :is="item.icon" :size="17" aria-hidden="true" />
          <span class="settings-nav-name">{{ item.label }}</span>
        </button>
      </nav>
      <div class="settings-content" data-testid="settings-content">
        <header class="settings-pane-head">
          <h2 class="settings-pane-title">{{ currentSection.label }}</h2>
          <p class="settings-pane-desc">{{ currentSection.desc }}</p>
        </header>
      <!-- 常规 -->
        <div v-if="section === 'general'" class="settings-pane" data-testid="general-pane">
          <n-space vertical :size="16">
            <div class="settings-group">
              <n-text class="group-title" depth="1">窗口与浏览</n-text>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">窗口位置与大小</n-text>
                  <n-text class="group-hint" depth="3">自动记住窗口位置和大小；显示器变化时校正到可见区域。</n-text>
                </div>
                <div class="setting-control">
                  <n-text class="group-hint" depth="3">已开启</n-text>
                </div>
              </div>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">上次浏览位置</n-text>
                  <n-text class="group-hint" depth="3">启动时回到上次查看的页面；已删除的分类或标签会回到全部网站。</n-text>
                </div>
                <div class="setting-control">
                  <div class="switch-row">
                    <n-switch v-model:value="restoreLastView" aria-labelledby="restore-last-view-label" />
                    <span id="restore-last-view-label" @click="toggleRestoreLastView">恢复上次浏览位置</span>
                  </div>
                </div>
              </div>
            </div>
            <div class="settings-group">
              <n-text class="group-title" depth="1">动效</n-text>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">界面动效</n-text>
                  <n-text class="group-hint" depth="3">默认跟随系统「减少动效」；关闭后进度与状态变化仍然可见，但不做装饰动画。</n-text>
                </div>
                <div class="setting-control">
                  <n-select
                    :value="store.settings.motion ?? 'system'"
                    :options="MOTION_OPTIONS"
                    data-testid="motion-setting"
                    @update:value="v => store.updateSettings({ motion: v as 'system' | 'light' | 'off' })"
                  />
                </div>
              </div>
            </div>
            <div class="settings-group">
              <n-text class="group-title" depth="1">更新</n-text>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">自动检查更新</n-text>
                  <n-text class="group-hint" depth="3">启动后检查新版本，发现更新时提示到「关于」页处理。</n-text>
                </div>
                <div class="setting-control">
                  <div class="switch-row">
                    <n-switch v-model:value="autoCheckUpdate" aria-labelledby="auto-update-label" />
                    <span id="auto-update-label" @click="toggleAutoCheck">启动时自动检查更新</span>
                  </div>
                </div>
              </div>
            </div>
            <div class="settings-group">
              <n-text class="group-title" depth="1">关闭主窗</n-text>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">关闭行为</n-text>
                  <n-text class="group-hint" depth="3">尚无托盘时不隐藏窗口；关闭按钮、Alt+F4 和原生关闭共用此行为。</n-text>
                </div>
                <div class="setting-control">
                  <n-select
                    :value="store.settings.closeAction ?? 'exit'"
                    :options="[{ label: '退出应用', value: 'exit' }, { label: '每次询问', value: 'ask' }, ...(trayAvailable ? [{ label: '最小化到托盘', value: 'minimize' }] : [])]"
                    data-testid="settings-close-action"
                    @update:value="setCloseAction"
                  />
                </div>
              </div>
            </div>
            <div class="settings-group">
              <n-text class="group-title" depth="1">启动与托盘</n-text>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">开机启动</n-text>
                  <n-text class="group-hint" depth="3">登录系统后自动启动；默认关闭。</n-text>
                </div>
                <div class="setting-control">
                  <div class="switch-row">
                    <n-switch :value="autoStart" data-testid="settings-autostart" @update:value="setAutoStart" />
                    <span @click="setAutoStart(!autoStart)">开机启动</span>
                  </div>
                </div>
              </div>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">启动隐藏</n-text>
                  <n-text class="group-hint" depth="3">仅在托盘可用且已启用时隐藏启动；否则仍显示主窗。</n-text>
                </div>
                <div class="setting-control">
                  <div class="switch-row">
                    <n-switch :value="store.settings.startHidden === true" :disabled="!trayAvailable || !trayEnabled" data-testid="settings-start-hidden" @update:value="v => store.updateSettings({ startHidden: v })" />
                    <span @click="store.updateSettings({ startHidden: store.settings.startHidden !== true })">启动隐藏</span>
                  </div>
                </div>
              </div>
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1">托盘常驻</n-text>
                  <n-text class="group-hint" depth="3">显示系统托盘图标；无可用托盘时自动回退，不隐藏最后入口。</n-text>
                </div>
                <div class="setting-control">
                  <div class="switch-row">
                    <n-switch :value="trayEnabled" :disabled="!trayAvailable" data-testid="settings-tray-enabled" @update:value="v => trayEnabled = v" />
                    <span @click="trayAvailable && (trayEnabled = !trayEnabled)">托盘常驻</span>
                    <n-text v-if="!trayAvailable" class="group-hint" depth="3">当前环境无可用托盘</n-text>
                  </div>
                </div>
              </div>
            </div>
            <div class="section-reset-row">
              <n-button size="small" quaternary data-testid="btn-reset-general" @click="resetSection">恢复本页默认值</n-button>
            </div>
          </n-space>
        </div>

      <!-- 外观 -->
        <div v-if="section === 'theme'" class="appearance-pane settings-pane" data-testid="appearance-pane">
          <section class="settings-group">
            <div class="setting-row">
              <div class="appearance-head setting-copy">
                <span class="group-title">显示模式</span>
                <span class="group-hint">浅色、深色或跟随系统；系统切换时实时预览。</span>
              </div>
              <div class="setting-control">
                <div class="mode-switch" role="radiogroup" aria-label="显示模式">
                  <button
                    v-for="m in themeModeOptions"
                    :key="m.value"
                    type="button"
                    class="mode-btn"
                    :class="{ active: appearance.theme === m.value }"
                    role="radio"
                    :aria-checked="appearance.theme === m.value"
                    :data-testid="'appearance-mode-' + m.value"
                    @click="previewThemeMode(m.value)"
                  >
                    <component :is="m.icon" :size="15" />{{ m.label }}
                  </button>
                </div>
              </div>
            </div>
          </section>
          <section class="settings-group">
            <div class="setting-row">
              <div class="appearance-head setting-copy">
                <span class="group-title">主题</span>
                <span class="group-hint">点选卡片实时预览整窗，点击「应用外观」后保存。</span>
              </div>
              <div class="setting-control">
                <div class="theme-grid" role="radiogroup" aria-label="主题">
                  <button
                    v-for="p in PALETTES"
                    :key="p.id"
                    type="button"
                    class="theme-card"
                    :class="{ active: activePalette.id === p.id }"
                    :style="cardVars(p)"
                    role="radio"
                    :aria-checked="activePalette.id === p.id"
                    :aria-label="p.name"
                    :data-testid="'theme-card-' + p.id"
                    @click="previewPalette(p.id)"
                  >
                    <span class="sketch theme-sketch" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                    <span class="theme-card-body">
                      <b class="theme-card-name">{{ p.name }}</b>
                      <span class="theme-swatches" aria-hidden="true">
                        <i v-for="(color, i) in swatchesFor(p)" :key="i" :style="{ background: color }"></i>
                      </span>
                    </span>
                    <CircleCheck v-if="activePalette.id === p.id" class="theme-check" :size="15" aria-hidden="true" />
                  </button>
                </div>
                <p class="group-hint theme-caption" data-testid="theme-caption">{{ activePalette.caption }}</p>
              </div>
            </div>
          </section>

        </div>

      <!-- 显示 -->
      <div v-if="section === 'display'" class="settings-pane" data-testid="display-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">界面缩放</n-text>
                <n-text class="group-hint" depth="3">整体放大或缩小界面文字与控件，步进 10%。</n-text>
              </div>
              <div class="setting-control">
                <div class="slider-row" @keyup="commitSlider('zoom')">
                  <n-text class="slider-bound" depth="3">80%</n-text>
                  <n-slider
                    :value="sliderValue('zoom', store.settings.zoom)"
                    :min="80" :max="200" :step="10"
                    @update:value="v => previewSlider('zoom', v)"
                    @dragend="commitSlider('zoom')"
                  />
                  <n-text class="slider-value">{{ sliderValue('zoom', store.settings.zoom) }}%</n-text>
                </div>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">站点图标</n-text>
                <n-text class="group-hint" depth="3">关闭后仍可点链接输入框旁的「获取图标」手动抓取。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.autoFetchFavicon" aria-labelledby="auto-favicon-label" @update:value="toggleAutoFetchFavicon" />
                  <span id="auto-favicon-label" @click="toggleAutoFetchFavicon">自动抓取图标</span>
                </div>
              </div>
            </div>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-display" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 列表与显示 -->
      <div v-if="section === 'list'" class="settings-pane" data-testid="list-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">列表显示</n-text>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">站点图标</n-text>
                <n-text class="group-hint" depth="3">在名称左侧显示 favicon；关闭后仍保留名称占位。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.showSiteIcons !== false" data-testid="settings-show-icons" @update:value="v => setListPreference('showSiteIcons', v)" />
                  <span @click="setListPreference('showSiteIcons', store.settings.showSiteIcons === false)">显示图标</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">网址简化</n-text>
                <n-text class="group-hint" depth="3">列表中隐藏协议、www 和过长路径；悬停仍显示完整地址。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.simplifyUrl !== false" data-testid="settings-simplify-url" @update:value="v => setListPreference('simplifyUrl', v)" />
                  <span @click="setListPreference('simplifyUrl', store.settings.simplifyUrl === false)">简化网址</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">星标列与优先</n-text>
                <n-text class="group-hint" depth="3">显示星标按钮，并在默认排序中把星标站点排在前面。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.showStarColumn !== false" data-testid="settings-show-star" @update:value="v => setListPreference('showStarColumn', v)" />
                  <span @click="setListPreference('showStarColumn', store.settings.showStarColumn === false)">星标列</span>
                  <n-switch :value="store.settings.starFirst !== false" data-testid="settings-star-first" @update:value="v => setListPreference('starFirst', v)" />
                  <span @click="setListPreference('starFirst', store.settings.starFirst === false)">优先</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">分类计数</n-text>
                <n-text class="group-hint" depth="3">在侧栏分类树右侧显示站点数量；关闭后不显示数字。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.showCategoryCounts !== false" data-testid="settings-category-counts" @update:value="v => setListPreference('showCategoryCounts', v)" />
                  <span @click="setListPreference('showCategoryCounts', store.settings.showCategoryCounts === false)">显示计数</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">隐藏零计数</n-text>
                <n-text class="group-hint" depth="3">分类没有站点时不显示 0；关闭后显示 0。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.hideZeroCounts !== false" data-testid="settings-hide-zero" @update:value="v => setListPreference('hideZeroCounts', v)" />
                  <span @click="setListPreference('hideZeroCounts', store.settings.hideZeroCounts === false)">隐藏零值</span>
                </div>
              </div>
            </div>
          </div>
          <div class="settings-group" data-testid="settings-layout">
            <n-text class="group-title" depth="1">表格布局</n-text>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">行高</n-text>
                <n-text class="group-hint" depth="3">紧凑 32px、标准 40px、舒适 56px；与表头快捷菜单共享同一设置。</n-text>
              </div>
              <div class="setting-control">
                <n-select size="small" style="width:170px" data-testid="settings-density" :value="tableLayout.height" :options="densityOptions" @update:value="v => tableLayout.height = v" />
              </div>
            </div>
            <div class="setting-copy">
              <n-text class="group-title" depth="1">显示列</n-text>
              <n-text class="group-hint" depth="3">名称列始终保留；列宽可直接拖动表头调整。</n-text>
            </div>
          </div>
          <div class="columns-grid">
            <n-checkbox
              v-for="col in TABLE_COLUMNS"
              :key="col.key"
              :checked="!tableLayout.hidden.includes(col.key)"
              :disabled="col.key === 'name'"
              :data-testid="'settings-col-' + col.key"
              @update:checked="v => toggleColumn(col.key, v)"
            >{{ col.label }}</n-checkbox>
          </div>
          <div class="link-row">
            <n-button size="small" data-testid="btn-reset-layout" @click="resetLayout">恢复表格布局</n-button>
            <n-button size="small" quaternary data-testid="btn-reset-sidebar" @click="resetSidebar">恢复侧栏宽度</n-button>
            <n-button size="small" quaternary data-testid="btn-reset-sort" @click="resetSort">恢复排序</n-button>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-list" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 收藏与行为 -->
      <div v-if="section === 'favorites'" class="settings-pane" data-testid="favorites-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">添加与识别</n-text>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">自动获取标题</n-text>
                <n-text class="group-hint" depth="3">添加网站时自动请求目标页面标题；失败时保留域名，不覆盖手输名称。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.autoTitle !== false" data-testid="settings-auto-title" @update:value="v => setFavoritePreference('autoTitle', v)" />
                  <span @click="setFavoritePreference('autoTitle', store.settings.autoTitle === false)">自动标题</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">自动获取图标</n-text>
                <n-text class="group-hint" depth="3">添加网站时自动抓取 favicon；关闭后仍可手动获取。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.autoFetchFavicon !== false" data-testid="settings-auto-icon" @update:value="v => store.updateSettings({ autoFetchFavicon: v })" />
                  <span @click="toggleAutoFetchFavicon">自动图标</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">剪贴板提示</n-text>
                <n-text class="group-hint" depth="3">打开添加弹窗时读取剪贴板并提示使用；关闭后不再自动读取，仍可手动粘贴。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.clipboardPrompt !== false" data-testid="settings-clipboard-prompt" @update:value="v => setFavoritePreference('clipboardPrompt', v)" />
                  <span @click="setFavoritePreference('clipboardPrompt', store.settings.clipboardPrompt === false)">剪贴板提示</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">继承分类</n-text>
                <n-text class="group-hint" depth="3">从分类视图添加时默认选中当前分类；关闭后回到未分类。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.inheritCategory !== false" data-testid="settings-inherit-category" @update:value="v => setFavoritePreference('inheritCategory', v)" />
                  <span @click="setFavoritePreference('inheritCategory', store.settings.inheritCategory === false)">继承分类</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">重复提醒</n-text>
                <n-text class="group-hint" depth="3">添加已存在链接时显示已有记录；关闭后仍阻止重复，只显示简要提示。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.duplicateWarning !== false" data-testid="settings-duplicate-warning" @update:value="v => setFavoritePreference('duplicateWarning', v)" />
                  <span @click="setFavoritePreference('duplicateWarning', store.settings.duplicateWarning === false)">重复提醒</span>
                </div>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <n-text class="group-title" depth="1">本地记录与保护</n-text>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">访问记录</n-text>
                <n-text class="group-hint" depth="3">从归集打开网站时记录访问次数和时间，仅保存在本机数据文件。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.recordVisits !== false" data-testid="settings-record-visits" @update:value="v => store.updateSettings({ recordVisits: v })" />
                  <span @click="store.updateSettings({ recordVisits: store.settings.recordVisits === false })">记录访问</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">最近搜索</n-text>
                <n-text class="group-hint" depth="3">在搜索框聚焦时显示最近搜索词，仅保存在本机浏览器存储。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.recentSearch !== false" data-testid="settings-recent-search" @update:value="v => setFavoritePreference('recentSearch', v)" />
                  <span @click="setFavoritePreference('recentSearch', store.settings.recentSearch === false)">最近搜索</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">单删撤销</n-text>
                <n-text class="group-hint" depth="3">单个删除后允许 Ctrl+Z 撤销；批量删除始终保留撤销。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.singleDeleteUndo !== false" data-testid="settings-single-delete-undo" @update:value="v => setFavoritePreference('singleDeleteUndo', v)" />
                  <span @click="setFavoritePreference('singleDeleteUndo', store.settings.singleDeleteUndo === false)">单删撤销</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">批量确认</n-text>
                <n-text class="group-hint" depth="3">批量星标前确认；删除等破坏性操作始终确认，不受此开关影响。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch :value="store.settings.batchConfirm !== false" data-testid="settings-batch-confirm" @update:value="v => setFavoritePreference('batchConfirm', v)" />
                  <span @click="setFavoritePreference('batchConfirm', store.settings.batchConfirm === false)">批量确认</span>
                </div>
              </div>
            </div>
            <n-text class="group-hint" depth="3">访问记录和最近搜索只保存在本机，可随时清除。标题、图标和链接检测会联网访问目标站点；删除确认、备份与强制保护不可绕过。</n-text>
            <div class="link-row">
              <n-button size="small" @click="clearVisits">清除访问记录</n-button>
              <n-button size="small" @click="clearSearchHistory">清除最近搜索</n-button>
            </div>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-favorites" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 检查 -->
      <div v-if="section === 'check'" class="settings-pane" data-testid="check-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">自动检查</n-text>
                <n-text class="group-hint" depth="3">应用运行时按间隔自动检测全部站点。0 分钟关闭。连续两轮无法连接才标为失效。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch v-model:value="autoCheck" aria-labelledby="auto-check-label" />
                  <span id="auto-check-label" @click="toggleAutoCheckSites">启用自动检查</span>
                </div>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1" id="settings-interval-label">检查频率</n-text>
              </div>
              <div class="setting-control">
                <div class="slider-row" @keyup="commitSlider('checkInterval')">
                  <n-text class="slider-bound" depth="3">0</n-text>
                  <n-slider
                    :value="Math.min(120, sliderValue('checkInterval', store.settings.checkInterval))"
                    @update:value="v => previewSlider('checkInterval', v)"
                    @dragend="commitSlider('checkInterval')"
                    :min="0" :max="120" :step="5" aria-labelledby="settings-interval-label"
                  />
                  <n-text class="slider-value">{{ sliderValue('checkInterval', store.settings.checkInterval) }} 分钟</n-text>
                </div>
                <n-select :value="store.settings.checkInterval" :options="[0, 15, 30, 60, 1440, 10080, 43200].map((v,i) => ({ value:v,label:['关闭','每 15 分钟','每 30 分钟','每小时','每天','每周','每 30 天'][i] }))" @update:value="setCheckInterval" />
              </div>
            </div>
          </div>
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">检测范围过滤</n-text>
                <n-text class="group-hint" depth="3">仅检测未检查或超过 30 天的站点（所选除外）</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row"><n-switch :value="!!store.settings.staleOnly" @update:value="v => store.updateSettings({ staleOnly:v })" /></div>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1" id="settings-check-scope-label">默认范围</n-text>
              </div>
              <div class="setting-control">
                <n-select
                  :value="store.settings.checkScope"
                  :options="checkScopeOptions"
                  aria-labelledby="settings-check-scope-label"
                  @update:value="setCheckScope"
                />
              </div>
            </div>
          </div>
          <details class="advanced-settings" data-testid="check-advanced">
            <summary>高级设置</summary>
            <div class="settings-group">
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1" id="settings-retry-label">重试次数</n-text>
                  <n-text class="group-hint" depth="3">检测失败后的额外重试次数。</n-text>
                </div>
                <div class="setting-control">
                  <div class="slider-row" @keyup="commitSlider('retryCount')">
                    <n-text class="slider-bound" depth="3">0</n-text>
                    <n-slider
                      :value="sliderValue('retryCount', store.settings.retryCount)"
                      @update:value="v => previewSlider('retryCount', v)"
                      @dragend="commitSlider('retryCount')"
                      :min="0" :max="5" :step="1" aria-labelledby="settings-retry-label"
                    />
                    <n-text class="slider-value">{{ sliderValue('retryCount', store.settings.retryCount) }} 次</n-text>
                  </div>
                </div>
              </div>
            </div>
            <div class="settings-group">
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1" id="settings-concurrency-label">并发上限</n-text>
                  <n-text class="group-hint" depth="3">同时检测的站点数，限制可减轻目标站点压力。</n-text>
                </div>
                <div class="setting-control">
                  <div class="slider-row" @keyup="commitSlider('concurrency')">
                    <n-text class="slider-bound" depth="3">1</n-text>
                    <n-slider
                      :value="sliderValue('concurrency', store.settings.concurrency)"
                      @update:value="v => previewSlider('concurrency', v)"
                      @dragend="commitSlider('concurrency')"
                      :min="1" :max="10" :step="1" aria-labelledby="settings-concurrency-label"
                    />
                    <n-text class="slider-value">{{ sliderValue('concurrency', store.settings.concurrency) }} 路</n-text>
                  </div>
                </div>
              </div>
            </div>
            <div class="settings-group">
              <div class="setting-row">
                <div class="setting-copy">
                  <n-text class="group-title" depth="1" id="settings-history-limit-label">历史上限</n-text>
                  <n-text class="group-hint" depth="3">每个站点保留的最近检测轮数，默认 5 轮。</n-text>
                </div>
                <div class="setting-control">
                  <div class="slider-row" @keyup="commitSlider('checkHistoryLimit')">
                    <n-text class="slider-bound" depth="3">1</n-text>
                    <n-slider
                      :value="sliderValue('checkHistoryLimit', store.settings.checkHistoryLimit ?? 5)"
                      @update:value="v => previewSlider('checkHistoryLimit', v)"
                      @dragend="commitSlider('checkHistoryLimit')"
                      :min="1" :max="20" :step="1" aria-labelledby="settings-history-limit-label"
                    />
                    <n-text class="slider-value">{{ sliderValue('checkHistoryLimit', store.settings.checkHistoryLimit ?? 5) }} 轮</n-text>
                  </div>
                </div>
              </div>
            </div>
            <div class="settings-group">
              <n-text class="group-title" depth="1">判定规则</n-text>
              <n-text class="group-hint" depth="3">连接失败需连续两轮、间隔至少 30 分钟且 WebView 复核失败才判失效；401/403/407/429 记访问受限，404/5xx 记页面异常。受限和页面异常不会自动清理。</n-text>
            </div>
          </details>
          <div class="settings-group">
            <n-text class="group-title" depth="1">忽略名单</n-text>
            <n-text class="group-hint" depth="3">忽略的站点跳过自动和全部检测，仍可主动单条复检。当前 {{ ignoredSites.length }} 个。</n-text>
            <div v-if="ignoredSites.length" class="ignored-list" data-testid="ignored-list">
              <div v-for="s in ignoredSites" :key="s.id" class="ignored-row">
                <span class="ignored-name" :title="s.name">{{ s.name }}</span>
                <span class="ignored-url" :title="s.url">{{ s.url }}</span>
                <n-button size="tiny" quaternary @click="unignoreSite(s.id)">取消忽略</n-button>
              </div>
            </div>
            <n-text v-else class="group-hint" depth="3">暂无忽略站点。可在「管理 → 链接健康」中忽略。</n-text>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-check" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 数据存储 -->
      <div v-if="section === 'storage'" class="settings-pane" data-testid="storage-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">数据文件</n-text>
            <div class="path-row">
              <n-input :value="filePath" readonly data-testid="data-dir-path" />
              <n-button size="small" data-testid="data-dir-open" @click="openDir">打开</n-button>
              <n-button size="small" data-testid="data-dir-copy" @click="copyDataPath">复制路径</n-button>
              <n-button size="small" data-testid="data-dir-change" :disabled="dataDirBusy" @click="chooseCustomDir">更改</n-button>
              <n-button size="small" quaternary data-testid="data-dir-default" :disabled="dataDirBusy" @click="resetDataDir">恢复默认</n-button>
            </div>
            <n-text class="mode-line" depth="2" data-testid="data-dir-mode-label">当前模式：{{ modeLabel(store.location.mode) }}</n-text>
            <n-text class="mode-line" depth="3" data-testid="data-usage">
              占用：收藏库 {{ formatSize(usage?.dataBytes ?? 0) }}（{{ usage?.dataFiles ?? 0 }} 个文件）
              · 备份 {{ formatSize(usage?.backupBytes ?? 0) }}（{{ usage?.backupFiles ?? 0 }} 份）
              · 合计 {{ formatSize(usage?.totalBytes ?? 0) }}
            </n-text>
            <div class="mode-row">
              <n-radio-group
                :value="store.location.mode"
                data-testid="data-dir-mode"
                @update:value="v => void onModeChange(v as 'standard' | 'portable' | 'custom')"
              >
                <n-radio-button value="standard">标准目录</n-radio-button>
                <n-radio-button value="portable">便携目录</n-radio-button>
                <n-radio-button value="custom">自定义</n-radio-button>
              </n-radio-group>
              <n-button size="small" data-testid="data-dir-pick" :disabled="dataDirBusy" @click="chooseCustomDir">选择文件夹</n-button>
              <n-button size="small" data-testid="data-dir-reconnect" :disabled="dataDirBusy" @click="reconnectDataDir">重连检测</n-button>
              <n-button size="small" quaternary data-testid="migration-open" @click="migrationOpen = true">迁移数据位置…</n-button>
              <n-button size="small" quaternary data-testid="migration-export" :disabled="exportBusy" @click="exportMigrationPackage">导出迁移包…</n-button>
            </div>
            <div class="export-options">
              <label><input v-model="exportIcons" type="checkbox" data-testid="export-icons" /> 包含图标</label>
              <label><input v-model="exportBackups" type="checkbox" data-testid="export-backups" /> 包含历史备份</label>
            </div>
            <n-text v-if="exportMsg" class="group-hint" depth="3" data-testid="export-message">{{ exportMsg }}</n-text>
            <div class="mode-row">
              <n-button size="small" quaternary data-testid="migration-import" :disabled="packageBusy" @click="importMigrationPackage">导入迁移包…</n-button>
              <n-button v-if="packagePreview" size="small" type="primary" data-testid="migration-apply" :disabled="packageBusy" @click="applyMigrationPackage">应用迁移包</n-button>
            </div>
            <n-text v-if="packagePreview" class="group-hint" depth="3" data-testid="migration-package-preview">
              迁移包 v{{ packagePreview.appVersion }} / 数据版本 {{ packagePreview.dataVersion }}：{{ packagePreview.siteCount }} 条收藏、{{ packagePreview.categoryCount }} 个分类、{{ packagePreview.tagCount }} 个标签、{{ packagePreview.backupCount }} 份备份
            </n-text>
            <MigrationModal v-if="migrationOpen" @close="migrationOpen = false" />
            <n-alert v-if="store.location.status !== 'ok'" type="error" :bordered="false" data-testid="data-dir-alert">
              {{ store.location.message }}
            </n-alert>
            <div v-if="store.location.candidates.some(c => c.hasLibrary)" class="candidate-list">
              <n-text class="group-hint" depth="3">发现的历史收藏库：</n-text>
              <div v-for="c in store.location.candidates" :key="c.path" class="candidate-row">
                <code :title="c.path">{{ c.path }}</code>
                <span class="candidate-meta">
                  {{ c.hasLibrary ? `${c.siteCount} 条 · ${formatTime(c.modifiedMs)}` : '无收藏库' }}
                </span>
                <n-button v-if="c.hasLibrary" size="tiny" quaternary :disabled="dataDirBusy" @click="useCandidate(c.path)">使用此目录</n-button>
              </div>
            </div>
          </div>
          <n-text class="group-hint" depth="3">数据固定存储在所选数据目录的 <code>websites.json</code>。新安装默认使用系统用户目录；便携模式使用软件旁 <code>./data/</code>；自定义模式使用你选择的独立文件夹。</n-text>
          <n-alert v-if="store.location.isFallback" type="warning" :bordered="false">
            便携目录不可写，当前正使用系统目录。
          </n-alert>
          <n-text v-if="msg" class="group-hint" depth="3">{{ msg }}</n-text>
          <div class="settings-group">
            <n-text class="group-title" depth="1">本地备份</n-text>
            <n-text class="group-hint" depth="3" data-testid="backup-dir-line">
              备份目录：<code>{{ usage?.backupDir || filePath }}</code>
              <template v-if="usage?.backupIsCustom">（自定义，独立于活动数据目录）</template>
            </n-text>
            <div class="backup-dir-actions">
              <n-button size="small" data-testid="backup-dir-pick" :disabled="backupDirBusy" @click="chooseBackupDir">更改备份目录</n-button>
              <n-button size="small" quaternary data-testid="backup-dir-open" @click="openBackupDir">打开备份目录</n-button>
              <n-button size="small" quaternary data-testid="backup-dir-default" :disabled="backupDirBusy" @click="resetBackupDir">恢复默认</n-button>
            </div>
            <n-text class="group-hint" depth="3">
              备份保存在生效备份目录，仅保留最近 {{ MAX_LOCAL_BACKUPS }} 份，超出自动删除最旧的一份。
              可把备份目录设到网盘或移动盘；活动收藏库本身不建议直接放在同步目录，避免与云同步冲突。
            </n-text>
            <n-text>每天/每周/每月首次有效修改已有收藏库前备份（本地自然周期），内容无变化不重复创建。</n-text>
            <div class="frequency-row">
              <n-text depth="3">备份频率</n-text>
              <n-select
                :value="store.settings.backupFrequency ?? 'daily'"
                :options="BACKUP_FREQUENCY_OPTIONS"
                data-testid="backup-frequency"
                @update:value="v => store.updateSettings({ backupFrequency: v as 'daily' | 'weekly' | 'monthly' })"
              />
            </div>
            <n-text depth="3">保留 2 至 100 份自动备份，手动、操作前与锁定备份不计入。</n-text>
            <div class="slider-row" @keyup="commitSlider('backupLimit')">
              <n-slider
                :value="sliderValue('backupLimit', MAX_LOCAL_BACKUPS)"
                :min="2" :max="100"
                @update:value="v => previewSlider('backupLimit', v)"
                @dragend="commitSlider('backupLimit')"
              />
              <n-text class="slider-value">{{ sliderValue('backupLimit', MAX_LOCAL_BACKUPS) }} 份</n-text>
            </div>
            <div class="switch-row">
              <n-button size="small" @click="clearVisits">清除访问记录</n-button>
            </div>
            <div class="backup-actions">
              <n-button size="small" type="primary" :loading="backupBusy" data-testid="btn-create-backup" @click="makeBackup">立即备份</n-button>
              <n-button size="small" data-testid="btn-backup-manager" @click="backupManagerOpen = true">管理备份…</n-button>
              <n-button
                size="small"
                type="primary"
                :disabled="!backups.length || restoreBusy"
                :loading="!!backups.length && restoringPath === backups[0].path"
                data-testid="btn-restore-latest-backup"
                @click="askRestore(backups[0])"
              >恢复最近备份</n-button>
              <n-text v-if="backupMsg" class="group-hint" depth="3">{{ backupMsg }}</n-text>
            </div>
            <div v-if="backups.length" class="backup-list" data-testid="backup-list">
              <div v-for="b in backups" :key="b.path" class="backup-row" data-testid="backup-row">
                <div class="backup-meta">
                  <span class="backup-name" :title="b.fileName">{{ b.fileName }}</span>
                  <span class="backup-sub">
                    {{ backupKindLabel(b.kind) }} · {{ formatBackupTime(b.createdAt) }} · {{ formatSize(b.size) }}
                    <template v-if="b.locked"> · 已锁定</template>
                  </span>
                </div>
                <n-button
                  size="tiny"
                  quaternary
                  data-testid="backup-lock"
                  :disabled="restoreBusy"
                  @click="toggleBackupLock(b)"
                >{{ b.locked ? '解锁' : '锁定' }}</n-button>
                <n-button
                  size="tiny"
                  quaternary
                  type="error"
                  data-testid="backup-delete"
                  :disabled="restoreBusy || backupBusy"
                  @click="removeBackup(b)"
                >删除</n-button>
                <n-button
                  size="tiny"
                  quaternary
                  class="backup-restore"
                  :aria-label="`恢复备份 ${b.fileName}`"
                  :disabled="restoreBusy"
                  :loading="restoringPath === b.path"
                  @click="askRestore(b)"
                >恢复</n-button>
              </div>
            </div>
            <n-text v-else class="group-hint" depth="3">暂无备份。点击「立即备份」创建第一份；恢复前也会自动为当前数据留一份快照。</n-text>
            <BackupManagerModal v-if="backupManagerOpen" @close="backupManagerOpen = false" />
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-storage" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 快捷键 -->
      <div v-if="section === 'maintenance'" class="settings-pane" data-testid="maintenance-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">完整性检查</n-text>
            <n-text class="group-hint" depth="3">
              检查重复 ID、悬空分类、层级、无效网址、图标、标签关系、JSON 与备份问题。
              检查只读；修复前会先为当前收藏库留一份快照。
            </n-text>
            <MaintenancePanel />
          </div>
          <div class="settings-group">
            <n-text class="group-title" depth="1">历史与缓存</n-text>
            <n-text class="group-hint" depth="3">
              清理无关联图标缓存、清除检测历史、搜索历史与访问记录。已有备份仍可能包含这些历史。
            </n-text>
            <div class="backup-actions">
              <n-button size="small" @click="clearVisits">清除访问记录</n-button>
              <n-button size="small" @click="clearSearchHistory">清除搜索历史</n-button>
            </div>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-maintenance" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <div v-if="section === 'shortcuts'" class="settings-pane" data-testid="shortcuts-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">应用内快捷键</n-text>
            <n-text class="group-hint" depth="3">以下按键为只读说明，已接到真实行为；输入框内保留原生编辑，输入法组合期间不触发。</n-text>
            <div class="shortcut-groups">
              <div class="shortcut-group">
                <b>全局</b>
                <div class="shortcut-row"><span>单个添加</span><kbd>Ctrl+N</kbd></div>
                <div class="shortcut-row"><span>批量添加</span><kbd>Ctrl+Shift+N</kbd></div>
                <div class="shortcut-row"><span>当前搜索</span><kbd>Ctrl+F</kbd></div>
                <div class="shortcut-row"><span>命令面板</span><kbd>Ctrl+K</kbd></div>
                <div class="shortcut-row"><span>侧栏</span><kbd>Ctrl+B</kbd></div>
                <div class="shortcut-row"><span>设置</span><kbd>Ctrl+,</kbd></div>
              </div>
              <div class="shortcut-group">
                <b>列表</b>
                <div class="shortcut-row"><span>打开</span><kbd>Enter</kbd></div>
                <div class="shortcut-row"><span>编辑</span><kbd>F2</kbd></div>
                <div class="shortcut-row"><span>复制网址</span><kbd>Ctrl+C</kbd></div>
                <div class="shortcut-row"><span>全选可见</span><kbd>Ctrl+A</kbd></div>
                <div class="shortcut-row"><span>删除</span><kbd>Delete</kbd></div>
                <div class="shortcut-row"><span>撤销</span><kbd>Ctrl+Z</kbd></div>
              </div>
              <div class="shortcut-group">
                <b>弹窗</b>
                <div class="shortcut-row"><span>保存</span><kbd>Ctrl+Enter</kbd></div>
                <div class="shortcut-row"><span>逐层关闭</span><kbd>Esc</kbd></div>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <n-text class="group-title" depth="1">全局快速收藏</n-text>
            <n-text class="group-hint" depth="3">仅此快捷键支持自定义和冲突检测；桌面功能启用后生效，当前保存偏好。</n-text>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">启用全局快速收藏</n-text>
                <n-text class="group-hint" depth="3">从桌面直接打开快速收藏；默认关闭。</n-text>
              </div>
              <div class="setting-control">
                <div class="switch-row">
                  <n-switch v-model:value="quickAddEnabled" data-testid="settings-quick-add-enabled" />
                  <span>启用</span>
                </div>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <n-text class="group-title" depth="1">快捷键</n-text>
                <n-text class="group-hint" depth="3">建议使用 Ctrl+Alt+N；需包含 Ctrl 或 Alt，不能与应用内快捷键冲突。</n-text>
              </div>
              <div class="setting-control">
                <n-input
                  v-model:value="quickAddDraft"
                  data-testid="settings-quick-add-shortcut"
                  placeholder="Ctrl+Alt+N"
                  @blur="commitQuickAddShortcut"
                  @keyup.enter="commitQuickAddShortcut"
                />
                <n-text v-if="quickAddError" type="error" class="group-hint" data-testid="quick-add-error">{{ quickAddError }}</n-text>
                <n-text v-else class="group-hint" depth="3">当前：{{ store.settings.quickAddShortcut ?? 'Ctrl+Alt+N' }}</n-text>
                <n-text v-if="globalShortcutRegistered" class="group-hint" depth="3" data-testid="global-shortcut-registered">全局快捷键已注册</n-text>
                <n-text v-else-if="store.settings.quickAddEnabled" type="warning" class="group-hint" data-testid="global-shortcut-error">全局快捷键未注册，请检查冲突后重试</n-text>
              </div>
            </div>
          </div>
          <div class="section-reset-row">
            <n-button size="small" quaternary data-testid="btn-reset-shortcuts" @click="resetSection">恢复本页默认值</n-button>
          </div>
        </n-space>
      </div>

      <!-- 关于 -->
      <div v-if="section === 'about'" class="settings-pane" data-testid="about-pane">
        <n-space vertical :size="16">
          <div class="settings-group">
            <n-text class="group-title" depth="1">应用信息</n-text>
            <div class="app-head">
              <img class="app-icon" :src="appIcon" alt="" width="40" height="40" />
              <div>
                <span class="app-name">{{ APP_NAME }}</span> <span class="app-version">v{{ appVersion }}</span>
                <n-text class="group-hint" depth="3">本地优先的网站收藏与可用性检测桌面应用</n-text>
              </div>
            </div>
            <div class="link-row">
              <n-button size="small" quaternary @click="openExternal(REPO_URL)">项目主页</n-button>
              <n-button size="small" quaternary @click="openExternal(ISSUES_URL)">问题反馈</n-button>
              <n-button size="small" quaternary @click="openExternal(RELEASES_URL)">发布页</n-button>
            </div>
            <n-text class="group-hint" depth="3">MIT License · Copyright (c) 2026 fan-root</n-text>
          </div>
          <div class="settings-group">
            <n-text class="group-title" depth="1">更新</n-text>
            <n-button type="primary" :disabled="updateState === 'checking' || updateState === 'downloading'" @click="checkNow">检查更新</n-button>
            <n-text v-if="updateState === 'idle'" class="group-hint" depth="3">尚未检查更新。</n-text>
            <n-text v-else-if="updateState === 'checking'" class="group-hint" depth="3">检查中…</n-text>
            <n-text v-else-if="updateState === 'none'" class="group-hint" depth="3">{{ updateMsg }}</n-text>
            <template v-else-if="updateState === 'available' && updateInfo">
              <n-text>发现新版本 v{{ updateInfo.version }}</n-text>
              <n-text class="group-hint pre-wrap" depth="3">{{ updateInfo.body }}</n-text>
              <n-button type="primary" @click="installNow">下载并安装</n-button>
            </template>
            <template v-else-if="updateState === 'downloading'">
              <template v-if="downloadKnown">
                <n-text class="group-hint" depth="3">下载中 {{ downloadPct }}%</n-text>
                <n-progress type="line" :percentage="downloadPct" :show-indicator="false" />
              </template>
              <n-text v-else class="group-hint" depth="3">下载中…</n-text>
            </template>
            <template v-else-if="updateState === 'ready'">
              <n-text>已下载完成，重启后生效。</n-text>
              <n-button type="primary" @click="doRelaunch">立即重启</n-button>
            </template>
            <n-text v-else-if="updateState === 'error'" class="group-hint" depth="3">{{ updateMsg }}</n-text>
          </div>
          <div class="settings-group">
            <n-text class="group-title" depth="1">更新日志</n-text>
            <n-text v-if="updateInfo?.body" class="group-hint pre-wrap" depth="3">{{ updateInfo.body }}</n-text>
            <n-text v-else class="group-hint" depth="3">检查更新后显示版本说明；当前没有可展示的更新日志。</n-text>
          </div>
          <details class="settings-group diagnostics" data-testid="diagnostics">
            <summary>诊断信息</summary>
            <n-text class="diag-label" depth="3">User Agent</n-text>
            <n-text class="group-hint diag-value" depth="3">{{ userAgent }}</n-text>
            <div class="diag-actions">
              <n-button size="small" secondary @click="copyDiagnostics">复制诊断信息</n-button>
              <n-text v-if="copyHint" class="group-hint" depth="3">{{ copyHint }}</n-text>
            </div>
          </details>
        </n-space>
      </div>
      </div>
      <div v-if="section === 'theme'" class="appearance-actions settings-footer">
        <n-button size="small" quaternary data-testid="btn-reset-appearance" @click="resetAppearance">恢复默认外观</n-button>
        <span
          v-if="appearanceMessage"
          class="appearance-msg"
          :class="{ error: appearanceError }"
          role="status"
          data-testid="appearance-msg"
        >{{ appearanceMessage }}</span>
        <span class="appearance-spacer"></span>
        <n-button size="small" data-testid="btn-cancel-appearance" @click="closeModal">取消</n-button>
        <n-button
          size="small"
          type="primary"
          :loading="applyingAppearance"
          :disabled="!store.appearancePreview || applyingAppearance"
          data-testid="btn-apply-appearance"
          @click="applyAppearance"
        >应用外观</n-button>
      </div>
      <div v-else class="modal-footer settings-footer" data-testid="settings-footer">
        <n-button @click="closeModal">关闭</n-button>
      </div>
    </div>
  </n-modal>
</template>

<style scoped>
.settings-shell {
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  height: 100%;
  min-height: 0;
}
.settings-nav {
  grid-row: 1 / -1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border-right: 1px solid var(--border);
  overflow-y: auto;
  overflow-x: hidden;
  min-height: 0;
}
/* 局部覆盖全局 button 的 32px 高度，并禁止 flex 压缩导致文字裁切 */
.settings-nav-btn {
  justify-content: flex-start;
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 40px;
  min-height: 40px;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-2);
  text-align: left;
  padding: 0 12px;
  border-radius: var(--radius-control);
  cursor: pointer;
  white-space: nowrap;
}
.settings-nav-btn svg { flex: none; }
.settings-nav-btn:hover { background: var(--hover); color: var(--text); }
.settings-nav-btn.active {
  background: var(--hover);
  color: var(--primary);
  box-shadow: inset 2px 0 0 var(--primary);
}
.settings-nav-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
.settings-nav-name {
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
}
.settings-pane-head { margin-bottom: 16px; }
.settings-pane-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.7; color: var(--text); }
.settings-pane-desc { margin: 2px 0 0; font-size: 12px; line-height: 1.5; color: var(--text-2); }
.settings-content {
  container: settings-body / inline-size;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px 24px;
}
.settings-footer {
  grid-column: 2;
  padding: 12px 24px;
  border-top: 1px solid var(--border);
  background: var(--panel);
}
.settings-pane { width: 100%; }
.setting-row {
  display: grid;
  grid-template-columns: minmax(140px, 190px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  width: 100%;
}
.setting-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.setting-control { display: flex; flex-direction: column; gap: 8px; min-width: 0; width: 100%; }
.setting-control > .n-select { width: 100%; }
.settings-group {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--border);
}
.settings-group:last-child { border-bottom: none; padding-bottom: 0; }
.section-reset-row {
  display: flex;
  justify-content: flex-start;
  padding-top: 2px;
}
.advanced-settings { border-top: 1px solid var(--border); padding-top: 12px; }
.advanced-settings > summary { cursor: pointer; color: var(--text); font-weight: 600; margin-bottom: 10px; }
.ignored-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.ignored-row { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; }
.ignored-name { flex: none; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ignored-url { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.shortcut-groups { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.shortcut-group { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.shortcut-group b { color: var(--text); }
.shortcut-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--text-2); }
.shortcut-row kbd { flex: none; padding: 1px 5px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--hover); color: var(--text); font: 11px/1.5 var(--font-mono, monospace); }
.app-icon { width: 40px; height: 40px; border-radius: var(--radius-control); object-fit: contain; }
.diagnostics > summary { cursor: pointer; color: var(--text); font-weight: 600; margin-bottom: 8px; }
.settings-group > .n-input { width: 100%; }
.path-row { display: flex; gap: 8px; align-items: center; width: 100%; }
.path-row .n-input { flex: 1; min-width: 0; width: auto; }
.path-row .n-button { flex: none; }
.mode-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.export-options { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 12px; color: var(--text-2); }
.export-options label { display: flex; align-items: center; gap: 4px; }
.mode-line { display: block; }
.frequency-row { display: flex; align-items: center; gap: 10px; }
.frequency-row .n-select { width: 140px; }
.backup-dir-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.candidate-list { display: flex; flex-direction: column; gap: 4px; }
.candidate-row { display: flex; align-items: center; gap: 8px; font-size: 12px; min-width: 0; }
.candidate-row code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.candidate-meta { color: var(--text-2); white-space: nowrap; }
.backup-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.backup-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
  max-height: 220px;
  overflow-y: auto;
}
.backup-row { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-bottom: 1px solid var(--border); }
.backup-row:last-child { border-bottom: none; }
.backup-meta { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 2px; }
.backup-name {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.backup-sub { font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.backup-restore { flex: none; }
.group-title { font-size: 12px; font-weight: 600; }
.group-hint { display: block; }
.group-hint code {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 1px 4px;
  font-family: var(--mono);
}
.appearance-pane { display: flex; flex-direction: column; gap: 16px; }
.appearance-head { display: flex; flex-direction: column; gap: 3px; }
.appearance-head .group-hint { font-size: 12px; }
.settings-pane > .n-space { width: 100%; }
.mode-switch { display: flex; gap: 6px; background: var(--side); padding: 4px; border-radius: var(--radius-control); width: 100%; }
.mode-btn { flex: 1; height: 32px; border: none; background: transparent; color: var(--text-2); border-radius: calc(var(--radius-control) - 1px); padding: 0 8px; font-size: 13px; gap: 6px; }
.mode-btn:hover { background: var(--hover); color: var(--text); }
.mode-btn.active { background: var(--bg); color: var(--primary); font-weight: 600; box-shadow: 0 1px 4px rgba(23, 33, 40, .13); }
.mode-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; box-shadow: none; }
.theme-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%; }
.theme-card {
  position: relative; display: flex; align-items: center; justify-content: flex-start; gap: 12px;
  width: 100%; height: 78px; padding: 8px 11px; text-align: left; overflow: hidden;
  background: var(--card-bg); color: var(--card-fg); border: 1px solid var(--card-line);
  border-radius: calc(var(--radius-control) + 3px); box-shadow: 0 1px 3px rgba(19, 35, 49, .07);
  transition: border-color .15s var(--ease), box-shadow .15s var(--ease);
}
.theme-card:hover { background: var(--card-bg); border-color: var(--card-p); }
.theme-card.active { border-color: var(--primary); outline: 2px solid var(--primary); outline-offset: -2px; }
.theme-card:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; box-shadow: none; }
.theme-sketch {
  position: relative; width: 92px; height: 54px; flex: none; display: block; overflow: hidden;
  background: var(--card-bg); border: 1px solid var(--card-line); border-radius: var(--card-chip);
  box-shadow: 0 1px 3px rgba(19, 35, 49, .07);
}
.theme-sketch i { display: block; position: absolute; }
.theme-sketch i:nth-child(1) { top: 0; left: 0; right: 0; height: 11px; background: var(--card-side); border-bottom: 1px solid var(--card-line); }
.theme-sketch i:nth-child(1)::after { content: ''; position: absolute; right: 4px; top: 2px; width: 14px; height: 6px; border-radius: 2px; background: var(--card-p); }
.theme-sketch i:nth-child(2) { left: 0; top: 11px; bottom: 0; width: 30%; background: var(--card-rail); }
.theme-sketch i:nth-child(2)::before { content: ''; display: block; height: 7px; margin: 4px 3px; border-radius: 2px; background: var(--card-rail-active); }
.theme-sketch i:nth-child(2)::after { content: ''; display: block; height: 2px; margin: 6px; width: 13px; background: var(--card-rail-muted); box-shadow: 0 7px var(--card-rail-muted), 0 14px var(--card-rail-muted); }
.theme-sketch i:nth-child(3) { top: 18px; left: 36%; width: 28%; height: 3px; background: var(--card-mut); box-shadow: 0 9px var(--card-mut), 0 18px var(--card-mut), 0 27px var(--card-mut); }
.theme-sketch i:nth-child(4) { top: 17px; left: 77%; width: 16%; height: 5px; border-radius: var(--card-chip); background: var(--card-soft); box-shadow: 0 9px var(--card-soft), 0 18px var(--card-soft), 0 27px var(--card-soft); }
.theme-card-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.theme-card-name { display: block; font-size: 14px; font-weight: 600; line-height: 1.2; color: inherit; white-space: nowrap; }
.theme-swatches { display: flex; gap: 3px; }
.theme-swatches i { display: block; width: 15px; height: 10px; border-radius: 2px; box-shadow: inset 0 0 0 1px rgba(119, 136, 153, .15); }
.theme-check { position: absolute; top: 8px; right: 8px; color: var(--primary); }
.theme-caption { font-size: 12px; color: var(--text-2); }
.appearance-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 2px; }
.appearance-spacer { flex: 1; }
.appearance-msg { font-size: 12px; color: var(--status-ok); }
.appearance-msg.error { color: var(--danger-txt); }
.slider-row { display: flex; align-items: center; gap: 10px; width: 100%; }
.slider-row .n-slider { flex: 1; }
.slider-bound { flex: none; }
.slider-value { flex: none; min-width: 42px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums; }
.switch-row { display: flex; align-items: center; gap: 8px; }
.switch-row span { cursor: pointer; }
.pre-wrap { white-space: pre-wrap; }
/* 窄窗：说明置于控件上方；主题卡在极窄时改单列 */
@container settings-body (max-width: 620px) {
  .setting-row { grid-template-columns: minmax(0, 1fr); gap: 6px; }

}
@container settings-body (max-width: 436px) {
  .theme-grid { grid-template-columns: minmax(0, 1fr); }
}
.app-head { font-size: 16px; font-weight: 700; }
.app-version { color: var(--primary); margin-left: 6px; font-weight: 600; }
.link-row { display: flex; gap: 8px; flex-wrap: wrap; }
.columns-grid { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.diag-label { display: block; font-size: 12px; }
.diag-value { display: block; word-break: break-all; font-family: var(--mono); font-size: 12px; }
.diag-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
</style>
