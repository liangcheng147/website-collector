import { defineStore } from 'pinia'
import type {
  AppData, Category, Site, TrashedSite, View, DuplicateGroup,
  CombinedFilters, FilterStatus, FilterTimeRange, SavedFilter,
  CategoryStat, TagStat, TagColorId, DataMode,
} from '../types'
import * as api from '../api'
import { writeLatest } from '../services/persistence'
import { normalizeUrl, urlKeys } from '../utils/url'
import { initialState, DEFAULT_FILTERS, cloneFilters, SIDEBAR_FOLDED_STORAGE_KEY } from './state'
import { collectAllIds, collectCategoryIds, UNCATEGORIZED_ID } from './tree'
import { matchesSearch, activityView } from './filters'
import { checkerActions } from './checker'
import { selectionActions } from './selection'
import { categoriesActions } from './categories'
import { tagsActions } from './tags'
import { recycleActions } from './recycle'
import { settingsActions } from './settings'
import { sitesActions } from './sites'
import { normalizePaletteId } from '../theme'
import { clearFaviconCache } from '../composables/useFavicon'
import type { DataLocation } from '../types'

/** 旧后端只返回 dir/isFallback 时补默认值，避免误判为目录异常 */
function normalizeLocation(raw: Partial<DataLocation> | null | undefined): DataLocation {
  return {
    dir: typeof raw?.dir === 'string' ? raw.dir : '',
    isFallback: !!raw?.isFallback,
    mode: raw?.mode === 'portable' || raw?.mode === 'custom' ? raw.mode : 'standard',
    status: raw?.status ?? 'ok',
    message: typeof raw?.message === 'string' ? raw.message : '',
    ambiguous: !!raw?.ambiguous,
    candidates: Array.isArray(raw?.candidates) ? raw.candidates : [],
  }
}
import { normalizeTagColors } from '../utils/tagColors'

export { resolveScopeIds } from './checker'
export { DUPLICATE_TAG } from './sites'
export { normalizeUrl, UNCATEGORIZED_ID }

const FLASH_DURATION_MS = 2500
let toastSeq = 0
/** 常用筛选存 localStorage：纯前端偏好，不参与 Rust JSON 持久化 */
export const SAVED_FILTERS_STORAGE_KEY = 'site-collector-saved-filters'
/** 启动读取只允许一份在途任务；重试必须等上一次结束后再开始。 */
let initPromise: Promise<void> | null = null

function isFilterStatus(v: unknown): v is FilterStatus {
  return v === 'restricted' || v === 'error' || v === 'all' || v === 'ok' || v === 'dead' || v === 'unknown' || v === 'suspect'
}
function isFilterTimeRange(v: unknown): v is FilterTimeRange {
  return v === 'all' || v === '7d' || v === '30d' || v === 'never'
}
/** 读取时兜底：旧版本/脏数据只保留合法维度，避免整个列表不可用。 */
function sanitizeFilters(input: unknown): CombinedFilters {
  const f = (input ?? {}) as Partial<CombinedFilters>
  return {
    categoryId: typeof f.categoryId === 'string' ? f.categoryId : null,
    tags: Array.isArray(f.tags) ? f.tags.filter((t): t is string => typeof t === 'string') : [],
    status: f.status === 'suspect' ? 'restricted' : isFilterStatus(f.status) ? f.status : 'all',
    timeRange: isFilterTimeRange(f.timeRange) ? f.timeRange : 'all',
  }
}
function sanitizeSavedFilters(raw: unknown): SavedFilter[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const f = item as Record<string, unknown>
    if (typeof f.name !== 'string' || !f.name.trim()) return []
    return [{
      id: typeof f.id === 'string' && f.id ? f.id : 'saved_' + Math.random().toString(36).slice(2),
      name: f.name,
      search: typeof f.search === 'string' ? f.search : '',
      filters: sanitizeFilters(f.filters),
    }]
  })
}

const VIEW_KINDS = new Set(['all', 'category', 'dead', 'tag', 'recycle', 'stars', 'recent', 'frequent', 'new', 'idle'])
/** 旧设置/已删除分类标签的兜底：只恢复仍然有效的浏览位置。 */
function sanitizeLastView(raw: View | undefined, data: AppData): View {
  if (!raw || typeof raw !== 'object' || !VIEW_KINDS.has(raw.kind)) return { kind: 'all' }
  if (raw.kind === 'category') {
    if (raw.id === UNCATEGORIZED_ID) return { kind: 'category', id: raw.id }
    if (raw.id && collectCategoryIds(data.categories, raw.id).includes(raw.id)) return { kind: 'category', id: raw.id }
    return { kind: 'all' }
  }
  if (raw.kind === 'tag') {
    return raw.id && (data.tags ?? []).includes(raw.id) ? { kind: 'tag', id: raw.id } : { kind: 'all' }
  }
  return { kind: raw.kind, id: raw.id }
}

export const useAppStore = defineStore('app', {
  state: initialState,
  getters: {
    /** 数据目录失联、无权限、损坏或多候选未决时禁止写入 */
    dataBlocked(state): boolean {
      return state.location.status !== 'ok'
    },
    /**
     * 组合筛选优先级（全部 AND）：
     * view 决定基础集合 → search 关键词 → selectedTag（仅在 filters.tags 为空时生效）→
     * filters（分类子树 / 标签 OR / 状态 / 时间）→ sort（主排序 + 名称/ID 稳定兜底）。
     * 标签只由 filters.tags 过滤一次：旧 tag 视图在恢复时已迁移为等价筛选，避免隐藏交集。
     */
    filteredSites(state): Site[] {
      let list = activityView(state.data.sites, state.view.kind)
      if (state.view.kind === 'dead') list = list.filter(s => s.status === 'dead')
      else if (state.view.kind === 'category' && state.view.id) {
        if (state.view.id === UNCATEGORIZED_ID) list = list.filter(s => !s.categoryId)
        else {
          const ids = new Set(collectCategoryIds(state.data.categories, state.view.id))
          list = list.filter(s => s.categoryId && ids.has(s.categoryId))
        }
      }
      const keywords = state.search.toLowerCase().trim().split(/\s+/).filter(Boolean)
      if (keywords.length) {
        const names = new Map(this.flatCategories.map(c => [c.id, c.name]))
        // 复制的网址可能多出根路径斜杠、默认端口或使用了国际化域名。
        const query = state.search.trim()
        const exact = keywords.length !== 1 ? ''
          : /^https?:\/\//i.test(query) ? urlKeys(query).exact
          : /^[^/?#]+\.[^/?#]+\/$/.test(query) ? urlKeys('https://' + query).exact : ''
        list = list.filter(s => matchesSearch(s, names.get(s.categoryId ?? '') ?? '未分类', keywords)
          || (exact && urlKeys(s.url).exact === exact))
      }
      // 标签唯一真源：filters.tags 非空时以多选为准；旧 selectedTag 仅在空时兜底
      const tagSet = state.filters.tags.length
        ? state.filters.tags
        : (state.selectedTag ? [state.selectedTag] : [])
      if (tagSet.length) list = list.filter(s => s.tags.some(t => tagSet.includes(t)))

      const f = state.filters
      if (f.categoryId) {
        if (f.categoryId === UNCATEGORIZED_ID) list = list.filter(s => !s.categoryId)
        else {
          const ids = new Set(collectCategoryIds(state.data.categories, f.categoryId))
          list = list.filter(s => s.categoryId && ids.has(s.categoryId))
        }
      }
      if (f.status === 'restricted' || f.status === 'suspect') {
        list = list.filter(s => s.status === 'restricted' || s.status === 'suspect')
      } else if (f.status !== 'all') list = list.filter(s => s.status === f.status)
      if (f.timeRange !== 'all') {
        if (f.timeRange === 'never') {
          list = list.filter(s => !s.lastCheck)
        } else {
          const days = f.timeRange === '7d' ? 7 : 30
          const cutoff = Date.now() - days * 86400_000
          list = list.filter(s => !!s.lastCheck && +new Date(s.lastCheck) >= cutoff)
        }
      }

      const sortKey = state.sortKey
      if (sortKey) {
        const names = new Map(this.flatCategories.map(c => [c.id,c.name]))
        const dir = state.sortDir === 'asc' ? 1 : -1
        list = [...list].sort((a, b) => {
          let primary: number
          if (sortKey === 'status') {
            const order: Record<string, number> = { unknown: 0, ok: 1, restricted: 2, suspect: 2, error: 3, dead: 4 }
            primary = order[a.status] - order[b.status]
          } else if (sortKey === 'category') {
            primary = (names.get(a.categoryId ?? '') ?? '')
              .localeCompare(names.get(b.categoryId ?? '') ?? '', 'zh')
          } else if (sortKey === 'lastCheck') {
            primary = (a.lastCheck ?? '').localeCompare(b.lastCheck ?? '')
          } else {
            primary = String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? ''), 'zh')
          }
          if (primary !== 0) return primary * dir
          // 次要排序固定为名称升序、再按 id：主排序同值时结果确定且方向无关
          const byName = a.name.localeCompare(b.name, 'zh')
          if (byName !== 0) return byName
          return a.id.localeCompare(b.id)
        })
      }
      if (!sortKey && state.view.kind === 'all' && state.settings.starFirst !== false) list.sort((a, b) => Number(!!b.starred) - Number(!!a.starred))
      return list
    },
    /** 非默认筛选维度数量，用于顶栏角标：分类、标签、状态、时间四组；多标签算一组。 */
    activeFilterCount(): number {
      const f = this.filters
      let n = 0
      // 分类视图等同于分类筛选；全部/星标/最近访问等主导航范围不计入
      if (f.categoryId !== null || (this.view.kind === 'category' && !!this.view.id)) n++
      if (f.tags.length) n++
      if (f.status !== 'all') n++
      if (f.timeRange !== 'all') n++
      return n
    },
    deadCount(state) { return state.data.sites.filter(s => s.status === 'dead').length },
    /** 有未保存修改：编辑后 revision 自增，成功写入后才同步 savedRevision */
    dirty(state): boolean { return state.revision !== state.savedRevision },
    uncategorizedCount(state) { return state.data.sites.filter(s => !s.categoryId).length },
    lastCheckTime(state) {
      const times = state.data.sites.map(s => s.lastCheck).filter(Boolean) as string[]
      return times.length ? new Date(Math.max(...times.map(t => +new Date(t)))).toLocaleString() : '—'
    },
    trashedSites(state): TrashedSite[] { return state.data.recycleBin },
    flatCategories(): { id: string; name: string; depth: number }[] {
      const out: { id: string; name: string; depth: number }[] = []
      const walk = (list: Category[], depth: number) => {
        for (const c of list) { out.push({ id: c.id, name: c.name, depth }); walk(c.children, depth + 1) }
      }
      walk(this.data.categories, 0)
      return out
    },
    categoryCounts(state): Record<string, number> {
      const counts: Record<string, number> = {}
      const parentOf = new Map<string, string | null>()
      const walk = (list: Category[], parentId: string | null) => {
        for (const c of list) { parentOf.set(c.id, parentId); walk(c.children, c.id) }
      }
      walk(state.data.categories, null)
      for (const s of state.data.sites) {
        if (!s.categoryId) continue
        let cur: string | null = s.categoryId
        while (cur) { counts[cur] = (counts[cur] ?? 0) + 1; cur = parentOf.get(cur) ?? null }
      }
      return counts
    },
    /** 管理页分类表：含后代的网站数、直接子级数、父级、深度与空分类。 */
    categoryStats(state): Record<string, CategoryStat> {
      const stats: Record<string, CategoryStat> = {}
      const parentOf = new Map<string, string | null>()
      const walk = (list: Category[], parentId: string | null, depth: number) => {
        for (const c of list) {
          parentOf.set(c.id, parentId)
          stats[c.id] = { siteCount: 0, directChildCount: c.children.length, parentId, depth, empty: true }
          walk(c.children, c.id, depth + 1)
        }
      }
      walk(state.data.categories, null, 0)
      for (const s of state.data.sites) {
        if (!s.categoryId) continue
        let cur: string | null = s.categoryId
        while (cur) {
          const stat = stats[cur]
          if (!stat) break
          stat.siteCount++
          cur = parentOf.get(cur) ?? null
        }
      }
      for (const stat of Object.values(stats)) stat.empty = stat.siteCount === 0
      return stats
    },
    /** 管理页标签表：只统计当前有效站点，回收站不参与。 */
    tagStats(state): TagStat[] {
      const siteCount = new Map<string, number>()
      const categories = new Map<string, Set<string>>()
      for (const s of state.data.sites) {
        for (const t of s.tags) {
          siteCount.set(t, (siteCount.get(t) ?? 0) + 1)
          if (s.categoryId) {
            let set = categories.get(t)
            if (!set) { set = new Set(); categories.set(t, set) }
            set.add(s.categoryId)
          }
        }
      }
      const colors = normalizeTagColors(state.data.tagColors)
      return (state.data.tags ?? []).map((name) => {
        const count = siteCount.get(name) ?? 0
        return {
          name,
          siteCount: count,
          categoryCount: categories.get(name)?.size ?? 0,
          used: count > 0,
          color: (colors[name] ?? 'default') as TagColorId,
        }
      }).sort((a, b) => b.siteCount - a.siteCount || a.name.localeCompare(b.name, 'zh'))
    },
    tagColors(state): Record<string, TagColorId> {
      return normalizeTagColors(state.data.tagColors)
    },
    emptyCategoryIds(): string[] {
      return Object.entries(this.categoryStats)
        .filter(([, stat]) => stat.empty)
        .map(([id]) => id)
    },
    duplicateGroups(state): DuplicateGroup[] {
      const ignored = new Set(state.data.ignoredDuplicateKeys ?? [])
      const signatureOf = (list: Site[]) => list.map(s => `${s.id}|${s.url}`).sort().join('||')
      const exact = new Map<string, Site[]>()
      for (const s of state.data.sites) {
        const keys = urlKeys(s.url)
        if (!keys.exact) continue
        const list = exact.get(keys.exact)
        if (list) list.push(s)
        else exact.set(keys.exact, [s])
      }
      const exactGroups: DuplicateGroup[] = [...exact.entries()]
        .filter(([, list]) => list.length > 1)
        .map(([key, list]) => {
          const signature = signatureOf(list)
          return { key, sites: list, class: 'exact' as const, signature, ignored: ignored.has(signature) }
        })
      const exactIds = new Set(exactGroups.flatMap(g => g.sites.map(s => s.id)))
      const suspect = new Map<string, Site[]>()
      for (const s of state.data.sites) {
        if (exactIds.has(s.id)) continue
        const keys = urlKeys(s.url)
        if (!keys.suspect) continue
        const list = suspect.get(keys.suspect)
        if (list) list.push(s)
        else suspect.set(keys.suspect, [s])
      }
      const suspectGroups: DuplicateGroup[] = [...suspect.entries()]
        .filter(([, list]) => list.length > 1)
        .map(([key, list]) => {
          const signature = signatureOf(list)
          return { key: 'suspect:' + key, sites: list, class: 'suspect' as const, signature, ignored: ignored.has(signature), reason: '协议、www、尾斜杠或跟踪参数不同' }
        })
      return [...exactGroups, ...suspectGroups]
        .sort((a, b) => b.sites.length - a.sites.length || a.key.localeCompare(b.key))
    },
    /** 当前生效外观（含未应用的预览），供 App 与 Naive 主题保持同步。 */
    appearanceSettings(state) {
      return state.appearancePreview ? { ...state.settings, ...state.appearancePreview } : state.settings
    },
  },
  actions: {
    ...sitesActions,
    ...settingsActions,
    ...recycleActions,
    ...tagsActions,
    ...categoriesActions,
    ...selectionActions,
    ...checkerActions,
    async init() {
      if (initPromise) return initPromise
      initPromise = this.runInit()
      try { await initPromise } finally { initPromise = null }
    },
    /** 重新检测数据目录；用于断线重连或目录恢复后解除停写。 */
    async refreshLocation(): Promise<void> {
      this.location = normalizeLocation(await api.getDataLocation())
    },
    /** 选择数据目录模式或具体文件夹；偏好保存在应用数据目录，不依赖目标库。 */
    async chooseDataDir(mode: DataMode, dir?: string | null): Promise<void> {
      this.location = normalizeLocation(await api.resolveDataDir(mode, dir))
      if (this.location.status === 'ok') await this.init()
    },
    /** 重新检测并重新读取数据；失败时保留错误态，不覆盖原库。 */
    async reconnectDataDir(): Promise<void> {
      try {
        this.location = normalizeLocation(await api.reconnectDataDir())
        if (this.location.status === 'ok' || this.location.status === 'unwritable') await this.init()
      } catch (e) {
        this.location = { ...this.location, status: 'missing', message: String(e) }
      }
    },
    /**
     * 启动读取：数据、设置、目录相互独立，并发发起，单项失败只影响自己。
     * 数据失败进入可恢复错误态并停写；设置失败保留首帧缓存的明暗/主题，
     * 不把默认外观覆盖到用户已经看到的界面上。
     */
    async runInit() {
      this.bootWarnings = []
      // 优先用原子快照：库内容与指纹来自同一次读取，避免分别读取的竞态
      let snapshot: import('../types').DataSnapshot | undefined
      const [dataResult, locationResult, settingsResult] = await Promise.allSettled([
        Reflect.has(api, 'readSnapshot') ? api.readSnapshot().then(result => {
          if (!result?.stamp || !result.data) throw new Error('读取收藏快照失败')
          snapshot = result
          return result.data
        }) : api.loadData(),
        api.getDataLocation(),
        api.getSettings(),
      ])
      if (dataResult.status === 'fulfilled') {
        if (dataResult.value) {
          this.data = dataResult.value
          this.libraryId++
          this.saveConflict = false
          this.lastCheckIds = []
          // 换库/重载后旧图标缓存可能指向已删除文件，丢弃并重新按需读取
          clearFaviconCache()
          this.data.ignoredDuplicateKeys = Array.isArray(this.data.ignoredDuplicateKeys)
            ? this.data.ignoredDuplicateKeys.filter((x): x is string => typeof x === 'string')
            : []
        }
        this.loadError = ''
        this.dataReady = true
        this.savedRevision = this.revision
        if (snapshot) {
          this.libraryStamp = snapshot.stamp
        } else if ('getDataStamp' in api) {
          this.libraryStamp = await api.getDataStamp().catch(() => null)
        }
      } else {
        // 保留内存中的旧快照和原文件，绝不把空库写回去。
        this.loadError = String(dataResult.reason)
        this.dataReady = false
      }
      if (locationResult.status === 'fulfilled') {
        this.location = normalizeLocation(locationResult.value)
      } else {
        this.bootWarnings.push('读取数据位置失败：' + locationResult.reason)
      }
      if (settingsResult.status === 'fulfilled') {
        const loaded = settingsResult.value
        this.settings = {
          ...this.settings,
          ...loaded,
          palette: normalizePaletteId(loaded?.palette ?? this.settings.palette),
        }
        this.settingsReady = true
        this.syncAppearanceCache()
        this.applyAppearance()
        if (this.dataReady && this.settings.restoreLastView !== false) {
          const restored = sanitizeLastView(loaded?.lastView, this.data)
          if (restored.kind === 'tag' && restored.id) {
            // 旧 tag 视图迁移为等价标签筛选；已有明确多选时以多选为准
            this.view = { kind: 'all' }
            if (!this.filters.tags.length) this.setTagFilter([restored.id])
          } else {
            this.view = restored
          }
        }
      } else {
        this.settingsReady = false
        this.bootWarnings.push('读取设置失败：' + settingsResult.reason)
      }
      this.loadSavedFilters()
      if (this.bootWarnings.length) this.flash(this.bootWarnings.join('；'), 8000)
    },
    async persist() {
      if (this.loadError) return
      const generation = this.libraryId
      const target = this.revision + 1
      this.revision = target
      await writeLatest(this)
      if (generation !== this.libraryId) return
      if (!this.saveError && this.revision === target) this.savedRevision = target
      if (this.pendingRefresh && !this.checking && !this.saving && !this.saveError && !this.dirty) {
        this.pendingRefresh = false
        await this.init()
      }
    },
    /**
     * 其他窗口改了库：写入中先排队，保存失败或本地有未保存修改时提示冲突，
     * 绝不静默用外部数据覆盖用户编辑。
     */
    async applyExternalChange() {
      if (this.migrating) return
      if (this.saving || this.checking) { this.pendingRefresh = true; return }
      if (this.saveError) {
        this.flash('其他窗口修改了数据，但当前保存失败，已保留本地修改', 8000, 'warning')
        return
      }
      if (this.dirty) {
        this.flash('其他窗口修改了数据，当前有未保存修改，请先保存或重新加载', 8000, 'warning')
        return
      }
      await this.init()
    },
    /**
     * 用备份返回的数据整体替换内存快照，并收敛所有引用旧数据的状态：
     * - 重算标签，Rust 已落盘，无需重写；
     * - 裁剪选择/锚点到仍存在的站点；
     * - 视图指向已删除的分类/标签时回退「全部」；
     * - 作废旧检测代次并复位检测状态，避免在途结果写回已消失的站点。
     */
    replaceDataFromBackup(restored: AppData, stamp?: import('../types').DataStamp | null) {
      this.data = restored
      this.data.ignoredDuplicateKeys = Array.isArray(restored.ignoredDuplicateKeys)
        ? restored.ignoredDuplicateKeys.filter((x): x is string => typeof x === 'string')
        : []
      // 新库代次 + 清空旧指纹：下一次保存会在写入锁内重新取当前文件指纹，
      // 不会拿旧库的指纹去校验新库，也不会被旧库的迟到回执覆盖。
      this.libraryId++
      this.pendingRefresh = false
      this.saveConflict = false
      this.lastCheckIds = []
      this.libraryStamp = stamp ?? null
      this.revision++
      // Rust 已落盘，替换后的内存快照即为已保存状态
      this.savedRevision = this.revision
      this.undo = null
      this.undoData = null
      this.loadError = ''
      this.dataReady = true
      this.saveError = ''
      this.resetFilters()
      this.search = ''
      const tags = new Set(restored.tags ?? [])
      restored.sites.forEach(s => s.tags.forEach(t => tags.add(t)))
      this.data.tags = [...tags]
      this.data.tagColors = normalizeTagColors(restored.tagColors)

      const liveIds = new Set(this.data.sites.map(s => s.id))
      this.selectedIds = this.selectedIds.filter(id => liveIds.has(id))
      if (this.activeId && !liveIds.has(this.activeId)) this.activeId = null
      if (this.lastSelectedId && !liveIds.has(this.lastSelectedId)) this.lastSelectedId = null

      if (this.view.kind === 'category') {
        const knownCategories = new Set([UNCATEGORIZED_ID, ...collectAllIds(this.data.categories)])
        if (!this.view.id || !knownCategories.has(this.view.id)) this.view = { kind: 'all' }
      } else if (this.view.kind === 'tag') {
        // 旧 tag 视图迁移为等价标签筛选；已有明确多选时以多选为准
        const tag = this.view.id
        this.view = { kind: 'all' }
        if (tag && this.data.tags.includes(tag) && !this.filters.tags.length) this.setTagFilter([tag])
      }

      // 数据快照整体换掉后，在检结果无处落地：自增代次让在途 worker 停止，
      // 立即复位 UI 状态；恢复期间用户可正常发起新检测（新代次不受影响）。
      if (this.checking) {
        this.cancelCheck()
        this.checkGeneration++
        this.pendingVerifications = 0
        this.checking = false
        this.cancelled = true
        this.progress = { done: 0, total: 0 }
      }
      this.cancelRequested = false
    },
    flash(msg: string, ms: number = FLASH_DURATION_MS, kind: 'success' | 'warning' | 'error' | 'info' = 'success', undo?: () => void, scope?: string) {
      const existing = this.toasts.find(t => t.message === msg && t.kind === kind)
      if (existing) {
        // 同类合并：累加次数并重置剩余时间，撤销范围以最新一次为准
        existing.count += 1
        existing.remaining = ms
        existing.duration = ms
        existing.paused = false
        if (undo) existing.undo = undo
        if (scope) existing.scope = scope
        return
      }
      if (this.toasts.length >= 3) this.toasts.shift()
      this.toasts.push({
        id: ++toastSeq,
        message: msg,
        kind,
        duration: ms,
        remaining: ms,
        count: 1,
        paused: false,
        undo,
        scope,
      })
      this.flashMsg = msg
      // 保留 flashMsg 作为旧界面/测试兼容字段，与队列同寿命
      setTimeout(() => { if (this.flashMsg === msg) this.flashMsg = '' }, ms)
    },
    dismissToast(id: number) {
      this.toasts = this.toasts.filter(t => t.id !== id)
    },
    pauseToast(id: number) {
      const toast = this.toasts.find(t => t.id === id)
      if (toast) toast.paused = true
    },
    resumeToast(id: number) {
      const toast = this.toasts.find(t => t.id === id)
      if (toast) toast.paused = false
    },
    tickToasts(deltaMs: number) {
      const expired: number[] = []
      for (const toast of this.toasts) {
        if (toast.paused) continue
        toast.remaining -= deltaMs
        if (toast.remaining <= 0) expired.push(toast.id)
      }
      if (expired.length) this.toasts = this.toasts.filter(t => !expired.includes(t.id))
    },
    async refreshTags() {
      // 独立标签允许零引用：只并集，不丢已有标签；显式删除/合并时才移除。
      const set = new Set(this.data.tags ?? [])
      this.data.sites.forEach(s => s.tags.forEach(t => set.add(t)))
      this.data.tags = [...set]
      await this.persist()
    },
    /** 重复链接为计算属性，重新扫描即触发一次重算并提示结果。 */
    rescanDuplicates() {
      this.revision++
      const groups = this.duplicateGroups.length
      this.flash(groups ? `已扫描到 ${groups} 组重复链接` : '未发现重复链接', 2000, groups ? 'warning' : 'success')
    },
    id_gen() {
      if (typeof globalThis.crypto?.randomUUID === 'function') return 'id_' + crypto.randomUUID()
      return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7)
    },

    validateSite(name: string, url: string, note?: string): string | null {
      if (!name.trim()) return '请填写名称'
      const u = url.trim()
      if (!u) return '请填写链接'
      if (!/^https?:\/\/.+/i.test(u) || !URL.canParse(u)) return '链接格式应为 http(s)://...'
      if (note && note.length > 200) return '备注不能超过 200 字'
      return null
    },

    /** 标签多选（OR）；同步 selectedTag 兼容别名，供 checkByScope 的 tag 回退使用。 */
    setTagFilter(tags: string[]) {
      const clean = [...new Set(tags)]
      this.filters.tags = clean
      this.selectedTag = clean[0] ?? null
      this.pruneSelectionToVisible()
    },
    /** 侧栏与站点行标签：单选快捷筛选，不改分类、关键词、状态、时间、排序与主视图。 */
    quickTag(tag: string) {
      const cur = this.filters.tags
      this.setTagFilter(cur.length === 1 && cur[0] === tag ? [] : [tag])
    },
    /** 标签改名/删除/合并后同步当前标签筛选，避免残留失效引用。 */
    syncTagFilter(map: (tag: string) => string | null) {
      const next = [...new Set(this.filters.tags.map(map).filter((t): t is string => !!t))]
      const same = next.length === this.filters.tags.length && next.every((t, i) => t === this.filters.tags[i])
      if (!same) this.setTagFilter(next)
    },
    /** 过滤后已隐藏的站点不能留在批量删除/检测选择里。 */
    pruneSelectionToVisible() {
      const visible = new Set(this.filteredSites.map(s => s.id))
      this.selectedIds = this.selectedIds.filter(id => visible.has(id))
      if (this.activeId && !visible.has(this.activeId)) this.activeId = null
      if (this.lastSelectedId && !visible.has(this.lastSelectedId)) this.lastSelectedId = null
    },
    resetFilters() {
      this.filters = cloneFilters(DEFAULT_FILTERS)
      this.selectedTag = null
    },
    /** 切换主视图（命令面板用）：只改 view，不动关键词/筛选/排序。 */
    setView(view: View) {
      this.view = view
      this.pruneSelectionToVisible()
    },
    /** 侧栏折叠/展开；折叠不改动宽度偏好，展开后恢复先前宽度。 */
    toggleSidebarFold(force?: boolean) {
      const next = force ?? !this.sidebarFolded
      this.sidebarFolded = next
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SIDEBAR_FOLDED_STORAGE_KEY, next ? '1' : '0')
        }
      } catch { /* 仅当前会话 */ }
    },

    loadSavedFilters() {
      try {
        const raw = localStorage.getItem(SAVED_FILTERS_STORAGE_KEY)
        this.savedFilters = raw ? sanitizeSavedFilters(JSON.parse(raw)) : []
      } catch {
        this.savedFilters = []
      }
    },
    persistSavedFilters() {
      try { localStorage.setItem(SAVED_FILTERS_STORAGE_KEY, JSON.stringify(this.savedFilters)) } catch { /* ignore */ }
    },
    /** 保存当前组合筛选；同名覆盖。返回是否成功。 */
    saveFilter(name: string): boolean {
      const trimmed = name.trim()
      if (!trimmed) return false
      // 分类视图等同于分类筛选：保存时写入生效分类，重新应用后才能恢复同样结果
      const effectiveCategory = this.filters.categoryId
        ?? (this.view.kind === 'category' ? this.view.id ?? null : null)
      const filters = cloneFilters(this.filters)
      filters.categoryId = effectiveCategory
      const entry: SavedFilter = { id: this.id_gen(), name: trimmed, search: this.search, filters }
      const idx = this.savedFilters.findIndex(f => f.name === trimmed)
      if (idx >= 0) this.savedFilters[idx] = entry
      else this.savedFilters.push(entry)
      this.persistSavedFilters()
      return true
    },
    /**
     * 应用已保存筛选。旧数据里可能残留已被删除的分类/标签，应用时直接剔除失效引用，
     * 否则该维度会永久过滤掉全部结果（仅在有站点数据时清理，避免启动早期误清）。
     */
    applySavedFilter(id: string) {
      const found = this.savedFilters.find(f => f.id === id)
      if (!found) return
      const filters = cloneFilters(found.filters)
      if (this.data.sites.length) {
        const knownCategories = new Set(collectAllIds(this.data.categories))
        if (filters.categoryId && filters.categoryId !== UNCATEGORIZED_ID && !knownCategories.has(filters.categoryId)) {
          filters.categoryId = null
        }
        const knownTags = new Set(this.data.tags)
        filters.tags = filters.tags.filter(t => knownTags.has(t))
      }
      this.search = found.search ?? ''
      this.filters = filters
      this.selectedTag = filters.tags[0] ?? null
      this.pruneSelectionToVisible()
    },
    deleteSavedFilter(id: string) {
      this.savedFilters = this.savedFilters.filter(f => f.id !== id)
      this.persistSavedFilters()
    },

    toggleSort(key: 'name' | 'url' | 'status' | 'category' | 'note' | 'lastCheck') {
      if (this.sortKey !== key) { this.sortKey = key; this.sortDir = 'asc' }
      else if (this.sortDir === 'asc') this.sortDir = 'desc'
      else { this.sortKey = null; this.sortDir = 'asc' }
    },
    resetSort() {
      this.sortKey = null
      this.sortDir = 'asc'
    },
    rememberView(): Promise<void> {
      const current = this.view
      const saved = this.settings.lastView
      if (saved?.kind === current.kind && (saved?.id ?? null) === (current.id ?? null)) return Promise.resolve()
      return this.updateSettings({ lastView: { ...current } })
    },


  },
})
