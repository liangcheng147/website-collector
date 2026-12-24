/**
 * UI 简化执行手册 01A 验收：侧栏标签原地展开。
 * 只使用模拟 IPC 数据，不接触真实收藏；截图写入 output/ui-simplify/（不提交）。
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { bootStage03 } from './stage03-helpers'

const SHOT_DIR = path.resolve('output/ui-simplify')

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: 'disabled' })
}

const scenarios = [
  { width: 1920, height: 1042, zoom: 140, primary: true },
  { width: 900, height: 600, zoom: 150, primary: false },
  { width: 900, height: 600, zoom: 80, primary: false },
  { width: 1200, height: 800, zoom: 100, primary: false },
]

for (const s of scenarios) {
  test(`01A 标签原地展开 ${s.width}x${s.height}/${s.zoom}%`, async ({ page }) => {
    await page.setViewportSize({ width: s.width, height: s.height })
    await bootStage03(page, { siteCount: 300, zoom: s.zoom, tagCount: 24, categoryCount: 30 })
    const side = page.locator('aside.sidebar')
    const scroll = side.locator('.sidebar-scroll')
    const tagList = page.locator('[data-testid="tag-list"]')
    const more = page.locator('[data-testid="tag-more"]')
    const main = page.locator('main.content')
    const appScale = s.zoom / 100
    await expect.poll(async () => page.locator('.app').evaluate(el => (el as HTMLElement).style.transform)).toBe(appScale === 1 ? '' : `scale(${appScale})`)

    // 任何状态下都不存在浮层面板
    await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)

    // 滚到触发按钮后展开
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    await more.scrollIntoViewIfNeeded()
    await expect(more).toBeInViewport()
    await expect(more).toHaveText('展开全部 +18')
    const widthBefore = (await main.boundingBox())!.width
    const before = (await tagList.boundingBox())!
    if (s.primary) await shot(page, '01A-before.png')

    await more.click()
    await expect(more).toHaveText('收起')
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)
    await expect(tagList.locator('.tag-chip')).toHaveCount(24)
    const after = await tagList.boundingBox()
    expect(after!.height).toBeGreaterThan(before.height)

    // 标题与第一个标签没有被覆盖
    const title = await page.locator('.sidebar-tags .group-label').boundingBox()
    const first = await page.locator('.tag-chip').first().boundingBox()
    expect(first!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 2)
    expect(first!.x).toBeGreaterThanOrEqual(0)
    expect(first!.x + first!.width).toBeLessThanOrEqual(s.width + 1)

    // 无横向溢出、标签组自身不滚动（只有一个滚动区）
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    expect(await tagList.evaluate((el: HTMLElement) => getComputedStyle(el).overflowY === 'visible' && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
    // 展开不推动右侧列表宽度
    expect(Math.abs((await main.boundingBox())!.width - widthBefore)).toBeLessThanOrEqual(2)

    await more.scrollIntoViewIfNeeded()
    if (s.primary) await shot(page, '01A-expanded.png')

    // 滚动中部、改变侧栏宽度，展开状态不受影响
    await scroll.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2 })
    const resizer = page.locator('[data-testid="sidebar-resizer"]')
    await resizer.focus()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await expect(more).toHaveText('收起')

    // 再次收起
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(side.locator('.tag-chip')).toHaveCount(6)
    await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)
    await expect(page.getByTestId('side-manage')).toBeInViewport()
    await expect(side.getByText('回收站')).toBeInViewport()

    await more.scrollIntoViewIfNeeded()
    if (s.primary) await shot(page, '01A-collapsed.png')
    else await shot(page, `01A-${s.width}x${s.height}-z${s.zoom}-expanded.png`)
  })
}