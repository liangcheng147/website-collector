export interface Category { id: string; name: string; children: Category[] }
export type TagColorId = 'default' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'gray'
export interface CategoryStat {
  siteCount: number
  directChildCount: number
  parentId: string | null
  depth: number
  empty: boolean
}
export interface CategoryBulkResult {
  added: string[]
  skipped: { name: string; reason: 'empty' | 'duplicate-sibling' | 'duplicate-batch' | 'invalid-parent' | 'depth' }[]
}
export interface CategoryActionResult {
  ok: boolean
  error?: string
  id?: string
  conflicts?: string[]
}
export interface TagBulkResult { added: string[]; skipped: string[] }
export interface TagStat {
  name: string
  siteCount: number
  categoryCount: number
  used: boolean
  color: TagColorId
}
export interface TagScopePreview { affected: number; modified: number }
export interface Site {
  id: string; name: string; url: string
  categoryId: string | null; tags: string[]
  starred?: boolean
  createdAt?: string | null
  updatedAt?: string | null
  lastVisit?: string | null
  visits?: number
  failures?: number
  checkReason?: string | null
  responseMs?: number | null
  status: 'ok' | 'dead' | 'unknown' | 'restricted' | 'error'; lastCheck: string | null
  note: string
  /** 本地缓存的 favicon 绝对路径；未抓取时为 null/undefined */
  faviconPath?: string | null
}
/** 检查范围：全部 / 当前分类 / 当前标签 / 所选 / 长期未检测 */
export type CheckScope = 'all' | 'category' | 'tag' | 'selected' | 'stale'
export interface Settings {
  theme: 'system' | 'light' | 'dark'
  palette: string
  zoom: number
  sidebarCollapsed: string[]
  collapsedCategories: string[]
  autoCheckUpdate: boolean
  /** 添加/编辑站点时自动抓取 favicon（默认开） */
  autoFetchFavicon: boolean
  backupLimit?: number
  recordVisits?: boolean
  staleOnly?: boolean
  autoCheck: boolean
  /** 自动检查间隔（分钟），0 表示不调度 */
  checkInterval: number
  /** 默认检查范围 */
  checkScope: CheckScope
  /** 失败后的额外重试次数（默认 1） */
  retryCount: number
  /** 并发检测上限（默认 3） */
  concurrency: number
}
/** 组合筛选状态：分类（null=全部）/标签（多选，OR）/状态/时间 */
export type FilterStatus = 'all' | Site['status']
export type FilterTimeRange = 'all' | '7d' | '30d' | 'never'
export interface CombinedFilters {
  categoryId: string | null
  tags: string[]
  status: FilterStatus
  timeRange: FilterTimeRange
}
/** 保存的常用筛选（含关键词与组合筛选） */
export interface SavedFilter { id: string; name: string; search?: string; filters: CombinedFilters }
export interface TrashedSite { site: Site; deletedAt: string }
export interface AppData {
  version: number; categories: Category[]
  sites: Site[]; recycleBin: TrashedSite[]; tags: string[]
  /** 标签颜色映射；旧库缺失时为空，未设置的标签使用主题默认色。 */
  tagColors?: Record<string, TagColorId>
}
export type View = { kind: 'all' | 'category' | 'dead' | 'tag' | 'recycle' | 'stars' | 'recent' | 'frequent' | 'new' | 'idle'; id?: string }
export interface CheckResult { status: Exclude<Site['status'], 'unknown'>; usedUrl: string; reason?: string; responseMs?: number }
/** 批量检测单项结果：请求 URL + 最终状态 + 实际生效 URL */
export interface SiteCheckResult { url: string; status: 'ok' | 'dead'; usedUrl: string }
/** 本地备份条目；createdAt 为 Unix 毫秒（UTC），前端按本地时区展示 */
export interface BackupInfo { path: string; fileName: string; size: number; createdAt: number }
export interface DuplicateGroup { key: string; sites: Site[] }
export interface ImportSummary { added: number; merged: number; duplicates: number }
