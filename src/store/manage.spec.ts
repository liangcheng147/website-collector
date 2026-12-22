// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from './app'
import type { AppData, Category, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return { categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', ...partial }
}

function category(id: string, name: string, children: Category[] = []): Category {
  return { id, name, children }
}

function data(partial: Partial<AppData> = {}): AppData {
  return { version: 1, categories: [], sites: [], recycleBin: [], tags: [], ...partial }
}

describe('阶段 04 管理数据', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('refreshTags 保留无引用标签', async () => {
    const s = useAppStore()
    s.data = data({ tags: ['独立', '框架'], sites: [site({ id: 's1', name: 'A', url: 'https://a.dev', tags: ['框架'] })] })
    await s.refreshTags()
    expect(s.data.tags).toEqual(['独立', '框架'])
  })

  it('replaceDataFromBackup 保留独立标签与颜色', () => {
    const s = useAppStore()
    s.replaceDataFromBackup(data({ tags: ['独立'], tagColors: { 独立: 'red' } }))
    expect(s.data.tags).toContain('独立')
    expect(s.tagColors['独立']).toBe('red')
  })

  it('addTags 创建独立标签并跳过重复与空值', () => {
    const s = useAppStore()
    s.data = data({ tags: ['框架'] })
    const result = s.addTags([' 新标签 ', '新标签', '', '框架'])
    expect(result.added).toEqual(['新标签'])
    expect(result.skipped).toEqual(['新标签', '', '框架'])
    expect(s.data.tags).toEqual(['框架', '新标签'])
  })

  it('setTagColor 只接受合法颜色', () => {
    const s = useAppStore()
    s.data = data({ tags: ['框架'] })
    expect(s.setTagColor('框架', 'red')).toBe(true)
    expect(s.tagColors['框架']).toBe('red')
    expect(s.setTagColor('框架', 'pink' as never)).toBe(false)
    expect(s.tagColors['框架']).toBe('red')
  })

  it('renameTag 重名时合并并保留目标颜色', () => {
    const s = useAppStore()
    s.data = data({
      tags: ['旧', '新'],
      tagColors: { 旧: 'red', 新: 'blue' },
      sites: [site({ id: 's1', name: 'A', url: 'https://a.dev', tags: ['旧', '新'] })],
    })
    const result = s.renameTag('旧', '新')
    expect(result.merged).toBe(true)
    expect(s.data.tags).not.toContain('旧')
    expect(s.tagColors['新']).toBe('blue')
    expect(s.data.sites[0].tags).toEqual(['新'])
  })

  it('mergeTags 去重并保留目标颜色', () => {
    const s = useAppStore()
    s.data = data({
      tags: ['a', 'b', 'c'],
      tagColors: { a: 'red', b: 'green', c: 'blue' },
      sites: [site({ id: 's1', name: 'A', url: 'https://a.dev', tags: ['a', 'b', 'c'] })],
    })
    const result = s.mergeTags(['a', 'b'], 'c')
    expect(result.ok).toBe(true)
    expect(s.data.tags).toEqual(['c'])
    expect(s.tagColors['c']).toBe('blue')
    expect(s.data.sites[0].tags).toEqual(['c'])
  })

  it('categoryStats 统计后代网站、直接子级、父级与空分类', () => {
    const s = useAppStore()
    s.data = data({
      categories: [
        category('c1', '开发', [category('c2', '前端', [category('c3', 'Vue')])]),
        category('c4', '生活'),
        category('c5', '空'),
      ],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c3' }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c1' }),
      ],
    })
    const stats = s.categoryStats
    expect(stats.c1).toMatchObject({ siteCount: 2, directChildCount: 1, parentId: null, empty: false })
    expect(stats.c2).toMatchObject({ siteCount: 1, directChildCount: 1, parentId: 'c1', empty: false })
    expect(stats.c3).toMatchObject({ siteCount: 1, directChildCount: 0, parentId: 'c2', empty: false })
    expect(stats.c4).toMatchObject({ siteCount: 0, directChildCount: 0, parentId: null, empty: true })
    expect(stats.c5).toMatchObject({ siteCount: 0, directChildCount: 0, parentId: null, empty: true })
  })

  it('addCategoriesBulk 去空白、跳过同级重名与本批重复', () => {
    const s = useAppStore()
    s.data = data({ categories: [category('c1', '开发')] })
    const result = s.addCategoriesBulk([' 前端 ', '前端', '', '后端', '后端'], 'c1')
    expect(result.added).toHaveLength(2)
    expect(result.skipped.map(x => x.reason)).toEqual(['duplicate-batch', 'empty', 'duplicate-batch'])
    expect(s.flatCategories.filter(c => c.depth === 1).map(c => c.name)).toEqual(['前端', '后端'])
  })

  it('renameCategory 拒绝同级重名', () => {
    const s = useAppStore()
    s.data = data({ categories: [category('c1', '开发', [category('c2', '前端'), category('c3', '后端')])] })
    const result = s.renameCategory('c2', '后端')
    expect(result.ok).toBe(false)
    expect(result.error).toContain('重名')
    expect(s.flatCategories.find(c => c.id === 'c2')!.name).toBe('前端')
  })

  it('moveCategoryRelative 拒绝循环、超深与重名', () => {
    const s = useAppStore()
    s.data = data({
      categories: [
        category('c1', '开发', [category('c2', '前端', [category('c3', 'Vue')]), category('c4', '后端')]),
        category('c5', '生活', [category('c6', '后端')]),
      ],
    })
    expect(s.moveCategoryRelative('c1', 'c3', 'inside').ok).toBe(false)
    expect(s.moveCategoryRelative('c2', 'c3', 'inside').ok).toBe(false)
    expect(s.moveCategoryRelative('c6', 'c1', 'inside').ok).toBe(false)
    expect(s.moveCategoryRelative('c5', 'c1', 'inside').ok).toBe(true)
  })

  it('moveCategoryRelative 支持前、子级、后三种位置', () => {
    const s = useAppStore()
    s.data = data({ categories: [category('c1', '开发', [category('c2', '前端'), category('c3', '后端')]), category('c4', '生活')] })
    expect(s.moveCategoryRelative('c3', 'c2', 'before').ok).toBe(true)
    expect(s.data.categories[0].children.map(c => c.name)).toEqual(['后端', '前端'])
    expect(s.moveCategoryRelative('c4', 'c1', 'inside').ok).toBe(true)
    expect(s.data.categories[0].children.map(c => c.name)).toEqual(['后端', '前端', '生活'])
    expect(s.moveCategoryRelative('c2', 'c4', 'after').ok).toBe(true)
    expect(s.data.categories[0].children.map(c => c.name)).toEqual(['后端', '生活', '前端'])
  })

  it('mergeCategories 移动站点与子树并保留元数据', () => {
    const s = useAppStore()
    s.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')]), category('c3', '生活', [category('c4', '旅行')])],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c2', tags: ['框架'], starred: true }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c4', note: '保留' }),
        site({ id: 's3', name: 'C', url: 'https://c.dev', categoryId: 'c1' }),
      ],
    })
    const result = s.mergeCategories(['c3'], 'c1')
    expect(result.ok).toBe(true)
    expect(s.flatCategories.map(c => c.name)).toEqual(['开发', '前端', '旅行'])
    expect(s.data.sites.find(x => x.id === 's2')!.categoryId).toBe('c4')
    expect(s.data.sites.find(x => x.id === 's1')!.tags).toEqual(['框架'])
    expect(s.data.sites.find(x => x.id === 's1')!.starred).toBe(true)
    expect(s.data.sites.find(x => x.id === 's2')!.note).toBe('保留')
  })

  it('mergeCategories 同名子分类冲突需显式确认', () => {
    const s = useAppStore()
    s.data = data({
      categories: [
        category('c1', '开发', [category('c5', '旅行')]),
        category('c3', '生活', [category('c4', '旅行')]),
      ],
      sites: [site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c4' })],
    })
    const blocked = s.mergeCategories(['c3'], 'c1')
    expect(blocked.ok).toBe(false)
    expect(blocked.conflicts).toContain('旅行')
    expect(s.flatCategories.map(c => c.name)).toEqual(['开发', '旅行', '生活', '旅行'])
    const merged = s.mergeCategories(['c3'], 'c1', { mergeSameNameChildren: true })
    expect(merged.ok).toBe(true)
    expect(s.flatCategories.map(c => c.name)).toEqual(['开发', '旅行'])
    expect(s.data.sites[0].categoryId).toBe('c5')
  })

  it('deleteCategories 支持移动到指定分类且拒绝无效目标', () => {
    const s = useAppStore()
    s.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')]), category('c3', '生活')],
      sites: [site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c2' }), site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c1' })],
    })
    s.deleteCategories(['c1'], 'move-to-category', 'c3')
    expect(s.flatCategories.map(c => c.name)).toEqual(['生活'])
    expect(s.data.sites.map(x => x.categoryId)).toEqual(['c3', 'c3'])
    s.deleteCategories(['c1'], 'move-to-category', 'c2')
    expect(s.flatCategories.map(c => c.name)).toEqual(['生活'])
    expect(s.data.sites.map(x => x.categoryId)).toEqual(['c3', 'c3'])
  })

  it('previewCategoryMerge 统计站点、子分类、星标与同名冲突', () => {
    const s = useAppStore()
    s.data = data({
      categories: [
        category('c1', '开发', [category('c5', '旅行')]),
        category('c3', '生活', [category('c4', '旅行'), category('c6', '美食')]),
      ],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c4', starred: true }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c6' }),
      ],
    })
    const preview = s.previewCategoryMerge(['c3'], 'c1')
    expect(preview).toMatchObject({ siteCount: 2, childCount: 2, starCount: 1 })
    expect(preview.conflicts).toContain('旅行')
  })

  it('categoryImpact 统计选中分类子树影响', () => {
    const s = useAppStore()
    s.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')]), category('c3', '生活')],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c2', starred: true }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c1' }),
      ],
    })
    expect(s.categoryImpact(['c1'])).toEqual({ siteCount: 2, childCount: 1, starCount: 1 })
    expect(s.categoryImpact(['c1', 'c2'])).toEqual({ siteCount: 2, childCount: 1, starCount: 1 })
  })

  it('tagStats 统计有效站点与分类数，默认站点数降序', () => {
    const s = useAppStore()
    s.data = data({
      categories: [category('c1', '开发'), category('c2', '生活')],
      tags: ['a', 'b', 'c'],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c1', tags: ['a', 'b'] }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c2', tags: ['a'] }),
        site({ id: 's3', name: 'C', url: 'https://c.dev', categoryId: 'c1', tags: ['b'] }),
      ],
      recycleBin: [{ site: site({ id: 's4', name: 'D', url: 'https://d.dev', categoryId: 'c1', tags: ['a'] }), deletedAt: '2026-01-01' }],
    })
    const stats = s.tagStats
    expect(stats.map(x => x.name)).toEqual(['a', 'b', 'c'])
    expect(stats.find(x => x.name === 'a')).toMatchObject({ siteCount: 2, categoryCount: 2, used: true })
    expect(stats.find(x => x.name === 'b')).toMatchObject({ siteCount: 2, categoryCount: 1, used: true })
    expect(stats.find(x => x.name === 'c')).toMatchObject({ siteCount: 0, categoryCount: 0, used: false })
  })

  it('previewTagScope 计算影响数与实际修改数', () => {
    const s = useAppStore()
    s.data = data({
      categories: [category('c1', '开发', [category('c2', '前端')])],
      sites: [
        site({ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c1', tags: ['a'] }),
        site({ id: 's2', name: 'B', url: 'https://b.dev', categoryId: 'c2', tags: [] }),
        site({ id: 's3', name: 'C', url: 'https://c.dev', categoryId: 'c1', tags: ['b'] }),
      ],
    })
    expect(s.previewTagScope('c1', ['a'], 'add', true)).toEqual({ affected: 3, modified: 2 })
    expect(s.previewTagScope('c1', ['a'], 'remove', true)).toEqual({ affected: 3, modified: 1 })
    expect(s.previewTagScope('c1', ['a'], 'add', false)).toEqual({ affected: 2, modified: 1 })
  })
})
