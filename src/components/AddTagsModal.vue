<script setup lang="ts">
import { computed, ref } from 'vue'
import { NButton, NCheckbox, NForm, NFormItem, NModal, NText } from 'naive-ui'
import TagInput from './TagInput.vue'
import { useAppStore } from '../store/app'

const store = useAppStore()
const props = defineProps<{ siteIds: string[] }>()
const emit = defineEmits(['close'])
const tags = ref<string[]>([])

const selectedSites = computed(() => store.data.sites.filter(s => props.siteIds.includes(s.id)))
const tagStates = computed(() => {
  const total = selectedSites.value.length
  return store.data.tags.map(tag => {
    const hit = selectedSites.value.filter(s => s.tags.includes(tag)).length
    const state = (hit === 0 ? 'none' : hit === total ? 'all' : 'some') as 'none' | 'all' | 'some'
    return { tag, hit, total, state }
  })
})

function toggle(tag: string, state: 'none' | 'all' | 'some') {
  // 全选=从全部移除；未选/半选=加到全部。未触碰的标签保持各站差异。
  if (state === 'all') store.removeTagsFromSites(props.siteIds, [tag])
  else store.addTagsToSites(props.siteIds, [tag])
}

function confirm() {
  if (tags.value.length) store.addTagsToSites(props.siteIds, tags.value)
  emit('close')
}
</script>

<template>
  <n-modal
    :show="true"
    preset="card"
    :title="`标签（${props.siteIds.length} 项）`"
    to="body"
    :mask-closable="true"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :style="{ width: 'min(440px, 92%)' }"
    data-testid="modal-add-tags"
    @update:show="emit('close')"
  >
    <n-form size="medium" @submit.prevent>
      <div class="modal-cols">
        <div>
          <n-form-item label="批量标签">
            <div class="tag-states" data-testid="tag-states">
              <n-checkbox
                v-for="t in tagStates"
                :key="t.tag"
                :checked="t.state === 'all'"
                :indeterminate="t.state === 'some'"
                :data-testid="`tag-state-${t.tag}`"
                @update:checked="toggle(t.tag, t.state)"
              >{{ t.tag }}（{{ t.hit }}/{{ t.total }}）</n-checkbox>
              <n-text v-if="!tagStates.length" depth="3">暂无标签</n-text>
            </div>
          </n-form-item>
          <n-form-item label="新增标签">
            <TagInput :model-value="tags" :available="store.data.tags" :tag-colors="store.tagColors" @update:model-value="tags = $event" />
          </n-form-item>
        </div>
        <div>
          <n-form-item>
            <n-text depth="3">勾选=加到全部；取消=从全部移除；半选表示部分命中，点击后加到全部。未触碰的标签保持各站差异。</n-text>
          </n-form-item>
        </div>
      </div>
    </n-form>
    <template #footer>
      <div class="actions modal-footer">
        <n-button @click="emit('close')">取消</n-button>
        <n-button type="primary" @click="confirm">完成</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.tag-states { display: flex; flex-direction: column; gap: 6px; max-height: 260px; overflow: auto; width: 100%; }
</style>
