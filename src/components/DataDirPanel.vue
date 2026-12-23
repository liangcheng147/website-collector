<script setup lang="ts">
import type { DataLocation, DataMode } from '../types'

const props = defineProps<{ location: DataLocation; busy?: boolean }>()
void props
const emit = defineEmits<{
  choose: [mode: DataMode, dir: string | null]
  reconnect: []
  exit: []
}>()

const MODE_LABEL: Record<DataMode, string> = {
  standard: '标准目录',
  portable: '便携目录',
  custom: '自定义',
}

function formatTime(ms: number): string {
  if (!ms) return '未知'
  try {
    return new Date(ms).toLocaleString()
  } catch {
    return '未知'
  }
}

function pickCandidate(path: string) {
  emit('choose', 'custom', path)
}
</script>

<template>
  <section class="data-dir-panel" data-testid="data-dir-panel">
    <header class="data-dir-head">
      <b>数据目录需要处理</b>
      <span class="status" :data-status="location.status" data-testid="data-dir-status">
        {{ location.status }}
      </span>
    </header>
    <p class="message" data-testid="data-dir-message">{{ location.message }}</p>
    <p class="current">当前目录：<code data-testid="data-dir-current">{{ location.dir }}</code></p>

    <div v-if="location.candidates.length" class="candidates">
      <p class="hint">检测到以下收藏库，请选择要使用的目录：</p>
      <ul>
        <li v-for="c in location.candidates" :key="c.path" class="candidate">
          <code :title="c.path">{{ c.path }}</code>
          <span class="meta">
            {{ c.hasLibrary ? `${c.siteCount} 条 · ${formatTime(c.modifiedMs)}` : '无收藏库' }}
            · {{ MODE_LABEL[c.mode] ?? c.mode }}
          </span>
          <button
            v-if="c.hasLibrary"
            type="button"
            data-testid="data-dir-candidate"
            :disabled="busy"
            @click="pickCandidate(c.path)"
          >使用此目录</button>
        </li>
      </ul>
    </div>

    <div class="modes">
      <button type="button" data-testid="data-dir-standard" :disabled="busy" @click="emit('choose', 'standard', null)">
        使用标准目录
      </button>
      <button type="button" data-testid="data-dir-portable" :disabled="busy" @click="emit('choose', 'portable', null)">
        使用便携目录
      </button>
    </div>

    <footer class="actions">
      <button type="button" data-testid="data-dir-reconnect" :disabled="busy" @click="emit('reconnect')">重连检测</button>
      <button type="button" data-testid="data-dir-exit" @click="emit('exit')">退出应用</button>
    </footer>
  </section>
</template>

<style scoped>
.data-dir-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 12px;
  padding: 14px 16px;
  border: 1px solid var(--status-error);
  border-radius: var(--radius-md);
  background: var(--card-bg);
  color: var(--text);
}
.data-dir-head { display: flex; align-items: center; gap: 10px; }
.status { padding: 1px 8px; border-radius: 999px; background: var(--hover); color: var(--text-2); font-size: 11px; }
.status[data-status='ok'] { color: var(--status-ok); }
.status[data-status='ambiguous'] { color: var(--status-warning, var(--status-error)); }
.message { margin: 0; font-size: 12px; color: var(--status-error); }
.current { margin: 0; font-size: 12px; color: var(--text-2); word-break: break-all; }
.hint { margin: 0 0 6px; font-size: 12px; color: var(--text-2); }
.candidates ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.candidate { display: flex; align-items: center; gap: 10px; font-size: 12px; }
.candidate code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { color: var(--text-2); white-space: nowrap; }
.modes, .actions { display: flex; flex-wrap: wrap; gap: 8px; }
button {
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--bg);
  color: var(--text);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
button:disabled { opacity: 0.55; cursor: default; }
button:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
</style>