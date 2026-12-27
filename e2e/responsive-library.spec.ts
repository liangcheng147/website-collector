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

for (const [width, zoom] of [[900, 100], [1200, 125], [1200, 100]]) {
  test('表格自适应和健康操作完整 ' + width + '/' + zoom, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 900 ? 600 : 800 })
    await bootStage03(page, { siteCount: 504, zoom })
    const main = page.locator('main.content')
    const table = page.locator('.site-table')
    await expect(table).toBeVisible()
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (width === 900 || zoom > 100) {
      await expect(table.locator('.name-url').first()).toHaveText('www.example.org')
      await expect(table.locator('.note-cell')).toHaveCount(0)
      await expect(table.locator('.status-cell').first()).toBeInViewport({ ratio: 1 })
      await main.evaluate(el => { el.scrollTop = el.scrollHeight })
      await expect(table.locator('tr[data-site-id]').last()).toBeInViewport()
      await page.setViewportSize({ width: 1550, height: 800 })
      await expect(table.locator('.note-cell').first()).toBeAttached()
      await expect(table.locator('.link-cell').first()).toBeAttached()
      await page.setViewportSize({ width, height: 600 })
    }
    await page.getByTestId('side-manage').click()
    await page.locator('[data-name="health"]').click()
    const actions = page.getByTestId('health-table').locator('td.actions').first()
    await expect(actions.getByLabel('检测详情')).toBeInViewport({ ratio: 1 })
    await expect(actions.getByLabel('健康操作')).toBeInViewport({ ratio: 1 })
  })
}
