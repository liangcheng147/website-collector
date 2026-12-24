/**
 * UI-01 检测范围选择器：宽度、菜单不截断、不越窗、键盘可选。
 */
import { test, expect, type Page } from '@playwright/test'

async function mock(page: Page) {
  await page.addInitScript(() => {
    const sites = Array.from({ length: 8 }, (_, i) => ({
      id: 's' + i, name: 'Site ' + i, url: 'https://example.org/' + i,
      categoryId: i % 2 ? 'c1' : null, tags: [], status: 'unknown', lastCheck: null, note: '',
    }))
    const categories = [{ id: 'c1', name: '分类', children: [] }]
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories, sites, recycleBin: [], tags: [] }
          case 'get_settings': return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'is_maximized': return false
          case 'mark_boot_started': case 'show_main_window': case 'save_data': case 'save_data_checked': case 'set_settings': case 'submit_action': return undefined
          default: return undefined
        }
      },
    }
  })
}

for (const size of [{ width: 1200, height: 800 }, { width: 900, height: 600 }]) {
  test(`检测范围选择器在 ${size.width}x${size.height} 不截断`, async ({ page }) => {
    await mock(page)
    await page.setViewportSize(size)
    await page.goto('/')
    await expect(page.locator('tbody tr').first()).toBeVisible()
    const select = page.getByTestId('check-scope')
    const box = await select.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThanOrEqual(120)
    expect(box!.height).toBeGreaterThanOrEqual(28)

    await select.locator('.n-base-selection').click()
    const menu = page.locator('.n-base-select-menu')
    await expect(menu).toBeVisible()
    // 等待展开过渡结束，避免 scale 动画期间测到变换后的尺寸
    await expect(menu).not.toHaveClass(/enter-active|leave-active/, { timeout: 5000 })
    const menuMetrics = await menu.evaluate(el => ({
      width: el.getBoundingClientRect().width,
      right: el.getBoundingClientRect().right,
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }))
    expect(menuMetrics.width).toBeGreaterThanOrEqual(144)
    expect(menuMetrics.right).toBeLessThanOrEqual(size.width + 1)

    const options = page.locator('.n-base-select-menu .n-base-select-option')
    const count = await options.count()
    expect(count).toBeGreaterThanOrEqual(5)
    for (let i = 0; i < count; i++) {
      const text = options.nth(i).locator('.n-base-select-option__content')
      const metrics = await text.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1)
    }

    // 键盘选择「长期未检测」
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(select).toContainText('长期未检测')
    // 选中项文字在触发器内不得被裁切
    const labelMetrics = await select.locator('.n-base-selection-label').evaluate(el => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }))
    expect(labelMetrics.scroll).toBeLessThanOrEqual(labelMetrics.client + 1)
    // 窄窗优先压缩搜索区，但搜索框仍可用
    const searchBox = await page.getByPlaceholder(/搜索名称/).boundingBox()
    expect(searchBox).not.toBeNull()
    expect(searchBox!.width).toBeGreaterThanOrEqual(80)
  })
}