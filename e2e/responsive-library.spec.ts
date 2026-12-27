import { expect, test } from '@playwright/test'
import { bootStage03 } from './stage03-helpers'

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
