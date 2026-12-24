/**
 * Stage 02 context-menu acceptance: document-level dispatch, target snapshot,
 * site/category/tag/recycle/input/list-blank menus, keyboard, edges and zoom.
 *
 * All IPC is mocked in-memory. Set STAGE02_SCREENSHOTS=1 to write evidence to
 * output/playwright/stage02/.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOTS = process.env.STAGE02_SCREENSHOTS === '1'
const SHOT_DIR = path.resolve('output/playwright/stage02')

async function screenshot(page: Page, name: string) {
  if (!SHOTS) return
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

async function mockInvoke(page: Page, opts: { zoom?: number } = {}) {
  await page.addInitScript(({ zoom }) => {
    const sites = [
      { id: 's1', name: 'Alpha', url: 'https://alpha.dev', categoryId: 'cat-dev', tags: ['前端'], status: 'unknown', lastCheck: null, note: '' },
      { id: 's2', name: 'Beta', url: 'https://beta.dev', categoryId: 'cat-dev', tags: ['前端', '后端'], status: 'unknown', lastCheck: null, note: '' },
      { id: 's3', name: 'Gamma', url: 'https://gamma.dev', categoryId: 'cat-tools', tags: ['工具'], status: 'unknown', lastCheck: null, note: '' },
      { id: 's4', name: 'Delta', url: 'https://delta.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: 's5', name: 'Epsilon', url: 'https://epsilon.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    const categories = [
      { id: 'cat-dev', name: '开发', children: [
        { id: 'cat-fe', name: '前端', children: [
          { id: 'cat-fe-sub', name: '子前端', children: [] },
        ] },
      ] },
      { id: 'cat-tools', name: '工具', children: [] },
    ]
    const recycleBin = [
      { site: { id: 'r1', name: 'Old', url: 'https://old.dev', categoryId: null, tags: [], status: 'dead', lastCheck: null, note: '' }, deletedAt: '2026-01-01T00:00:00Z' },
    ]
    const w = window as any
    w.__calls = []
    w.__clipboard = 'https://clip1.dev\nhttps://clip2.dev'
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => w.__clipboard,
        writeText: async (text: string) => { w.__clipboard = text },
      },
    })
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories, sites, recycleBin, tags: ['前端', '后端', '工具'] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': case 'set_settings': case 'mark_boot_started': case 'show_main_window': return { ok: true }
          case 'set_data_dir': case 'clear_data_dir': return undefined
          case 'get_settings':
            return { theme: 'system', palette: 'graphite', zoom: zoom ?? 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'is_maximized': return false
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': return { status: 'ok', usedUrl: args.url }
          case 'verify_site_webview_cmd': return { status: 'ok', usedUrl: args.url }
          case 'read_favicon_cmd': return null
          case 'fetch_site_title_cmd': return 'Title'
          case 'fetch_favicon_cmd': return null
          case 'plugin:dialog|open': return 'C:\\export.md'
          case 'plugin:opener|open_url': return undefined
          default: return undefined
        }
      },
    }
  }, opts)
}

async function boot(page: Page, opts: { zoom?: number } = {}) {
  await mockInvoke(page, opts)
  await page.goto('/')
  await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
}

function menu(page: Page) {
  return page.locator('.context-menu')
}
function item(page: Page, text: string) {
  return menu(page).locator('[role="menuitem"]').filter({ hasText: text })
}
async function rightClick(page: Page, locator: ReturnType<Page['locator']>) {
  await locator.click({ button: 'right' })
  await expect(menu(page)).toBeVisible()
}
async function rightClickBlank(page: Page) {
  const head = page.locator('.site-table thead')
  if (await head.isVisible()) {
    await head.click({ button: 'right' })
  } else {
    const wrap = page.locator('[data-ctx="site-blank"]')
    const box = await wrap.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.click(box!.x + box!.width - 20, box!.y + box!.height - 20, { button: 'right' })
  }
  await expect(menu(page)).toBeVisible()
}

test('site row menu locks the clicked row and toggles star', async ({ page }) => {
  await boot(page)
  const row = page.locator('[data-site-id="s1"]')
  await rightClick(page, row)
  await expect(page.locator('.row-selected')).toHaveCount(1)
  await expect(menu(page)).toHaveCSS('width', '200px')
  await expect(menu(page).locator('[role="menuitem"]').first()).toHaveCSS('height', '32px')
  await expect(menu(page)).toContainText('在浏览器中打开')
  await expect(menu(page)).toContainText('复制为 Markdown')
  await expect(menu(page)).toContainText('网站信息')
  await screenshot(page, 'menu-site-row')
  await item(page, '添加星标').click()
  await expect(menu(page)).toHaveCount(0)
  await expect(page.locator('[data-site-id="s1"] [title="取消星标"]')).toHaveCount(1)
})

test('multi-selection keeps batch actions only and checks the locked IDs', async ({ page }) => {
  await boot(page)
  await page.locator('tbody .n-checkbox').nth(0).click()
  await page.locator('tbody .n-checkbox').nth(1).click()
  await rightClick(page, page.locator('[data-site-id="s1"]'))
  await expect(page.locator('.row-selected')).toHaveCount(2)
  await expect(menu(page)).toContainText('检测所选')
  await expect(menu(page)).not.toContainText('编辑')
  await expect(menu(page)).not.toContainText('网站信息')
  await screenshot(page, 'menu-site-multi')
  await item(page, '检测所选').click()
  await expect(page.locator('tbody .status.ok')).toHaveCount(2)
})

test('category menu respects depth and creates a subcategory', async ({ page }) => {
  await boot(page)
  await rightClick(page, page.locator('[data-category-id="cat-dev"]'))
  await expect(menu(page)).toContainText('添加网站')
  await expect(menu(page)).toContainText('新建子分类')
  await expect(menu(page)).toContainText('重命名')
  await expect(menu(page)).toContainText('移动分类…')
  await expect(menu(page)).toContainText('检测此分类')
  await expect(menu(page)).toContainText('导出 Markdown')
  await expect(menu(page)).toContainText('删除分类')
  await screenshot(page, 'menu-category')
  await item(page, '新建子分类').click()
  await expect(page.locator('[data-testid="modal-add-category"]')).toBeVisible()
  await page.locator('[data-testid="modal-add-category"] input').fill('新子分类')
  await page.getByRole('button', { name: '创建', exact: true }).click()
  await expect(page.getByRole('complementary')).toContainText('新子分类')

  await rightClick(page, page.locator('[data-category-id="cat-fe-sub"]'))
  await expect(menu(page)).not.toContainText('新建子分类')
  await page.keyboard.press('Escape')
})

test('tag menu renames a tag and updates the sidebar', async ({ page }) => {
  await boot(page)
  await rightClick(page, page.locator('[data-tag="前端"]'))
  await expect(menu(page)).toContainText('重命名标签')
  await expect(menu(page)).toContainText('合并标签…')
  await expect(menu(page)).toContainText('检测关联网站')
  await expect(menu(page)).toContainText('删除标签')
  await screenshot(page, 'menu-tag')
  await item(page, '重命名标签').click()
  const dialog = page.locator('.n-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('input').fill('前端组')
  await dialog.getByRole('button', { name: '确定' }).click()
  await expect(page.locator('[data-tag="前端组"]')).toBeVisible()
})

test('recycle menu restores or permanently deletes with confirmation', async ({ page }) => {
  await boot(page)
  await page.getByRole('complementary').getByText('回收站').first().click()
  await rightClick(page, page.locator('[data-recycle-id="r1"]'))
  await expect(menu(page)).toContainText('恢复')
  await expect(menu(page)).toContainText('复制网址')
  await expect(menu(page)).toContainText('彻底删除…')
  await screenshot(page, 'menu-recycle')
  await item(page, '彻底删除…').click()
  const dialog = page.locator('.n-dialog')
  await expect(dialog).toContainText('不可恢复')
  await dialog.getByRole('button', { name: '彻底删除' }).click()
  await expect(page.getByText('回收站为空')).toBeVisible()
})

test('input, readonly and contenteditable targets get the native edit menu', async ({ page }) => {
  await boot(page)
  await rightClick(page, page.locator('[data-testid="search-input"] input'))
  await expect(menu(page)).toContainText('撤销')
  await expect(menu(page)).toContainText('剪切')
  await expect(menu(page)).toContainText('粘贴')
  await expect(menu(page)).toContainText('全选')
  await screenshot(page, 'menu-input')
  await page.keyboard.press('Escape')

  await page.evaluate(() => {
    const input = document.createElement('input')
    input.id = 'readonly-probe'
    input.value = 'read only'
    input.readOnly = true
    document.body.appendChild(input)
    const disabled = document.createElement('input')
    disabled.id = 'disabled-probe'
    disabled.value = 'disabled'
    disabled.disabled = true
    document.body.appendChild(disabled)
    const edit = document.createElement('div')
    edit.id = 'edit-probe'
    edit.contentEditable = 'true'
    edit.textContent = 'editable'
    document.body.appendChild(edit)
  })
  await rightClick(page, page.locator('#readonly-probe'))
  const cut = menu(page).locator('[role="menuitem"]').filter({ hasText: '剪切' })
  await expect(cut).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await rightClick(page, page.locator('#edit-probe'))
  await expect(menu(page)).toContainText('粘贴')
  await page.keyboard.press('Escape')
  const disabledBox = await page.locator('#disabled-probe').boundingBox()
  await page.mouse.click(disabledBox!.x + 5, disabledBox!.y + 5, { button: 'right' })
  await expect(menu(page)).toHaveCount(0)
})

test('list blank menu adds, batch-adds, clipboard-adds, selects all and opens list settings', async ({ page }) => {
  await boot(page)
  await rightClickBlank(page)
  await expect(menu(page)).toContainText('添加网站…')
  await expect(menu(page)).toContainText('批量添加…')
  await expect(menu(page)).toContainText('从剪贴板添加…')
  await expect(menu(page)).toContainText('全选')
  await expect(menu(page)).toContainText('列表显示设置…')
  await screenshot(page, 'menu-list-blank')
  await item(page, '列表显示设置…').click()
  // 直接打开全局设置并定位「列表与显示」，不再有独立弹窗
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await expect(page.locator('[data-testid="list-pane"]')).toBeVisible()
  await page.keyboard.press('Escape')

  await rightClickBlank(page)
  await item(page, '批量添加…').click()
  await expect(page.locator('[data-testid="modal-add-edit"] textarea').first()).toBeVisible()
  await page.keyboard.press('Escape')

  await rightClickBlank(page)
  await item(page, '从剪贴板添加…').click()
  await expect(page.locator('[data-testid="modal-add-edit"] textarea').first()).toHaveValue(/https:\/\/clip1\.dev/)
})

test('titlebar and modal background close the menu without opening a new one', async ({ page }) => {
  await boot(page)
  await rightClick(page, page.locator('[data-site-id="s1"]'))
  await page.locator('.titlebar').click({ button: 'right' })
  await expect(menu(page)).toHaveCount(0)
  await page.locator('[data-testid="btn-settings"]').click()
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
  await page.locator('[data-testid="modal-settings"]').click({ position: { x: 8, y: 8 }, button: 'right' })
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('menu stays inside the viewport and does not offset under 150% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await page.addInitScript(() => {
    ;(window as any).__ctxPoint = null
    document.addEventListener('contextmenu', (e) => {
      ;(window as any).__ctxPoint = { x: e.clientX, y: e.clientY }
    }, true)
  })
  await boot(page, { zoom: 150 })
  const row = page.locator('[data-site-id="s1"]')
  const box = await row.boundingBox()
  expect(box).not.toBeNull()
  const clickX = box!.x + 30
  const clickY = box!.y + 10
  await page.mouse.click(clickX, clickY, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  const menuBox = await menu(page).boundingBox()
  expect(menuBox).not.toBeNull()
  const point = await page.evaluate(() => (window as any).__ctxPoint as { x: number; y: number })
  expect(point).not.toBeNull()
  // 菜单 Teleport 到 body，fixed 坐标不被 .app 的 scale 影响；底部空间不足时按四边避让上移。
  expect(Math.abs(menuBox!.x - point.x)).toBeLessThan(8)
  if (point.y + menuBox!.height <= 600 - 6) {
    expect(Math.abs(menuBox!.y - point.y)).toBeLessThan(8)
  } else {
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(600)
  }
  await screenshot(page, 'menu-zoom-150')
  await page.keyboard.press('Escape')

  // 底部空间不足：最后一行右键，菜单应上移并留在视口内。
  await page.locator('[data-site-id="s5"]').click({ button: 'right' })
  await expect(menu(page)).toBeVisible()
  const bottomBox = await menu(page).boundingBox()
  expect(bottomBox).not.toBeNull()
  expect(bottomBox!.x).toBeGreaterThanOrEqual(0)
  expect(bottomBox!.y).toBeGreaterThanOrEqual(0)
  expect(bottomBox!.x + bottomBox!.width).toBeLessThanOrEqual(900)
  expect(bottomBox!.y + bottomBox!.height).toBeLessThanOrEqual(600)
  await screenshot(page, 'menu-edge-bottom')
  await page.keyboard.press('Escape')

  // 右侧空间不足：表头最右侧右键，菜单应左移并留在视口内。
  const head = page.locator('.site-table thead')
  const headBox = await head.boundingBox()
  expect(headBox).not.toBeNull()
  await page.mouse.click(Math.min(headBox!.x + headBox!.width - 8, 890), headBox!.y + 5, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  const edgeBox = await menu(page).boundingBox()
  expect(edgeBox).not.toBeNull()
  expect(edgeBox!.x).toBeGreaterThanOrEqual(0)
  expect(edgeBox!.y).toBeGreaterThanOrEqual(0)
  expect(edgeBox!.x + edgeBox!.width).toBeLessThanOrEqual(900)
  expect(edgeBox!.y + edgeBox!.height).toBeLessThanOrEqual(600)
  await screenshot(page, 'menu-edge-right')
})

test('keyboard navigation, Enter, Escape and scroll close the menu', async ({ page }) => {
  await boot(page)
  await rightClick(page, page.locator('[data-site-id="s1"]'))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(menu(page)).toHaveCount(0)
  await expect(page.locator('[data-site-id="s1"] [title="取消星标"]')).toHaveCount(1)

  await rightClick(page, page.locator('[data-site-id="s2"]'))
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)

  await rightClick(page, page.locator('[data-site-id="s3"]'))
  await page.waitForTimeout(200)
  await page.locator('main').evaluate(el => { el.dispatchEvent(new Event('scroll')) })
  await expect(menu(page)).toHaveCount(0)
})

test('empty library disables select all but keeps add entries', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).__empty = true
  })
  await page.addInitScript(() => {
    const w = window as any
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
          case 'get_settings': return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 0, concurrency: 1 }
          case 'get_data_location': return { dir: 'fixture', isFallback: false }
          case 'is_maximized': return false
          case 'mark_boot_started': case 'show_main_window': case 'save_data': case 'set_settings': return { ok: true }
          default: return undefined
        }
      },
    }
  })
  await page.goto('/')
  await expect(page.locator('.empty-state')).toBeVisible()
  await rightClickBlank(page)
  const selectAll = menu(page).locator('[role="menuitem"]').filter({ hasText: '全选' })
  await expect(selectAll).toHaveAttribute('aria-disabled', 'true')
  await expect(item(page, '添加网站…')).toBeEnabled()
  await expect(item(page, '批量添加…')).toBeEnabled()
})
