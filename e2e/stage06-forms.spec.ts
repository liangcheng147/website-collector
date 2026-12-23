/**
 * 阶段 06 表单、文件交换、弹窗与撤销验收。
 */
import { test, expect, type Page } from '@playwright/test'
import { bootStage06 } from './stage06-helpers'

async function readLibrary(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.library ?? '{}'))
}
async function openAdd(page: Page) {
  await page.click('[data-testid="btn-add"]')
  await expect(page.locator('[data-testid="modal-add-edit"]')).toBeVisible()
}
async function saveAdd(page: Page) {
  await page.locator('[data-testid="modal-add-edit"]').getByRole('button', { name: '保存', exact: true }).click()
}

test('单个添加自动补全 https、星标并保存', async ({ page }) => {
  await bootStage06(page)
  await openAdd(page)
  await page.locator('[data-testid="input-name"] input').fill('Test')
  await page.locator('[data-testid="input-url"] input').fill('example.dev')
  await page.locator('[data-testid="input-star"]').click()
  await saveAdd(page)
  await expect(page.locator('[data-testid="modal-add-edit"]')).toBeHidden()
  const data = await readLibrary(page)
  const site = data.sites.find((s: { name: string }) => s.name === 'Test')
  expect(site.url).toBe('https://example.dev')
  expect(site.starred).toBe(true)
})

test('批量添加识别 Markdown 名称并预览有效/无效', async ({ page }) => {
  await bootStage06(page)
  await openAdd(page)
  await page.getByRole('tab', { name: '批量添加' }).click()
  await page.locator('[data-testid="batch-input"] textarea').fill('[A](https://a.dev)\nhttps://b.dev\nbad')
  await expect(page.locator('[data-testid="batch-preview"]')).toContainText('可添加 2 条')
  await expect(page.locator('[data-testid="batch-preview"]')).toContainText('无效 1 条')
  await saveAdd(page)
  await expect(page.locator('[data-testid="modal-add-edit"]')).toBeHidden()
  const data = await readLibrary(page)
  expect(data.sites.some((s: { name: string }) => s.name === 'A')).toBe(true)
  expect(data.sites).toHaveLength(5)
})

test('连续添加保存后清空并保留分类标签', async ({ page }) => {
  await bootStage06(page)
  await openAdd(page)
  await page.locator('[data-testid="continuous"]').click()
  await page.locator('[data-testid="input-name"] input').fill('Continuous')
  await page.locator('[data-testid="input-url"] input').fill('https://continuous.dev')
  await saveAdd(page)
  await expect(page.locator('[data-testid="modal-add-edit"]')).toBeVisible()
  await expect(page.locator('[data-testid="input-url"] input')).toHaveValue('')
  await expect(page.locator('[data-testid="input-name"] input')).toHaveValue('')
  await expect(page.locator('[data-testid="continuous"]')).toHaveClass(/n-checkbox--checked/)
})

test('CSV 导入预览逐条选择并确认写入', async ({ page }) => {
  await bootStage06(page)
  await page.click('[data-testid="btn-more"]')
  await page.click('[data-testid="btn-import-export"]')
  await page.getByRole('button', { name: '导入 CSV' }).click()
  await expect(page.locator('[data-testid="csv-table"]')).toBeVisible()
  await expect(page.locator('[data-testid="csv-table"] tbody tr')).toHaveCount(2)
  await page.getByTestId('csv-import-confirm').click()
  await expect(page.locator('[data-testid="modal-import-export"]')).toBeHidden()
  const data = await readLibrary(page)
  expect(data.sites).toHaveLength(5)
  expect(data.sites.some((s: { name: string }) => s.name === 'CSV A')).toBe(true)
})

test('导出 CSV 按范围调用 Rust 命令', async ({ page }) => {
  await bootStage06(page)
  await page.click('[data-testid="btn-more"]')
  await page.click('[data-testid="btn-import-export"]')
  await page.getByRole('tab', { name: '导出' }).click()
  await page.getByRole('button', { name: '导出 CSV' }).click()
  await expect.poll(async () => page.evaluate(() => (window as any).__exportCsv.length)).toBe(1)
  const calls = await page.evaluate(() => (window as any).__exportCsv)
  expect(calls[0].count).toBe(3)
})

test('移动分类支持搜索、双击确认', async ({ page }) => {
  await bootStage06(page)
  await page.locator('.site-table tbody tr').first().locator('.n-checkbox').click()
  await page.getByRole('button', { name: /移动分类/ }).click()
  await expect(page.locator('[data-testid="modal-pick-category"]')).toBeVisible()
  const search = page.locator('[data-testid="pick-category-search"] input')
  await search.fill('生活')
  await page.locator('[data-testid="pick-category-list"] .pick-row').filter({ hasText: '生活' }).dblclick()
  await expect(page.locator('[data-testid="modal-pick-category"]')).toBeHidden()
  await expect(page.locator('.site-table tbody tr').first()).toContainText('生活')
})

test('恢复回收站站点需确认', async ({ page }) => {
  await bootStage06(page)
  await page.locator('.site-table tbody tr').first().click({ button: 'right' })
  await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '删除' }).click()
  await page.getByRole('complementary').getByText('回收站').click()
  await page.getByRole('button', { name: '恢复', exact: true }).first().click()
  await expect(page.locator('.n-dialog')).toBeVisible()
  await expect(page.locator('.n-dialog').getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await page.locator('.n-dialog').getByRole('button', { name: '恢复', exact: true }).click()
  await expect(page.getByText('回收站为空')).toBeVisible()
})

test('删除后可按 Ctrl+Z 撤销', async ({ page }) => {
  await bootStage06(page)
  await page.locator('.site-table tbody tr').first().click({ button: 'right' })
  await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '删除' }).click()
  await expect(page.getByRole('contentinfo')).toContainText('共 2 个')
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('contentinfo')).toContainText('共 3 个')
})

test('批量删除工具栏、快捷键、菜单统一确认并支持撤销', async ({ page }) => {
  await bootStage06(page)
  const rows = page.locator('.site-table tbody tr')
  await rows.nth(0).locator('button[title="添加星标"]').click()
  await expect(rows.nth(0).locator('button[title="取消星标"]')).toBeVisible()
  await rows.nth(0).locator('.n-checkbox').click()
  await rows.nth(1).locator('.n-checkbox').click()
  await expect(page.getByText('已选 2 项').first()).toBeVisible()

  // 工具栏入口
  await page.getByRole('button', { name: '删除所选', exact: true }).click()
  let dialog = page.locator('.n-dialog')
  await expect(dialog).toContainText('2 个网站')
  await expect(dialog).toContainText('1 个已加星标')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  // Delete 快捷键入口
  await page.keyboard.press('Delete')
  dialog = page.locator('.n-dialog')
  await expect(dialog).toContainText('2 个网站')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()

  // 行尾菜单入口
  await rows.nth(0).locator('.row-more').click()
  await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '删除' }).click()
  dialog = page.locator('.n-dialog')
  await expect(dialog).toContainText('2 个网站')
  await expect(dialog).toContainText('1 个已加星标')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '移入回收站', exact: true }).click()
  await expect(page.getByRole('contentinfo')).toContainText('共 1 个')
  await expect(page.getByText(/Ctrl\+Z/).first()).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('contentinfo')).toContainText('共 3 个')
})

test('清空回收站、彻底删除与清除访问历史默认焦点在取消', async ({ page }) => {
  await bootStage06(page)
  await page.locator('.site-table tbody tr').first().click({ button: 'right' })
  await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '删除' }).click()
  await page.getByRole('complementary').getByText('回收站').click()

  await page.getByRole('button', { name: '彻底删除', exact: true }).first().click()
  let dialog = page.locator('.n-dialog')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: '清空回收站', exact: true }).click()
  dialog = page.locator('.n-dialog')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.locator('[data-testid="btn-settings"]').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await page.locator('[data-testid="modal-settings"]').getByText('数据存储', { exact: true }).click()
  await page.getByRole('button', { name: '清除访问记录', exact: true }).click()
  dialog = page.locator('.n-dialog')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('add modal fits 900x600 and 1200x800', async ({ page }) => {
  await bootStage06(page)
  for (const size of [{ width: 900, height: 600 }, { width: 1200, height: 800 }]) {
    await page.setViewportSize(size)
    await openAdd(page)
    const box = await page.locator('[data-testid="modal-add-edit"]').boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeLessThanOrEqual(Math.ceil(size.width * 0.92) + 1)
    expect(box!.height).toBeLessThanOrEqual(Math.ceil(size.height * 0.9) + 1)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="modal-add-edit"]')).toBeHidden()
  }
})