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
export type SiteStatus = 'ok' | 'dead' | 'unknown' | 'restricted' | 'error' | 'suspect'
export interface CheckEvidence {
  verdict?: 'live' | 'gone' | 'outage' | 'incomplete'
  confirmedAt?: string | null
  redirectEntry?: string | null
  trustedEntry?: string | null
  pageReason?: string
  homepageKind?: string
  homepageBrowserKind?: string
  homepageBrowserStatus?: number | null
  homepageBrowserReason?: string
  homepageEngine?: string
  browserEngine?: string
  attempts?: number
  homepageAttempts?: number
  kind: string
  challengeProvider?: string | null
  reachable: boolean | null
  pageStatus?: number | null
  browserKind?: string | null
  browserMs?: number | null
  browserRedirected?: boolean | null
  homepageStatus?: number | null
  browserStatus?: number | null
  browserReason?: string | null
  redirected?: boolean
  firstFailureAt?: string | null
  lastFailureAt?: string | null
}
export interface CheckHistoryEntry {
  at: string
  status: SiteStatus
  reason?: string | null
  httpStatus?: number | null
  responseMs?: number | null
}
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
  status: SiteStatus; lastCheck: string | null
  note: string
  /** 本地缓存的 favicon 绝对路径；未抓取时为 null/undefined */
  faviconPath?: string | null
  /** 兼容旧库。新检测用本次复核证据判定，不依赖历史次数。 */
  consecutiveFailures?: number
  checkEvidence?: CheckEvidence | null
  /** 最近 5 轮检测详情，新的在前。 */
  checkHistory?: CheckHistoryEntry[]
  /** 忽略自动/全部检测；主动单条复检不受影响。 */
  checkIgnored?: boolean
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
  /** 启动时恢复上次浏览位置（默认开） */
  restoreLastView?: boolean
  /** 上次浏览位置；旧设置缺失时回到全部网站。 */
  lastView?: View
  /** 列表显示偏好；旧设置缺失时使用默认值。 */
  showSiteIcons?: boolean
  simplifyUrl?: boolean
  showStarColumn?: boolean
  starFirst?: boolean
  showCategoryCounts?: boolean
  hideZeroCounts?: boolean
  /** 收藏与行为偏好；旧设置缺失时使用默认值。 */
  autoTitle?: boolean
  clipboardPrompt?: boolean
  inheritCategory?: boolean
  duplicateWarning?: boolean
  recentSearch?: boolean
  singleDeleteUndo?: boolean
  batchConfirm?: boolean
  /** 每站保留的最近检测轮数（默认 5）。 */
  checkHistoryLimit?: number
  /** 全局快速收藏快捷键；桌面功能启用后生效。 */
  quickAddEnabled?: boolean
  quickAddShortcut?: string
  /** 关闭主窗行为；尚无托盘时只提供退出或每次询问。 */
  closeAction?: 'exit' | 'ask' | 'minimize'
  /** 开机启动、启动隐藏、托盘常驻；默认关闭。 */
  autoStart?: boolean
  startHidden?: boolean
  trayEnabled?: boolean
  backupLimit?: number
  /** 自动备份频率：daily / weekly / monthly，默认每日 */
  backupFrequency?: 'daily' | 'weekly' | 'monthly'
  /** 界面动效：跟随系统 / 轻量 / 关闭 */
  motion?: 'system' | 'light' | 'off'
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
export type FilterStatus = 'all' | SiteStatus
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
  /** 已忽略的重复组签名；成员或原 URL 变化后签名变化，组会重新出现。 */
  ignoredDuplicateKeys?: string[]
}
export type View = { kind: 'all' | 'category' | 'dead' | 'tag' | 'recycle' | 'stars' | 'recent' | 'frequent' | 'new' | 'idle'; id?: string }
export interface CheckResult {
  engine?: string
  retryAfter?: string
  status: SiteStatus
  challengeProvider?: string | null
  usedUrl: string
  reason?: string
  responseMs?: number
  httpStatus?: number | null
  kind?: string
  redirected?: boolean
}
/** 批量检测单项结果：请求 URL + 最终状态 + 实际生效 URL */
export interface SiteCheckResult { url: string; status: 'ok' | 'dead'; usedUrl: string }
/** 本地备份条目；createdAt 为 Unix 毫秒（UTC），前端按本地时区展示 */
export interface BackupInfo {
  path: string
  fileName: string
  size: number
  createdAt: number
  kind: 'auto' | 'manual' | 'snapshot' | 'unknown'
  locked: boolean
  siteCount: number
  source: string
  note: string
}
export interface DuplicateGroup {
  key: string
  sites: Site[]
  class: 'exact' | 'suspect'
  signature: string
  ignored: boolean
  reason?: string
}
export interface DuplicateMergePreview {
  keeper: Site
  merged: Site
  recycleCount: number
  skipped: string[]
}
export interface ImportSummary { added: number; merged: number; duplicates: number }
/** 数据文件指纹：路径 + 修改时间 + 大小，用于拒绝过期写入。 */
export interface DataStamp { fingerprint?: string; source?: { path: string; fingerprint: string }; path: string; mtimeMs: number; size: number }
export type ActionRequest =
  | { type: 'add-site'; name: string; url: string; categoryId: string | null; tags: string[]; note: string; starred: boolean; faviconPath: string | null }
  | { type: 'update-site'; id: string; name?: string; url?: string; categoryId?: string; tags?: string[]; note?: string; starred?: boolean; faviconPath?: string }
  | { type: 'delete-sites'; ids: string[] }
  | { type: 'set-starred'; ids: string[]; starred: boolean }
  | { type: 'add-tags'; ids: string[]; tags: string[] }
/** 状态栏提示队列：最多三条，同类合并，悬停暂停。 */
export interface Toast {
  id: number
  message: string
  kind: 'success' | 'warning' | 'error' | 'info'
  duration: number
  remaining: number
  count: number
  paused: boolean
  undo?: () => void
  scope?: string
}
export interface ActionResult { ok: boolean; reason?: string; data?: AppData; stamp?: DataStamp }
/** 原子读取：库内容与修订指纹来自同一次读取 */
export interface DataSnapshot { data: AppData; stamp: DataStamp }
/** 数据目录模式：标准=系统用户目录，便携=软件旁 data/，自定义=独立文件夹 */
export type DataMode = 'standard' | 'portable' | 'custom'
/** 非 ok 时后端停止写入，前端展示恢复操作 */
export type DataStatus = 'ok' | 'ambiguous' | 'missing' | 'unwritable' | 'corrupt'
export interface DataCandidate {
  path: string
  mode: DataMode
  hasLibrary: boolean
  siteCount: number
  modifiedMs: number
}
export interface DataLocation {
  dir: string
  isFallback: boolean
  mode: DataMode
  status: DataStatus
  message: string
  ambiguous: boolean
  candidates: DataCandidate[]
}
/** 数据占用：活动库、独立备份目录与合计 */
export interface DataUsage {
  dataBytes: number
  backupBytes: number
  totalBytes: number
  dataFiles: number
  backupFiles: number
  backupDir: string
  backupIsCustom: boolean
}
/** 迁移预检：只读计划，不包含执行 */
export interface MigrationItem {
  key: 'library' | 'settings' | 'icons' | 'backups' | string
  label: string
  sourcePresent: boolean
  targetPresent: boolean
  bytes: number
}
export interface TargetSummary {
  siteCount: number
  categoryCount: number
  tagCount: number
  backupCount: number
  modifiedMs: number
  readable: boolean
}
export interface MigrationPlan {
  sourceDir: string
  targetDir: string
  sourceBytes: number
  targetBytes: number
  freeBytes: number | null
  items: MigrationItem[]
  targetSummary: TargetSummary | null
  blocking: string[]
  warnings: string[]
  status: 'blocked' | 'needs-choice' | 'ready'
}
export interface MigrationReport {
  sourceDir: string
  targetDir: string
  mode: 'merge' | 'use-target'
  movedItems: string[]
  skipped?: string[]
  siteCount: number
  categoryCount: number
  tagCount: number
  backupCount: number
  keptSource: boolean
}
export interface MigrationPackagePreview {
  appVersion: string
  dataVersion: number
  siteCount: number
  categoryCount: number
  tagCount: number
  backupCount: number
  includesIcons: boolean
  includesBackups: boolean
  tempDir: string
  warnings: string[]
}
export interface RestoreCounts {
  sites: number
  categories: number
  tags: number
  starred: number
  recycle: number
}
export interface RestoreDiff {
  change: 'added' | 'missing' | 'modified' | 'duplicate' | 'category-missing'
  kind: string
  id: string
  name: string
  url: string
}
export interface RestorePreview {
  current: RestoreCounts
  backup: RestoreCounts
  added: RestoreDiff[]
  missing: RestoreDiff[]
  modified: RestoreDiff[]
  duplicates: RestoreDiff[]
  categoryMissing: RestoreDiff[]
}
export interface IntegrityIssue {
  code: string
  title: string
  detail: string
  count: number
  fixable: boolean
}
export interface IntegrityReport {
  issues: IntegrityIssue[]
  ok: boolean
  siteCount: number
  backupCount: number
}
export interface RepairReport {
  applied: string[]
  remaining: string[]
  changed: number
  snapshot: boolean
}
export interface BrowserSettings {
  enabled: boolean
  port: number
  running: boolean
  key: string
  error: string | null
  locked: boolean
}
