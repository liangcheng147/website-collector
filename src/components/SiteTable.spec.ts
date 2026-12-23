// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import SiteTable from '../components/SiteTable.vue'
import { useAppStore, UNCATEGORIZED_ID } from '../store/app'
import { useContextMenuStore } from '../store/contextMenu'
import { resetTableLayout, tableLayout } from '../composables/useTableLayout'
import { formatCheckTime, formatCheckTitle, simplifyUrl } from '../utils/siteFormat'
import type { Site } from '../types'

const { openLinkMock, readFaviconMock } = vi.hoisted(() => ({
  openLinkMock: vi.fn(),
  readFaviconMock: vi.fn(),
}))
vi.mock('../api', () => ({
  openLink: openLinkMock,
  readFavicon: readFaviconMock,
}))

describe('SiteTable', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    openLinkMock.mockReset()
    readFaviconMock.mockReset().mockResolvedValue(null)
    resetTableLayout()
    localStorage.clear()
  })
  it('表头第6列显示"状态"而非"生命"', () => {
    const w = mount(SiteTable)
    const heads = w.findAll('th').map(h => h.text())
    expect(heads[5]).toContain('状态')
    expect(heads[5]).not.toContain('生命')
  })
  it('备注为空时显示"—"', () => {
    const store = useAppStore()
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '', deletedAt: '' } as unknown as Site]
    store.data.categories = []
    const w = mount(SiteTable)
    const noteCell = w.findAll('td').find(td => td.text() === '—')!
    expect(noteCell.exists()).toBe(true)
  })
  it('无站点时渲染空状态引导', () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    const w = mount(SiteTable)
    expect(w.find('.empty-state').exists()).toBe(true)
    expect(w.find('.empty-state .empty-icon').exists()).toBe(true)
    expect(w.text()).toContain('还没有网站')
    expect(w.text()).toContain('添加第一个网站，或导入已有书签开始归集')
  })
  it('有站点但筛选无结果时提示调整筛选', () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '', deletedAt: '' } as unknown as Site]
    store.search = '不存在的关键词'
    const w = mount(SiteTable)
    expect(w.find('.empty-state').exists()).toBe(true)
    expect(w.text()).toContain('当前筛选没有结果')
    expect(w.text()).toContain('试着切换分类、标签，或清除搜索与筛选')
  })
  it('未分类视图为空时提示所有站点都已分类', () => {
    const store = useAppStore()
    store.view = { kind: 'category', id: UNCATEGORIZED_ID }
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: 'c1', tags: [], status: 'ok', note: '', deletedAt: '' } as unknown as Site]
    const w = mount(SiteTable)
    expect(w.find('.empty-state').exists()).toBe(true)
    expect(w.text()).toContain('所有站点都已分类')
  })
  it('批量按钮为 n-button，选择为 n-checkbox', async () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '', deletedAt: '' } as unknown as Site]
    store.data.categories = []
    const w = mount(SiteTable)
    const boxes = w.findAll('.n-checkbox')
    expect(boxes.length).toBe(2) // 1 全选 + 1 行
    await boxes[1].trigger('click')
    expect(w.find('.batchbar').exists()).toBe(true)
    const deleteBtn = w.findAll('.batchbar button').find(b => b.text().includes('删除所选'))
    expect(deleteBtn).toBeDefined()
    expect(deleteBtn!.classes()).toContain('n-button')
    expect(deleteBtn!.classes()).toContain('n-button--error-type')
  })
  it('名称列在无 faviconPath 时渲染图标占位', () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '' } as unknown as Site]
    store.data.categories = []
    const w = mount(SiteTable)
    expect(w.find('[data-testid="site-favicon-placeholder"]').exists()).toBe(true)
    expect(w.find('[data-testid="site-favicon"]').exists()).toBe(false)
  })
  it('名称列在有 faviconPath 时显示缓存的图标', async () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    readFaviconMock.mockResolvedValue('data:image/png;base64,AAAA')
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '', faviconPath: 'C:/data/favicons/a.png' } as unknown as Site]
    store.data.categories = []
    const w = mount(SiteTable)
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(readFaviconMock).toHaveBeenCalledWith('C:/data/favicons/a.png')
    const img = w.find('[data-testid="site-favicon"]')
    expect(img.exists()).toBe(true)
    expect((img.element as HTMLImageElement).src).toContain('data:image/png;base64,AAAA')
  })
  it('未选中时不显示批量操作栏，选中后出现并启用', async () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '' },
      { id: '2', name: 'B', url: 'https://b', categoryId: null, tags: [], status: 'ok', note: '' },
    ] as unknown as Site[]
    store.data.categories = []
    const w = mount(SiteTable)
    expect(w.find('.batchbar').exists()).toBe(false)
    await w.findAll('.n-checkbox')[1].trigger('click')
    expect(w.find('.batchbar').exists()).toBe(true)
    const findBtn = (text: string) =>
      w.findAll('.batchbar button').find(b => b.text().includes(text))!
    for (const label of ['检测所选', '移动分类', '添加标签', '删除所选']) {
      expect(findBtn(label).classes()).not.toContain('n-button--disabled')
    }
  })
  it('批量移动/标签按钮以选中 id 触发事件', async () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'ok', note: '' },
      { id: '2', name: 'B', url: 'https://b', categoryId: null, tags: [], status: 'ok', note: '' },
    ] as unknown as Site[]
    store.data.categories = []
    const w = mount(SiteTable)
    await w.findAll('.n-checkbox')[1].trigger('click')
    await w.findAll('.n-checkbox')[2].trigger('click')
    const clickBtn = async (text: string) => {
      const btn = w.findAll('.batchbar button').find(b => b.text().includes(text))!
      await btn.trigger('click')
    }
    await clickBtn('移动分类')
    expect(w.emitted('move')![0]).toEqual([['1', '2']])
    await clickBtn('添加标签')
    expect(w.emitted('tag')![0]).toEqual([['1', '2']])
  })
  it('失效视图显示清理入口并可触发 cleanup', async () => {
    const store = useAppStore()
    store.view = { kind: 'dead' }
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'dead', note: '' },
      { id: '2', name: 'B', url: 'https://b', categoryId: null, tags: [], status: 'ok', note: '' },
    ] as unknown as Site[]
    store.data.categories = []
    const w = mount(SiteTable)
    const cleanup = w.findAll('.batchbar button').find(b => b.text().includes('清理失效'))
    expect(cleanup).toBeDefined()
    expect(cleanup!.classes()).not.toContain('n-button--disabled')
    await cleanup!.trigger('click')
    expect(w.emitted('cleanup')).toBeTruthy()
  })
  it('非失效视图不显示清理入口', () => {
    const store = useAppStore()
    store.view = { kind: 'all' }
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a', categoryId: null, tags: [], status: 'dead', note: '' }] as unknown as Site[]
    store.data.categories = []
    const w = mount(SiteTable)
    expect(w.findAll('.batchbar button').some(b => b.text().includes('清理失效'))).toBe(false)
  })

  describe('阶段 03 列表密度、展示与交互', () => {
    function rowSite(partial: Partial<Site> = {}): Site {
      return {
        id: '1', name: 'A', url: 'https://www.example.org/docs/guide/getting-started/very/long/path?q=1',
        categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', ...partial,
      }
    }

    it('56px 舒适密度合并名称与网址列并简化网址', () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.sites = [rowSite({ id: '1', name: '示例站点' })]
      store.data.categories = []
      tableLayout.height = 56
      const w = mount(SiteTable)
      expect(w.get('table').attributes('style')).toContain('--rh: 56px')
      expect(w.findAll('thead th').map(h => h.text()).join('|')).not.toContain('链接')
      expect(w.find('.link-cell').exists()).toBe(false)
      const nameCell = w.findAll('tbody tr')[0].findAll('td')[1]
      expect(nameCell.text()).toContain('示例站点')
      expect(nameCell.text()).toContain(simplifyUrl(rowSite().url))
      expect(nameCell.text()).toContain('example.org')
      expect(nameCell.text()).not.toContain('https://')
      expect(nameCell.find('.name-url').attributes('title')).toBe(rowSite().url)
    })

    it('关闭图标、网址简化和星标列后按偏好显示', () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.sites = [rowSite({ id: '1', name: '示例站点' })]
      store.data.categories = []
      store.settings.showSiteIcons = false
      store.settings.simplifyUrl = false
      store.settings.showStarColumn = false
      tableLayout.height = 56
      const w = mount(SiteTable)
      expect(w.find('[data-testid="site-favicon-placeholder"]').exists()).toBe(false)
      expect(w.findAll('tbody tr')[0].findAll('td')[1].text()).toContain('https://www.example.org')
      expect(w.findAll('tbody tr')[0].findAll('button[title="添加星标"]').length).toBe(0)
    })

    it.each([32, 40])('%ipx 行高保持独立网址列', (height) => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.sites = [rowSite()]
      store.data.categories = []
      tableLayout.height = height
      const w = mount(SiteTable)
      expect(w.get('table').attributes('style')).toContain(`--rh: ${height}px`)
      expect(w.findAll('thead th').map(h => h.text()).join('|')).toContain('链接')
      expect(w.find('.link-cell').exists()).toBe(true)
    })

    it('标签最多显示两个，其余折叠为 +N', () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.sites = [rowSite({ tags: ['前端', '框架', '文档', '工具'] })]
      store.data.categories = []
      const w = mount(SiteTable)
      const chips = w.findAll('.chip:not(.chip-more)')
      expect(chips.map(c => c.text())).toEqual(['前端', '框架'])
      const more = w.get('.chip-more')
      expect(more.text()).toBe('+2')
      expect(more.attributes('title')).toContain('文档')
      expect(more.attributes('title')).toContain('工具')
    })

    it('检测时间本地格式，状态显示原因、HTTP 码与耗时', () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      const nowIso = new Date().toISOString()
      store.data.sites = [rowSite({
        status: 'error', lastCheck: nowIso, checkReason: 'HTTP 404 Not Found', responseMs: 1234,
      })]
      store.data.categories = []
      const w = mount(SiteTable)
      const text = w.text()
      expect(text).toContain(formatCheckTime(nowIso))
      expect(text).toContain('页面异常')
      expect(text).toContain('HTTP 404')
      expect(text).toContain('1234 ms')
      const timeCell = w.findAll('td').find(td => td.attributes('title') === formatCheckTitle(nowIso))
      expect(timeCell).toBeDefined()
    })

    it('点击分类与标签快速筛选且不选中行', async () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.categories = [{ id: 'c1', name: '前端', children: [] }]
      store.data.sites = [rowSite({ id: '1', categoryId: 'c1', tags: ['框架'] })]
      const w = mount(SiteTable)
      await w.get('.category-quick').trigger('click')
      expect(store.filters.categoryId).toBe('c1')
      expect(store.selectedIds).toEqual([])
      const tag = w.findAll('.tag-quick').find(t => t.text() === '框架')!
      await tag.trigger('click')
      expect(store.filters.tags).toEqual(['框架'])
      expect(store.selectedIds).toEqual([])
    })

    it('行尾 ⋯ 打开共用菜单并锁定目标', async () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.categories = []
      store.data.sites = [
        rowSite({ id: 's1', name: 'A', url: 'https://a.dev' }),
        rowSite({ id: 's2', name: 'B', url: 'https://b.dev' }),
      ]
      const w = mount(SiteTable, { attachTo: document.body })
      const menu = useContextMenuStore()
      await w.get('[data-site-id="s2"]').trigger('click')
      expect(store.selectedIds).toEqual(['s2'])
      await w.get('[data-site-id="s1"] .row-more').trigger('click')
      expect(menu.open).toBe(true)
      expect(menu.target).toEqual({ kind: 'site', ids: ['s1'], anchorId: 's1' })
      expect(store.selectedIds).toEqual(['s1'])

      store.selectedIds = ['s1', 's2']
      menu.close()
      await w.get('[data-site-id="s1"] .row-more').trigger('click')
      expect(menu.target).toEqual({ kind: 'site', ids: ['s1', 's2'], anchorId: 's1' })
      w.unmount()
    })

    it('选中后表头原位切换批量栏，tbody 行不增加', async () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.categories = []
      store.data.sites = [
        rowSite({ id: 's1', name: 'A', url: 'https://a.dev' }),
        rowSite({ id: 's2', name: 'B', url: 'https://b.dev' }),
      ]
      const w = mount(SiteTable)
      expect(w.find('.table-wrap > .batchbar').exists()).toBe(false)
      expect(w.findAll('thead tr')[0].classes()).not.toContain('is-batch-hidden')
      store.selectedIds = ['s1']
      await flushPromises()
      expect(w.find('.table-wrap > .batchbar').exists()).toBe(true)
      expect(w.findAll('thead tr')[0].classes()).toContain('is-batch-hidden')
      // tbody 仍为两条真实行，无额外占位行
      expect(w.findAll('tbody tr').filter(r => !r.attributes('aria-hidden'))).toHaveLength(2)
      const labels = w.findAll('.batchbar button').map(b => b.text())
      for (const label of ['检测所选', '移动分类', '添加标签', '删除所选', '取消选择']) {
        expect(labels.some(t => t.includes(label))).toBe(true)
      }
    })

    it('筛选隐藏已选记录后自动清理隐藏选择', async () => {
      const store = useAppStore()
      store.view = { kind: 'all' }
      store.data.categories = []
      store.data.sites = [
        rowSite({ id: 's1', name: 'Alpha', url: 'https://a.dev' }),
        rowSite({ id: 's2', name: 'Beta', url: 'https://b.dev' }),
      ]
      store.selectedIds = ['s1', 's2']
      mount(SiteTable)
      store.search = 'Beta'
      await flushPromises()
      expect(store.selectedIds).toEqual(['s2'])
    })
  })
})
