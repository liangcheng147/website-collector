<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { ArrowLeft, Bookmark, CircleAlert, Eye, EyeOff, Settings, Unplug, X } from 'lucide-vue-next'
import { api, configuration, errors, target, type Config, type Entry, type Lookup } from './api'
import { ask, captured, embedded, finish, panelId } from './panel'
import Editor from './Editor.vue'

const config = ref<Config>({ port: 29120, key: '' })
const input = ref({ ...config.value })
const props = defineProps<{ initial?: Entry }>()
const entry = ref<Entry | undefined>(props.initial)
const data = ref<Lookup>()
const editor = ref<InstanceType<typeof Editor>>()
const online = ref(false)
const loading = ref(true)
const settings = ref(false)
const reveal = ref(false)
const saving = ref(false)
const error = ref('')
const message = ref('')

async function page(): Promise<Entry> {
  const key = captured
  if (key) {
    const item = (await chrome.storage.session.get(key))[key]
    await chrome.storage.session.remove(key)
    if (!item || item.expires < Date.now()) throw Error('页面信息已过期，请重新打开。')
    return item.entry
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return { url: tab?.url || '', title: tab?.title || '', icon: tab?.favIconUrl }
}

function openSettings() {
  input.value = { ...config.value }
  reveal.value = false
  message.value = ''
  settings.value = true
}
async function connect() {
  loading.value = true
  online.value = false
  error.value = ''
  try {
    if (!entry.value) entry.value = await page()
    if (!config.value.key) {
      openSettings()
      return
    }
    await api(config.value, 'status')
    online.value = true
    if (!target(entry.value.url)) {
      error.value = '此页面无法收藏，请在普通 HTTP 或 HTTPS 网页中使用。'
      return
    }
    data.value = await api(config.value, 'lookup', { url: entry.value.url })
  } catch (e) {
    if (typeof e === 'number' && [0, 401, 504].includes(e)) online.value = false
    error.value = typeof e === 'number' ? errors[e] || errors[0] : '读取页面失败，请重新打开扩展。'
  } finally {
    loading.value = false
  }
}
async function pair(save: boolean) {
  loading.value = true
  message.value = ''
  const next: Config = { port: Number(input.value.port), key: input.value.key.trim() }
  try {
    if (!next.key || !Number.isInteger(next.port) || next.port < 1024 || next.port > 65535) {
      message.value = '请填写 1024–65535 范围内的端口和通信密钥。'
      return
    }
    await api(next, 'status')
    if (!save) {
      message.value = '连接测试成功'
      return
    }
    let current: Lookup | undefined
    let refresh: (() => void) | null = null
    if (data.value && entry.value && editor.value) {
      current = await api<Lookup>(next, 'lookup', { url: entry.value.url })
      if (current.scope === data.value.scope) {
        refresh = await editor.value.prepareRefresh(current)
        if (!refresh) return
      } else if (!await ask('新连接使用不同的收藏库。切换会放弃当前输入并载入新库的记录，是否继续？')) {
        return
      }
    }
    const stored = await configuration()
    if (stored.port === next.port && stored.key === next.key) {
      next.connectionId = stored.connectionId
    } else {
      if (stored.connectionId !== config.value.connectionId &&
          !await ask('其他窗口已修改连接设置，是否用这里的设置覆盖？')) return
      next.connectionId = crypto.randomUUID()
      await chrome.storage.local.set({ connection: next })
    }
    config.value = next
    settings.value = false
    online.value = true
    if (current) {
      refresh?.()
      data.value = current
    } else {
      await connect()
    }
  } catch (e) {
    message.value = typeof e === 'number' ? errors[e] || errors[0] : '保存设置失败。'
  } finally {
    loading.value = false
  }
}
async function canClose() {
  if (saving.value || document.querySelector('dialog[open]')) return false
  const dirtySettings = settings.value && (input.value.key !== config.value.key || input.value.port !== config.value.port)
  return !(editor.value?.changed || dirtySettings) || await ask('有未保存的输入，确定放弃吗？', '放弃修改')
}
async function closePanel() {
  if (await canClose()) finish()
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog[open]')) return
  if (settings.value && config.value.key && !loading.value) settings.value = false
  else void closePanel()
}
function replacePanel(msg: { previous?: string; next?: string }, sender: chrome.runtime.MessageSender, reply: (ok: boolean) => void) {
  if (sender.id !== chrome.runtime.id || sender.tab || msg.previous !== panelId || !msg.next) return
  void canClose().then(ok => {
    reply(ok)
    if (ok) location.replace('index.html?capture=' + msg.next + '&panel=' + panelId)
  })
  return true
}
onUnmounted(() => {
  if (!embedded) return
  document.removeEventListener('keydown', escape)
  chrome.runtime.onMessage.removeListener(replacePanel)
})
onMounted(async () => {
  if (embedded) {
    document.addEventListener('keydown', escape)
    chrome.runtime.onMessage.addListener(replacePanel)
  }
  try {
    config.value = await configuration()
    await connect()
  } catch {
    loading.value = false
    error.value = '无法读取扩展设置。'
  }
})
</script>

<template>
  <header>
    <div class="brand" v-if="settings">
      <button v-if="config.key" :disabled="loading" aria-label="返回" @click="settings = false">
        <ArrowLeft /></button
      >连接设置
    </div>
    <div class="brand" v-else>
      <i><Bookmark /></i>归集
    </div>
    <div class="row">
      <span class="status" :class="{ online }">{{
        online ? '已连接' : config.key ? '未连接' : '未配对'
      }}</span>
      <button
        v-if="!settings"
        :disabled="saving || loading"
        title="连接设置"
        aria-label="连接设置"
        @click="openSettings"
      >
        <Settings />
      </button>
      <button v-if="embedded" aria-label="关闭收藏面板" :disabled="saving" @click="closePanel"><X /></button>
    </div>
  </header>
  <template v-if="settings">
    <main>
      <p>打开归集客户端的「设置 → 浏览器扩展」，开启集成并复制通信密钥。</p>
      <label for="port">端口</label>
      <input id="port" type="number" min="1024" max="65535" v-model="input.port" :disabled="loading" />
      <label for="key">通信密钥</label>
      <div class="row">
        <input
          id="key"
          v-model="input.key"
          :disabled="loading"
          :type="reveal ? 'text' : 'password'"
          autocomplete="off"
          placeholder="粘贴客户端通信密钥"
        />
        <button @click="reveal = !reveal" aria-label="显示或隐藏密钥">
          <EyeOff v-if="reveal" /><Eye v-else />
        </button>
      </div>
      <p v-if="message" role="status" :class="message === '连接测试成功' ? 'info' : 'error'">{{ message }}</p>
    </main>
    <footer>
      <button :disabled="loading" @click="pair(false)">测试连接</button>
      <button class="primary" :disabled="loading" @click="pair(true)">保存设置</button>
    </footer>
  </template>
  <div v-else-if="loading" class="empty">正在连接归集…</div>
  <div v-else-if="error" class="empty">
    <Unplug v-if="!online" />
    <CircleAlert v-else />
    <p role="alert">{{ error }}</p>
    <button v-if="entry && (!online || target(entry.url))" class="primary" @click="connect">重新连接</button>
  </div>
  <div v-show="!settings" class="editor">
    <Editor
      v-if="data && entry"
      ref="editor"
      :key="data.scope"
      :data="data"
      :entry="entry"
      :config="config"
      @saving="saving = $event"
      @offline="online = false"
      @online="online = true"
    />
  </div>
</template>
