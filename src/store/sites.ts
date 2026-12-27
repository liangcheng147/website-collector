import * as api from '../api'
import { actionsFor } from './state'
import type { DuplicateGroup, DuplicateMergePreview, Site, TrashedSite } from '../types'
import { normalizeUrl, urlKeys } from '../utils/url'
export const DUPLICATE_TAG = '重复'

function cloneSite(s: Site): Site { return { ...s, tags: [...s.tags] } }
function cloneTrashed(t: TrashedSite): TrashedSite { return { site: cloneSite(t.site), deletedAt: t.deletedAt } }

export const sitesActions = actionsFor({
  toggleStar(site: Site) {
    const prev = !!site.starred
    site.starred = !prev
    site.updatedAt = new Date().toISOString()
    this.undo = { kind: 'star', items: [[site.id, prev]] }
    this.undoData = this.data
    // 星标是即时可见的轻操作，不额外弹成功提示；Ctrl+Z 仍可撤销
    void this.persist()
  },
  setStarredSites(ids: string[], starred: boolean) {
    const set = new Set(ids)
    const items: [string, boolean][] = []
    const now = new Date().toISOString()
    for (const site of this.data.sites) {
      if (!set.has(site.id)) continue
      const prev = !!site.starred
      if (prev === starred) continue
      items.push([site.id, prev])
      site.starred = starred
      site.updatedAt = now
    }
    if (!items.length) return
    this.undo = { kind: 'star', items }
    this.undoData = this.data
    // 批量星标同样只更新列表，不弹成功提示；撤销范围由 Ctrl+Z 覆盖本次批量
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

  findDuplicateSite(url: string, excludeId?: string): Site | undefined {
    const key = urlKeys(url).exact
    if (!key) return
    return this.data.sites.find(s => s.id !== excludeId && urlKeys(s.url).exact === key)
  },

  isDuplicateUrl(url: string, excludeId?: string): boolean {
    return !!this.findDuplicateSite(url, excludeId)
  },

  async addSite(input: { name: string; url: string; categoryId: string | null; tags: string[]; note: string; faviconPath?: string | null; starred?: boolean }, options?: { allowDuplicate?: boolean }): Promise<Site | null> {
    if (!options?.allowDuplicate && this.isDuplicateUrl(input.url)) return null
    const now = new Date().toISOString()
    const site: Site = {
      createdAt: now, updatedAt: now, id: this.id_gen(), name: input.name, url: input.url,
      categoryId: input.categoryId, tags: [...input.tags],
      starred: !!input.starred,
      status: 'unknown', lastCheck: null, note: input.note,
      faviconPath: input.faviconPath ?? null,
    }
    this.data.sites.push(site)
    await this.refreshTags()
    return site
  },

  async updateSite(id: string, patch: Partial<Site>) {
    const idx = this.data.sites.findIndex(s => s.id === id)
    if (idx < 0) return
    const site = this.data.sites[idx]
    if (patch.url && patch.url !== site.url) {
      site.lastCheck = null
      site.status = 'unknown'
      site.failures = 0
      site.consecutiveFailures = 0
      site.checkHistory = []
      site.checkEvidence = null
      site.checkIgnored = false
      site.checkReason = null
      site.responseMs = null
    }
    Object.assign(site, patch, { updatedAt: new Date().toISOString() })
    await this.refreshTags()
  },

  deleteSites(ids: string[], options?: { undo?: boolean }) {
    const set = new Set(ids)
    const now = new Date().toISOString()
    const removed: Site[] = []
    this.data.sites = this.data.sites.filter(s => {
      if (set.has(s.id)) { removed.push(s); this.data.recycleBin.push({ site: s, deletedAt: now }); return false }
      return true
    })
    if (!removed.length) return
    if (options?.undo !== false) {
      this.undo = { kind: 'delete', ids: removed.map(s => s.id) }
      this.undoData = this.data
      this.flash(`已移入回收站 ${removed.length} 个，按 Ctrl+Z 撤销`, 5000)
    } else {
      this.undo = null
      this.undoData = null
      this.flash('已移入回收站', 3000)
    }
    // 同步裁剪选择状态：否则批量栏会残留已删 id，后续移动/标签/拖拽会作用于不存在的站点。
    this.selectedIds = this.selectedIds.filter(id => !set.has(id))
    if (this.lastSelectedId && set.has(this.lastSelectedId)) this.lastSelectedId = null
    void this.refreshTags()
  },

  resolveDuplicateGroup(key: string, keepId: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    // keeper 必须是该组成员，否则直接返回，避免误删整组。
    if (!group || !group.sites.some(s => s.id === keepId)) return
    void this.resolveDuplicateGroupAsync(key, keepId)
  },

  async resolveDuplicateGroupAsync(key: string, keepId: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    const keeper = group?.sites.find(s => s.id === keepId)
    if (!group || !keeper) return
    try { await api.createBackup() }
    catch (e) { this.flash('备份失败，已取消处理：' + e); return }
    const snapshotSites = group.sites.map(cloneSite)
    const snapshotRecycle = this.data.recycleBin.map(cloneTrashed)
    const rest = group.sites.filter(s => s.id !== keepId)
    const restIds = new Set(rest.map(s => s.id))
    this.data.sites = this.data.sites.filter(s => !restIds.has(s.id))
    const now = new Date().toISOString()
    for (const s of rest) this.data.recycleBin.push({ site: s, deletedAt: now })
    this.undo = { kind: 'merge', sites: snapshotSites, recycleBin: snapshotRecycle }
    this.undoData = this.data
    await this.refreshTags()
  },

  previewDuplicateMerge(key: string, keepId: string): DuplicateMergePreview | null {
    const group = this.duplicateGroups.find(g => g.key === key)
    const keeper = group?.sites.find(s => s.id === keepId)
    if (!group || !keeper) return null
    const merged: Site = { ...keeper, tags: [...keeper.tags] }
    merged.tags = [...new Set(group.sites.flatMap(s => s.tags))]
    merged.note = [...new Set(group.sites.map(s => s.note.trim()).filter(Boolean))].join('\n')
    merged.starred = group.sites.some(s => s.starred)
    merged.visits = group.sites.reduce((n, s) => n + (s.visits ?? 0), 0)
    const lastVisits = group.sites.map(s => s.lastVisit).filter((v): v is string => !!v).sort()
    merged.lastVisit = lastVisits.length ? lastVisits[lastVisits.length - 1] : null
    const created = group.sites.map(s => s.createdAt).filter((v): v is string => !!v).sort()
    merged.createdAt = created.length ? created[0] : null
    const keeperKeys = urlKeys(keeper.url)
    const sameUrl = group.sites.filter(s => urlKeys(s.url).exact === keeperKeys.exact)
    const checked = sameUrl.filter(s => s.lastCheck).sort((a, b) => (b.lastCheck ?? '').localeCompare(a.lastCheck ?? ''))[0]
    if (checked) {
      merged.status = checked.status
      merged.lastCheck = checked.lastCheck
      merged.checkReason = checked.checkReason ?? null
      merged.responseMs = checked.responseMs ?? null
      merged.failures = checked.failures ?? 0
    } else {
      merged.status = 'unknown'
      merged.lastCheck = null
      merged.checkReason = null
      merged.responseMs = null
      merged.failures = 0
    }
    merged.checkEvidence = checked?.checkEvidence ?? null
    merged.checkHistory = checked?.checkHistory ?? []
    merged.consecutiveFailures = checked?.consecutiveFailures ?? 0
    merged.faviconPath = keeper.faviconPath ?? group.sites.find(s => s.faviconPath)?.faviconPath ?? null
    return { keeper, merged, recycleCount: group.sites.length - 1, skipped: [] }
  },

  async mergeDuplicateGroup(key: string, keepId: string, patch: { name?: string; categoryId?: string | null } = {}) {
    const preview = this.previewDuplicateMerge(key, keepId)
    if (!preview) return
    try { await api.createBackup() }
    catch (e) { this.flash('备份失败，已取消合并：' + e); return }
    const group = this.duplicateGroups.find(g => g.key === key)!
    const snapshotSites = group.sites.map(cloneSite)
    const snapshotRecycle = this.data.recycleBin.map(cloneTrashed)
    const keeper = this.data.sites.find(s => s.id === keepId)
    if (!keeper) return
    Object.assign(keeper, preview.merged, patch, { updatedAt: new Date().toISOString() })
    const rest = group.sites.filter(s => s.id !== keepId)
    const restIds = new Set(rest.map(s => s.id))
    this.data.sites = this.data.sites.filter(s => !restIds.has(s.id))
    const now = new Date().toISOString()
    for (const s of rest) this.data.recycleBin.push({ site: s, deletedAt: now })
    this.undo = { kind: 'merge', sites: snapshotSites, recycleBin: snapshotRecycle }
    this.undoData = this.data
    await this.refreshTags()
  },

  async mergeDuplicateGroups(entries: { key: string; keepId: string; patch?: { name?: string; categoryId?: string | null } }[]) {
    if (!entries.length) return
    const plans = entries.flatMap((entry) => {
      const group = this.duplicateGroups.find(g => g.key === entry.key)
      const preview = this.previewDuplicateMerge(entry.key, entry.keepId)
      return group && preview ? [{ group, preview, patch: entry.patch ?? {} }] : []
    })
    if (!plans.length) return
    try { await api.createBackup() }
    catch (e) { this.flash('备份失败，已取消合并：' + e); return }
    const snapshotMap = new Map<string, Site>()
    for (const plan of plans) for (const s of plan.group.sites) snapshotMap.set(s.id, cloneSite(s))
    const snapshotRecycle = this.data.recycleBin.map(cloneTrashed)
    const now = new Date().toISOString()
    for (const plan of plans) {
      const keeper = this.data.sites.find(s => s.id === plan.preview.keeper.id)
      if (!keeper) continue
      Object.assign(keeper, plan.preview.merged, plan.patch, { updatedAt: now })
      const rest = plan.group.sites.filter(s => s.id !== keeper.id)
      const restIds = new Set(rest.map(s => s.id))
      this.data.sites = this.data.sites.filter(s => !restIds.has(s.id))
      for (const s of rest) this.data.recycleBin.push({ site: s, deletedAt: now })
    }
    this.undo = { kind: 'merge', sites: [...snapshotMap.values()], recycleBin: snapshotRecycle }
    this.undoData = this.data
    await this.refreshTags()
  },

  recommendedKeepId(group: DuplicateGroup): string {
    const score = (s: Site) =>
      (s.starred ? 1000 : 0) + (s.status === 'ok' ? 500 : 0) + (s.note.trim() ? 200 : 0) +
      (s.categoryId ? 100 : 0) + Math.min(s.tags.length, 5) * 20 + Math.min(s.visits ?? 0, 100) + (s.lastVisit ? 50 : 0)
    return [...group.sites].sort((a, b) =>
      score(b) - score(a) ||
      (b.lastVisit ?? '').localeCompare(a.lastVisit ?? '') ||
      (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
      a.id.localeCompare(b.id),
    )[0]?.id ?? ''
  },

  ignoreDuplicateGroup(signature: string) {
    const set = new Set(this.data.ignoredDuplicateKeys ?? [])
    set.add(signature)
    this.data.ignoredDuplicateKeys = [...set]
    void this.persist()
  },

  unignoreDuplicateGroup(signature: string) {
    this.data.ignoredDuplicateKeys = (this.data.ignoredDuplicateKeys ?? []).filter(x => x !== signature)
    void this.persist()
  },

  ignoreDuplicateGroups(signatures: string[]) {
    const set = new Set(this.data.ignoredDuplicateKeys ?? [])
    signatures.forEach(s => set.add(s))
    this.data.ignoredDuplicateKeys = [...set]
    void this.persist()
  },

  unignoreDuplicateGroups(signatures: string[]) {
    const drop = new Set(signatures)
    this.data.ignoredDuplicateKeys = (this.data.ignoredDuplicateKeys ?? []).filter(x => !drop.has(x))
    void this.persist()
  },

  markDuplicateGroup(key: string) {
    const group = this.duplicateGroups.find(g => g.key === key)
    if (!group) return
    this.addTagsToSites(group.sites.map(s => s.id), [DUPLICATE_TAG])
  },
})
