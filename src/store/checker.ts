import { actionsFor } from './state'
import type { Site, Category, View, CheckScope, CheckHistoryEntry, SiteStatus } from '../types'
import * as api from '../api'
import { collectCategoryIds, UNCATEGORIZED_ID } from './tree'

const FAILURE_WINDOW_MS = 30 * 60 * 1000
const HISTORY_LIMIT = 5

function httpStatus(reason?: string | null): number | null {
  const m = /\bHTTP\s+(\d{3})\b/i.exec(reason ?? '')
  return m ? Number(m[1]) : null
}
function isRestrictedCode(code: number): boolean {
  return code === 401 || code === 403 || code === 407 || code === 429
}
function isErrorCode(code: number): boolean {
  return code >= 400 && code < 600
}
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

  /**
   * 按目标站点列表执行检测：并发受限、可暂停/取消、进度可追踪。
   * 检测中只写临时进度；最终状态由 checkSiteWithVerify 在复核后写入。
   */
  async checkQueue(sites: Site[]) {
    const gen = ++this.checkGeneration
    this.checking = true
    this.paused = false
    this.progress = { done: 0, total: sites.length }
    try {
      const { concurrency } = this.checkLimits()
      let idx = 0
      const worker = async () => {
        while (idx < sites.length && !this.cancelRequested && this.checkGeneration === gen) {
          while (this.paused && !this.cancelRequested && this.checkGeneration === gen) {
            await new Promise(r => setTimeout(r, 100))
          }
          if (this.cancelRequested || this.checkGeneration !== gen) break
          const current = idx++
          // 中途离线暂停：每 5 项复核一次网络，避免继续派发无效请求。
          if (current > 0 && current % 5 === 0) {
            try {
              if (!(await api.checkConnectivity())) {
                this.connectivityError = true
                break
              }
            } catch {
              this.connectivityError = true
              break
            }
          }
          const s = sites[current]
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
        this.paused = false
        this.cancelRequested = false
        const done = sites.filter(s => s.lastCheck)
        if (!this.cancelled) {
          const count = (status: SiteStatus) => done.filter(s => s.status === status).length
          this.summary = '检测 ' + sites.length + ' · 正常 ' + count('ok') +
            ' · 受限 ' + count('restricted') + ' · 异常 ' + count('error') +
            ' · 疑似 ' + count('suspect') + ' · 失效 ' + count('dead')
          this.flash(this.summary, 8000)
        }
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
      (scope === 'selected' || !s.checkIgnored) &&
      (scope === 'stale' || !this.settings.staleOnly || scope === 'selected' || !s.lastCheck || Date.parse(s.lastCheck) < cutoff))
    if (!sites.length) { if (!scheduled) this.flash('当前范围没有可检测的站点'); return }
    const library = this.data
    this.lastCheckIds = sites.map(site => site.id)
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
    const now = () => new Date().toISOString()
    const apply = (status: SiteStatus, reason: string | null, responseMs: number | null, code: number | null) => {
      s.status = status
      s.checkReason = reason
      s.responseMs = responseMs
      s.lastCheck = now()
      if (status === 'ok' || status === 'restricted' || status === 'error') {
        s.consecutiveFailures = 0
        s.failures = 0
      }
      pushHistory(s, { at: s.lastCheck, status, reason, httpStatus: code, responseMs }, this.historyLimit())
    }
    try {
      let r = await api.checkSiteOnce(url)
      const first = r
      for (let i = 0; i < retryCount && (r.status === 'dead' || r.status === 'error'); i++) {
        if (!valid() || this.cancelRequested) return
        r = await api.checkSiteOnce(url)
      }
      if (!valid()) return
      const applyCheck = (result: { status: SiteStatus; reason?: string | null; responseMs?: number | null }) => {
        const code = httpStatus(result.reason)
        if (result.status === 'ok') {
          apply('ok', result.reason ?? null, result.responseMs ?? null, code)
          return true
        }
        if (result.status === 'restricted' || result.status === 'error') {
          apply(result.status, result.reason ?? null, result.responseMs ?? null, code)
          return true
        }
        return false
      }
      if (applyCheck(r)) return
      const code = httpStatus(r.reason)
      if (r.status === 'ok') {
        apply('ok', r.reason ?? null, r.responseMs ?? first.responseMs ?? null, code)
        return
      }
      if (code) {
        const status: SiteStatus = isRestrictedCode(code) ? 'restricted' : isErrorCode(code) ? 'error' : 'error'
        apply(status, r.reason ?? null, r.responseMs ?? first.responseMs ?? null, code)
        return
      }
      // 连接失败：用 WebView 复核，禁止回退到根域名判断。
      let v = r
      if (valid() && !this.cancelRequested) v = await api.verifySiteWebview(url)
      if (!valid()) return
      if (applyCheck(v)) return
      const vcode = httpStatus(v.reason)
      if (v.status === 'ok') {
        apply('ok', v.reason ?? null, v.responseMs ?? r.responseMs ?? first.responseMs ?? null, vcode)
        return
      }
      if (vcode) {
        const status: SiteStatus = isRestrictedCode(vcode) ? 'restricted' : isErrorCode(vcode) ? 'error' : 'error'
        apply(status, v.reason ?? null, v.responseMs ?? r.responseMs ?? first.responseMs ?? null, vcode)
        return
      }
      // 确认连接失败：两轮独立失败且相隔至少 30 分钟才 dead。
      const last = s.lastCheck ? Date.parse(s.lastCheck) : 0
      const elapsed = Date.now() - last
      const count = s.consecutiveFailures ?? 0
      if (count === 0 || !last || elapsed >= FAILURE_WINDOW_MS) {
        const next = count + 1
        s.consecutiveFailures = next
        s.failures = next
        s.status = next >= 2 ? 'dead' : 'suspect'
        s.checkReason = v.reason ?? r.reason ?? '连接失败，复核未通过'
        s.responseMs = v.responseMs ?? r.responseMs ?? first.responseMs ?? null
        s.lastCheck = now()
        pushHistory(s, { at: s.lastCheck, status: s.status, reason: s.checkReason, httpStatus: null, responseMs: s.responseMs }, this.historyLimit())
      } else {
        // 短间隔不推进计数，也不顺延有效计数时间。
        s.status = 'suspect'
        s.checkReason = v.reason ?? r.reason ?? '连接失败，复核未通过'
        s.responseMs = v.responseMs ?? r.responseMs ?? first.responseMs ?? null
        pushHistory(s, { at: now(), status: 'suspect', reason: s.checkReason, httpStatus: null, responseMs: s.responseMs }, this.historyLimit())
      }
    } catch (e) {
      if (valid()) {
        // 无法判断、取消、断网不追加失败，也不推进有效计数时间。
        s.status = 'unknown'
        s.checkReason = '检测未完成：' + e
        pushHistory(s, { at: now(), status: 'unknown', reason: s.checkReason, httpStatus: null, responseMs: null }, this.historyLimit())
      }
    }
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
    s.checkReason = null
    s.responseMs = null
    s.consecutiveFailures = 0
    s.failures = 0
    s.lastCheck = new Date().toISOString()
    pushHistory(s, { at: s.lastCheck, status: 'ok', reason: '手动确认可访问', httpStatus: null, responseMs: null }, this.historyLimit())
    void this.persist()
  },
})
