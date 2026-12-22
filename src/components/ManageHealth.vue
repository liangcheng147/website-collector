<script setup lang="ts">
import { computed } from 'vue'
import { NButton, NInput } from 'naive-ui'
import { useAppStore } from '../store/app'
import { formatCheckTime } from '../utils/siteFormat'

const props = defineProps<{ search: string }>()
const emit = defineEmits<{ (e: 'update:search', v: string): void; (e: 'dead-cleanup'): void }>()
const store = useAppStore()

const searchText = computed({
  get: () => props.search,
  set: (v: string) => emit('update:search', v),
})

const statusLabels: Record<string, string> = {
  dead: '失效',
  error: '页面异常',
  restricted: '访问受限',
}

const rows = computed(() => {
  const q = props.search.trim().toLowerCase()
  return store.data.sites
    .filter(s => s.status === 'dead' || s.status === 'error' || s.status === 'restricted')
    .filter(s => !q || s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q) || (s.checkReason ?? '').toLowerCase().includes(q))
})

function checkAll() { void store.checkAll() }
</script>

<template>
  <div class="manage-page" data-testid="manage-health">
    <div class="manage-toolbar">
      <n-input v-model:value="searchText" class="manage-search" data-testid="manage-search" placeholder="搜索异常站点" clearable />
      <n-button size="small" type="primary" data-testid="health-check-all" :disabled="store.checking" @click="checkAll">
        {{ store.checking ? '检测中…' : '检测全部' }}
      </n-button>
      <n-button size="small" type="error" data-testid="health-cleanup" :disabled="!store.deadCount" @click="emit('dead-cleanup')">失效清理…</n-button>
      <span class="manage-summary">{{ rows.length }} 个异常站点 · {{ store.deadCount }} 个失效</span>
    </div>
    <div class="manage-table-wrap">
      <table class="manage-table" data-testid="health-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>链接</th>
            <th>状态</th>
            <th>原因</th>
            <th>检测时间</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in rows" :key="s.id" :data-site-id="s.id">
            <td class="name-cell">{{ s.name }}</td>
            <td class="muted link-cell" :title="s.url">{{ s.url }}</td>
            <td><span class="status" :class="s.status === 'dead' ? 'dead' : s.status === 'error' ? 'error' : 'restricted'"><span class="dot" />{{ statusLabels[s.status] }}</span></td>
            <td class="muted">{{ s.checkReason || '—' }}</td>
            <td class="muted">{{ formatCheckTime(s.lastCheck) }}</td>
          </tr>
          <tr v-if="!rows.length"><td colspan="5" class="empty">没有异常站点</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
