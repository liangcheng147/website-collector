<script setup lang="ts">
import { NModal, NSelect, NCheckbox, NButton, NText, NSwitch } from 'naive-ui'
import { TABLE_COLUMNS } from '../composables/tableColumns'
import { resetTableLayout, tableLayout } from '../composables/useTableLayout'
import { resetSidebarWidth } from '../composables/useSidebarResize'
import { useAppStore } from '../store/app'

const emit = defineEmits<{ close: [] }>()
const store = useAppStore()
const densityOptions = [
  { label: '紧凑（32px）', value: 32 },
  { label: '标准（40px）', value: 40 },
  { label: '舒适（56px）', value: 56 },
]
function toggleColumn(key: string, checked: boolean) {
  if (key === 'name') return
  tableLayout.hidden = checked
    ? tableLayout.hidden.filter(k => k !== key)
    : [...new Set([...tableLayout.hidden, key])]
}
function setPreference(key: 'showSiteIcons' | 'simplifyUrl' | 'showStarColumn' | 'starFirst' | 'showCategoryCounts' | 'hideZeroCounts', value: boolean) {
  void store.updateSettings({ [key]: value })
}
function resetLayout() {
  resetTableLayout()
  resetSidebarWidth()
  store.resetSort()
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    title="列表显示设置"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(440px, 92%)' }"
    data-testid="modal-list-settings"
    @update:show="emit('close')"
  >
    <div class="list-settings">
      <div class="field">
        <NText class="label" depth="1">行高</NText>
        <NSelect v-model:value="tableLayout.height" :options="densityOptions" />
      </div>
      <div class="field">
        <NText class="label" depth="1">显示列</NText>
        <div class="columns">
          <NCheckbox
            v-for="col in TABLE_COLUMNS"
            :key="col.key"
            :checked="!tableLayout.hidden.includes(col.key)"
            :disabled="col.key === 'name'"
            @update:checked="v => toggleColumn(col.key, v)"
          >{{ col.label }}</NCheckbox>
        </div>
      </div>
      <div class="field">
        <NText class="label" depth="1">列表显示</NText>
        <div class="preferences">
          <label class="pref-row">
            <span>显示站点图标</span>
            <NSwitch :value="store.settings.showSiteIcons !== false" data-testid="list-show-icons" @update:value="v => setPreference('showSiteIcons', v)" />
          </label>
          <label class="pref-row">
            <span>简化网址显示</span>
            <NSwitch :value="store.settings.simplifyUrl !== false" data-testid="list-simplify-url" @update:value="v => setPreference('simplifyUrl', v)" />
          </label>
          <label class="pref-row">
            <span>显示星标</span>
            <NSwitch :value="store.settings.showStarColumn !== false" data-testid="list-show-star" @update:value="v => setPreference('showStarColumn', v)" />
          </label>
          <label class="pref-row">
            <span>星标优先</span>
            <NSwitch :value="store.settings.starFirst !== false" data-testid="list-star-first" @update:value="v => setPreference('starFirst', v)" />
          </label>
          <label class="pref-row">
            <span>显示分类计数</span>
            <NSwitch :value="store.settings.showCategoryCounts !== false" data-testid="list-category-counts" @update:value="v => setPreference('showCategoryCounts', v)" />
          </label>
          <label class="pref-row">
            <span>隐藏零计数</span>
            <NSwitch :value="store.settings.hideZeroCounts !== false" data-testid="list-hide-zero" @update:value="v => setPreference('hideZeroCounts', v)" />
          </label>
        </div>
      </div>
      <NText depth="3" class="hint">名称列始终保留；列表标签最多显示 2 个，侧栏常用标签 6 个，侧栏默认 190px。布局会记住到下次启动。</NText>
    </div>
    <template #footer>
      <div class="actions modal-footer">
        <NButton data-testid="btn-reset-layout" @click="resetLayout">恢复布局</NButton>
        <NButton type="primary" @click="emit('close')">完成</NButton>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.list-settings { display: flex; flex-direction: column; gap: 14px; }
.field { display: flex; flex-direction: column; gap: 8px; }
.label { font-size: 12px; font-weight: 600; }
.columns { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.preferences { display: flex; flex-direction: column; gap: 8px; }
.pref-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-size: 12px; }
.hint { font-size: 12px; }
</style>