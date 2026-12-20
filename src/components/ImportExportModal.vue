<script setup lang="ts">
import { ref } from 'vue'
import { NModal, NButton, NRadioGroup, NRadio, NGrid, NGi, NSpace, NText, NAlert } from 'naive-ui'
import { useAppStore } from '../store/app'
import * as api from '../api'
const store = useAppStore()
const emit = defineEmits(['close'])
const mode = ref<'overwrite' | 'merge'>('merge')
const msg = ref('')

function dateStr() { return new Date().toISOString().slice(0, 10) }

const preview = ref<api.ImportPreview | null>(null)
const replace = ref(false)
const busy = ref(false)
let revision = 0
function canUseDisk() {
  if (store.saving || store.saveError || store.checking || store.checkingConnection || store.loadError) {
    msg.value = '请等待检测结束并确认收藏已保存'
    return false
  }
  return true
}
async function pick(format: 'json' | 'md' | 'html') {
  if (!canUseDisk() || busy.value) return
  busy.value = true
  msg.value = ''
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ filters: [{ name: format.toUpperCase(), extensions: format === 'html' ? ['html', 'htm'] : [format] }] })
    if (!path || !canUseDisk()) return
    revision = store.revision
    replace.value = format === 'json' || (format === 'md' && mode.value === 'overwrite')
    preview.value = await api.previewImport(String(path), format, replace.value)
  } catch (e) { msg.value = '预览失败：' + e }
  finally { busy.value = false }
}
async function applyImport() {
  const result = preview.value
  if (busy.value || !result || !canUseDisk()) return
  if (revision !== store.revision) { msg.value = '收藏已变化，请重新选择文件'; preview.value = null; return }
  busy.value = true
  store.saving = true
  try {
    const previous = new Set(store.data.sites.map(s => s.id))
    const now = new Date().toISOString()
    for (const site of result.data.sites) {
      if (!previous.has(site.id)) site.createdAt ??= now
    }
    await api.saveData(result.data, true)
    store.replaceDataFromBackup(result.data)
    store.clearSelection()
    store.setView({ kind: 'all' })
    store.flash('导入完成，当前共 ' + result.data.sites.length + ' 条')
    emit('close')
  } catch (e) { msg.value = '保存失败，原库未替换：' + e }
  finally { busy.value = false; store.saving = false }
}

async function exportMd() {
  if (!canUseDisk() || busy.value) return
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: `归集_${dateStr()}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }] })
  if (!path) return
  try { await api.exportMdToFile(String(path)); store.flash('已导出 md'); emit('close') }
  catch (e) { msg.value = '导出失败：' + e }
}

async function exportJson() {
  if (!canUseDisk() || busy.value) return
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: `归集_${dateStr()}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
  if (!path) return
  try { await api.exportJsonToFile(String(path)); store.flash('已导出 JSON 备份'); emit('close') }
  catch (e) { msg.value = '导出失败：' + e }
}

async function exportHtml() {
  if (!canUseDisk() || busy.value) return
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: `书签_${dateStr()}.html`, filters: [{ name: 'HTML', extensions: ['html', 'htm'] }] })
  if (!path) return
  try { await api.exportBookmarksHtmlToFile(String(path)); store.flash('已导出 HTML 书签'); emit('close') }
  catch (e) { msg.value = '导出失败：' + e }
}

</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    title="导入 / 导出"
    to="body"
    :mask-closable="!busy"
    :close-on-esc="!busy"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(520px, 92%)' }"
    data-testid="modal-import-export"
    @update:show="!busy && emit('close')"
  >
    <div class="import-export-body">
      <template v-if="preview">
        <strong>导入预览 · {{ replace ? '覆盖' : '合并' }}</strong>
        <p>新增 {{ preview.added }} · 与现有网址冲突 {{ preview.conflicts }} · 文件内重复 {{ preview.duplicates }} · 无效 {{ preview.invalid }}</p>
        <n-alert type="warning" :bordered="false">
          {{ replace ? '覆盖会替换当前收藏和回收站。JSON 备份保留原始记录。' : '同网址更新名称和分类，保留原备注并合并标签。' }}
          确认前共 {{ store.data.sites.length }} 条，确认后 {{ preview.data.sites.length }} 条。保存前自动备份。
        </n-alert>
        <n-space>
          <n-button :disabled="busy" @click="preview = null">返回</n-button>
          <n-button :loading="busy" :type="replace ? 'error' : 'primary'" @click="applyImport">确认{{ replace ? '覆盖' : '合并' }}</n-button>
        </n-space>
      </template>
      <template v-else>
        <div class="modal-cols">
          <div>
            <label class="section-label">导出</label>
            <n-grid :cols="2" :x-gap="8" :y-gap="8" class="import-grid">
              <n-gi><n-button type="primary" @click="exportMd">导出 MD</n-button></n-gi>
              <n-gi><n-button type="primary" @click="exportJson">导出 JSON</n-button></n-gi>
              <n-gi><n-button type="primary" @click="exportHtml">导出 HTML</n-button></n-gi>
            </n-grid>
            <label class="section-label">导入</label>
            <n-grid :cols="2" :x-gap="8" :y-gap="8" class="import-grid">
              <n-gi><n-button @click="pick('md')">导入 MD</n-button></n-gi>
              <n-gi><n-button @click="pick('html')">导入 HTML</n-button></n-gi>
              <n-gi><n-button @click="pick('json')">导入 JSON</n-button></n-gi>
            </n-grid>
            <label class="section-label">MD 导入方式（HTML 仅合并）</label>
            <n-radio-group v-model:value="mode" aria-label="导入方式">
              <n-radio value="merge">合并导入</n-radio>
              <n-radio value="overwrite">覆盖导入（自动备份 .bak）</n-radio>
            </n-radio-group>
          </div>
          <div class="help">
            <label class="section-label">md 格式示例</label>
            <code># 分类名<br />- [名称](https://example.org)<br />&gt; 网站简介备注</code>
            <label class="section-label">JSON 说明</label>
            <n-text depth="3">读取「导出 JSON」的备份文件，覆盖当前全部数据（自动备份 .bak）。导入成功后在状态栏闪现提示。</n-text>
          </div>
        </div>
      </template>
      <n-text v-if="msg" type="error">{{ msg }}</n-text>
    </div>
    <template #footer>
      <div class="modal-footer"><n-button :disabled="busy" @click="emit('close')">关闭</n-button></div>
    </template>
  </n-modal>
</template>

<style scoped>
.import-export-body { display: flex; flex-direction: column; gap: 14px; }
.section-label { display: block; margin: 14px 0 5px; font-size: 12px; color: var(--text-2); font-weight: 600; }
.help { border-left: 1px dashed var(--border-2); padding-left: 14px; }
.help code { display: block; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; margin: 6px 0; font-size: 12px; font-family: var(--mono); color: var(--text); }
.import-grid .n-button { width: 100%; }
.confirm-warning { margin-top: 10px; }
.confirm-actions { margin-top: 12px; }
</style>
