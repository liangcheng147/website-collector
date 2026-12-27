<script setup lang="ts">
import { computed } from 'vue'
import { NButton } from 'naive-ui'
import type { Site } from '../types'
import { homepage } from '../services/health'
import { openLink } from '../api'
import { useAppStore } from '../store/app'

const props = defineProps<{ site: Site }>()
const store = useAppStore()
const root = computed(() => homepage(props.site.url))
const facts = computed(() => props.site.checkEvidence)
const code = computed(() => props.site.checkHistory?.[0]?.httpStatus)
const availability = computed(() => {
  if (facts.value?.reachable === true) return '存活'
  if (facts.value?.reachable === false) return '持续无法连接'
  if (code.value && code.value !== 407) return '有响应，待确认'
  return '待确认'
})
async function openHome() {
  if (!root.value) return
  try { await openLink(root.value) } catch { store.flash('无法打开网站首页') }
}
</script>

<template>
  <section v-if="facts" class="check-detail" aria-label="存活检测详情">
    <div>网站状态 <strong>{{ availability }}</strong></div>
    <div v-if="code">原链接响应 <strong>HTTP {{ code }}</strong>{{ facts.redirected ? '（已跳转）' : '' }}</div>
    <div v-if="facts.homepageStatus">首页响应 <strong>HTTP {{ facts.homepageStatus }}</strong></div>
    <div v-if="facts.browserStatus || facts.browserReason">浏览器复核 <strong>{{ facts.browserStatus ? 'HTTP ' + facts.browserStatus : '' }} {{ facts.browserReason }}</strong></div>
    <div v-if="facts.firstFailureAt">首次连接失败 {{ new Date(facts.firstFailureAt).toLocaleString() }}</div>
    <div class="check-actions">
      <n-button size="tiny" @click="store.openSites([site])">打开原链接</n-button>
      <n-button v-if="root" size="tiny" @click="openHome">访问首页</n-button>
      <n-button size="tiny" :disabled="store.checking || store.checkingConnection" @click="store.checkOne(site.id)">重新检测</n-button>
    </div>
  </section>
</template>

<style scoped>
.check-detail { line-height:1.7; font-size:13px; color:var(--text-2); padding:6px 0; }
.check-detail strong { margin-left:6px; font-weight:500; color:var(--fg); }
.check-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
</style>
