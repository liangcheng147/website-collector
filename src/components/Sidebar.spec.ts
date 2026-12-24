// @vitest-environment happy-dom
// src/components/Sidebar.spec.ts
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, nextTick, type Component } from 'vue'
import { NDialogProvider } from 'naive-ui'
import Sidebar from '../components/Sidebar.vue'
import ContextMenuHost from '../components/ContextMenuHost.vue'
import { useAppStore } from '../store/app'
import { useContextMenuStore } from '../store/contextMenu'

// Sidebar → CategoryNode 在 setup 里调 useDialog()，没有 provider 会抛异常
function mountWithDialog(component: Component, options: Parameters<typeof mount>[1] = {}) {
  return mount({
    setup: () => () => h(NDialogProvider, null, { default: () => h(component) }),
  }, options)
}

describe('Sidebar', () => {
  beforeEach(() => { setActivePinia(createPinia()) })
  it('点击"标签"组标题可折叠该组', async () => {
    const store = useAppStore()
    store.settings.sidebarCollapsed = []
    const w = mountWithDialog(Sidebar)
    const tagLabel = w.findAll('.group-label').find(l => l.text().startsWith('标签'))!
    expect(store.settings.sidebarCollapsed).not.toContain('标签')
    await tagLabel.trigger('click')
    expect(store.settings.sidebarCollapsed).toContain('标签')
  })
  it('分类计数可关闭，零计数默认隐藏并可显示', async () => {
    const store = useAppStore()
    store.data.categories = [{ id: 'empty', name: '空分类', children: [] }]
    store.data.sites = []
    store.settings.showCategoryCounts = true
    store.settings.hideZeroCounts = true
    const w = mountWithDialog(Sidebar)
    const row = () => w.find('[data-category-id="empty"]')
    expect(row().find('.cnt').exists()).toBe(false)
    store.settings.hideZeroCounts = false
    await nextTick()
    expect(row().find('.cnt').text()).toBe('0')
    store.settings.showCategoryCounts = false
    await nextTick()
    expect(row().find('.cnt').exists()).toBe(false)
  })
  it('新增分类与更多操作直接可见，分类折叠不隐藏快捷入口', async () => {
    const w = mountWithDialog(Sidebar)
    expect(w.find('[aria-label="新建分类"]').exists()).toBe(true)
    expect(w.find('[aria-label="分类操作"]').exists()).toBe(true)
    await w.get('.group-head .group-label').trigger('click')
    expect(w.get('.sidebar-top').text()).toContain('未分类')
  })
  it('收起标签后仍显示当前选中的标签', async () => {
    const store = useAppStore()
    store.data.tags = ['a','b','c','d','e','f','g']
    const w = mountWithDialog(Sidebar)
    expect(w.findAll('.tag-chip')).toHaveLength(6)
    await w.get('.tag-more').trigger('click')
    await w.get('[title="g"]').trigger('click')
    await w.get('.tag-more').trigger('click')
    expect(w.get('.tag-chip.active').text()).toBe('g')
  })
  it('侧栏自身行使用 .side-row', () => {
    const w = mountWithDialog(Sidebar)
    const rows = w.findAll('.side-row')
    expect(rows.length).toBeGreaterThan(0)
    const allRow = rows.find(r => r.text().includes('全部'))
    expect(allRow).toBeDefined()
    const trashRow = rows.find(r => r.text().includes('回收站'))
    expect(trashRow).toBeDefined()
    expect(trashRow!.find('.cnt').exists()).toBe(true)
  })

  describe('分类树层级样式', () => {
    function seedTree() {
      const store = useAppStore()
      store.settings.sidebarCollapsed = []
      store.settings.collapsedCategories = []
      store.data.categories = [
        {
          id: 'root-a', name: '根A',
          children: [
            { id: 'child-a1', name: '子A1', children: [] },
            { id: 'child-a2', name: '子A2', children: [] },
          ],
        },
        { id: 'root-b', name: '根B', children: [] },
      ]
      store.data.sites = [
        { id: 's1', name: '站点一', url: 'https://a.dev', categoryId: 'child-a1', tags: [], status: 'ok', lastCheck: null, note: '' },
      ]
      return store
    }

    it('每个分类节点带 tree-node，子级渲染引导线元素', () => {
      seedTree()
      const w = mountWithDialog(Sidebar)
      expect(w.findAll('.tree-node')).toHaveLength(4)
      expect(w.findAll('.tree-guide')).toHaveLength(2)
    })

    it('缩进随 depth 递增（--depth 线性映射 18px/级）', () => {
      seedTree()
      const w = mountWithDialog(Sidebar)
      const rows = w.findAll('.tree-row')
      const depthOf = (el: HTMLElement) => Number(el.parentElement!.style.getPropertyValue('--depth'))
      const rootA = rows.find(r => r.text().includes('根A'))!
      const childA1 = rows.find(r => r.text().includes('子A1'))!
      expect(depthOf(rootA.element as HTMLElement)).toBe(0)
      expect(depthOf(childA1.element as HTMLElement)).toBe(1)
      expect(depthOf(childA1.element as HTMLElement)).toBeGreaterThan(depthOf(rootA.element as HTMLElement))
    })

    it('父级行标记 has-children，且不再有失效的 .row.sub', () => {
      seedTree()
      const w = mountWithDialog(Sidebar)
      const rootA = w.findAll('.tree-row').find(r => r.text().includes('根A'))!
      expect(rootA.classes()).toContain('has-children')
      expect(w.find('.row.sub').exists()).toBe(false)
    })

    it('选中分类行保留 active 主色态', async () => {
      const store = seedTree()
      const w = mountWithDialog(Sidebar)
      const rootA = w.findAll('.tree-row').find(r => r.text().includes('根A'))!
      await rootA.trigger('click')
      expect(store.view).toEqual({ kind: 'category', id: 'root-a' })
      expect(rootA.classes()).toContain('active')
    })

    it('折叠箭头仍写入 collapsedCategories', async () => {
      const store = seedTree()
      const w = mountWithDialog(Sidebar)
      const arrow = w.findAll('.collapse-arrow')[0]
      await arrow.trigger('click')
      expect(store.settings.collapsedCategories).toContain('root-a')
    })

    it('右键分类行由文档层打开菜单', async () => {
      seedTree()
      const w = mount({
        setup: () => () => h(NDialogProvider, null, {
          default: () => h('div', [h(Sidebar), h(ContextMenuHost)]),
        }),
      }, { attachTo: document.body })
      await flushPromises()
      const row = w.findAll('.tree-row').find(r => r.text().includes('根A'))!
      row.element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 30 }))
      await flushPromises()
      const menu = useContextMenuStore()
      expect(menu.open).toBe(true)
      expect(menu.target).toEqual({ kind: 'category', id: 'root-a', depth: 0 })
      w.unmount()
    })

    it('分类行显示站点计数', () => {
      seedTree()
      const w = mountWithDialog(Sidebar)
      const rootA = w.findAll('.tree-row').find(r => r.text().includes('根A'))!
      const childA1 = w.findAll('.tree-row').find(r => r.text().includes('子A1'))!
      expect(rootA.find('.cnt').text()).toBe('1')
      expect(childA1.find('.cnt').text()).toBe('1')
    })
  })

  describe('阶段 03 折叠、浮层与标签面板', () => {
    beforeEach(() => {
      const store = useAppStore()
      store.sidebarFolded = false
      store.settings.sidebarCollapsed = []
      store.settings.collapsedCategories = []
      localStorage.clear()
    })

    it('折叠按钮切换 48px 状态并持久化，展开按钮恢复', async () => {
      const store = useAppStore()
      const w = mountWithDialog(Sidebar)
      await w.get('[data-testid="side-fold-toggle"]').trigger('click')
      expect(store.sidebarFolded).toBe(true)
      expect(localStorage.getItem('site-collector-sidebar-folded')).toBe('1')
      expect(w.find('.sidebar.folded').exists()).toBe(true)
      await w.get('[data-testid="side-fold-toggle"]').trigger('click')
      expect(store.sidebarFolded).toBe(false)
      expect(w.find('.sidebar').classes()).not.toContain('folded')
    })

    it('折叠后渲染 48px 图标栏，分类与标签按钮打开浮层', async () => {
      const store = useAppStore()
      store.toggleSidebarFold(true)
      store.data.categories = [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }]
      store.data.tags = ['框架', '工具']
      const w = mountWithDialog(Sidebar)
      expect(w.find('.sidebar.folded').exists()).toBe(true)
      expect(w.findAll('.sidebar-top .side-row')).toHaveLength(0)
      await w.get('[data-testid="side-rail-categories"]').trigger('click')
      const fly = w.get('[data-testid="side-flyout"]')
      expect(fly.text()).toContain('开发')
      expect(fly.text()).toContain('前端')
      await w.get('[data-testid="side-rail-tags"]').trigger('click')
      expect(w.get('[data-testid="side-flyout"]').text()).toContain('框架')
    })

    it('分类总数超过 15 才显示搜索，过滤时保留祖先路径', async () => {
      const store = useAppStore()
      store.data.categories = [{
        id: 'parent', name: '父级',
        children: Array.from({ length: 14 }, (_, i) => ({ id: 'c' + i, name: '子' + i, children: [] })),
      }]
      const w = mountWithDialog(Sidebar)
      expect(w.find('[data-testid="category-search-toggle"]').exists()).toBe(false)

      store.data.categories = [{
        id: 'parent', name: '父级',
        children: Array.from({ length: 15 }, (_, i) => ({ id: 'c' + i, name: '子' + i, children: [] })),
      }]
      const w2 = mountWithDialog(Sidebar)
      await w2.get('[data-testid="category-search-toggle"]').trigger('click')
      const input = w2.get('[data-testid="category-search"]')
      ;(input.element as HTMLInputElement).value = '子14'
      await input.trigger('input')
      await flushPromises()
      const rows = w2.findAll('.tree-row').map(r => r.text())
      expect(rows).toHaveLength(2)
      expect(rows[0]).toContain('父级')
      expect(rows[1]).toContain('子14')
    })

    it('自动展开当前分类的祖先路径', () => {
      const store = useAppStore()
      store.data.categories = [{
        id: 'root', name: '根',
        children: [{ id: 'child', name: '子', children: [{ id: 'leaf', name: '孙', children: [] }] }],
      }]
      store.view = { kind: 'category', id: 'leaf' }
      store.settings.collapsedCategories = ['root', 'child', 'other']
      mountWithDialog(Sidebar)
      expect(store.settings.collapsedCategories).not.toContain('root')
      expect(store.settings.collapsedCategories).not.toContain('child')
      expect(store.settings.collapsedCategories).toContain('other')
    })

    it('标签组原地展开：同一组按钮增删，不创建浮层面板', async () => {
      const store = useAppStore()
      store.data.tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      const w = mountWithDialog(Sidebar)
      expect(w.findAll('.tag-chip')).toHaveLength(6)
      expect(w.find('[data-testid="tag-panel"]').exists()).toBe(false)
      const more = w.get('[data-testid="tag-more"]')
      expect(more.text()).toBe('展开全部 +1')
      expect(more.attributes('aria-expanded')).toBe('false')
      expect(more.attributes('aria-controls')).toBe('sidebar-tag-list')
      expect(w.find('[data-testid="tag-list"]').exists()).toBe(true)

      await more.trigger('click')
      expect(w.findAll('.tag-chip')).toHaveLength(7)
      expect(w.findAll('.tag-chip').map(c => c.text())).toContain('g')
      expect(w.get('[data-testid="tag-more"]').text()).toBe('收起')
      expect(w.get('[data-testid="tag-more"]').attributes('aria-expanded')).toBe('true')
      expect(w.find('[data-testid="tag-panel"]').exists()).toBe(false)

      await w.get('[data-testid="tag-more"]').trigger('click')
      expect(w.findAll('.tag-chip')).toHaveLength(6)
      expect(w.find('[data-testid="tag-panel"]').exists()).toBe(false)
    })

    it('剩余数量按收起时实际显示数计算，已选超过 6 个时全部显示', async () => {
      const store = useAppStore()
      const all = Array.from({ length: 24 }, (_, i) => 't' + String(i).padStart(2, '0'))
      store.data.tags = all
      store.setTagFilter(all.slice(0, 8))
      const w = mountWithDialog(Sidebar)
      const chips = w.findAll('.tag-chip').map(c => c.text())
      expect(chips).toHaveLength(8)
      expect(chips).toContain('t07')
      expect(w.get('[data-testid="tag-more"]').text()).toBe('展开全部 +16')
    })

    it('全部标签都已显示时隐藏展开按钮，不出现 +0', async () => {
      const store = useAppStore()
      store.data.tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      store.setTagFilter(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
      const w = mountWithDialog(Sidebar)
      expect(w.findAll('.tag-chip')).toHaveLength(7)
      expect(w.find('[data-testid="tag-more"]').exists()).toBe(false)
      expect(w.text()).not.toContain('+0')
    })

    it('标签集合变化后展开状态回到默认', async () => {
      const store = useAppStore()
      store.data.tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      const w = mountWithDialog(Sidebar)
      await w.get('[data-testid="tag-more"]').trigger('click')
      expect(w.findAll('.tag-chip')).toHaveLength(7)
      store.data.tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
      await nextTick()
      expect(w.findAll('.tag-chip')).toHaveLength(6)
      expect(w.get('[data-testid="tag-more"]').text()).toBe('展开全部 +2')
    })

    it('收起后焦点回到展开按钮，不落在已删除元素上', async () => {
      const store = useAppStore()
      store.data.tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      const w = mountWithDialog(Sidebar, { attachTo: document.body })
      await w.get('[data-testid="tag-more"]').trigger('click')
      ;(w.get('[title="g"]').element as HTMLElement).focus()
      expect(document.activeElement).toBe(w.get('[title="g"]').element)
      await w.get('[data-testid="tag-more"]').trigger('click')
      expect(w.findAll('.tag-chip')).toHaveLength(6)
      expect(document.activeElement).toBe(w.get('[data-testid="tag-more"]').element)
      w.unmount()
    })

    it('底部仅保留管理中心', async () => {
      const w = mountWithDialog(Sidebar)
      await w.get('[data-testid="side-manage"]').trigger('click')
      expect(w.findComponent(Sidebar).emitted('manage')).toBeTruthy()
      expect(w.find('[data-testid="side-cleanup"]').exists()).toBe(false)
    })

    it('访问与添加默认展开，四个子项按原顺序切换视图且不自动收起', async () => {
      const store = useAppStore()
      const w = mountWithDialog(Sidebar)
      const toggle = w.get('[data-testid="side-history-toggle"]')
      expect(toggle.attributes('aria-expanded')).toBe('true')
      expect(w.findAll('.history-sub').map(i => i.text())).toEqual(['最近访问', '经常访问', '最近添加', '90 天未访问'])
      await w.get('[data-testid="side-history-recent"]').trigger('click')
      expect(store.view).toEqual({ kind: 'recent' })
      expect(w.findAll('.history-sub')).toHaveLength(4)
      expect(w.get('[data-testid="side-history-recent"]').classes()).toContain('active')
    })

    it('收起访问与添加后提示活动项，只改写该分组记忆', async () => {
      const store = useAppStore()
      store.view = { kind: 'idle' }
      const w = mountWithDialog(Sidebar)
      await w.get('[data-testid="side-history-toggle"]').trigger('click')
      expect(store.settings.sidebarCollapsed).toEqual(['访问与添加'])
      expect(w.findAll('.history-sub')).toHaveLength(0)
      expect(w.get('.group-active-hint').text()).toBe('90 天未访问')
    })

    it('折叠窄栏浮层 Esc 关闭并把焦点还给触发器，切换浮层互斥', async () => {
      const store = useAppStore()
      store.toggleSidebarFold(true)
      const w = mountWithDialog(Sidebar, { attachTo: document.body })
      await w.get('[data-testid="side-rail-categories"]').trigger('click')
      expect(w.get('[data-testid="side-flyout"]').attributes('aria-label')).toBe('分类')
      await w.get('[data-testid="side-rail-tags"]').trigger('click')
      expect(w.get('[data-testid="side-flyout"]').attributes('aria-label')).toBe('标签')
      ;(w.get('[data-testid="side-rail-tags"]').element as HTMLElement).focus()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await nextTick()
      expect(w.find('[data-testid="side-flyout"]').exists()).toBe(false)
      expect(document.activeElement).toBe(w.get('[data-testid="side-rail-tags"]').element)
      w.unmount()
    })

    it('折叠窄栏浮层点击外部或选中当前项后关闭', async () => {
      const store = useAppStore()
      store.toggleSidebarFold(true)
      store.data.categories = [{ id: 'c1', name: '开发', children: [] }]
      store.view = { kind: 'category', id: 'c1' }
      const w = mountWithDialog(Sidebar, { attachTo: document.body })
      await w.get('[data-testid="side-rail-categories"]').trigger('click')
      // 视图未变时点击当前分类行也应关闭
      await w.get('.side-flyout .tree-row').trigger('click')
      expect(w.find('[data-testid="side-flyout"]').exists()).toBe(false)

      await w.get('[data-testid="side-rail-categories"]').trigger('click')
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await nextTick()
      expect(w.find('[data-testid="side-flyout"]').exists()).toBe(false)
      w.unmount()
    })
  })
})
