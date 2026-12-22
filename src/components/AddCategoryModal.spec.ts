// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider } from 'naive-ui'
import AddCategoryModal from '../components/AddCategoryModal.vue'
import { useAppStore } from '../store/app'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountModal() {
  return mount({
    setup: () => () => h(NDialogProvider, null, { default: () => h(AddCategoryModal as Component, { parentId: null }) }),
  }, { global: { stubs: { teleport: true } } })
}

describe('AddCategoryModal', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('同级重名时不关闭、不发出 created', async () => {
    const store = useAppStore()
    store.data.categories = [{ id: 'c1', name: '开发', children: [] }]
    const w = mountModal()
    await w.get('input').setValue('开发')
    await w.findAll('button').find(b => b.text().includes('创建'))!.trigger('click')
    expect(w.findComponent(AddCategoryModal).emitted('created')).toBeFalsy()
    expect(store.data.categories).toHaveLength(1)
  })

  it('合法名称创建后发出新 id', async () => {
    const store = useAppStore()
    store.data.categories = [{ id: 'c1', name: '开发', children: [] }]
    const w = mountModal()
    await w.get('input').setValue('新分类')
    await w.findAll('button').find(b => b.text().includes('创建'))!.trigger('click')
    const emitted = w.findComponent(AddCategoryModal).emitted('created') as [string][]
    expect(emitted[0][0]).toMatch(/^id_/)
    expect(store.data.categories).toHaveLength(2)
  })
})
