<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { ChevronDown, ChevronRight, Check, Plus, X } from 'lucide-vue-next'
import type { Category, Lookup, Recent } from './api'
const props = defineProps<{ library: Lookup; recent: Recent }>()
const category = defineModel<string | null>('category', { required: true })
const newName = defineModel<string>('newName', { required: true })
const tags = defineModel<string[]>('tags', { required: true })
const section = ref<'tag' | 'cat' | null>(null)
const query = ref('')
const text = ref('')
const creating = ref(false)
const name = ref('')
const expanded = ref(new Set<string>())
const area = ref<HTMLElement>()
const tagInput = ref<HTMLInputElement>()
const search = ref<HTMLInputElement>()
const choices = ref<HTMLElement>()
const folderInput = ref<HTMLInputElement>()

function flatten(
  nodes: Category[],
  all: boolean,
  parent = '',
  depth = 0,
): { item: Category; path: string; depth: number }[] {
  return nodes.flatMap((item) => {
    const path = parent ? parent + ' / ' + item.name : item.name
    return [
      { item, path, depth },
      ...(all || expanded.value.has(item.id) ? flatten(item.children ?? [], all, path, depth + 1) : []),
    ]
  })
}
const all = computed(() => flatten(props.library.categories, true))
const byId = computed(() => new Map(all.value.map((x) => [x.item.id, x.path])))
const matches = computed(() =>
  query.value.trim()
    ? all.value.filter((x) => x.path.toLowerCase().includes(query.value.trim().toLowerCase()))
    : flatten(props.library.categories, false),
)
const recentFolders = computed(() => props.recent.categories.filter((id) => byId.value.has(id)))
const label = computed(() =>
  newName.value
    ? newName.value + '（新建）'
    : category.value
      ? byId.value.get(category.value) || '分类已移除，请重选'
      : '未分类',
)
const searchTags = computed(() => {
  const q = text.value.trim().toLowerCase()
  if (!q) return props.recent.tags.filter((t) => props.library.tags.includes(t))
  return [...new Set([...props.library.tags, ...tags.value])]
    .filter((t) => t.toLowerCase().includes(q))
    .slice(0, 24)
})
const duplicate = computed(() => props.library.categories.some((c) => c.name === name.value.trim()))

function close() {
  section.value = null
  query.value = ''
  creating.value = false
}
const exactTag = computed(() => props.library.tags.find(t => t.toLowerCase() === text.value.trim().toLowerCase()))
function commitTag() {
  const value = exactTag.value || text.value.trim()
  if (value && !tags.value.some(t => t.toLowerCase() === value.toLowerCase())) {
    tags.value = [...tags.value, value]
  }
  text.value = ''
}
defineExpose({ close, commitTag, pending: computed(() => !!text.value.trim() || (creating.value && !!name.value.trim())) })

// The menu floats inside the extension viewport and never changes the form height.
function positionMenu() {
  const menu = choices.value
  const anchor = menu?.parentElement?.querySelector('.field')
  if (!menu || !anchor) return
  const box = anchor.getBoundingClientRect()
  const above = box.top - 8
  const below = innerHeight - box.bottom - 8
  const up = below < 235 && above > below
  Object.assign(menu.style, {
    left: box.left + 'px', width: box.width + 'px',
    top: up ? 'auto' : box.bottom + 4 + 'px',
    bottom: up ? innerHeight - box.top + 4 + 'px' : 'auto',
    maxHeight: Math.max(80, up ? above : below) + 'px',
  })
}
function reveal() { void nextTick(positionMenu) }
function open(which: 'tag' | 'cat') {
  if (section.value === which) return
  close()
  section.value = which
  nextTick(() => {
    ;(which === 'tag' ? tagInput : search).value?.focus({ preventScroll: true })
    reveal()
  })
}
function choose(id: string | null, created = '') {
  category.value = id
  newName.value = created
  close()
}
function start() {
  creating.value = true
  name.value = query.value.trim()
  nextTick(() => folderInput.value?.focus())
}
function create() {
  if (!duplicate.value && name.value.trim()) choose(null, name.value.trim())
}
function toggle(t: string) {
  tags.value = tags.value.includes(t) ? tags.value.filter((x) => x !== t) : [...tags.value, t]
  text.value = ''
  tagInput.value?.focus({ preventScroll: true })
  reveal()
}
function enter(e: KeyboardEvent) {
  if (e.isComposing || !text.value.trim()) return
  e.preventDefault()
  commitTag()
  reveal()
}
// Wait for click to finish before shrinking the form. Otherwise the save button
// can move away between pointerdown and pointerup.
let pressing = false
const down = () => {
  pressing = true
}
const up = () => {
  pressing = false
}
function outside(e: Event) {
  if (pressing || !section.value || !area.value) return
  const container = area.value.querySelector('[data-group="' + section.value + '"]')
  if (!container || !e.composedPath().includes(container)) close()
}
onMounted(() => {
  window.addEventListener('resize', positionMenu)
  document.addEventListener('scroll', positionMenu, true)
  document.addEventListener('pointerdown', down)
  document.addEventListener('pointerup', up)
  document.addEventListener('pointercancel', up)
  document.addEventListener('click', outside)
  document.addEventListener('focusin', outside)
})
onUnmounted(() => {
  window.removeEventListener('resize', positionMenu)
  document.removeEventListener('scroll', positionMenu, true)
  document.removeEventListener('pointerdown', down)
  document.removeEventListener('pointerup', up)
  document.removeEventListener('pointercancel', up)
  document.removeEventListener('click', outside)
  document.removeEventListener('focusin', outside)
})
</script>
<template>
  <div ref="area" @keydown.esc="section && ($event.stopPropagation(), close())">
    <div data-group="cat">
      <label for="category">分类</label>
      <button
        id="category"
        class="field"
        :aria-expanded="section === 'cat'"
        @click="section === 'cat' ? close() : open('cat')"
      >
        <span>{{ label }}</span
        ><ChevronDown />
      </button>
      <div class="choices" ref="choices" v-if="section === 'cat'">
        <input ref="search" aria-label="搜索分类" v-model="query" placeholder="搜索分类…" />
        <div class="list">
          <template v-if="!query.trim()">
            <button @click="choose(null)">未分类<Check v-if="!category && !newName" /></button>
            <small v-if="recentFolders.length">最近使用</small>
            <button v-for="id in recentFolders" :key="id" @click="choose(id)">{{ byId.get(id) }}</button>
            <small>全部分类</small>
          </template>
          <div
            class="row"
            v-for="row in matches"
            :key="row.item.id"
            :style="{ paddingLeft: query.trim() ? '0' : Math.min(row.depth, 6) * 13 + 'px' }"
          >
            <button
              v-if="!query.trim() && row.item.children?.length"
              aria-label="展开或折叠"
              :aria-expanded="expanded.has(row.item.id)"
              @click="expanded.has(row.item.id) ? expanded.delete(row.item.id) : expanded.add(row.item.id)"
            >
              <ChevronDown v-if="expanded.has(row.item.id)" /><ChevronRight v-else />
            </button>
            <button :title="row.path" @click="choose(row.item.id)">
              {{ query.trim() ? row.path : row.item.name }}<Check v-if="category === row.item.id" />
            </button>
          </div>
          <small v-if="!matches.length">没有匹配分类</small>
        </div>
        <button class="link" v-if="!creating" @click="start"><Plus />新建分类</button>
        <template v-else>
          <div class="row">
            <input
              ref="folderInput"
              v-model="name"
              placeholder="新建一级分类"
              @keydown.enter="!$event.isComposing && create()"
            />
            <button :disabled="!name.trim() || duplicate" @click="create">确定</button>
          </div>
          <small v-if="duplicate">已有同名分类</small>
        </template>
      </div>
    </div>
    <div data-group="tag">
      <label for="tag">标签</label>
      <div
        class="field tags"
        @click.self="tagInput?.focus()"
      >
        <button class="chip" v-for="t in tags" :key="t" :aria-label="'移除 ' + t" @click="toggle(t)">
          {{ t }}<X />
        </button>
        <input
          ref="tagInput"
          v-model="text"
          id="tag"
          autocomplete="off"
          placeholder="输入标签，回车添加"
          @focus="open('tag')"
          @click="open('tag')"
          @keydown.enter="enter"
          @input="reveal"
        />
        <button aria-label="切换标签候选" @click="section === 'tag' ? close() : open('tag')">
          <ChevronDown />
        </button>
      </div>
      <div v-if="section === 'tag'" ref="choices" class="choices">
        <small>{{
          text.trim() ? '匹配标签' : searchTags.length ? '最近使用' : '输入标签名称，回车添加'
        }}</small>
        <div class="chips">
          <button
            class="chip"
            v-for="t in searchTags"
            :key="t"
            :aria-pressed="tags.includes(t)"
            @click="toggle(t)"
          >
            {{ t }}
          </button>
          <button class="chip" v-if="text.trim() && !exactTag" @click="commitTag">
            <Plus />创建“{{ text.trim() }}”
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
