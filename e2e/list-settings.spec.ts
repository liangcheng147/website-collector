/**
 * 03B 列表显示设置合并验收：表头快捷菜单与「设置 → 列表与显示」共享同一布局，
 * 恢复表格布局不影响侧栏宽度与排序。仅模拟数据。
 */
import { test, expect } from '@playwright/test'
import { bootStage03, mockStage03 } from './stage03-helpers'

async function openHeaderMenu(page: import('@playwright/test').Page) {
  await page.locator('th.controls button[title="列表设置"]').click()
  await expect(page.locator('.column-menu')).toBeVisible()
}

async function setDensity(page: import('@playwright/test').Page, label: string) {
  await page.locator('.column-menu .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: label }).click()
}

test('表头快捷菜单与设置页共享布局，恢复表格布局不动侧栏与排序', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 60 })

  // 侧栏宽度 190 → 240
  const resizer = page.locator('[data-testid="sidebar-resizer"]')
  await resizer.focus()
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await expect(resizer).toHaveAttribute('aria-valuenow', '240')

  // 名称列降序
  await page.locator('th', { hasText: '名称' }).click()
  await page.locator('th', { hasText: '名称' }).click()
  await expect(page.locator('th', { hasText: '名称' })).toHaveAttribute('aria-sort', 'descending')

  // 表头快捷菜单：隐藏备注列 + 紧凑
  await openHeaderMenu(page)
  await page.locator('.column-menu .n-checkbox').filter({ hasText: '备注' }).click()
  await setDensity(page, '紧凑')
  await page.keyboard.press('Escape')
  await expect(page.locator('th', { hasText: '备注' })).toHaveCount(0)
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'compact')

  // 刷新后保留布局（排序为会话内状态，不随设置持久化）
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('th', { hasText: '备注' })).toHaveCount(0)
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'compact')
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', '240')
  await page.locator('th', { hasText: '名称' }).click()
  await page.locator('th', { hasText: '名称' }).click()
  await expect(page.locator('th', { hasText: '名称' })).toHaveAttribute('aria-sort', 'descending')

  // 从表头「完整列表设置…」进入设置，状态一致
  await openHeaderMenu(page)
  await page.locator('[data-testid="btn-full-list-settings"]').click()
  await expect(page.locator('[data-testid="list-pane"]')).toBeVisible()
  await expect(page.locator('[data-testid="settings-density"]')).toContainText('紧凑')
  await expect(page.locator('[data-testid="settings-col-note"]')).not.toBeChecked()

  // 恢复表格布局：备注重现、行高恢复；侧栏与排序不变
  await page.locator('[data-testid="btn-reset-layout"]').click()
  await expect(page.locator('[data-testid="settings-density"]')).toContainText('标准')
  await expect(page.locator('[data-testid="settings-col-note"]')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.locator('th', { hasText: '备注' })).toBeVisible()
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'standard')
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', '240')
  await expect(page.locator('th', { hasText: '名称' })).toHaveAttribute('aria-sort', 'descending')

  // 设置页隐藏备注 + 紧凑，表头快捷菜单状态一致
  await page.locator('[data-testid="btn-settings"]').click()
  await page.locator('[data-testid="settings-tab-list"]').click()
  await page.locator('[data-testid="settings-col-note"]').click()
  await page.locator('[data-testid="settings-density"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '紧凑' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('th', { hasText: '备注' })).toHaveCount(0)
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'compact')
  await openHeaderMenu(page)
  await expect(page.locator('.column-menu .n-checkbox').filter({ hasText: '备注' })).not.toHaveClass(/n-checkbox--checked/)
  await expect(page.locator('.column-menu .n-base-selection')).toContainText('紧凑')

  // 只恢复排序：表格布局不变
  await page.locator('[data-testid="btn-reset-table-layout"]').click()
  await page.keyboard.press('Escape')
  await page.locator('[data-testid="btn-settings"]').click()
  await page.locator('[data-testid="settings-tab-list"]').click()
  await page.locator('[data-testid="btn-reset-sort"]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('th', { hasText: '名称' })).toHaveAttribute('aria-sort', 'none')
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'standard')
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', '240')

  // 只恢复侧栏宽度：其他不变
  await page.locator('[data-testid="btn-settings"]').click()
  await page.locator('[data-testid="settings-tab-list"]').click()
  await page.locator('[data-testid="btn-reset-sidebar"]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', '190')
  await expect(page.locator('.site-table')).toHaveAttribute('data-density', 'standard')
})

test('空库没有表头时仍能从全局设置到达所有列表控件', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await mockStage03(page, { siteCount: 0 })
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toContainText('共 0 个')
  await expect(page.locator('th.controls button[title="列表设置"]')).toBeHidden()

  await page.locator('[data-testid="btn-settings"]').click()
  await page.locator('[data-testid="settings-tab-list"]').click()
  for (const id of ['settings-density', 'settings-col-note', 'settings-col-name', 'btn-reset-layout', 'btn-reset-sidebar', 'btn-reset-sort']) {
    await expect(page.locator(`[data-testid="${id}"]`)).toBeVisible()
  }
  await expect(page.locator('[data-testid="settings-col-name"]')).toHaveClass(/n-checkbox--disabled/)
})