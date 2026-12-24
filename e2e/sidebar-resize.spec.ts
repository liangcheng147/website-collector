/**
 * Sidebar resize E2E: drag handle adjusts width and persists across reload.
 */
import { test, expect, Page } from '@playwright/test'

async function mockInvoke(page: Page) {
  await page.addInitScript(() => {
    ;(window as any).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            return { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
          case 'get_settings':
            return {
              theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
              autoCheckUpdate: false, autoFetchFavicon: true, autoCheck: false, checkInterval: 0,
              checkScope: 'all', retryCount: 1, concurrency: 3,
            }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data':
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: '/tmp', isFallback: false }
          case 'check_connectivity_cmd': return true
          default: return undefined
        }
      },
    }
  })
}

test.beforeEach(async ({ page }) => {
  await mockInvoke(page)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
})

test('拖动分割线加宽侧栏并在刷新后保留', async ({ page }) => {
  const handle = page.locator('[data-testid="sidebar-resizer"]')
  await expect(handle).toHaveAttribute('aria-valuenow', '190')

  const box = (await handle.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 90, y, { steps: 5 })
  await page.mouse.up()

  const stored = await page.evaluate(() => localStorage.getItem('site-collector-sidebar-width'))
  expect(Number(stored)).toBeGreaterThanOrEqual(250)
  await expect(handle).toHaveAttribute('aria-valuenow', String(Number(stored)))

  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', String(Number(stored)))
})

test('双击分割线复位为 190', async ({ page }) => {
  const handle = page.locator('[data-testid="sidebar-resizer"]')
  await handle.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', '200')
  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '190')
})
