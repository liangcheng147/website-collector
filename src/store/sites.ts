import * as api from '../api'
import { actionsFor } from './state'
import type { Site } from '../types'
import { normalizeUrl } from '../utils/url'
export const DUPLICATE_TAG = '重复'

export const sitesActions = actionsFor({
  toggleStar(site: Site) {
    site.starred = !site.starred
    site.updatedAt = new Date().toISOString()
    void this.persist()
  },
  async openSites(sites: Site[]) {
    let changed = false
    for (const site of sites) {
      try {
        const url = site.url
        if (!/^https?:\/\//i.test(url)) throw new Error('仅支持 HTTP(S)')
        await api.openLink(url)
        if (this.settings.recordVisits !== false && site.url === url) {
          site.lastVisit = new Date().toISOString()
          site.visits = (site.visits ?? 0) + 1
          changed = true
        }
      } catch (e) { this.flash('打开失败：' + e) }
    }
    if (changed) await this.persist()
  },
  clearHistory() {
    for (const s of [...this.data.sites, ...this.data.recycleBin.map(t => t.site)]) {
      s.lastVisit = null
      s.visits = 0
    }
    void this.persist()
  },
  normalizeUrl(url: string): string {
    return normalizeUrl(url)
  },

  isDuplicateUrl(url: string, excludeId?: string): boolean {
    const norm = normalizeUrl(url)
    return this.data.sites.some(s => s.id !== excludeId && normalizeUrl(s.url) === norm)
  },

  addSite(input: { name: string; url: string; categoryId: string | null; tags: string[]; note: string; faviconPath?: string | null }) {
    if (this.isDuplicateUrl(input.url)) return
    const now = new Date().toISOString()
    this.data.sites.push({
      createdAt: now, updatedAt: now, id: this.id_gen(), name: input.name, url: input.url,
      categoryId: input.categoryId, tags: [...input.tags],
      status: 'unknown', lastCheck: null, note: input.note,
      faviconPath: input.faviconPath ?? null,
    })
    this.refreshTags()
  },

  updateSite(id: string, patch: Partial<Site>) {
    const idx = this.data.sites.findIndex(s => s.id === id)
    if (idx < 0) return
    const site = this.data.sites[idx]
    if (patch.url && patch.url !== site.url) {
      site.lastCheck = null
      site.status = 'unknown'
      site.failures = 0
      site.checkReason = null
      site.responseMs = null
    }
    Object.assign(site, patch, { updatedAt: new Date().toISOString() })
    void this.refreshTags()
  },

  deleteSites(ids: string[]) {
    const set = new Set(ids)
    this.undo = { kind: 'delete', ids: [...ids] }
    const now = new Date().toISOString()
    this.data.sites = this.data.sites.filter(s => {
      if (set.has(s.id)) { this.data.recycleBin.push({ site: s, deletedAt: now }); return false }
      return true
    })
    // 同步裁剪选择状态：否则批量栏会残留已删 id，后续移动/标签/拖拽会作用于不存在的站点。
    if (set.size) {
      this.selectedIds = this.selectedIds.filter(id => !set.has(id))
      if (this.lastSelectedId && set.has(this.lastSelectedId)) this.lastSelectedId = null
    }
    void this.refreshTags()
  },

  resolveDuplicateGroup(key: string, keepId: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    // keeper 必须是该组成员，否则直接返回，避免误删整组。
    if (!group || !group.sites.some(s => s.id === keepId)) return
    const rest = group.sites.filter(s => s.id !== keepId).map(s => s.id)
    if (rest.length) this.deleteSites(rest)
  },

  mergeDuplicateGroup(key: string, keepId: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    const keeper = group?.sites.find(s => s.id === keepId)
    if (!group || !keeper) return
    const tagSet = new Set(keeper.tags)
    const notes: string[] = keeper.note.trim() ? [keeper.note.trim()] : []
    for (const s of group.sites) {
      if (s.id === keeper.id) continue
      s.tags.forEach(t => tagSet.add(t))
      const n = s.note.trim()
      if (n && !notes.includes(n)) notes.push(n)
    }
    keeper.tags = [...tagSet]
    keeper.note = notes.join('\n')
    const rest = group.sites.filter(s => s.id !== keepId).map(s => s.id)
    if (rest.length) this.deleteSites(rest)
  },

  markDuplicateGroup(key: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    if (!group) return
    this.addTagsToSites(group.sites.map(s => s.id), [DUPLICATE_TAG])
  },
})
