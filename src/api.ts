import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { AppData, BackupInfo, CheckResult, Settings, Site, SiteCheckResult } from './types'

export const loadData = () => invoke<AppData>('load_data')
export const saveData = (data: AppData, importing = false) => invoke<void>('save_data', { data, importing })
export interface ImportPreview { data: AppData; added: number; conflicts: number; duplicates: number; invalid: number }
export const previewImport = (path: string, format: string, overwrite: boolean) =>
  invoke<ImportPreview>('preview_import', { path, format, overwrite })
export const exportSelected = (path: string, sites: Site[]) => invoke<void>('export_selected', { path, sites })
/** 保留旧入口（含内置一次重试），非交互主流程；新代码请用 checkSiteOnce。 */
export const checkSite = (url: string) => invoke<CheckResult>('check_site_cmd', { url })
export const checkSiteOnce = (url: string) => invoke<CheckResult>('check_site_once_cmd', { url })
export const checkSites = (urls: string[], retryCount: number, concurrency: number) =>
  invoke<SiteCheckResult[]>('check_sites_cmd', { urls, retryCount, concurrency })
export const verifySiteWebview = (url: string) => invoke<CheckResult>('verify_site_webview_cmd', { url })
export const checkConnectivity = () => invoke<boolean>('check_connectivity_cmd')
export const fetchSiteTitle = (url: string) => invoke<string>('fetch_site_title_cmd', { url })
export const fetchFavicon = (url: string) => invoke<{ faviconPath: string } | null>('fetch_favicon_cmd', { url })
export const readFavicon = (path: string) => invoke<string | null>('read_favicon_cmd', { path })
export const getDataDir = () => invoke<string>('get_data_dir')
export const getDataFilePath = () => invoke<string>('get_data_file_path')
export const getDataLocation = () => invoke<{ dir: string; isFallback: boolean }>('get_data_location')
export const openDataDir = () => invoke<void>('open_data_dir')
export const minimizeWindow = () => invoke<void>('minimize_window')
export const toggleMaximizeWindow = () => invoke<void>('toggle_maximize_window')
export const closeWindow = () => invoke<void>('close_window')
export const isMaximized = () => invoke<boolean>('is_maximized')
export const exportMdToFile = (path: string) => invoke<void>('export_md_to_file', { path })
export const exportJsonToFile = (path: string) => invoke<void>('export_json_to_file', { path })
export const importMdFromFile = (path: string, mode: string) => invoke<AppData>('import_md_from_file', { path, mode })
export const importJsonFromFile = (path: string) => invoke<AppData>('import_json_from_file', { path })
export const importBookmarksHtml = (html: string) => invoke<AppData>('import_bookmarks_html', { html })
export const exportBookmarksHtmlToFile = (path: string) => invoke<void>('export_bookmarks_html_to_file', { path })
export const listBackups = () => invoke<BackupInfo[]>('list_backups')
export const createBackup = () => invoke<BackupInfo>('create_backup')
export const restoreBackup = (path: string) => invoke<AppData>('restore_backup', { path })
export const readTextFile = (path: string) => invoke<string>('read_text_file', { path })
export const getSettings = () => invoke<Settings>('get_settings')
export const setSettings = (settings: Settings) => invoke<void>('set_settings', { settings })
export const openLink = (url: string) => openUrl(url)
