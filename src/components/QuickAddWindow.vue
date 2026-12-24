<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAppStore } from '../store/app'
import * as api from '../api'

const store = useAppStore()
const params = new URLSearchParams(window.location.search)
const clipboardMode = params.get('clipboard') === '1'
const url = ref('')
const name = ref('')
const categoryId = ref('')
const tagsInput = ref('')
const starred = ref(false)
const note = ref('')
const showNote = ref(false)
const allowDuplicate = ref(false)
const error = ref('')
const busy = ref(false)
const loading = ref(true)
const autoTitle = ref(true)

const categories = computed(() => store.flatCategories)
const duplicate = computed(() => {
  const value = normalizeInput(url.value)
  return !!value && store.isDuplicateUrl(value)
})
const tags = computed(() => tagsInput.value.split(/[,，\s]+/).map(t => t.trim()).filter(Boolean))

function normalizeInput(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value) ? value : `https://${value}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
    if (!u.hostname) return ''
    let out = u.toString()
    if (u.pathname === '/' && !u.search && !u.hash) out = out.replace(/\/$/, '')
    return out
  } catch {
    return ''
  }
}

async function refresh() {
  const snapshot = await api.readSnapshot()
  store.data = snapshot.data
  store.libraryStamp = snapshot.stamp
}

onMounted(async () => {
  try {
    await refresh()
    const settings = await api.getSettings().catch(() => null)
    if (settings?.autoTitle === false) autoTitle.value = false
    if (clipboardMode && navigator.clipboard?.readText) {
      try {
        const text = (await navigator.clipboard.readText()).trim()
        if (text) {
          url.value = text
          await fetchTitle()
        }
      } catch { /* 剪贴板权限失败时保留空表单 */ }
    }
  } catch (e) {
    error.value = '读取数据失败：' + e
  } finally {
    loading.value = false
  }
})

async function fetchTitle() {
  const target = normalizeInput(url.value)
  if (!target || name.value.trim()) return
  try {
    const title = await api.fetchSiteTitle(target)
    if (title && !name.value.trim()) name.value = title
  } catch { /* 保留空名称，保存时提示 */ }
}

function onUrlBlur() {
  const normalized = normalizeInput(url.value)
  if (normalized) {
    url.value = normalized
    if (autoTitle.value) void fetchTitle()
  }
}

async function save() {
  if (busy.value) return
  error.value = ''
  const target = normalizeInput(url.value)
  if (!target) { error.value = '请填写有效网址'; return }
  const validation = store.validateSite(name.value, target, note.value)
  if (validation) { error.value = validation; return }
  if (duplicate.value && !allowDuplicate.value) {
    error.value = '链接已存在，请查看已有记录或选择仍然添加'
    return
  }
  busy.value = true
  try {
    const stamp = store.libraryStamp
    if (!stamp) throw new Error('请重新加载收藏库')
    const result = await api.submitAction(stamp, {
      type: 'add-site',
      name: name.value.trim(),
      url: target,
      categoryId: categoryId.value || null,
      tags: tags.value,
      note: note.value.trim(),
      starred: starred.value,
      faviconPath: null,
    })
    if (!result.ok) {
      error.value = result.reason === 'stale'
        ? '数据已被其他窗口修改，请重试'
        : (result.reason || '保存失败')
      if (result.reason === 'stale') await refresh()
      return
    }
    await api.closeQuickAdd()
  } catch (e) {
    error.value = '保存失败：' + e
  } finally {
    busy.value = false
  }
}

async function cancel() {
  await api.closeQuickAdd().catch(() => {})
}
</script>

<template>
  <div class="quick-add" data-testid="quick-add-window">
    <header class="quick-head">
      <b>快速收藏</b>
      <span v-if="loading" class="muted">读取中…</span>
    </header>
    <div class="quick-body">
      <label class="field">
        <span>网址</span>
        <input v-model="url" data-testid="quick-url" placeholder="https://..." @blur="onUrlBlur" @keydown.enter="save" />
      </label>
      <label class="field">
        <span>名称</span>
        <input v-model="name" data-testid="quick-name" placeholder="网站名称" @keydown.enter="save" />
      </label>
      <label class="field">
        <span>分类</span>
        <select v-model="categoryId" data-testid="quick-category">
          <option value="">未分类</option>
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ '\u3000'.repeat(c.depth) }}{{ c.name }}</option>
        </select>
      </label>
      <label class="field">
        <span>标签</span>
        <input v-model="tagsInput" data-testid="quick-tags" placeholder="用逗号分隔" />
      </label>
      <label class="check"><input v-model="starred" type="checkbox" data-testid="quick-star" /> 星标收藏</label>
      <button type="button" class="note-toggle" data-testid="quick-note-toggle" @click="showNote = !showNote">{{ showNote ? '收起备注' : '展开备注' }}</button>
      <label v-if="showNote" class="field">
        <span>备注</span>
        <textarea v-model="note" data-testid="quick-note" rows="4" maxlength="200" placeholder="网站简介" />
      </label>
      <div v-if="duplicate" class="duplicate" data-testid="quick-duplicate">
        <span>链接已存在</span>
        <label class="check"><input v-model="allowDuplicate" type="checkbox" /> 仍然添加</label>
      </div>
      <p v-if="error" class="error" data-testid="quick-error">{{ error }}</p>
    </div>
    <footer class="quick-actions">
      <button type="button" data-testid="quick-cancel" @click="cancel">取消</button>
      <button type="button" class="primary" data-testid="quick-save" :disabled="busy || loading" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
    </footer>
  </div>
</template>

<style scoped>
.quick-add { display: flex; flex-direction: column; height: 100vh; background: var(--bg); color: var(--text); }
.quick-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--border); }
.quick-body { flex: 1; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--text-2); }
.field input, .field select, .field textarea { width: 100%; box-sizing: border-box; padding: 7px 9px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); font: inherit; }
.field textarea { resize: vertical; }
.check { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-2); }
.note-toggle { align-self: flex-start; border: 0; background: transparent; color: var(--primary); cursor: pointer; padding: 0; font: inherit; font-size: 12px; }
.duplicate { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--status-error); border-radius: var(--radius-md); background: var(--hover); font-size: 12px; }
.error { margin: 0; color: var(--status-error); font-size: 12px; }
.quick-actions { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
.quick-actions button { height: 32px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--card-bg); color: var(--text); cursor: pointer; }
.quick-actions button.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-ink, #fff); }
.quick-actions button:disabled { opacity: .55; cursor: default; }
.muted { color: var(--text-2); font-size: 12px; }
</style>