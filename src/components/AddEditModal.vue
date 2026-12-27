<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NCheckbox, NForm, NFormItem, NInput, NModal, NSelect, NText } from 'naive-ui'
import type { SelectGroupOption, SelectOption } from 'naive-ui'
import { Globe, RefreshCw } from 'lucide-vue-next'
import { useAppStore } from '../store/app'
import type { Category, Site } from '../types'
import { statusLabels } from '../services/health'
import { urlKeys } from '../utils/url'
import TagInput from './TagInput.vue'
import AddCategoryModal from './AddCategoryModal.vue'
import SiteFavicon from './SiteFavicon.vue'
import * as api from '../api'

const store = useAppStore()
const props = defineProps<{
  editing?: Site | null
  defaultCategoryId?: string | null
  initialBatch?: boolean
  initialClipboard?: string
}>()
const emit = defineEmits(['close', 'edit-existing'])

const initialClipboard = (props.initialClipboard ?? '').trim()
// Keep an immutable baseline even when an extension reloads the same library.
const original = props.editing && { ...props.editing, tags: [...props.editing.tags] }
const originalLibrary = store.data
const originalPath = store.libraryStamp?.path
const name = ref(props.editing?.name ?? '')
const url = ref(props.editing?.url ?? (!props.editing && initialClipboard && !props.initialBatch ? initialClipboard : ''))
const tags = ref<string[]>((props.editing?.tags ?? []).slice())
const note = ref(props.editing?.note ?? '')
const starred = ref(!!props.editing?.starred)
const validationMsg = ref('')
const categoryId = ref<string | null>(props.editing?.categoryId ?? (store.settings.inheritCategory !== false ? props.defaultCategoryId ?? null : null))
const duplicatePanel = ref<HTMLElement>()
const duplicateBlocked = ref(false)
const allowDuplicate = ref(false)
// 改网址后人工例外失效；仅归一化差异（如补 https://）不重置。
watch(url, (next, prev) => {
  if (normalizeInput(next) !== normalizeInput(prev)) {
    allowDuplicate.value = false
    duplicateBlocked.value = false
    validationMsg.value = ''
    titleError.value = ''
  }
})
const showAddCat = ref(false)
const pendingCat = ref<string | null>(null)
const titleError = ref('')
const fetchingTitle = ref(false)
const fetchingFavicon = ref(false)
const faviconPath = ref<string | null>(props.editing?.faviconPath ?? null)
const faviconUrl = ref<string | null>(props.editing?.url ?? null)
const autoName = ref(store.settings.autoTitle !== false)
const autoIcon = computed({
  get: () => store.settings.autoFetchFavicon !== false,
  set: (v: boolean) => { void store.updateSettings({ autoFetchFavicon: v }) },
})
const urlTouched = ref(false)
const batch = ref(props.initialBatch ?? false)
const batchInput = ref(props.initialBatch ? initialClipboard : '')
const continuous = ref(false)
const busy = ref(false)
const confirmClose = ref(false)
const footer = ref<HTMLElement | null>(null)
const clipboardPrompt = ref('')
const tagInput = ref<InstanceType<typeof TagInput>>()
const urlInput = ref<InstanceType<typeof NInput> | null>(null)
let faviconRequestSeq = 0
let titleRequestSeq = 0
let session = 0
let pendingFavicon: { url: string; seq: number; promise: Promise<string | null> } | null = null
let closed = false
onBeforeUnmount(() => { closed = true })
// 切换编辑条目时作废旧请求，避免迟到结果写到另一条记录。
watch(() => props.editing?.id, (next, prev) => { if (next !== prev) session++ })

const initialSnapshot = JSON.stringify({
  name: name.value, url: url.value, tags: tags.value, note: note.value, starred: starred.value,
  categoryId: categoryId.value, faviconPath: faviconPath.value,
})
const dirty = computed(() => JSON.stringify({
  name: name.value, url: url.value, tags: tags.value, note: note.value, starred: starred.value,
  categoryId: categoryId.value, faviconPath: faviconPath.value,
}) !== initialSnapshot)

const duplicate = computed(() => {
  const target = normalizeInput(url.value)
  if (!target || matchesOriginalUrl(target)) return null
  return store.findDuplicateSite(target, props.editing?.id) ?? null
})
watch(() => duplicate.value?.id, () => {
  allowDuplicate.value = false
  duplicateBlocked.value = false
})

function normalizeInput(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value) ? value : `https://${value}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
    const host = u.hostname
    if (!host) return ''
    if (!host.includes('.') && host !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(host) && !host.startsWith('[')) return ''
    let out = u.toString()
    if (u.pathname === '/' && !u.search && !u.hash) out = out.replace(/\/$/, '')
    return out
  } catch {
    return ''
  }
}

function matchesOriginalUrl(value: string) {
  return !!props.editing && urlKeys(value).exact === urlKeys(props.editing.url).exact
}

function setClosePrompt(show: boolean) {
  confirmClose.value = show
  void nextTick(() => {
    footer.value?.querySelector<HTMLButtonElement>('.cancel-action')?.focus({ preventScroll: true })
  })
}

function requestClose() {
  if (busy.value) return
  if (confirmClose.value) { setClosePrompt(false); return }
  if (dirty.value) { setClosePrompt(true); return }
  emit('close')
}
function discardClose() { emit('close') }

onMounted(async () => {
  await nextTick()
  urlInput.value?.focus()
  if (props.editing || initialClipboard || store.settings.clipboardPrompt === false || !navigator.clipboard?.readText) return
  try {
    const value = (await navigator.clipboard.readText()).trim()
    if (value) clipboardPrompt.value = value
  } catch { /* Clipboard access is optional. */ }
})

function clipboardUrls(value: string): string[] {
  return value.split(/\s+/).map(normalizeInput).filter(Boolean)
}
function useClipboard() {
  const urls = clipboardUrls(clipboardPrompt.value)
  if (urls.length > 1) {
    batch.value = true
    batchInput.value = clipboardPrompt.value
  } else if (urls.length === 1) {
    url.value = urls[0]
    urlTouched.value = true
    onUrlBlur()
  }
  clipboardPrompt.value = ''
}
function dismissClipboard() { clipboardPrompt.value = '' }

function pasted(value: string) {
  const urls = clipboardUrls(value)
  if (!props.editing && urls.length > 1) {
    batchInput.value = value
    batch.value = true
    return
  }
  url.value = urls[0] ?? value.trim()
  urlTouched.value = true
  onUrlBlur()
}
function handlePaste(event: ClipboardEvent) {
  const value = event.clipboardData?.getData('text')?.trim()
  if (!value) return
  event.preventDefault()
  pasted(value)
}

function finish() {
  if (!continuous.value || props.editing) { emit('close'); return }
  url.value = ''
  name.value = ''
  note.value = ''
  starred.value = false
  faviconPath.value = null
  faviconUrl.value = null
  duplicateBlocked.value = false
  allowDuplicate.value = false
  validationMsg.value = ''
  titleError.value = ''
  void nextTick(() => urlInput.value?.focus())
}

interface BatchRow { name: string; url: string; valid: boolean; duplicate: boolean; reason?: string }

function isUrlCandidate(token: string): boolean {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//i.test(token)) return true
  if (/^localhost(:\d+)?(\/|$)/i.test(token)) return true
  if (/^\d+\.\d+\.\d+\.\d+(:\d+)?(\/|$)/.test(token)) return true
  if (token.startsWith('[')) return true
  return token.includes('.')
}

const batchRows = computed(() => {
  const known = new Set(store.data.sites.map(s => urlKeys(s.url).exact))
  const rows: BatchRow[] = []
  const tokens: { name?: string; url: string }[] = []
  for (const line of batchInput.value.split(/\r?\n/)) {
    let rest = line
    const md = [...line.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)]
    const hasMd = md.length > 0
    if (hasMd) {
      for (const m of md) tokens.push({ name: m[1].trim(), url: m[2].trim() })
      rest = line.replace(/\[[^\]]*\]\([^)\s]+\)/g, ' ')
    }
    for (const part of rest.split(/\s+/).filter(Boolean)) {
      if (hasMd && !isUrlCandidate(part)) continue
      const pipe = part.indexOf('|')
      if (pipe > 0) tokens.push({ name: part.slice(0, pipe).trim(), url: part.slice(pipe + 1).trim() })
      else tokens.push({ url: part })
    }
  }
  for (const token of tokens) {
    const normalized = normalizeInput(token.url)
    const host = (() => { try { return new URL(normalized).hostname } catch { return '' } })()
    const valid = /^https?:\/\//i.test(normalized) && URL.canParse(normalized) && !!host &&
      (host.includes('.') || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('['))
    const key = valid ? urlKeys(normalized).exact : ''
    const duplicate = valid && (known.has(key) || rows.some(r => r.valid && urlKeys(r.url).exact === key))
    if (valid) known.add(key)
    rows.push({
      name: token.name || (valid ? new URL(normalized).hostname : ''),
      url: normalized,
      valid,
      duplicate,
      reason: !valid ? '无效网址' : duplicate ? '重复' : '',
    })
  }
  return {
    rows,
    valid: rows.filter(r => r.valid && !r.duplicate).length,
    duplicate: rows.filter(r => r.duplicate).length,
    invalid: rows.filter(r => !r.valid).length,
    expected: rows.filter(r => r.valid && !r.duplicate).length,
  }
})

async function saveBatch() {
  const { rows } = batchRows.value
  const accepted = rows.filter(r => r.valid && !r.duplicate)
  if (!accepted.length) { validationMsg.value = '请粘贴有效且不重复的网址'; return }
  const now = new Date().toISOString()
  const created: Site[] = []
  for (const row of accepted) {
    const site: Site = {
      id: store.id_gen(), name: row.name, url: row.url, categoryId: categoryId.value,
      tags: [...tags.value], note: note.value, starred: starred.value,
      status: 'unknown', lastCheck: null, createdAt: now, updatedAt: now,
    }
    store.data.sites.push(site)
    created.push(site)
  }
  await store.refreshTags()
  if (store.saveError) {
    // 写入失败时回滚本批内存记录，避免重试时重复添加。
    const ids = new Set(created.map(s => s.id))
    store.data.sites = store.data.sites.filter(s => !ids.has(s.id))
    validationMsg.value = '保存失败，请重试'
    return
  }
  store.flash('已添加 ' + created.length + ' 条')
  void enrichBatch(created)
  finish()
}

async function enrichBatch(created: Site[]) {
  const dataRef = store.data
  const limit = Math.max(1, Math.min(5, Number(store.settings.concurrency) || 1))
  let idx = 0
  const worker = async () => {
    while (idx < created.length) {
      if (store.data !== dataRef) return
      const site = created[idx++]
      const current = store.data.sites.find(s => s.id === site.id && s.url === site.url)
      if (!current) continue
      if (autoName.value && (!current.name || current.name === new URL(current.url).hostname)) {
        try {
          const title = await api.fetchSiteTitle(current.url)
          const still = store.data.sites.find(s => s.id === current.id && s.url === current.url)
          if (still && store.data === dataRef && title && (!still.name || still.name === new URL(still.url).hostname)) {
            still.name = title
            still.updatedAt = new Date().toISOString()
          }
        } catch { /* keep domain */ }
      }
      const latest = store.data.sites.find(s => s.id === site.id && s.url === site.url)
      if (autoIcon.value && store.settings.autoFetchFavicon && latest && !latest.faviconPath) {
        try {
          const result = await api.fetchFavicon(latest.url)
          const still = store.data.sites.find(s => s.id === latest.id && s.url === latest.url)
          if (still && store.data === dataRef && !still.faviconPath && result?.faviconPath) still.faviconPath = result.faviconPath
        } catch { /* optional */ }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, created.length) }, () => worker()))
  if (store.data === dataRef) await store.persist()
}

const NEW_CAT = '__new_cat__'
let lastCat: string | null = categoryId.value

const categoryPaths = computed(() => {
  const map = new Map<string, string>()
  const walk = (list: Category[], prefix: string) => {
    for (const c of list) {
      const path = prefix ? `${prefix} / ${c.name}` : c.name
      map.set(c.id, path)
      walk(c.children, path)
    }
  }
  walk(store.data.categories, '')
  return map
})

const recentCategoryIds = computed(() => {
  const seen = new Set<string>()
  const out: string[] = []
  const sorted = [...store.data.sites].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  for (const s of sorted) {
    if (!s.categoryId || seen.has(s.categoryId)) continue
    seen.add(s.categoryId)
    out.push(s.categoryId)
    if (out.length >= 5) break
  }
  return out
})

type CategoryOption = SelectOption | SelectGroupOption

const categoryOptions = computed<CategoryOption[]>(() => {
  const all: SelectOption[] = store.flatCategories.map(c => ({
    label: categoryPaths.value.get(c.id) ?? c.name,
    value: c.id,
  }))
  const recent = recentCategoryIds.value
    .map(id => all.find(o => o.value === id))
    .filter((o): o is SelectOption => !!o)
  const options: CategoryOption[] = [{ label: '未分类', value: '' }]
  if (recent.length) {
    options.push({ type: 'group', label: '最近使用', key: 'recent', children: recent })
    options.push({ type: 'group', label: '全部分类', key: 'all', children: all })
  } else {
    options.push(...all)
  }
  options.push({ label: '+ 新建分类…', value: NEW_CAT })
  return options
})

const recentTags = computed(() => {
  const counts = new Map<string, number>()
  const sorted = [...store.data.sites].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  for (const s of sorted.slice(0, 30)) {
    for (const t of s.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t)
})

const selectValue = computed(() => categoryId.value ?? '')
function onCatChange(value: string | number | null) {
  if (value === NEW_CAT) {
    pendingCat.value = lastCat
    showAddCat.value = true
    categoryId.value = null
    return
  }
  const next = value ? String(value) : null
  categoryId.value = next
  lastCat = categoryId.value
}
function onCatCreated(id: string) {
  categoryId.value = id
  lastCat = id
  showAddCat.value = false
}

function domainOf(raw: string): string {
  try { return new URL(raw).hostname } catch { return '' }
}

async function fetchTitle() {
  const targetUrl = normalizeInput(url.value)
  if (!targetUrl) return
  const seq = ++titleRequestSeq
  const dataRef = store.data
  const sessionAtStart = session
  fetchingTitle.value = true
  titleError.value = ''
  try {
    const title = await api.fetchSiteTitle(targetUrl)
    if (seq !== titleRequestSeq) return
    if (closed || session !== sessionAtStart || store.data !== dataRef) return
    if (normalizeInput(url.value) !== targetUrl) return
    if (!name.value.trim()) name.value = title || domainOf(targetUrl)
  } catch {
    if (seq !== titleRequestSeq) return
    if (closed || session !== sessionAtStart || store.data !== dataRef) return
    if (normalizeInput(url.value) !== targetUrl) return
    if (!name.value.trim()) {
      name.value = domainOf(targetUrl)
      titleError.value = '未获取到标题，已使用域名，可手动修改'
    } else {
      titleError.value = '未获取到标题，已保留当前名称'
    }
  } finally {
    if (seq === titleRequestSeq) fetchingTitle.value = false
  }
}

function fetchFavicon(target?: string): Promise<string | null> {
  const targetUrl = normalizeInput(target ?? url.value)
  if (!targetUrl) return Promise.resolve(null)
  if (pendingFavicon && pendingFavicon.url === targetUrl) return pendingFavicon.promise
  const seq = ++faviconRequestSeq
  const dataRef = store.data
  const sessionAtStart = session
  fetchingFavicon.value = true
  const promise = (async (): Promise<string | null> => {
    let path: string | null
    try {
      const result = await api.fetchFavicon(targetUrl)
      path = result?.faviconPath ?? null
    } catch { path = null }
    finally {
      if (seq === faviconRequestSeq) {
        pendingFavicon = null
        fetchingFavicon.value = false
      }
    }
    if (path && seq === faviconRequestSeq && !closed && session === sessionAtStart && store.data === dataRef && normalizeInput(url.value) === targetUrl) {
      faviconPath.value = path
      faviconUrl.value = targetUrl
    }
    return path
  })()
  pendingFavicon = { url: targetUrl, seq, promise }
  return promise
}

function discardStaleFavicon() {
  if (url.value.trim() !== faviconUrl.value) {
    faviconPath.value = null
    faviconUrl.value = null
  }
}

function onUrlBlur() {
  if (!urlTouched.value) return
  const normalized = normalizeInput(url.value)
  if (!normalized) { discardStaleFavicon(); return }
  if (props.editing && matchesOriginalUrl(normalized)) {
    url.value = props.editing.url
    return
  }
  url.value = normalized
  discardStaleFavicon()
  if (autoName.value) void fetchTitle()
  if (autoIcon.value && store.settings.autoFetchFavicon) void fetchFavicon()
}

function onEnterSave(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return
  e.preventDefault()
  void save()
}

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save() }
}

async function save() {
  if (busy.value || confirmClose.value) return
  tagInput.value?.commitPending()
  validationMsg.value = ''
  if (batch.value) {
    busy.value = true
    try { await saveBatch() } finally { busy.value = false }
    return
  }
  const normalized = normalizeInput(url.value) || url.value.trim()
  const changedNote = original?.note === note.value ? undefined : note.value
  const err = store.validateSite(name.value, normalized, changedNote)
  if (err) { validationMsg.value = err; return }
  // Preserve the stored spelling (notably a trailing slash) and its check history.
  url.value = props.editing && matchesOriginalUrl(normalized) ? props.editing.url : normalized
  if (duplicate.value && !allowDuplicate.value) {
    duplicateBlocked.value = true
    await nextTick()
    duplicatePanel.value?.scrollIntoView?.({ block: 'nearest' })
    return
  }
  busy.value = true
  const dataRef = store.data
  const sessionAtStart = session
  const target = url.value
  const iconPromise = (!faviconPath.value && (pendingFavicon?.url === target || (autoIcon.value && store.settings.autoFetchFavicon)))
    ? fetchFavicon(target)
    : (pendingFavicon?.url === target ? pendingFavicon.promise : null)
  const iconSeq = iconPromise ? (pendingFavicon?.seq ?? null) : null
  let savedId: string | null = props.editing?.id ?? null
  try {
    if (closed || batch.value || url.value !== target) return
    const updatedError = store.validateSite(name.value, url.value, changedNote)
    if (updatedError) { validationMsg.value = updatedError; return }
    if (props.editing) {
      const live = store.data.sites.find(s => s.id === original?.id)
      if (!original || original.id !== props.editing.id || !live || live.url !== original.url ||
          (originalLibrary !== store.data && (!originalPath || originalPath !== store.libraryStamp?.path))) {
        validationMsg.value = '收藏已删除、网址已变化或已切换收藏库，请复制草稿后重新打开'
        return
      }
      const draft = {
        name: name.value.trim(), url: target, categoryId: categoryId.value,
        tags: [...tags.value], note: note.value, starred: starred.value, faviconPath: faviconPath.value,
      }
      const patch: Partial<Site> = {}
      for (const key of Object.keys(draft) as (keyof typeof draft)[]) {
        const read = (site: Site) => JSON.stringify(site[key] ?? (key === 'starred' ? false : null))
        const next = JSON.stringify(draft[key])
        if (next === read(original)) continue
        if (read(live) !== read(original) && read(live) !== next) {
          validationMsg.value = '同一字段已在其他窗口修改，请复制草稿后重新打开核对'
          return
        }
        Object.assign(patch, { [key]: draft[key] })
      }
      if (patch.url && !patch.faviconPath) patch.faviconPath = null
      await store.updateSite(live.id, patch)
    } else {
      const created = await store.addSite({
        name: name.value.trim(), url: url.value.trim(), categoryId: categoryId.value,
        tags: tags.value, note: note.value, starred: starred.value, faviconPath: faviconPath.value,
      }, { allowDuplicate: allowDuplicate.value })
      savedId = created?.id ?? null
    }
    if (iconPromise && savedId && iconSeq !== null) {
      const siteId = savedId
      void iconPromise.then(path => {
        if (!path || session !== sessionAtStart || store.data !== dataRef) return
        if (iconSeq !== faviconRequestSeq) return
        const site = store.data.sites.find(s => s.id === siteId && s.url === target)
        if (!site || site.faviconPath === path) return
        site.faviconPath = path
        site.updatedAt = new Date().toISOString()
        void store.persist()
      })
    }
  } finally {
    busy.value = false
  }
  if (store.saveError) { validationMsg.value = '保存失败，请重试'; return }
  finish()
}

function recheck() {
  if (props.editing) void store.checkOne(props.editing.id)
}
function refreshIcon() { void fetchFavicon() }
function openDuplicate() { if (duplicate.value) void store.openSites([duplicate.value]) }
function editDuplicate() { if (duplicate.value) emit('edit-existing', duplicate.value) }
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    :title="props.editing ? '编辑网站' : '添加网站'"
    to="body"
    :mask-closable="!busy && !showAddCat"
    :close-on-esc="!busy && !showAddCat"
    :trap-focus="true"
    :auto-focus="false"
    :style="{ width: 'min(520px, 92%)' }"
    data-testid="modal-add-edit"
    @update:show="requestClose"
    @keydown="onKeydown"
  >
    <n-form size="medium" :show-feedback="false" class="site-form" :inert="confirmClose" @submit.prevent>
      <div v-if="!editing" class="mode-tabs" role="tablist" aria-label="添加方式">
        <button type="button" role="tab" :aria-selected="!batch" :class="{ active: !batch }" @click="batch = false">单个添加</button>
        <button type="button" role="tab" :aria-selected="batch" :class="{ active: batch }" @click="batch = true">批量添加</button>
      </div>

      <div v-if="clipboardPrompt && !editing" class="clipboard-prompt" data-testid="clipboard-prompt">
        <span>检测到剪贴板链接</span>
        <n-button size="tiny" type="primary" @click="useClipboard">使用</n-button>
        <n-button v-if="clipboardUrls(clipboardPrompt).length > 1" size="tiny" @click="batch = true; batchInput = clipboardPrompt; clipboardPrompt = ''">转批量</n-button>
        <n-button size="tiny" quaternary @click="dismissClipboard">忽略</n-button>
      </div>

      <template v-if="batch">
        <n-input v-model:value="batchInput" type="textarea" :rows="6" data-testid="batch-input" placeholder="每行一个网址，支持 [名称](https://...) 或 名称|网址" />
        <n-text data-testid="batch-preview">
          可添加 {{ batchRows.valid }} 条 · 重复 {{ batchRows.duplicate }} 条 · 无效 {{ batchRows.invalid }} 条
        </n-text>
        <n-select :value="selectValue" :options="categoryOptions" filterable @update:value="onCatChange" />
        <TagInput ref="tagInput" commit-on-blur :model-value="tags" :available="store.data.tags" :recent="recentTags" :tag-colors="store.tagColors" @update:model-value="tags = $event" />
      </template>

      <template v-else>
        <n-form-item label="链接" required>
          <n-input ref="urlInput" v-model:value="url" data-testid="input-url" placeholder="https://..." @input="urlTouched = true" @paste="handlePaste" @blur="onUrlBlur" @keydown.enter="onEnterSave" />
        </n-form-item>
        <div class="url-actions">
          <n-checkbox v-model:checked="autoName">自动获取名称</n-checkbox>
          <n-checkbox v-model:checked="autoIcon">自动获取图标</n-checkbox>
          <n-checkbox v-model:checked="starred" data-testid="input-star">星标收藏</n-checkbox>
        </div>
        <n-text v-if="titleError" depth="3">{{ titleError }}</n-text>

        <n-form-item label="名称" required>
          <div class="name-controls">
            <n-button quaternary size="small" title="重新获取图标" aria-label="获取图标" data-testid="btn-fetch-favicon" :loading="fetchingFavicon" @click="refreshIcon">
              <span class="favicon-preview" data-testid="favicon-preview">
                <SiteFavicon v-if="faviconPath" :path="faviconPath" :name="name" :size="22" />
                <Globe v-else :size="18" />
                <RefreshCw class="icon-refresh" :size="11" />
              </span>
            </n-button>
            <n-input v-model:value="name" data-testid="input-name" placeholder="网站名称" @keydown.enter="onEnterSave" />
            <n-button quaternary size="small" title="重新获取名称" aria-label="获取名称" data-testid="btn-fetch-title" :loading="fetchingTitle" @click="fetchTitle">
              <RefreshCw :size="16" />
            </n-button>
          </div>
        </n-form-item>

        <div v-if="duplicate && (store.settings.duplicateWarning !== false || duplicateBlocked)"
          ref="duplicatePanel" class="duplicate-panel" data-testid="duplicate-panel" aria-live="polite">
          <b>该链接已存在</b>
          <span v-if="!store.filteredSites.some(s => s.id === duplicate?.id)">不在当前列表中</span>
          <div class="duplicate-record">
            <strong>{{ duplicate.name }}</strong> · {{ categoryPaths.get(duplicate.categoryId ?? '') ?? '未分类' }}
            <div>{{ duplicate.url }}</div>
          </div>
          <n-button size="tiny" @click="openDuplicate">查看</n-button>
          <n-button v-if="!editing" size="tiny" @click="editDuplicate">编辑</n-button>
          <n-checkbox v-model:checked="allowDuplicate" data-testid="duplicate-still-add">
            {{ editing ? '仍然保存，保留两条收藏' : '仍然添加' }}
          </n-checkbox>
        </div>

        <n-form-item label="分类">
          <n-select :value="selectValue" :options="categoryOptions" filterable @update:value="onCatChange" />
        </n-form-item>
        <n-form-item label="标签">
          <TagInput ref="tagInput" commit-on-blur :model-value="tags" :available="store.data.tags" :recent="recentTags" :tag-colors="store.tagColors" @update:model-value="tags = $event" />
        </n-form-item>
        <n-form-item class="note-item">
          <template #label>备注<span class="char-count">{{ note.length }}/200</span></template>
          <n-input v-model:value="note" type="textarea" :rows="2" data-testid="textarea-note" :maxlength="Math.max(200, original?.note.length ?? 0)" placeholder="网站简介" />
        </n-form-item>
      </template>

      <details v-if="editing" class="site-info" data-testid="edit-info">
        <summary>网站信息</summary>
        <p>创建：{{ editing.createdAt ? editing.createdAt.replace('T', ' ').slice(0, 19) : '未知' }}</p>
        <p>修改：{{ editing.updatedAt ? editing.updatedAt.replace('T', ' ').slice(0, 19) : '未知' }}</p>
        <p>最后访问：{{ editing.lastVisit ? editing.lastVisit.replace('T', ' ').slice(0, 19) : '未知' }} · 访问 {{ editing.visits ?? 0 }} 次</p>
        <p>检测：{{ statusLabels[editing.status] }} · {{ editing.checkReason || '无原因' }} · {{ editing.responseMs != null ? editing.responseMs + ' ms' : '无耗时' }}</p>
        <n-button size="small" data-testid="btn-recheck" @click="recheck">重检</n-button>
        <n-button size="small" data-testid="btn-refresh-icon" @click="refreshIcon">刷新图标</n-button>
      </details>

      <n-form-item v-if="validationMsg">
        <n-text type="error">{{ validationMsg }}</n-text>
      </n-form-item>
    </n-form>
    <template #footer>
      <div ref="footer" class="modal-footer edit-footer">
        <div v-if="confirmClose" class="confirm-close" data-testid="confirm-close" role="group" aria-label="确认放弃未保存的修改">
          <span role="alert">放弃未保存的修改？</span>
          <n-button class="cancel-action" @click="setClosePrompt(false)">继续编辑</n-button>
          <n-button type="error" @click="discardClose">放弃修改</n-button>
        </div>
        <template v-else>
          <n-checkbox v-if="!editing && !batch" v-model:checked="continuous" data-testid="continuous">保存后继续添加</n-checkbox>
          <n-button class="cancel-action" @click="requestClose">取消</n-button>
          <n-button type="primary" :loading="busy" data-testid="btn-save" @click="save">保存</n-button>
        </template>
      </div>
    </template>
  </n-modal>
  <AddCategoryModal v-if="showAddCat" :parent-id="pendingCat" @created="onCatCreated" @close="showAddCat = false" />
</template>

<style scoped>
.site-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.site-form :deep(.n-form-item-label) { font-size: 13px; padding-bottom: 4px; }
.site-form :deep(.n-form-item) { min-width: 0; }
.site-form .clipboard-prompt, .site-form .duplicate-panel { margin: 0; }
.mode-tabs { display: flex; gap: 4px; }
.mode-tabs button { flex: 1; height: 30px; border: 1px solid var(--border); background: var(--bg); color: var(--text-2); border-radius: var(--radius-control); cursor: pointer; }
.mode-tabs button.active { background: var(--primary-t); color: var(--primary); border-color: var(--primary); }
.edit-footer, .confirm-close { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
.confirm-close { width: 100%; }
.confirm-close span { margin-right: auto; color: var(--text); font-size: 13px; }
.edit-footer .n-button { min-width: 90px; }
.clipboard-prompt, .duplicate-panel { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 10px; margin-bottom: 10px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--hover); font-size: 12px; }
.duplicate-panel { border-color:var(--status-error); }
.duplicate-record { width:100%; overflow-wrap:anywhere; line-height:1.6; }
.duplicate-record > div { color:var(--text-2); user-select:text; }
.url-actions { display:flex; gap:6px 14px; align-items:center; flex-wrap:wrap; }
.url-actions .n-checkbox:last-child { margin-left:auto; }
.name-controls { width:100%; display:grid; align-items:center; grid-template-columns:34px minmax(0,1fr) 34px; gap:6px; }
.name-controls .n-button { padding:0; color:var(--text-2); }
.favicon-preview { display:inline-flex; position:relative; width:26px; height:26px; align-items:center; justify-content:center; }
.icon-refresh { position:absolute; right:-2px; bottom:-1px; border-radius:50%; background:var(--bg); }
.note-item :deep(.n-form-item-label__text) { display:flex; justify-content:space-between; align-items:center; width:100%; }
.char-count { margin-left:auto; font-size:12px; color:var(--text-2); font-weight:400; }
@media (max-height:700px) { .site-form { gap:8px; } }
.site-info { margin-top: 10px; border-top: 1px solid var(--border); padding-top: 8px; font-size: 12px; color: var(--text-2); }
.site-info summary { cursor: pointer; color: var(--text); font-weight: 600; }
.site-info p { margin: 4px 0; }
</style>
