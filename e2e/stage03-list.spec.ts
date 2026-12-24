/**
 * 阶段 03 列表验收：1 万条模拟数据、三档真实行高、虚拟滚动无断层、
 * 跨页选择与隐藏选择清理、表头原位批量栏、快速筛选、行尾菜单、键盘与右键。
 * 所有 IPC 均为内存桩；STAGE03_SCREENSHOTS=1 时输出到 output/playwright/stage03/。
 */
import { test, expect, type Page } from '@playwright/test'
import { bootStage03, screenshotStage03 } from './stage03-helpers'

const DENSITIES = [
  { label: '紧凑', px: 32, key: 'compact' },
  { label: '标准', px: 40, key: 'standard' },
  { label: '舒适', px: 56, key: 'comfortable' },
] as const

async function setDensity(page: Page, label: string) {
  const trigger = page.locator('thead button[aria-label="列表设置"]')
  await page.locator('main').evaluate(el => { el.scrollTop = 0 })
  await trigger.click()
  const menu = page.locator('.column-menu')
  await expect(menu).toBeVisible()
  await menu.locator('.n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: label }).click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
}

async function scrollToBottom(page: Page) {
  await page.locator('main').evaluate(el => { el.scrollTop = el.scrollHeight })
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootStage03(page)
  await expect(page.locator('footer')).toContainText('共 10000 个')
})

test('三档行高虚拟滚动到最后一条并核对 ID，无空行断层', async ({ page }) => {
  for (const density of DENSITIES) {
    await setDensity(page, density.label)
    await expect(page.locator('table.site-table')).toHaveAttribute('data-density', density.key)
    await expect(page.locator('table.site-table')).toHaveAttribute('style', new RegExp(`--rh:\\s*${density.px}px`))

    // 56px 合并名称与网址列；紧凑/标准保留独立链接列并简化显示
    if (density.key === 'comfortable') {
      await expect(page.locator('tbody .link-cell')).toHaveCount(0)
      const nameCell = page.locator('[data-site-id="site-00000"] .name-cell')
      await expect(nameCell.locator('.name-url')).toContainText('example.org/docs/guide/00000')
      await expect(nameCell.locator('.name-url')).not.toContainText('https://')
      await expect(nameCell.locator('.name-url')).toHaveAttribute('title', 'https://www.example.org/docs/guide/00000?ref=stage03')
      await expect(page.locator('[data-site-id="site-00000"] .tags-cell .chip-more')).toHaveText('+2')
    } else {
      await expect(page.locator('tbody .link-cell').first()).toBeVisible()
      await expect(page.locator('tbody .link-cell').first()).not.toContainText('https://')
    }

    const firstRow = page.locator('[data-site-id="site-00000"]')
    const firstBox = await firstRow.boundingBox()
    expect(firstBox).not.toBeNull()
    expect(Math.abs(firstBox!.height - density.px)).toBeLessThanOrEqual(2)

    await scrollToBottom(page)
    const lastRow = page.locator('[data-site-id="site-09999"]')
    await expect(lastRow).toHaveCount(1, { timeout: 10000 })
    await expect.poll(async () => lastRow.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const main = document.querySelector('main')!.getBoundingClientRect()
      return rect.top >= main.top - 1 && rect.bottom <= main.bottom + 1
    }), { timeout: 10000 }).toBe(true)

    const rendered = await page.locator('.site-table tbody tr[data-site-id]').evaluateAll(rows => rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return { id: (row as HTMLElement).dataset.siteId!, top: rect.top, bottom: rect.bottom, height: rect.height }
    }))
    // 默认「全部网站」按星标置顶，其余按原顺序；核对虚拟列表按该顺序连续、无空行断层
    const expectedOrder = Array.from({ length: 10000 }, (_, i) => i)
      .sort((a, b) => Number(b % 97 === 0) - Number(a % 97 === 0))
      .map(n => 'site-' + String(n).padStart(5, '0'))
    const orderIndex = new Map(expectedOrder.map((id, i) => [id, i]))
    expect(rendered.length).toBeGreaterThan(5)
    expect(rendered[rendered.length - 1].id).toBe('site-09999')
    for (let i = 0; i < rendered.length; i++) {
      expect(Math.abs(rendered[i].height - density.px)).toBeLessThanOrEqual(2)
      if (i > 0) {
        expect(orderIndex.get(rendered[i].id)).toBe((orderIndex.get(rendered[i - 1].id) ?? -2) + 1)
        expect(Math.abs(rendered[i].top - rendered[i - 1].bottom)).toBeLessThanOrEqual(1)
      }
    }
    await screenshotStage03(page, `list-density-${density.px}-bottom`)
  }
})

test('跨页选择保持并清理被筛选隐藏的已选记录', async ({ page }) => {
  // 第一页与最后一页跨虚拟页选择
  await page.locator('[data-site-id="site-00000"] .n-checkbox').click()
  await expect(page.locator('.header-batchbar')).toContainText('已选 1 项')
  await scrollToBottom(page)
  const last = page.locator('[data-site-id="site-09999"]')
  await expect(last).toHaveCount(1, { timeout: 10000 })
  await last.locator('.n-checkbox').click()
  await expect(page.locator('.header-batchbar')).toContainText('已选 2 项')
  await screenshotStage03(page, 'list-cross-page-selection')

  // 清空后 Ctrl+A 覆盖全部 1 万条，再取消首条，筛选到其它记录时自动清理隐藏选择
  await page.keyboard.press('Escape')
  await expect(page.locator('.header-batchbar')).toHaveCount(0)
  await page.keyboard.press('Control+a')
  await expect(page.locator('.header-batchbar')).toContainText('已选 10000 项')
  await page.locator('main').evaluate(el => { el.scrollTop = 0 })
  await page.locator('[data-site-id="site-00000"] .n-checkbox').click()
  await expect(page.locator('.header-batchbar')).toContainText('已选 9999 项')

  const search = page.locator('[data-testid="search-input"] input')
  await search.fill('站点 00001')
  await expect(page.locator('tbody tr[data-site-id]')).toHaveCount(1)
  await expect(page.locator('.header-batchbar')).toContainText('已选 1 项')
  await search.fill('站点 09999')
  await expect(page.locator('tbody tr[data-site-id]')).toHaveCount(1)
  await expect(page.locator('.header-batchbar')).toHaveCount(0)
  await search.fill('')
})

test('表头原位切换批量栏，表体行位置不跳', async ({ page }) => {
  const row = page.locator('[data-site-id="site-00000"]')
  const before = await row.boundingBox()
  expect(before).not.toBeNull()
  const head = page.locator('.site-table thead tr').first()
  const headBox = await head.boundingBox()
  expect(headBox).not.toBeNull()

  await row.locator('.n-checkbox').click()
  const bar = page.locator('.header-batchbar')
  await expect(bar).toBeVisible()
  await expect(bar).toContainText('已选 1 项')
  for (const label of ['检测所选', '移动分类', '添加标签', '更多操作', '删除所选', '取消选择']) {
    await expect(bar.getByRole('button', { name: new RegExp(label) })).toBeVisible()
  }
  await expect(head).toHaveClass(/is-batch-hidden/)
  const after = await row.boundingBox()
  expect(after).not.toBeNull()
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1)
  expect(Math.abs((await head.boundingBox())!.height - headBox!.height)).toBeLessThanOrEqual(1)
  await screenshotStage03(page, 'list-header-batchbar')

  await bar.getByRole('button', { name: /取消选择/ }).click()
  await expect(page.locator('.header-batchbar')).toHaveCount(0)
  await expect(head).not.toHaveClass(/is-batch-hidden/)
  expect(Math.abs((await row.boundingBox())!.y - before!.y)).toBeLessThanOrEqual(1)
})

test('行内快速筛选、状态展示、行尾菜单、右键与键盘', async ({ page }) => {
  // 状态原因/HTTP 码/耗时与检测时间（星标置顶后首屏第一条异常记录）
  const errorRow = page.locator('[data-site-id="site-00291"]')
  await expect(errorRow.locator('.status-detail')).toContainText('HTTP 404')
  await expect(errorRow.locator('.status-detail')).toContainText('411 ms')
  await expect(errorRow.locator('.check-time')).toHaveAttribute('title', /2026/)

  // 点击行内标签/分类只快速筛选，不选中行
  await errorRow.locator('.tag-quick').first().click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await expect(page.locator('tr.row-selected')).toHaveCount(0)
  await expect(page.locator('tr.is-active')).toHaveCount(0)
  await errorRow.locator('.category-quick').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('2')
  await expect(page.locator('tr.row-selected')).toHaveCount(0)
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="filter-reset"]').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="filter-count"]')).toHaveCount(0)
  await expect(page.locator('.site-table tbody tr[data-site-id]').first()).toBeVisible()

  // 行尾 ⋯ 悬停显示，打开共用菜单并锁定该行；多选时保留多选
  const first = page.locator('[data-site-id="site-00000"]')
  await first.hover()
  await expect(first.locator('.row-more')).toHaveCSS('opacity', '1')
  await first.locator('.row-more').click()
  const menu = page.locator('.context-menu')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('在浏览器中打开')
  await expect(menu).toContainText('复制为 Markdown')
  await expect(page.locator('tr.row-selected')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // 行尾菜单已锁定 first，追加勾选异常行后多选仍保留
  await errorRow.locator('.n-checkbox').click()
  await expect(page.locator('tr.row-selected')).toHaveCount(2)
  await errorRow.locator('.row-more').click()
  await expect(menu).toContainText('检测所选')
  await expect(menu).not.toContainText('网站信息')
  await page.keyboard.press('Escape')
  await expect(page.locator('tr.row-selected')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(page.locator('tr.row-selected')).toHaveCount(0)

  // 右键仍走文档层菜单
  await first.click({ button: 'right' })
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('网站信息')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // 键盘：Ctrl+F 聚焦搜索，方向键移动活动行
  await page.keyboard.press('Control+f')
  await expect(page.locator('[data-testid="search-input"] input')).toBeFocused()
  await page.locator('[data-testid="search-input"] input').blur()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('tr.is-active')).toHaveAttribute('data-site-id', 'site-00000')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('tr.is-active')).toHaveAttribute('data-site-id', 'site-00097')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('tr.is-active')).toHaveAttribute('data-site-id', 'site-00000')
  await page.keyboard.press('Escape')
  await expect(page.locator('tr.row-selected')).toHaveCount(0)
  await screenshotStage03(page, 'list-interactions')
})

test('行或网址双击只打开一次，子操作不触发行打开', async ({ page }) => {
  const row = page.locator('[data-site-id="site-00097"]')
  await row.locator('.link-cell .link-text').dblclick()
  await expect.poll(async () => page.evaluate(() => (window as any).__openedUrls.length)).toBe(1)

  await row.locator('.name-cell').dblclick()
  await expect.poll(async () => page.evaluate(() => (window as any).__openedUrls.length)).toBe(2)

  await row.locator('.tag-quick').first().dblclick()
  await expect.poll(async () => page.evaluate(() => (window as any).__openedUrls.length)).toBe(2)
  // 双击标签会切换筛选；清除后再验证行内其他子操作
  const activeChip = page.locator('.sidebar .tag-chip.active').first()
  if (await activeChip.count()) await activeChip.click()
  await expect(page.locator('[data-site-id="site-00097"]')).toBeVisible()
  await row.locator('.row-more').dblclick()
  await expect.poll(async () => page.evaluate(() => (window as any).__openedUrls.length)).toBe(2)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('tr.row-selected')).toHaveCount(0)

  // 舒适行高下名称内联的简化网址同样只打开一次
  await setDensity(page, '舒适')
  const comfortRow = page.locator('[data-site-id="site-00097"]')
  await expect(comfortRow.locator('.name-url')).toBeVisible()
  await comfortRow.locator('.name-url').dblclick()
  await expect.poll(async () => page.evaluate(() => (window as any).__openedUrls.length)).toBe(3)
})
