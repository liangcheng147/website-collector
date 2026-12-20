<script setup lang="ts">
import { NTag } from 'naive-ui'
import { Square, AlertTriangle } from 'lucide-vue-next'
import { useAppStore } from '../store/app'
const store = useAppStore()
</script>

<template>
  <footer class="statusbar">
    <span>
      共 {{ store.data.sites.length }} 个
      <template v-if="store.filteredSites.length !== store.data.sites.length">
        · 当前 {{ store.filteredSites.length }} 个
      </template>
    </span>
    <n-tag type="error" size="small" round :bordered="false">失效 {{ store.deadCount }}</n-tag>
    <span>未检测 {{ store.data.sites.filter(s => s.status === 'unknown').length }}</span>
    <span>上次检测 {{ store.lastCheckTime }}</span>
    <span v-if="store.checking">检测中 {{ store.progress.done }}/{{ store.progress.total }}</span>
    <span v-else-if="store.cancelled"><Square :size="12" /> 已手动停止（测了 {{ store.progress.done }}/{{ store.progress.total }}）</span>
    <span v-if="store.location.isFallback" class="pending-hint"><AlertTriangle :size="12" /> 数据已存系统目录（安装位置无写入权限）</span>
    <span v-if="store.connectivityError" class="pending-hint"><AlertTriangle :size="12" /> 网络似乎断开，检测已中止</span>
    <button v-if="store.saveError" class="retry" :title="store.saveError" @click="store.persist()">未保存 · 点击重试</button>
    <span v-else-if="!store.loadError" class="saved">{{ store.saving ? '保存中…' : '已保存' }}</span>
    <span v-if="store.flashMsg" class="flash-ok">{{ store.flashMsg }}</span>
  </footer>
</template>
<style scoped>
.statusbar { flex-wrap:wrap; gap:4px 12px; }
.saved,.retry { margin-left:auto; }
.retry { color:var(--danger); height:24px; }
</style>
