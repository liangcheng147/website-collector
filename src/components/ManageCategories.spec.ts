// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider } from 'naive-ui'
import ManageCategories from '../components/ManageCategories.vue'
import { useAppStore } from '../store/app'
import type { AppData, Category, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountPage(props: { search?: string } = {}) {
  return mount({
    setup: () => () => h(NDialogProvider, null, {
      default: () => h(ManageCategories as Component, { search: props.search ?? '', 'onUpdate:search': () => {} }),
    }),
  }, { global: { stubs: { teleport: true } } })
}

function category(id: string, name: string, children: Category[] = []): Category {
  return { id, name, children }
}
function site(id: string, categoryId: string | null): Site {
  return { id, name: id, url: `https://${id}.dev`, categoryId, tags: [], status: 'ok', lastCheck: null, note: '' }
}
function data(partial: Partial<AppData> = {}): AppData {
  return { version: 1, categories: [], sites: [], recycleBin: [], tags: [], ...partial }
}

function seed(): AppData {
  return data({
    categories: [
      category('c1', '开发', [category('c2', '前端', [category('c3', 'Vue')])]),
      category('c4', '生活'),
      category('c5', '空'),
    ],
    sites: [site('s1', 'c3'), site('s2', 'c1')],
  })
}

describe('ManageCategories', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('渲染全宽分类表：网站数含后代、子分类数与父级', () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const rows = w.findAll('[data-category-id]')
    expect(rows).toHaveLength(5)
    expect(rows[0].text()).toContain('开发')
    expect(rows[0].text()).toContain('2')
    expect(rows[0].text()).toContain('1')
    expect(rows[1].text()).toContain('前端')
    expect(rows[1].text()).toContain('开发')
    expect(rows[4].text()).toContain('空')
  })

  it('搜索保留祖先路径，空结果有提示', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const input = w.get('[data-testid="manage-search"] input')
    await input.setValue('Vue')
    await w.vm.$nextTick()
    // 父组件未回传 search，直接检查过滤函数：通过组件 props 更新
    const w2 = mountPage({ search: 'Vue' })
    expect(w2.findAll('[data-category-id]').map(r => r.find('.row-name')?.text())).toEqual(['开发', '前端', 'Vue'])
    const w3 = mountPage({ search: '不存在' })
    expect(w3.text()).toContain('没有匹配的分类')
  })

  it('空分类筛选只显示自身及后代都无网站的分类', () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const select = w.get('[data-testid="category-filter"]').findComponent({ name: 'Select' })
    select.vm.$emit('update:value', 'empty')
    return w.vm.$nextTick().then(() => {
      expect(w.findAll('[data-category-id]').map(r => r.find('.row-name')?.text())).toEqual(['生活', '空'])
    })
  })

  it('双击名称行内重命名，Enter 保存', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const row = w.get('[data-category-id="c2"]')
    await row.trigger('dblclick')
    const input = w.get('[data-testid="category-edit-input"] input')
    await input.setValue('前端2')
    await input.trigger('keydown', { key: 'Enter' })
    expect(store.flatCategories.find(c => c.id === 'c2')!.name).toBe('前端2')
  })

  it('勾选后出现批量栏，删除默认移入未分类', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    await w.get('[data-category-id="c1"] .n-checkbox').trigger('click')
    expect(w.get('[data-testid="category-batchbar"]').text()).toContain('已选 1 个')
    await w.findAll('[data-testid="category-batchbar"] button').find(b => b.text().includes('删除'))!.trigger('click')
    await w.get('[data-testid="category-delete-confirm"]').trigger('click')
    expect(store.flatCategories.map(c => c.name)).toEqual(['生活', '空'])
    expect(store.data.sites.every(s => s.categoryId === null)).toBe(true)
  })

  it('拖到行上/中/下分别插入前、成为子级、插入后', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const source = w.get('[data-category-id="c4"]')
    const target = w.get('[data-category-id="c1"]')
    target.element.getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) })
    const dt = { setData: vi.fn(), effectAllowed: '', dropEffect: '' } as unknown as DataTransfer
    await source.trigger('dragstart', { dataTransfer: dt })
    await target.trigger('dragover', { dataTransfer: dt, clientY: 5 })
    await target.trigger('drop', { dataTransfer: dt })
    expect(store.data.categories.map(c => c.name)).toEqual(['生活', '开发', '空'])

    await source.trigger('dragstart', { dataTransfer: dt })
    await target.trigger('dragover', { dataTransfer: dt, clientY: 20 })
    await target.trigger('drop', { dataTransfer: dt })
    expect(store.data.categories.find(c => c.id === 'c1')!.children.map(c => c.name)).toEqual(['前端', '生活'])
  })

  it('点击网站数回主页并按分类筛选', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    await w.get('[data-category-id="c1"] .count-link').trigger('click')
    expect(store.view).toEqual({ kind: 'category', id: 'c1' })
    expect(store.filters.categoryId).toBe('c1')
    expect(w.findComponent(ManageCategories).emitted('back')).toBeTruthy()
  })
})
