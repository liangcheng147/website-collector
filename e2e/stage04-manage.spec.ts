/**
 * 阶段 04 管理框架、分类和标签验收。
 */
import { test, expect } from '@playwright/test'
import { bootStage04, openManage, screenshotStage04 } from './stage04-helpers'

async function readLibrary(page: import('@playwright/test').Page) {
  return page.evaluate(() => JSON.parse(localStorage.library ?? '{}'))
}

test('管理页隐藏主页工具栏和侧栏，显示全宽分类表', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await expect(page.locator('.topbar')).toHaveCount(0)
  await expect(page.locator('aside.sidebar')).toHaveCount(0)
  await expect(page.locator('[data-testid="category-table"]')).toBeVisible()
  await expect(page.locator('[data-category-id]')).toHaveCount(5)
  await expect(page.locator('[data-category-id="c1"]')).toContainText('开发')
  await expect(page.locator('[data-name="duplicates"] .tab-count')).toHaveCount(0)
  await expect(page.locator('[data-name="settings"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="manage-settings-open"]')).toHaveAttribute('title', '设置')
  await screenshotStage04(page, 'manage-categories')
})

test('分类搜索保留祖先、空分类筛选、行内重命名与批量添加', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  const search = page.locator('[data-testid="manage-search"] input')
  await search.fill('Vue')
  await expect(page.locator('[data-category-id]')).toHaveCount(3)
  await search.fill('')
  await page.locator('[data-testid="category-filter"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '空分类' }).click()
  await expect(page.locator('[data-category-id]')).toHaveCount(1)

  await page.locator('[data-testid="category-filter"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '全部分类' }).click()
  await page.locator('[data-category-id="c2"]').click()
  await page.locator('[data-category-id="c2"] .row-name').dblclick()
  const edit = page.locator('[data-testid="category-edit-input"] input')
  await edit.fill('前端2')
  await edit.press('Enter')
  await expect(page.locator('[data-category-id="c2"] .row-name')).toHaveText('前端2')

  await page.locator('[data-testid="category-add"]').click()
  await page.locator('[data-testid="category-add-names"] textarea').fill('新分类\n新分类\n')
  await expect(page.locator('[data-testid="category-add-preview"]')).toContainText('可添加 1 个，跳过 2 个')
  await screenshotStage04(page, 'manage-category-add')
  await page.locator('[data-testid="category-add-confirm"]').click()
  await expect(page.locator('[data-category-id]')).toHaveCount(6)
})

test('分类拖拽支持前、子级、后三种位置', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  const source = page.locator('[data-category-id="c4"]')
  const target = page.locator('[data-category-id="c1"]')
  await source.dragTo(target, { targetPosition: { x: 10, y: 2 } })
  await expect(page.locator('[data-category-id]').first()).toHaveAttribute('data-category-id', 'c4')

  await source.dragTo(target, { targetPosition: { x: 10, y: 19 } })
  const padding = await page.locator('[data-category-id="c4"] .name-cell').evaluate(el => (el as HTMLElement).style.paddingLeft)
  expect(padding).toBe('16px')
})

test('分类删除默认移入未分类', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-category-id="c1"] .n-checkbox').click()
  await page.locator('[data-testid="category-batchbar"] button').filter({ hasText: '删除' }).click()
  await page.locator('[data-testid="category-delete-confirm"]').click()
  const data = await readLibrary(page)
  expect(data.categories.some((c: { id: string }) => c.id === 'c1')).toBe(false)
  expect(data.sites.filter((s: { categoryId: string | null }) => !s.categoryId).length).toBeGreaterThan(0)
})

test('分类删除可移到指定分类', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-category-id="c4"] .n-checkbox').click()
  await page.locator('[data-testid="category-batchbar"] button').filter({ hasText: '删除' }).click()
  await page.locator('[data-testid="category-delete-mode"] .n-radio-button').filter({ hasText: '移到指定分类' }).click()
  await page.locator('[data-testid="category-delete-target"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '开发' }).click()
  await page.locator('[data-testid="category-delete-confirm"]').click()
  const data = await readLibrary(page)
  expect(data.categories.some((c: { id: string }) => c.id === 'c4')).toBe(false)
  expect(data.sites.filter((s: { categoryId: string | null }) => s.categoryId === 'c1').length).toBeGreaterThan(0)
})

test('分类删除可连同网站删除', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-category-id="c1"] .n-checkbox').click()
  await page.locator('[data-testid="category-batchbar"] button').filter({ hasText: '删除' }).click()
  await page.locator('[data-testid="category-delete-mode"] .n-radio-button').filter({ hasText: '连同网站删除' }).click()
  await page.locator('[data-testid="category-delete-confirm"]').click()
  const data = await readLibrary(page)
  expect(data.categories.some((c: { id: string }) => c.id === 'c1')).toBe(false)
  expect(data.recycleBin.length).toBeGreaterThan(0)
})

test('标签表排序、颜色、重名合并与批量删除', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-name="tags"]').click()
  await expect(page.locator('[data-testid="tag-table"]')).toBeVisible()
  await screenshotStage04(page, 'manage-tags')
  await expect(page.locator('[data-tag-name]').first()).toHaveAttribute('data-tag-name', '框架')

  await page.locator('[data-tag-name="前端"] .tag-color-dot').click()
  await page.locator('.n-dropdown-option').filter({ hasText: '红' }).click()
  await expect(page.locator('[data-tag-name="前端"] .tag-color-dot')).toHaveClass(/tag-color-red/)

  await page.locator('[data-tag-name="框架"]').click()
  await page.locator('[data-tag-name="框架"] .row-name').dblclick()
  const edit = page.locator('[data-testid="tag-edit-input"] input')
  await edit.fill('前端')
  await edit.press('Enter')
  await page.locator('.n-dialog').last().getByRole('button', { name: '合并' }).click()
  await expect(page.locator('[data-tag-name="框架"]')).toHaveCount(0)
  const data = await readLibrary(page)
  expect(data.tags).not.toContain('框架')
  expect(data.sites.every((s: { tags: string[] }) => !s.tags.includes('框架'))).toBe(true)

  await page.locator('[data-tag-name="工具"] .n-checkbox').click()
  await page.locator('[data-testid="tag-batchbar"] button').filter({ hasText: '删除' }).click()
  await page.locator('[data-testid="tag-delete-confirm-check"]').click()
  await page.locator('[data-testid="tag-delete-confirm"]').click()
  await expect(page.locator('[data-tag-name="工具"]')).toHaveCount(0)
})

test('独立标签跨刷新保留，未使用筛选可清理', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-name="tags"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '未使用' }).click()
  await expect(page.locator('[data-tag-name="独立"]')).toBeVisible()

  await page.reload()
  await page.waitForLoadState('networkidle')
  await openManage(page)
  await expect(page.locator('[data-name="tags"]')).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '未使用' }).click()
  await expect(page.locator('[data-tag-name="独立"]')).toBeVisible()

  await page.locator('[data-testid="tag-clean-unused"]').click()
  await page.locator('.n-dialog button').filter({ hasText: '删除' }).click()
  await expect(page.locator('[data-tag-name="独立"]')).toHaveCount(0)
})

test('管理页记住模块、Ctrl+F、Esc 返回并恢复主页滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-name="tags"]').click()
  await page.reload()
  await page.waitForLoadState('networkidle')
  await openManage(page)
  await expect(page.locator('[data-name="tags"]')).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Control+f')
  await expect(page.locator('[data-testid="manage-search"] input')).toBeFocused()
  await page.locator('[data-testid="manage-search"] input').fill('框架')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="manage-search"] input')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(page.locator('.topbar')).toBeVisible()

  await page.locator('.content').evaluate(el => { el.scrollTop = 200 })
  await openManage(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('.topbar')).toBeVisible()
  const top = await page.locator('.content').evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(100)
})

test('链接健康页可用，齿轮直达全局设置并回到原页', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage04(page)
  await openManage(page)
  await page.locator('[data-name="health"]').click()
  await expect(page.locator('[data-testid="health-table"]')).toBeVisible()
  await expect(page.locator('[data-testid="health-table"] tbody tr[data-site-id]')).not.toHaveCount(0)
  await screenshotStage04(page, 'manage-health')

  await page.locator('[data-testid="manage-settings-open"]').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await screenshotStage04(page, 'manage-settings')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="modal-settings"]')).toHaveCount(0)
  // 设置关闭后仍在链接健康页，结果保留，焦点回到齿轮
  await expect(page.locator('[data-name="health"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-testid="health-table"]')).toBeVisible()
  await expect(page.locator('[data-testid="manage-settings-open"]')).toBeFocused()
})

test('标签/重复链接/链接健康页打开设置再 Esc 后保持页签、搜索与结果', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await bootStage04(page)
  await openManage(page)

  // 标签页：搜索 框架 → 设置 → Esc → 结果保留
  await page.locator('[data-name="tags"]').click()
  const tagSearch = page.locator('[data-testid="manage-search"] input')
  await tagSearch.fill('框架')
  await expect(page.locator('[data-tag-name]')).toHaveCount(1)
  await page.locator('[data-testid="manage-settings-open"]').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-tag-name="框架"]')).toBeVisible()
  await expect(tagSearch).toHaveValue('框架')
  await expect(page.locator('[data-testid="manage-settings-open"]')).toBeFocused()

  // 重复链接页
  await page.locator('[data-name="duplicates"]').click()
  await expect(page.locator('[data-name="duplicates"]')).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-testid="manage-settings-open"]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-name="duplicates"]')).toHaveAttribute('aria-selected', 'true')

  // 链接健康页
  await page.locator('[data-name="health"]').click()
  await expect(page.locator('[data-testid="health-table"]')).toBeVisible()
  await page.locator('[data-testid="manage-settings-open"]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-name="health"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-testid="health-table"]')).toBeVisible()
})
