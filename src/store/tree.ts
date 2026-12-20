import type { Category } from '../types'
export const UNCATEGORIZED_ID = '__uncategorized__'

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
