<script setup lang="ts">
import { computed, ref } from 'vue'
import * as api from '../api'
import { useAppStore } from '../store/app'
import type { MigrationPlan, MigrationReport } from '../types'

const emit = defineEmits<{ close: [] }>()
const store = useAppStore()

const plan = ref<MigrationPlan | null>(null)
const target = ref('')
const busy = ref(false)
const error = ref('')
const choice = ref<'use-target' | 'merge' | 'reselect'>('merge')
const done = ref<MigrationReport | null>(null)

const statusLabel = computed(() => {
  switch (plan.value?.status) {
    case 'blocked': return '不可迁移'
    case 'needs-choice': return '目标已有库，需要选择'
    case 'ready': return '可以迁移'
    default: return '尚未检测'
  }
})

function formatSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '未知'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function formatTime(ms: number): string {
  if (!ms) return '未知'
  try { return new Date(ms).toLocaleString() } catch { return '未知' }
}

async function pickTarget() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ directory: true })
    if (!path) return
    target.value = String(path)
    await run()
  } catch (e) {
    error.value = '选择目录失败：' + e
  }
}

async function run() {
  if (!target.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    plan.value = await api.previewMigration(target.value.trim())
  } catch (e) {
    plan.value = null
    error.value = '预检失败：' + e
  } finally {
    busy.value = false
  }
}

async function recheck() {
  await run()
}

async function execute() {
  if (!plan.value || plan.value.blocking.length) return
  if (plan.value.status === 'needs-choice' && choice.value === 'reselect') {
    error.value = '请先重新选择目标目录'
    return
  }
  busy.value = true
  error.value = ''
  store.migrating = true
  try {
    done.value = await api.executeMigration(plan.value.targetDir, choice.value === 'use-target' ? 'use-target' : 'merge')
    plan.value = await api.previewMigration(plan.value.targetDir)
  } catch (e) {
    error.value = '迁移失败，已保留源目录：' + e
  } finally {
    store.migrating = false
    busy.value = false
  }
}
</script>

<template>
  <div class="migration" data-testid="migration-panel">
    <header class="migration-head">
      <b>迁移数据位置</b>
      <span class="status" data-testid="migration-status">{{ statusLabel }}</span>
    </header>
    <p class="hint">预检只读取并检查，不会写入、移动或删除任何文件。执行入口在下一阶段提供。</p>

    <div class="target-row">
      <input v-model="target" data-testid="migration-target" placeholder="选择目标文件夹" @keydown.enter="run" />
      <button type="button" data-testid="migration-pick" :disabled="busy" @click="pickTarget">选择文件夹</button>
      <button type="button" data-testid="migration-recheck" :disabled="busy || !target" @click="recheck">重新检测</button>
    </div>

    <p v-if="error" class="error" data-testid="migration-error">{{ error }}</p>

    <template v-if="plan">
      <dl class="summary">
        <div><dt>源目录</dt><dd data-testid="migration-source">{{ plan.sourceDir }}</dd></div>
        <div><dt>目标目录</dt><dd data-testid="migration-target-dir">{{ plan.targetDir }}</dd></div>
        <div><dt>预计大小</dt><dd data-testid="migration-size">{{ formatSize(plan.sourceBytes) }}</dd></div>
        <div><dt>目标剩余空间</dt><dd data-testid="migration-free">{{ formatSize(plan.freeBytes) }}</dd></div>
      </dl>

      <ul class="items" data-testid="migration-items">
        <li v-for="item in plan.items" :key="item.key">
          <span>{{ item.label }}</span>
          <span class="item-meta">
            {{ formatSize(item.bytes) }} · 源{{ item.sourcePresent ? '有' : '无' }} / 目标{{ item.targetPresent ? '有' : '无' }}
          </span>
        </li>
      </ul>

      <div v-if="plan.blocking.length" class="blockers" data-testid="migration-blocking">
        <p v-for="b in plan.blocking" :key="b">{{ b }}</p>
      </div>
      <div v-if="plan.warnings.length" class="warnings" data-testid="migration-warnings">
        <p v-for="w in plan.warnings" :key="w">{{ w }}</p>
      </div>

      <div v-if="plan.targetSummary" class="target-summary" data-testid="migration-target-summary">
        <b>目标已有收藏库</b>
        <span>
          {{ plan.targetSummary.siteCount }} 条收藏 · {{ plan.targetSummary.categoryCount }} 个分类 ·
          {{ plan.targetSummary.tagCount }} 个标签 · {{ plan.targetSummary.backupCount }} 份备份 ·
          修改于 {{ formatTime(plan.targetSummary.modifiedMs) }}
        </span>
        <label class="choice">
          <input v-model="choice" type="radio" value="use-target" data-testid="migration-use-target" />
          使用目标现有库（源库仅做备份，不合并）
        </label>
        <label class="choice">
          <input v-model="choice" type="radio" value="merge" data-testid="migration-merge" />
          预览合并（保留两端，冲突按现有重复策略处理）
        </label>
        <label class="choice">
          <input v-model="choice" type="radio" value="reselect" data-testid="migration-reselect" />
          重新选择目标
        </label>
      </div>
    </template>

    <footer class="actions">
      <button type="button" data-testid="migration-close" @click="emit('close')">关闭</button>
      <button
        type="button"
        class="primary"
        data-testid="migration-execute"
        :disabled="busy || !plan || !!plan.blocking.length || choice === 'reselect'"
        @click="execute"
      >{{ busy ? '迁移中…' : '执行迁移' }}</button>
    </footer>
    <p v-if="done" class="done" data-testid="migration-done">
      已迁移 {{ done.siteCount }} 条收藏到 {{ done.targetDir }}；源目录 {{ done.sourceDir }} 已保留。
    </p>
  </div>
</template>

<style scoped>
.migration { display: flex; flex-direction: column; gap: 10px; padding: 4px 0; }
.migration-head { display: flex; align-items: center; gap: 10px; }
.status { padding: 1px 8px; border-radius: 999px; background: var(--hover); color: var(--text-2); font-size: 11px; }
.hint { margin: 0; font-size: 12px; color: var(--text-2); }
.target-row { display: flex; gap: 8px; align-items: center; }
.target-row input { flex: 1; min-width: 0; height: 30px; padding: 0 9px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); font: inherit; }
button { height: 30px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--bg); color: var(--text); cursor: pointer; font: inherit; font-size: 12px; }
button:disabled { opacity: 0.55; cursor: default; }
.error { margin: 0; font-size: 12px; color: var(--status-error); }
.summary { display: grid; gap: 4px; margin: 0; font-size: 12px; }
.summary div { display: flex; gap: 10px; }
.summary dt { flex: none; width: 84px; color: var(--text-2); }
.summary dd { margin: 0; min-width: 0; word-break: break-all; }
.items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.items li { display: flex; justify-content: space-between; gap: 10px; }
.item-meta { color: var(--text-2); }
.blockers, .warnings { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: var(--radius-md); font-size: 12px; }
.blockers { border: 1px solid var(--status-error); color: var(--status-error); }
.warnings { border: 1px solid var(--status-warning, var(--border)); color: var(--text-2); }
.blockers p, .warnings p { margin: 0; }
.target-summary { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; }
.target-summary span { color: var(--text-2); }
.choice { display: flex; align-items: center; gap: 6px; }
.actions { display: flex; justify-content: flex-end; gap: 8px; }
button.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-ink, #fff); }
.done { margin: 0; font-size: 12px; color: var(--status-ok); }
</style>