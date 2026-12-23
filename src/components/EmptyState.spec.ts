// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FolderOpen, Trash2 } from 'lucide-vue-next'
import EmptyState from './EmptyState.vue'
import SiteTable from './SiteTable.vue'
import { useAppStore } from '../store/app'
import type { Site } from '../types'

vi.mock('../api', () => ({
  loadData: vi.fn().mockResolvedValue({ version: 1, categories: [], sites: [], recycleBin: [], tags: [] }),
  getSettings: vi.fn().mockResolvedValue({}),
  getDataLocation: vi.fn().mockResolvedValue({ dir: 'C:/data', isFallback: false }),
  getDataStamp: vi.fn().mockResolvedValue({ path: 'C:/data/websites.json', mtimeMs: 1, size: 1 }),
  readFavicon: vi.fn().mockResolvedValue(null),
  openLink: vi.fn(),
}))

function site(id: string): Site {
  return {
    id, name: id.toUpperCase(), url: `https://${id}.dev`, categoryId: null, tags: [], status: 'ok' as Site['status'],
    lastCheck: null, note: '', faviconPath: null, starred: false, createdAt: null, updatedAt: null,
    lastVisit: null, visits: 0, failures: 0, checkReason: null, responseMs: null,
    consecutiveFailures: 0, checkHistory: [], checkIgnored: false,
  }
}

describe('EmptyState', () => {
  it('显示 40-48px 图标、标题、说明和入口', () => {
    const wrapper = mount(EmptyState, {
      props: { icon: FolderOpen, title: '还没有网站', hint: '添加第一个网站' },
      slots: { default: '<button data-testid="action">添加网站</button>' },
    })
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('还没有网站')
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('添加第一个网站')
    expect(wrapper.find('[data-testid="action"]').exists()).toBe(true)
    expect(wrapper.find('svg').attributes('width')).toBe('44')
  })
})

describe('SiteTable 空状态', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('空库显示添加与导入两个入口', async () => {
    const s = useAppStore()
    s.data.sites = []
    const wrapper = mount(SiteTable)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('还没有网站')
    expect(wrapper.find('[data-testid="empty-add"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="empty-import"]').exists()).toBe(true)
  })

  it('未分类清空后引导查看全部', async () => {
    const s = useAppStore()
    s.data.sites = [{ ...site('a'), categoryId: 'c1' }]
    s.data.categories = [{ id: 'c1', name: '分类', children: [] }]
    s.view = { kind: 'category', id: '__uncategorized__' }
    s.filters.categoryId = '__uncategorized__'
    s.filters.status = 'all'
    const wrapper = mount(SiteTable)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="empty-all"]').exists()).toBe(true)
  })

  it('星标为空时引导浏览全部', async () => {
    const s = useAppStore()
    s.data.sites = [site('a')]
    s.view = { kind: 'stars' }
    s.filters.status = 'all'
    const wrapper = mount(SiteTable)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="empty-state"]').text()).toContain('还没有星标收藏')
    expect(wrapper.find('[data-testid="empty-browse"]').exists()).toBe(true)
  })

  it('回收站为空时可返回全部', () => {
    const wrapper = mount(EmptyState, {
      props: { icon: Trash2, title: '回收站为空', hint: '已删除的网站会暂时存放在这里' },
      slots: { default: '<button data-testid="back">返回全部</button>' },
    })
    expect(wrapper.find('[data-testid="back"]').exists()).toBe(true)
  })
})