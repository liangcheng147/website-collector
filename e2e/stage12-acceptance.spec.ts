/**
 * 阶段 12 用户截图验收：空库空态、缩放焦点、管理与设置入口、健康页空态。
 * 全部 IPC 使用内存桩；截图写入 output/stage12/，不提交。
 */
import { test, expect, type Page, type Locator } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOT_ROOT = path.resolve('output/stage12')

interface MockOptions {
  sites?: number
  checked?: number
  unknown?: number
  dead?: number
  palette?: string
  theme?: 'system' | 'light' | 'dark'
  zoom?: number
}

async function mock(page: Page, options: MockOptions = {}) {
  const { sites = 3, checked = 0, unknown = 0, dead = 0, palette = 'graphite', theme = 'system', zoom = 100 } = options
  await page.addInitScript(({ sites, checked, unknown, dead, palette, theme, zoom }) => {
    const ok = Array.from({ length: checked }, (_, i) => ({
      id: 'ok' + i, name: '正常 ' + i, url: 'https://ok' + i + '.example.org/' + i,
      categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00Z', note: '',
    }))
    const unchecked = Array.from({ length: unknown }, (_, i) => ({
      id: 'u' + i, name: '未检测 ' + i, url: 'https://u' + i + '.example.org',
      categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '',
    }))
    const deadList = Array.from({ length: dead }, (_, i) => ({
      id: 'd' + i, name: '失效 ' + i, url: 'https://d' + i + '.example.org',
      categoryId: null, tags: [], status: 'dead', lastCheck: '2026-01-01T00:00:00Z', note: '',
    }))
    const filler = Array.from({ length: Math.max(0, sites - checked - unknown - dead) }, (_, i) => ({
      id: 's' + i, name: '站点 ' + i, url: 'https://s' + i + '.example.org/' + i,
      categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00Z', note: '',
    }))
    const list = [...ok, ...unchecked, ...deadList, ...filler]
    ;(window as unknown as { __added: unknown[] }).__added = []
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories: [], sites: list, recycleBin: [], tags: [] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'submit_action': {
            const added = (window as unknown as { __added: unknown[] }).__added
            added.push(args.action)
            return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 }, data: { version: 1, categories: [], sites: [...list, { id: 'new', name: '新站', url: 'https://new.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' }], recycleBin: [], tags: [] } }
          }
          case 'get_settings': return {
            theme, palette, zoom, sidebarCollapsed: [], collapsedCategories: [],
            autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
            checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
          }
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: '/tmp/stage12', isFallback: false }
          case 'get_data_file_path': return '/tmp/stage12/data.json'
          case 'get_data_usage': return { sites: list.length, categories: 0, tags: 0, bytes: 2048 }
          case 'list_backups': return []
          case 'plugin:app|version': return '0.5.0-test'
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': return { status: 'ok', usedUrl: args.url }
          case 'verify_site_webview_cmd': return { status: 'ok', usedUrl: args.url }
          case 'fetch_site_title_cmd': return 'Title'
          case 'fetch_favicon_cmd': return null
          case 'read_favicon_cmd': return null
          case 'is_maximized': return false
          case 'is_autostart_enabled': case 'is_tray_available': return false
          case 'is_global_shortcut_registered': return false
          case 'plugin:event|listen': return 1
          case 'plugin:window|is_maximized': return false
          case 'plugin:dialog|open': return 'C:/test.csv'
          case 'plugin:dialog|save': return 'C:/out.csv'
          default: return undefined
        }
      },
    }
  }, { sites, checked, unknown, dead, palette, theme, zoom })
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_ROOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_ROOT, name + '.png') })
}

async function openManage(page: Page) {
  const manage = page.locator('[data-testid="side-manage"]')
  if (await manage.isVisible()) await manage.click()
  else await page.locator('[data-testid="side-rail-manage"]').click()
}

const EMPTY_MATRIX = [
  { width: 900, height: 600, zoom: 100 },
  { width: 900, height: 600, zoom: 150 },
  { width: 1200, height: 800, zoom: 100 },
  { width: 1200, height: 800, zoom: 150 },
  // 压力测试：1200×800 + 200%
  { width: 1200, height: 800, zoom: 200 },
]

for (const size of EMPTY_MATRIX) {
  test(`零收藏空态在 ${size.width}x${size.height} ${size.zoom}% 居中且添加/导入可达`, async ({ page }) => {
    await mock(page, { sites: 0, zoom: size.zoom })
    await page.setViewportSize({ width: size.width, height: size.height })
      await page.goto('/')
      const main = page.locator('main.content')
      await expect(page.getByTestId('empty-state')).toBeVisible()
      // 空库不残留表头，也不产生横向滚动
      await expect(main.locator('.site-table')).toBeHidden()
      await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
      const mainBox = await main.boundingBox()
      const emptyBox = await page.getByTestId('empty-state').boundingBox()
      expect(mainBox).not.toBeNull()
      expect(emptyBox).not.toBeNull()
      expect(Math.abs(emptyBox!.x + emptyBox!.width / 2 - (mainBox!.x + mainBox!.width / 2))).toBeLessThan(8)
      expect(emptyBox!.y + emptyBox!.height).toBeLessThanOrEqual(mainBox!.y + mainBox!.height + 1)
      const add = page.getByTestId('empty-add')
      const importBtn = page.getByTestId('empty-import')
      await expect(add).toBeInViewport({ ratio: 1 })
      await expect(importBtn).toBeInViewport({ ratio: 1 })
      await add.click()
      await expect(page.getByTestId('modal-add-edit')).toBeVisible()
      await page.getByTestId('modal-add-edit').getByRole('button', { name: '取消' }).click()
      await expect(page.getByTestId('modal-add-edit')).toBeHidden()
      await importBtn.click()
      await expect(page.getByTestId('modal-import-export')).toBeVisible()
      await shot(page, `empty-${size.width}x${size.height}-z${size.zoom}`)
  })
}

test('横向滚动后无匹配提示居中，恢复列表后表头、列宽与右键正常', async ({ page }) => {
  // 使用手动加宽的列，默认窄窗布局已自动合并网址。
  await page.addInitScript(() => localStorage.setItem('collector-table-layout', JSON.stringify({ widths: { name: 580 } })))
  await mock(page, { sites: 40 })
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/')
  const main = page.locator('main.content')
  await expect(main.locator('.site-table')).toBeVisible()
  const widthsBefore = await main.locator('.site-table thead th').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().width)))
  expect(await main.evaluate(el => {
    el.scrollLeft = el.scrollWidth
    return el.scrollLeft
  })).toBeGreaterThan(0)
  await page.getByTestId('search-input').locator('input').fill('no-matching-site-9876')
  const clear = page.getByTestId('empty-clear')
  await expect(clear).toBeInViewport({ ratio: 1 })
  await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  const mainBox = await main.boundingBox()
  const clearBox = await clear.boundingBox()
  expect(Math.abs(clearBox!.x + clearBox!.width / 2 - (mainBox!.x + mainBox!.width / 2))).toBeLessThan(6)
  await clear.click()
  await expect(main.locator('.site-table')).toBeVisible()
  const widthsAfter = await main.locator('.site-table thead th').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().width)))
  expect(widthsAfter).toEqual(widthsBefore)
  const firstRow = main.locator('.site-table tbody tr:not([aria-hidden="true"])').first()
  await firstRow.click({ button: 'right' })
  const menu = page.locator('.context-menu')
  await expect(menu).toBeVisible()
  await expect(menu.getByText('检测', { exact: false }).first()).toBeVisible()
  await shot(page, 'filter-empty-restored-900x600')
})

test('暮紫主题 150% 添加网站只有外层焦点，中文标签回车可加，保存/取消可点', async ({ page }) => {
  await mock(page, { sites: 2, palette: 'iris', theme: 'light', zoom: 150 })
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/')
  await page.getByTestId('btn-add').click()
  const modal = page.getByTestId('modal-add-edit')
  await expect(modal).toBeVisible()

  async function assertOuterFocusOnly(input: Locator, container: string) {
    await expect(input).toBeFocused()
    await expect(input).toHaveCSS('outline-style', 'none')
    await expect(input).toHaveCSS('box-shadow', 'none')
    const outer = await input.evaluate((el, selector) => {
      const box = el.closest(selector) as HTMLElement | null
      if (!box) return { cls: '', ring: 'missing' }
      const border = box.querySelector('.n-input__state-border, .n-base-selection__state-border') as HTMLElement | null
      const cs = border ? getComputedStyle(border) : null
      return {
        cls: box.className,
        ring: cs ? `${cs.boxShadow}|${cs.borderTopColor}|${cs.borderTopWidth}` : 'none',
      }
    }, container)
    expect(outer.cls, `外层容器应带焦点状态：${outer.cls}`).toMatch(/focus|active/)
    expect(outer.ring).not.toBe('none')
  }

  const urlInput = modal.getByTestId('input-url').locator('input')
  await urlInput.click()
  await assertOuterFocusOnly(urlInput, '.n-input')
  await urlInput.fill('https://focus.example.org')

  const nameInput = modal.getByTestId('input-name').locator('input')
  await nameInput.click()
  await assertOuterFocusOnly(nameInput, '.n-input')
  await nameInput.fill('焦点测试')

  const tagItem = modal.locator('.n-form-item', { hasText: '标签' }).last()
  const tagSelection = tagItem.locator('.n-base-selection')
  const tagInput = tagSelection.locator('input')
  await tagSelection.click()
  await expect(tagInput).toBeFocused()
  await expect(tagInput).toHaveCSS('outline-style', 'none')
  await expect(tagInput).toHaveCSS('box-shadow', 'none')
  expect(await tagSelection.getAttribute('class')).toMatch(/active|focus/)
  await page.keyboard.type('中文标签')
  await page.keyboard.press('Enter')
  await expect(tagSelection).toContainText('中文标签')

  // 滚动正文后保存与取消仍完整可点
  const modalBox = await modal.boundingBox()
  await page.mouse.move(modalBox!.x + modalBox!.width / 2, modalBox!.y + modalBox!.height / 2)
  await page.mouse.wheel(0, 1200)
  await page.waitForTimeout(150)
  const save = page.getByTestId('btn-save')
  const cancel = modal.getByRole('button', { name: '取消' })
  await expect(save).toBeInViewport({ ratio: 1 })
  await expect(cancel).toBeInViewport({ ratio: 1 })
  await expect(cancel).toBeEnabled()
  // 键盘焦点仍然清楚：Tab 到按钮上有可见焦点环
  await cancel.focus()
  await page.keyboard.press('Tab')
  const focusRing = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    return { tag: el.tagName, shadow: getComputedStyle(el).boxShadow, outline: getComputedStyle(el).outlineStyle }
  })
  expect(focusRing.tag).toBe('BUTTON')
  expect(focusRing.shadow === 'none' && focusRing.outline === 'none').toBe(false)

  await save.click()
  await expect(modal).toBeHidden()
  const addedRow = page.locator('.site-table tbody tr', { hasText: '焦点测试' })
  await expect(addedRow).toHaveCount(1)
  await shot(page, 'iris-z150-add-focus')
  // 窄窗保留标签列，横向滚动即可查看保存结果。
  await addedRow.locator('.tags-cell').scrollIntoViewIfNeeded()
  await expect(addedRow.locator('.tags-cell')).toBeInViewport()
  await expect(addedRow).toContainText('中文标签')
})

test('侧栏展开折叠后管理入口与设置导航完整可用', async ({ page }) => {
  await mock(page, { sites: 5, dead: 2 })
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  const sidebar = page.locator('aside')
  await expect(page.getByTestId('side-manage')).toBeVisible()
  await expect(page.getByTestId('sidebar-rail')).toBeHidden()
  // 主工具栏不重复显示管理按钮
  await expect(page.locator('.topbar').getByText('管理中心')).toHaveCount(0)
  await expect(page.locator('.topbar [data-testid^="btn-manage"]')).toHaveCount(0)
  // 失效清理仍有入口
  await expect(sidebar.getByText('失效链接')).toBeVisible()
  // 齿轮打开设置
  await page.getByTestId('btn-settings').click()
  const settings = page.getByTestId('modal-settings')
  await expect(settings).toBeVisible()
  const nav = settings.locator('.settings-nav')
  const navMetrics = await nav.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }))
  expect(navMetrics.scroll).toBeLessThanOrEqual(navMetrics.client + 1)
  const navRects = await settings.locator('.settings-nav-name').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  }))
  for (let i = 0; i < navRects.length; i++) {
    for (let j = i + 1; j < navRects.length; j++) {
      const a = navRects[i], b = navRects[j]
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      expect(overlap, `导航项 ${i} 与 ${j} 重叠`).toBe(false)
    }
  }
  await page.getByTestId('settings-tab-theme').click()
  await expect(page.getByTestId('appearance-pane')).toBeVisible()
  await expect(page.getByTestId('btn-apply-appearance')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('btn-cancel-appearance')).toBeInViewport({ ratio: 1 })
  const themeNames = await settings.locator('.theme-card-name').allTextContents()
  expect(themeNames).toHaveLength(8)
  for (const name of themeNames) expect(name.trim().length).toBeGreaterThan(0)
  await expect(settings.locator('.theme-check')).toHaveCount(1)
  for (const card of await settings.locator('[data-testid^="theme-card-"]').all()) {
    expect(await card.locator('.theme-swatches i').count()).toBeGreaterThanOrEqual(2)
  }
  // 切换显示模式后主题名与色块仍完整
  await page.getByTestId('appearance-mode-dark').click()
  await expect(settings.locator('.theme-card-name')).toHaveCount(8)
  for (const card of await settings.locator('[data-testid^="theme-card-"]').all()) {
    expect(await card.locator('.theme-swatches i').count()).toBeGreaterThanOrEqual(2)
  }
  await shot(page, 'settings-appearance-1200x800')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()

  // 折叠后左下管理入口仍可达
  await page.getByTestId('side-fold-toggle').click()
  await expect(page.getByTestId('sidebar-rail')).toBeVisible()
  await expect(page.getByTestId('side-manage')).toBeHidden()
  await expect(page.getByTestId('side-rail-manage')).toBeVisible()
  await expect(page.getByTestId('side-rail-dead')).toBeVisible()
  await page.getByTestId('side-rail-manage').click()
  await expect(page.locator('.manage-tabs')).toBeVisible()
  await page.locator('.manage-tabs button[data-name="health"]').click()
  await expect(page.getByTestId('health-cleanup')).toBeVisible()
  await shot(page, 'manage-collapsed-1200x800')
})

test('健康页无异常时提示居中，首列无小虚线框', async ({ page }) => {
  await mock(page, { sites: 503, checked: 501, unknown: 2 })
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto('/')
  await openManage(page)
  await page.locator('.manage-tabs button[data-name="health"]').click()
  const empty = page.getByTestId('health-empty')
  await expect(empty).toBeVisible()
  await expect(empty.locator('b')).toContainText('还有 2 个站点未检测')
  const pageBox = await page.locator('[data-testid="manage-health"]').boundingBox()
  const emptyBox = await empty.boundingBox()
  expect(Math.abs(emptyBox!.x + emptyBox!.width / 2 - (pageBox!.x + pageBox!.width / 2))).toBeLessThan(10)
  const metrics = await page.getByTestId('health-empty-cell').evaluate(el => {
    const cs = getComputedStyle(el)
    const before = getComputedStyle(el, '::before')
    return {
      border: cs.borderTopStyle,
      beforeWidth: parseFloat(before.width) || 0,
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
    }
  })
  expect(metrics.border).not.toBe('dashed')
  expect(metrics.beforeWidth).toBe(0)
  expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW + 1)
  await shot(page, 'health-empty-1200x800')
})

for (const palette of ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint']) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${palette}/${theme} 主界面与设置导航无裁剪`, async ({ page }) => {
      await mock(page, { sites: 5, palette, theme })
      await page.setViewportSize({ width: 1200, height: 800 })
      await page.goto('/')
      await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
      const topbar = await page.evaluate(() => {
        const bar = document.querySelector('.topbar') as HTMLElement
        return { scroll: bar.scrollWidth, client: bar.clientWidth }
      })
      expect(topbar.scroll).toBeLessThanOrEqual(topbar.client + 1)
      await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
      await page.getByTestId('btn-settings').click()
      await expect(page.getByTestId('modal-settings')).toBeVisible()
      const navClipped = await page.locator('.settings-nav-name').evaluateAll(els => els
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => el.textContent?.trim() ?? ''))
      expect(navClipped, '设置导航文字被裁剪').toEqual([])
      await shot(page, `theme-${palette}-${theme}`)
    })
  }
}
