/**
 * UI-06 全局同类问题排查：占位容器与表格空行分离、空/无匹配/错误/载入/正常列表、
 * 弹出层文字与按钮可达性；同时输出前后截图到 output/playwright/ui-06/<phase>/。
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const PHASE = process.env.UI06_PHASE === 'before' ? 'before' : 'after'
const SHOT_DIR = path.resolve('output/playwright/ui-06', PHASE)

type Seed = {
  sites?: number
  categories?: number
  tags?: number
  trash?: number
  backups?: number
  failLoad?: boolean
  slowLoad?: boolean
}

async function mock(page: Page, seed: Seed = {}) {
  const { sites = 2, categories = 1, tags = 1, trash = 0, backups = 0, failLoad = false, slowLoad = false } = seed
  await page.addInitScript((cfg) => {
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
      checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    function loadSettings() {
      try {
        const raw = localStorage.getItem('mock-settings')
        return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
      } catch {
        return { ...defaults }
      }
    }
    const cats = Array.from({ length: cfg.categories }, (_, i) => ({
      id: 'c' + i, name: '分类 ' + i, children: [],
    }))
    const sites = Array.from({ length: cfg.sites }, (_, i) => ({
      id: 's' + i, name: '站点 ' + i, url: 'https://site' + i + '.example.org/path/' + i,
      categoryId: cats.length ? cats[i % cats.length].id : null, tags: cfg.tags ? ['标签 0'] : [],
      status: 'ok', lastCheck: '2026-12-01T00:00:00Z', note: '',
    }))
    const tags = Array.from({ length: cfg.tags }, (_, i) => '标签 ' + i)
    const recycleBin = Array.from({ length: cfg.trash }, (_, i) => ({
      site: {
        id: 't' + i, name: '回收站点 ' + i, url: 'https://trash' + i + '.example.org',
        categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '',
      },
      deletedAt: '2026-12-01T00:00:00Z',
    }))
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            if (cfg.slowLoad) await new Promise(r => setTimeout(r, 1500))
            if (cfg.failLoad) throw new Error('收藏文件无法解析，已保留原文件')
            return { version: 1, categories: cats, sites, recycleBin, tags }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': return { ok: true }
          case 'get_settings': return loadSettings()
          case 'set_settings': localStorage.setItem('mock-settings', JSON.stringify(args.settings)); return undefined
          case 'get_data_location': return { dir: '/tmp/ui06-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/ui06-data/data.json'
          case 'get_data_usage': return { sites: sites.length, categories: cats.length, tags: tags.length, bytes: 2048 }
          case 'list_backups': return Array.from({ length: cfg.backups }, (_, i) => ({
            fileName: 'backup-2026010' + (i + 1) + '-000000-000.json', kind: 'auto', source: 'auto',
            createdAt: 1764556800000, size: 2048, siteCount: 2, categoryCount: 1, tagCount: 1,
            recycleCount: 0, locked: false, note: '',
          }))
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
  }, { sites, categories, tags, trash, backups, failLoad, slowLoad })
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, name + '.png'), fullPage: false })
}

async function openManage(page: Page, tab: string) {
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  const manage = page.locator('[data-testid="side-manage"]')
  if (await manage.isVisible()) await manage.click()
  else await page.locator('[data-testid="side-rail-manage"]').click()
  await page.locator(`.manage-tabs button[data-name="${tab}"]`).click()
  await expect(page.locator('.manage-page')).toBeVisible()
}

async function emptyCellMetrics(page: Page, selector: string) {
  return page.locator(selector).evaluate(el => {
    const cs = getComputedStyle(el)
    const before = getComputedStyle(el, '::before')
    return {
      height: el.getBoundingClientRect().height,
      overflow: cs.overflow,
      whiteSpace: cs.whiteSpace,
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      beforeWidth: parseFloat(before.width) || 0,
      border: cs.borderTopStyle,
      text: el.textContent?.trim() ?? '',
    }
  })
}

for (const size of [{ width: 1200, height: 800 }, { width: 900, height: 600 }]) {
  test(`分类/标签空态在 ${size.width}x${size.height} 不裁剪且无占位装饰`, async ({ page }) => {
    await mock(page, { sites: 0, categories: 0, tags: 0 })
    await page.setViewportSize(size)
    await openManage(page, 'categories')
    const cell = page.locator('[data-testid="manage-categories"] td.empty-cell, .manage-page td.empty-cell').first()
    await expect(cell).toBeVisible()
    const metrics = await emptyCellMetrics(page, '.manage-page td.empty-cell')
    expect(metrics.height).toBeGreaterThan(60)
    expect(metrics.overflow).toBe('visible')
    expect(metrics.whiteSpace).toBe('normal')
    expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW + 1)
    expect(metrics.beforeWidth).toBe(0)
    await shot(page, `categories-empty-${size.width}x${size.height}`)

    await page.locator('.manage-tabs button[data-name="tags"]').click()
    await expect(page.locator('.manage-page td.empty-cell')).toBeVisible()
    await shot(page, `tags-empty-${size.width}x${size.height}`)
  })
}

test('分类/标签搜索无命中与正常列表都可读', async ({ page }) => {
  await mock(page, { sites: 3, categories: 2, tags: 2 })
  await page.setViewportSize({ width: 1200, height: 800 })
  await openManage(page, 'categories')
  await expect(page.locator('.manage-table tbody tr').first()).toBeVisible()
  await shot(page, 'categories-normal')

  await page.fill('[data-testid="manage-search"] input', '不存在的分类')
  await expect(page.locator('.manage-page td.empty-cell')).toBeVisible()
  await shot(page, 'categories-no-match')

  await page.locator('.manage-tabs button[data-name="tags"]').click()
  await page.fill('[data-testid="manage-search"] input', '不存在的标签')
  await expect(page.locator('.manage-page td.empty-cell')).toBeVisible()
  await shot(page, 'tags-no-match')
})

test('重复链接与回收站空态单一容器、无嵌套虚线', async ({ page }) => {
  await mock(page, { sites: 2, categories: 1, tags: 1, trash: 0 })
  await page.setViewportSize({ width: 1200, height: 800 })
  await openManage(page, 'duplicates')
  const emptyState = page.locator('[data-testid="empty-state"]')
  await expect(emptyState).toBeVisible()
  const borders = await emptyState.evaluate(el => {
    const chain: string[] = []
    let node: HTMLElement | null = el
    while (node && node !== document.body) {
      const cs = getComputedStyle(node)
      if (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) chain.push(cs.borderTopStyle)
      node = node.parentElement
    }
    return chain.length
  })
  expect(borders).toBe(1)
  await shot(page, 'duplicates-empty')

  await page.locator('[data-testid="manage-back"]').click()
  await page.locator('.sidebar .side-row', { hasText: '回收站' }).click()
  await expect(page.locator('[data-testid="empty-state"]')).toBeVisible()
  await expect(page.locator('[data-testid="recycle-back"]')).toBeVisible()
  await shot(page, 'recycle-empty')
})

test('备份管理无备份时提示完整可见', async ({ page }) => {
  await mock(page, { backups: 0 })
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  await page.click('[data-testid="btn-settings"]')
  await page.click('[data-testid="settings-tab-storage"]')
  await page.click('[data-testid="btn-backup-manager"]')
  await expect(page.locator('[data-testid="backup-manager"]')).toBeVisible()
  const empty = page.locator('[data-testid="bm-empty"]')
  await expect(empty).toBeVisible()
  const metrics = await empty.evaluate(el => {
    const cs = getComputedStyle(el)
    return { height: el.getBoundingClientRect().height, overflow: cs.overflow, whiteSpace: cs.whiteSpace }
  })
  expect(metrics.height).toBeGreaterThan(30)
  expect(metrics.overflow).toBe('visible')
  expect(metrics.whiteSpace).toBe('normal')
  await shot(page, 'backups-empty')
})

test('工具栏与弹出层按钮文字可达、不越窗', async ({ page }) => {
  await mock(page, { sites: 3, categories: 2, tags: 2 })
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  const toolbar = await page.evaluate(() => {
    const bar = document.querySelector('.topbar') as HTMLElement
    const buttons = Array.from(bar.querySelectorAll('button'))
    const clipped = buttons.filter(b => (b.textContent?.trim() ?? '') && b.scrollWidth > b.clientWidth + 1)
    return {
      scrollW: bar.scrollWidth,
      clientW: bar.clientWidth,
      clippedNames: clipped.map(b => b.getAttribute('data-testid') || b.getAttribute('aria-label') || b.textContent?.trim() || ''),
    }
  })
  expect(toolbar.scrollW).toBeLessThanOrEqual(toolbar.clientW + 1)
  expect(toolbar.clippedNames, '工具栏按钮文字被裁切').toEqual([])
  await shot(page, 'toolbar-900')

  await page.click('[data-testid="btn-settings"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  const modalButtons = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="modal-settings"]') as HTMLElement
    const buttons = Array.from(modal.querySelectorAll('button'))
    const clipped = buttons.filter(b => (b.textContent?.trim() ?? '') && b.scrollWidth > b.clientWidth + 1)
    return {
      total: buttons.length,
      invisible: buttons.filter(b => b.getBoundingClientRect().width === 0 || b.getBoundingClientRect().height === 0).length,
      clippedNames: clipped.map(b => b.getAttribute('data-testid') || b.getAttribute('aria-label') || b.textContent?.trim() || ''),
    }
  })
  expect(modalButtons.total).toBeGreaterThan(5)
  expect(modalButtons.invisible).toBe(0)
  expect(modalButtons.clippedNames, '设置弹窗按钮文字被裁切').toEqual([])
  await shot(page, 'settings-popup-900')
})

test('读取错误状态有明确恢复入口', async ({ page }) => {
  await mock(page, { failLoad: true })
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  const error = page.locator('[data-testid="load-error"]')
  await expect(error).toBeVisible()
  await expect(error).toContainText('读取失败')
  await expect(page.locator('[data-testid="btn-retry-load"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-switch-data-dir"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-restore-backup"]')).toBeVisible()
  await shot(page, 'load-error')
})

test('载入中显示启动占位', async ({ page }) => {
  await mock(page, { slowLoad: true })
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await expect(page.locator('[data-testid="boot-screen"], [data-testid="boot-slow"]').first()).toBeVisible()
  await shot(page, 'loading')
})