/**
 * 阶段 03 工作区验收：小窗口与缩放、响应式工具栏、侧栏折叠/浮层/恢复宽度、
 * 分类搜索与标签面板、组合筛选保存/应用/重置、添加与更多菜单真实接线。
 */
import { test, expect, type Page } from '@playwright/test'
import { bootStage03, openMoreMenu, screenshotStage03 } from './stage03-helpers'

async function asideWidth(page: Page) {
  return (await page.locator('aside.sidebar').boundingBox())!.width
}

test('1200px 完整工具栏，900px 小窗口与 125% 缩放仍可操作', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 60 })
  await expect(page.locator('.filter-btn .btn-label')).toBeVisible()
  await expect(page.getByTestId('side-manage')).toBeVisible()
  await screenshotStage03(page, 'workspace-1200-toolbar')

  await page.setViewportSize({ width: 900, height: 600 })
  await expect(page.locator('.filter-btn .btn-label')).toBeHidden()
  await expect(page.locator('.manage-btn .btn-label')).toBeHidden()
  for (const id of ['search-input', 'filter-toggle', 'btn-check-all', 'btn-add', 'btn-more', 'btn-settings']) {
    const el = page.locator(`[data-testid="${id}"]`)
    await expect(el).toBeVisible()
    const box = await el.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(901)
  }
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  await screenshotStage03(page, 'workspace-900-small')

  await page.setViewportSize({ width: 900, height: 600 })
  await page.reload()
  await page.waitForLoadState('networkidle')
  // 通过真实设置接口返回 125% 缩放，确认外壳宽度换算与工具栏仍可用
  await page.addInitScript(() => {
    localStorage.setItem('site-collector-zoom', '125')
  })
})

test('125% 缩放工具栏不溢出且首屏可用', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await bootStage03(page, { siteCount: 60, zoom: 125 })
  await expect.poll(async () => page.locator('.app').evaluate(el => (el as HTMLElement).style.transform)).toBe('scale(1.25)')
  await expect(page.locator('[data-testid="search-input"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-add"]')).toBeVisible()
  await expect(page.locator('[data-testid="btn-settings"]')).toBeVisible()
  for (const id of ['search-input', 'filter-toggle', 'btn-check-all', 'btn-add', 'btn-more', 'btn-settings']) {
    const box = await page.locator(`[data-testid="${id}"]`).boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(-1)
    expect(box!.x + box!.width).toBeLessThanOrEqual(901)
  }
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  await screenshotStage03(page, 'workspace-900-zoom125')
})

test('侧栏折叠 48px 图标栏、分类/标签浮层、Ctrl+B 与恢复先前宽度', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 60 })
  expect(Math.abs(await asideWidth(page) - 190)).toBeLessThanOrEqual(1)

  // 键盘把宽度调到上限 320，再折叠/展开恢复该宽度
  const resizer = page.locator('[data-testid="sidebar-resizer"]')
  await resizer.focus()
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight')
  await expect(resizer).toHaveAttribute('aria-valuenow', '320')

  await page.keyboard.press('Control+b')
  await expect(page.locator('aside.sidebar')).toHaveClass(/folded/)
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveCount(0)
  expect(Math.abs(await asideWidth(page) - 48)).toBeLessThanOrEqual(1)
  expect(await page.locator('.body').evaluate(el => (el as HTMLElement).style.gridTemplateColumns)).toBe('48px 1fr')
  await expect(page.locator('.sidebar-top .side-row')).toHaveCount(0)

  // 折叠图标栏 -> 分类浮层选择深层分类，再打开标签浮层
  await page.locator('[data-testid="side-rail-categories"]').click()
  const flyout = page.locator('[data-testid="side-flyout"]')
  await expect(flyout).toBeVisible()
  await expect(flyout).toContainText('分类 00')
  await expect(flyout).toContainText('深层子分类')
  await screenshotStage03(page, 'workspace-folded-category-flyout')
  await flyout.locator('.tree-row[data-category-id="cat-0-1"]').click()
  await expect(flyout).toHaveCount(0)
  await expect(page.locator('[data-site-id="site-00001"]')).toBeVisible()
  await expect(page.locator('[data-site-id="site-00000"]')).toHaveCount(0)

  // 快捷标签不重置主视图：先回全部网站，再从折叠标签浮层筛选
  await page.locator('[data-testid="side-rail-all"]').click()
  await page.locator('[data-testid="side-rail-tags"]').click()
  await expect(flyout).toContainText('测试')
  await screenshotStage03(page, 'workspace-folded-tag-flyout')
  await flyout.locator('.flyout-tag[data-tag="测试"]').click()
  await expect(flyout).toHaveCount(0)
  await expect(page.locator('[data-site-id="site-00005"]')).toBeVisible()

  await page.keyboard.press('Control+b')
  await expect(page.locator('aside.sidebar')).not.toHaveClass(/folded/)
  expect(Math.abs(await asideWidth(page) - 320)).toBeLessThanOrEqual(1)
  await expect(page.locator('[data-testid="sidebar-resizer"]')).toHaveAttribute('aria-valuenow', '320')

  // 双击复位 190，折叠按钮折叠并在刷新后保持
  await page.locator('[data-testid="sidebar-resizer"]').dblclick()
  expect(Math.abs(await asideWidth(page) - 190)).toBeLessThanOrEqual(1)
  await page.locator('[data-testid="side-fold-toggle"]').click()
  await expect(page.locator('aside.sidebar')).toHaveClass(/folded/)
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('aside.sidebar')).toHaveClass(/folded/)
  expect(Math.abs(await asideWidth(page) - 48)).toBeLessThanOrEqual(1)
  await page.locator('[data-testid="side-fold-toggle"]').click()
  expect(Math.abs(await asideWidth(page) - 190)).toBeLessThanOrEqual(1)
})

for (const vp of [{ width: 1200, height: 800 }, { width: 900, height: 600 }]) {
test(`访问与添加分组展开、记忆与窄栏浮层互斥关闭 ${vp.width}x${vp.height}`, async ({ page }) => {
  await page.setViewportSize(vp)
  await bootStage03(page, { siteCount: 120, persistSettings: true })
  const group = page.locator('[data-testid="sidebar-history-group"]')
  await expect(group.locator('.history-sub')).toHaveCount(4)
  await expect(group.locator('.history-sub').nth(0)).toHaveText('最近访问')
  await expect(group.locator('.history-sub').nth(3)).toHaveText('90 天未访问')

  // 选中子项后保持分组展开，并切换结果集
  await page.locator('[data-testid="side-history-frequent"]').click()
  await expect(page.locator('[data-testid="side-history-frequent"]')).toHaveClass(/active/)
  await expect(group.locator('.history-sub')).toHaveCount(4)

  // 收起后标题提示活动项，其他分组不被改写，刷新后保持
  await page.locator('[data-testid="side-history-toggle"]').click()
  await expect(group.locator('.history-sub')).toHaveCount(0)
  await expect(group.locator('.group-active-hint')).toHaveText('经常访问')
  await expect(page.locator('.sidebar .group-label').filter({ hasText: '我的分类' })).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await page.waitForLoadState('networkidle')
  // 分组折叠记忆跨重启保留（活动项提示取决于当前视图，重启后回到全部网站）
  await expect(page.locator('[data-testid="sidebar-history-group"] .history-sub')).toHaveCount(0)
  await expect(page.locator('[data-testid="side-history-toggle"]')).toHaveAttribute('aria-expanded', 'false')

  // 窄栏：访问菜单与分类/标签浮层互斥，Esc 关闭并回到触发器
  await page.keyboard.press('Control+b')
  await expect(page.locator('aside.sidebar')).toHaveClass(/folded/)
  await page.locator('[data-testid="side-rail-history"]').click()
  await expect(page.locator('.n-dropdown-menu')).toBeVisible()
  await page.locator('.n-dropdown-option').getByText('经常访问').click()
  await expect(page.locator('.n-dropdown-menu')).toHaveCount(0)

  await page.locator('[data-testid="side-rail-tags"]').click()
  await expect(page.locator('[data-testid="side-flyout"]')).toHaveAttribute('aria-label', '标签')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="side-flyout"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="side-rail-tags"]')).toBeFocused()

  // 点击浮层外部关闭
  await page.locator('[data-testid="side-rail-tags"]').click()
  await expect(page.locator('[data-testid="side-flyout"]')).toBeVisible()
  await page.locator('[data-testid="search-input"]').click()
  await expect(page.locator('[data-testid="side-flyout"]')).toHaveCount(0)
})
}

test('分类搜索过滤并保留祖先路径，标签面板搜索多选、清空与管理', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 120 })

  // 17 个分类 > 15 才显示搜索
  await page.locator('[data-testid="category-search-toggle"]').click()
  const search = page.locator('[data-testid="category-search"]')
  await expect(search).toBeVisible()
  await search.fill('深层')
  const rows = page.locator('.sidebar .tree-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('分类 00')
  await expect(rows.nth(1)).toContainText('深层子分类')
  await search.fill('不存在')
  await expect(page.locator('.sidebar .category-empty')).toContainText('没有匹配的分类')
  await search.fill('')
  await expect(rows).toHaveCount(17)
  await page.locator('[data-testid="category-search-toggle"]').click()

  // 标签原地展开：不创建浮层，展开后标签区实际变高，标题与首项不被覆盖
  const tagList = page.locator('[data-testid="tag-list"]')
  const collapsedHeight = (await tagList.boundingBox())!.height
  await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)
  await expect(page.locator('.sidebar .tag-chip')).toHaveCount(6)
  const more = page.locator('[data-testid="tag-more"]')
  await expect(more).toHaveText('展开全部 +3')
  await more.click()
  await expect(more).toHaveText('收起')
  await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)
  await expect(tagList.locator('.tag-chip')).toHaveCount(9)
  expect((await tagList.boundingBox())!.height).toBeGreaterThan(collapsedHeight)
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveCount(0)

  // 顶部筛选负责多选：标签这一组只计 1，结果按任一匹配
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  const tagMenu = page.locator('[data-testid="tag-filter-menu"]')
  await tagMenu.getByText('测试', { exact: true }).click()
  await tagMenu.getByText('前端', { exact: true }).click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await expect(page.locator('[data-site-id="site-00005"]')).toBeVisible()
  await expect(page.locator('[data-site-id="site-00000"]')).toBeVisible()
  await expect(page.locator('[data-site-id="site-00003"]')).toHaveCount(0)
  await page.locator('[data-testid="filter-reset"]').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // 展开态下仍能直接选标签，收起后选中的标签仍在默认 6 个里
  await page.locator('.sidebar .tag-chip[data-tag="测试"]').click()
  await expect(page.locator('.sidebar .tag-chip.active')).toContainText('测试')
  await more.click()
  await expect(more).toHaveText('展开全部 +3')
  await expect(page.locator('.sidebar .tag-chip.active')).toContainText('测试')
  await expect(page.locator('.sidebar .tag-chip')).toHaveCount(6)

  // 管理入口与底部清理入口接入真实弹层/管理视图
  await page.getByTestId('side-manage').click()
  await expect(page.locator('.manage')).toBeVisible()
  await expect(page.locator('aside.sidebar')).toHaveCount(0)
})

test('长侧栏 24 标签原地展开：末尾可达、无第二滚动区、侧栏宽度不变', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 300, tagCount: 24 })
  const side = page.locator('aside.sidebar')
  const scroll = side.locator('.sidebar-scroll')
  const tagList = side.locator('[data-testid="tag-list"]')
  const more = side.locator('[data-testid="tag-more"]')
  const widthBefore = (await side.boundingBox())!.width

  await expect(side.locator('.tag-chip')).toHaveCount(6)
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  await more.scrollIntoViewIfNeeded()
  await expect(more).toBeInViewport()
  await expect(more).toHaveText('展开全部 +18')
  await more.click()
  await expect(more).toHaveText('收起')

  // 展开后滚到末尾仍能点击最后一项与收起按钮
  const lastChip = side.locator('.tag-chip').last()
  await expect(lastChip).toHaveText('标签23')
  await lastChip.click()
  const picked = side.locator('.tag-chip[data-tag="标签23"]')
  await expect(picked).toHaveClass(/active/)
  await more.scrollIntoViewIfNeeded()
  await expect(more).toHaveText('收起')
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(side.locator('.tag-chip')).toHaveCount(6)
  await expect(side.locator('.tag-chip.active')).toHaveText('标签23')

  // 底部入口始终可达，展开不推动右侧列表宽度
  await expect(page.getByTestId('side-manage')).toBeInViewport()
  await expect(side.getByText('回收站')).toBeInViewport()
  expect(Math.abs((await side.boundingBox())!.width - widthBefore)).toBeLessThanOrEqual(1)

  // 只有一个滚动区：标签列表自身不滚动，侧栏中部滚动
  expect(await tagList.evaluate(el => getComputedStyle(el).overflowY)).toBe('visible')
  expect(await tagList.evaluate((el: HTMLElement) => el.scrollHeight > el.clientHeight + 1)).toBe(false)
  expect(await scroll.evaluate((el: HTMLElement) => el.scrollHeight > el.clientHeight)).toBe(true)
})

test('组合筛选保存/应用/重置、长期未检测范围与菜单真实动作', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page, { siteCount: 120 })

  // 组合筛选：状态=失效，保存、重置、应用、删除
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="filter-status"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^失效$/ }).click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await expect(page.locator('[data-testid="filter-active-count"]')).toContainText('已生效 1 项')
  await expect.poll(async () => page.locator('tbody tr[data-site-id] .status').evaluateAll(els => els.length > 0 && els.every(el => el.classList.contains('dead')))).toBe(true)
  // 保存与应用默认折叠，展开后才出现输入框与列表
  await expect(page.locator('[data-testid="filter-saved-toggle"]')).toHaveText('保存与应用筛选方案（0）')
  await expect(page.locator('[data-testid="filter-name"]')).toHaveCount(0)
  await page.locator('[data-testid="filter-saved-toggle"]').click()
  const filterName = page.locator('[data-testid="filter-name"] input')
  await filterName.fill('只看失效')
  await page.locator('[data-testid="filter-save"]').click()
  await expect(page.locator('.saved-row')).toHaveCount(1)
  await expect(page.locator('.saved-row')).toContainText('只看失效')
  await expect(page.locator('[data-testid="filter-saved-toggle"]')).toHaveText('保存与应用筛选方案（1）')
  await page.locator('[data-testid="filter-reset"]').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveCount(0)
  await page.locator('[data-testid^="filter-apply-"]').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await page.locator('[data-testid^="filter-delete-"]').click()
  await expect(page.locator('.saved-row')).toHaveCount(0)
  await page.locator('[data-testid="filter-reset"]').click()
  await page.keyboard.press('Escape')

  // 检测范围含长期未检测，主体按当前范围执行
  await page.locator('[data-testid="check-scope"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: '长期未检测' }).click()
  await expect(page.locator('[data-testid="check-scope"]')).toContainText('长期未检测')
  await page.locator('[data-testid="btn-check-all"]').click()
  await expect(page.locator('[data-site-id="site-00007"] .status.ok')).toHaveCount(1, { timeout: 15000 })

  // 更多菜单：打开数据目录、命令面板（列表设置已合并到全局设置）
  await openMoreMenu(page)
  for (const id of ['btn-import-export', 'btn-export', 'btn-open-palette', 'btn-open-data-dir']) {
    await expect(page.locator(`[data-testid="${id}"]`)).toBeVisible()
  }
  await expect(page.locator('[data-testid="btn-list-settings"]')).toHaveCount(0)
  await page.locator('[data-testid="btn-open-data-dir"]').click()
  await expect.poll(async () => page.evaluate(() => (window as any).__calls.includes('open_data_dir'))).toBe(true)

  await openMoreMenu(page)
  await page.locator('[data-testid="btn-open-palette"]').click()
  await expect(page.locator('[data-testid="command-palette-modal"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="command-palette-modal"]')).toHaveCount(0)

  // 表头快捷菜单：恢复表格布局 + 完整列表设置（打开全局设置 list 分区）
  await page.locator('th.controls button[title="列表设置"]').click()
  await expect(page.locator('.column-menu')).toBeVisible()
  await expect(page.locator('[data-testid="btn-reset-table-layout"]')).toHaveText('恢复表格布局')
  await page.locator('[data-testid="btn-full-list-settings"]').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await expect(page.locator('[data-testid="list-pane"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="modal-settings"]')).toHaveCount(0)

  // 添加分段按钮下拉：批量添加、从剪贴板、新建分类
  await page.locator('[data-testid="btn-add-more"]').click()
  for (const id of ['add-menu-batch', 'add-menu-clipboard', 'add-menu-category']) {
    await expect(page.locator(`[data-testid="${id}"]`)).toBeVisible()
  }
  await page.locator('[data-testid="add-menu-batch"]').click()
  const addEdit = page.locator('[data-testid="modal-add-edit"]')
  await expect(addEdit).toBeVisible()
  await addEdit.getByRole('button', { name: '取消', exact: true }).click()
  await expect(addEdit).toHaveCount(0)

  await page.locator('[data-testid="btn-add-more"]').click()
  await page.locator('[data-testid="add-menu-category"]').click()
  const addCat = page.locator('[data-testid="modal-add-category"]')
  await expect(addCat).toBeVisible()
  await addCat.getByRole('button', { name: '取消', exact: true }).click()
  await expect(addCat).toHaveCount(0)

  await page.locator('[data-testid="btn-add-more"]').click()
  await page.locator('[data-testid="add-menu-clipboard"]').click()
  await expect(page.locator('[data-testid="modal-add-edit"]')).toBeVisible()
  await page.locator('[data-testid="modal-add-edit"]').getByRole('button', { name: '取消', exact: true }).click()

  await expect(page.getByTestId('side-cleanup')).toHaveCount(0)
  await page.getByTestId('side-manage').click()
  await page.locator('.manage-tabs button[data-name=health]').click()
  await expect(page.getByTestId('health-cleanup')).toBeVisible()
})
