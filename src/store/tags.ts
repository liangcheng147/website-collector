import { actionsFor } from './state'
import { collectCategoryIds } from './tree'
import type { CategoryActionResult, TagBulkResult, TagColorId, TagScopePreview } from '../types'
import { normalizeTagColorId } from '../utils/tagColors'

function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const tag of tags) {
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(tag)
  }
  return out
}

export const tagsActions = actionsFor({
  addTags(names: string[]): TagBulkResult {
    const result: TagBulkResult = { added: [], skipped: [] }
    const existing = new Set(this.data.tags.map(t => t.toLowerCase()))
    for (const raw of names) {
      const name = raw.trim()
      if (!name) { result.skipped.push(raw); continue }
      const key = name.toLowerCase()
      if (existing.has(key)) { result.skipped.push(name); continue }
      existing.add(key)
      this.data.tags.push(name)
      result.added.push(name)
    }
    if (result.added.length) this.persist()
    return result
  },

  setTagColor(tag: string, colorId: TagColorId): boolean {
    const id = normalizeTagColorId(colorId)
    if (id === 'default' && colorId !== 'default') return false
    if (!this.data.tags.includes(tag)) return false
    this.data.tagColors = { ...(this.data.tagColors ?? {}) }
    if (id === 'default') delete this.data.tagColors[tag]
    else this.data.tagColors[tag] = id
    this.persist()
    return true
  },

  addTagsToSites(ids: string[], tags: string[]) {
    const set = new Set(ids)
    const items: [string, string[]][] = []
    this.data.sites.forEach(s => {
      if (!set.has(s.id)) return
      const next = [...s.tags]
      tags.forEach(t => { if (!next.includes(t)) next.push(t) })
      if (next.length === s.tags.length) return
      items.push([s.id, [...s.tags]])
      s.tags = next
    })
    if (items.length) {
      this.undo = { kind: 'tag', items }
      this.undoData = this.data
      this.flash('标签已更新，按 Ctrl+Z 撤销', 5000)
    }
    this.refreshTags()
  },

  removeTagsFromSites(ids: string[], tags: string[]) {
    const set = new Set(ids)
    const remove = new Set(tags)
    const items: [string, string[]][] = []
    this.data.sites.forEach(s => {
      if (!set.has(s.id) || !s.tags.some(t => remove.has(t))) return
      items.push([s.id, [...s.tags]])
      s.tags = s.tags.filter(t => !remove.has(t))
    })
    if (items.length) {
      this.undo = { kind: 'tag', items }
      this.undoData = this.data
      this.flash('标签已更新，按 Ctrl+Z 撤销', 5000)
    }
    this.refreshTags()
  },

  renameTag(oldName: string, newName: string): CategoryActionResult & { merged?: boolean } {
    const oldTag = oldName.trim()
    const newTag = newName.trim()
    if (!oldTag) return { ok: false, error: '请填写标签名称' }
    if (!newTag) return { ok: false, error: '请填写标签名称' }
    if (oldTag === newTag) return { ok: true, merged: false }
    if (this.data.tags.includes(newTag)) {
      const result = this.mergeTags([oldTag], newTag)
      return { ...result, merged: result.ok }
    }
    this.data.sites.forEach(s => {
      if (s.tags.includes(oldTag)) s.tags = uniqueTags(s.tags.map(t => t === oldTag ? newTag : t))
    })
    const idx = this.data.tags.indexOf(oldTag)
    if (idx >= 0) this.data.tags[idx] = newTag
    this.data.tags = uniqueTags(this.data.tags)
    this.data.tagColors = { ...(this.data.tagColors ?? {}) }
    if (this.data.tagColors[oldTag] && !this.data.tagColors[newTag]) {
      this.data.tagColors[newTag] = this.data.tagColors[oldTag]
    }
    delete this.data.tagColors[oldTag]
    this.syncTagFilter(t => t === oldTag ? newTag : t)
    this.persist()
    return { ok: true, merged: false }
  },

  deleteTags(tags: string[]) {
    const set = new Set(tags)
    this.data.sites.forEach(s => { s.tags = s.tags.filter(t => !set.has(t)) })
    this.data.tags = this.data.tags.filter(t => !set.has(t))
    this.data.tagColors = { ...(this.data.tagColors ?? {}) }
    for (const tag of tags) delete this.data.tagColors[tag]
    this.syncTagFilter(t => set.has(t) ? null : t)
    this.persist()
  },

  mergeTags(source: string[], target: string): CategoryActionResult {
    const targetTag = target.trim()
    if (!targetTag) return { ok: false, error: '请填写目标标签' }
    const sourceTags = [...new Set(source.map(t => t.trim()).filter(Boolean))].filter(t => t !== targetTag)
    if (!sourceTags.length) return { ok: true }
    if (!this.data.tags.includes(targetTag)) this.data.tags.push(targetTag)
    const sourceSet = new Set(sourceTags)
    this.data.sites.forEach(s => {
      if (s.tags.some(t => sourceSet.has(t))) {
        s.tags = uniqueTags(s.tags.map(t => sourceSet.has(t) ? targetTag : t))
      }
    })
    this.data.tags = this.data.tags.filter(t => !sourceSet.has(t))
    this.data.tagColors = { ...(this.data.tagColors ?? {}) }
    if (!this.data.tagColors[targetTag]) {
      const inherited = sourceTags.find(t => this.data.tagColors?.[t])
      if (inherited) this.data.tagColors[targetTag] = this.data.tagColors[inherited]
    }
    for (const tag of sourceTags) delete this.data.tagColors[tag]
    this.syncTagFilter(t => sourceSet.has(t) ? targetTag : t)
    this.persist()
    return { ok: true }
  },

  addTagsByScope(categoryId: string | null, tags: string[], includeChildren = true) {
    const ids = categoryId == null
      ? null
      : new Set(includeChildren ? collectCategoryIds(this.data.categories, categoryId) : [categoryId])
    const targetIds = this.data.sites
      .filter(s => ids == null || (s.categoryId && ids.has(s.categoryId)))
      .map(s => s.id)
    this.addTagsToSites(targetIds, tags)
  },

  removeTagsByScope(categoryId: string | null, tags: string[], includeChildren = true) {
    const ids = categoryId == null
      ? null
      : new Set(includeChildren ? collectCategoryIds(this.data.categories, categoryId) : [categoryId])
    const targetIds = this.data.sites
      .filter(s => ids == null || (s.categoryId && ids.has(s.categoryId)))
      .map(s => s.id)
    this.removeTagsFromSites(targetIds, tags)
  },

  previewTagScope(categoryId: string | null, tags: string[], mode: 'add' | 'remove', includeChildren: boolean): TagScopePreview {
    const ids = categoryId == null
      ? null
      : new Set(includeChildren ? collectCategoryIds(this.data.categories, categoryId) : [categoryId])
    const tagSet = new Set(tags)
    let affected = 0
    let modified = 0
    for (const s of this.data.sites) {
      if (ids != null && !(s.categoryId && ids.has(s.categoryId))) continue
      affected++
      if (mode === 'add') {
        if (tags.some(t => !s.tags.includes(t))) modified++
      } else if (s.tags.some(t => tagSet.has(t))) {
        modified++
      }
    }
    return { affected, modified }
  },
})
