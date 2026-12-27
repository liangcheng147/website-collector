<script setup lang="ts">
import { statusLabels } from '../services/health'
import { computed, ref, watch } from 'vue'
import { CopyCheck } from 'lucide-vue-next'
import { NButton, NInput, NModal, NRadio, NRadioGroup, NSelect, NText, useDialog } from 'naive-ui'
import { useAppStore, DUPLICATE_TAG } from '../store/app'
import EmptyState from './EmptyState.vue'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import { formatCheckTime } from '../utils/siteFormat'
import type { DuplicateGroup, Site, SiteStatus } from '../types'

const store = useAppStore()
let dialog: ReturnType<typeof useDialog> | null = null
try { dialog = useDialog() } catch { dialog = null }
const search = ref('')
const filter = ref<'all' | 'exact' | 'suspect' | 'ignored'>('all')
const collapsed = ref<Set<string>>(new Set())
const keep = ref<Record<string, string>>({})
const mergeState = ref<{ group: DuplicateGroup; preview: NonNullable<ReturnType<typeof store.previewDuplicateMerge>> } | null>(null)
const mergeName = ref('')
const mergeNote = ref('')
let previewMembers = ''
const mergeCategory = ref<string | null>(null)


const groups = computed(() => {
  const q = search.value.trim().toLowerCase()
  return store.duplicateGroups.filter((g) => {
    if (filter.value === 'ignored' && !g.ignored) return false
    if (filter.value === 'exact' && g.class !== 'exact') return false
    if (filter.value === 'suspect' && g.class !== 'suspect') return false
    if (!q) return true
    return g.key.toLowerCase().includes(q) || g.sites.some(s => s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q))
  })
})

const summary = computed(() => {
  const all = store.duplicateGroups
  const sites = all.reduce((n, g) => n + g.sites.length, 0)
  const reducible = all.reduce((n, g) => n + g.sites.length - 1, 0)
  return `共 ${all.length} 组 · ${sites} 条 · 可减少 ${reducible}`
})
function rescan() {
  store.rescanDuplicates()
}

const categoryOptions = computed(() => [
  { label: '（未分类）', value: '' },
  ...store.flatCategories.map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })),
])

watch(groups, (list) => {
  for (const g of list) {
    const current = keep.value[g.key]
    if (!current || !g.sites.some(s => s.id === current)) keep.value[g.key] = recommendedId(g)
  }
}, { immediate: true })

function recommendedId(g: DuplicateGroup) { return store.recommendedKeepId(g) }
function keepId(g: DuplicateGroup) { return keep.value[g.key] || recommendedId(g) }
function toggleCollapse(key: string) {
  const next = new Set(collapsed.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsed.value = next
}
function expandAll() { collapsed.value = new Set() }
function collapseAll() { collapsed.value = new Set(groups.value.map(g => g.key)) }
function categoryName(s: Site) {
  return store.flatCategories.find(c => c.id === s.categoryId)?.name ?? '未分类'
}
function statusLabel(status: SiteStatus) { return statusLabels[status] ?? status }
function toggleIgnore(g: DuplicateGroup) {
  if (g.ignored) store.unignoreDuplicateGroup(g.signature)
  else store.ignoreDuplicateGroup(g.signature)
}
async function resolveGroup(g: DuplicateGroup) {
  const keepIdValue = keepId(g)
  const rest = g.sites.filter(s => s.id !== keepIdValue)
  if (!rest.length) return
  const run = () => { void store.resolveDuplicateGroupAsync(g.key, keepIdValue) }
  if (rest.length <= 1 || !dialog) { await run(); return }
  const starred = rest.filter(s => s.starred).length
  dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '移入回收站',
    content: `确定将同组中其余 ${rest.length} 个网站移入回收站？其中 ${starred} 个已加星标。可在回收站恢复，也可按 Ctrl+Z 撤销。`,
    positiveText: '移入回收站',
    negativeText: '取消',
    onPositiveClick: () => { void store.resolveDuplicateGroupAsync(g.key, keepIdValue) },
  })
}
function openMerge(g: DuplicateGroup) {
  const preview = store.previewDuplicateMerge(g.key, keepId(g))
  if (!preview) return
  mergeState.value = { group: g, preview }
  previewMembers = JSON.stringify(g.sites)
  mergeNote.value = preview.merged.note
  mergeName.value = preview.merged.name
  mergeCategory.value = preview.merged.categoryId
}
async function confirmMerge() {
  if (!mergeState.value) return
  const { group, preview } = mergeState.value
  const live = store.duplicateGroups.find(g => g.key === group.key)
  if (!live?.sites.includes(preview.keeper) || JSON.stringify(live.sites) !== previewMembers) {
    store.flash('收藏已变化，请重新预览', 5000, 'warning')
    mergeState.value = null
    return
  }
  const saved = await store.mergeDuplicateGroup(group.key, preview.keeper.id, {
    name: mergeName.value.trim(), categoryId: mergeCategory.value || null, note: mergeNote.value,
  })
  if (saved) mergeState.value = null
}
function markGroup(g: DuplicateGroup) { store.markDuplicateGroup(g.key) }
async function mergeRecommended() {
  const entries = store.duplicateGroups
    .filter(g => g.class === 'exact' && !g.ignored)
    .map(g => ({ key: g.key, keepId: recommendedId(g) }))
  if (!entries.length) return
  const run = () => store.mergeDuplicateGroups(entries)
  if (!dialog) { await run(); return }
  const affected = store.duplicateGroups
    .filter(g => g.class === 'exact' && !g.ignored)
    .reduce((n, g) => n + g.sites.length - 1, 0)
  dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '批量合并重复项',
    content: `确定合并 ${entries.length} 个确定重复分组，将 ${affected} 条记录移入回收站？合并会保留标签并集与备注。`,
    positiveText: '合并',
    negativeText: '取消',
    onPositiveClick: () => { void run() },
  })
}
function markExact() {
  const ids = store.duplicateGroups
    .filter(g => g.class === 'exact' && !g.ignored)
    .flatMap(g => g.sites.map(s => s.id))
  if (ids.length) store.addTagsToSites(ids, [DUPLICATE_TAG])
}
</script>

<template>
  <div class="manage-page" data-testid="manage-duplicates">
    <div class="manage-toolbar">
      <n-input v-model:value="search" class="manage-search" data-testid="duplicate-search" placeholder="搜索重复链接" clearable />
      <n-select v-model:value="filter" class="manage-filter" data-testid="duplicate-filter" :options="[
        { label: '全部', value: 'all' },
        { label: '确定重复', value: 'exact' },
        { label: '疑似重复', value: 'suspect' },
        { label: '已忽略', value: 'ignored' },
      ]" />
      <n-button size="small" type="primary" data-testid="duplicate-merge-recommended" @click="mergeRecommended">推荐合并确定组</n-button>
      <n-button size="small" data-testid="duplicate-mark-exact" @click="markExact">标记确定组</n-button>
      <n-button size="small" @click="expandAll">全部展开</n-button>
      <n-button size="small" @click="collapseAll">全部折叠</n-button>
      <span class="manage-summary">{{ summary }}</span>
    </div>
    <div class="manage-table-wrap">
      <div v-if="!groups.length" class="dup-empty">
        <EmptyState :icon="CopyCheck" title="暂无重复链接" hint="系统按规范化网址与疑似规则自动分组，可重新扫描">
          <n-button size="small" data-testid="dup-rescan" @click="rescan">重新扫描</n-button>
        </EmptyState>
      </div>
      <section v-for="g in groups" :key="g.key" class="dup-group" :data-group-key="g.key">
        <div class="dup-head">
          <button class="chev" :aria-label="collapsed.has(g.key) ? '展开' : '折叠'" @click="toggleCollapse(g.key)">{{ collapsed.has(g.key) ? '▸' : '▾' }}</button>
          <span class="dup-url">{{ g.key }}</span>
          <span class="dup-badge" :class="g.class">{{ g.class === 'exact' ? '确定重复' : '疑似重复' }}</span>
          <span v-if="g.ignored" class="dup-badge ignored">已忽略</span>
          <span class="dup-count">{{ g.sites.length }} 条 · 可减少 {{ g.sites.length - 1 }}</span>
          <n-button size="tiny" quaternary @click="toggleIgnore(g)">{{ g.ignored ? '取消忽略' : '忽略' }}</n-button>
        </div>
        <div v-if="!collapsed.has(g.key)" class="dup-body">
          <n-radio-group v-model:value="keep[g.key]" class="dup-radios">
            <div v-for="s in g.sites" :key="s.id" class="dup-site" :class="{ recommended: recommendedId(g) === s.id }">
              <n-radio :value="s.id" :aria-label="s.name" />
              <div class="dup-meta">
                <div class="dup-line">
                  <b>{{ s.name }}</b>
                  <span v-if="s.starred" class="star">★</span>
                  <span v-if="recommendedId(g) === s.id" class="rec">推荐保留</span>
                </div>
                <div class="dup-raw">{{ s.url }}</div>
                <div class="dup-sub">{{ categoryName(s) }} · {{ statusLabel(s.status) }} · 访问 {{ s.visits ?? 0 }} · {{ s.lastVisit ? formatCheckTime(s.lastVisit) : '未访问' }}</div>
                <div v-if="s.tags.length" class="dup-tags">#{{ s.tags.join(' #') }}</div>
                <div v-if="s.note" class="dup-note">{{ s.note }}</div>
              </div>
            </div>
          </n-radio-group>
          <div class="actions">
            <n-button size="small" @click="resolveGroup(g)">保留所选</n-button>
            <n-button size="small" secondary @click="openMerge(g)">合并预览</n-button>
            <n-button size="small" quaternary @click="markGroup(g)">标记整组</n-button>
          </div>
        </div>
      </section>
    </div>

    <n-modal
      v-if="mergeState"
      :show="true"
      preset="card"
      title="合并预览"
      to="body"
      :mask-closable="true"
      :close-on-esc="true"
      :trap-focus="true"
      :auto-focus="true"
      :style="{ width: 'min(720px, 92%)' }"
      data-testid="modal-duplicate-merge"
      @update:show="mergeState = null"
    >
      <div class="modal-content">
        <p class="muted" data-testid="duplicate-merge-preview">
          合并前 {{ mergeState.group.sites.length }} 条，合并后 1 条，待回收 {{ mergeState.preview.recycleCount }} 条。
        </p>
        <label>名称</label>
        <n-input v-model:value="mergeName" data-testid="duplicate-merge-name" />
        <label>分类</label>
        <n-select v-model:value="mergeCategory" :options="categoryOptions" data-testid="duplicate-merge-category" />
        <label>合并备注（{{ mergeNote.length }}/200）</label>
        <n-input v-model:value="mergeNote" type="textarea" data-testid="duplicate-merge-note" />
        <n-text v-if="mergeNote.length > 200" type="warning">请将备注精简到 200 字以内，原内容未被截断。</n-text>
        <p v-if="mergeState.preview.skipped.length" class="muted">跳过：{{ mergeState.preview.skipped.join('、') }}</p>
        <n-text depth="3">原网址取所选完整值；标签并集，备注去重保留，任一星标保留，访问次数相加。</n-text>
      </div>
      <template #footer>
        <div class="actions modal-footer">
          <n-button @click="mergeState = null">取消</n-button>
          <n-button type="primary" :disabled="!mergeName.trim() || mergeNote.length > 200" data-testid="duplicate-merge-confirm" @click="confirmMerge">确认合并</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<style scoped>
.dup-group { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 10px 12px; margin: 10px 14px; background: var(--panel); }
.dup-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dup-url { font-family: var(--mono); font-size: 12px; color: var(--text); word-break: break-all; flex: 1; min-width: 160px; }
.dup-badge { font-size: 11px; padding: 1px 6px; border-radius: var(--radius-full); background: var(--primary-t); color: var(--primary); }
.dup-badge.suspect { background: color-mix(in srgb, var(--status-suspect) 14%, transparent); color: var(--status-suspect); }
.dup-badge.ignored { background: var(--hover); color: var(--text-2); }
.dup-count { font-size: 12px; color: var(--text-2); }
.dup-body { margin-top: 8px; }
.dup-radios { display: flex; flex-direction: column; gap: 4px; }
.dup-site { display: flex; align-items: flex-start; gap: 8px; padding: 6px; border-radius: var(--radius-sm); }
.dup-site.recommended { background: var(--primary-t); }
.dup-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.dup-line { display: flex; align-items: center; gap: 6px; }
.dup-raw, .dup-sub, .dup-tags, .dup-note { font-size: 12px; color: var(--text-2); word-break: break-all; }
.star { color: var(--status-star); }
.rec { font-size: 11px; color: var(--primary); }
.actions { display: flex; gap: 6px; margin-top: 8px; }
.chev { border: none; background: transparent; color: var(--text-2); cursor: pointer; }
</style>
