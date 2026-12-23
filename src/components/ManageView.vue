<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { NButton } from 'naive-ui'
import { ArrowLeft } from 'lucide-vue-next'
import ManageCategories from './ManageCategories.vue'
import ManageTags from './ManageTags.vue'
import ManageDuplicates from './ManageDuplicates.vue'
import ManageHealth from './ManageHealth.vue'
import ManageSettings from './ManageSettings.vue'
import { useAppStore } from '../store/app'

const MANAGE_TAB_KEY = 'site-collector-manage-tab'
type Tab = 'categories' | 'tags' | 'duplicates' | 'health' | 'settings'

const emit = defineEmits(['back', 'dead-cleanup', 'settings', 'open', 'edit', 'add'])
const store = useAppStore()

function readTab(): Tab {
  try {
    const raw = localStorage.getItem(MANAGE_TAB_KEY)
    if (raw === 'categories' || raw === 'tags' || raw === 'duplicates' || raw === 'health' || raw === 'settings') return raw
  } catch { /* ignore */ }
  return 'categories'
}

const active = ref<Tab>(readTab())
const searches = reactive<Record<'categories' | 'tags' | 'health', string>>({ categories: '', tags: '', health: '' })

const abnormalCount = computed(() => store.data.sites.filter(s => s.status === 'dead' || s.status === 'error' || s.status === 'restricted').length)
const tabs = computed(() => [
  { id: 'categories' as const, label: '分类', count: store.flatCategories.length },
  { id: 'tags' as const, label: '标签', count: store.data.tags.length },
  { id: 'duplicates' as const, label: '重复链接', count: store.duplicateGroups.length },
  { id: 'health' as const, label: '链接健康', count: abnormalCount.value },
  { id: 'settings' as const, label: '设置', count: 0 },
])

function setTab(tab: Tab) {
  active.value = tab
  try { localStorage.setItem(MANAGE_TAB_KEY, tab) } catch { /* ignore */ }
}
function onCtrlF(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') return
  if (active.value === 'duplicates' || active.value === 'settings') return
  e.preventDefault()
  e.stopPropagation()
  document.querySelector<HTMLInputElement>('[data-testid="manage-search"] input')?.focus()
}
function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (document.querySelector('.n-modal, .n-dialog')) return
  if (document.querySelector('.n-dropdown-menu, .n-popover')) {
    document.body.click()
    return
  }
  const search = active.value === 'categories' || active.value === 'tags' || active.value === 'health'
    ? searches[active.value]
    : ''
  if (search) {
    searches[active.value as 'categories' | 'tags' | 'health'] = ''
    return
  }
  emit('back')
}
onMounted(() => {
  window.addEventListener('keydown', onCtrlF, true)
  window.addEventListener('keydown', onEscape, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onCtrlF, true)
  window.removeEventListener('keydown', onEscape, true)
})
</script>

<template>
  <div class="manage">
    <div class="manage-bar">
      <n-button secondary size="small" data-testid="manage-back" @click="emit('back')"><ArrowLeft :size="14" /> 返回主页面</n-button>
      <span class="manage-title">管理</span>
      <div class="manage-tabs" role="tablist" aria-label="管理分区">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="active === tab.id"
          :data-name="tab.id"
          :class="{ active: active === tab.id }"
          @click="setTab(tab.id)"
        >
          {{ tab.label }}<span v-if="tab.count" class="tab-count">{{ tab.count }}</span>
        </button>
      </div>
    </div>
    <div class="manage-content">
      <ManageCategories v-if="active === 'categories'" v-model:search="searches.categories" @back="emit('back')" />
      <ManageTags v-else-if="active === 'tags'" v-model:search="searches.tags" @back="emit('back')" />
      <ManageDuplicates v-else-if="active === 'duplicates'" />
      <ManageHealth v-else-if="active === 'health'" v-model:search="searches.health"
        @dead-cleanup="emit('dead-cleanup')" @open="emit('open', $event)" @edit="emit('edit', $event)" @add="emit('add')" />
      <ManageSettings v-else @settings="emit('settings')" />
    </div>
  </div>
</template>
