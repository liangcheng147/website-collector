import { expect, test } from '@playwright/test'
import { bootStage03, screenshotStage03 } from './stage03-helpers'

for (const [width, height, zoom] of [[900, 600, 100], [1200, 800, 125], [900, 600, 150]]) {
  test('滚动时表头和批量栏固定，可从部分选择切换全选与取消 ' + width + '/' + zoom, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await bootStage03(page, { siteCount: 504, zoom })
    const main = page.locator('main.content')
    const head = main.locator('thead')
    const bar = main.getByRole('toolbar', { name: '批量操作' })
    const select = bar.getByRole('checkbox')
    await main.locator('tbody .n-checkbox').first().click()
    await expect(bar).toContainText('已选 1 项')
    await main.evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
    await expect(select).toBeInViewport({ ratio: 1 })
    await expect(select).toHaveAttribute('aria-checked', 'mixed')
    await select.click()
    await expect(bar).toContainText('已选 504 项')
    await main.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(select).toBeChecked()
    await expect(select).toBeInViewport({ ratio: 1 })
    await expect(bar.getByRole('button', { name: '检测所选' })).toBeInViewport()
    await expect(bar.getByRole('button', { name: '取消选择' })).toBeInViewport({ ratio: 1 })
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await screenshotStage03(page, 'selected-scroll-' + width + '-' + zoom)
    if (zoom === 150) {
      await bar.getByRole('button', { name: '更多操作' }).click()
      await expect(page.getByText('移动分类…', { exact: true })).toBeVisible()
      await expect(page.getByText('删除所选', { exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
    }
    const bottom = await main.evaluate(el => el.scrollTop)
    await select.click()
    await expect(bar).toHaveCount(0)
    await expect(head.getByRole('checkbox')).toBeInViewport({ ratio: 1 })
    await head.getByRole('checkbox').click()
    await expect(bar).toContainText('已选 504 项')
    expect(await main.evaluate(el => el.scrollTop)).toBe(bottom)
    await bar.getByRole('button', { name: '取消选择' }).click()
    await expect(bar).toHaveCount(0)
  })
}

for (const [width, zoom] of [[900, 100], [900, 150], [1200, 125], [1200, 100], [1486, 125]]) {
  test('表格自适应和健康操作完整 ' + width + '/' + zoom, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 900 ? 600 : width === 1486 ? 838 : 800 })
    await bootStage03(page, { siteCount: 504, zoom })
    const main = page.locator('main.content')
    const table = page.locator('.site-table')
    await expect(table).toBeVisible()
    if (width === 900 || (width === 1200 && zoom > 100)) {
      await expect(table.locator('.name-url').first()).toHaveText('www.example.org')
    }
    for (const label of ['分类', '标签', '状态', '检测时间', '备注']) {
      await expect(table.locator('th', { hasText: label })).toHaveCount(1)
    }
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)
    await main.hover()
    await page.mouse.wheel(2000, 0)
    await expect.poll(() => main.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
    await expect(table.locator('.note-cell').first()).toBeInViewport({ ratio: 0.99 })
    await expect(table.locator('.check-time').first()).toBeInViewport({ ratio: 0.99 })
    await main.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(table.locator('tr[data-site-id]').last().locator('.note-cell')).toBeInViewport()
    await expect(table.locator('th', { hasText: '备注' })).toBeInViewport({ ratio: 0.99 })
    await page.mouse.wheel(-2000, 0)
    await expect.poll(() => main.evaluate(el => el.scrollLeft)).toBe(0)
    await expect(table.locator('thead .controls')).toBeInViewport({ ratio: 0.99 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await page.setViewportSize({ width: 2000, height: 900 })
    await expect(table.locator('.link-cell').first()).toBeAttached()
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width, height: width === 900 ? 600 : 800 })
    await page.getByTestId('side-manage').click()
    await page.locator('[data-name="health"]').click()
    const actions = page.getByTestId('health-table').locator('td.actions').first()
    await expect(actions.getByLabel('检测详情')).toBeInViewport({ ratio: 1 })
    await expect(actions.getByLabel('健康操作')).toBeInViewport({ ratio: 1 })
  })
}
