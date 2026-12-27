/**
 * 阶段 06 表单、文件交换、弹窗与撤销验收。
 */
import { test, expect, type Page } from '@playwright/test'
import { bootStage06, mockStage06 } from './stage06-helpers'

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

for (const [width, height] of [[900, 600], [1200, 800]]) {
  test('同网址编辑保留原记录，取消确认固定在底栏 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await mockStage06(page)
    await page.addInitScript(() => {
      const sites = ['A', 'B'].map(id => ({
        id, name: id, note: id, url: 'https://example.org/', categoryId: null, tags: [],
        status: 'ok', lastCheck: '2026-01-01T00:00:00Z',
      }))
      localStorage.library = JSON.stringify({ version: 1, categories: [], sites, recycleBin: [], tags: [] })
    })
    await page.goto('/')
    const modal = page.getByTestId('modal-add-edit')
    const note = modal.getByTestId('textarea-note').locator('textarea')
    const cancel = modal.getByRole('button', { name: '取消', exact: true })
    const confirm = modal.getByTestId('confirm-close')
    const resume = confirm.getByRole('button', { name: '继续编辑' })
    const discard = confirm.getByRole('button', { name: '放弃修改' })
    async function edit() {
      await page.locator('.site-table [data-site-id="B"]').click({ button: 'right' })
      await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '编辑' }).click()
      await expect(note).toHaveValue('B')
    }
    await edit()
    await note.fill('草稿')
    await page.keyboard.press('Escape')
    await expect(resume).toBeFocused()
    await expect(discard).toBeInViewport({ ratio: 1 })
    await expect(modal.getByTestId('btn-save')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await expect(note).toHaveValue('草稿')
    await cancel.click()
    await discard.click()
    await expect(modal).toBeHidden()
    await edit()
    await note.fill('B 修改')
    const body = modal.locator('.n-card-content').first()
    const scroll = await body.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop })
    const before = await cancel.boundingBox()
    await cancel.click()
    await expect(resume).toBeFocused()
    const after = await resume.boundingBox()
    expect(Math.abs(after!.y - before!.y)).toBeLessThan(2)
    expect(await body.evaluate(el => el.scrollTop)).toBe(scroll)
    await resume.click()
    await expect(note).toHaveValue('B 修改')
    await saveAdd(page)
    await expect(modal).toBeHidden()
    expect((await readLibrary(page)).sites).toMatchObject([
      { id: 'A', note: 'A' },
      { id: 'B', note: 'B 修改', url: 'https://example.org/', status: 'ok' },
    ])
  })
}

test('编辑链接时指出筛选外的同址收藏，确认后只修改当前记录', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await bootStage06(page)
  const search = page.getByTestId('search-input').locator('input')
  await search.fill('https://ALPHA.dev:443/')
  const alpha = page.locator('[data-site-id="s1"]')
  await expect(alpha).toBeVisible()
  await search.fill('Beta')
  await expect(alpha).toHaveCount(0)
  await page.locator('[data-site-id="s2"]').click({ button: 'right' })
  await page.locator('.context-menu [role="menuitem"]').filter({ hasText: '编辑' }).click()
  const modal = page.getByTestId('modal-add-edit')
  const url = modal.getByTestId('input-url').locator('input')
  await url.fill('https://alpha.dev/')
  const panel = modal.getByTestId('duplicate-panel')
  for (const part of ['Alpha', '开发', 'https://alpha.dev', '不在当前列表中']) {
    await expect(panel).toContainText(part)
  }
  await saveAdd(page)
  await expect(panel).toBeInViewport()
  await expect(modal).toBeVisible()
  const allow = panel.getByTestId('duplicate-still-add')
  await allow.click()
  await url.fill('https://gamma.dev')
  await expect(panel).toContainText('Gamma')
  await expect(allow).not.toHaveClass(/n-checkbox--checked/)
  await url.fill('https://alpha.dev/')
  await allow.click()
  await saveAdd(page)
  await expect(modal).toBeHidden()
  expect((await readLibrary(page)).sites).toMatchObject([
    { id: 's1', name: 'Alpha', url: 'https://alpha.dev', status: 'ok' },
    { id: 's2', name: 'Beta', url: 'https://alpha.dev', status: 'unknown' },
    { id: 's3', name: 'Gamma', url: 'https://gamma.dev', status: 'ok' },
  ])
})

test('录入标签无需回车即可随网站保存，部分匹配不替换输入', async ({ page }) => {
  await bootStage06(page)
  await openAdd(page)
  const modal = page.getByTestId('modal-add-edit')
  await modal.getByTestId('input-url').locator('input').fill('https://tag-input.dev')
  await modal.getByTestId('input-name').locator('input').fill('标签草稿')
  await modal.locator('.n-base-selection').filter({ hasText: '输入新建标签' }).click()
  await page.keyboard.type('框')
  await page.keyboard.press('Enter')
  await page.keyboard.type('直接保存')
  await saveAdd(page)
  await expect(modal).toBeHidden()
  const data = await readLibrary(page)
  expect(data.sites.at(-1).tags).toEqual(['框', '直接保存'])
})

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
