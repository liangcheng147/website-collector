import { actionsFor } from './state'
import type { Site, Category, View, CheckScope, CheckHistoryEntry, SiteStatus } from '../types'
import * as api from '../api'
import { collectCategoryIds, UNCATEGORIZED_ID } from './tree'

import { healthUpdate } from '../services/health'
import { checkVersion, runHealthQueue, snapshotTarget, type Target } from '../services/healthQueue'

const HISTORY_LIMIT = 5

function pushHistory(s: Site, entry: CheckHistoryEntry, limit = HISTORY_LIMIT) {
  s.checkHistory = [entry, ...(s.checkHistory ?? [])].slice(0, Math.max(1, limit))
}

/**
 * 按检查范围解析目标站点 id（纯函数）。
 * category 依赖当前视图；tag 取当前 tag 视图或 fallbackTags（多选 OR 并集）；
 * 两者皆无时返回空列表，避免误检全部。
 */
export function resolveScopeIds(
  sites: Site[],
  categories: Category[],
  view: View,
  selectedIds: string[],
  scope: CheckScope,
  fallbackTags: string[] = [],
): string[] {
  const all = sites.map(s => s.id)
  if (scope === 'all') return all
  if (scope === 'stale') {
    const cutoff = Date.now() - 30 * 86400_000
    return sites
      .filter(s => !s.lastCheck || Date.parse(s.lastCheck) < cutoff)
      .map(s => s.id)
  }
  if (scope === 'selected') {
    const set = new Set(selectedIds)
    return all.filter(id => set.has(id))
  }
  if (scope === 'category') {
    if (view.kind !== 'category' || !view.id) return []
    if (view.id === UNCATEGORIZED_ID) return sites.filter(s => !s.categoryId).map(s => s.id)
    const ids = new Set(collectCategoryIds(categories, view.id))
    return sites.filter(s => s.categoryId && ids.has(s.categoryId)).map(s => s.id)
  }
  // tag：优先用多选筛选标签（OR 并集），无多选时回退旧的单标签视图/selectedTag；
  // 两者皆无时返回空列表，避免误检全部。
  const tagIds = fallbackTags.length
    ? [...fallbackTags]
    : (view.kind === 'tag' && view.id ? [view.id] : [])
  if (!tagIds.length) return []
  const tagSet = new Set(tagIds)
  return sites.filter(s => s.tags.some(t => tagSet.has(t))).map(s => s.id)
}

export const checkerActions = actionsFor({
  cancelCheck() {
    this.cancelRequested = true
    this.paused = false
    if (this.pendingVerifications) void api.cancelSiteVerification().catch(() => {})
  },
  pauseCheck() { if (this.checking) this.paused = true },
  resumeCheck() { this.paused = false },

  /** 设置中的并发/重试参数归一化，避免脏值造成 0 并发或无止境重试。 */
  checkLimits(): { concurrency: number; retryCount: number } {
    const concurrency = Math.max(1, Math.min(10, Number(this.settings.concurrency) || 1))
    const retryCount = Math.max(0, Math.min(5, Number(this.settings.retryCount) || 0))
    return { concurrency, retryCount }
  },
  historyLimit(): number {
    return Math.max(1, Math.min(20, Math.round(Number(this.settings.checkHistoryLimit) || HISTORY_LIMIT)))
  },

  async checkQueue(targets: Target[]) {
    const gen = ++this.checkGeneration
    const library = this.data
    const current = () => this.checkGeneration === gen && this.data === library
    const active = ({ site, id, url, lastCheck, evidence }: Target) =>
      current() && site.id === id && site.url === url && site.lastCheck === lastCheck &&
      site.checkEvidence === evidence && library.sites.includes(site)
    const completed: SiteStatus[] = []
    this.checking = true
    this.paused = false
    this.pendingVerifications = 0
    this.progress = { done: 0, total: targets.length }
    // Only the unsaved portion may be replayed onto a fresh snapshot. Never copy
    // user-editable fields from the old library, or replay over newer evidence.
    const pending = new Map<Target, ReturnType<typeof healthUpdate>>()
    let conflictRevision = -1
    const flush = async () => {
      if (!current() || !pending.size || this.pendingRefresh || this.saveError) return
      const batch = [...pending.keys()]
      const revision = this.revision
      const clean = revision === this.savedRevision && !this.saving
      await this.persist()
      if (!current()) return
      if (!this.saveError) {
        for (const target of batch) pending.delete(target)
      } else if (clean && this.saveConflict && this.revision === revision + 1) {
        conflictRevision = this.revision
        this.pendingRefresh = true
      }
    }
    const reconcile = async () => {
      const revision = this.revision
      const stamp = this.libraryStamp
      const exclusive = () => current() && !this.saving && this.revision === revision &&
        (revision === conflictRevision || (!this.saveError && revision === this.savedRevision))
      if (!stamp || !exclusive()) {
        this.flash('收藏库已变化，检测中断，请核对未保存的修改', 6000, 'warning')
        return
      }
      this.pendingRefresh = false
      try {
        const fresh = await api.readSnapshot()
        if (!exclusive() || fresh.stamp.path !== stamp.path) throw new Error('数据版本已变化')
        const byId = new Map(fresh.data.sites.map(s => [s.id, s]))
        let applied = 0
        for (const [target, { entry, ...changes }] of pending) {
          const site = byId.get(target.id)
          if (!site || site.url !== target.url || site.lastCheck !== target.lastCheck ||
              checkVersion(site) !== target.version || target.site.checkEvidence !== target.applied) continue
          Object.assign(site, changes)
          pushHistory(site, entry, this.historyLimit())
          applied++
        }
        this.data = fresh.data
        this.libraryStamp = fresh.stamp
        this.libraryId++
        this.revision++
        this.undo = null
        this.undoData = null
        this.saveConflict = false
        this.saveError = ''
        this.savedRevision = this.revision
        if (applied) await this.persist()
        this.flash('收藏库已更新，本轮检测已中断，跳过 ' +
          (targets.length - completed.length + pending.size - applied) + ' 条', 6000, 'warning')
      } catch {
        if (current()) this.saveError = '无法核对外部修改，已保留本地结果，请重新加载'
      }
    }
    let checkpoint = 0
    try {
      await runHealthQueue(targets, {
        ...this.checkLimits(),
        active,
        stopped: () => !current() || this.pendingRefresh || this.cancelRequested || this.connectivityError,
        paused: () => this.paused,
        offline: () => {
          if (!current()) return
          this.connectivityError = true
          if (this.pendingVerifications) void api.cancelSiteVerification().catch(() => {})
        },
        pending: delta => { if (current()) this.pendingVerifications += delta },
        finish: async (group, results) => {
          if (!current() || this.connectivityError) return
          const now = Date.now()
          for (const target of group) {
            if (!active(target)) continue
            const { site } = target
            const update = healthUpdate(site, results, now)
            const { entry, ...changes } = update
            pending.set(target, update)
            Object.assign(site, changes)
            target.applied = site.checkEvidence
            pushHistory(site, entry, this.historyLimit())
            completed.push(entry.status)
          }
          this.progress.done = completed.length
          if (completed.length - checkpoint >= 50) {
            checkpoint = completed.length
            await flush()
          }
        },
      })
      await flush()
      if (current() && this.pendingRefresh) await reconcile()
    } finally {
      if (gen === this.checkGeneration) {
        this.cancelled = this.cancelRequested
        this.checking = false
        this.paused = false
        this.pendingVerifications = 0
        this.cancelRequested = false
        if (current() && !this.cancelled && !this.connectivityError && !this.saveError && !this.pendingRefresh) {
          const count = (...statuses: SiteStatus[]) => completed.filter(s => statuses.includes(s)).length
          const skipped = targets.length - completed.length
          this.summary = '检测 ' + completed.length + ' · 正常 ' + count('ok') +
            ' · 待确认 ' + count('restricted', 'suspect') + ' · 异常 ' + count('error') +
            ' · 失效 ' + count('dead') + (skipped ? ' · 跳过 ' + skipped : '')
          this.flash(this.summary, 8000)
        }
        if (this.pendingRefresh && !this.saveError && this.revision === this.savedRevision && !this.saving) {
          this.pendingRefresh = false
          await this.applyExternalChange()
        }
      }
    }
  },

  async checkAll() { await this.checkByScope('all') },

  async checkByScope(scope?: CheckScope, requested?: string[], scheduled = false) {
    if (this.checking || this.checkingConnection) return
    this.cancelled = false
    const ids = new Set(resolveScopeIds(
      this.data.sites, this.data.categories, this.view, requested ?? this.selectedIds,
      scope ?? this.settings.checkScope,
      this.filters.tags.length ? this.filters.tags : (this.selectedTag ? [this.selectedTag] : []),
    ))
    const cutoff = Date.now() - 30 * 86400_000
    const sites = this.data.sites.filter(s => ids.has(s.id) &&
      (scope === 'selected' || !s.checkIgnored) &&
      (scope === 'stale' || !this.settings.staleOnly || scope === 'selected' || !s.lastCheck || Date.parse(s.lastCheck) < cutoff))
    if (!sites.length) { if (!scheduled) this.flash('当前范围没有可检测的站点'); return }
    const library = this.data
    const targets = sites.map(snapshotTarget)
    this.lastCheckIds = sites.map(site => site.id)
    this.checkingConnection = true
    try { this.connectivityError = !(await api.checkConnectivity()) }
    catch { this.connectivityError = true }
    finally { this.checkingConnection = false }
    if (this.connectivityError || library !== this.data) return
    await this.checkQueue(targets)
  },

  async checkSiteWithVerify(s: Site) {
    if (!this.checking && this.data.sites.includes(s)) await this.checkOne(s.id)
  },

  async checkOne(id: string) { await this.checkByScope('selected', [id]) },

  async checkSelected(ids?: string[]) {
    await this.checkByScope('selected', ids ?? [...this.selectedIds])
    this.clearSelection()
  },

  async recheckIds(ids: string[]) {
    if (!ids.length) return
    await this.checkByScope('selected', ids)
  },

  /**
   * 按上次范围重试：只重试仍未成功的站点（删除的站点自然被过滤）。
   * 空集合直接返回，绝不退回全部站点。
   */
  async retryLastScope() {
    const ids = this.lastCheckIds.filter(id => {
      const site = this.data.sites.find(s => s.id === id)
      return !!site && (site.status !== 'ok' || site.checkEvidence?.verdict === 'incomplete')
    })
    if (!ids.length) {
      this.flash('没有需要重试的站点')
      return
    }
    await this.recheckIds(ids)
  },

  toggleCheckIgnored(id: string) {
    const s = this.data.sites.find(x => x.id === id)
    if (!s) return
    s.checkIgnored = !s.checkIgnored
    void this.persist()
  },

  confirmAccessible(id: string, redirectEntry?: string) {
    const s = this.data.sites.find(x => x.id === id)
    if (!s) return
    const tls = s.checkEvidence?.kind === 'tls' || s.checkEvidence?.browserKind === 'tls' ||
      s.checkEvidence?.homepageBrowserKind === 'tls' || s.checkEvidence?.homepageKind === 'tls'
    if (redirectEntry && s.checkEvidence?.redirectEntry !== redirectEntry) return
    s.status = 'ok'
    s.checkEvidence = { ...s.checkEvidence, kind: 'manual', reachable: true, verdict: 'live',
      trustedEntry: redirectEntry ?? s.checkEvidence?.trustedEntry,
      confirmedAt: new Date().toISOString(), firstFailureAt: null, lastFailureAt: null }
    s.checkReason = tls ? '手动确认可访问，证书异常' : null
    s.responseMs = null
    s.consecutiveFailures = 0
    s.failures = 0
    s.lastCheck = new Date().toISOString()
    pushHistory(s, { at: s.lastCheck, status: 'ok', reason: '手动确认可访问', httpStatus: null, responseMs: null }, this.historyLimit())
    void this.persist()
  },
})
