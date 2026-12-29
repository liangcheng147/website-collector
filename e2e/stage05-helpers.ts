/**
 * 阶段 05 重复链接与链接健康 E2E 桩。
 */
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

export const STAGE05_SHOTS = process.env.STAGE05_SCREENSHOTS === '1'
export const STAGE05_SHOT_DIR = path.resolve('output/playwright/stage05')

export async function screenshotStage05(page: Page, name: string) {
  if (!STAGE05_SHOTS) return
  fs.mkdirSync(STAGE05_SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(STAGE05_SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

export async function mockStage05(page: Page) {
  await page.addInitScript(() => {
    const sites = [
      { id: 'a1', name: 'A1', url: 'https://a.dev', categoryId: null, tags: ['框架'], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '第一条', visits: 1, starred: true },
      { id: 'a2', name: 'A2', url: 'HTTPS://A.dev/', categoryId: null, tags: ['工具'], status: 'dead', lastCheck: '2025-01-01T00:00:00.000Z', note: '第二条', visits: 2 },
      { id: 'b1', name: 'B1', url: 'http://b.dev/page', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '' },
      { id: 'b2', name: 'B2', url: 'https://b.dev/page/', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '' },
      { id: 'c', name: 'C', url: 'https://c.dev', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '' },
      { id: 'dead', name: '失效站点', url: 'https://dead.dev', categoryId: null, tags: [], status: 'dead', lastCheck: '2026-01-01T00:00:00.000Z', note: '', checkReason: 'timeout', consecutiveFailures: 3, checkEvidence: { kind: 'connect', reachable: false, firstFailureAt: '2025-12-30T00:00:00Z', lastFailureAt: '2026-01-01T00:00:00Z' }, checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'dead', reason: 'timeout', responseMs: 100 }] },
      { id: 'dead2', name: '旧失效站点', url: 'https://dead2.dev', categoryId: null, tags: [], status: 'dead', lastCheck: null, note: '' },
      { id: 'error', name: '异常站点', url: 'https://error.dev/missing', categoryId: null, tags: [], status: 'error', lastCheck: '2026-01-01T00:00:00.000Z', note: '', checkReason: 'HTTP 404 Not Found', checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'error', reason: 'HTTP 404 Not Found', httpStatus: 404, responseMs: 90 }] },
      { id: 'restricted', name: '受限站点', url: 'https://restricted.dev', categoryId: null, tags: [], status: 'restricted', lastCheck: '2026-01-01T00:00:00.000Z', note: '', checkReason: 'HTTP 403 Forbidden', checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'restricted', reason: 'HTTP 403 Forbidden', httpStatus: 403, responseMs: 80 }] },
      { id: 'suspectRecent', name: '疑似近期', url: 'https://suspect-recent.dev', categoryId: null, tags: [], status: 'suspect', lastCheck: new Date().toISOString(), note: '', checkReason: 'timeout', consecutiveFailures: 1, checkHistory: [{ at: new Date().toISOString(), status: 'suspect', reason: 'timeout', responseMs: 100 }] },
      { id: 'suspectOld', name: '疑似超期', url: 'https://suspect-old.dev', categoryId: null, tags: [], status: 'suspect', lastCheck: new Date(Date.now() - 31 * 60 * 1000).toISOString(), note: '', checkReason: 'timeout', consecutiveFailures: 1, checkHistory: [{ at: new Date(Date.now() - 31 * 60 * 1000).toISOString(), status: 'suspect', reason: 'timeout', responseMs: 100 }] },
      { id: 'ignored', name: '忽略站点', url: 'https://ignored.dev', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '', checkIgnored: true },
      { id: 'ok', name: '正常站点', url: 'https://ok.dev', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', note: '' },
      { id: 'unknown', name: '待检测站点', url: 'https://unknown.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    const initial = { version: 1, categories: [], sites, recycleBin: [], tags: ['框架', '工具'], tagColors: {}, ignoredDuplicateKeys: [] }
    const w = window as any
    w.__calls = []
    w.__openedUrls = []
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            return JSON.parse(localStorage.library ?? JSON.stringify(initial))
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data':
            localStorage.library = JSON.stringify(args.data)
            return { ok: true }
          case 'create_backup':
            return { path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1 }
          case 'get_settings':
            return {
              theme: 'system', palette: 'graphite', zoom: 100,
              sidebarCollapsed: [], collapsedCategories: [],
              autoCheckUpdate: false, autoFetchFavicon: false,
              autoCheck: false, checkInterval: 0, checkScope: 'all',
              retryCount: 1, concurrency: 1, staleOnly: false, recordVisits: true, backupLimit: 10,
            }
          case 'get_data_location':
            return { dir: 'fixture', isFallback: false }
          case 'is_maximized':
            return false
          case 'check_connectivity_cmd':
            return true
          case 'check_site_once_cmd': {
            const url = String(args.url)
            if (url.includes('dead.dev') || url.includes('suspect-recent.dev') || url.includes('suspect-old.dev')) return { status: 'dead', usedUrl: url, reason: 'timeout', responseMs: 100 }
            if (url.includes('error.dev/missing')) return { status: 'error', httpStatus: 404, kind: 'missing', usedUrl: url, reason: 'HTTP 404 Not Found', responseMs: 90 }
            if (url.includes('restricted.dev')) return { status: 'restricted', kind: 'denied', httpStatus: 403, usedUrl: url, reason: 'HTTP 403 Forbidden', responseMs: 80 }
            return { status: 'ok', httpStatus: 200, usedUrl: url, responseMs: 50 }
          }
          case 'cancel_site_verification_cmd': return
          case 'verify_site_webview_cmd': {
            const url = String(args.url)
            if (url.includes('dead.dev') || url.includes('suspect-recent.dev') || url.includes('suspect-old.dev')) return { status: 'dead', usedUrl: url, reason: 'timeout', responseMs: 100 }
            if (url.includes('restricted.dev')) return { status: 'restricted', kind: 'denied', httpStatus: 403, usedUrl: url, engine: 'Playwright · Edge', reason: '服务器拒绝请求' }
            return { status: 'ok', httpStatus: 200, usedUrl: url, responseMs: 50 }
          }
          case 'read_favicon_cmd':
          case 'fetch_favicon_cmd':
            return null
          case 'fetch_site_title_cmd':
            return 'Mock title'
          case 'plugin:dialog|open':
            return 'C:\\fixture\\mock.md'
          case 'plugin:dialog|save':
            return 'C:\\fixture\\mock.md'
          case 'plugin:opener|open_url':
            if (args?.url) w.__openedUrls.push(args.url)
            return undefined
          default:
            return undefined
        }
      },
    }
  })
}

export async function bootStage05(page: Page) {
  await mockStage05(page)
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
}

export async function openManageTab(page: Page, tab: 'duplicates' | 'health') {
  await page.locator('[data-testid="side-manage"]').click()
  await expect(page.locator('.manage')).toBeVisible()
  await page.locator(`[data-name="${tab}"]`).click()
}
