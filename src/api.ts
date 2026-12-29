import { invoke } from '@tauri-apps/api/core'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import type { BrowserSettings, AppData, BackupInfo, CheckResult, Settings, Site, SiteCheckResult, DataStamp, ActionRequest, ActionResult, DataLocation, DataMode, DataUsage, MigrationPlan, MigrationReport, MigrationPackagePreview, RestorePreview, IntegrityReport, RepairReport, DataSnapshot } from './types'

export const loadData = () => invoke<AppData>('load_data')
export const readSnapshot = () => invoke<DataSnapshot>('read_snapshot')
export const saveData = (data: AppData, expected?: DataStamp, importing = false) =>
  invoke<ActionResult>('save_data', expected ? { data, expected, importing } : { data, importing })
export const getDataStamp = (sourcePath?: string) => invoke<DataStamp>('get_data_stamp', { sourcePath })
export const saveDataChecked = (data: AppData, expected: DataStamp) => invoke<ActionResult>('save_data_checked', { data, expected })
export const submitAction = (expected: DataStamp, action: ActionRequest) => invoke<ActionResult>('submit_action', { expected, action })
export interface ImportPreview { data: AppData; added: number; conflicts: number; duplicates: number; invalid: number; source: string; targetVersion: number; rows: ImportRow[] }
export interface ImportRow { id: string; source: string; sourceLine: number | null; name: string; url: string; category: string; tags: string[]; note: string; starred: boolean; valid: boolean; duplicate: boolean; conflict: boolean; error: string | null }
export interface CsvRow { id: string; sourceLine: number; name: string; url: string; category: string; tags: string[]; note: string; starred: boolean; valid: boolean; duplicate: boolean; duplicateKind: 'file' | 'library' | null; error: string | null }
export interface CsvPreview { rows: CsvRow[]; headers: string[]; source: string; targetVersion: number }
export const previewImport = (path: string, format: string, overwrite: boolean) =>
  invoke<ImportPreview>('preview_import', { path, format, overwrite })
export const previewCsvImport = (path: string) => invoke<CsvPreview>('preview_csv_import', { path })
export const exportCsvToFile = (path: string, sites: Site[], includeVisits: boolean, includeCheck: boolean) =>
  invoke<void>('export_csv_to_file', { path, sites, includeVisits, includeCheck })
export const exportJsonDataToFile = (path: string, data: AppData) => invoke<void>('export_json_data_to_file', { path, data })
export const exportHtmlDataToFile = (path: string, data: AppData) => invoke<void>('export_html_data_to_file', { path, data })
export const exportSelected = (path: string, sites: Site[]) => invoke<void>('export_selected', { path, sites })
/** 保留旧入口（含内置一次重试），非交互主流程；新代码请用 checkSiteOnce。 */
export const checkSite = (url: string) => invoke<CheckResult>('check_site_cmd', { url })
export const checkSiteOnce = (url: string, retry = false) => invoke<CheckResult>('check_site_once_cmd', { url, retry })
export const checkSites = (urls: string[], retryCount: number, concurrency: number) =>
  invoke<SiteCheckResult[]>('check_sites_cmd', { urls, retryCount, concurrency })
let nextReview = Date.now()
let activeReview: number | undefined
export async function verifySiteWebview(url: string) {
  const id = ++nextReview
  activeReview = id
  try { return await invoke<CheckResult>('verify_site_webview_cmd', { url, id }) }
  finally { if (activeReview === id) activeReview = undefined }
}
export async function cancelSiteVerification() {
  if (activeReview !== undefined) await invoke<void>('cancel_site_verification_cmd', { id: activeReview })
}
export const checkConnectivity = () => invoke<boolean>('check_connectivity_cmd')
export const fetchSiteTitle = (url: string) => invoke<string>('fetch_site_title_cmd', { url })
export const fetchFavicon = (url: string) => invoke<{ faviconPath: string } | null>('fetch_favicon_cmd', { url })
export const readFavicon = (path: string) => invoke<string | null>('read_favicon_cmd', { path })
export const getDataDir = () => invoke<string>('get_data_dir')
export const getDataFilePath = () => invoke<string>('get_data_file_path')
export const getDataLocation = () => invoke<DataLocation>('get_data_location')
export const reconnectDataDir = () => invoke<DataLocation>('reconnect_data_dir')
/** 保存数据目录模式偏好（standard/portable/custom），可在读库前定位 */
export const resolveDataDir = (mode: DataMode, dir?: string | null) =>
  invoke<DataLocation>('resolve_data_dir', { mode, dir: dir ?? null })
export const openDataDir = () => invoke<void>('open_data_dir')
/** 显式切换数据目录；写入应用数据目录下的指针文件，下次启动继续生效。 */
export const setDataDir = (path: string) => invoke<DataLocation>('set_data_dir', { path })
export const clearDataDir = () => invoke<DataLocation>('clear_data_dir')
/** 启动流程：前端脚本开始执行 / 首帧就绪后请求显示主窗口。 */
export const markBootStarted = () => invoke<void>('mark_boot_started')
export const showMainWindow = () => invoke<void>('show_main_window')
export const focusMainWindow = () => invoke<void>('focus_main_window_cmd')
export const restoreWindowState = () => invoke<void>('restore_window_state')
export const refreshTrayMenu = () => invoke<void>('refresh_tray_menu')
export const isTrayAvailable = () => invoke<boolean>('is_tray_available')
export const browserSettings = () => invoke<BrowserSettings>('browser_settings')
export const configureBrowser = (enabled: boolean, port: number, rotate = false) =>
  invoke<BrowserSettings>('configure_browser', { enabled, port, rotate })
export const hideMainWindow = () => invoke<void>('hide_main_window')
export const setAutostart = (enabled: boolean) => invoke<void>('set_autostart', { enabled })
export const isAutostartEnabled = () => invoke<boolean>('is_autostart_enabled')
export const openQuickAdd = (clipboard = false) => invoke<void>('open_quick_add', { clipboard })
export const closeQuickAdd = () => invoke<void>('close_quick_add')
export const setGlobalShortcut = (enabled: boolean, shortcut: string) => invoke<{ ok: boolean; error?: string }>('set_global_shortcut', { enabled, shortcut })
export const isGlobalShortcutRegistered = () => invoke<boolean>('is_global_shortcut_registered')
export const exitApp = () => invoke<void>('exit_app')
export const minimizeWindow = () => invoke<void>('minimize_window')
export const toggleMaximizeWindow = () => invoke<void>('toggle_maximize_window')
export const closeWindow = () => invoke<void>('close_window')
export const isMaximized = () => invoke<boolean>('is_maximized')
export const exportMdToFile = (path: string) => invoke<void>('export_md_to_file', { path })
export const exportJsonToFile = (path: string) => invoke<void>('export_json_to_file', { path })
export const importMdFromFile = (path: string, mode: string, expected: DataStamp) => invoke<AppData>('import_md_from_file', { path, mode, expected })
export const importJsonFromFile = (path: string, expected: DataStamp) => invoke<DataSnapshot>('import_json_from_file', { path, expected })
export const importBookmarksHtml = (html: string, expected: DataStamp) => invoke<AppData>('import_bookmarks_html', { html, expected })
export const exportBookmarksHtmlToFile = (path: string) => invoke<void>('export_bookmarks_html_to_file', { path })
export const listBackups = () => invoke<BackupInfo[]>('list_backups')
export const createBackup = () => invoke<BackupInfo>('create_backup')
export const restoreBackup = (path: string, expected: DataStamp) => invoke<DataSnapshot>('restore_backup', { path, expected })
export const setBackupLock = (path: string, locked: boolean) =>
  invoke<BackupInfo>('set_backup_lock', { path, locked })
export const deleteBackup = (path: string) => invoke<void>('delete_backup', { path })
export const previewBackup = (path: string) => invoke<{ siteCount: number; categoryCount: number; tagCount: number; recycleCount: number }>('preview_backup', { path })
export const exportBackup = (path: string, target: string) => invoke<void>('export_backup', { path, target })
export const setBackupNote = (path: string, note: string) => invoke<BackupInfo>('set_backup_note', { path, note })
export const revealBackup = (path: string) => invoke<void>('reveal_backup', { path })
export const previewRestore = (path: string) => invoke<RestorePreview>('preview_restore', { path })
export const restoreMissingFromBackup = (path: string, expected: DataStamp) => invoke<DataSnapshot>('restore_missing_from_backup', { path, expected })
export const clearCheckHistory = () => invoke<number>('clear_check_history')
export const inspectIntegrity = () => invoke<IntegrityReport>('inspect_integrity')
export const repairIntegrity = (selected: string[]) => invoke<RepairReport>('repair_integrity', { selected })
export const cleanOrphanIcons = () => invoke<number>('clean_orphan_icons')
export const getDataUsage = () => invoke<DataUsage>('get_data_usage')
export const previewMigration = (target: string) => invoke<MigrationPlan>('preview_migration', { target })
export const executeMigration = (target: string, mode: 'merge' | 'use-target') =>
  invoke<MigrationReport>('execute_migration', { target, mode })
export const exportMigrationPackage = (target: string, includeIcons: boolean, includeBackups: boolean) =>
  invoke<MigrationReport>('export_migration_package', { target, includeIcons, includeBackups })
export const inspectMigrationPackage = (path: string) =>
  invoke<MigrationPackagePreview>('inspect_migration_package_cmd', { path })
export const applyMigrationPackage = (tempDir: string) =>
  invoke<MigrationReport>('apply_migration_package', { tempDir })
/** 设置独立备份目录；dir 为 null 时恢复默认（活动数据目录下的 backups/） */
export const setBackupDir = (dir: string | null) => invoke<DataUsage>('set_backup_dir', { dir })
export const openBackupDir = () => invoke<void>('open_backup_dir')
export const readTextFile = (path: string) => invoke<string>('read_text_file', { path })
export const getSettings = () => invoke<Settings>('get_settings')
export const setSettings = (settings: Settings) => invoke<void>('set_settings', { settings })
export const openLink = (url: string) => openUrl(url)
export const revealPath = (path: string) => revealItemInDir(path)
