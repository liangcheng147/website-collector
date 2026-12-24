<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import * as api from '../api'
import { sameLibraryStamp } from '../services/persistence'
import { useAppStore } from '../store/app'
import type { BackupInfo, RestorePreview } from '../types'

const emit = defineEmits<{ close: []; changed: [] }>()
const store = useAppStore()

const backups = ref<BackupInfo[]>([])
const search = ref('')
const filter = ref<'all' | 'auto' | 'manual' | 'snapshot'>('all')
const busy = ref(false)
const error = ref('')
/** 读取失败与「确实没有备份」分开：失败显示错误和重试，不能伪装成空列表。 */
const loadError = ref('')
const preview = ref<{ fileName: string; siteCount: number; categoryCount: number; tagCount: number; recycleCount: number } | null>(null)
const noteDraft = ref<Record<string, string>>({})
const restorePreview = ref<RestorePreview | null>(null)
const restoreTarget = ref<BackupInfo | null>(null)

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return backups.value.filter((b) => {
    if (filter.value !== 'all' && b.kind !== filter.value) return false
    if (!keyword) return true
    return b.fileName.toLowerCase().includes(keyword) || b.note.toLowerCase().includes(keyword) || b.source.includes(keyword)
  })
})
const totalBytes = computed(() => backups.value.reduce((sum, b) => sum + b.size, 0))
const emptyText = computed(() => backups.value.length ? '暂无匹配的备份' : '暂无备份')
const autoCount = computed(() => backups.value.filter((b) => b.kind === 'auto').length)
const manualCount = computed(() => backups.value.filter((b) => b.kind === 'manual').length)
const snapshotCount = computed(() => backups.value.filter((b) => b.kind === 'snapshot').length)

const KIND_LABEL: Record<string, string> = { auto: '自动', manual: '手动', snapshot: '操作前', unknown: '未知' }
const SOURCE_LABEL: Record<string, string> = {
  auto: '自动',
  manual: '手动',
  import: '导入',
  restore: '恢复',
  migration: '迁移',
  operation: '操作',
}
function kindLabel(kind: string): string { return KIND_LABEL[kind] ?? kind }
function sourceLabel(source: string): string { return SOURCE_LABEL[source] ?? source }
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
function formatTime(ms: number): string {
  if (!ms) return '未知'
  try { return new Date(ms).toLocaleString() } catch { return '未知' }
}

async function refresh() {
  busy.value = true
  loadError.value = ''
  try {
    backups.value = await api.listBackups()
  } catch (e) {
    backups.value = []
    loadError.value = '读取备份失败：' + e
  } finally {
    busy.value = false
  }
}
onMounted(() => { void refresh() })

async function makeBackup() {
  try {
    busy.value = true
    await api.createBackup()
    await refresh()
    error.value = ''
    emit('changed')
  } catch (e) {
    error.value = '创建备份失败：' + e
  } finally {
    busy.value = false
  }
}

async function showPreview(b: BackupInfo) {
  try {
    const value = await api.previewBackup(b.path)
    preview.value = { fileName: b.fileName, ...value }
  } catch (e) {
    error.value = '预览失败：' + e
  }
}

async function restore(b: BackupInfo) {
  if (busy.value || store.saving || store.checking || store.checkingConnection || store.saveError || store.loadError || store.dataBlocked) {
    error.value = '请等待检测结束并确认收藏已保存'
    return
  }
  if (b.locked) { error.value = '该备份已锁定，请先解锁再恢复'; return }
  try {
    busy.value = true
    restoreStamp = await api.getDataStamp(b.path)
    if (store.libraryStamp && !sameLibraryStamp(store.libraryStamp, restoreStamp)) {
      throw new Error('其他窗口已修改收藏，请重新加载后再恢复')
    }
    restorePreview.value = await api.previewRestore(b.path)
    restoreTarget.value = b
  } catch (e) {
    restorePreview.value = null
    error.value = '读取恢复预览失败：' + e
  } finally {
    busy.value = false
  }
}

let restoreStamp: import('../types').DataStamp | null = null
async function applyRestore(mode: 'full' | 'missing') {
  const target = restoreTarget.value
  if (!target || busy.value) return
  if (store.saving || store.checking || store.checkingConnection || store.saveError || store.loadError || store.dataBlocked ||
      (store.libraryStamp && restoreStamp && !sameLibraryStamp(store.libraryStamp, restoreStamp))) {
    error.value = '收藏已变化或正在保存，请重新预览'
    return
  }
  const preview = restorePreview.value
  if (mode === 'full' && preview && !window.confirm(
    `完整恢复会用备份覆盖当前 ${preview.current.sites} 条收藏（备份 ${preview.backup.sites} 条）。继续？`,
  )) return
  if (mode === 'missing' && preview && !window.confirm(
    `仅补缺失会新增 ${preview.added.length} 条收藏，保留当前全部内容。继续？`,
  )) return
  try {
    busy.value = true
    let restored: import('../types').DataSnapshot
    const expected = restoreStamp
    if (!expected) { error.value = '无法获取可靠指纹，已停止恢复'; return }
    if (mode === 'full') {
      restored = await api.restoreBackup(target.path, expected)
    } else {
      restored = await api.restoreMissingFromBackup(target.path, expected)
    }
    // 用命令返回的数据整体替换，并自增库代次/清空旧指纹
    store.replaceDataFromBackup(restored.data, restored.stamp)
    restorePreview.value = null
    restoreTarget.value = null
    await store.refreshLocation()
    await refresh()
    error.value = mode === 'full' ? '已完整恢复 ' + target.fileName : '已找回缺失项'
    emit('changed')
  } catch (e) {
    error.value = '恢复失败，已保留当前数据：' + e
  } finally {
    busy.value = false
  }
}

async function exportOne(b: BackupInfo) {
  try {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const target = await save({ defaultPath: b.fileName })
    if (!target) return
    await api.exportBackup(b.path, String(target))
    error.value = '已导出 ' + b.fileName
  } catch (e) {
    error.value = '导出失败：' + e
  }
}

async function saveNote(b: BackupInfo) {
  try {
    const next = await api.setBackupNote(b.path, noteDraft.value[b.path] ?? b.note)
    backups.value = backups.value.map((item) => (item.path === next.path ? next : item))
    error.value = '备注已保存'
  } catch (e) {
    error.value = '保存备注失败：' + e
  }
}

async function toggleLock(b: BackupInfo) {
  try {
    await api.setBackupLock(b.path, !b.locked)
    await refresh()
    error.value = b.locked ? '已解锁' : '已锁定，自动清理与删除都不会处理'
  } catch (e) {
    error.value = '锁定操作失败：' + e
  }
}

async function remove(b: BackupInfo) {
  if (b.locked) { error.value = '该备份已锁定，请先解锁再删除'; return }
  if (!window.confirm(`删除 ${b.fileName}？删除后无法恢复。`)) return
  try {
    await api.deleteBackup(b.path)
    await refresh()
    error.value = '已删除备份'
    emit('changed')
  } catch (e) {
    error.value = '删除失败：' + e
  }
}

async function reveal(b: BackupInfo) {
  try {
    await api.revealBackup(b.path)
  } catch (e) {
    error.value = '定位失败：' + e
  }
}
</script>

<template>
  <div class="backup-manager" data-testid="backup-manager">
    <header class="bm-head">
      <b>备份管理</b>
      <button type="button" data-testid="bm-close" @click="emit('close')">关闭</button>
    </header>

    <div class="stats" data-testid="bm-stats">
      <span>全部 {{ backups.length }} 份 · {{ formatSize(totalBytes) }}</span>
      <span>自动 {{ autoCount }}</span>
      <span>手动 {{ manualCount }}</span>
      <span>操作前 {{ snapshotCount }}</span>
      <code :title="store.location.dir">{{ store.location.dir }}</code>
    </div>

    <div class="toolbar">
      <input v-model="search" data-testid="bm-search" placeholder="搜索文件名或备注" />
      <select v-model="filter" data-testid="bm-filter">
        <option value="all">全部分类</option>
        <option value="auto">自动</option>
        <option value="manual">手动</option>
        <option value="snapshot">操作前</option>
      </select>
      <button type="button" data-testid="bm-create" :disabled="busy" @click="makeBackup">创建备份</button>
      <button type="button" data-testid="bm-refresh" :disabled="busy" @click="refresh">刷新</button>
    </div>

    <p v-if="error" class="message" data-testid="bm-message">{{ error }}</p>
    <p v-if="loadError" class="message" data-testid="bm-load-error">{{ loadError }}</p>

    <div v-if="loadError" class="load-failed">
      <button type="button" data-testid="bm-retry" :disabled="busy" @click="refresh">重试</button>
    </div>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>创建时间</th><th>分类</th><th>来源</th><th>站点</th><th>大小</th><th>备注</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in filtered" :key="b.path" data-testid="bm-row">
            <td>{{ formatTime(b.createdAt) }}</td>
            <td>{{ kindLabel(b.kind) }}{{ b.locked ? ' 🔒' : '' }}</td>
            <td>{{ sourceLabel(b.source) }}</td>
            <td>{{ b.siteCount }}</td>
            <td>{{ formatSize(b.size) }}</td>
            <td>
              <input
                :value="noteDraft[b.path] ?? b.note"
                data-testid="bm-note"
                placeholder="备注"
                @input="e => noteDraft[b.path] = (e.target as HTMLInputElement).value"
                @change="saveNote(b)"
              />
            </td>
            <td class="row-actions">
              <button type="button" data-testid="bm-preview" @click="showPreview(b)">预览</button>
              <button type="button" data-testid="bm-restore" :disabled="busy" :title="b.locked ? '该备份已锁定，请先解锁再恢复' : '恢复此备份'" @click="restore(b)">恢复</button>
              <button type="button" data-testid="bm-export" @click="exportOne(b)">导出</button>
              <button type="button" data-testid="bm-reveal" @click="reveal(b)">定位</button>
              <button type="button" data-testid="bm-lock" @click="toggleLock(b)">{{ b.locked ? '解锁' : '锁定' }}</button>
              <button type="button" data-testid="bm-delete" :disabled="b.locked" @click="remove(b)">删除</button>
            </td>
          </tr>
          <tr v-if="!filtered.length">
            <td colspan="7" class="empty-cell" data-testid="bm-empty">{{ emptyText }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="restorePreview" class="restore-preview" data-testid="restore-preview">
      <b>恢复预览 {{ restoreTarget?.fileName }}</b>
      <div class="restore-counts">
        <span>当前：{{ restorePreview.current.sites }} 条 · {{ restorePreview.current.categories }} 分类 · {{ restorePreview.current.tags }} 标签 · {{ restorePreview.current.starred }} 星标 · {{ restorePreview.current.recycle }} 回收站</span>
        <span>备份：{{ restorePreview.backup.sites }} 条 · {{ restorePreview.backup.categories }} 分类 · {{ restorePreview.backup.tags }} 标签 · {{ restorePreview.backup.starred }} 星标 · {{ restorePreview.backup.recycle }} 回收站</span>
      </div>
      <ul class="restore-diff">
        <li v-for="d in restorePreview.added" :key="'a-' + d.id" data-testid="restore-added">新增：{{ d.name }}（{{ d.url }}）</li>
        <li v-for="d in restorePreview.missing" :key="'m-' + d.id" data-testid="restore-missing">缺失：{{ d.name }}（{{ d.url }}）</li>
        <li v-for="d in restorePreview.modified" :key="'u-' + d.id" data-testid="restore-modified">修改：{{ d.name }}</li>
        <li v-for="d in restorePreview.duplicates" :key="'d-' + d.id" data-testid="restore-duplicate">重复：{{ d.name }}（{{ d.url }}）</li>
        <li v-for="d in restorePreview.categoryMissing" :key="'c-' + d.id" data-testid="restore-category-missing">分类已删除：{{ d.name }}</li>
      </ul>
      <div class="restore-actions">
        <button type="button" data-testid="restore-missing-only" :disabled="busy" @click="applyRestore('missing')">仅补缺失</button>
        <button type="button" class="danger" data-testid="restore-full" :disabled="busy" @click="applyRestore('full')">完整恢复</button>
        <button type="button" data-testid="restore-cancel" @click="restorePreview = null">取消</button>
      </div>
    </div>

    <div v-if="preview" class="preview" data-testid="bm-preview-panel">
      <b>预览 {{ preview.fileName }}</b>
      <span>
        {{ preview.siteCount }} 条收藏 · {{ preview.categoryCount }} 个分类 ·
        {{ preview.tagCount }} 个标签 · {{ preview.recycleCount }} 条回收站
      </span>
      <button type="button" data-testid="bm-preview-close" @click="preview = null">关闭预览</button>
    </div>
  </div>
</template>

<style scoped>
.backup-manager { display: flex; flex-direction: column; gap: 10px; }
.bm-head { display: flex; align-items: center; justify-content: space-between; }
.stats { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; font-size: 12px; color: var(--text-2); }
.stats code { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.toolbar input { flex: 1; min-width: 160px; height: 30px; padding: 0 9px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); font: inherit; }
.toolbar select { height: 30px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); font: inherit; }
button { height: 30px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--bg); color: var(--text); cursor: pointer; font: inherit; font-size: 12px; }
button:disabled { opacity: 0.55; cursor: default; }
.message { margin: 0; font-size: 12px; color: var(--status-error); }
.load-failed { padding: 12px; border: 1px solid var(--status-error); border-radius: var(--radius-md); }
.table-wrap { overflow: auto; border: 1px solid var(--border); border-radius: var(--radius-md); }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
td input { width: 140px; height: 26px; padding: 0 6px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); font: inherit; }
.row-actions { display: flex; gap: 4px; }
.empty-cell { text-align: center; color: var(--text-2); height: auto; padding: 28px 12px; overflow: visible; white-space: normal; border-bottom: none; }
.preview { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; color: var(--text-2); }
.restore-preview { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--status-warning, var(--border)); border-radius: var(--radius-md); font-size: 12px; }
.restore-counts { display: flex; flex-direction: column; gap: 2px; color: var(--text-2); }
.restore-diff { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 180px; overflow: auto; }
.restore-actions { display: flex; gap: 8px; }
button.danger { border-color: var(--status-error); color: var(--status-error); }
</style>
