// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider, NRadioGroup, NSelect } from 'naive-ui'
import ManageCategoryDialog from '../components/ManageCategoryDialog.vue'
import { useAppStore } from '../store/app'
import type { AppData, Category, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountDialog(props: { mode: 'add' | 'move' | 'merge' | 'delete'; selectedIds: string[] }) {
  return mount({
    setup: () => () => h(NDialogProvider, null, { default: () => h(ManageCategoryDialog as Component, props) }),
  }, { global: { stubs: { teleport: true } } })
}

function category(id: string, name: string, children: Category[] = []): Category {
  return { id, name, children }
}
function site(id: string, categoryId: string | null, starred = false): Site {
  return { id, name: id, url: `https://${id}.dev`, categoryId, tags: [], status: 'ok', lastCheck: null, note: '', starred }
}
function data(partial: Partial<AppData> = {}): AppData {
  return { version: 1, categories: [], sites: [], recycleBin: [], tags: [], ...partial }
}

describe('ManageCategoryDialog', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('批量添加预览空行、同级重名与本批重复，确认后一次写入', async () => {
    const store = useAppStore()
    store.data = data({ categories: [category('c1', '开发')] })
    const w = mountDialog({ mode: 'add', selectedIds: [] })
    const input = w.get('[data-testid="category-add-names"] textarea')
    await input.setValue('前端\n前端\n\n后端')
    expect(w.get('[data-testid="category-add-preview"]').text()).toContain('可添加 2 个，跳过 2 个')
    await w.get('[data-testid="category-add-confirm"]').trigger('click')
    expect(store.flatCategories.map(c => c.name)).toEqual(['开发', '前端', '后端'])
    expect(w.findComponent(ManageCategoryDialog).emitted('close')).toBeTruthy()
  })

  it('移动目标排除所选子树，确认后移动', async () => {
    const store = useAppStore()
    store.data = data({ categories: [category('c1', '开发', [category('c2', '前端')]), category('c3', '生活')] })
    const w = mountDialog({ mode: 'move', selectedIds: ['c2'] })
    const select = w.get('[data-testid="category-move-target"]').findComponent(NSelect)
    const options = select.props('options') as { value: string }[]
    expect(options.map(o => o.value)).not.toContain('c2')
    select.vm.$emit('update:value', 'c3')
    await w.get('[data-testid="category-move-confirm"]').trigger('click')
    expect(store.data.categories.find(c => c.id === 'c3')!.children.map(c => c.id)).toEqual(['c2'])
    expect(w.findComponent(ManageCategoryDialog).emitted('close')).toBeTruthy()
  })

  it('合并预览同名冲突，勾选后才合并', async () => {
    const store = useAppStore()
    store.data = data({
      categories: [category('c1', '开发', [category('c5', '旅行')]), category('c3', '生活', [category('c4', '旅行')])],
      sites: [site('s1', 'c4')],
    })
    const w = mountDialog({ mode: 'merge', selectedIds: ['c3'] })
    const select = w.get('[data-testid="category-merge-target"]').findComponent(NSelect)
    select.vm.$emit('update:value', 'c1')
    await w.vm.$nextTick()
    expect(w.get('[data-testid="category-merge-conflicts"]').text()).toContain('旅行')
    await w.get('[data-testid="category-merge-confirm"]').trigger('click')
    expect(store.flatCategories.map(c => c.name)).toContain('生活')
    await w.get('[data-testid="category-merge-same-name"]').trigger('click')
    await w.get('[data-testid="category-merge-confirm"]').trigger('click')
    expect(store.flatCategories.map(c => c.name)).toEqual(['开发', '旅行'])
    expect(store.data.sites[0].categoryId).toBe('c5')
  })

  it('删除预览影响并支持移到指定分类', async () => {
    const store = useAppStore()
    store.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')]), category('c3', '生活')],
      sites: [site('s1', 'c2', true), site('s2', 'c1')],
    })
    const w = mountDialog({ mode: 'delete', selectedIds: ['c1'] })
    expect(w.get('[data-testid="category-delete-impact"]').text()).toContain('2 个网站')
    expect(w.get('[data-testid="category-delete-impact"]').text()).toContain('1 个子分类')
    expect(w.get('[data-testid="category-delete-impact"]').text()).toContain('1 个星标')
    const radio = w.get('[data-testid="category-delete-mode"]').findComponent(NRadioGroup)
    radio.vm.$emit('update:value', 'move-to-category')
    await w.vm.$nextTick()
    const select = w.get('[data-testid="category-delete-target"]').findComponent(NSelect)
    select.vm.$emit('update:value', 'c3')
    await w.get('[data-testid="category-delete-confirm"]').trigger('click')
    expect(store.flatCategories.map(c => c.name)).toEqual(['生活'])
    expect(store.data.sites.map(s => s.categoryId)).toEqual(['c3', 'c3'])
  })
})
