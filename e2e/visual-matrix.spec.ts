/**
 * 11-I2 视觉与布局矩阵：不同窗口尺寸与缩放下的真实裁剪断言，并输出
 * 用户原图 01/02/03 对应的修复后截图到 output/playwright/visual-matrix/。
 * 全部 IPC 使用内存桩。
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOT_ROOT = path.resolve('output/playwright/visual-matrix')

const MATRIX = [
  { width: 1280, height: 800, zoom: 1, tag: '1280x800-z100' },
  { width: 1200, height: 800, zoom: 1.25, tag: '1200x800-z125' },
  { width: 900, height: 600, zoom: 1, tag: '900x600-z100' },
  { width: 768, height: 600, zoom: 1.5, tag: '768x600-z150' },
] as const

async function mock(page: Page) {
  await page.addInitScript(() => {
    const unknown = [
      { id: 'u1', name: '未检测 A', url: 'https://u1.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: 'u2', name: '未检测 B', url: 'https://u2.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    const checked = Array.from({ length: 501 }, (_, i) => ({
      id: 's' + i, name: '站点 ' + i, url: 'https://s' + i + '.example.org/' + i,
      categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00Z', note: '',
    }))
    const sites = [...checked, ...unknown]
    const state: { checked: string[] } = { checked: [] }
    ;(window as unknown as { __checked: string[] }).__checked = state.checked
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
      checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    function loadSettings() {
      try {
        const raw = localStorage.getItem('mock-settings')
        return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
      } catch {
        return { ...defaults }
      }
    }
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories: [], sites, recycleBin: [], tags: [] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': return { ok: true }
          case 'get_settings': return loadSettings()
          case 'set_settings': localStorage.setItem('mock-settings', JSON.stringify(args.settings)); return undefined
          case 'get_data_location': return { dir: '/tmp/i2-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/i2-data/data.json'
          case 'get_data_usage': return { sites: sites.length, categories: 0, tags: 0, bytes: 2048 }
          case 'list_backups': return []
          case 'plugin:app|version': return '0.5.0-test'
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': state.checked.push(String(args.url)); return { status: 'ok', usedUrl: args.url }
          case 'is_maximized': return false
          case 'is_autostart_enabled': case 'is_tray_available': return false
          case 'is_global_shortcut_registered': return false
          case 'plugin:event|listen': return 1
          case 'plugin:window|is_maximized': return false
          default: return undefined
        }
      },
    }
  })
}

test('横向滚动后筛选为空，提示和操作仍在可视区域中心', async ({ page }) => {
  // 使用手动加宽的列，默认窄窗布局已自动合并网址。
  await page.addInitScript(() => localStorage.setItem('collector-table-layout', JSON.stringify({ widths: { name: 580 } })))
  await mock(page)
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/')
  const main = page.locator('main.content')
  await expect(main.locator('.site-table')).toBeVisible()
  expect(await main.evaluate(el => {
    el.scrollLeft = el.scrollWidth
    return el.scrollLeft
  })).toBeGreaterThan(0)
  await page.getByTestId('search-input').locator('input').fill('no-matching-site-9876')
  const clear = page.getByTestId('empty-clear')
  await expect(clear).toBeInViewport({ ratio: 1 })
  await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  const bounds = await main.boundingBox()
  const button = await clear.boundingBox()
  expect(Math.abs(button!.x + button!.width / 2 - bounds!.x - bounds!.width / 2)).toBeLessThan(6)
  await clear.click()
  await expect(main.locator('.site-table')).toBeVisible()
})

test('小窗口放大后网址和标签输入只有外层焦点，保存仍可见', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 900, height: 600 })
  await page.addInitScript(() => localStorage.setItem('mock-settings', JSON.stringify({ zoom: 150, palette: 'iris' })))
  await page.goto('/')
  await page.getByTestId('btn-add').click()
  const modal = page.getByTestId('modal-add-edit')
  for (const field of [modal.getByTestId('input-url'), modal.locator('.n-base-selection').filter({ hasText: '输入新建标签' })]) {
    await field.click()
    const input = modal.locator('input:focus')
    await expect(input).toBeFocused()
    await expect(input).toBeInViewport()
    await expect(input).toHaveCSS('box-shadow', 'none')
    await expect(input).toHaveCSS('outline-style', 'none')
    await expect(modal.getByTestId('btn-save')).toBeInViewport({ ratio: 1 })
  }
})

async function shot(page: Page, tag: string, name: string) {
  const dir = path.join(SHOT_ROOT, tag)
  fs.mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: path.join(dir, name + '.png') })
}

/** 通过应用设置生效缩放（等价用户改设置），不额外给 body 加 zoom。 */
async function applyZoom(page: Page, zoom: number) {
  if (zoom === 1) return
  await page.evaluate(z => {
    const raw = localStorage.getItem('mock-settings')
    const settings = raw ? JSON.parse(raw) : {}
    localStorage.setItem('mock-settings', JSON.stringify({ ...settings, zoom: Math.round(z * 100) }))
  }, zoom)
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
}

/** 文字实际裁剪：内容宽于可视宽且没有换行空间 */
async function clippedText(page: Page, selector: string) {
  return page.locator(selector).evaluateAll(els => els
    .filter(el => {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') return false
      const text = el.textContent?.trim() ?? ''
      if (!text) return false
      return el.scrollWidth > el.clientWidth + 1
    })
    .map(el => ({ text: (el.textContent ?? '').trim().slice(0, 24), scroll: el.scrollWidth, client: el.clientWidth })))
}

for (const size of MATRIX) {
  test(`视觉矩阵 ${size.tag}：顶部检测范围、设置导航、健康空态无裁剪`, async ({ page }) => {
    await mock(page)
    await page.setViewportSize({ width: size.width, height: size.height })
    await page.goto('/')
    await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
    await applyZoom(page, size.zoom)

    // 01 对应：检测范围选择器
    const scope = page.getByTestId('check-scope')
    await expect(scope).toBeVisible()
    const scopeBox = await scope.boundingBox()
    expect(scopeBox).not.toBeNull()
    expect(scopeBox!.width).toBeGreaterThanOrEqual(120)
    expect(scopeBox!.height).toBeGreaterThanOrEqual(28)
    const scopeLabel = await scope.locator('.n-base-selection-label').evaluate(el => ({
      scroll: el.scrollWidth, client: el.clientWidth,
    }))
    expect(scopeLabel.scroll).toBeLessThanOrEqual(scopeLabel.client + 1)
    await scope.locator('.n-base-selection').click()
    const menu = page.locator('.n-base-select-menu')
    await expect(menu).toBeVisible()
    await expect(menu).not.toHaveClass(/enter-active|leave-active/, { timeout: 5000 })
    const menuBox = await menu.boundingBox()
    expect(menuBox).not.toBeNull()
    expect(menuBox!.width).toBeGreaterThanOrEqual(144)
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(size.width + 1)
    await shot(page, size.tag, '01-check-scope')
    await page.keyboard.press('Escape')

    // 02 对应：设置导航与外观页
    await page.click('[data-testid="btn-settings"]')
    await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
    const navClipped = await clippedText(page, '.settings-nav-name')
    expect(navClipped, '设置导航文字被裁剪').toEqual([])
    const modalBox = await page.locator('[data-testid="modal-settings"]').boundingBox()
    expect(modalBox).not.toBeNull()
    expect(modalBox!.width).toBeLessThanOrEqual(size.width + 1)
    expect(modalBox!.x + modalBox!.width).toBeLessThanOrEqual(size.width + 1)
    expect(modalBox!.height).toBeLessThanOrEqual(size.height + 1)
    expect(modalBox!.y + modalBox!.height).toBeLessThanOrEqual(size.height + 1)
    await shot(page, size.tag, '02-settings')
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()

    // 03 对应：链接健康空态（503 站点 / 2 未检测）
    const manage = page.locator('[data-testid="side-manage"]')
    if (await manage.isVisible()) await manage.click()
    else await page.locator('[data-testid="side-rail-manage"]').click()
    await page.locator('.manage-tabs button[data-name="health"]').click()
    const empty = page.locator('[data-testid="health-empty"]')
    await expect(empty).toBeVisible()
    const health = await empty.evaluate(el => ({
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      scrollH: el.scrollHeight,
      clientH: el.clientHeight,
      title: (el.querySelector('b') as HTMLElement).textContent?.trim(),
    }))
    expect(health.title).toContain('还有 2 个站点未检测')
    expect(health.scrollW).toBeLessThanOrEqual(health.clientW + 1)
    expect(health.scrollH).toBeLessThanOrEqual(health.clientH + 1)
    const healthClipped = await clippedText(page, '[data-testid="health-empty"] b, [data-testid="health-empty"] .hint')
    expect(healthClipped, '健康空态文字被裁剪').toEqual([])
    await shot(page, size.tag, '03-health-empty')

    // 用户操作核对：选择「长期未检测」后检测，只请求超过 30 天或从未检测的站点
    await page.locator('[data-testid="manage-back"]').click()
    await expect(page.locator('[data-testid="btn-check-all"]')).toBeVisible()
    await scope.locator('.n-base-selection').click()
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(scope).toContainText('长期未检测')
    await page.click('[data-testid="btn-check-all"]')
    await expect.poll(() => page.evaluate(() => (window as unknown as { __checked: string[] }).__checked.length)).toBe(2)
    const operation = await page.evaluate(() => ({
      checked: (window as unknown as { __checked: string[] }).__checked,
      saved: JSON.parse(localStorage.getItem('mock-settings') || 'null'),
    }))
    expect(operation.checked.sort()).toEqual(['https://u1.example.org', 'https://u2.example.org'])
    expect(operation.saved).toMatchObject({ checkScope: 'stale' })
  })
}
