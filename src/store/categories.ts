import { actionsFor } from './state'
import type { Category } from '../types'
const MAX_CATEGORY_DEPTH = 2

export const categoriesActions = actionsFor({
  addCategory(name: string, parentId: string | null): string {
    const node: Category = { id: this.id_gen(), name, children: [] }
    if (parentId == null) this.data.categories.push(node)
    else {
      const walk = (list: Category[]): boolean => {
        for (const c of list) {
          if (c.id === parentId) { c.children.push(node); return true }
          if (walk(c.children)) return true
        }
        return false
      }
      walk(this.data.categories)
    }
    this.persist()
    return node.id
  },

  renameCategory(id: string, name: string) {
    const walk = (list: Category[]): boolean => {
      for (const c of list) {
        if (c.id === id) { c.name = name; return true }
        if (walk(c.children)) return true
      }
      return false
    }
    walk(this.data.categories)
    this.persist()
  },

  deleteCategory(id: string, mode: 'move-to-uncategorized' | 'delete-sites') {
    const ids = new Set<string>()
    const collect = (c: Category) => { ids.add(c.id); c.children.forEach(collect) }
    const find = (list: Category[]): boolean => {
      for (const c of list) {
        if (c.id === id) { collect(c); removeNode(list, c); return true }
        if (find(c.children)) return true
      }
      return false
    }
    const removeNode = (list: Category[], target: Category) => { const i = list.indexOf(target); if (i >= 0) list.splice(i, 1) }
    find(this.data.categories)
    if (mode === 'move-to-uncategorized') {
      this.data.sites.forEach(s => { if (s.categoryId && ids.has(s.categoryId)) s.categoryId = null })
    } else {
      const toDelete = this.data.sites.filter(s => s.categoryId && ids.has(s.categoryId)).map(s => s.id)
      this.deleteSites(toDelete)
    }
    this.persist()
  },

  deleteCategories(ids: string[], mode: 'move-to-uncategorized' | 'delete-sites') {
    const affected = new Set<string>()
    const collectSubtree = (c: Category) => { affected.add(c.id); c.children.forEach(collectSubtree) }
    const walk = (list: Category[]) => {
      for (const c of list) {
        if (ids.includes(c.id)) collectSubtree(c)
        else walk(c.children)
      }
    }
    walk(this.data.categories)
    const prune = (list: Category[]) => {
      const kept = list.filter(c => !affected.has(c.id))
      kept.forEach(c => prune(c.children))
      list.length = 0
      kept.forEach(c => list.push(c))
    }
    prune(this.data.categories)
    if (mode === 'move-to-uncategorized') {
      this.data.sites.forEach(s => { if (s.categoryId && affected.has(s.categoryId)) s.categoryId = null })
    } else {
      const toDelete = this.data.sites.filter(s => s.categoryId && affected.has(s.categoryId)).map(s => s.id)
      this.deleteSites(toDelete)
    }
    this.persist()
  },

  moveSites(ids: string[], categoryId: string | null) {
    const set = new Set(ids)
    const items: [string, string | null][] = []
    for (const site of this.data.sites) {
      if (!set.has(site.id)) continue
      items.push([site.id, site.categoryId])
      site.categoryId = categoryId
      site.updatedAt = new Date().toISOString()
    }
    this.undo = { kind: 'move', items }
    this.persist()
  },

  moveCategory(id: string, targetParentId: string | null) {
    if (id === targetParentId) return
    const find = (list: Category[]): { node: Category; from: Category[] } | null => {
      for (const c of list) {
        if (c.id === id) return { node: c, from: list }
        const hit = find(c.children)
        if (hit) return hit
      }
      return null
    }
    const hit = find(this.data.categories)
    if (!hit) return
    const node = hit.node
    const from = hit.from
    if (targetParentId != null) {
      const isDescendant = (c: Category): boolean => c.id === targetParentId || c.children.some(isDescendant)
      if (node.children.some(isDescendant)) return
      const parent = this.flatCategories.find(f => f.id === targetParentId)
      if (!parent) { this.flash('目标分类已不存在'); return }
      const height = (c: Category): number =>
        c.children.reduce((max, child) => Math.max(max, height(child) + 1), 0)
      if (parent.depth + 1 + height(node) > MAX_CATEGORY_DEPTH) {
        this.flash('移动后会超过 3 层分类')
        return
      }
    }
    const idx = from.indexOf(node)
    if (idx >= 0) from.splice(idx, 1)
    if (targetParentId == null) {
      this.data.categories.push(node)
    } else {
      const walk = (list: Category[]): boolean => {
        for (const c of list) {
          if (c.id === targetParentId) { c.children.push(node); return true }
          if (walk(c.children)) return true
        }
        return false
      }
      walk(this.data.categories)
    }
    this.persist()
  },
})
