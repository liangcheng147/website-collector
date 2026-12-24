/**
 * UI-05 设置底部操作：外观页只保留正文内取消/应用，其他分区单一底栏关闭；
 * 预览不落盘、应用可重试、取消/关闭/Esc 撤销、切页需确认、嵌套 Esc 只关顶层。
 */
import { test, expect, type Page } from '@playwright/test'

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
      { id: 's1', name: 'A', url: 'https://a.example.org', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00Z', note: '' },
    ]
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories: [], sites, recycleBin: [], tags: [] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': return { ok: true }
          case 'get_settings': return loadSettings()
          case 'set_settings':
            if (localStorage.getItem('mock-fail-save') === '1') throw new Error('disk full')
            localStorage.setItem('mock-settings', JSON.stringify(args.settings))
            return undefined
          case 'get_data_location': return { dir: '/tmp/ui05-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/ui05-data/data.json'
          case 'get_data_usage': return { sites: 1, categories: 0, tags: 0, bytes: 1024 }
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
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  await page.click('[data-testid="btn-settings"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
}

async function readSettings(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mock-settings') || 'null'))
}

test('外观页只有正文内取消/应用，其他分区只有一处底栏关闭', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)

  await expect(page.locator('[data-testid="btn-reset-appearance"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-cancel-appearance"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeVisible()
  // 外观页没有底栏关闭
  await expect(page.locator('[data-testid="settings-footer"]')).toHaveCount(0)
  // 底部按钮顺序：左恢复默认，右取消 + 应用
  const order = await page.evaluate(() => {
    const bar = document.querySelector('.appearance-actions') as HTMLElement
    return Array.from(bar.querySelectorAll('button')).map(b => b.getAttribute('data-testid'))
  })
  expect(order).toEqual(['btn-reset-appearance', 'btn-cancel-appearance', 'btn-apply-appearance'])
  // 右上角关闭保留
  await expect(page.locator('[data-testid="modal-settings"] .n-card-header__close')).toHaveCount(1)

  // 其他分区：只有底栏关闭，没有取消/应用
  for (const key of ['general', 'display', 'list', 'favorites', 'check', 'storage', 'maintenance', 'shortcuts', 'about']) {
    await page.click(`[data-testid="settings-tab-${key}"]`)
    await expect(page.locator('[data-testid="settings-footer"]')).toHaveCount(1)
    await expect(page.locator('[data-testid="settings-footer"] button')).toHaveText('关闭')
    await expect(page.locator('[data-testid="btn-cancel-appearance"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="btn-apply-appearance"]')).toHaveCount(0)
  }
})

test('预览不落盘，未改动时禁用应用，应用后留在本页并写缓存', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeDisabled()

  await page.click('[data-testid="theme-card-harbor"]')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')
  await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeEnabled()
  // 预览期间设置与启动缓存都不变
  expect(await readSettings(page)).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('site-collector-palette'))).toBe('graphite')

  await page.click('[data-testid="btn-apply-appearance"]')
  await expect(page.locator('[data-testid="appearance-msg"]')).toContainText('外观已应用')
  await expect(page.locator('[data-testid="appearance-pane"]')).toBeVisible()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  const saved = await readSettings(page)
  expect(saved).toMatchObject({ palette: 'harbor' })
  expect(await page.evaluate(() => localStorage.getItem('site-collector-palette'))).toBe('harbor')
  // 应用后无未应用改动，按钮再次禁用
  await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeDisabled()
})

test('保存失败保留预览并可重试', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  await page.evaluate(() => localStorage.setItem('mock-fail-save', '1'))
  await page.click('[data-testid="theme-card-iris"]')
  await page.click('[data-testid="btn-apply-appearance"]')
  await expect(page.locator('[data-testid="appearance-msg"]')).toContainText('保存失败')
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'iris')
  expect(await readSettings(page)).toBeNull()

  await page.evaluate(() => localStorage.setItem('mock-fail-save', '0'))
  await page.click('[data-testid="btn-apply-appearance"]')
  await expect(page.locator('[data-testid="appearance-msg"]')).toContainText('外观已应用')
  expect(await readSettings(page)).toMatchObject({ palette: 'iris' })
})

test('取消、右上关闭与 Esc 都撤销未应用预览', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })

  // 取消
  await openSettings(page)
  await page.click('[data-testid="theme-card-paper"]')
  await page.click('[data-testid="btn-cancel-appearance"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
  expect(await readSettings(page)).toBeNull()

  // 右上关闭
  await openSettings(page)
  await page.click('[data-testid="theme-card-paper"]')
  await page.locator('[data-testid="modal-settings"] .n-card-header__close').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')

  // Esc
  await openSettings(page)
  await page.click('[data-testid="theme-card-paper"]')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
})

test('切换分区遇到未应用预览时可选放弃或留在本页', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  await page.click('[data-testid="theme-card-harbor"]')

  await page.click('[data-testid="settings-tab-general"]')
  const dialog = page.locator('.n-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.n-dialog__title')).toContainText('放弃未应用的外观预览')

  // 留在本页
  await dialog.locator('button', { hasText: '留在本页' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-testid="appearance-pane"]')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')

  // 放弃预览并切换
  await page.click('[data-testid="settings-tab-general"]')
  await expect(dialog).toBeVisible()
  await dialog.locator('button', { hasText: '放弃预览并切换' }).click()
  await expect(page.locator('[data-testid="general-pane"]')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
  expect(await readSettings(page)).toBeNull()
})

test('嵌套对话框 Esc 只关顶层', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  // 恢复默认外观会弹确认框
  await page.click('[data-testid="btn-reset-appearance"]')
  const dialog = page.locator('.n-dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await expect(page.locator('[data-testid="appearance-pane"]')).toBeVisible()

  // 设置内嵌面板（备份管理）Esc 只关面板
  await page.click('[data-testid="settings-tab-storage"]')
  await page.click('[data-testid="btn-backup-manager"]')
  await expect(page.locator('[data-testid="backup-manager"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="backup-manager"]')).toBeHidden()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
})

test('恢复默认先确认，取消不影响其他设置', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  await page.click('[data-testid="theme-card-harbor"]')
  await page.click('[data-testid="btn-reset-appearance"]')
  const dialog = page.locator('.n-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('button', { hasText: '取消' }).click()
  await expect(dialog).toBeHidden()
  // 取消恢复默认：预览仍为 harbor，其他设置未改动
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')
  expect(await readSettings(page)).toBeNull()
  await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeEnabled()
})