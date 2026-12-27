/**
 * 阶段 03 E2E 共用桩：全部 IPC 在内存中模拟，不接触真实收藏数据。
 * 默认生成 1 万条站点，用于虚拟滚动、跨页选择和筛选联动验收。
 */
import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

export const STAGE03_SHOTS = process.env.STAGE03_SCREENSHOTS === '1'
export const STAGE03_SHOT_DIR = path.resolve('output/playwright/stage03')

export async function screenshotStage03(page: Page, name: string) {
  if (!STAGE03_SHOTS) return
  fs.mkdirSync(STAGE03_SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(STAGE03_SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

export interface Stage03MockOptions {
  siteCount?: number
  zoom?: number
  /** 唯一标签数量，默认 9（保持既有用例数据不变）。 */
  tagCount?: number
  /** 一级分类数量，默认 16（>15 才显示分类搜索）。 */
  categoryCount?: number
  /** 把 set_settings 写回 localStorage，用于验证重启后的设置记忆。 */
  persistSettings?: boolean
  /** 模拟被占用而无法监听的浏览器扩展端口。 */
  browserOccupiedPorts?: number[]
}

export async function mockStage03(page: Page, opts: Stage03MockOptions = {}) {
  const { siteCount = 10000, zoom = 100, tagCount = 9, categoryCount = 16, persistSettings = false, browserOccupiedPorts = [29121] } = opts
  await page.addInitScript(({ siteCount, zoom, tagCount, categoryCount, persistSettings, browserOccupiedPorts }) => {
    const tagNames = ['前端', '后端', '工具', '文档', '设计', '框架', '数据库', '运维', '测试']
    const tags = Array.from({ length: tagCount }, (_, i) => i < tagNames.length ? tagNames[i] : `标签${i}`)
    const categories = Array.from({ length: categoryCount }, (_, i) => ({
      id: `cat-${i}`,
      name: `分类 ${String(i).padStart(2, '0')}`,
      children: i === 0 ? [{ id: 'cat-0-1', name: '深层子分类', children: [] }] : [],
    }))
    const pad = (i: number) => String(i).padStart(5, '0')
    const statuses = ['ok', 'error', 'restricted', 'dead', 'unknown'] as const
    const sites = Array.from({ length: siteCount }, (_, i) => {
      const status = statuses[i % statuses.length]
      const siteTags = [
        tags[i % tags.length],
        tags[(i + 1) % tags.length],
        tags[(i + 2) % tags.length],
        tags[(i + 3) % tags.length],
      ]
      return {
        id: `site-${pad(i)}`,
        name: `站点 ${pad(i)}`,
        url: `https://www.example.org/docs/guide/${pad(i)}?ref=stage03`,
        categoryId: i % 20 === 0 ? null : (i % 20 === 1 ? 'cat-0-1' : `cat-${i % categoryCount}`),
        tags: [...new Set(siteTags)],
        status,
        lastCheck: i % 7 === 0 ? null : new Date(Date.UTC(2026, 11, 1) + i * 60000).toISOString(),
        checkReason: status === 'error' ? 'HTTP 404 Not Found' : status === 'restricted' ? '浏览器可达，无法确认页面状态' : null,
        responseMs: status === 'unknown' ? null : 120 + (i % 1000),
        note: i % 11 === 0 ? `备注摘要 ${pad(i)}` : '',
        starred: i % 97 === 0,
        createdAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
        updatedAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString(),
      }
    })
    const w = window as any
    w.__calls = [] as string[]
    w.__openedUrls = [] as string[]
    w.__clipboard = 'https://clip1.example\thttps://clip2.example'
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => w.__clipboard,
        writeText: async (text: string) => { w.__clipboard = text },
      },
    })
    const connection = { enabled: false, port: 29120, running: false, locked: false, error: null, key: '' }
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'browser_settings': return { ...connection }
          case 'configure_browser':
            if (args.enabled && browserOccupiedPorts.includes(args.port)) throw new Error('端口占用')
            connection.port = args.port
            connection.enabled = connection.running = args.enabled
            if (args.rotate || !connection.key) connection.key += 'test-secret'
            return { ...connection }
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            return { version: 1, categories, sites, recycleBin: [], tags }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data':
          case 'set_settings':
            if (persistSettings && args?.settings) localStorage.settings = JSON.stringify(args.settings)
            return undefined
          case 'mark_boot_started':
          case 'show_main_window':
          case 'set_data_dir':
          case 'clear_data_dir':
          case 'open_data_dir':
          case 'export_selected':
          case 'export_md_to_file':
          case 'export_json_to_file':
          case 'export_bookmarks_html_to_file':
            return undefined
          case 'get_settings': {
            const saved = persistSettings ? JSON.parse(localStorage.settings ?? '{}') : {}
            return {
              theme: 'system', palette: 'graphite', zoom,
              sidebarCollapsed: [], collapsedCategories: [],
              autoCheckUpdate: false, autoFetchFavicon: false,
              autoCheck: false, checkInterval: 0, checkScope: 'all',
              retryCount: 0, concurrency: 1, staleOnly: false, recordVisits: true, backupLimit: 10,
              ...saved,
            }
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
  }, { siteCount, zoom, tagCount, categoryCount, persistSettings, browserOccupiedPorts })
}

export async function bootStage03(page: Page, opts: Stage03MockOptions = {}) {
  await mockStage03(page, opts)
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
}

export async function openMoreMenu(page: Page) {
  await page.locator('[data-testid="btn-more"]').click()
  await expect(page.locator('.n-dropdown-menu')).toBeVisible()
}
