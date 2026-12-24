/**
 * UI-04 设置内容区与留白：标题/正文/单一底栏、短页不拉伸、长页仅正文滚动、主题卡完整。
 * 全部 IPC 使用内存桩。
 */
import { test, expect, type Page } from '@playwright/test'

const SECTIONS = [
  ['general', '常规', 'general'],
  ['theme', '外观与主题', 'appearance'],
  ['display', '显示', 'display'],
  ['list', '列表与显示', 'list'],
  ['favorites', '收藏与行为', 'favorites'],
  ['check', '检查', 'check'],
  ['storage', '数据存储', 'storage'],
  ['maintenance', '维护与修复', 'maintenance'],
  ['shortcuts', '快捷键', 'shortcuts'],
  ['about', '关于', 'about'],
] as const

async function mock(page: Page) {
  await page.addInitScript(() => {
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100,
      sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false,
      autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
      backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    function loadSettings() {
      try {
        const raw = localStorage.getItem('mock-settings')
        return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
      } catch {
        return { ...defaults }
      }
    }
    const sites = [
      { id: 's1', name: '归集文档', url: 'https://docs.example.org/guide', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-20T08:00:00Z', note: '' },
      { id: 's2', name: '港湾工具', url: 'https://harbor.example.org/tools', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-19T08:00:00Z', note: '' },
    ]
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
          case 'get_data_location': return { dir: '/tmp/ui04-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/ui04-data/data.json'
          case 'get_data_usage': return { sites: sites.length, categories: 0, tags: 0, bytes: 1024 }
          case 'list_backups': return []
          case 'plugin:app|version': return '0.5.0-test'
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

async function openSettings(page: Page) {
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  await page.click('[data-testid="btn-settings"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
}

for (const size of [{ width: 1200, height: 800 }, { width: 900, height: 600 }]) {
  test(`设置内容区在 ${size.width}x${size.height} 仅正文滚动且最后一项不被底栏盖住`, async ({ page }) => {
    await mock(page)
    await page.setViewportSize(size)
    await openSettings(page)

    const modal = page.locator('[data-testid="modal-settings"]')
    const box = await modal.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeLessThanOrEqual(Math.min(860, size.width * 0.92) + 1)
    expect(box!.height).toBeLessThanOrEqual(Math.min(620, size.height * 0.9) + 1)

    const content = page.locator('[data-testid="settings-content"]')
    const footer = page.locator('[data-testid="settings-footer"]')

    for (const [key, label, paneId] of SECTIONS) {
      await page.click(`[data-testid="settings-tab-${key}"]`)
      await expect(page.locator(`[data-testid="${paneId}-pane"]`)).toBeVisible()
      await expect(page.locator('.settings-pane-title')).toHaveText(label)
      await expect(page.locator('.settings-pane-desc')).not.toHaveText('')
      // 外观页没有底栏（取消/应用在正文内），其他分区只有一处底栏关闭
      if (key === 'theme') await expect(footer).toHaveCount(0)
      else await expect(footer).toHaveCount(1)

      const metrics = await content.evaluate(el => ({
        overflowY: getComputedStyle(el).overflowY,
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
      }))
      expect(metrics.overflowY).toBe('auto')
      expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW + 1)

      // 滚到底：正文底边不越过底栏，最后一项完整可见
      const bottom = await content.evaluate(el => {
        el.scrollTop = el.scrollHeight
        const contentRect = el.getBoundingClientRect()
        const children = Array.from(el.querySelectorAll('.settings-pane > *'))
        const last = children[children.length - 1] as HTMLElement | undefined
        return {
          contentBottom: contentRect.bottom,
          lastBottom: last ? last.getBoundingClientRect().bottom : contentRect.bottom,
          scrollTop: el.scrollTop,
        }
      })
      const footerBox = (await footer.count()) ? await footer.boundingBox() : null
      if (footerBox) {
        expect(bottom.contentBottom).toBeLessThanOrEqual(footerBox.y + 1)
      } else {
        // 外观页无底栏：正文底边不越过弹窗底边
        const modalBox = await modal.boundingBox()
        expect(bottom.contentBottom).toBeLessThanOrEqual(modalBox!.y + modalBox!.height + 1)
      }
      expect(bottom.lastBottom).toBeLessThanOrEqual(bottom.contentBottom + 1)
      expect(bottom.scrollTop).toBeGreaterThanOrEqual(0)
    }
  })
}

test('短页不拉伸卡片、标题与说明字号符合规范', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)

  const typography = await page.locator('.settings-pane-head').evaluate(el => {
    const title = el.querySelector('.settings-pane-title') as HTMLElement
    const desc = el.querySelector('.settings-pane-desc') as HTMLElement
    return {
      titleSize: getComputedStyle(title).fontSize,
      titleLine: getComputedStyle(title).lineHeight,
      descSize: getComputedStyle(desc).fontSize,
      descLine: getComputedStyle(desc).lineHeight,
    }
  })
  expect(typography.titleSize).toBe('16px')
  expect(typography.titleLine).toBe('27.2px')
  expect(typography.descSize).toBe('12px')
  expect(typography.descLine).toBe('18px')

  // 短页（显示）内容不被拉伸到整页高度，且保留自然留白
  await page.click('[data-testid="settings-tab-display"]')
  const shortPane = await page.locator('[data-testid="display-pane"]').evaluate(() => {
    const pane = document.querySelector('[data-testid="display-pane"]') as HTMLElement
    const content = document.querySelector('[data-testid="settings-content"]') as HTMLElement
    const groups = pane.querySelectorAll('.settings-group')
    const lastGroup = groups[groups.length - 1] as HTMLElement | undefined
    const contentRect = content.getBoundingClientRect()
    return {
      paneHeight: pane.getBoundingClientRect().height,
      contentHeight: content.clientHeight,
      scrollable: content.scrollHeight > content.clientHeight + 1,
      gap: lastGroup ? contentRect.bottom - lastGroup.getBoundingClientRect().bottom : 0,
    }
  })
  expect(shortPane.scrollable).toBe(false)
  expect(shortPane.paneHeight).toBeLessThan(shortPane.contentHeight)
  expect(shortPane.gap).toBeGreaterThan(0)

  // 关于页同样短，切页不跳高
  const heightBefore = (await page.locator('[data-testid="modal-settings"]').boundingBox())!.height
  await page.click('[data-testid="settings-tab-about"]')
  const heightAfter = (await page.locator('[data-testid="modal-settings"]').boundingBox())!.height
  expect(Math.abs(heightAfter - heightBefore)).toBeLessThanOrEqual(1)
})

test('主题页八卡 2 列、名称与勾选完整、三种模式可操作', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await openSettings(page)
  await page.click('[data-testid="settings-tab-theme"]')

  const cards = page.locator('.theme-card')
  await expect(cards).toHaveCount(8)
  const grid = await page.locator('.theme-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns)
  expect(grid.split(' ').length).toBe(2)

  const themeIds = ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint']
  for (const id of themeIds) {
    const card = page.locator(`[data-testid="theme-card-${id}"]`)
    await expect(card.locator('.theme-card-name')).toBeVisible()
    const clipped = await card.locator('.theme-card-name').evaluate(el => el.scrollWidth > el.clientWidth + 1)
    expect(clipped).toBe(false)
  }
  // 当前选中卡有勾选图标
  await expect(page.locator('.theme-card.active .theme-check')).toHaveCount(1)
  await expect(page.locator('[data-testid="theme-caption"]')).not.toHaveText('')

  // 8 卡下仍可操作末卡，且底栏的应用/取消始终留在视口内
  const content = page.locator('[data-testid="settings-content"]')
  const lastCard = page.locator('[data-testid="theme-card-blueprint"]')
  await lastCard.click()
  await expect(lastCard).toHaveAttribute('aria-checked', 'true')
  await expect(lastCard.locator('.theme-check')).toHaveCount(1)
  await content.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(lastCard.locator('.theme-card-name')).toBeVisible()
  await expect(lastCard.locator('.theme-card-name')).toBeInViewport({ ratio: 1 })
  const lastClipped = await lastCard.locator('.theme-card-name').evaluate(el => el.scrollWidth > el.clientWidth + 1)
  expect(lastClipped).toBe(false)
  const apply = page.locator('[data-testid="btn-apply-appearance"]')
  const cancel = page.locator('[data-testid="btn-cancel-appearance"]')
  await expect(apply).toBeInViewport({ ratio: 1 })
  await expect(cancel).toBeInViewport({ ratio: 1 })
  await expect(apply).toBeEnabled()
  await expect(cancel).toBeEnabled()

  // 三种模式可切换并更新 aria-checked
  for (const mode of ['light', 'dark', 'system']) {
    await page.locator(`[data-testid="appearance-mode-${mode}"]`).click()
    await expect(page.locator(`[data-testid="appearance-mode-${mode}"]`)).toHaveAttribute('aria-checked', 'true')
  }
  await expect(page.locator('[data-testid="appearance-mode-system"]')).toHaveAttribute('aria-checked', 'true')
})

test('窄窗说明置于控件上方', async ({ page }) => {
  await mock(page)
  await page.setViewportSize({ width: 900, height: 600 })
  await openSettings(page)
  const columns = await page.locator('.setting-row').first().evaluate(el => getComputedStyle(el).gridTemplateColumns)
  expect(columns.split(' ').length).toBe(1)
  const copyTop = await page.locator('.setting-row').first().evaluate(el => {
    const copy = el.querySelector('.setting-copy')!.getBoundingClientRect()
    const control = el.querySelector('.setting-control')!.getBoundingClientRect()
    return { copyBottom: copy.bottom, controlTop: control.top, copyLeft: copy.left, controlLeft: control.left }
  })
  expect(copyTop.copyBottom).toBeLessThanOrEqual(copyTop.controlTop + 1)
  expect(Math.abs(copyTop.copyLeft - copyTop.controlLeft)).toBeLessThanOrEqual(1)
})