<script setup lang="ts">
import { statusLabels } from '../services/health'
import CheckDetail from './CheckDetail.vue'
import { computed } from 'vue'
import { ShieldCheck, ShieldQuestion } from 'lucide-vue-next'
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
  (e: 'add'): void
}>()
const store = useAppStore()

const searchText = computed({
  get: () => props.search,
  set: (v: string) => emit('update:search', v),
})


// 已忽略的「待检测」属于未检测而不是异常，不计入异常列表；已忽略的其它状态仍列出以便取消忽略
const abnormal = computed(() => store.data.sites.filter(s =>
  s.status === 'dead' || s.status === 'error' || s.status === 'restricted' || s.status === 'suspect'
  || s.checkEvidence?.verdict === 'incomplete' || (s.checkIgnored && s.status !== 'unknown'),
))
const abnormalCount = computed(() => abnormal.value.filter(s => !s.checkIgnored).length)
const deadCount = computed(() => store.data.sites.filter(s => s.status === 'dead').length)

/** 未检测且未被忽略的站点：只有这些可以按 recheckIds 精确检测。 */
const checkableUnknown = computed(() =>
  store.data.sites.filter(s => s.status === 'unknown' && !s.checkIgnored),
)
/** 未检测但已被忽略的站点：不能启动检测，需要先调整忽略范围。 */
const ignoredUnknown = computed(() =>
  store.data.sites.filter(s => s.status === 'unknown' && s.checkIgnored),
)

const rows = computed(() => {
  const q = props.search.trim().toLowerCase()
  return abnormal.value.filter(s => {
    if (!q) return true
    return s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q) || (s.checkReason ?? '').toLowerCase().includes(q)
  })
})

type EmptyScenario =
  | 'empty-library'
  | 'checking'
  | 'check-failed'
  | 'no-match'
  | 'never-checked'
  | 'partial'
  | 'all-ignored'
  | 'clean'

const emptyScenario = computed<EmptyScenario>(() => {
  if (!store.data.sites.length) return 'empty-library'
  if (store.checking) return 'checking'
  if (store.connectivityError) return 'check-failed'
  // 搜索把异常列表过滤空了：先于“从未检测”等库状态
  if (props.search.trim() && !rows.value.length) return 'no-match'
  if (checkableUnknown.value.length) {
    // 从未检测：所有站点都还是 unknown
    return checkableUnknown.value.length === store.data.sites.length ? 'never-checked' : 'partial'
  }
  if (ignoredUnknown.value.length) return 'all-ignored'
  return 'clean'
})

const emptyIcon = computed(() => (emptyScenario.value === 'clean' ? ShieldCheck : ShieldQuestion))
const emptyTitle = computed(() => {
  switch (emptyScenario.value) {
    case 'empty-library': return '暂无收藏网站'
    case 'checking': return '正在检测链接'
    case 'check-failed': return '无法完成链接检测'
    case 'no-match': return '没有符合条件的站点'
    case 'never-checked': return '尚未进行链接检测'
    case 'partial': return `还有 ${checkableUnknown.value.length} 个站点未检测`
    case 'all-ignored': return `还有 ${ignoredUnknown.value.length} 个站点未检测`
    case 'clean': return '暂未发现异常链接'
    default: return ''
  }
})
const emptyHint = computed(() => {
  switch (emptyScenario.value) {
    case 'empty-library': return '添加第一个网站后即可开始检测链接健康'
    case 'checking': {
      const p = store.progress
      return p.total > 0 ? `已检测 ${p.done} / ${p.total}` : '正在准备检测'
    }
    case 'check-failed': return '网络或访问受限导致检测中断，可稍后按上次范围重试'
    case 'no-match': return '换个关键词，或清除搜索查看全部异常站点'
    case 'never-checked': return '检测后将在此列出失效、异常、待确认的站点'
    case 'partial': return `当前未发现异常，检测结果可能不完整${ignoredUnknown.value.length ? `；另有 ${ignoredUnknown.value.length} 个未检测站点已忽略` : ''}`
    case 'all-ignored': return '未检测站点已全部忽略，请调整忽略范围后再检测'
    case 'clean': return '最近一次检测未发现失效、异常或待确认的站点'
    default: return ''
  }
})
const emptyActionLabel = computed(() => {
  switch (emptyScenario.value) {
    case 'empty-library': return '添加网站'
    case 'check-failed': return '按上次范围重试'
    case 'no-match': return '清除搜索'
    case 'never-checked': return '开始检测'
    case 'partial': return '检测未检测站点'
    case 'all-ignored': return '取消忽略并检测'
    case 'clean': return '重新检测'
    default: return ''
  }
})

function runEmptyAction() {
  switch (emptyScenario.value) {
    case 'empty-library': emit('add'); return
    case 'check-failed': void store.retryLastScope(); return
    case 'no-match': searchText.value = ''; return
    case 'never-checked':
    case 'partial': void store.recheckIds(checkableUnknown.value.map(s => s.id)); return
    case 'all-ignored': {
      // 只取消这些未检测站点的忽略，然后精确检测它们，不启动全量
      const ids = ignoredUnknown.value.map(s => s.id)
      for (const s of ignoredUnknown.value) {
        if (s.checkIgnored) store.toggleCheckIgnored(s.id)
      }
      void store.recheckIds(ids)
      return
    }
    case 'clean': {
      const ids = store.data.sites.filter(s => !s.checkIgnored).map(s => s.id)
      void store.recheckIds(ids)
      return
    }
    default: return
  }
}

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
      <n-button size="small" type="error" data-testid="health-cleanup" :disabled="!deadCount || store.checking || store.checkingConnection" @click="emit('dead-cleanup')">失效清理…</n-button>
      <span class="manage-summary">{{ abnormalCount }} 个异常 · {{ deadCount }} 个失效</span>
      <span v-if="store.checking" class="manage-summary" data-testid="health-progress">
        检测中 {{ store.progress.done }} / {{ store.progress.total }}
        <span v-if="store.pendingVerifications"> · 待复核 {{ store.pendingVerifications }}</span>
      </span>
    </div>
    <div class="manage-table-wrap">
      <table class="manage-table" data-testid="health-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>分类</th>
            <th>状态</th>
            <th>原因</th>
            <th class="num">原链接</th>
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
            <td class="num">{{ s.checkEvidence?.pageStatus ?? '—' }}</td>
            <td class="muted">{{ formatCheckTime(s.lastCheck) }}</td>
            <td class="actions">
              <n-popover trigger="click">
                <template #trigger><button class="icon" aria-label="检测详情">详情</button></template>
                <div class="history-list" data-testid="health-history">
                  <CheckDetail :site="s" />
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
          <tr v-if="!rows.length" class="health-empty-row">
            <td colspan="7" class="health-empty-cell" data-testid="health-empty-cell">
              <EmptyState
                :icon="emptyIcon"
                :title="emptyTitle"
                :hint="emptyHint"
                data-testid="health-empty"
              >
                <n-button
                  v-if="emptyActionLabel"
                  size="small"
                  :type="emptyScenario === 'empty-library' ? 'primary' : 'default'"
                  :disabled="store.checking"
                  :data-testid="'health-empty-' + emptyScenario"
                  @click="runEmptyAction"
                >
                  {{ emptyActionLabel }}
                </n-button>
              </EmptyState>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
