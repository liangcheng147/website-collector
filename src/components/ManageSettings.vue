<script setup lang="ts">
import { computed } from 'vue'
import { NButton } from 'naive-ui'
import { useAppStore } from '../store/app'

const emit = defineEmits(['settings'])
const store = useAppStore()

const summary = computed(() => [
  `主题：${store.settings.theme} / ${store.settings.palette}`,
  `缩放：${store.settings.zoom}%`,
  `自动检测：${store.settings.autoCheck ? `每 ${store.settings.checkInterval} 分钟` : '关闭'}`,
  `备份保留：${store.settings.backupLimit ?? 30} 份`,
  `数据目录：${store.location.dir || '未读取'}`,
])
</script>

<template>
  <div class="manage-page" data-testid="manage-settings">
    <div class="manage-toolbar">
      <span class="manage-summary">设置与数据</span>
      <n-button size="small" type="primary" data-testid="settings-open" @click="emit('settings')">打开设置</n-button>
    </div>
    <div class="manage-settings-body">
      <p v-for="line in summary" :key="line" class="muted">{{ line }}</p>
    </div>
  </div>
</template>
