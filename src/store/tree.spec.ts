import { describe, it, expect } from 'vitest'
import { filterCategoryTree, findCategoryAncestors, countCategories } from './tree'
import type { Category } from '../types'

const tree: Category[] = [
  {
    id: 'a', name: '开发', children: [
      { id: 'a1', name: '前端', children: [] },
      { id: 'a2', name: '后端', children: [{ id: 'a21', name: '框架', children: [] }] },
    ],
  },
  { id: 'b', name: '工具', children: [] },
]

describe('filterCategoryTree', () => {
  it('搜索命中自身时保留整棵子树', () => {
    expect(filterCategoryTree(tree, '开发')).toEqual([tree[0]])
  })
  it('搜索命中后代时保留祖先路径', () => {
    const out = filterCategoryTree(tree, '框架')
    expect(out).toHaveLength(1)
    expect(out[0].name).toBe('开发')
    expect(out[0].children.map(c => c.name)).toEqual(['后端'])
    expect(out[0].children[0].children.map(c => c.name)).toEqual(['框架'])
  })
  it('空查询返回完整树，未命中返回空数组', () => {
    expect(filterCategoryTree(tree, '  ')).toEqual(tree)
    expect(filterCategoryTree(tree, '不存在')).toEqual([])
  })
})

describe('分类辅助', () => {
  it('findCategoryAncestors 返回祖先 id 列表', () => {
    expect(findCategoryAncestors(tree, 'a21')).toEqual(['a', 'a2'])
    expect(findCategoryAncestors(tree, 'a')).toEqual([])
    expect(findCategoryAncestors(tree, 'missing')).toEqual([])
  })
  it('countCategories 统计所有层级', () => {
    expect(countCategories(tree)).toBe(5)
  })
})
