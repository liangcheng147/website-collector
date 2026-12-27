<script setup lang="ts">
import { computed, onMounted, ref, nextTick } from 'vue'
import { BookmarkCheck, BookmarkPlus, Check, ExternalLink, Globe, Star } from 'lucide-vue-next'
import {
  api,
  CONNECTION_CHANGED,
  errors,
  type Category,
  type Config,
  type Entry,
  type Lookup,
  type Recent,
  type Site,
} from './api'
import Pickers from './Pickers.vue'

const props = defineProps<{ entry: Entry; data: Lookup; config: Config }>()
const emit = defineEmits<{ saving: [boolean]; offline: []; online: [] }>()
const library = ref(props.data)
const source = new URL(props.entry.url)
const icon = ref(
  /^data:image\/(png|webp|jpeg|x-icon);base64,/i.test(props.entry.icon || '') ? props.entry.icon : '',
)
function record(index: number): Site {
  const existing = library.value.matches[index]
  return {
    id: existing?.id,
    name: existing?.name || props.entry.title || source.hostname,
    categoryId: existing?.categoryId ?? null,
    tags: [...(existing?.tags ?? [])],
    note: [existing?.note, props.entry.selection].filter(Boolean).join('\n'),
    starred: existing?.starred ?? false,
  }
}
const form = ref(record(0))
const selected = ref(0)
const needsChoice = computed(() => selected.value < 0)
const showSelector = computed(() => library.value.matches.length > (needsChoice.value ? 0 : 1))
const newCategory = ref('')
const error = ref('')
const busy = ref(false)
const success = ref(false)
const conflict = ref(false)
const rechecking = ref(false)
const recent = ref<Recent>({ categories: [], tags: [] })
const changed = computed(
  () => JSON.stringify(form.value) !== JSON.stringify(record(selected.value)) || !!newCategory.value,
)
const alertBox = ref<HTMLElement>()
const pickers = ref<InstanceType<typeof Pickers>>()

onMounted(async () => {
  const k = 'recent-' + library.value.scope
  const values = await chrome.storage.local
    .get(k)
    .then((items) => items[k])
    .catch(() => undefined)
  if (values) recent.value = values
})
function reset(i: number) {
  selected.value = i
  form.value = record(i)
  newCategory.value = ''
  conflict.value = false
  error.value = ''
}
function change(event: Event) {
  const input = event.target as HTMLSelectElement
  if (changed.value && !confirm('放弃当前未保存的修改，切换到另一条收藏？')) {
    input.value = String(selected.value)
    return
  }
  reset(Number(input.value))
}
async function report(code: number) {
  if ([CONNECTION_CHANGED, 0, 401, 504].includes(code)) emit('offline')
  if ([0, 409, 504].includes(code)) conflict.value = true
  error.value = errors[code] || '未能保存，请重试。'
  await nextTick()
  alertBox.value?.scrollIntoView({ block: 'nearest' })
}
function hasCategory(categories: Category[], id: string): boolean {
  return categories.some((c) => c.id === id || hasCategory(c.children || [], id))
}
// Prepare before storing a new connection. Cancelling or failing to store it
// must leave both the previous library and the draft untouched.
function prepareRefresh(current: Lookup) {
  const id = form.value.id
  const index = id ? current.matches.findIndex(item => item.id === id) : -1
  const unchanged = id
    ? index >= 0 && JSON.stringify(current.matches[index]) === JSON.stringify(library.value.matches[selected.value])
    : !current.matches.length && !needsChoice.value
  if (!unchanged && !confirm('当前网页的收藏记录已变化。载入最新记录会替换这里的输入，是否继续？')) {
    return null
  }
  return () => {
    library.value = current
    if (!unchanged) {
      reset(index)
      return
    }
    selected.value = id ? index : 0
    error.value = conflict.value ? '已刷新，请核对分类和内容后再次保存。' : ''
    if (form.value.categoryId && !hasCategory(current.categories, form.value.categoryId)) {
      form.value.categoryId = null
      error.value = '原分类已移除，请重新选择分类或保存到未分类。'
    }
    conflict.value = false
  }
}
defineExpose({ prepareRefresh })
async function review() {
  rechecking.value = true
  emit('saving', true)
  try {
    const current = await api<Lookup>(props.config, 'lookup', { url: props.entry.url })
    emit('online')
    if (current.scope !== library.value.scope) {
      error.value = '已切换收藏库，请关闭弹窗并重新打开。'
      return
    }
    prepareRefresh(current)?.()
  } catch (e) {
    await report(Number(e))
  } finally {
    rechecking.value = false
    emit('saving', false)
  }
}
async function focus() {
  try {
    await api(props.config, 'focus', {})
  } catch (e) {
    await report(Number(e))
  }
}
async function save() {
  if (busy.value || conflict.value || rechecking.value || needsChoice.value) return
  pickers.value?.close()
  if (!form.value.name.trim() || form.value.note.length > 200) {
    error.value = !form.value.name.trim() ? '请填写网站名称。' : '备注不能超过 200 字，请精简后再保存。'
    await nextTick()
    alertBox.value?.scrollIntoView({ block: 'nearest' })
    return
  }
  error.value = ''
  busy.value = true
  emit('saving', true)
  const body = {
    ...form.value,
    mode: form.value.id ? 'update' : 'create',
    revision: library.value.revision,
    url: props.entry.url,
    ...(newCategory.value ? { categoryId: undefined, newCategoryName: newCategory.value } : {}),
  }
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'save', scope: library.value.scope, connectionId: props.config.connectionId, body,
    })
    if (!res?.id) throw res?.error ?? 504
    success.value = true
    emit('online')
    window.setTimeout(() => window.close(), 800)
  } catch (e) {
    busy.value = false
    emit('saving', false)
    await report(typeof e === 'number' ? e : 504)
  }
}
</script>
<template>
  <main>
    <fieldset :disabled="busy || rechecking">
      <div class="spread">
        <div class="row source" :title="source.href">
          <img v-if="icon" :src="icon" width="20" height="20" alt="" @error="icon = ''" />
          <Globe v-else /><span>{{ source.hostname }}</span>
        </div>
        <button v-if="!needsChoice" :aria-pressed="form.starred" aria-label="星标收藏" @click="form.starred = !form.starred">
          <Star />
        </button>
      </div>
      <div v-if="needsChoice" class="info" role="status">
        {{ library.matches.length ? '收藏记录已变化，请重新选择要编辑的记录。' : '原记录已移除，是否重新收藏这个网页？' }}
        <button v-if="!library.matches.length" @click="reset(0)">重新收藏</button>
      </div>
      <div v-else-if="form.id" class="info row">
        <BookmarkCheck />{{
          library.matches.length > 1 ? '请选择要编辑的记录' : '已收藏，保存后将更新这条记录'
        }}
      </div>
      <select v-if="showSelector" aria-label="选择已有记录" :value="selected" @change="change">
        <option v-if="needsChoice" disabled :value="-1">请选择一条收藏</option>
        <option v-for="(item, i) in library.matches" :key="item.id" :value="i">
          {{ i + 1 }} · {{ item.name }} · {{ item.id }}
        </option>
      </select>
      <template v-if="!needsChoice">
        <label for="name">网站名称</label>
        <input id="name" v-model="form.name" />
        <Pickers
          :key="selected + ':' + library.revision"
          ref="pickers"
          v-model:category="form.categoryId"
          v-model:new-name="newCategory"
          v-model:tags="form.tags"
          :library="library"
          :recent="recent"
        />
        <label for="note" class="spread">
          备注<small :class="{ invalid: form.note.length > 200 }">{{ form.note.length }} / 200</small>
        </label>
        <textarea id="note" rows="2" placeholder="添加备注（可选）" v-model="form.note"></textarea>
      </template>
      <div ref="alertBox" v-if="error" role="alert" class="error">
        {{ error }}
        <button v-if="conflict" @click="review">重新核对</button>
      </div>
    </fieldset>
  </main>
  <footer>
    <button :disabled="busy || rechecking" @click="focus"><ExternalLink />打开归集</button>
    <button id="save" :disabled="busy || conflict || rechecking || needsChoice" class="primary" @click="save">
      <Check v-if="form.id || success" /><BookmarkPlus v-else />
      {{ success ? (form.id ? '已更新' : '已收藏') : busy ? '正在保存…' : form.id ? '保存修改' : '保存收藏' }}
    </button>
  </footer>
</template>
