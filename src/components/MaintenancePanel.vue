<script setup lang="ts">
import { onMounted, ref } from 'vue'
import * as api from '../api'
import { useAppStore } from '../store/app'
import type { IntegrityIssue, IntegrityReport } from '../types'

const emit = defineEmits<{ close: [] }>()
const store = useAppStore()
const report = ref<IntegrityReport | null>(null)
const selected = ref<string[]>([])
const busy = ref(false)
const message = ref('')
const error = ref('')

async function runInspect() {
  busy.value = true
  error.value = ''
  try {
    report.value = await api.inspectIntegrity()
    selected.value = report.value.issues.filter((i: IntegrityIssue) => i.fixable).map((i: IntegrityIssue) => i.code)
    message.value = report.value.ok ? '未发现完整性问题' : `发现 ${report.value.issues.length} 类问题`
  } catch (e) {
    error.value = '检查失败：' + e
  } finally {
    busy.value = false
  }
}

async function applyRepair() {
  if (!selected.value.length) {
    error.value = '请先勾选要修复的项目'
    return
  }
  if (!window.confirm('修复会先为当前收藏库留一份快照，再按勾选修改。继续？')) return
  busy.value = true
  error.value = ''
  try {
    const result = await api.repairIntegrity(selected.value)
    await store.init()
    await runInspect()
    message.value = `已修复 ${result.changed} 处，修复前快照已保留`
  } catch (e) {
    error.value = '修复失败，已保留原库：' + e
  } finally {
    busy.value = false
  }
}

async function cleanIcons() {
  if (!window.confirm('清理未关联的图标缓存？已有备份不受影响。')) return
  busy.value = true
  try {
    const removed = await api.cleanOrphanIcons()
    message.value = `已清理 ${removed} 个无关联图标`
  } catch (e) {
    error.value = '清理失败：' + e
  } finally {
    busy.value = false
  }
}

async function clearCheckHistory() {
  if (!window.confirm('清除检测历史与失败计数？站点状态保留，已有备份不受影响。')) return
  busy.value = true
  try {
    const changed = await api.clearCheckHistory()
    message.value = `已清除 ${changed} 条检测历史`
    await store.init()
  } catch (e) {
    error.value = '清除失败：' + e
  } finally {
    busy.value = false
  }
}

function toggle(code: string) {
  selected.value = selected.value.includes(code)
    ? selected.value.filter((c) => c !== code)
    : [...selected.value, code]
}

onMounted(() => { void runInspect() })
</script>

<template>
  <div class="maintenance" data-testid="maintenance-panel">
    <header class="mt-head">
      <b>维护与修复</b>
      <button type="button" data-testid="mt-close" @click="emit('close')">关闭</button>
    </header>
    <p class="hint">检查只读；修复前会先为当前收藏库留快照。已有备份仍可能包含旧历史。</p>

    <div class="toolbar">
      <button type="button" data-testid="mt-inspect" :disabled="busy" @click="runInspect">重新检查</button>
      <button type="button" data-testid="mt-clean-icons" :disabled="busy" @click="cleanIcons">清理无关联图标</button>
      <button type="button" data-testid="mt-clear-check" :disabled="busy" @click="clearCheckHistory">清除检测历史</button>
    </div>

    <p v-if="message" class="message" data-testid="mt-message">{{ message }}</p>
    <p v-if="error" class="error" data-testid="mt-error">{{ error }}</p>

    <ul v-if="report && report.issues.length" class="issues" data-testid="mt-issues">
      <li v-for="issue in report.issues" :key="issue.code" class="issue">
        <label v-if="issue.fixable" class="issue-check">
          <input
            type="checkbox"
            :checked="selected.includes(issue.code)"
            :data-testid="`mt-issue-${issue.code}`"
            @change="toggle(issue.code)"
          />
        </label>
        <div class="issue-body">
          <b>{{ issue.title }}</b>
          <span>{{ issue.detail }}</span>
        </div>
        <span class="issue-count">×{{ issue.count }}</span>
      </li>
    </ul>
    <p v-else-if="report" class="ok" data-testid="mt-ok">完整性检查通过</p>

    <div class="actions">
      <button
        type="button"
        class="primary"
        data-testid="mt-repair"
        :disabled="busy || !selected.length"
        @click="applyRepair"
      >修复选中项</button>
    </div>
  </div>
</template>

<style scoped>
.maintenance { display: flex; flex-direction: column; gap: 10px; }
.mt-head { display: flex; align-items: center; justify-content: space-between; }
.hint { margin: 0; font-size: 12px; color: var(--text-2); }
.toolbar, .actions { display: flex; gap: 8px; flex-wrap: wrap; }
button { height: 30px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--bg); color: var(--text); cursor: pointer; font: inherit; font-size: 12px; }
button:disabled { opacity: 0.55; cursor: default; }
button.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-ink, #fff); }
.message { margin: 0; font-size: 12px; color: var(--status-ok); }
.error { margin: 0; font-size: 12px; color: var(--status-error); }
.issues { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.issue { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12px; }
.issue-check { display: flex; align-items: center; }
.issue-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.issue-body span { color: var(--text-2); word-break: break-word; }
.issue-count { color: var(--status-error); white-space: nowrap; }
.ok { margin: 0; font-size: 12px; color: var(--status-ok); }
</style>