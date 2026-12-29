<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { NButton } from 'naive-ui'
import { ArrowLeft, Settings } from 'lucide-vue-next'
import ManageCategories from './ManageCategories.vue'
import ManageTags from './ManageTags.vue'
import ManageDuplicates from './ManageDuplicates.vue'
import ManageHealth from './ManageHealth.vue'
import { useAppStore } from '../store/app'

const MANAGE_TAB_KEY = 'site-collector-manage-tab'
type Tab = 'categories' | 'tags' | 'duplicates' | 'health'

const emit = defineEmits(['back', 'dead-cleanup', 'settings', 'open', 'edit', 'add'])
const store = useAppStore()

function readTab(): Tab {
  try {
    const raw = localStorage.getItem(MANAGE_TAB_KEY)
    // 旧版本把设置当作第五个页签：回退到分类，避免空白页
    if (raw === 'categories' || raw === 'tags' || raw === 'duplicates' || raw === 'health') return raw
  } catch { /* ignore */ }
  return 'categories'
}

const active = ref<Tab>(readTab())
const searches = reactive<Record<'categories' | 'tags' | 'health', string>>({ categories: '', tags: '', health: '' })

const abnormalCount = computed(() => store.data.sites.filter(s => !s.checkIgnored &&
  (['dead', 'error', 'restricted', 'suspect'].includes(s.status) || s.checkEvidence?.verdict === 'incomplete')).length)
const tabs = computed(() => [
  { id: 'categories' as const, label: '分类', count: store.flatCategories.length },
  { id: 'tags' as const, label: '标签', count: store.data.tags.length },
  { id: 'duplicates' as const, label: '重复链接', count: store.duplicateGroups.length },
  { id: 'health' as const, label: '链接健康', count: abnormalCount.value },
])

function setTab(tab: Tab) {
  active.value = tab
  try { localStorage.setItem(MANAGE_TAB_KEY, tab) } catch { /* ignore */ }
}
function focusTab(id: Tab) {
  document.querySelector<HTMLElement>(`.manage-tabs button[data-name="${id}"]`)?.focus()
}
/** 页签方向键 / Home / End：切换并移动焦点 */
function onTabKeydown(e: KeyboardEvent, index: number) {
  const list = tabs.value
  let next = -1
  if (e.key === 'ArrowRight') next = (index + 1) % list.length
  else if (e.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = list.length - 1
  else return
  e.preventDefault()
  setTab(list[next].id)
  void nextTick(() => focusTab(list[next].id))
}
const settingsBtnEl = ref<{ $el?: unknown } | null>(null)
/** 设置弹窗关闭后由主界面调用，焦点回到齿轮 */
function focusSettings() {
  const el = settingsBtnEl.value?.$el
  if (el instanceof HTMLElement) el.focus()
}
defineExpose({ focusSettings })

function onCtrlF(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') return
  if (active.value === 'duplicates') return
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
      <n-button secondary size="small" data-testid="manage-back" title="返回主页面" @click="emit('back')"><ArrowLeft :size="14" /> 返回</n-button>
      <span class="manage-title">管理</span>
      <div class="manage-tabs" role="tablist" aria-label="管理分区">
        <button
          v-for="(tab, i) in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="active === tab.id"
          :tabindex="active === tab.id ? 0 : -1"
          :data-name="tab.id"
          :class="{ active: active === tab.id }"
          @click="setTab(tab.id)"
          @keydown="onTabKeydown($event, i)"
        >
          {{ tab.label }}<span v-if="tab.count" class="tab-count">{{ tab.count }}</span>
        </button>
      </div>
      <n-button
        ref="settingsBtnEl"
        quaternary
        circle
        class="manage-settings-btn"
        data-testid="manage-settings-open"
        title="设置"
        aria-label="设置"
        @click="emit('settings')"
      ><Settings :size="16" /></n-button>
    </div>
    <div class="manage-content">
      <ManageCategories v-if="active === 'categories'" v-model:search="searches.categories" @back="emit('back')" />
      <ManageTags v-else-if="active === 'tags'" v-model:search="searches.tags" @back="emit('back')" />
      <ManageDuplicates v-else-if="active === 'duplicates'" />
      <ManageHealth v-else v-model:search="searches.health"
        @dead-cleanup="emit('dead-cleanup')" @open="emit('open', $event)" @edit="emit('edit', $event)" @add="emit('add')" />
    </div>
  </div>
</template>
