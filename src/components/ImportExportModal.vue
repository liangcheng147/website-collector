<script setup lang="ts">
import { computed, ref } from 'vue'
import { NAlert, NButton, NCheckbox, NGrid, NGi, NInput, NModal, NRadio, NRadioGroup, NSelect, NSpace, NText, useDialog } from 'naive-ui'
import { useAppStore } from '../store/app'
import { collectCategoryIds } from '../store/tree'
import { planCsvImport, type ImportPlan, type ImportStrategy } from '../services/importPlan'
import { urlKeys } from '../utils/url'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import * as api from '../api'
import { sameLibraryStamp } from '../services/persistence'
import type { AppData, DataStamp, Site } from '../types'

const store = useAppStore()
const dialog = useDialog()
const props = defineProps<{ initialTab?: 'import' | 'export' }>()
const emit = defineEmits(['close'])
const tab = ref<'import' | 'export'>(props.initialTab ?? 'import')
const busy = ref(false)
const msg = ref('')
const mode = ref<'merge' | 'overwrite'>('merge')
const preview = ref<api.ImportPreview | null>(null)
const replace = ref(false)
const overwriteConfirmed = ref(false)
const revision = ref(0)
const dragOver = ref(false)

const csvRows = ref<api.CsvRow[]>([])
const csvHeaders = ref<string[]>([])
const csvSelected = ref<Set<string>>(new Set())
const csvConfirmedSuspects = ref<Set<string>>(new Set())
const csvTargetVersion = ref<number | null>(null)
const importStatus = ref<{ kind: 'idle' | 'busy' | 'success' | 'error'; text: string }>({ kind: 'idle', text: '' })
const lastExportPath = ref('')
const exportStatus = ref<{ kind: 'idle' | 'busy' | 'success' | 'error'; text: string }>({ kind: 'idle', text: '' })
const jsonPreview = ref<api.ImportPreview | null>(null)
const jsonPath = ref('')
const jsonConfirmed = ref(false)
const jsonStatus = ref<{ kind: 'idle' | 'busy' | 'success' | 'error'; text: string }>({ kind: 'idle', text: '' })
const csvSearch = ref('')
const csvStrategy = ref<'skip' | 'smart' | 'incoming' | 'keep-both'>('skip')
const csvTargetCategory = ref<string | null>(null)

const exportScope = ref<'all' | 'filter' | 'category' | 'tag' | 'selected'>('all')
const exportCategory = ref<string | null>(null)
const exportTag = ref<string | null>(null)
const includeVisits = ref(false)
const includeCheck = ref(false)

function dateStr() { return new Date().toISOString().slice(0, 10) }
function canUseDisk() {
  if (store.saving || store.saveError || store.checking || store.checkingConnection || store.loadError) {
    msg.value = '请等待检测结束并确认收藏已保存'
    return false
  }
  return true
}

async function canExport(): Promise<boolean> {
  if (store.loadError) { msg.value = '收藏读取失败，无法导出'; return false }
  if (store.saveError) { msg.value = '收藏尚未保存，请先重试保存'; return false }
  if (store.saving) {
    exportStatus.value = { kind: 'busy', text: '正在保存最新数据…' }
    await store.persist()
  }
  if (store.saveError) {
    exportStatus.value = { kind: 'error', text: '保存失败，未导出旧快照' }
    return false
  }
  return true
}

const categoryOptions = computed(() => [
  { label: '保留原分类', value: '' },
  ...store.flatCategories.map(c => ({ label: '\u3000'.repeat(c.depth) + c.name, value: c.id })),
])
const tagOptions = computed(() => store.data.tags.map(t => ({ label: t, value: t })))

const csvFiltered = computed(() => {
  const q = csvSearch.value.trim().toLowerCase()
  return csvRows.value.filter(r => !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.category.toLowerCase().includes(q))
})
const csvCounts = computed(() => ({
  total: csvRows.value.length,
  valid: csvRows.value.filter(r => r.valid).length,
  duplicate: csvRows.value.filter(r => r.duplicate).length,
  invalid: csvRows.value.filter(r => !r.valid).length,
  selected: csvRows.value.filter(r => csvSelected.value.has(r.id)).length,
}))
const csvAllSelected = computed(() => csvFiltered.value.length > 0 && csvFiltered.value.every(r => csvSelected.value.has(r.id)))
const csvSomeSelected = computed(() => csvSelected.value.size > 0 && !csvAllSelected.value)
const csvSuspectIds = computed(() => {
  return suspectIds(csvRows.value)
})
const csvMapping = computed(() => {
  if (!csvHeaders.value.length) return '未识别到表头，按“名称, 网址, 分类, 标签, 备注, 星标”默认列序'
  const find = (names: string[]) => {
    const idx = csvHeaders.value.findIndex(h => names.includes(h.trim().toLowerCase()))
    return idx >= 0 ? csvHeaders.value[idx] : '—'
  }
  return `名称 ← ${find(['名称', 'name'])} · 网址 ← ${find(['网址', '链接', 'url', 'link'])} · 分类 ← ${find(['分类', 'category', '分类路径'])} · 标签 ← ${find(['标签', 'tags'])} · 备注 ← ${find(['备注', 'note'])} · 星标 ← ${find(['星标', 'starred', 'star'])}`
})

const previewRows = computed(() => preview.value?.rows ?? [])
const previewSearch = ref('')
const previewSelected = ref<Set<string>>(new Set())
/** 预览时的库指纹：确认前必须仍一致，否则要求重新预览。 */
const previewStamp = ref<DataStamp | null>(null)
const importStrategy = ref<ImportStrategy>('smart')
const importTargetCategory = ref<string | null>(null)
const importConfirmedSuspects = ref<Set<string>>(new Set())
const IMPORT_STRATEGY_OPTIONS = [
  { label: '跳过已存在', value: 'skip' },
  { label: '智能补缺', value: 'smart' },
  { label: '采用导入记录', value: 'incoming' },
  { label: '两者保留', value: 'keep-both' },
]
function toggleSuspect(id: string, checked: boolean) {
  const next = new Set(importConfirmedSuspects.value)
  if (checked) next.add(id)
  else next.delete(id)
  importConfirmedSuspects.value = next
}
const previewFiltered = computed(() => {
  const q = previewSearch.value.trim().toLowerCase()
  return previewRows.value.filter(r => !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.category.toLowerCase().includes(q))
})
const previewCounts = computed(() => ({
  total: previewRows.value.length,
  valid: previewRows.value.filter(r => r.valid).length,
  duplicate: previewRows.value.filter(r => r.duplicate).length,
  conflict: previewRows.value.filter(r => r.conflict).length,
  invalid: previewRows.value.filter(r => !r.valid).length,
  selected: previewRows.value.filter(r => previewSelected.value.has(r.id)).length,
}))
const previewAllSelected = computed(() => previewFiltered.value.length > 0 && previewFiltered.value.every(r => previewSelected.value.has(r.id)))
const previewSomeSelected = computed(() => previewSelected.value.size > 0 && !previewAllSelected.value)
/** 疑似重复：与当前库同主机但协议/www/尾斜杠/跟踪参数不同，需人工确认。 */
function suspectIds(rows: api.ImportRow[] | api.CsvRow[]) {
  const exact = new Set<string>()
  const similar = new Set<string>()
  for (const site of store.data.sites) {
    const key = urlKeys(site.url)
    exact.add(key.exact)
    similar.add(key.suspect)
  }
  const ids = new Set<string>()
  for (const row of rows) {
    if (!row.valid) continue
    const key = urlKeys(row.url)
    if (!exact.has(key.exact) && similar.has(key.suspect)) ids.add(row.id)
    similar.add(key.suspect)
    exact.add(key.exact)
  }
  return ids
}
const previewSuspectIds = computed(() => suspectIds(previewRows.value))
/** 预览与写入共用同一份计划：按勾选、策略、目标分类与疑似确认重算。 */
function buildImportPlan() {
  if (!preview.value) return null
  const base = replace.value
    ? { version: store.data.version, categories: [], sites: [], tags: [], tagColors: {}, recycleBin: [], ignoredDuplicateKeys: [] }
    : store.data
  return planCsvImport(
    base,
    preview.value.rows,
    previewSelected.value,
    replace.value ? 'keep-both' : importStrategy.value,
    replace.value ? null : importTargetCategory.value,
    () => store.id_gen(),
    importConfirmedSuspects.value,
  )
}
const previewAfterCount = computed(() => {
  if (!preview.value) return store.data.sites.length
  return buildImportPlan()?.data.sites.length ?? store.data.sites.length
})
const csvAfterCount = computed(() => csvRows.value.length ? buildCsvData().sites.length : store.data.sites.length)

function togglePreview(id: string) {
  const next = new Set(previewSelected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  previewSelected.value = next
}
function toggleAllPreview() {
  const next = new Set(previewSelected.value)
  if (previewAllSelected.value) previewFiltered.value.forEach(r => next.delete(r.id))
  else previewFiltered.value.forEach(r => next.add(r.id))
  previewSelected.value = next
}

function toggleCsv(id: string) {
  const next = new Set(csvSelected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  csvSelected.value = next
}
function toggleAllCsv() {
  const next = new Set(csvSelected.value)
  if (csvAllSelected.value) csvFiltered.value.forEach(r => next.delete(r.id))
  else csvFiltered.value.forEach(r => next.add(r.id))
  csvSelected.value = next
}
function toggleCsvSuspect(id: string) {
  const next = new Set(csvConfirmedSuspects.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  csvConfirmedSuspects.value = next
}
function resetCsv() {
  csvRows.value = []
  csvSelected.value = new Set()
  csvHeaders.value = []
  csvConfirmedSuspects.value = new Set()
}

function formatFromPath(path: string): 'json' | 'md' | 'html' | 'csv' | null {
  const lower = path.toLowerCase()
  if (lower.endsWith('.json')) return 'json'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md'
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html'
  if (lower.endsWith('.csv')) return 'csv'
  return null
}

async function loadFile(path: string, format: 'json' | 'md' | 'html' | 'csv') {
  importStatus.value = { kind: 'idle', text: '' }
  resetCsv()
  preview.value = null
  jsonPreview.value = null
  jsonPath.value = ''
  revision.value = store.revision
  previewStamp.value = await api.getDataStamp(path)
  if (store.libraryStamp && !sameLibraryStamp(store.libraryStamp, previewStamp.value)) {
    throw new Error('其他窗口已修改收藏，请重新加载后再导入')
  }
  if (format === 'json') {
    await loadFullJson(path)
    return
  }
  if (format === 'csv') {
    const result = await api.previewCsvImport(path)
    csvRows.value = result.rows
    csvHeaders.value = result.headers
    csvConfirmedSuspects.value = new Set()
    csvTargetVersion.value = result.targetVersion
    csvSelected.value = new Set(result.rows.filter(r => r.valid).map(r => r.id))
    preview.value = null
    return
  }
  replace.value = format === 'md' && mode.value === 'overwrite'
  overwriteConfirmed.value = false
  preview.value = await api.previewImport(path, format, replace.value)
  previewSelected.value = new Set(preview.value.rows
    .filter(r => r.valid && (replace.value || (!r.duplicate && !r.conflict)))
    .map(r => r.id))
  previewSearch.value = ''
  importStrategy.value = 'smart'
  importTargetCategory.value = null
  importConfirmedSuspects.value = new Set()
}

/** 确认前重新取指纹：路径/修改时间/大小任一变化都要求重新预览。 */
async function confirmStamp(): Promise<DataStamp | null> {
  const current = await api.getDataStamp().catch(() => null)
  const expected = previewStamp.value
  if (!current || !expected
    || !sameLibraryStamp(current, expected)
    || (store.libraryStamp && !sameLibraryStamp(store.libraryStamp, expected))
    || revision.value !== store.revision) {
    msg.value = '收藏已变化，请重新选择文件'
    return null
  }
  return expected
}

async function savePlan(data: AppData, stamp: DataStamp) {
  const result = await api.saveData(data, stamp, true)
  if (!result?.ok || !result.stamp) {
    throw new Error(result?.reason === 'stale' ? '收藏已变化，请重新预览' : result?.reason || '未收到有效的保存回执，请重新加载')
  }
  store.replaceDataFromBackup(data, result.stamp)
}

async function pick(format: 'json' | 'md' | 'html' | 'csv') {
  if (!canUseDisk() || busy.value) return
  busy.value = true
  msg.value = ''
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ filters: [{ name: format.toUpperCase(), extensions: format === 'html' ? ['html', 'htm'] : [format] }] })
    if (!path || !canUseDisk()) return
    await loadFile(String(path), format)
  } catch (e) { msg.value = '预览失败：' + e }
  finally { busy.value = false }
}

async function pickAuto() {
  if (!canUseDisk() || busy.value) return
  busy.value = true
  msg.value = ''
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ filters: [{ name: '收藏文件', extensions: ['md', 'markdown', 'html', 'htm', 'csv', 'json'] }] })
    if (!path || !canUseDisk()) return
    const format = formatFromPath(String(path))
    if (!format) { msg.value = '不支持的文件格式'; return }
    await loadFile(String(path), format)
  } catch (e) { msg.value = '预览失败：' + e }
  finally { busy.value = false }
}

async function onDrop(event: DragEvent) {
  dragOver.value = false
  if (busy.value || !canUseDisk()) return
  const file = event.dataTransfer?.files?.[0] as (File & { path?: string }) | undefined
  if (!file) return
  // 只接受可信绝对路径；没有 path 时不得按工作目录猜同名文件
  const path = typeof file.path === 'string' ? file.path.trim() : ''
  if (!path) { msg.value = '无法获取拖入文件路径，请改用「选择文件」'; return }
  if (!/^[a-zA-Z]:[\\/]/.test(path) && !path.startsWith('/')) {
    msg.value = '拖入文件路径不可信，请改用「选择文件」'
    return
  }
  const format = formatFromPath(path)
  if (!format) { msg.value = '不支持的文件格式'; return }
  busy.value = true
  msg.value = ''
  try { await loadFile(path, format) }
  catch (e) { msg.value = '预览失败：' + e }
  finally { busy.value = false }
}

function buildCsvPlan() {
  return planCsvImport(
    store.data,
    csvRows.value,
    csvSelected.value,
    csvStrategy.value,
    csvTargetCategory.value,
    () => store.id_gen(),
    csvConfirmedSuspects.value,
  )
}
function buildCsvData(): AppData {
  return buildCsvPlan().data
}

async function applyCsvImport() {
  if (busy.value || !csvRows.value.length || !canUseDisk()) return
  if (revision.value !== store.revision) { msg.value = '收藏已变化，请重新选择文件'; return }
  if (csvTargetVersion.value !== null && csvTargetVersion.value !== store.data.version) {
    msg.value = '收藏版本已变化，请重新选择文件'
    return
  }
  const plan = buildCsvPlan()
  if (!plan.added && !plan.updated && !plan.keptBoth) { msg.value = '没有可导入的站点'; return }
  if (csvStrategy.value === 'incoming' && plan.updated > 0) {
    dialog.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: '确认覆盖导入',
      content: `将用导入记录覆盖 ${plan.updated} 个已有网站的信息（当前共 ${store.data.sites.length} 条站点）。保存前会自动备份。`,
      positiveText: '覆盖导入',
      negativeText: '取消',
      onPositiveClick: () => { void runCsvImport(plan) },
    })
    return
  }
  await runCsvImport(plan)
}

async function runCsvImport(plan: ReturnType<typeof planCsvImport>) {
  // 先占住写入保护位：确认指纹的异步间隙里重复点击不会再发起第二次导入
  busy.value = true
  try {
    const stamp = await confirmStamp()
    if (!stamp) return
    importStatus.value = { kind: 'busy', text: '正在备份并写入…' }
    store.saving = true
    // 导入备份由后端 save_library_in(importing=true) 在同一写入锁内、写入前完成；
    // 这里不再额外建一份手动备份，避免同一写操作产生两份相同快照。
    await savePlan(plan.data, stamp)
    store.clearSelection()
    store.setView({ kind: 'all' })
    const suspectText = plan.suspect ? ` · 疑似跳过 ${plan.suspect}` : ''
    const text = `CSV 导入完成：新增 ${plan.added} · 合并 ${plan.updated} · 两者保留 ${plan.keptBoth} · 跳过 ${plan.skipped} · 无效 ${plan.invalid}${suspectText}`
    importStatus.value = { kind: 'success', text }
    store.flash(text + '，当前共 ' + plan.data.sites.length + ' 条')
    emit('close')
  } catch (e) {
    importStatus.value = { kind: 'error', text: '导入失败，原库未替换：' + e }
    msg.value = importStatus.value.text
  } finally { busy.value = false; store.saving = false }
}

async function runImport(planOverride?: ImportPlan) {
  const result = preview.value
  if (!result) return
  const plan = planOverride ?? buildImportPlan()
  if (!plan || plan.added + plan.updated + plan.keptBoth === 0) {
    msg.value = '没有可导入的站点'
    return
  }
  const payload = plan.data
  // 先占住写入保护位：确认指纹的异步间隙里重复点击不会再发起第二次导入
  busy.value = true
  try {
    const stamp = await confirmStamp()
    if (!stamp) return
    importStatus.value = { kind: 'busy', text: '正在备份并写入…' }
    store.saving = true
    const previous = new Set(store.data.sites.map(s => s.id))
    const now = new Date().toISOString()
    for (const site of payload.sites) if (!previous.has(site.id)) site.createdAt ??= now
    await savePlan(payload, stamp)
    store.clearSelection()
    store.setView({ kind: 'all' })
    const text = `导入完成：新增 ${plan.added} · 合并 ${plan.updated} · 两者保留 ${plan.keptBoth} · 跳过 ${plan.skipped} · 无效 ${plan.invalid}${plan.suspect ? ` · 疑似跳过 ${plan.suspect}` : ''}`
    importStatus.value = { kind: 'success', text }
    store.flash(text + '，当前共 ' + payload.sites.length + ' 条')
    emit('close')
  } catch (e) {
    importStatus.value = { kind: 'error', text: '导入失败，原库未替换：' + e }
    msg.value = importStatus.value.text
  } finally { busy.value = false; store.saving = false }
}

async function applyImport() {
  const result = preview.value
  if (busy.value || !result || !canUseDisk()) return
  if (replace.value && !overwriteConfirmed.value) { msg.value = '请先确认覆盖影响'; return }
  if (revision.value !== store.revision) { msg.value = '收藏已变化，请重新选择文件'; preview.value = null; return }
  if (result.targetVersion != null && result.targetVersion !== store.data.version) {
    msg.value = '收藏版本已变化，请重新选择文件'
    preview.value = null
    return
  }
  if (replace.value) {
    const plan = buildImportPlan()
    if (!plan?.data.sites.length) { msg.value = '请至少选择一个有效站点'; return }
    dialog.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: '确认覆盖导入',
      content: `将用导入文件替换当前 ${store.data.sites.length} 条站点和回收站中的 ${store.data.recycleBin.length} 条记录。保存前会自动备份。`,
      positiveText: '覆盖导入',
      negativeText: '取消',
      onPositiveClick: () => { void runImport(plan) },
    })
    return
  }
  const plan = buildImportPlan()
  if (!plan || plan.added + plan.updated + plan.keptBoth === 0) {
    msg.value = '没有可导入的站点'
    return
  }
  if (importStrategy.value === 'incoming' && plan.updated > 0) {
    dialog.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: '确认覆盖已有记录',
      content: `将用导入记录覆盖 ${plan.updated} 个已有网站的信息（当前共 ${store.data.sites.length} 条站点）。保存前会自动备份。`,
      positiveText: '覆盖导入',
      negativeText: '取消',
      onPositiveClick: () => { void runImport(plan) },
    })
    return
  }
  await runImport(plan)
}

async function loadFullJson(path: string) {
  jsonConfirmed.value = false
  const result = await api.previewImport(path, 'json', true)
  jsonPath.value = path
  jsonPreview.value = result
  const { sites, categories, recycleBin } = result.data
  jsonStatus.value = { kind: 'success', text: '预览：' + sites.length + ' 条站点 · ' + categories.length + ' 个分类 · 回收站 ' + recycleBin.length + ' 条' }
}

async function pickFullJson() {
  if (!canUseDisk() || busy.value) return
  busy.value = true
  msg.value = ''
  jsonStatus.value = { kind: 'idle', text: '' }
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ filters: [{ name: 'JSON 备份', extensions: ['json'] }] })
    if (!path || !canUseDisk()) return
    await loadFile(String(path), 'json')
  } catch (e) {
    jsonPreview.value = null
    jsonStatus.value = { kind: 'error', text: 'JSON 预览失败：' + e }
    msg.value = jsonStatus.value.text
  } finally { busy.value = false }
}

async function runRestoreFullJson() {
  if (busy.value || !jsonPath.value || !jsonPreview.value || !canUseDisk()) return
  if (revision.value !== store.revision) { msg.value = '收藏已变化，请重新选择文件'; return }
  if (jsonPreview.value.targetVersion != null && jsonPreview.value.targetVersion !== store.data.version) {
    msg.value = '收藏版本已变化，请重新选择文件'
    return
  }
  busy.value = true
  store.saving = true
  try {
    const stamp = await confirmStamp()
    if (!stamp) return
    const { data: restored, stamp: committed } = await api.importJsonFromFile(jsonPath.value, stamp)
    store.replaceDataFromBackup(restored, committed)
    store.clearSelection()
    store.setView({ kind: 'all' })
    jsonStatus.value = { kind: 'success', text: `整库恢复完成：${restored.sites.length} 条站点` }
    store.flash('整库恢复完成，当前共 ' + restored.sites.length + ' 条')
    jsonPreview.value = null
    jsonPath.value = ''
  } catch (e) {
    jsonStatus.value = { kind: 'error', text: '整库恢复失败，原库未替换：' + e }
    msg.value = jsonStatus.value.text
  } finally { busy.value = false; store.saving = false }
}

function restoreFullJson() {
  if (busy.value || !jsonPath.value || !jsonPreview.value || !canUseDisk()) return
  if (!jsonConfirmed.value) { msg.value = '请先确认整库恢复影响'; return }
  dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '确认恢复整库',
    content: `将用该 JSON 备份替换当前整库（${store.data.sites.length} 条站点、${store.data.recycleBin.length} 条回收站记录）。`,
    positiveText: '恢复整库',
    negativeText: '取消',
    onPositiveClick: () => { void runRestoreFullJson() },
  })
}

const exportSites = computed<Site[]>(() => {
  if (exportScope.value === 'filter') return store.filteredSites
  if (exportScope.value === 'selected') return store.data.sites.filter(s => store.selectedIds.includes(s.id))
  if (exportScope.value === 'category' && exportCategory.value) {
    const ids = new Set(collectCategoryIds(store.data.categories, exportCategory.value))
    return store.data.sites.filter(s => s.categoryId && ids.has(s.categoryId))
  }
  if (exportScope.value === 'tag' && exportTag.value) return store.data.sites.filter(s => s.tags.includes(exportTag.value!))
  return store.data.sites
})

function exportData(): AppData {
  return {
    version: 1,
    categories: store.data.categories,
    sites: exportSites.value,
    recycleBin: exportScope.value === 'all' ? store.data.recycleBin : [],
    tags: store.data.tags,
    tagColors: store.data.tagColors,
    ignoredDuplicateKeys: store.data.ignoredDuplicateKeys,
  }
}

async function exportAs(format: 'md' | 'json' | 'html' | 'csv') {
  if (busy.value) return
  if (!await canExport()) return
  const { save } = await import('@tauri-apps/plugin-dialog')
  const ext = format === 'md' ? 'md' : format === 'json' ? 'json' : format === 'html' ? 'html' : 'csv'
  const path = await save({ defaultPath: `归集_${dateStr()}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
  if (!path) return
  busy.value = true
  exportStatus.value = { kind: 'busy', text: '正在导出…' }
  try {
    if (format === 'csv') await api.exportCsvToFile(String(path), exportSites.value, includeVisits.value, includeCheck.value)
    else if (format === 'md') await api.exportSelected(String(path), exportSites.value)
    else if (format === 'json') await api.exportJsonToFile(String(path))
    else await api.exportHtmlDataToFile(String(path), exportData())
    lastExportPath.value = String(path)
    const text = '已导出 ' + ext.toUpperCase()
    exportStatus.value = { kind: 'success', text }
    store.flash(text)
  } catch (e) {
    exportStatus.value = { kind: 'error', text: '导出失败：' + e }
    msg.value = exportStatus.value.text
  } finally { busy.value = false }
}

function openDataDir() { void api.openDataDir() }
function revealExportFolder() { if (lastExportPath.value) void api.revealPath(lastExportPath.value) }
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    title="导入 / 导出"
    to="body"
    :mask-closable="!busy"
    :close-on-esc="!busy"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(860px, 92%)' }"
    data-testid="modal-import-export"
    @update:show="!busy && emit('close')"
  >
    <div class="import-export-body">
      <div class="mode-tabs" role="tablist" aria-label="导入导出">
        <button type="button" role="tab" :aria-selected="tab === 'import'" :class="{ active: tab === 'import' }" @click="tab = 'import'">导入</button>
        <button type="button" role="tab" :aria-selected="tab === 'export'" :class="{ active: tab === 'export' }" @click="tab = 'export'">导出</button>
      </div>

      <template v-if="tab === 'import'">
        <div class="drop-zone" :class="{ active: dragOver }" data-testid="import-drop-zone"
          @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="onDrop">
          <span>拖入文件（MD / HTML / CSV / JSON）</span>
          <n-button size="tiny" @click="pickAuto">选择文件</n-button>
        </div>

        <template v-if="csvRows.length">
          <div class="csv-head">
            <strong>CSV 预览</strong>
            <span>共 {{ csvCounts.total }} 条 · 有效 {{ csvCounts.valid }} · 重复 {{ csvCounts.duplicate }} · 疑似 {{ csvSuspectIds.size }} · 无效 {{ csvCounts.invalid }} · 已选 {{ csvCounts.selected }}</span>
          </div>
          <p class="csv-mapping" data-testid="csv-mapping">{{ csvMapping }}</p>
          <n-input v-model:value="csvSearch" size="small" placeholder="搜索名称、网址或分类" data-testid="csv-search" />
          <div class="csv-table-wrap">
            <table class="csv-table" data-testid="csv-table">
              <thead><tr>
                <th><n-checkbox :checked="csvAllSelected" :indeterminate="csvSomeSelected" @update:checked="toggleAllCsv" /></th>
                <th>名称</th><th>网址</th><th>分类</th><th>标签</th><th>状态</th>
              </tr></thead>
              <tbody>
                <tr v-for="row in csvFiltered" :key="row.id" :class="{ 'row-invalid': !row.valid, 'row-duplicate': row.duplicate }">
                  <td><n-checkbox :checked="csvSelected.has(row.id)" @update:checked="toggleCsv(row.id)" /></td>
                  <td>{{ row.name }}</td>
                  <td class="mono">{{ row.url }}</td>
                  <td>{{ row.category || '—' }}</td>
                  <td>{{ row.tags.join('; ') || '—' }}</td>
                  <td>
                    <template v-if="!row.valid">无效</template>
                    <template v-else-if="row.duplicate">重复</template>
                    <template v-else-if="csvSuspectIds.has(row.id)">
                      <span>{{ csvConfirmedSuspects.has(row.id) ? '疑似重复（已确认）' : '疑似重复' }}</span>
                      <n-button size="tiny" secondary data-testid="csv-suspect-toggle" @click="toggleCsvSuspect(row.id)">
                        {{ csvConfirmedSuspects.has(row.id) ? '取消确认' : '确认添加' }}
                      </n-button>
                    </template>
                    <template v-else>可导入</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="csv-options">
            <label>合并方式</label>
            <n-select v-model:value="csvStrategy" size="small" :options="[
              { label: '跳过重复', value: 'skip' },
              { label: '智能补缺', value: 'smart' },
              { label: '采用导入记录', value: 'incoming' },
              { label: '两者保留', value: 'keep-both' },
            ]" />
            <label>目标分类</label>
            <n-select v-model:value="csvTargetCategory" size="small" :options="categoryOptions" />
          </div>
          <p class="muted" data-testid="csv-counts">导入前 {{ store.data.sites.length }} 条 · 预计导入后 {{ csvAfterCount }} 条</p>
          <n-space>
            <n-button @click="resetCsv">返回</n-button>
            <n-button type="primary" :loading="busy" :disabled="busy || csvSelected.size === 0" data-testid="csv-import-confirm" @click="applyCsvImport">确认导入</n-button>
          </n-space>
        </template>

        <template v-else-if="preview && preview.rows.length">
          <div class="csv-head">
            <strong>导入预览 · {{ replace ? '覆盖' : '合并' }}</strong>
            <span>共 {{ previewCounts.total }} 条 · 可导入 {{ previewCounts.valid }} · 文件内重复 {{ previewCounts.duplicate }} · 库内冲突 {{ previewCounts.conflict }} · 无效 {{ previewCounts.invalid }} · 已选 {{ previewCounts.selected }}</span>
          </div>
          <n-input v-model:value="previewSearch" size="small" placeholder="搜索名称、网址或分类" data-testid="preview-search" />
          <div v-if="!replace" class="csv-controls">
            <label>冲突策略</label>
            <n-select v-model:value="importStrategy" size="small" :options="IMPORT_STRATEGY_OPTIONS" data-testid="import-strategy" />
            <label>目标分类</label>
            <n-select v-model:value="importTargetCategory" size="small" :options="categoryOptions" data-testid="import-target-category" />
          </div>
          <div class="csv-table-wrap">
            <table class="csv-table" data-testid="preview-table">
              <thead><tr>
                <th><n-checkbox :checked="previewAllSelected" :indeterminate="previewSomeSelected" @update:checked="toggleAllPreview" /></th>
                <th>名称</th><th>网址</th><th>分类</th><th>状态</th>
              </tr></thead>
              <tbody>
                <tr v-for="row in previewFiltered" :key="row.id" :class="{ 'row-invalid': !row.valid, 'row-duplicate': row.duplicate || row.conflict }">
                  <td><n-checkbox :checked="previewSelected.has(row.id)" @update:checked="togglePreview(row.id)" /></td>
                  <td>{{ row.name }}</td>
                  <td class="mono">{{ row.url }}</td>
                  <td>{{ row.category || '—' }}</td>
                  <td>
                    {{ !row.valid ? '无效' : row.duplicate ? '文件内重复' : row.conflict ? '库内冲突' : '可导入' }}
                    <n-checkbox
                      v-if="previewSuspectIds.has(row.id)"
                      :checked="importConfirmedSuspects.has(row.id)"
                      data-testid="preview-suspect-confirm"
                      @update:checked="v => toggleSuspect(row.id, v)"
                    >疑似重复，确认导入</n-checkbox>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="muted" data-testid="preview-counts">导入前 {{ store.data.sites.length }} 条 · 预计导入后 {{ previewAfterCount }} 条</p>
          <n-alert type="warning" :bordered="false">
            {{ replace ? '覆盖会替换当前收藏和回收站。JSON 备份保留原始记录。' : '同网址更新名称和分类，保留原备注并合并标签。' }}
            保存前自动备份。
          </n-alert>
          <n-checkbox v-if="replace" v-model:checked="overwriteConfirmed" data-testid="overwrite-confirm">我确认覆盖当前收藏和回收站</n-checkbox>
          <n-space>
            <n-button :disabled="busy" @click="preview = null">返回</n-button>
            <n-button :loading="busy" :disabled="busy || previewSelected.size === 0" :type="replace ? 'error' : 'primary'" data-testid="import-confirm" @click="applyImport">确认{{ replace ? '覆盖' : '合并' }}</n-button>
          </n-space>
        </template>

        <template v-else-if="preview">
          <n-alert type="warning" :bordered="false">没有可预览的逐条记录。</n-alert>
          <n-space><n-button :disabled="busy" @click="preview = null">返回</n-button></n-space>
        </template>

        <template v-else>
          <div class="modal-cols">
            <div>
              <label class="section-label">导入文件</label>
              <n-grid :cols="2" :x-gap="8" :y-gap="8" class="import-grid">
                <n-gi><n-button @click="pick('md')">导入 MD</n-button></n-gi>
                <n-gi><n-button @click="pick('html')">导入 HTML</n-button></n-gi>
                <n-gi><n-button type="primary" @click="pick('csv')">导入 CSV</n-button></n-gi>
              </n-grid>
              <label class="section-label">MD 导入方式（HTML 仅合并）</label>
              <n-radio-group v-model:value="mode" aria-label="导入方式">
                <n-radio value="merge">合并导入</n-radio>
                <n-radio value="overwrite">覆盖导入（自动备份 .bak）</n-radio>
              </n-radio-group>
            </div>
            <details class="help" data-testid="import-help">
              <summary>格式说明</summary>
              <label class="section-label">CSV 格式</label>
              <n-text depth="3">UTF-8，支持 BOM、引号、逗号、换行。表头可用：名称、网址、分类、标签、备注、星标。标签用 ; 或 | 分隔，分类用 / 表示路径。</n-text>
              <label class="section-label">MD 格式示例</label>
              <code># 分类名<br />- [名称](https://example.org)<br />&gt; 网站简介备注</code>
            </details>
          </div>
          <div class="json-restore" data-testid="json-restore">
            <strong>整库恢复 JSON（独立流程）</strong>
            <n-text depth="3">完整恢复站点、分类、标签与颜色、星标、历史、回收站和库级元数据；恢复前自动备份。</n-text>
            <n-space>
              <n-button size="small" @click="pickFullJson">选择 JSON 备份</n-button>
            </n-space>
            <template v-if="jsonPreview">
              <p class="muted" data-testid="json-restore-preview">预览：{{ jsonPreview.data.sites.length }} 条站点 · {{ jsonPreview.data.categories.length }} 个分类 · 回收站 {{ jsonPreview.data.recycleBin.length }} 条</p>
              <n-checkbox v-model:checked="jsonConfirmed" data-testid="json-restore-confirm">我确认用该备份替换当前整库</n-checkbox>
              <n-button type="error" size="small" :loading="busy" data-testid="json-restore-run" @click="restoreFullJson">恢复整库</n-button>
            </template>
            <n-text v-if="jsonStatus.text" :type="jsonStatus.kind === 'error' ? 'error' : jsonStatus.kind === 'success' ? 'success' : 'info'" data-testid="json-restore-status">{{ jsonStatus.text }}</n-text>
          </div>
        </template>
      </template>

      <template v-else>
        <div class="export-options">
          <label>导出范围</label>
          <n-select v-model:value="exportScope" size="small" :options="[
            { label: '全部网站', value: 'all' },
            { label: '当前筛选', value: 'filter' },
            { label: '指定分类', value: 'category' },
            { label: '指定标签', value: 'tag' },
            { label: '所选网站', value: 'selected' },
          ]" />
          <template v-if="exportScope === 'category'">
            <label>分类</label>
            <n-select v-model:value="exportCategory" size="small" :options="store.flatCategories.map(c => ({ label: '\u3000'.repeat(c.depth) + c.name, value: c.id }))" />
          </template>
          <template v-if="exportScope === 'tag'">
            <label>标签</label>
            <n-select v-model:value="exportTag" size="small" :options="tagOptions" />
          </template>
          <n-checkbox v-model:checked="includeVisits">包含访问次数</n-checkbox>
          <n-checkbox v-model:checked="includeCheck">包含检测信息</n-checkbox>
          <span class="muted">仅 CSV 使用；JSON 始终完整</span>
          <span class="muted">共 {{ exportSites.length }} 条</span>
        </div>
        <details class="help" data-testid="export-help">
          <summary>各格式包含内容</summary>
          <n-text depth="3">MD：层级、名称、网址、标签、备注、星标。HTML：名称、网址、分类结构。CSV：名称、网址、分类、标签、备注、星标，可选访问与检测。JSON：完整元数据（含访问与检测）。</n-text>
        </details>
        <n-grid :cols="4" :x-gap="8" :y-gap="8" class="import-grid">
          <n-gi><n-button type="primary" @click="exportAs('md')">导出 MD</n-button></n-gi>
          <n-gi><n-button type="primary" @click="exportAs('json')">导出 JSON（完整）</n-button></n-gi>
          <n-gi><n-button type="primary" @click="exportAs('html')">导出 HTML</n-button></n-gi>
          <n-gi><n-button type="primary" @click="exportAs('csv')">导出 CSV</n-button></n-gi>
        </n-grid>
        <n-space>
          <n-button size="small" quaternary @click="openDataDir">打开数据目录</n-button>
          <n-button v-if="lastExportPath" size="small" data-testid="open-export-folder" @click="revealExportFolder">打开所在文件夹</n-button>
        </n-space>
        <n-text v-if="exportStatus.text" :type="exportStatus.kind === 'error' ? 'error' : exportStatus.kind === 'success' ? 'success' : 'info'" data-testid="export-status">{{ exportStatus.text }}</n-text>
      </template>

      <n-text v-if="importStatus.text" :type="importStatus.kind === 'error' ? 'error' : importStatus.kind === 'success' ? 'success' : 'info'" data-testid="import-status">{{ importStatus.text }}</n-text>
      <n-text v-if="msg" type="error" data-testid="import-message">{{ msg }}</n-text>
    </div>
    <template #footer>
      <div class="modal-footer"><n-button :disabled="busy" @click="emit('close')">关闭</n-button></div>
    </template>
  </n-modal>
</template>

<style scoped>
.import-export-body { display: flex; flex-direction: column; gap: 12px; max-height: 70vh; overflow: auto; }
.mode-tabs { display: flex; gap: 4px; }
.mode-tabs button { flex: 1; height: 30px; border: 1px solid var(--border); background: var(--bg); color: var(--text-2); border-radius: var(--radius-control); cursor: pointer; }
.mode-tabs button.active { background: var(--primary-t); color: var(--primary); border-color: var(--primary); }
.section-label { display: block; margin: 12px 0 5px; font-size: 12px; color: var(--text-2); font-weight: 600; }
.help { border-left: 1px dashed var(--border-2); padding-left: 14px; }
.help code { display: block; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; margin: 6px 0; font-size: 12px; font-family: var(--mono); color: var(--text); }
.import-grid .n-button { width: 100%; }
.csv-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.csv-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-2); }
.csv-controls .n-select { width: 150px; }
.csv-table-wrap { max-height: 300px; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius-md); }
.csv-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.csv-table th, .csv-table td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
.csv-table th { position: sticky; top: 0; background: var(--panel); z-index: 1; }
.csv-table .mono { font-family: var(--mono); }
.csv-table .row-invalid { opacity: .6; }
.csv-table .row-duplicate { background: var(--hover); }
.csv-options, .export-options { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.csv-options label, .export-options label { font-size: 12px; color: var(--text-2); }
.muted { font-size: 12px; color: var(--text-2); }
.drop-zone { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; margin-bottom: 10px; border: 1px dashed var(--border); border-radius: var(--radius-md); background: var(--hover); font-size: 12px; color: var(--text-2); }
.drop-zone.active { border-color: var(--primary); background: var(--primary-t); }
.csv-mapping { margin: 0 0 8px; font-size: 12px; color: var(--text-2); word-break: break-all; }
.help summary { cursor: pointer; color: var(--text); font-weight: 600; margin-bottom: 6px; }
.json-restore { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
</style>
