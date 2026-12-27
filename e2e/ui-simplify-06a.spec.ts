/**
 * 06A 视觉与交互回归矩阵：八主题、用户截图场景、缩放矩阵、键盘与原有缺陷防回归。
 * 缩放一律通过应用设置（mock-settings.zoom）生效，不再给 body 追加 zoom。
 * 仅使用模拟数据与临时 localStorage。
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOT_DIR = path.resolve('output/ui-simplify')
const PALETTES = ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint'] as const

interface Seed {
  palette?: string
  theme?: 'light' | 'dark' | 'system'
  zoom?: number
  tagCount?: number
  categoryCount?: number
  siteCount?: number
  sidebarWidth?: number
}

async function mock(page: Page, seed: Seed = {}) {
  const {
    palette = 'graphite', theme = 'light', zoom = 100,
    tagCount = 9, categoryCount = 16, siteCount = 120, sidebarWidth,
  } = seed
  await page.addInitScript(({ palette, theme, zoom, tagCount, categoryCount, siteCount, sidebarWidth }) => {
    const base = ['前端', '后端', '工具', '文档', '设计', '框架', '数据库', '运维', '测试']
    const tags = Array.from({ length: tagCount }, (_, i) => (i < base.length ? base[i] : `标签${i}`))
    const categories = Array.from({ length: categoryCount }, (_, i) => ({
      id: `cat-${i}`, name: `分类 ${String(i).padStart(2, '0')}`,
      children: i === 0 ? [{ id: 'cat-0-1', name: '深层子分类', children: [] }] : [],
    }))
    const statuses = ['ok', 'error', 'restricted', 'dead', 'unknown']
    const pad = (i: number) => String(i).padStart(5, '0')
    const sites = Array.from({ length: siteCount }, (_, i) => ({
      id: `site-${pad(i)}`,
      name: `站点 ${pad(i)}`,
      url: `https://www.example.org/docs/guide/${pad(i)}?ref=06a`,
      categoryId: i % 20 === 0 ? null : (i % 20 === 1 ? 'cat-0-1' : `cat-${i % categoryCount}`),
      tags: [...new Set([tags[i % tags.length], tags[(i + 1) % tags.length], tags[(i + 2) % tags.length], tags[(i + 3) % tags.length]])],
      status: statuses[i % statuses.length],
      lastCheck: i % 7 === 0 ? null : '2026-12-01T00:00:00Z',
      checkReason: i % 5 === 0 ? 'HTTP 404 Not Found' : null,
      responseMs: i % 7 === 0 ? null : 120 + (i % 800),
      note: i % 11 === 0 ? `备注摘要 ${pad(i)}` : '',
      starred: i % 97 === 0,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }))
    const settings = {
      theme, palette, zoom, sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
      checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    const w = window as any
    w.__calls = [] as string[]
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as any).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories, sites, recycleBin: [], tags }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data': case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'get_settings': {
            const raw = localStorage.getItem('mock-settings')
            return raw ? { ...settings, ...JSON.parse(raw) } : settings
          }
          case 'set_settings': localStorage.setItem('mock-settings', JSON.stringify(args.settings)); return undefined
          case 'get_data_location': return { dir: '/tmp/06a', isFallback: false }
          case 'get_data_usage': return { dir: '/tmp/06a', dataBytes: 100, dataFiles: 1, backupBytes: 0, backupFiles: 0, totalBytes: 100, backupDir: '/tmp/06a/backups', backupIsCustom: false }
          case 'list_backups': return []
          case 'is_maximized': return false
          case 'is_autostart_enabled': case 'is_tray_available': return false
          case 'is_global_shortcut_registered': return false
          case 'check_connectivity_cmd': return true
          case 'check_site_once_cmd': return { status: 'ok', usedUrl: args.url, responseMs: 88 }
          case 'plugin:event|listen': return 1
          default: return undefined
        }
      },
    }
    if (sidebarWidth) localStorage.setItem('site-collector-sidebar-width', String(sidebarWidth))
  }, { palette, theme, zoom, tagCount, categoryCount, siteCount, sidebarWidth })
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: 'disabled' })
}

/** 解析 rgb()/rgba()/color(srgb …)，计算 WCAG 对比度。 */
/** 键盘焦点可见：元素自身焦点环，或 Naive 输入/选择器包装层的 focus 态。 */
async function hasVisibleFocus(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el) return false
    const cs = getComputedStyle(el)
    const wrapperFocus = !!el.closest('.n-input--focus, .n-base-selection--active, .n-input-number--focus')
    return el.matches(':focus-visible') && (cs.outlineStyle !== 'none' || cs.boxShadow !== 'none' || wrapperFocus)
  })
}

for (const palette of PALETTES) {
  for (const mode of ['light', 'dark'] as const) {
    for (const size of [{ width: 900, height: 600 }, { width: 1200, height: 800 }]) {
      test(`06A 主题 ${palette}/${mode} ${size.width}x${size.height}`, async ({ page }) => {
        await page.setViewportSize(size)
        await mock(page, { palette, theme: mode, siteCount: 60 })
        await expect(page.locator('html')).toHaveAttribute('data-palette', palette)
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode)

        // 展开/收起分组
        const tagGroup = page.locator('[data-testid="sidebar-tags"]')
        await expect(tagGroup.locator('.tag-list')).toBeVisible()
        await page.locator('.sidebar .group-label').filter({ hasText: '标签' }).click()
        await expect(tagGroup.locator('.tag-list')).toHaveCount(0)
        await page.locator('.sidebar .group-label').filter({ hasText: '标签' }).click()
        await expect(tagGroup.locator('.tag-list')).toBeVisible()

        // 选中态与结果集
        await tagGroup.locator('.tag-chip').first().click()
        await expect(tagGroup.locator('.tag-chip.active')).toHaveCount(1)
        await expect(page.locator('tbody tr[data-site-id]')).not.toHaveCount(0)
        await tagGroup.locator('.tag-chip.active').first().click()
        await expect(tagGroup.locator('.tag-chip.active')).toHaveCount(0)

        // 键盘焦点可见
        await page.keyboard.press('Tab')
        expect(await hasVisibleFocus(page)).toBe(true)

        // 管理入口与设置可见
        await expect(page.getByTestId('side-manage')).toBeVisible()
        await expect(page.getByTestId('btn-settings')).toBeVisible()

        // 关键文字对比度（Canvas 解析 oklab/oklch 等颜色空间后计算 WCAG 比值）
        await page.mouse.move(1, 1)
        const ratios = await page.evaluate(() => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 1
          const ctx = canvas.getContext('2d')!
          const rgb = (c: string): number[] => {
            ctx.fillStyle = '#000'
            ctx.fillStyle = c
            ctx.fillRect(0, 0, 1, 1)
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
            return [r, g, b]
          }
          const lum = (c: string) => {
            const [r, g, b] = rgb(c).map(v => {
              const s = v / 255
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
            })
            return 0.2126 * r + 0.7152 * g + 0.0722 * b
          }
          const ratio = (a: string, b: string) => {
            const la = lum(a); const lb = lum(b)
            return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
          }
          const bgOf = (el: Element): string => {
            let node: Element | null = el
            while (node) {
              const bg = getComputedStyle(node).backgroundColor
              if (bg && bg !== 'transparent' && !bg.includes('rgba(0, 0, 0, 0)')) return bg
              node = node.parentElement
            }
            return 'rgb(255, 255, 255)'
          }
          const read = (sel: string) => {
            const el = document.querySelector(sel)
            if (!el) return null
            return { color: getComputedStyle(el).color, bg: bgOf(el) }
          }
          const chip = read('.sidebar .tag-chip')
          const header = read('.site-table th')
          const group = read('.sidebar .group-label')
          return {
            chip: chip ? ratio(chip.color, chip.bg) : null,
            header: header ? ratio(header.color, header.bg) : null,
            group: group ? ratio(group.color, group.bg) : null,
          }
        })
        if (ratios.chip !== null) expect(ratios.chip, `${palette}/${mode} 标签文字对比度`).toBeGreaterThanOrEqual(3)
        if (ratios.header !== null) expect(ratios.header, `${palette}/${mode} 表头对比度`).toBeGreaterThanOrEqual(3)
        if (ratios.group !== null) expect(ratios.group, `${palette}/${mode} 分组标题对比度`).toBeGreaterThanOrEqual(3)
      })
    }
  }
}

test('06A 用户截图场景：ink 1920x1042 140% 长侧栏原地展开', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1042 })
  await mock(page, { palette: 'ink', theme: 'dark', zoom: 140, tagCount: 24, categoryCount: 30, siteCount: 300, sidebarWidth: 314 })
  await expect(page.locator('.app')).toHaveAttribute('style', /scale\(1\.4\)/)
  const side = page.locator('aside.sidebar')
  expect(Math.abs((await side.boundingBox())!.width - 314 * 1.4)).toBeLessThanOrEqual(2)
  const scroll = side.locator('.sidebar-scroll')
  const more = page.locator('[data-testid="tag-more"]')
  const tagList = page.locator('[data-testid="tag-list"]')

  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  await more.scrollIntoViewIfNeeded()
  await expect(more).toBeInViewport()
  const before = (await tagList.boundingBox())!.height

  await more.click()
  await expect(more).toHaveText('收起')
  await expect(page.locator('[data-testid="tag-panel"]')).toHaveCount(0)
  await expect(tagList.locator('.tag-chip')).toHaveCount(24)
  expect((await tagList.boundingBox())!.height).toBeGreaterThan(before)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  expect(await tagList.evaluate((el: HTMLElement) => getComputedStyle(el).overflowY === 'visible' && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await more.scrollIntoViewIfNeeded()
  await shot(page, '06A-ink-1920x1042-z140-expanded.png')

  // 滚到末尾可选最后一项
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = tagList.locator('.tag-chip').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  await last.click()
  await expect(tagList.locator('.tag-chip.active')).toHaveCount(1)

  // 收起无裁切，底部入口仍可达
  await more.scrollIntoViewIfNeeded()
  await more.click()
  await expect(tagList.locator('.tag-chip')).toHaveCount(6)
  await expect(page.getByTestId('side-manage')).toBeInViewport()
  await expect(side.getByText('回收站')).toBeInViewport()
  await more.scrollIntoViewIfNeeded()
  await shot(page, '06A-ink-1920x1042-z140-collapsed.png')
})

const ZOOM_MATRIX = [
  { width: 900, height: 600, zoom: 80, theme: 'light' },
  { width: 900, height: 600, zoom: 125, theme: 'dark' },
  { width: 900, height: 600, zoom: 150, theme: 'light' },
  { width: 1200, height: 800, zoom: 125, theme: 'dark' },
  { width: 1200, height: 800, zoom: 150, theme: 'light' },
  { width: 1200, height: 800, zoom: 200, theme: 'dark' },
] as const

for (const item of ZOOM_MATRIX) {
  test(`06A 缩放 ${item.width}x${item.height}@${item.zoom}% ${item.theme}：关键入口可操作`, async ({ page }) => {
    await page.setViewportSize({ width: item.width, height: item.height })
    await mock(page, { palette: 'iris', theme: item.theme, zoom: item.zoom, siteCount: 60, tagCount: 12 })
    await expect(page.locator('.app')).toHaveAttribute('style', /scale\(/)

    // 分类、访问历史、标签都可切换结果集
    await page.locator('.tree-row[data-category-id="cat-1"]').click()
    await expect(page.locator('tbody tr[data-site-id]')).not.toHaveCount(0)
    await page.locator('[data-testid="side-history-frequent"]').click()
    await expect(page.locator('[data-testid="side-history-frequent"]')).toHaveClass(/active/)
    await page.locator('.sidebar .tag-chip').first().click()
    await expect(page.locator('.sidebar .tag-chip.active')).toHaveCount(1)

    // 设置面板在视口内
    await page.getByTestId('btn-settings').click()
    const settings = page.getByTestId('modal-settings')
    await expect(settings).toBeVisible()
    const sb = await settings.boundingBox()
    expect(sb!.x).toBeGreaterThanOrEqual(-1)
    expect(sb!.y).toBeGreaterThanOrEqual(-1)
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(item.width + 2)
    expect(sb!.y + sb!.height).toBeLessThanOrEqual(item.height + 2)
    const isPrimary = item.width === 900 && item.zoom === 150
    if (isPrimary) await shot(page, '06A-900x600-z150-settings.png')
    await page.keyboard.press('Escape')

    // 筛选弹层在视口内且可操作
    await page.getByTestId('filter-toggle').click()
    const panel = page.getByTestId('filter-panel')
    await expect(panel).toBeVisible()
    const pb = await panel.boundingBox()
    expect(pb!.x).toBeGreaterThanOrEqual(-1)
    expect(pb!.x + pb!.width).toBeLessThanOrEqual(item.width + 2)
    expect(pb!.y + pb!.height).toBeLessThanOrEqual(item.height + 2)
    await page.locator('[data-testid="filter-saved-toggle"]').click()
    await expect(page.locator('[data-testid="filter-name"]')).toBeVisible()
    if (isPrimary) await shot(page, '06A-900x600-z150-filter-expanded.png')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // 备份管理可打开且关闭按钮可达
    await page.getByTestId('btn-settings').click()
    await page.locator('[data-testid="settings-tab-storage"]').click()
    await page.locator('[data-testid="btn-backup-manager"]').click()
    await expect(page.getByTestId('backup-manager')).toBeVisible()
    const bm = await page.getByTestId('backup-manager').boundingBox()
    expect(bm!.x + bm!.width).toBeLessThanOrEqual(item.width + 2)
    await expect(page.locator('[data-testid="bm-close"]')).toBeVisible()
    if (isPrimary) await shot(page, '06A-900x600-z150-backup-manager.png')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  })
}

test('06A 原有缺陷防回归：输入焦点、空结果提示、空库添加入口、长期未检测文字完整', async ({ page }) => {
  // 使用手动加宽的列，默认窄窗布局已自动合并网址。
  await page.addInitScript(() => localStorage.setItem('collector-table-layout', JSON.stringify({ widths: { name: 580 } })))
  await page.setViewportSize({ width: 900, height: 600 })
  await mock(page, { siteCount: 503 })
  // 网址/标签输入只有外层焦点
  await page.getByTestId('btn-add').click()
  const modal = page.getByTestId('modal-add-edit')
  for (const field of [modal.getByTestId('input-url'), modal.locator('.n-base-selection').filter({ hasText: '输入新建标签' })]) {
    await field.click()
    const input = modal.locator('input:focus')
    await expect(input).toBeFocused()
    await expect(input).toHaveCSS('box-shadow', 'none')
    await expect(input).toHaveCSS('outline-style', 'none')
    await expect(modal.getByTestId('btn-save')).toBeInViewport({ ratio: 1 })
  }
  // 标签下拉先处理 Esc，显式退出添加窗口再检查主页。
  await page.keyboard.press('Escape')
  if (await modal.isVisible()) await modal.getByRole('button', { name: '取消', exact: true }).click()
  await expect(modal).toBeHidden()

  // 宽表横向滚到最右后搜索空结果：提示居中、清除可点
  const main = page.locator('main.content')
  await main.evaluate(el => { el.scrollLeft = el.scrollWidth })
  await expect.poll(() => main.evaluate(el => el.scrollLeft > 0)).toBe(true)
  await page.getByTestId('search-input').locator('input').fill('no-matching-site-9876')
  const clear = page.getByTestId('empty-clear')
  await expect(clear).toBeInViewport({ ratio: 1 })
  await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  const bounds = await main.boundingBox()
  const box = await clear.boundingBox()
  expect(Math.abs(box!.x + box!.width / 2 - bounds!.x - bounds!.width / 2)).toBeLessThan(6)
  await clear.click()
  await expect(main.locator('.site-table')).toBeVisible()

  // 长期未检测文字完整（不截断）
  await page.getByTestId('check-scope').locator('.n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^长期未检测$/ }).click()
  const longText = page.getByTestId('check-scope').locator('.n-base-selection-label')
  await expect(longText).toBeVisible()
  await expect(longText).toContainText('长期未检测')
  expect(await longText.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('06A 空库仍可添加与导入', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await mock(page, { siteCount: 0 })
  await expect(page.locator('main .empty-state')).toBeVisible()
  await page.getByTestId('btn-add').click()
  await expect(page.getByTestId('modal-add-edit')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('btn-more').click()
  await expect(page.locator('[data-testid="btn-import-export"]')).toBeVisible()
  await page.locator('[data-testid="btn-import-export"]').click()
  await expect(page.getByTestId('modal-import-export')).toBeVisible()
})

test('06A 键盘与焦点：Esc 逐层关闭、Ctrl+B 折叠、主列表快捷键不抢输入框', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await mock(page, { siteCount: 60 })
  // Tab / Shift+Tab 焦点可见
  await page.keyboard.press('Tab')
  expect(await hasVisibleFocus(page)).toBe(true)
  await page.keyboard.press('Shift+Tab')

  // Enter / Space 激活键盘焦点
  const addBtn = page.getByTestId('btn-add')
  await addBtn.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('modal-add-edit')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.sidebar .tag-chip').first().focus()
  await page.keyboard.press('Space')
  await expect(page.locator('.sidebar .tag-chip.active')).toHaveCount(1)

  // 主列表快捷键不抢输入框：输入 f 不打开筛选
  const search = page.getByTestId('search-input').locator('input')
  await search.click()
  await search.type('f')
  await expect(search).toHaveValue('f')
  await expect(page.getByTestId('filter-panel')).toHaveCount(0)

  // 筛选层 Esc 关闭并把焦点还给筛选按钮
  await page.getByTestId('filter-toggle').click()
  await expect(page.getByTestId('filter-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('filter-panel')).toHaveCount(0)
  await expect(page.getByTestId('filter-toggle')).toBeFocused()

  // Ctrl+B 折叠/展开
  await page.keyboard.press('Control+b')
  await expect(page.locator('aside.sidebar')).toHaveClass(/folded/)
  await page.keyboard.press('Control+b')
  await expect(page.locator('aside.sidebar')).not.toHaveClass(/folded/)

  // 窄栏浮层 Esc 关闭并回到触发器
  await page.keyboard.press('Control+b')
  await page.locator('[data-testid="side-rail-tags"]').click()
  await expect(page.locator('[data-testid="side-flyout"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="side-flyout"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="side-rail-tags"]')).toBeFocused()
})
