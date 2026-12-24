/**
 * 阶段 04 管理页 E2E 桩：内存 + localStorage 持久化，不接触真实收藏。
 */
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

export const STAGE04_SHOTS = process.env.STAGE04_SCREENSHOTS === '1'
export const STAGE04_SHOT_DIR = path.resolve('output/playwright/stage04')

export async function screenshotStage04(page: Page, name: string) {
  if (!STAGE04_SHOTS) return
  fs.mkdirSync(STAGE04_SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(STAGE04_SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

export async function mockStage04(page: Page) {
  await page.addInitScript(() => {
    const categories = [
      { id: 'c1', name: '开发', children: [
        { id: 'c2', name: '前端', children: [
          { id: 'c3', name: 'Vue', children: [] },
        ] },
      ] },
      { id: 'c4', name: '生活', children: [] },
      { id: 'c5', name: '空', children: [] },
    ]
    const tags = ['前端', '框架', '工具', '独立']
    const sites = Array.from({ length: 60 }, (_, i) => {
      const categoryId = i % 5 === 0 ? null : i % 5 === 1 ? 'c3' : i % 5 === 2 ? 'c2' : i % 5 === 3 ? 'c1' : 'c4'
      const siteTags = i % 3 === 0 ? ['前端', '框架'] : i % 3 === 1 ? ['框架'] : ['工具']
      return {
        id: `s${i}`,
        name: `站点 ${String(i).padStart(2, '0')}`,
        url: `https://example.org/${i}`,
        categoryId,
        tags: siteTags,
        status: i % 7 === 0 ? 'dead' : i % 7 === 1 ? 'error' : 'ok',
        lastCheck: i % 7 === 0 ? null : new Date(Date.UTC(2026, 11, 1) + i * 60000).toISOString(),
        checkReason: i % 7 === 0 ? 'HTTP 404 Not Found' : i % 7 === 1 ? '页面异常' : null,
        responseMs: 120 + i,
        note: i % 11 === 0 ? `备注 ${i}` : '',
        starred: i % 13 === 0,
        createdAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
        updatedAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
      }
    })
    const initial = { version: 1, categories, sites, recycleBin: [], tags, tagColors: { 前端: 'blue', 框架: 'green' } }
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
          case 'get_settings':
            return {
              theme: 'system', palette: 'graphite', zoom: 100,
              sidebarCollapsed: [], collapsedCategories: [],
              autoCheckUpdate: false, autoFetchFavicon: false,
              autoCheck: false, checkInterval: 0, checkScope: 'all',
              retryCount: 0, concurrency: 1, staleOnly: false, recordVisits: true, backupLimit: 10,
            }
          case 'get_data_location':
            return { dir: 'fixture', isFallback: false }
          case 'is_maximized':
            return false
          case 'check_connectivity_cmd':
            return true
          case 'check_site_once_cmd':
            return { status: 'ok', usedUrl: args.url, responseMs: 88 }
          case 'verify_site_webview_cmd':
            return { status: 'ok', usedUrl: args.url, responseMs: 88 }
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

export async function bootStage04(page: Page) {
  await mockStage04(page)
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
}

export async function openManage(page: Page) {
  await page.locator('[data-testid="side-manage"]').click()
  await expect(page.locator('.manage')).toBeVisible()
}
