<script setup lang="ts">
import { computed } from 'vue'
import { Trash2, Undo2, X } from 'lucide-vue-next'
import { NButton, NCheckbox, useDialog } from 'naive-ui'
import { useAppStore } from '../store/app'
import EmptyState from './EmptyState.vue'
import { useSelection } from '../composables/useSelection'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import type { TrashedSite } from '../types'
const store = useAppStore()
const dialog = useDialog()

const list = () => store.trashedSites.map((t: TrashedSite) => t.site.id)
const sel = useSelection(list)
const someSelected = computed(() => sel.selected.value.length > 0 && !sel.allSelected.value)
function restore(ids: string[]) {
  if (!ids.length) return
  dialog.warning({
    ...CANCEL_FOCUS_DIALOG,
    title: '恢复站点',
    content: `确定恢复选中的 ${ids.length} 项？恢复后回到主页，原分类不存在时归入未分类。`,
    positiveText: '恢复',
    negativeText: '取消',
    onPositiveClick: () => {
      const conflicts = store.restoreSites(ids)
      sel.clear()
      if (!conflicts.length) return
      dialog.warning({
        ...CANCEL_FOCUS_DIALOG,
        title: '恢复时发现相同网址',
        content: `已恢复 ${ids.length - conflicts.length} 条，另有 ${conflicts.length} 条重复。可合并备注和标签、保留两条，或关闭并留在回收站。`,
        positiveText: '合并备注和标签', negativeText: '保留两条',
        onPositiveClick: () => { store.restoreSites(conflicts, 'merge') },
        onNegativeClick: () => { store.restoreSites(conflicts, 'keep') },
      })
    },
  })
}
const selIds = () => [...sel.selected.value]
function askDelete(ids: string[]) {
  if (!ids.length) return
  dialog.error({
    ...CANCEL_FOCUS_DIALOG,
    title: '彻底删除',
    content: `确定永久删除选中的 ${ids.length} 项？此操作不可恢复。删除后将从回收站移除，无法再恢复。`,
    positiveText: '彻底删除',
    negativeText: '取消',
    onPositiveClick: () => { store.permanentlyDeleteSites(ids); sel.clear() },
  })
}
function askEmpty() {
  if (!store.trashedSites.length) return
  dialog.error({
    ...CANCEL_FOCUS_DIALOG,
    title: '清空回收站',
    content: '确定清空整个回收站？所有已删除网站将永久移除。此操作不可恢复。',
    positiveText: '清空',
    negativeText: '取消',
    onPositiveClick: () => { store.emptyRecycle(); sel.clear() },
  })
}
</script>

<template>
  <div>
    <div v-if="sel.selected.value.length" class="batchbar">
      <b>已选 {{ sel.selected.value.length }} 项</b>
      <n-button size="small" @click="restore(selIds())"><Undo2 :size="14" /> 恢复所选</n-button>
      <n-button size="small" type="error" @click="askDelete(selIds())"><X :size="14" /> 彻底删除所选</n-button>
      <n-button size="small" class="batch-cancel" @click="sel.clear()"><X :size="14" /> 取消选择</n-button>
    </div>
    <div v-else class="batchbar">
      <b>回收站 · {{ store.trashedSites.length }} 项</b>
      <n-button size="small" type="error" class="batch-cancel" @click="askEmpty">清空回收站</n-button>
    </div>
    <table class="site-table">
      <thead><tr>
        <th><n-checkbox :checked="sel.allSelected.value" :indeterminate="someSelected" @update:checked="sel.selectAll()" /></th>
        <th>名称</th><th>链接</th><th>删除时间</th><th></th>
      </tr></thead>
      <tbody>
        <tr v-for="t in store.trashedSites" :key="t.site.id"
          :class="{ 'row-selected': sel.selected.value.includes(t.site.id) }"
          data-ctx="recycle" :data-recycle-id="t.site.id"
          @click="sel.onRowClick($event, t.site.id)">
          <td><n-checkbox :checked="sel.selected.value.includes(t.site.id)" @update:checked="sel.toggle(t.site.id)" @click.stop /></td>
          <td>{{ t.site.name }}</td>
          <td class="muted">{{ t.site.url }}</td>
          <td class="muted">{{ t.deletedAt.slice(0, 10) }}</td>
          <td>
            <n-button size="small" @click.stop="restore([t.site.id])">恢复</n-button>
            <n-button size="small" type="error" @click.stop="askDelete([t.site.id])">彻底删除</n-button>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="store.trashedSites.length === 0" class="empty-state">
      <EmptyState :icon="Trash2" title="回收站为空" hint="已删除的网站会暂时存放在这里，可以随时恢复">
        <n-button size="small" data-testid="recycle-back" @click="store.setView({ kind: 'all' })">返回全部</n-button>
      </EmptyState>
    </div>
  </div>
</template>

<style scoped>
.batchbar .batch-cancel { margin-left: auto; }
</style>
