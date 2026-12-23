import { actionsFor } from './state'
import type { Category, CategoryActionResult, CategoryBulkResult } from '../types'
const MAX_CATEGORY_DEPTH = 2

interface NodeHit {
  node: Category
  list: Category[]
  parentId: string | null
  depth: number
}

function findNode(list: Category[], id: string, parentId: string | null = null, depth = 0): NodeHit | null {
  for (const node of list) {
    if (node.id === id) return { node, list, parentId, depth }
    const hit = findNode(node.children, id, node.id, depth + 1)
    if (hit) return hit
  }
  return null
}

function height(node: Category): number {
  return node.children.reduce((max, child) => Math.max(max, height(child) + 1), 0)
}

function isAncestor(ancestor: Category, id: string): boolean {
  return ancestor.children.some(child => child.id === id || isAncestor(child, id))
}

function hasSiblingName(list: Category[], name: string, excludeId?: string): boolean {
  const target = name.trim()
  return list.some(c => c.id !== excludeId && c.name.trim() === target)
}

export const categoriesActions = actionsFor({
  createCategory(name: string, parentId: string | null): CategoryActionResult {
    const trimmed = name.trim()
    if (!trimmed) return { ok: false, error: '请填写分类名称' }
    let parent: Category | null = null
    if (parentId != null) {
      const hit = findNode(this.data.categories, parentId)
      if (!hit) return { ok: false, error: '父级分类不存在' }
      if (hit.depth >= MAX_CATEGORY_DEPTH) return { ok: false, error: '分类最多嵌套 3 层' }
      parent = hit.node
    }
    const list = parent ? parent.children : this.data.categories
    if (hasSiblingName(list, trimmed)) return { ok: false, error: '同级分类不能重名' }
    const node: Category = { id: this.id_gen(), name: trimmed, children: [] }
    list.push(node)
    this.persist()
    return { ok: true, id: node.id }
  },

  addCategory(name: string, parentId: string | null): string {
    const result = this.createCategory(name, parentId)
    if (!result.ok) this.flash(result.error ?? '新建分类失败')
    return result.id ?? ''
  },

  addCategoriesBulk(names: string[], parentId: string | null): CategoryBulkResult {
    const result: CategoryBulkResult = { added: [], skipped: [] }
    let list: Category[]
    if (parentId != null) {
      const hit = findNode(this.data.categories, parentId)
      if (!hit) {
        result.skipped = names.map(name => ({ name, reason: 'invalid-parent' as const }))
        return result
      }
      if (hit.depth >= MAX_CATEGORY_DEPTH) {
        result.skipped = names.map(name => ({ name, reason: 'depth' as const }))
        return result
      }
      list = hit.node.children
    } else {
      list = this.data.categories
    }
    const batch = new Set<string>()
    for (const raw of names) {
      const name = raw.trim()
      if (!name) { result.skipped.push({ name: raw, reason: 'empty' }); continue }
      if (batch.has(name)) { result.skipped.push({ name, reason: 'duplicate-batch' }); continue }
      if (hasSiblingName(list, name)) { result.skipped.push({ name, reason: 'duplicate-sibling' }); continue }
      const node: Category = { id: this.id_gen(), name, children: [] }
      list.push(node)
      batch.add(name)
      result.added.push(node.id)
    }
    if (result.added.length) this.persist()
    return result
  },

  renameCategory(id: string, name: string): CategoryActionResult {
    const hit = findNode(this.data.categories, id)
    if (!hit) return { ok: false, error: '分类不存在' }
    const trimmed = name.trim()
    if (!trimmed) return { ok: false, error: '请填写分类名称' }
    if (hasSiblingName(hit.list, trimmed, id)) return { ok: false, error: '同级分类不能重名' }
    hit.node.name = trimmed
    this.persist()
    return { ok: true }
  },

  moveCategoryRelative(id: string, targetId: string, position: 'before' | 'inside' | 'after'): CategoryActionResult {
    if (id === targetId) return { ok: false, error: '不能移动到自身' }
    const source = findNode(this.data.categories, id)
    const target = findNode(this.data.categories, targetId)
    if (!source) return { ok: false, error: '源分类不存在' }
    if (!target) return { ok: false, error: '目标分类不存在' }
    if (isAncestor(source.node, targetId)) return { ok: false, error: '不能移动到自身或子分类' }

    let list: Category[]
    let insertAt: number
    let newDepth: number
    if (position === 'inside') {
      list = target.node.children
      insertAt = list.length
      newDepth = target.depth + 1
    } else {
      list = target.list
      insertAt = list.indexOf(target.node) + (position === 'after' ? 1 : 0)
      newDepth = target.depth
    }
    if (newDepth + height(source.node) > MAX_CATEGORY_DEPTH) {
      return { ok: false, error: '移动后会超过 3 层分类' }
    }
    if (hasSiblingName(list, source.node.name, source.node.id)) {
      return { ok: false, error: '同级分类不能重名' }
    }
    const fromIndex = source.list.indexOf(source.node)
    if (fromIndex < 0) return { ok: false, error: '源分类不存在' }
    source.list.splice(fromIndex, 1)
    if (list === source.list && fromIndex < insertAt) insertAt--
    list.splice(insertAt, 0, source.node)
    this.persist()
    return { ok: true }
  },

  moveCategory(id: string, targetParentId: string | null) {
    if (targetParentId == null) {
      const hit = findNode(this.data.categories, id)
      if (!hit) return
      if (hit.parentId == null) return
      if (hasSiblingName(this.data.categories, hit.node.name, id)) {
        this.flash('同级分类不能重名')
        return
      }
      hit.list.splice(hit.list.indexOf(hit.node), 1)
      this.data.categories.push(hit.node)
      this.persist()
      return
    }
    const result = this.moveCategoryRelative(id, targetParentId, 'inside')
    if (!result.ok) this.flash(result.error ?? '移动分类失败')
  },

  mergeCategories(sourceIds: string[], targetId: string, options?: { mergeSameNameChildren?: boolean }): CategoryActionResult {
    const target = findNode(this.data.categories, targetId)
    if (!target) return { ok: false, error: '目标分类不存在' }
    const unique = [...new Set(sourceIds)].filter(id => id !== targetId)
    if (!unique.length) return { ok: false, error: '请选择要合并的分类' }
    const hits = unique.map(id => findNode(this.data.categories, id))
    if (hits.some(hit => !hit)) return { ok: false, error: '源分类不存在' }
    if (hits.some(hit => hit!.node.id === targetId || isAncestor(hit!.node, targetId))) {
      return { ok: false, error: '不能把目标分类合并到它的子分类' }
    }
    const conflicts: string[] = []
    const collectConflicts = (source: Category, targetNode: Category) => {
      if (targetNode.children.some(c => c.name.trim() === source.name.trim())) conflicts.push(source.name)
      for (const child of source.children) {
        const match = targetNode.children.find(c => c.name.trim() === child.name.trim())
        if (match) {
          conflicts.push(child.name)
          collectConflicts(child, match)
        }
      }
    }
    for (const hit of hits) collectConflicts(hit!.node, target.node)
    if (conflicts.length && !options?.mergeSameNameChildren) {
      return { ok: false, error: '存在同名子分类，请确认合并方式', conflicts: [...new Set(conflicts)] }
    }
    const moveSites = (sourceId: string, targetId: string) => {
      for (const site of this.data.sites) {
        if (site.categoryId === sourceId) site.categoryId = targetId
      }
    }
    const mergeNode = (source: Category, targetNode: Category) => {
      moveSites(source.id, targetNode.id)
      for (const child of [...source.children]) {
        const match = targetNode.children.find(c => c.name.trim() === child.name.trim())
        if (match) mergeNode(child, match)
        else targetNode.children.push(child)
      }
      source.children = []
    }
    const mergeRoot = (source: Category, targetNode: Category) => {
      const match = targetNode.children.find(c => c.name.trim() === source.name.trim())
      if (match) mergeNode(source, match)
      else mergeNode(source, targetNode)
    }
    for (const hit of hits) {
      const current = findNode(this.data.categories, hit!.node.id)
      if (!current) continue
      const idx = current.list.indexOf(current.node)
      if (idx >= 0) current.list.splice(idx, 1)
      mergeRoot(current.node, target.node)
    }
    this.persist()
    return { ok: true }
  },

  previewCategoryMerge(sourceIds: string[], targetId: string) {
    const target = findNode(this.data.categories, targetId)
    const unique = [...new Set(sourceIds)].filter(id => id !== targetId)
    const hits = unique.map(id => findNode(this.data.categories, id)).filter((hit): hit is NodeHit => !!hit)
    const affected = new Set<string>()
    const conflicts: string[] = []
    const collectConflicts = (source: Category, targetNode: Category) => {
      for (const child of source.children) {
        affected.add(child.id)
        const match = targetNode.children.find(c => c.name.trim() === child.name.trim())
        if (match) {
          conflicts.push(child.name)
          collectConflicts(child, match)
        }
      }
    }
    for (const hit of hits) {
      affected.add(hit.node.id)
      if (target) collectConflicts(hit.node, target.node)
    }
    const sites = this.data.sites.filter(s => s.categoryId && affected.has(s.categoryId))
    return {
      siteCount: sites.length,
      childCount: affected.size - hits.length,
      starCount: sites.filter(s => s.starred).length,
      conflicts: [...new Set(conflicts)],
    }
  },

  categoryImpact(ids: string[]) {
    const affected = new Set<string>()
    const collect = (node: Category) => { affected.add(node.id); node.children.forEach(collect) }
    const walk = (list: Category[]) => {
      for (const c of list) {
        if (ids.includes(c.id)) collect(c)
        else walk(c.children)
      }
    }
    walk(this.data.categories)
    const selected = ids.filter(id => {
      const hit = findNode(this.data.categories, id)
      if (!hit) return false
      return !ids.some(other => other !== id && (() => {
        const otherHit = findNode(this.data.categories, other)
        return otherHit ? isAncestor(otherHit.node, id) : false
      })())
    })
    const sites = this.data.sites.filter(s => s.categoryId && affected.has(s.categoryId))
    return {
      siteCount: sites.length,
      childCount: Math.max(0, affected.size - selected.length),
      starCount: sites.filter(s => s.starred).length,
    }
  },

  deleteCategory(id: string, mode: 'move-to-uncategorized' | 'delete-sites' | 'move-to-category', targetCategoryId?: string | null) {
    this.deleteCategories([id], mode, targetCategoryId)
  },

  deleteCategories(ids: string[], mode: 'move-to-uncategorized' | 'delete-sites' | 'move-to-category', targetCategoryId?: string | null) {
    const affected = new Set<string>()
    const collectSubtree = (c: Category) => { affected.add(c.id); c.children.forEach(collectSubtree) }
    const walk = (list: Category[]) => {
      for (const c of list) {
        if (ids.includes(c.id)) collectSubtree(c)
        else walk(c.children)
      }
    }
    walk(this.data.categories)
    if (!affected.size) return
    if (mode === 'move-to-category') {
      if (!targetCategoryId || affected.has(targetCategoryId) || !findNode(this.data.categories, targetCategoryId)) {
        this.flash('目标分类无效，未删除源分类')
        return
      }
    }
    const prune = (list: Category[]) => {
      const kept = list.filter(c => !affected.has(c.id))
      kept.forEach(c => prune(c.children))
      list.length = 0
      kept.forEach(c => list.push(c))
    }
    prune(this.data.categories)
    if (mode === 'move-to-uncategorized') {
      this.data.sites.forEach(s => { if (s.categoryId && affected.has(s.categoryId)) s.categoryId = null })
    } else if (mode === 'move-to-category') {
      this.data.sites.forEach(s => { if (s.categoryId && affected.has(s.categoryId)) s.categoryId = targetCategoryId ?? null })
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
    if (!items.length) return
    this.undo = { kind: 'move', items }
    this.undoData = this.data
    this.flash('已移动分类，按 Ctrl+Z 撤销', 5000)
    this.persist()
  },
})
