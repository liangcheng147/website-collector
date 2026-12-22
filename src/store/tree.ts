import type { Category } from '../types'
export const UNCATEGORIZED_ID = '__uncategorized__'

export function countCategories(cats: Category[]): number {
  let n = 0
  for (const c of cats) n += 1 + countCategories(c.children)
  return n
}

/** 返回目标分类的所有祖先 id（从顶层向下）。 */
export function findCategoryAncestors(cats: Category[], id: string): string[] {
  const walk = (list: Category[], path: string[]): string[] | null => {
    for (const c of list) {
      if (c.id === id) return path
      const hit = walk(c.children, [...path, c.id])
      if (hit) return hit
    }
    return null
  }
  return walk(cats, []) ?? []
}

/** 按关键词过滤分类树：命中节点保留完整子树，命中后代保留祖先路径。 */
export function filterCategoryTree(cats: Category[], query: string): Category[] {
  const q = query.trim().toLowerCase()
  if (!q) return cats
  const out: Category[] = []
  for (const c of cats) {
    const selfMatch = c.name.toLowerCase().includes(q)
    const children = selfMatch ? c.children : filterCategoryTree(c.children, q)
    if (selfMatch || children.length) out.push({ ...c, children })
  }
  return out
}

export function collectAllIds(cats: Category[], acc: string[] = []): string[] {
  for (const c of cats) { acc.push(c.id); collectAllIds(c.children, acc) }
  return acc
}

export function collectCategoryIds(cats: Category[], rootId: string): string[] {
  const out: string[] = []
  const walk = (list: Category[]) => {
    for (const c of list) {
      if (c.id === rootId) { collect(c, out); return }
      walk(c.children)
    }
  }
  function collect(c: Category, acc: string[]) { acc.push(c.id); c.children.forEach(ch => collect(ch, acc)) }
  walk(cats)
  return out
}
