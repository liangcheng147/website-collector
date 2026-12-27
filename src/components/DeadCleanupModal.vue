<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-vue-next'
import { NButton, NCheckbox, NModal, NText, useDialog } from 'naive-ui'
import { useAppStore } from '../store/app'
import * as api from '../api'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import type { Site } from '../types'

const store = useAppStore()
const dialog = useDialog()
const emit = defineEmits(['close'])

const selected = ref<string[]>([])
const preparing = ref(false)
const checking = computed(() => store.checking || store.checkingConnection)
let closed = false
onBeforeUnmount(() => { closed = true })
const deadSites = computed(() => store.data.sites.filter(s => s.status === 'dead'))
const recentCutoff = Date.now() - 30 * 86400_000

function exclusionReason(s: Site): string {
  if (s.checkIgnored) return '已忽略'
  if (s.starred) return '星标'
  if (s.lastVisit && Date.parse(s.lastVisit) >= recentCutoff) return '近 30 天访问'
  const evidence = s.checkEvidence
  const span = Date.parse(evidence?.lastFailureAt ?? '') - Date.parse(evidence?.firstFailureAt ?? '')
  if (!s.lastCheck || s.checkHistory?.[0]?.status !== 'dead' || evidence?.reachable !== false ||
    (s.consecutiveFailures ?? 0) < 3 || !(span >= 86400_000)) return '需要复检'
  return ''
}
const excluded = computed(() => new Map(deadSites.value.map(s => [s.id, exclusionReason(s)])))
const defaultSelected = computed(() => deadSites.value.filter(s => !exclusionReason(s)).map(s => s.id))
const allSelected = computed(() => deadSites.value.length > 0 && deadSites.value.every(s => selected.value.includes(s.id)))
const someSelected = computed(() => selected.value.length > 0 && !allSelected.value)

watch(deadSites, (sites) => {
  const alive = new Set(sites.map(s => s.id))
  selected.value = selected.value.filter(id => alive.has(id))
}, { immediate: true })
onMounted(() => { selected.value = defaultSelected.value })

function toggle(id: string) {
  const i = selected.value.indexOf(id)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(id)
}
function toggleAll() {
  selected.value = allSelected.value ? [] : deadSites.value.map(s => s.id)
}
async function recheck() {
  if (!deadSites.value.length) return
  await store.recheckIds(deadSites.value.map(s => s.id))
  if (store.connectivityError) store.flash('网络不可用，复检已暂停')
  selected.value = selected.value.filter(id => deadSites.value.some(s => s.id === id))
}
async function askTrash() {
  const ids = [...selected.value]
  if (!ids.length || checking.value || preparing.value) return
  const library = store.data
  const generation = store.checkGeneration
  const snapshot = () => JSON.stringify(deadSites.value.filter(s => ids.includes(s.id)))
  const before = snapshot()
  function valid() {
    if (closed) return false
    if (store.data === library && generation === store.checkGeneration && !checking.value &&
        ids.length === selected.value.length && ids.every(id => selected.value.includes(id) &&
          deadSites.value.some(s => s.id === id)) && before === snapshot()) return true
    store.flash('检测状态或清理名单已变化，请重新核对', 5000, 'warning')
    return false
  }
  preparing.value = true
  try { await api.createBackup() }
  catch (e) { store.flash('备份失败，已取消清理：' + e); return }
  finally { preparing.value = false }
  if (!valid()) return
  const starred = store.data.sites.filter(s => ids.includes(s.id) && s.starred).length
  dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '移入回收站',
    content: `确定把选中的 ${ids.length} 个失效站点移入回收站？其中 ${starred} 个已加星标。可在回收站中恢复，也可按 Ctrl+Z 撤销。`,
    positiveText: '移入回收站',
    negativeText: '取消',
    onPositiveClick: () => {
      if (!valid()) return
      store.deleteSites(ids)
      selected.value = []
      if (!store.deadCount) emit('close')
    },
  })
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    :title="`失效清理（${deadSites.length} 项）`"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(520px, 92%)' }"
    data-testid="modal-dead-cleanup"
    @update:show="emit('close')"
  >
    <div class="cleanup">
      <n-text depth="3" class="hint">默认排除星标、近 30 天访问、已忽略和需要复检的站点；复检后重新核对状态与名单。</n-text>
      <div class="cleanup-actions">
        <n-button size="small" :loading="store.checking" data-testid="dead-recheck" @click="recheck"><RefreshCw :size="14" /> 复检失效站点</n-button>
        <n-text depth="3" class="hint">仅确认失效的站点可清理；自动检测不会自动删除。</n-text>
      </div>
      <div v-if="deadSites.length" class="cleanup-head">
        <n-checkbox :checked="allSelected" :indeterminate="someSelected" @update:checked="toggleAll">全选</n-checkbox>
        <span class="muted">共 {{ deadSites.length }} 项 · 已选 {{ selected.length }}</span>
      </div>
      <div v-if="deadSites.length" class="cleanup-list">
        <div
          v-for="s in deadSites"
          :key="s.id"
          class="cleanup-row"
          :class="{ selected: selected.includes(s.id), excluded: !!excluded.get(s.id) }"
        >
          <n-checkbox :checked="selected.includes(s.id)" :aria-label="`选择站点 ${s.name}`" @update:checked="toggle(s.id)" />
          <span class="cleanup-name">{{ s.name }}</span>
          <span class="cleanup-url">{{ s.url }}</span>
          <span v-if="excluded.get(s.id)" class="cleanup-reason">{{ excluded.get(s.id) }}</span>
        </div>
      </div>
      <div v-else class="empty-state">
        <AlertTriangle :size="48" :stroke-width="1.5" class="empty-icon" />
        <b>没有失效站点</b>
        <span class="hint">检测后仍不可达的站点会出现在这里，可批量移入回收站</span>
      </div>
    </div>
    <template #footer>
      <div class="actions modal-footer">
        <n-button @click="emit('close')">关闭</n-button>
        <n-button type="error" :disabled="!selected.length || checking || preparing" data-testid="dead-trash" @click="askTrash"><Trash2 :size="14" /> 移入回收站</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.cleanup { display: flex; flex-direction: column; gap: 10px; }
.cleanup .hint { font-size: 12px; }
.cleanup-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cleanup-head { display: flex; align-items: center; gap: 12px; }
.cleanup-head .muted { font-size: 12px; color: var(--text-2); }
.cleanup-list { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden; }
.cleanup-row { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-bottom: 1px solid var(--border); }
.cleanup-row:last-child { border-bottom: none; }
.cleanup-row.selected { background: var(--primary-t); }
.cleanup-row.excluded { opacity: .72; }
.cleanup-name { font-weight: 600; flex: none; max-width: 34%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cleanup-url { font-size: 12px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.cleanup-reason { flex: none; font-size: 11px; color: var(--text-2); background: var(--hover); border-radius: var(--radius-full); padding: 1px 6px; }
</style>
