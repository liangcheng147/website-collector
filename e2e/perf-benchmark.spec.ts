/**
 * 11-J2 性能基线：1k / 5k / 10k 的启动、搜索、筛选、滚动、批量与保存。
 * 仅在 RUN_PERF=1 时运行，避免拖慢常规套件；结果写入 output/playwright/perf/perf.json。
 * 全部 IPC 为内存桩；真实磁盘读写另由 Rust 用例计时。
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const RUN = process.env.RUN_PERF === '1'
const OUT = path.resolve('output/playwright/perf/perf.json')
const SIZES = [1000, 5000, 10000]

type Row = { size: number; startupMs: number; searchMs: number; filterMs: number; scrollMs: number; batchMs: number; saveMs: number }

function generate(n: number) {
  const categories = Array.from({ length: 20 }, (_, i) => ({ id: 'c' + i, name: '分类 ' + i, children: [] }))
  const tags = Array.from({ length: 30 }, (_, i) => '标签 ' + i)
  const sites = Array.from({ length: n }, (_, i) => ({
    id: 's' + i,
    name: '站点 ' + i,
    url: 'https://site' + i + '.example.org/path/' + i,
    categoryId: categories[i % categories.length].id,
    tags: [tags[i % tags.length]],
    starred: i % 97 === 0,
    status: i % 11 === 0 ? 'error' : 'ok',
    lastCheck: '2026-12-01T00:00:00Z',
    note: '',
  }))
  return {
    version: 1,
    categories,
    tags,
    sites,
    recycleBin: [],
    tagColors: {},
    ignoredDuplicateKeys: [],
  }
}

async function mock(page: Page, n: number) {
  const data = generate(n)
  await page.addInitScript((payload) => {
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
      checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    const state = { stamp: 1, writes: 0 }
    ;(window as unknown as { __perf: unknown }).__perf = state
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return payload
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: state.stamp, size: 1 }
          case 'save_data_checked':
            state.stamp += 1
            state.writes += 1
            return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: state.stamp, size: 1 } }
          case 'save_data': return { ok: true }
          case 'get_settings': return defaults
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: '/tmp/perf-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/perf-data/data.json'
          case 'get_data_usage': return { sites: payload.sites.length, categories: payload.categories.length, tags: payload.tags.length, bytes: 1 }
          case 'list_backups': return []
          case 'plugin:app|version': return '0.5.0-test'
          case 'is_maximized': return false
          case 'is_autostart_enabled': case 'is_tray_available': return false
          case 'is_global_shortcut_registered': return false
          case 'plugin:event|listen': return 1
          case 'plugin:window|is_maximized': return false
          default: return undefined
        }
      },
    }
  }, data)
}

async function boot(page: Page, n: number) {
  await mock(page, n)
  await page.setViewportSize({ width: 1200, height: 800 })
  const start = Date.now()
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible({ timeout: 60000 })
  return Date.now() - start
}

test.describe('11-J2 性能基线', () => {
  test.skip(!RUN, '设置 RUN_PERF=1 运行')

  for (const n of SIZES) {
    test(`${n} 条：启动/搜索/筛选/滚动/批量/保存`, async ({ page }) => {
      test.setTimeout(180_000)
      const startupMs = await boot(page, n)
      const total = page.locator('[data-testid="status-total"]')
      const current = page.locator('[data-testid="status-current"]')

      // 搜索：输入只命中少量站点的关键词
      const search = page.locator('[data-testid="search-input"] input')
      const t0 = Date.now()
      await search.fill('站点 9')
      await expect(current).not.toContainText(`${n} / ${n}`, { timeout: 60_000 })
      const searchMs = Date.now() - t0

      // 清空搜索，恢复全量
      await search.fill('')
      await expect(current).toHaveCount(0, { timeout: 60_000 })

      // 筛选：点击第一个分类
      const t1 = Date.now()
      await page.locator('.sidebar .tree-row, .sidebar .side-row').filter({ hasText: '分类 0' }).first().click()
      await expect(current).not.toContainText(`${n} / ${n}`, { timeout: 60_000 })
      const filterMs = Date.now() - t1
      await page.locator('.sidebar .side-row').filter({ hasText: '全部网站' }).first().click()
      await expect(current).toHaveCount(0, { timeout: 60_000 })

      // 滚动：虚拟列表滚到底部
      const t2 = Date.now()
      await page.evaluate(() => {
        const main = document.querySelector('main') as HTMLElement | null
        if (main) main.scrollTop = main.scrollHeight
      })
      await expect(page.locator(`[data-site-id="s${n - 1}"]`)).toBeAttached({ timeout: 60_000 })
      const scrollMs = Date.now() - t2

      // 批量：全选当前可见
      const t3 = Date.now()
      await page.locator('thead .n-checkbox').first().click()
      await expect(page.locator('.batchbar, [data-testid="batch-bar"]').first()).toBeVisible({ timeout: 60_000 })
      const batchMs = Date.now() - t3

      // 保存：取消选择、回到顶部，星标第一行，等待状态栏「已保存」
      await page.locator('.batch-cancel').first().click()
      await expect(page.locator('.batchbar')).toHaveCount(0)
      await page.evaluate(() => {
        const main = document.querySelector('main') as HTMLElement | null
        if (main) main.scrollTop = 0
      })
      await expect(page.locator('[data-site-id="s0"]')).toBeVisible()
      const t4 = Date.now()
      await page.locator(`[data-site-id="s0"] button[aria-pressed]`).first().click()
      await expect(page.locator('[data-testid="status-saved"]')).toContainText('已保存', { timeout: 120_000 })
      const saveMs = Date.now() - t4

      const row: Row = { size: n, startupMs, searchMs, filterMs, scrollMs, batchMs, saveMs }
      console.log('PERF_ROW', JSON.stringify(row))
      const rows: Row[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : []
      rows.push(row)
      fs.mkdirSync(path.dirname(OUT), { recursive: true })
      fs.writeFileSync(OUT, JSON.stringify(rows, null, 2), 'utf8')
    })
  }
})