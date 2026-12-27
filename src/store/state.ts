import type { AppData, View, Settings, CombinedFilters, SavedFilter, Site, DuplicateGroup, DataLocation } from '../types'

export const DEFAULT_FILTERS: CombinedFilters = { categoryId: null, tags: [], status: 'all', timeRange: 'all' }

export function cloneFilters(f: CombinedFilters): CombinedFilters {
  return { categoryId: f.categoryId, tags: [...f.tags], status: f.status, timeRange: f.timeRange }
}

export const SIDEBAR_FOLDED_STORAGE_KEY = 'site-collector-sidebar-folded'
function readSidebarFolded(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SIDEBAR_FOLDED_STORAGE_KEY) === '1'
  } catch { return false }
}

export const initialState = () => ({
  data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] } as AppData,
  view: { kind: 'all' } as View,
  search: '',
  /** 侧栏折叠为 48px 图标栏；展开时恢复先前宽度。 */
  sidebarFolded: readSidebarFolded(),
  loadError: '',
  /** 数据是否成功读取；失败时保持 false，persist 继续停写。 */
  dataReady: false,
  /** 设置是否成功读取；失败时保留首帧缓存的明暗与主题。 */
  settingsReady: false,
  /** 启动期间设置/目录读取的隔离警告，不进入致命错误态。 */
  bootWarnings: [] as string[],
  saveError: '',
  saveConflict: false,
  saving: false,
  revision: 0,
  undo: null as null | { kind: 'delete'; ids: string[] } | { kind: 'move'; items: [string, string | null][] } | { kind: 'merge'; sites: Site[]; after: string } | { kind: 'tag'; items: [string, string[]][] } | { kind: 'star'; items: [string, boolean][] },
  /** 撤销栈对应的库对象；切换数据目录/恢复备份后失效，避免跨库撤销。 */
  undoData: null as AppData | null,
  summary: '',
  checkingConnection: false,
  // 旧版单标签快捷筛选，保留用于 checkByScope 的 tag 回退与兼容；filters.tags 非空时以多选为准
  selectedTag: null as string | null,
  filters: cloneFilters(DEFAULT_FILTERS) as CombinedFilters,
  savedFilters: [] as SavedFilter[],
  selectedIds: [] as string[],
  activeId: null as string | null,
  lastSelectedId: null as string | null,
  checking: false,
  paused: false,
  cancelled: false,
  cancelRequested: false,
  /** 检测代次：恢复备份等整体替换数据的操作自增，使在途检测队列失效。 */
  checkGeneration: 0,
  pendingVerifications: 0,
  lastCheckIds: [] as string[],
  progress: { done: 0, total: 0 },
  connectivityError: false,
  flashMsg: '',
  location: { dir: '', isFallback: false, mode: 'standard', status: 'ok', message: '', ambiguous: false, candidates: [] } as DataLocation,
  /** 外观预览（主题/显示模式）：不写入设置文件，关闭或取消时清除。 */
  appearancePreview: null as null | { theme?: Settings['theme']; palette?: string },
  /** 缩放拖动预览值：不写入设置，释放滑条后才保存。 */
  zoomPreview: null as number | null,
  /** 最近的系统深色偏好；null 表示尚未开始监听，可按 matchMedia 即时读取。 */
  systemDark: null as boolean | null,
  /** 系统主题监听的引用计数，App 与设置弹窗共享同一监听。 */
  systemThemeRefs: 0,
  settings: {
    theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
    autoCheckUpdate: true, autoFetchFavicon: true, restoreLastView: true, lastView: { kind: 'all' },
    showSiteIcons: true, simplifyUrl: true, showStarColumn: true, starFirst: true,
    showCategoryCounts: true, hideZeroCounts: true,
    autoTitle: true, clipboardPrompt: true, inheritCategory: true, duplicateWarning: true,
    recentSearch: true, singleDeleteUndo: true, batchConfirm: true, checkHistoryLimit: 5,
    quickAddEnabled: false, quickAddShortcut: 'Ctrl+Alt+N', closeAction: 'exit',
    autoStart: false, startHidden: false, trayEnabled: false,
    backupLimit: 30, backupFrequency: 'daily', motion: 'system',
    autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
  } as Settings,
  /** 迁移执行中：暂停检测调度与新写入。 */
  migrating: false,
  /** 底部提示队列；最多三条，同类合并。 */
  toasts: [] as import('../types').Toast[],
  /** 数据文件指纹；写入前校验，拒绝其他窗口/切库后的过期保存。 */
  libraryStamp: null as import('../types').DataStamp | null,
  /** 库代次：每次整体替换数据自增，用于拒绝旧库的迟到写入回执。 */
  libraryId: 0,
  /** 已成功写入的修订；与 revision 不同表示有未保存修改。 */
  savedRevision: 0,
  /** 写入期间收到外部变更，写完后补一次刷新。 */
  pendingRefresh: false,
  sortKey: null as 'name' | 'url' | 'status' | 'category' | 'note' | 'lastCheck' | null,
  sortDir: 'asc' as 'asc' | 'desc',
})

// Shared dependencies of action groups. Pinia supplies this context at runtime.
interface Shared {
  flash(msg: string, ms?: number, kind?: 'success' | 'warning' | 'error' | 'info', undo?: () => void, scope?: string): void
  dismissToast(id: number): void
  pauseToast(id: number): void
  resumeToast(id: number): void
  tickToasts(deltaMs: number): void
  persist(): Promise<void>
  applyExternalChange(): Promise<void>
  refreshTags(): Promise<void>
  deleteSites(ids: string[]): void
  clearSelection(): void
  setTagFilter(tags: string[]): void
  quickTag(tag: string): void
  syncTagFilter(map: (tag: string) => string | null): void
  addTagsToSites(ids: string[], tags: string[]): void
  removeTagsFromSites(ids: string[], tags: string[]): void
  id_gen(): string
  filteredSites: Site[]
  flatCategories: { id:string; name:string; depth:number }[]
  duplicateGroups: DuplicateGroup[]
  tagColors: Record<string, import('../types').TagColorId>
  categoryStats: Record<string, import('../types').CategoryStat>
  tagStats: import('../types').TagStat[]
}
export function actionsFor<T extends object>(methods: T & ThisType<ReturnType<typeof initialState> & Shared & T>): T {
  return methods
}
