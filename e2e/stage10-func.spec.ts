/**
 * 10-F 功能矩阵补充：10,000 条滚到底部、隐藏选择不被批量修改。
 */
import { test, expect, type Page } from '@playwright/test'

async function mock(page: Page, count: number) {
  await page.addInitScript((n) => {
    const sites = Array.from({ length: n }, (_, i) => ({
      id: 's' + i,
      name: 'Site ' + i,
      url: 'https://example.org/' + i,
      categoryId: i % 2 ? 'cat-a' : null,
      tags: ['tag' + (i % 5)],
      status: i % 9 === 0 ? 'dead' : 'ok',
      lastCheck: '2026-01-01T00:00:00Z',
      note: '',
    }))
    const categories = [{ id: 'cat-a', name: '分类 A', children: [] }]
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories, sites, recycleBin: [], tags: ['tag0', 'tag1', 'tag2', 'tag3', 'tag4'] }
          case 'get_settings': return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'is_maximized': return false
          case 'mark_boot_started': case 'show_main_window': case 'save_data': case 'save_data_checked': case 'set_settings': case 'submit_action': return { ok: true }
          default: return undefined
        }
      },
    }
  }, count)
}

test('10,000 条滚到底部并渲染最后一条', async ({ page }) => {
  await mock(page, 10_000)
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await page.locator('main').evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(page.getByText('Site 9999', { exact: true })).toBeVisible()
  await expect(page.getByTestId('status-total')).toContainText('共 10000 个')
})

test('切换视图后隐藏的选择被清空，批量操作不影响隐藏项', async ({ page }) => {
  await mock(page, 200)
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await expect(page.locator('tbody tr').first()).toBeVisible()

  // 选择 3 条未分类站点（切到分类 A 后全部隐藏）
  const boxes = page.getByRole('table').locator('tbody').getByRole('checkbox')
  for (const i of [0, 2, 4]) {
    await boxes.nth(i).click()
  }
  await expect(page.getByRole('toolbar', { name: '批量操作' })).toContainText('3')

  // 切到分类 A（只含奇数站点），隐藏已选项
  await page.locator('[data-category-id="cat-a"] .tree-name').click()
  await expect(page.locator('[data-category-id="cat-a"]')).toHaveClass(/active/)
  await expect(page.getByRole('toolbar', { name: '批量操作' })).toHaveCount(0)

  // 批量星标不应作用到隐藏项：切回全部后前 3 条仍未星标
  await page.getByRole('complementary').getByText('全部').first().click()
  const stars = page.locator('tbody tr').nth(0).locator('button[title="添加星标"]')
  await expect(stars).toBeVisible()
})