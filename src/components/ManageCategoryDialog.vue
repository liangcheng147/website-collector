<script setup lang="ts">
import { computed, ref } from 'vue'
import { NButton, NCheckbox, NInput, NModal, NRadioGroup, NRadioButton, NSelect, NText } from 'naive-ui'
import { useAppStore } from '../store/app'
import { collectCategoryIds } from '../store/tree'
import type { Category } from '../types'

const props = defineProps<{
  mode: 'add' | 'move' | 'merge' | 'delete'
  selectedIds: string[]
  presetParentId?: string | null
}>()
const emit = defineEmits(['close'])
const store = useAppStore()

const parentId = ref<string | null>(props.presetParentId ?? null)
const names = ref('')
const targetId = ref('')
const mergeSameName = ref(false)
const deleteMode = ref<'move-to-uncategorized' | 'move-to-category' | 'delete-sites'>('move-to-uncategorized')
const deleteTargetId = ref('')

function findCategory(list: Category[], id: string | null): Category | null {
  if (!id) return null
  for (const c of list) {
    if (c.id === id) return c
    const hit = findCategory(c.children, id)
    if (hit) return hit
  }
  return null
}

const selectedSubtree = computed(() => {
  const set = new Set<string>()
  for (const id of props.selectedIds) collectCategoryIds(store.data.categories, id).forEach(x => set.add(x))
  return set
})

const selectedRoots = computed(() => props.selectedIds.filter(id =>
  !props.selectedIds.some(other => other !== id && collectCategoryIds(store.data.categories, other).includes(id)),
))

const parentOptions = computed(() => [
  { label: '（顶级分类）', value: '' },
  ...store.flatCategories
    .filter(c => c.depth < 2 && !selectedSubtree.value.has(c.id))
    .map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })),
])

const moveOptions = computed(() => [
  { label: '（顶级分类）', value: '' },
  ...store.flatCategories
    .filter(c => c.depth < 2 && !selectedSubtree.value.has(c.id))
    .map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })),
])

const mergeOptions = computed(() => store.flatCategories
  .filter(c => !selectedSubtree.value.has(c.id))
  .map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })))

const deleteTargetOptions = computed(() => store.flatCategories
  .filter(c => !selectedSubtree.value.has(c.id))
  .map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })))

const addPreview = computed(() => {
  const parent = findCategory(store.data.categories, parentId.value)
  const list = parent ? parent.children : store.data.categories
  const existing = new Set(list.map(c => c.name.trim()))
  const batch = new Set<string>()
  const valid: string[] = []
  const skipped: { name: string; reason: string }[] = []
  for (const raw of names.value.split(/\r?\n/)) {
    const name = raw.trim()
    if (!name) { skipped.push({ name: raw, reason: '空行' }); continue }
    if (existing.has(name)) { skipped.push({ name, reason: '同级重名' }); continue }
    if (batch.has(name)) { skipped.push({ name, reason: '本批重复' }); continue }
    batch.add(name)
    valid.push(name)
  }
  return { valid, skipped }
})

const mergePreview = computed(() => store.previewCategoryMerge(selectedRoots.value, targetId.value))
const deleteImpact = computed(() => store.categoryImpact(props.selectedIds))

const title = computed(() => ({
  add: '新建 / 批量添加分类',
  move: '移动分类',
  merge: '合并分类',
  delete: '删除分类',
}[props.mode]))

function onParentChange(value: string | number | null) {
  parentId.value = value ? String(value) : null
}
function onTargetChange(value: string | number | null) {
  targetId.value = value ? String(value) : ''
}
function confirmAdd() {
  const result = store.addCategoriesBulk(addPreview.value.valid, parentId.value)
  if (result.added.length) emit('close')
  else store.flash('没有可添加的分类')
}
function confirmMove() {
  const target = targetId.value || null
  let moved = 0
  for (const id of selectedRoots.value) {
    if (target == null) {
      store.moveCategory(id, null)
      moved++
    } else {
      const result = store.moveCategoryRelative(id, target, 'inside')
      if (result.ok) moved++
    }
  }
  if (moved) emit('close')
}
function confirmMerge() {
  const result = store.mergeCategories(selectedRoots.value, targetId.value, { mergeSameNameChildren: mergeSameName.value })
  if (result.ok) emit('close')
  else store.flash(result.error ?? '合并失败')
}
function confirmDelete() {
  if (deleteMode.value === 'move-to-category' && !deleteTargetId.value) {
    store.flash('请选择目标分类')
    return
  }
  store.deleteCategories(props.selectedIds, deleteMode.value, deleteTargetId.value || null)
  emit('close')
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    :title="title"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(720px, 92%)' }"
    data-testid="modal-category-dialog"
    @update:show="emit('close')"
  >
    <div v-if="mode === 'add'" class="modal-content">
      <label>父级分类</label>
      <n-select :value="parentId ?? ''" :options="parentOptions" data-testid="category-add-parent" @update:value="onParentChange" />
      <label>分类名称（每行一个，可批量）</label>
      <n-input v-model:value="names" type="textarea" :rows="6" placeholder="前端&#10;后端" data-testid="category-add-names" />
      <p class="muted" data-testid="category-add-preview">
        可添加 {{ addPreview.valid.length }} 个，跳过 {{ addPreview.skipped.length }} 个
        <template v-if="addPreview.skipped.length">：{{ addPreview.skipped.map(x => `${x.name || '空行'}（${x.reason}）`).join('、') }}</template>
      </p>
    </div>

    <div v-else-if="mode === 'move'" class="modal-content">
      <label>目标位置</label>
      <n-select :value="targetId" :options="moveOptions" data-testid="category-move-target" @update:value="onTargetChange" />
      <p class="muted">所选分类会移动到目标分类内；选择顶级则移到根级。</p>
    </div>

    <div v-else-if="mode === 'merge'" class="modal-content">
      <label>合并到</label>
      <n-select v-model:value="targetId" :options="mergeOptions" data-testid="category-merge-target" />
      <p class="muted" data-testid="category-merge-preview">
        涉及 {{ mergePreview.siteCount }} 个网站、{{ mergePreview.childCount }} 个子分类、{{ mergePreview.starCount }} 个星标。
      </p>
      <p v-if="mergePreview.conflicts.length" class="muted" data-testid="category-merge-conflicts">
        同名子分类：{{ mergePreview.conflicts.join('、') }}。请确认合并方式。
      </p>
      <n-checkbox v-if="mergePreview.conflicts.length" v-model:checked="mergeSameName" data-testid="category-merge-same-name">
        合并同名子分类
      </n-checkbox>
    </div>

    <div v-else class="modal-content">
      <p class="muted" data-testid="category-delete-impact">
        将删除 {{ props.selectedIds.length }} 个分类，涉及 {{ deleteImpact.siteCount }} 个网站、{{ deleteImpact.childCount }} 个子分类、{{ deleteImpact.starCount }} 个星标。
      </p>
      <n-radio-group v-model:value="deleteMode" data-testid="category-delete-mode">
        <n-radio-button value="move-to-uncategorized">网站移入未分类</n-radio-button>
        <n-radio-button value="move-to-category">移到指定分类</n-radio-button>
        <n-radio-button value="delete-sites">连同网站删除</n-radio-button>
      </n-radio-group>
      <template v-if="deleteMode === 'move-to-category'">
        <label>目标分类</label>
        <n-select v-model:value="deleteTargetId" :options="deleteTargetOptions" data-testid="category-delete-target" />
      </template>
      <n-text v-if="deleteMode === 'delete-sites'" depth="3" type="warning">网站会移入回收站，可恢复。</n-text>
    </div>

    <template #footer>
      <div class="actions modal-footer">
        <n-button @click="emit('close')">取消</n-button>
        <n-button v-if="mode === 'add'" type="primary" data-testid="category-add-confirm" @click="confirmAdd">添加</n-button>
        <n-button v-else-if="mode === 'move'" type="primary" data-testid="category-move-confirm" @click="confirmMove">移动</n-button>
        <n-button v-else-if="mode === 'merge'" type="primary" data-testid="category-merge-confirm" @click="confirmMerge">合并</n-button>
        <n-button v-else type="error" data-testid="category-delete-confirm" @click="confirmDelete">删除</n-button>
      </div>
    </template>
  </n-modal>
</template>
