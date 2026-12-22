import { actionsFor } from './state'
import type { Site, Category, View, CheckScope } from '../types'
import * as api from '../api'
import { collectCategoryIds, UNCATEGORIZED_ID } from './tree'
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
  // tag：当前 tag 视图优先；否则用多选筛选标签（OR 并集），兼容旧的单标签 fallback
  const tagIds = view.kind === 'tag' && view.id ? [view.id] : [...fallbackTags]
  if (!tagIds.length) return []
  const tagSet = new Set(tagIds)
  return sites.filter(s => s.tags.some(t => tagSet.has(t))).map(s => s.id)
}


export const checkerActions = actionsFor({
  cancelCheck() { this.cancelRequested = true },

  /** 设置中的并发/重试参数归一化，避免脏值造成 0 并发或无止境重试。 */
  checkLimits(): { concurrency: number; retryCount: number } {
    const concurrency = Math.max(1, Math.min(10, Number(this.settings.concurrency) || 1))
    const retryCount = Math.max(0, Math.min(5, Number(this.settings.retryCount) || 0))
    return { concurrency, retryCount }
  },

  /**
   * 按目标站点列表执行检测：并发受限、可取消、进度可追踪。
   *
   * Rust `check_sites_cmd` 为预留批量原语（有测试、无交互调用）；交互主路径刻意保持逐站管线，
   * 因为需要保留 cancelCheck / progress / WebView 复核。两条路径必须共享同一 retry/concurrency
   * 上限语义：前端 `checkLimits()`（retry 0–5、并发 1–10）与 `check::clamp_params` 一致。
   */
  async checkQueue(sites: Site[]) {
    // 代次用于让「恢复备份」等整体替换数据的操作能作废旧队列：旧 worker 看到
    // 代次变化即停止，也不会在 finally 里覆盖新状态或写回旧引用。
    const gen = ++this.checkGeneration
    this.checking = true
    this.progress = { done: 0, total: sites.length }
    try {
      const { concurrency } = this.checkLimits()
      let idx = 0
      const worker = async () => {
        while (idx < sites.length && !this.cancelRequested && this.checkGeneration === gen) {
          const s = sites[idx++]
          await this.checkSiteWithVerify(s)
          if (this.checkGeneration === gen) this.progress.done++
        }
      }
      const workers = Array.from({ length: Math.min(concurrency, sites.length) }, () => worker())
      await Promise.all(workers)
    } finally {
      if (this.checkGeneration === gen) {
        this.cancelled = this.cancelRequested
        this.checking = false
        this.cancelRequested = false
        const done = sites.filter(s => s.lastCheck)
        if (!this.cancelled) this.summary = '检测 ' + sites.length + ' · 正常 ' + done.filter(s => s.status === 'ok').length +
          ' · 受限 ' + done.filter(s => s.status === 'restricted').length + ' · 异常 ' + done.filter(s => s.status === 'error').length +
          ' · 失效 ' + done.filter(s => s.status === 'dead').length
        if (!this.cancelled) this.flash(this.summary, 8000)
        await this.persist()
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
      (scope === 'stale' || !this.settings.staleOnly || scope === 'selected' || !s.lastCheck || Date.parse(s.lastCheck) < cutoff))
    if (!sites.length) { if (!scheduled) this.flash('当前范围没有可检测的站点'); return }
    const library = this.data
    this.checkingConnection = true
    try { this.connectivityError = !(await api.checkConnectivity()) }
    catch { this.connectivityError = true }
    finally { this.checkingConnection = false }
    if (this.connectivityError || library !== this.data) return
    await this.checkQueue(sites)
  },

  async checkSiteWithVerify(s: Site) {
    const { retryCount } = this.checkLimits()
    const url = s.url
    const gen = this.checkGeneration
    const valid = () => gen === this.checkGeneration && s.url === url
    try {
      let r = await api.checkSiteOnce(url)
      const first = r
      for (let i = 0; i < retryCount && (r.status === 'dead' || r.status === 'error'); i++) {
        if (!valid() || this.cancelRequested) return
        r = await api.checkSiteOnce(url)
      }
      if (r.status === 'dead' && valid() && !this.cancelRequested) {
        r = await api.verifySiteWebview(url)
      }
      if (!valid()) return
      s.failures = r.status === 'dead' ? (s.failures ?? 0) + 1 : 0
      s.status = r.status === 'dead' && s.failures < 2 ? 'error' : r.status
      s.responseMs = r.responseMs ?? first.responseMs ?? null
      s.checkReason = r.reason ?? (r.status === 'restricted' ? '浏览器可达，无法确认页面状态' : first.reason) ?? null
      s.lastCheck = new Date().toISOString()
    } catch (e) {
      if (valid()) { s.checkReason = '检测未完成：' + e; s.status = 'unknown' }
    }
  },

  async checkOne(id: string) { await this.checkByScope('selected', [id]) },

  async checkSelected(ids?: string[]) {
    await this.checkByScope('selected', ids ?? [...this.selectedIds])
    this.clearSelection()
  },
})
