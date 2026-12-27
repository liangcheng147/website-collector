<script setup lang="ts">
import { statusLabels } from '../services/health'
import CheckDetail from './CheckDetail.vue'
import { NModal, NText } from 'naive-ui'
import type { Site } from '../types'

defineProps<{ site: Site }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    title="网站信息"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(520px, 92%)' }"
    data-testid="modal-site-detail"
    @update:show="emit('close')"
  >
    <div class="site-detail">
      <b>{{ site.name }}</b>
      <p>{{ site.url }}</p>
      <p v-if="site.note">{{ site.note }}</p>
      <p>添加时间 {{ site.createdAt ? new Date(site.createdAt).toLocaleString() : '—' }}</p>
      <p>修改时间 {{ site.updatedAt ? new Date(site.updatedAt).toLocaleString() : '—' }}</p>
      <p>最近访问 {{ site.lastVisit ? new Date(site.lastVisit).toLocaleString() : '—' }} · {{ site.visits || 0 }} 次</p>
      <p>检测结果 {{ statusLabels[site.status] ?? site.status }} {{ site.checkReason || '' }} {{ site.responseMs != null ? site.responseMs + ' ms' : '' }}</p>
      <CheckDetail :site="site" />
      <n-text depth="3" class="hint">右键菜单与行尾菜单共用这份信息。</n-text>
    </div>
  </n-modal>
</template>

<style scoped>
.site-detail { overflow-wrap: anywhere; line-height: 2; }
.site-detail p { margin: 0; }
.hint { font-size: 12px; }
</style>
