<script setup lang="ts">
import { computed } from 'vue'
import { ShieldCheck } from 'lucide-vue-next'
import { NButton, NDropdown, NInput, NPopover } from 'naive-ui'
import type { DropdownOption } from 'naive-ui'
import { useAppStore } from '../store/app'
import EmptyState from './EmptyState.vue'
import { formatCheckTime } from '../utils/siteFormat'
import type { Site, SiteStatus } from '../types'

const props = defineProps<{ search: string }>()
const emit = defineEmits<{
  (e: 'update:search', v: string): void
  (e: 'dead-cleanup'): void
  (e: 'open', site: Site): void
  (e: 'edit', site: Site): void
}>()
const store = useAppStore()

const searchText = computed({
  get: () => props.search,
  set: (v: string) => emit('update:search', v),
})

const statusLabels: Record<string, string> = {
  dead: '失效',
  error: '页面异常',
  restricted: '访问受限',
  suspect: '疑似失效',
  ok: '正常',
  unknown: '待检测',
}

const abnormal = computed(() => store.data.sites.filter(s =>
  s.status === 'dead' || s.status === 'error' || s.status === 'restricted' || s.status === 'suspect' || s.checkIgnored,
))
const abnormalCount = computed(() => abnormal.value.filter(s => !s.checkIgnored).length)
const uncheckedCount = computed(() => store.data.sites.filter(s => s.status === 'unknown').length)
const deadCount = computed(() => store.data.sites.filter(s => s.status === 'dead').length)

const rows = computed(() => {
  const q = props.search.trim().toLowerCase()
  return abnormal.value.filter(s => {
    if (!q) return true
    return s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q) || (s.checkReason ?? '').toLowerCase().includes(q)
  })
})

function categoryName(s: Site) {
  return store.flatCategories.find(c => c.id === s.categoryId)?.name ?? '未分类'
}
function statusClass(status: SiteStatus) {
  return ['ok', 'restricted', 'error', 'dead', 'suspect'].includes(status) ? status : 'pending'
}
function checkAll() { void store.checkAll() }
function recheckRows() { void store.recheckIds(rows.value.map(s => s.id)) }
function rowOptions(s: Site): DropdownOption[] {
  return [
    { label: '复检', key: 'recheck' },
    { label: '标记可访问', key: 'accessible' },
    { label: s.checkIgnored ? '取消忽略' : '忽略', key: 'ignore' },
    { label: '打开', key: 'open' },
    { label: '编辑', key: 'edit' },
  ]
}
function onAction(key: string, s: Site) {
  if (key === 'recheck') void store.recheckIds([s.id])
  else if (key === 'accessible') store.confirmAccessible(s.id)
  else if (key === 'ignore') store.toggleCheckIgnored(s.id)
  else if (key === 'open') emit('open', s)
  else if (key === 'edit') emit('edit', s)
}
</script>

<template>
  <div class="manage-page" data-testid="manage-health">
    <div class="manage-toolbar">
      <n-input v-model:value="searchText" class="manage-search" data-testid="manage-search" placeholder="搜索异常站点" clearable />
      <n-button size="small" type="primary" data-testid="health-check-all" :disabled="store.checking" @click="checkAll">
        {{ store.checking ? '检测中…' : '检测全部' }}
      </n-button>
      <n-button size="small" data-testid="health-recheck" :disabled="store.checking || !rows.length" @click="recheckRows">复检当前筛选</n-button>
      <n-button size="small" type="error" data-testid="health-cleanup" :disabled="!deadCount" @click="emit('dead-cleanup')">失效清理…</n-button>
      <span class="manage-summary">{{ abnormalCount }} 个异常 · {{ deadCount }} 个失效</span>
    </div>
    <div class="manage-table-wrap">
      <table class="manage-table" data-testid="health-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>分类</th>
            <th>状态</th>
            <th>原因</th>
            <th class="num">连续失败</th>
            <th>检测时间</th>
            <th class="actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in rows" :key="s.id" :data-site-id="s.id">
            <td class="name-cell">
              {{ s.name }}
              <span v-if="s.checkIgnored" class="ignored-badge">已忽略</span>
            </td>
            <td class="muted">{{ categoryName(s) }}</td>
            <td><span class="status" :class="statusClass(s.status)"><span class="dot" />{{ statusLabels[s.status] }}</span></td>
            <td class="muted">{{ s.checkReason || '—' }}</td>
            <td class="num">{{ s.consecutiveFailures ?? 0 }}</td>
            <td class="muted">{{ formatCheckTime(s.lastCheck) }}</td>
            <td class="actions">
              <n-popover trigger="click">
                <template #trigger><button class="icon" aria-label="检测详情">详情</button></template>
                <div class="history-list" data-testid="health-history">
                  <div v-for="h in s.checkHistory ?? []" :key="h.at" class="history-row">
                    <span>{{ h.at }}</span>
                    <span>{{ statusLabels[h.status] }}</span>
                    <span>{{ h.reason || '—' }}</span>
                    <span v-if="h.httpStatus">HTTP {{ h.httpStatus }}</span>
                    <span v-if="h.responseMs != null">{{ h.responseMs }} ms</span>
                  </div>
                  <div v-if="!s.checkHistory?.length" class="muted">暂无检测详情</div>
                </div>
              </n-popover>
              <n-dropdown :options="rowOptions(s)" @select="key => onAction(key, s)">
                <button class="icon" aria-label="健康操作">⋯</button>
              </n-dropdown>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="7" class="empty">
            <EmptyState
              :icon="ShieldCheck"
              :title="uncheckedCount > 0 ? '还有站点未检测' : '没有异常站点'"
              :hint="uncheckedCount > 0 ? `有 ${uncheckedCount} 个站点尚未检测，结果可能不完整` : '最近一次检测未发现失效、异常或访问受限'"
            >
              <n-button size="small" data-testid="health-check-empty" :disabled="store.checking" @click="checkAll">
                {{ uncheckedCount > 0 ? '检测未检测站点' : '重新检测' }}
              </n-button>
            </EmptyState>
          </td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
