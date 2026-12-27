<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NSwitch, NInput, NInputNumber } from 'naive-ui'
import { Copy } from 'lucide-vue-next'
import { browserSettings, configureBrowser } from '../api'
import type { BrowserSettings } from '../types'

const config = ref<BrowserSettings>()
const port = ref<number | null>(null)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const confirming = ref(false)

async function apply(enabled?: boolean, rotate = false, useDraft = false) {
  if (busy.value) return
  busy.value = true
  error.value = notice.value = ''
  confirming.value = false
  try {
    const targetEnabled = enabled ?? config.value?.enabled ?? false
    const next = useDraft || (enabled === true && !config.value?.enabled) ? port.value : config.value?.port
    if ((enabled !== undefined || useDraft) && (!next || next < 1024 || next > 65535 || !Number.isInteger(next))) {
      error.value = '端口范围为 1024–65535'
      return
    }
    const result = enabled === undefined && !useDraft
      ? await browserSettings()
      : await configureBrowser(targetEnabled, next!, rotate)
    config.value = result
    port.value = result.port
    error.value = result.error || ''
    if (rotate) notice.value = '密钥已更新，请在扩展中重新配置。'
    if (useDraft) notice.value = result.enabled ? '端口已应用，请在扩展中同步修改。' : '端口已保存，开启服务后生效。'
  } catch (e) { error.value = String(e) }
  finally { busy.value = false }
}
async function copyKey() {
  if (!config.value?.key) return
  try {
    await navigator.clipboard.writeText(config.value.key)
    notice.value = '已复制通信密钥'
  } catch { notice.value = '复制失败，请显示密钥后手动复制。' }
}
onMounted(() => apply())
</script>

<template>
  <div class="settings-pane integration" data-testid="browser-pane">
    <div v-if="error" role="alert">{{ error }}</div>
    <template v-if="config">
      <div class="feature">
        <div class="connection-summary">
          <strong>启用浏览器集成</strong>
          <span class="connection-state" :class="{ live: config.running }" aria-label="服务状态">
            {{ config.running ? '运行中' : config.enabled ? '已停止' : '已关闭' }}
          </span>
        </div>
        <n-switch :value="config.enabled" :disabled="busy || config.locked" aria-label="启用浏览器集成"
          data-testid="browser-toggle" @update:value="v => apply(v)" />
      </div>
      <section>
        <strong>通信密钥</strong>
        <p>首次开启时自动生成。仅供本机扩展使用，请勿分享。</p>
        <div class="controls">
          <n-input :key="config.key.length + String(config.enabled)" :value="config.key" type="password" readonly
            :disabled="!config.enabled" show-password-on="click" placeholder="开启后可复制" style="flex: 1; min-width: 90px" />
          <n-button :disabled="busy || !config.enabled" @click="copyKey"><template #icon><Copy :size="16" /></template>复制</n-button>
          <n-button :disabled="busy || !config.enabled" @click="confirming = true">重新生成</n-button>
        </div>
        <div v-if="confirming" class="controls">
          <span>旧密钥将立即失效，所有扩展都需重新连接。</span>
          <n-button @click="confirming = false">取消</n-button>
          <n-button type="warning" @click="apply(true, true)">确认重新生成</n-button>
        </div>
        <p v-if="notice" role="status">{{ notice }}</p>
      </section>
      <div class="feature">
        <div><strong>监听端口</strong><p>仅本机 127.0.0.1，修改后请同步扩展端口。</p></div>
        <div class="controls">
          <n-input-number v-model:value="port" aria-label="监听端口" data-testid="browser-port" :show-button="false"
            :disabled="busy || config.locked" style="width: 100px" />
          <n-button :disabled="busy || config.locked" @click="apply(config.enabled, false, true)">应用</n-button>
        </div>
      </div>
    </template>
    <section>
      <strong>安装与连接</strong>
      <ol>
        <li>解压扩展 ZIP，找到含 manifest.json 的文件夹。</li>
        <li>在 Chrome 或 Edge 扩展管理页开启“开发者模式”，选择“加载已解压的扩展程序”。</li>
        <li>在扩展的连接设置中核对端口，粘贴密钥，测试连接后保存。</li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.integration { font-size: 14px; color: var(--fg); overflow-wrap: anywhere; }
.feature, section { padding: 12px 0; border-bottom: 1px solid var(--line); }
section:last-child { border: none; }
.feature, .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.feature { justify-content: space-between; }
section .controls { margin-top: 10px; }
p, ol { font-size: 13px; line-height: 1.65; margin: 3px 0 0; color: var(--mut); }
ol { padding-left: 20px; }
.connection-summary { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
.connection-state { display:inline-flex; align-items:center; gap:6px; color:var(--text-2); font-size:12px; }
.connection-state::before { content:''; width:7px; height:7px; border-radius:50%; background:currentColor; }
.live { color:var(--status-ok); }
[role=status] { color:var(--primary); }
[role=alert] { color: var(--status-dead); }
</style>
