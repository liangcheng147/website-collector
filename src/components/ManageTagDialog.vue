<script setup lang="ts">
import { computed, ref } from 'vue'
import { NButton, NCheckbox, NInput, NModal, NRadioGroup, NRadioButton, NSelect, NText } from 'naive-ui'
import { useAppStore } from '../store/app'

const props = defineProps<{
  mode: 'add' | 'batch' | 'merge' | 'delete'
  selectedTags: string[]
}>()
const emit = defineEmits(['close'])
const store = useAppStore()

const names = ref('')
const batchMode = ref<'add' | 'remove'>('add')
const batchTags = ref('')
const scopeCategoryId = ref<string | null>(null)
const includeChildren = ref(true)
const mergeTarget = ref('')
const deleteConfirmed = ref(false)

const title = computed(() => ({
  add: '新建标签',
  batch: '批量加 / 去标签',
  merge: '合并标签',
  delete: '删除标签',
}[props.mode]))

const scopeOptions = computed(() => [
  { label: '全部网站', value: '' },
  ...store.flatCategories.map(c => ({ label: '　'.repeat(c.depth) + c.name, value: c.id })),
])

const addPreview = computed(() => {
  const existing = new Set(store.data.tags.map(t => t.toLowerCase()))
  const batch = new Set<string>()
  const valid: string[] = []
  const skipped: string[] = []
  for (const raw of names.value.split(/\r?\n/)) {
    const name = raw.trim()
    if (!name) { skipped.push(raw); continue }
    const key = name.toLowerCase()
    if (existing.has(key)) { skipped.push(name); continue }
    if (batch.has(key)) { skipped.push(name); continue }
    batch.add(key)
    valid.push(name)
  }
  return { valid, skipped }
})

const batchPreview = computed(() => store.previewTagScope(
  scopeCategoryId.value,
  batchTags.value.split(/[#\s，,]+/).filter(Boolean),
  batchMode.value,
  includeChildren.value,
))

const mergePreview = computed(() => {
  const set = new Set(props.selectedTags)
  const sites = store.data.sites.filter(s => s.tags.some(t => set.has(t)))
  return { siteCount: sites.length }
})

const deleteImpact = computed(() => {
  const set = new Set(props.selectedTags)
  const sites = store.data.sites.filter(s => s.tags.some(t => set.has(t)))
  return { siteCount: sites.length }
})

function onScopeChange(value: string | number | null) {
  scopeCategoryId.value = value ? String(value) : null
}
function confirmAdd() {
  const result = store.addTags(addPreview.value.valid)
  if (result.added.length) emit('close')
  else store.flash('没有可添加的标签')
}
function confirmBatch() {
  const tags = batchTags.value.split(/[#\s，,]+/).map(t => t.trim()).filter(Boolean)
  if (!tags.length) { store.flash('请填写标签'); return }
  if (batchMode.value === 'add') store.addTagsByScope(scopeCategoryId.value, tags, includeChildren.value)
  else store.removeTagsByScope(scopeCategoryId.value, tags, includeChildren.value)
  emit('close')
}
function confirmMerge() {
  const target = mergeTarget.value.trim()
  if (!target) { store.flash('请填写目标标签'); return }
  const result = store.mergeTags(props.selectedTags, target)
  if (result.ok) emit('close')
  else store.flash(result.error ?? '合并失败')
}
function confirmDelete() {
  if (!deleteConfirmed.value) { store.flash('请先确认删除影响'); return }
  store.deleteTags(props.selectedTags)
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
    :style="{ width: 'min(620px, 92%)' }"
    data-testid="modal-tag-dialog"
    @update:show="emit('close')"
  >
    <div v-if="mode === 'add'" class="modal-content">
      <label>标签名称（每行一个，可批量）</label>
      <n-input v-model:value="names" type="textarea" :rows="6" placeholder="前端&#10;后端" data-testid="tag-add-names" />
      <p class="muted" data-testid="tag-add-preview">
        可添加 {{ addPreview.valid.length }} 个，跳过 {{ addPreview.skipped.length }} 个
      </p>
    </div>

    <div v-else-if="mode === 'batch'" class="modal-content">
      <n-radio-group v-model:value="batchMode" data-testid="tag-batch-mode">
        <n-radio-button value="add">批量添加</n-radio-button>
        <n-radio-button value="remove">批量去除</n-radio-button>
      </n-radio-group>
      <label>标签（空格、逗号或换行分隔）</label>
      <n-input v-model:value="batchTags" type="textarea" :rows="3" placeholder="标签1 标签2" data-testid="tag-batch-tags" />
      <label>分类范围</label>
      <n-select :value="scopeCategoryId ?? ''" :options="scopeOptions" data-testid="tag-batch-scope" @update:value="onScopeChange" />
      <n-checkbox v-model:checked="includeChildren" data-testid="tag-batch-children">包含子分类</n-checkbox>
      <p class="muted" data-testid="tag-batch-preview">
        涉及 {{ batchPreview.affected }} 个网站，实际修改 {{ batchPreview.modified }} 个。
      </p>
    </div>

    <div v-else-if="mode === 'merge'" class="modal-content">
      <label>目标标签（新名称或已有标签）</label>
      <n-input v-model:value="mergeTarget" placeholder="目标标签" data-testid="tag-merge-target" />
      <p class="muted" data-testid="tag-merge-preview">
        将合并 {{ props.selectedTags.length }} 个标签，涉及 {{ mergePreview.siteCount }} 个网站；站点标签会去重。
      </p>
    </div>

    <div v-else class="modal-content">
      <p class="muted" data-testid="tag-delete-impact">
        将删除 {{ props.selectedTags.length }} 个标签，涉及 {{ deleteImpact.siteCount }} 个网站。只移除标签关联，保留网站和其他信息。
      </p>
      <n-checkbox v-model:checked="deleteConfirmed" data-testid="tag-delete-confirm-check">我确认删除这些标签</n-checkbox>
      <n-text depth="3">未使用标签也可以删除；回收站中的标签关联不受影响。</n-text>
    </div>

    <template #footer>
      <div class="actions modal-footer">
        <n-button @click="emit('close')">取消</n-button>
        <n-button v-if="mode === 'add'" type="primary" data-testid="tag-add-confirm" @click="confirmAdd">添加</n-button>
        <n-button v-else-if="mode === 'batch'" type="primary" data-testid="tag-batch-confirm" @click="confirmBatch">应用</n-button>
        <n-button v-else-if="mode === 'merge'" type="primary" data-testid="tag-merge-confirm" @click="confirmMerge">合并</n-button>
        <n-button v-else type="error" data-testid="tag-delete-confirm" @click="confirmDelete">删除</n-button>
      </div>
    </template>
  </n-modal>
</template>
