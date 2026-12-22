<script setup lang="ts">
import { NModal, NSelect, NCheckbox, NButton, NText } from 'naive-ui'
import { TABLE_COLUMNS } from '../composables/tableColumns'
import { resetTableLayout, tableLayout } from '../composables/useTableLayout'

const emit = defineEmits<{ close: [] }>()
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
      <NText depth="3" class="hint">名称列始终保留；布局会记住到下次启动。</NText>
    </div>
    <template #footer>
      <div class="actions modal-footer">
        <NButton @click="resetTableLayout">恢复默认</NButton>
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
.hint { font-size: 12px; }
</style>
