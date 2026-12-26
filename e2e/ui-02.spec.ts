/**
 * UI-02 设置导航：图标单行、无横向滚动、文字不裁切、纵向独立滚动、键盘切换可见。
 * 全部 IPC 使用内存桩，不接触真实收藏。
 */
import { test, expect, type Page } from '@playwright/test'

const SECTIONS = [
  ['general', '常规', 'general'],
  ['theme', '外观与主题', 'appearance'],
  ['display', '显示', 'display'],
  ['list', '列表与显示', 'list'],
  ['favorites', '收藏与行为', 'favorites'],
  ['browser', '浏览器扩展', 'browser'],
  ['check', '检查', 'check'],
  ['storage', '数据存储', 'storage'],
  ['maintenance', '维护与修复', 'maintenance'],
  ['shortcuts', '快捷键', 'shortcuts'],
  ['about', '关于', 'about'],
] as const

async function mock(page: Page) {
  await page.addInitScript(() => {
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100,
      sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false,
      autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
      backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    function loadSettings() {
      try {
        const raw = localStorage.getItem('mock-settings')
        return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
      } catch {
        return { ...defaults }
      }
    }
    const sites = [
      { id: 's1', name: '归集文档', url: 'https://docs.example.org/guide', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-20T08:00:00Z', note: '' },
      { id: 's2', name: '港湾工具', url: 'https://harbor.example.org/tools', categoryId: null, tags: [], status: 'restricted', lastCheck: '2026-12-19T08:00:00Z', note: '' },
      { id: 's3', name: '纸墨笔记', url: 'https://paper.example.org/notes', categoryId: null, tags: [], status: 'error', lastCheck: '2026-12-18T08:00:00Z', note: '' },
    ]
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            return { version: 1, categories: [], sites, recycleBin: [], tags: [] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': return { ok: true }
          case 'get_settings': return loadSettings()
          case 'browser_settings': return { enabled: false, running: false, port: 29120, key: '', locked: false, error: null }
          case 'set_settings':
            localStorage.setItem('mock-settings', JSON.stringify(args.settings))
            return undefined
          case 'get_data_location': return { dir: '/tmp/ui02-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/ui02-data/data.json'
          case 'get_data_usage': return { sites: sites.length, categories: 0, tags: 0, bytes: 1024 }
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
  })
}

async function openSettings(page: Page) {
  await page.goto('/')
  await expect(page.locator('[data-testid="btn-settings"]')).toBeVisible()
  await page.click('[data-testid="btn-settings"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
}

for (const size of [{ width: 1200, height: 800 }, { width: 900, height: 600 }]) {
  test(`设置导航在 ${size.width}x${size.height} 单行图标且不裁切`, async ({ page }) => {
    await mock(page)
    await page.setViewportSize(size)
    await openSettings(page)

    const nav = page.locator('.settings-nav')
    const navBox = await nav.boundingBox()
    expect(navBox).not.toBeNull()
    expect(Math.round(navBox!.width)).toBe(168)

    // 分区顺序与图标
    const tabs = page.locator('.settings-nav-btn')
    await expect(tabs).toHaveCount(SECTIONS.length)
    for (let i = 0; i < SECTIONS.length; i++) {
      const tab = tabs.nth(i)
      await expect(tab).toHaveAttribute('data-testid', 'settings-tab-' + SECTIONS[i][0])
      await expect(tab.locator('.settings-nav-name')).toHaveText(SECTIONS[i][1])
      await expect(tab.locator('svg')).toHaveCount(1)
      // 单行：没有副标题，高度固定 40px 且不被 flex 压缩
      await expect(tab.locator('.settings-nav-desc')).toHaveCount(0)
      const box = await tab.boundingBox()
      expect(box).not.toBeNull()
      expect(Math.round(box!.height)).toBe(40)
      const metrics = await tab.locator('.settings-nav-name').evaluate(el => ({
        scroll: el.scrollWidth, client: el.clientWidth,
      }))
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1)
    }

    // 左栏只有纵向滚动，禁止横向滚动
    const overflow = await nav.evaluate(el => {
      const cs = getComputedStyle(el)
      return { x: cs.overflowX, y: cs.overflowY, scrollW: el.scrollWidth, clientW: el.clientWidth }
    })
    expect(overflow.x).toBe('hidden')
    expect(overflow.y).toBe('auto')
    expect(overflow.scrollW).toBeLessThanOrEqual(overflow.clientW + 1)

    // 每个分区可达，右侧标题与说明跟随，内容区不横向滚动
    for (const [key, label, paneId] of SECTIONS) {
      await page.click(`[data-testid="settings-tab-${key}"]`)
      const pane = page.locator(`[data-testid="${paneId}-pane"]`)
      await expect(pane).toBeVisible()
      await expect(page.locator('.settings-pane-title')).toHaveText(label)
      await expect(page.locator('.settings-pane-desc')).not.toHaveText('')
      const content = page.locator('[data-testid="settings-content"]')
      const contentOverflow = await content.evaluate(el => ({
        scrollW: el.scrollWidth, clientW: el.clientWidth,
      }))
      expect(contentOverflow.scrollW).toBeLessThanOrEqual(contentOverflow.clientW + 1)
    }
  })
}

test('窄窗纵向不足时左栏独立滚动且键盘切换后当前项可见', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 900, height: 460 })
  await openSettings(page)

  const nav = page.locator('.settings-nav')
  const scrollable = await nav.evaluate(el => el.scrollHeight > el.clientHeight)
  expect(scrollable, '视口不足时左栏应可纵向滚动').toBe(true)

  // 聚焦最后一项并回车切换
  const last = page.locator('[data-testid="settings-tab-about"]')
  await last.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="about-pane"]')).toBeVisible()

  const visibility = await page.evaluate(() => {
    const navEl = document.querySelector('.settings-nav') as HTMLElement
    const active = navEl.querySelector('[aria-current="page"]') as HTMLElement
    const navRect = navEl.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    return {
      top: activeRect.top >= navRect.top - 1,
      bottom: activeRect.bottom <= navRect.bottom + 1,
      scrollTop: navEl.scrollTop,
      navScrollTop: navEl.scrollTop,
      contentScrollTop: (document.querySelector('[data-testid="settings-content"]') as HTMLElement).scrollTop,
    }
  })
  expect(visibility.top).toBe(true)
  expect(visibility.bottom).toBe(true)
  expect(visibility.scrollTop).toBeGreaterThan(0)
  expect(visibility.contentScrollTop).toBe(0)
})
