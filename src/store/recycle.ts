import { actionsFor } from './state'
import { urlKeys } from '../utils/url'
import { collectAllIds } from './tree'
import type { Site } from '../types'
import { mergeSnapshot } from './sites'

function cloneSite(s: Site): Site { return { ...s, tags: [...s.tags] } }

export const recycleActions = actionsFor({
  restoreSite(siteId: string) { return this.restoreSites([siteId]) },

  restoreSites(siteIds: string[], conflict: 'skip' | 'merge' | 'keep' = 'skip') {
    const ids = new Set(siteIds)
    const existing = new Map(this.data.sites.map(s => [urlKeys(s.url).exact, s]))
    const categories = new Set(collectAllIds(this.data.categories))
    const skipped: string[] = []
    let changed = false
    this.data.recycleBin = this.data.recycleBin.filter(({ site }) => {
      if (!ids.has(site.id)) return true
      const key = urlKeys(site.url).exact
      const duplicate = existing.get(key)
      if (duplicate && conflict === 'skip') { skipped.push(site.id); return true }
      if (duplicate && conflict === 'merge') {
        const note = [...new Set([duplicate.note, site.note].filter(Boolean))].join('\n')
        if (note.length > 200) {
          skipped.push(site.id)
          this.flash('合并备注超过 200 字，该条已留在回收站，可选择保留两条', 6000, 'warning')
          return true
        }
        duplicate.tags = [...new Set([...duplicate.tags, ...site.tags])]
        duplicate.note = note
        duplicate.starred ||= site.starred
        duplicate.updatedAt = new Date().toISOString()
      } else {
        if (site.categoryId && !categories.has(site.categoryId)) site.categoryId = null
        this.data.sites.push(site)
        existing.set(key, site)
      }
      changed = true
      return false
    })
    if (changed) void this.refreshTags()
    return skipped
  },

  undoLast() {
    const action = this.undo
    if (!action) return
    if (this.undoData !== this.data) {
      this.undo = null
      this.undoData = null
      this.flash('已切换数据，无法撤销')
      return
    }
    this.undo = null
    this.undoData = null
    if (action.kind === 'delete') {
      if (this.restoreSites(action.ids).length) this.flash('重复项保留在回收站')
    } else if (action.kind === 'merge') {
      const ids = new Set(action.sites.map(s => s.id))
      if (mergeSnapshot(this.data, ids) !== action.after) {
        this.flash('合并涉及的收藏已变化，无法安全撤销', 5000, 'warning')
        return
      }
      this.data.sites = this.data.sites.filter(s => !ids.has(s.id))
      this.data.sites.push(...action.sites.map(cloneSite))
      this.data.recycleBin = this.data.recycleBin.filter(t => !ids.has(t.site.id))
      void this.refreshTags()
    } else if (action.kind === 'tag') {
      const old = new Map(action.items)
      for (const s of this.data.sites) {
        const tags = old.get(s.id)
        if (tags) s.tags = [...tags]
      }
      void this.refreshTags()
    } else if (action.kind === 'star') {
      const old = new Map(action.items)
      for (const s of this.data.sites) {
        const starred = old.get(s.id)
        if (starred !== undefined) s.starred = starred
      }
      void this.persist()
    } else {
      const categories = new Set(collectAllIds(this.data.categories))
      const old = new Map(action.items)
      for (const s of this.data.sites) {
        if (!old.has(s.id)) continue
        const id = old.get(s.id)
        s.categoryId = id && categories.has(id) ? id : null
      }
      void this.persist()
    }
  },

  permanentlyDelete(siteId: string) {
    const idx = this.data.recycleBin.findIndex(t => t.site.id === siteId)
    if (idx >= 0) { this.data.recycleBin.splice(idx, 1); this.persist() }
  },

  permanentlyDeleteSites(siteIds: string[]) {
    const set = new Set(siteIds)
    const before = this.data.recycleBin.length
    this.data.recycleBin = this.data.recycleBin.filter(t => !set.has(t.site.id))
    if (this.data.recycleBin.length !== before) this.persist()
  },

  emptyRecycle() {
    this.data.recycleBin = []
    this.persist()
  },
})
