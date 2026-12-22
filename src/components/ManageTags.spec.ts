// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider, NDropdown } from 'naive-ui'
import ManageTags from '../components/ManageTags.vue'
import { useAppStore } from '../store/app'
import type { AppData, Category, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountPage(props: { search?: string } = {}) {
  return mount({
    setup: () => () => h(NDialogProvider, null, {
      default: () => h(ManageTags as Component, { search: props.search ?? '', 'onUpdate:search': () => {} }),
    }),
  }, { global: { stubs: { teleport: true } } })
}

function category(id: string, name: string, children: Category[] = []): Category {
  return { id, name, children }
}
function site(id: string, categoryId: string | null, tags: string[]): Site {
  return { id, name: id, url: `https://${id}.dev`, categoryId, tags, status: 'ok', lastCheck: null, note: '' }
}
function data(partial: Partial<AppData> = {}): AppData {
  return { version: 1, categories: [], sites: [], recycleBin: [], tags: [], ...partial }
}

function seed(): AppData {
  return data({
    categories: [category('c1', '开发'), category('c2', '生活')],
    tags: ['a', 'b', 'c'],
    sites: [
      site('s1', 'c1', ['a', 'b']),
      site('s2', 'c2', ['a']),
      site('s3', 'c1', ['b']),
    ],
  })
}

describe('ManageTags', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('渲染标签表并按网站数降序，统计分类数', () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const rows = w.findAll('[data-tag-name]')
    expect(rows.map(r => r.attributes('data-tag-name'))).toEqual(['a', 'b', 'c'])
    expect(rows[0].text()).toContain('2')
    expect(rows[0].text()).toContain('2')
    expect(rows[2].text()).toContain('0')
  })

  it('未使用筛选只显示零引用标签', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const select = w.get('[data-testid="tag-filter"]').findComponent({ name: 'Select' })
    select.vm.$emit('update:value', 'unused')
    await w.vm.$nextTick()
    expect(w.findAll('[data-tag-name]').map(r => r.attributes('data-tag-name'))).toEqual(['c'])
  })

  it('双击重名时提示合并，确认后去重', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    await w.get('[data-tag-name="b"]').trigger('dblclick')
    const input = w.get('[data-testid="tag-edit-input"] input')
    await input.setValue('a')
    await input.trigger('keydown', { key: 'Enter' })
    expect(store.data.tags).toContain('b')
    const merge = w.findAll('.n-dialog button').find(b => b.text().includes('合并'))!
    await merge.trigger('click')
    expect(store.data.tags).not.toContain('b')
    expect(store.data.sites.every(s => !s.tags.includes('b'))).toBe(true)
  })

  it('颜色下拉设置标签颜色并更新圆点', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    const dropdown = w.findAllComponents(NDropdown)[0]
    dropdown.vm.$emit('select', 'red')
    await w.vm.$nextTick()
    expect(store.tagColors['a']).toBe('red')
    expect(w.get('[data-tag-name="a"] .tag-color-dot').classes()).toContain('tag-color-red')
  })

  it('勾选后出现批量栏，删除标签只移除关联', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    await w.get('[data-tag-name="a"] .n-checkbox').trigger('click')
    expect(w.get('[data-testid="tag-batchbar"]').text()).toContain('已选 1 个')
    await w.findAll('[data-testid="tag-batchbar"] button').find(b => b.text().includes('删除'))!.trigger('click')
    await w.get('[data-testid="tag-delete-confirm-check"]').trigger('click')
    await w.get('[data-testid="tag-delete-confirm"]').trigger('click')
    expect(store.data.tags).not.toContain('a')
    expect(store.data.sites.find(s => s.id === 's1')!.tags).toEqual(['b'])
  })

  it('点击网站数回主页并按标签筛选', async () => {
    const store = useAppStore()
    store.data = seed()
    const w = mountPage()
    await w.get('[data-tag-name="a"] .count-link').trigger('click')
    expect(store.view).toEqual({ kind: 'tag', id: 'a' })
    expect(store.filters.tags).toEqual(['a'])
    expect(w.findComponent(ManageTags).emitted('back')).toBeTruthy()
  })
})
