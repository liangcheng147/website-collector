<script setup lang="ts">
import { computed, ref } from 'vue'
import { NButton, NInput, NModal, NText } from 'naive-ui'
import { useAppStore } from '../store/app'
import type { Category } from '../types'
import AddCategoryModal from './AddCategoryModal.vue'

const RECENT_KEY = 'site-collector-recent-categories'
const store = useAppStore()
const props = defineProps<{ siteIds: string[] }>()
const emit = defineEmits(['close'])
const search = ref('')
const target = ref<string | null>(null)
const showAdd = ref(false)
const recent = ref<string[]>([])
try {
  const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
  if (Array.isArray(raw)) recent.value = raw.filter((x): x is string => typeof x === 'string').slice(0, 5)
} catch { /* ignore */ }

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return store.flatCategories.filter(c => !q || c.name.toLowerCase().includes(q))
})
const recentCategories = computed(() => recent.value
  .map(id => store.flatCategories.find(c => c.id === id))
  .filter((c): c is { id: string; name: string; depth: number } => !!c))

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

function choose(id: string | null) { target.value = id }
function confirm() {
  store.moveSites(props.siteIds, target.value)
  const next = [target.value, ...recent.value.filter(x => x !== target.value)].filter((x): x is string => !!x).slice(0, 5)
  recent.value = next
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  emit('close')
}
function created(id: string) {
  target.value = id
  showAdd.value = false
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    :title="`移动分类（${props.siteIds.length} 项）`"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(520px, 92%)' }"
    data-testid="modal-pick-category"
    @update:show="emit('close')"
  >
    <div class="pick-body">
      <n-input v-model:value="search" size="small" placeholder="搜索分类" data-testid="pick-category-search" />
      <div v-if="recentCategories.length" class="recent">
        <span class="muted">最近</span>
        <n-button v-for="c in recentCategories" :key="c.id" size="tiny" quaternary @click="choose(c.id)">{{ categoryPaths.get(c.id) ?? c.name }}</n-button>
      </div>
      <div class="pick-list" data-testid="pick-category-list">
        <button type="button" class="pick-row" :class="{ active: target === null }" @click="choose(null)" @dblclick="choose(null); confirm()">未分类</button>
        <button
          v-for="c in filtered"
          :key="c.id"
          type="button"
          class="pick-row"
          :class="{ active: target === c.id }"
          :style="{ paddingLeft: 10 + c.depth * 16 + 'px' }"
          @click="choose(c.id)"
          @dblclick="choose(c.id); confirm()"
        >{{ categoryPaths.get(c.id) ?? c.name }}</button>
        <div v-if="!filtered.length" class="muted empty-hint">没有匹配的分类</div>
      </div>
      <n-button size="small" data-testid="pick-category-new" @click="showAdd = true">+ 新建分类</n-button>
      <n-text depth="3">双击分类可直接确认；移动后可在主页按 Ctrl+Z 撤销。</n-text>
    </div>
    <template #footer>
      <div class="actions modal-footer">
        <n-button @click="emit('close')">取消</n-button>
        <n-button type="primary" data-testid="pick-category-confirm" @click="confirm">移动</n-button>
      </div>
    </template>
    <AddCategoryModal v-if="showAdd" :parent-id="null" @created="created" @close="showAdd = false" />
  </n-modal>
</template>

<style scoped>
.pick-body { display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow: auto; }
.recent { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.pick-list { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-md); overflow: auto; max-height: 320px; }
.pick-row { display: block; width: 100%; padding: 7px 10px; border: none; background: transparent; color: var(--text); text-align: left; cursor: pointer; border-bottom: 1px solid var(--border); }
.pick-row:last-child { border-bottom: none; }
.pick-row:hover { background: var(--hover); }
.pick-row.active { background: var(--primary-t); color: var(--primary); font-weight: 600; }
.empty-hint { padding: 12px; text-align: center; }
.muted { font-size: 12px; color: var(--text-2); }
</style>
