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
const code = computed(() => facts.value?.pageStatus ?? props.site.checkHistory?.[0]?.httpStatus)
const renderHint = computed(() => {
  switch (facts.value?.browserKind ?? facts.value?.kind) {
    case 'rendered': return '已显示有效内容'
    case 'challenge': return '需要验证，尚未确认正文'
    case 'challengePending': return '疑似安全验证，尚未确认正文'
    case 'login': return '需要登录，尚未确认正文'
    case 'membership': return '需要会员权限，尚未确认正文'
    case 'access': return '网站限制访问，尚未确认正文'
    case 'missing': case 'soft404': return '原页面可能已删除'
    case 'maintenance': return '原站正在维护'
    case 'tls': return '证书或加密连接异常'
    case 'loading': return '加载未完成'
    case 'empty': return '未显示有效内容'
    case 'shell': case 'unverified': return '尚未确认'
    default: return ''
  }
})
const availability = computed(() => {
  if (facts.value?.verdict === 'outage') return '推定失效 · 本次全站不可用'
  if (facts.value?.verdict === 'gone') return '失效 · 原站已关闭或被替换'
  if (facts.value?.verdict === 'incomplete' && facts.value.confirmedAt)
    return '上次' + (props.site.status === 'ok' ? '存活' : '失效') + ' · ' + new Date(facts.value.confirmedAt).toLocaleString()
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
    <div v-if="facts.pageReason && facts.pageReason !== 'HTTP ' + code">原链接说明 {{ facts.pageReason }}</div>
    <div v-if="facts.redirectEntry">跳转入口 {{ facts.redirectEntry }}
      <n-button v-if="facts.verdict === 'incomplete' && facts.trustedEntry !== facts.redirectEntry"
        size="tiny" @click="store.confirmAccessible(site.id, facts.redirectEntry)">确认是原站新址</n-button>
    </div>
    <div v-if="facts.attempts && (facts.attempts > 1 || (facts.homepageAttempts ?? 0) > 1)">
      HTTP 请求次数 · 原链接 {{ facts.attempts }} · 首页 {{ facts.homepageAttempts ?? 0 }}
    </div>
    <div v-if="facts.homepageStatus">首页响应 <strong>HTTP {{ facts.homepageStatus }}</strong></div>
    <div v-if="facts.homepageBrowserKind">首页复核 {{ facts.homepageEngine }}
      <strong v-if="facts.homepageBrowserStatus">HTTP {{ facts.homepageBrowserStatus }}</strong>
      {{ facts.homepageBrowserReason }}
    </div>
    <div v-if="facts.browserStatus || facts.browserReason">
      浏览器复核 {{ facts.browserEngine }}
      <strong>{{ facts.browserStatus ? 'HTTP ' + facts.browserStatus : '' }} {{ facts.browserRedirected ? '（已跳转）' : '' }}
        {{ renderHint && facts.browserStatus ? '' : facts.browserReason }}</strong>
      <span v-if="facts.browserMs != null"> · {{ (facts.browserMs / 1000).toFixed(2) }} 秒</span>
    </div>
    <div v-if="facts.challengeProvider">验证服务 <strong>{{ facts.challengeProvider }}</strong></div>
    <div v-if="renderHint">页面内容 <strong>{{ renderHint }}</strong></div>
    <div v-if="facts.firstFailureAt">首次连接失败 {{ new Date(facts.firstFailureAt).toLocaleString() }}</div>
    <div class="check-actions">
      <n-button size="tiny" @click="store.openSites([site])">打开原链接</n-button>
      <n-button v-if="root" size="tiny" @click="openHome">访问首页</n-button>
      <n-button size="tiny" :disabled="store.checking || store.checkingConnection" @click="store.checkOne(site.id)">重新检测</n-button>
      <n-button v-if="facts.verdict === 'incomplete' || site.status === 'dead'" size="tiny" @click="store.confirmAccessible(site.id)">确认原站可访问</n-button>
    </div>
  </section>
</template>

<style scoped>
.check-detail { line-height:1.7; font-size:13px; color:var(--text-2); padding:6px 0; }
.check-detail strong { margin-left:6px; font-weight:500; color:var(--fg); }
.check-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
</style>
