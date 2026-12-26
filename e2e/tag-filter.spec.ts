/**
 * 01B 标签交互一致性：侧栏/表格快捷标签单选、顶部多选 OR、组合条件保留与检测范围。
 * 小库夹具：A-E，工作(A,B) / 个人(C,D) / 未分类(E)。仅模拟 IPC，不接触真实收藏。
 */
import { test, expect, type Page } from '@playwright/test'

const SITES = [
  { id: 's-a', name: 'A 站', url: 'https://a.example.org', categoryId: 'work', tags: ['软件', '下载'], status: 'ok', lastCheck: null, note: '' },
  { id: 's-b', name: 'B 站', url: 'https://b.example.org', categoryId: 'work', tags: ['软件'], status: 'ok', lastCheck: null, note: '' },
  { id: 's-c', name: 'C 站', url: 'https://c.example.org', categoryId: 'personal', tags: ['下载'], status: 'ok', lastCheck: null, note: '' },
  { id: 's-d', name: 'D 站', url: 'https://d.example.org', categoryId: 'personal', tags: ['教程'], status: 'dead', lastCheck: null, note: '' },
  { id: 's-e', name: 'E 站', url: 'https://e.example.org', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
]

async function bootTagLibrary(page: Page) {
  await page.addInitScript((sites) => {
    const data = {
      version: 1,
      categories: [
        { id: 'work', name: '工作', children: [] },
        { id: 'personal', name: '个人', children: [] },
      ],
      sites,
      recycleBin: [],
      tags: ['软件', '下载', '教程'],
    }
    const w = window as any
    w.__checked = [] as string[]
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as any).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return JSON.parse(localStorage.library ?? JSON.stringify(data))
          case 'save_data':
          case 'save_data_checked': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'get_settings':
            return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false }
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'is_maximized': return false
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': w.__checked.push(args.url); return { status: 'ok', usedUrl: args.url, responseMs: 10 }
          case 'verify_site_webview_cmd': return { status: 'ok', usedUrl: args.url, responseMs: 10 }
          default: return undefined
        }
      },
    }
  }, SITES)
  await page.goto('/')
  await expect(page.locator('tbody tr[data-site-id]')).toHaveCount(5)
}

const rows = (page: Page) => page.locator('tbody tr[data-site-id]')
const sideTag = (page: Page, tag: string) => page.locator(`.sidebar .tag-chip[data-tag="${tag}"]`)

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await bootTagLibrary(page)
})

test('侧栏快捷标签单选：点击、切换、再点清除，不改变主视图', async ({ page }) => {
  await sideTag(page, '软件').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('[data-site-id="s-a"]')).toBeVisible()
  await expect(page.locator('[data-site-id="s-b"]')).toBeVisible()
  await expect(sideTag(page, '软件')).toHaveClass(/active/)
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  // 顶部标签选择器同步显示当前生效标签
  await page.locator('[data-testid="filter-toggle"]').click()
  await expect(page.locator('[data-testid="tag-filter"]')).toContainText('软件')
  await page.keyboard.press('Escape')

  // 再点唯一选中的标签 → 清除标签限制
  await sideTag(page, '软件').click()
  await expect(rows(page)).toHaveCount(5)
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveCount(0)

  // 选软件后点下载 → 替换为下载（A、C），不是交集
  await sideTag(page, '软件').click()
  await sideTag(page, '下载').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('[data-site-id="s-a"]')).toBeVisible()
  await expect(page.locator('[data-site-id="s-c"]')).toBeVisible()
  await expect(page.locator('[data-site-id="s-b"]')).toHaveCount(0)
})

test('顶部多选按 OR 合并、角标计 1，行内标签替换为单选', async ({ page }) => {
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  const menu = page.locator('[data-testid="tag-filter-menu"]')
  await menu.getByText('软件', { exact: true }).click()
  await menu.getByText('下载', { exact: true }).click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="filter-panel"]')).toHaveCount(0)
  await expect(rows(page)).toHaveCount(3)
  await expect(page.locator('[data-site-id="s-a"]')).toHaveCount(1)

  // 多选时点行内“下载” → 只保留下载；再点清除
  await page.locator('.tag-quick[title="筛选标签：下载"]').first().click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('[data-site-id="s-c"]')).toBeVisible()
  await page.locator('.tag-quick[title="筛选标签：下载"]').first().click()
  await expect(rows(page)).toHaveCount(5)
})

test('工作分类内点下载再清除保留分类；工作＋搜索 B＋下载为零结果', async ({ page }) => {
  await page.locator('.tree-row[data-category-id="work"]').click()
  await expect(rows(page)).toHaveCount(2)
  await sideTag(page, '下载').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(page.locator('[data-site-id="s-a"]')).toBeVisible()

  await sideTag(page, '下载').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('.tree-row.active')).toContainText('工作')

  await page.locator('[data-testid="search-input"] input').fill('B')
  await expect(rows(page)).toHaveCount(1)
  await sideTag(page, '下载').click()
  await expect(rows(page)).toHaveCount(0)
  // 零结果仍能看到筛选条件：关键词、分类、标签都在
  await expect(page.locator('[data-testid="search-input"] input')).toHaveValue('B')
  await expect(page.locator('.tree-row.active')).toContainText('工作')
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveText('下载')

  await sideTag(page, '下载').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(page.locator('[data-site-id="s-b"]')).toBeVisible()
})

test('标签管理查看教程回到主列表只应用教程，不带入旧筛选', async ({ page }) => {
  await page.locator('.tree-row[data-category-id="work"]').click()
  await page.locator('[data-testid="search-input"] input').fill('站')
  await expect(rows(page)).toHaveCount(2)

  await page.getByTestId('side-manage').click()
  await page.locator('.manage-tabs button[data-name=tags]').click()
  await page.locator('[data-tag-name="教程"] .count-link').click()

  await expect(page.locator('aside.sidebar')).toBeVisible()
  await expect(rows(page)).toHaveCount(1)
  await expect(page.locator('[data-site-id="s-d"]')).toBeVisible()
  await expect(page.locator('[data-testid="search-input"] input')).toHaveValue('')
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveText('教程')
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
})

test('全局清除筛选恢复全部并清空关键词，与仅清除标签区分', async ({ page }) => {
  await page.locator('.tree-row[data-category-id="personal"]').click()
  await page.locator('[data-testid="search-input"] input').fill('站')
  await sideTag(page, '教程').click()
  await expect(rows(page)).toHaveCount(1)

  await page.locator('[data-testid="status-clear-filter"]').click()
  await expect(rows(page)).toHaveCount(5)
  await expect(page.locator('[data-testid="search-input"] input')).toHaveValue('')
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveCount(0)
  await expect(page.locator('[data-testid="filter-count"]')).toHaveCount(0)
})

test('组合筛选角标按四组计数：工作＋软件/下载＋正常为 3，结果 A、B', async ({ page }) => {
  await page.locator('.tree-row[data-category-id="work"]').click()
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  const menu = page.locator('[data-testid="tag-filter-menu"]')
  await menu.getByText('软件', { exact: true }).click()
  await menu.getByText('下载', { exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('[data-testid="filter-status"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^正常$/ }).click()
  await expect(page.locator('[data-testid="filter-status"]')).toContainText('正常')
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('3')
  await expect(page.locator('[data-testid="filter-active-count"]')).toContainText('已生效 3 项')
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('[data-site-id="s-a"]')).toBeVisible()
  await expect(page.locator('[data-site-id="s-b"]')).toBeVisible()
})

test('保存方案后重置、刷新、重新应用恢复结果与角标，删除方案不影响收藏', async ({ page }) => {
  await page.locator('.tree-row[data-category-id="work"]').click()
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  const menu = page.locator('[data-testid="tag-filter-menu"]')
  await menu.getByText('软件', { exact: true }).click()
  await menu.getByText('下载', { exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('[data-testid="filter-status"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^正常$/ }).click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('3')

  await page.locator('[data-testid="filter-saved-toggle"]').click()
  await page.locator('[data-testid="filter-name"] input').fill('工作常用')
  await page.locator('[data-testid="filter-save"]').click()
  await expect(page.locator('.saved-row')).toContainText('工作常用')

  await page.locator('[data-testid="filter-reset"]').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveCount(0)
  await expect(rows(page)).toHaveCount(5)

  // 刷新后重新应用
  await page.reload()
  await page.waitForLoadState('networkidle')
  await page.locator('[data-testid="filter-toggle"]').click()
  await expect(page.locator('[data-testid="filter-saved-toggle"]')).toHaveText('保存与应用筛选方案（1）')
  await page.locator('[data-testid="filter-saved-toggle"]').click()
  await page.locator('[data-testid^="filter-apply-"]').click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('3')
  await expect(rows(page)).toHaveCount(2)

  // 删除方案不影响收藏
  await page.locator('[data-testid^="filter-delete-"]').click()
  await expect(page.locator('.saved-row')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(rows(page)).toHaveCount(2)
  await expect(page.locator('[data-testid="status-total"]')).toContainText('共 5 个')
})

test('0 个方案可展开创建第一个，长名称省略并保留可访问全名', async ({ page }) => {
  await page.locator('[data-testid="filter-toggle"]').click()
  await expect(page.locator('[data-testid="filter-saved-toggle"]')).toHaveText('保存与应用筛选方案（0）')
  await page.locator('[data-testid="filter-saved-toggle"]').click()
  await expect(page.locator('[data-testid="filter-name"]')).toBeVisible()
  await expect(page.locator('.filter-saved-empty')).toContainText('还没有保存的筛选方案')

  const longName = '工作分类下同时勾选软件和下载并且只要正常状态的常用组合'
  await page.locator('[data-testid="filter-name"] input').fill(longName)
  await page.locator('[data-testid="filter-save"]').click()
  const name = page.locator('.saved-name')
  await expect(name).toHaveAttribute('title', longName)
  await expect(name).toHaveAttribute('aria-label', '筛选方案 ' + longName)
  const overflow = await name.evaluate(el => el.scrollWidth > el.clientWidth)
  expect(overflow).toBe(true)
})

test('Esc 先关下拉再关筛选层，焦点回筛选按钮', async ({ page }) => {
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  await expect(page.locator('[data-testid="tag-filter-menu"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="tag-filter-menu"]')).toBeHidden()
  await expect(page.locator('[data-testid="filter-panel"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="filter-panel"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="filter-toggle"]')).toBeFocused()
})

test('当前标签检测范围：单选 A、B，多选 A、B、C，无标签不检测全部', async ({ page }) => {
  await page.locator('[data-testid="check-scope"] .n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^当前标签$/ }).click()
  await expect(page.locator('[data-testid="check-scope"]')).toContainText('当前标签')

  // 单选软件 → A、B
  await sideTag(page, '软件').click()
  await page.locator('[data-testid="btn-check-all"]').click()
  await expect.poll(async () => page.evaluate(() => (window as any).__checked.slice().sort())).toEqual([
    'https://a.example.org', 'https://b.example.org',
  ])

  // 多选：清除后顶部勾选软件 + 下载 → A、B、C，不重复
  await sideTag(page, '软件').click()
  await page.evaluate(() => { (window as any).__checked = [] })
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="tag-filter"] .n-base-selection').click()
  const menu = page.locator('[data-testid="tag-filter-menu"]')
  await menu.getByText('软件', { exact: true }).click()
  await menu.getByText('下载', { exact: true }).click()
  await expect(page.locator('[data-testid="filter-count"]')).toHaveText('1')
  await page.keyboard.press('Escape')
  await page.locator('[data-testid="btn-check-all"]').click()
  await expect.poll(async () => page.evaluate(() => (window as any).__checked.slice().sort())).toEqual([
    'https://a.example.org', 'https://b.example.org', 'https://c.example.org',
  ])

  // 无选中标签：提示空范围，不自动检查全部
  await page.evaluate(() => { (window as any).__checked = [] })
  await page.locator('[data-testid="filter-toggle"]').click()
  await page.locator('[data-testid="filter-reset"]').click()
  await page.keyboard.press('Escape')
  await page.locator('[data-testid="btn-check-all"]').click()
  await expect(page.getByTestId('toast-host')).toContainText('当前范围没有可检测的站点')
  expect(await page.evaluate(() => (window as any).__checked.length)).toBe(0)
})