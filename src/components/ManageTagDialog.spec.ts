// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider, NSelect } from 'naive-ui'
import ManageTagDialog from '../components/ManageTagDialog.vue'
import { useAppStore } from '../store/app'
import type { AppData, Category, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountDialog(props: { mode: 'add' | 'batch' | 'merge' | 'delete'; selectedTags: string[] }) {
  return mount({
    setup: () => () => h(NDialogProvider, null, { default: () => h(ManageTagDialog as Component, props) }),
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

describe('ManageTagDialog', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('新建标签预览空行、重复与本批重复', async () => {
    const store = useAppStore()
    store.data = data({ tags: ['框架'] })
    const w = mountDialog({ mode: 'add', selectedTags: [] })
    await w.get('[data-testid="tag-add-names"] textarea').setValue('新标签\n新标签\n\n框架')
    expect(w.get('[data-testid="tag-add-preview"]').text()).toContain('可添加 1 个，跳过 3 个')
    await w.get('[data-testid="tag-add-confirm"]').trigger('click')
    expect(store.data.tags).toEqual(['框架', '新标签'])
  })

  it('批量加标签预览影响数与实际修改数', async () => {
    const store = useAppStore()
    store.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')])],
      tags: ['a'],
      sites: [site('s1', 'c1', ['a']), site('s2', 'c2', []), site('s3', 'c1', ['b'])],
    })
    const w = mountDialog({ mode: 'batch', selectedTags: [] })
    await w.get('[data-testid="tag-batch-tags"] textarea').setValue('a')
    expect(w.get('[data-testid="tag-batch-preview"]').text()).toContain('涉及 3 个网站，实际修改 2 个')
    const scope = w.get('[data-testid="tag-batch-scope"]').findComponent(NSelect)
    scope.vm.$emit('update:value', 'c1')
    await w.vm.$nextTick()
    expect(w.get('[data-testid="tag-batch-preview"]').text()).toContain('涉及 3 个网站，实际修改 2 个')
    await w.get('[data-testid="tag-batch-confirm"]').trigger('click')
    expect(store.data.sites.find(s => s.id === 's2')!.tags).toContain('a')
  })

  it('合并标签预览影响并去重', async () => {
    const store = useAppStore()
    store.data = data({
      tags: ['a', 'b', 'c'],
      sites: [site('s1', 'c1', ['a', 'b', 'c'])],
    })
    const w = mountDialog({ mode: 'merge', selectedTags: ['a', 'b'] })
    expect(w.get('[data-testid="tag-merge-preview"]').text()).toContain('涉及 1 个网站')
    await w.get('[data-testid="tag-merge-target"] input').setValue('c')
    await w.get('[data-testid="tag-merge-confirm"]').trigger('click')
    expect(store.data.sites[0].tags).toEqual(['c'])
    expect(store.data.tags).toEqual(['c'])
  })

  it('删除标签需勾选确认', async () => {
    const store = useAppStore()
    store.data = data({ tags: ['a'], sites: [site('s1', 'c1', ['a'])] })
    const w = mountDialog({ mode: 'delete', selectedTags: ['a'] })
    expect(w.get('[data-testid="tag-delete-impact"]').text()).toContain('1 个网站')
    await w.get('[data-testid="tag-delete-confirm"]').trigger('click')
    expect(store.data.tags).toContain('a')
    await w.get('[data-testid="tag-delete-confirm-check"]').trigger('click')
    await w.get('[data-testid="tag-delete-confirm"]').trigger('click')
    expect(store.data.tags).not.toContain('a')
    expect(store.data.sites[0].tags).toEqual([])
  })
})
