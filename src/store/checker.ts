import { actionsFor } from './state'
import type { Site, Category, View, CheckScope, CheckHistoryEntry, SiteStatus } from '../types'
import * as api from '../api'
import { collectCategoryIds, UNCATEGORIZED_ID } from './tree'

import { healthUpdate } from '../services/health'
import { runHealthQueue, snapshotTarget, type Target } from '../services/healthQueue'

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
    const completed: SiteStatus[] = []
    this.checking = true
    this.paused = false
    this.pendingVerifications = 0
    this.progress = { done: 0, total: targets.length }
    let checkpoint = 0
    try {
      await runHealthQueue(targets, {
        ...this.checkLimits(),
        stopped: () => !current() || this.cancelRequested || this.connectivityError,
        paused: () => this.paused,
        offline: () => { if (current()) this.connectivityError = true },
        pending: delta => { if (current()) this.pendingVerifications += delta },
        finish: async (group, results) => {
          if (!current() || this.connectivityError) return
          const now = Date.now()
          for (const { site, id, url, lastCheck, evidence } of group) {
            if (site.id !== id || site.url !== url || site.lastCheck !== lastCheck ||
                site.checkEvidence !== evidence || !library.sites.includes(site)) continue
            const { entry, ...changes } = healthUpdate(site, results, now)
            Object.assign(site, changes)
            pushHistory(site, entry, this.historyLimit())
            completed.push(changes.status)
          }
          this.progress.done = completed.length
          if (completed.length - checkpoint >= 50) {
            checkpoint = completed.length
            await this.persist()
          }
        },
      })
    } finally {
      if (gen === this.checkGeneration) {
        this.cancelled = this.cancelRequested
        this.checking = false
        this.paused = false
        this.pendingVerifications = 0
        this.cancelRequested = false
        if (current() && !this.cancelled && !this.connectivityError) {
          const count = (...statuses: SiteStatus[]) => completed.filter(s => statuses.includes(s)).length
          const skipped = targets.length - completed.length
          this.summary = '检测 ' + completed.length + ' · 正常 ' + count('ok') +
            ' · 待确认 ' + count('restricted', 'suspect') + ' · 异常 ' + count('error') +
            ' · 失效 ' + count('dead') + (skipped ? ' · 跳过 ' + skipped : '')
          this.flash(this.summary, 8000)
        }
        if (current() && completed.length) await this.persist()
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
      return !!site && site.status !== 'ok'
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

  confirmAccessible(id: string) {
    const s = this.data.sites.find(x => x.id === id)
    if (!s) return
    s.status = 'ok'
    s.checkEvidence = { kind: 'manual', reachable: true }
    s.checkReason = null
    s.responseMs = null
    s.consecutiveFailures = 0
    s.failures = 0
    s.lastCheck = new Date().toISOString()
    pushHistory(s, { at: s.lastCheck, status: 'ok', reason: '手动确认可访问', httpStatus: null, responseMs: null }, this.historyLimit())
    void this.persist()
  },
})
