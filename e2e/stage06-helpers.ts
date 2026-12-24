/**
 * 阶段 06 表单、文件交换、弹窗与撤销 E2E 桩。
 */
import { expect, type Page } from '@playwright/test'

export async function mockStage06(page: Page) {
  await page.addInitScript(() => {
    const categories = [
      { id: 'c1', name: '开发', children: [] },
      { id: 'c2', name: '生活', children: [] },
    ]
    const sites = [
      { id: 's1', name: 'Alpha', url: 'https://alpha.dev', categoryId: 'c1', tags: ['框架'], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '', visits: 1, starred: false },
      { id: 's2', name: 'Beta', url: 'https://beta.dev', categoryId: 'c2', tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '', visits: 0, starred: false },
      { id: 's3', name: 'Gamma', url: 'https://gamma.dev', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '', visits: 0, starred: false },
    ]
    const initial = { version: 1, categories, sites, recycleBin: [], tags: ['框架'], tagColors: {}, ignoredDuplicateKeys: [] }
    const w = window as any
    w.__calls = []
    w.__exportCsv = []
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return JSON.parse(localStorage.library ?? JSON.stringify(initial))
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'create_backup': return { path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1 }
          case 'preview_csv_import': return {
            rows: [
              { id: 'csv_1', sourceLine: 2, name: 'CSV A', url: 'https://csv-a.dev', category: '开发', tags: ['导入'], note: 'CSV 备注', starred: true, valid: true, duplicate: false, duplicateKind: null, error: null },
              { id: 'csv_2', sourceLine: 3, name: 'CSV B', url: 'https://csv-b.dev', category: '生活', tags: [], note: '', starred: false, valid: true, duplicate: false, duplicateKind: null, error: null },
            ],
            headers: ['名称', '网址', '分类', '标签', '备注', '星标'],
            source: 'csv',
            targetVersion: 1,
          }
          case 'export_csv_to_file': w.__exportCsv.push({ path: args.path, count: args.sites.length }); return undefined
          case 'get_settings': return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1, staleOnly: false, recordVisits: true, backupLimit: 10 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'get_data_file_path': return 'fixture/data.json'
          case 'list_backups': return []
          case 'is_maximized': return false
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': return { status: 'ok', usedUrl: args.url, responseMs: 50 }
          case 'verify_site_webview_cmd': return { status: 'ok', usedUrl: args.url, responseMs: 50 }
          case 'fetch_site_title_cmd': return 'Fetched Title'
          case 'fetch_favicon_cmd': return null
          case 'read_favicon_cmd': return null
          case 'plugin:dialog|open': return 'C:/test.csv'
          case 'plugin:dialog|save': return 'C:/out.csv'
          case 'plugin:opener|open_url': return undefined
          default: return undefined
        }
      },
    }
  })
}

export async function bootStage06(page: Page) {
  await mockStage06(page)
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
}
