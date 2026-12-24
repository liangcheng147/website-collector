/**
 * Stage 02 startup acceptance: first-frame cache, hidden window reveal, skeleton,
 * slow hint, recoverable load failure, data-dir switch and no white flash.
 *
 * All IPC is mocked in-memory. Set STAGE02_SCREENSHOTS=1 to write evidence to
 * output/playwright/stage02/.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOTS = process.env.STAGE02_SCREENSHOTS === '1'
const SHOT_DIR = path.resolve('output/playwright/stage02')

async function screenshot(page: Page, name: string) {
  if (!SHOTS) return
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

async function mockInvoke(page: Page, opts: { slowMs?: number; fail?: boolean; zoom?: number } = {}) {
  await page.addInitScript(({ slowMs, fail, zoom }) => {
    const sites = Array.from({ length: 24 }, (_, i) => ({
      id: 's' + i, name: 'Site ' + i, url: 'https://example.org/' + i,
      categoryId: i % 2 ? 'cat-dev' : null, tags: ['标签' + (i % 3)],
      status: 'unknown', lastCheck: null, note: '',
    }))
    const categories = [{ id: 'cat-dev', name: '开发', children: [] }]
    const w = window as any
    w.__calls = []
    w.__failLoad = !!fail
    w.__dataDir = ''
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        if (cmd === 'read_snapshot') return { data: await w.__TAURI_INTERNALS__.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
        if (cmd === 'load_data') {
          if (slowMs) await new Promise(r => setTimeout(r, slowMs))
          if (w.__failLoad) throw new Error('收藏文件无法解析，已保留原文件：bad json')
          return { version: 1, categories, sites, recycleBin: [], tags: ['标签0', '标签1', '标签2'] }
        }
        switch (cmd) {
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': case 'set_settings': case 'mark_boot_started': case 'show_main_window': return { ok: true }
          case 'set_data_dir': w.__dataDir = args.path; w.__failLoad = false; return undefined
          case 'clear_data_dir': return undefined
          case 'get_settings':
            return { theme: 'system', palette: 'graphite', zoom: zoom ?? 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'is_maximized': return false
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': return { status: 'ok', usedUrl: args.url }
          case 'verify_site_webview_cmd': return { status: 'ok', usedUrl: args.url }
          case 'read_favicon_cmd': return null
          case 'fetch_site_title_cmd': return 'Title'
          case 'fetch_favicon_cmd': return null
          case 'plugin:dialog|open': return 'C:\\new-data'
          case 'plugin:opener|open_url': return undefined
          default: return undefined
        }
      },
    }
  }, opts)
}

test('first frame uses cached dark/harbor/150% and removes the startup lock after paint', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('site-collector-theme', 'dark')
    localStorage.setItem('site-collector-palette', 'harbor')
    localStorage.setItem('site-collector-zoom', '150')
  })
  await mockInvoke(page, { slowMs: 1200, zoom: 150 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')
  expect(await page.locator('html').evaluate(el => el.classList.contains('startup'))).toBe(true)
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--startup-scale').trim())).toBe('1.5')
  const appTransition = await page.locator('.app').evaluate(el => getComputedStyle(el).transitionDuration)
  expect(appTransition).toBe('0s')
  await expect(page.locator('[data-testid="boot-screen"]')).toBeVisible()
  await screenshot(page, 'startup-first-frame')

  await expect(page.locator('[data-testid="boot-skeleton"]')).toBeVisible({ timeout: 2000 })
  await screenshot(page, 'startup-skeleton')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 5000 })
  expect(await page.locator('html').evaluate(el => el.classList.contains('startup'))).toBe(false)
  await expect(page.locator('.app')).toHaveCSS('transform', 'matrix(1.5, 0, 0, 1.5, 0, 0)')
  const calls = await page.evaluate(() => (window as any).__calls.filter((c: string) => c === 'show_main_window').length)
  expect(calls).toBe(1)
  await screenshot(page, 'startup-ready')
})

test('first frame keeps a new theme palette cache', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('site-collector-theme', 'light')
    localStorage.setItem('site-collector-palette', 'ink')
  })
  await mockInvoke(page, { slowMs: 1200 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'ink')
  expect(await page.evaluate(() => localStorage.getItem('site-collector-palette'))).toBe('ink')
  await expect(page.locator('[data-testid="boot-screen"]')).toBeVisible()
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 5000 })
})

test('first frame defaults to 100% when the zoom cache is missing', async ({ page }) => {
  await mockInvoke(page, { slowMs: 800, zoom: 100 })
  await page.goto('/')
  expect(await page.locator('html').evaluate(el => el.classList.contains('startup'))).toBe(true)
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--startup-scale').trim())).toBe('1')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 5000 })
  await expect(page.locator('.app')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
})

test('shows the slow hint after 2s while a large library is still loading', async ({ page }) => {
  await mockInvoke(page, { slowMs: 3000 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('[data-testid="boot-slow"]')).toBeVisible({ timeout: 3000 })
  await expect(page.locator('[data-testid="boot-slow"]')).toContainText('正在读取收藏')
  await screenshot(page, 'startup-slow')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 6000 })
  await expect(page.locator('[data-testid="boot-slow"]')).toHaveCount(0)
})

test('corrupt library stops writes and offers retry, data-dir switch and backup recovery', async ({ page }) => {
  await mockInvoke(page, { fail: true })
  await page.goto('/')
  await expect(page.locator('[data-testid="load-error"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-retry-load"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-switch-data-dir"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-restore-backup"]')).toBeVisible()
  const saved = await page.evaluate(() => (window as any).__calls.filter((c: string) => c === 'save_data').length)
  expect(saved).toBe(0)
  await screenshot(page, 'startup-error')

  await page.evaluate(() => { (window as any).__failLoad = false })
  await page.locator('[data-testid="btn-retry-load"]').click()
  await expect(page.locator('[data-testid="load-error"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="btn-add"]')).toBeVisible()
})

test('switching data directory persists the choice and retries the load', async ({ page }) => {
  await mockInvoke(page, { fail: true })
  await page.goto('/')
  await expect(page.locator('[data-testid="load-error"]')).toBeVisible()
  await page.locator('[data-testid="btn-switch-data-dir"]').click()
  await expect(page.locator('[data-testid="load-error"]')).toHaveCount(0)
  const dir = await page.evaluate(() => (window as any).__dataDir)
  expect(dir).toBe('C:\\new-data')
  const calls = await page.evaluate(() => (window as any).__calls.filter((c: string) => c === 'set_data_dir').length)
  expect(calls).toBe(1)
})

test('warm reload keeps the cached first frame and reveals once', async ({ page }) => {
  await mockInvoke(page, { slowMs: 500 })
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 5000 })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible({ timeout: 5000 })
  const calls = await page.evaluate(() => (window as any).__calls.filter((c: string) => c === 'show_main_window').length)
  expect(calls).toBe(1)
})
