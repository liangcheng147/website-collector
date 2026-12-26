import { test, expect } from '@playwright/test'
import { bootStage03 } from './stage03-helpers'

for (const [width, height] of [
  [900, 600],
  [1200, 800],
]) {
  test('浏览器连接设置 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await bootStage03(page, { siteCount: 10 })
    await page.getByTestId('btn-settings').click()
    await page.getByTestId('settings-tab-browser').click()
    const pane = page.getByTestId('browser-pane')
    await expect(pane).toContainText('已关闭')
    await page.getByTestId('browser-toggle').click()
    await expect(pane).toContainText('运行中')
    await pane.getByText('复制', { exact: true }).click()
    await expect(pane).toContainText('已复制')
    await pane.getByText('重新生成', { exact: true }).click()
    await pane.getByText('确认重新生成').click()
    await expect(pane).toContainText('密钥已更新')
    const port = page.getByTestId('browser-port').locator('input')
    await port.fill('29121')
    await pane.getByText('应用', { exact: true }).click()
    await expect(pane).toContainText('端口占用')
    await port.fill('29122')
    await pane.getByText('应用', { exact: true }).click()
    await expect(pane).toContainText('端口已应用')
    await page.getByTestId('browser-toggle').click()
    await expect(pane).toContainText('已关闭')
    for (const part of ['.settings-nav', '.settings-content']) {
      expect(await page.locator(part).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
  })
}
