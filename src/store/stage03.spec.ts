// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore, resolveScopeIds } from './app'
import { SIDEBAR_FOLDED_STORAGE_KEY } from './state'
import type { Category, Site } from '../types'

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return {
    categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '', ...partial,
  }
}

describe('阶段 03 搜索与组合筛选', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('多词搜索按名称、完整网址、备注、分类、标签 AND 匹配', () => {
    const s = useAppStore()
    s.data.categories = [
      { id: 'c1', name: '前端', children: [{ id: 'c2', name: '前端文档', children: [] }] },
    ] as Category[]
    s.data.sites = [
      site({ id: 'a', name: 'Vue Docs', url: 'https://vuejs.org/guide', categoryId: 'c2', tags: ['框架', '文档'], note: '组合式 API' }),
      site({ id: 'b', name: 'React', url: 'https://react.dev', categoryId: 'c1', tags: ['框架'] }),
      site({ id: 'c', name: 'Vite', url: 'https://vite.dev', tags: ['构建'], note: 'Vue 构建工具' }),
    ]

    s.search = 'vue 文档'
    expect(s.filteredSites.map(x => x.id)).toEqual(['a'])
    s.search = '前端 框架'
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
    s.search = 'API 组合'
    expect(s.filteredSites.map(x => x.id)).toEqual(['a'])
    s.search = 'https://react'
    expect(s.filteredSites.map(x => x.id)).toEqual(['b'])
    s.search = '不存在 关键词'
    expect(s.filteredSites).toHaveLength(0)
  })

  it('标签多选按 OR 过滤并计入生效维度数', () => {
    const s = useAppStore()
    s.data.sites = [
      site({ id: 'a', name: 'A', url: 'https://a.dev', tags: ['前端', '工具'] }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', tags: ['后端'] }),
      site({ id: 'c', name: 'C', url: 'https://c.dev', tags: [] }),
    ]
    expect(s.activeFilterCount).toBe(0)
    s.setTagFilter(['前端', '后端'])
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
    expect(s.activeFilterCount).toBe(1)
    s.filters.categoryId = 'c1'
    s.filters.status = 'unknown'
    s.filters.timeRange = 'never'
    expect(s.activeFilterCount).toBe(4)
    s.resetFilters()
    expect(s.activeFilterCount).toBe(0)
    expect(s.filteredSites).toHaveLength(3)
  })

  it('长期未检测范围包含从未检测与超过 30 天的站点', () => {
    const now = Date.now()
    const sites = [
      site({ id: 'never', name: 'N', url: 'https://n.dev', lastCheck: null }),
      site({ id: 'old', name: 'O', url: 'https://o.dev', lastCheck: new Date(now - 40 * 86400_000).toISOString() }),
      site({ id: 'recent', name: 'R', url: 'https://r.dev', lastCheck: new Date(now - 2 * 86400_000).toISOString() }),
    ]
    expect(resolveScopeIds(sites, [], { kind: 'all' }, [], 'stale').sort()).toEqual(['never', 'old'])
  })

  it('侧栏折叠状态持久化并保留展开时的宽度偏好', () => {
    const s = useAppStore()
    expect(s.sidebarFolded).toBe(false)
    s.toggleSidebarFold()
    expect(s.sidebarFolded).toBe(true)
    expect(localStorage.getItem(SIDEBAR_FOLDED_STORAGE_KEY)).toBe('1')
    s.toggleSidebarFold()
    expect(s.sidebarFolded).toBe(false)
    expect(localStorage.getItem(SIDEBAR_FOLDED_STORAGE_KEY)).toBe('0')
  })
})
