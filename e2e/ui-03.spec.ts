/**
 * UI-03 链接健康空状态：场景矩阵、居中不裁剪、只检测未检测站点。
 * 全部 IPC 使用内存桩；记录 check_site_once_cmd / check_sites_cmd 的调用。
 */
import { test, expect, type Page } from '@playwright/test'

type Mode = 'partial' | 'empty' | 'clean' | 'ignored' | 'abnormal' | 'retry'

async function mock(page: Page, mode: Mode) {
  await page.addInitScript((kind) => {
    const unknown = [
      { id: 'u1', name: '未检测 A', url: 'https://u1.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: 'u2', name: '未检测 B', url: 'https://u2.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    const checked = Array.from({ length: 501 }, (_, i) => ({
      id: 's' + i, name: '站点 ' + i, url: 'https://s' + i + '.example.org',
      categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00.000Z', note: '',
    }))
    const sites = kind === 'empty' ? []
      : kind === 'clean' ? checked
        : kind === 'ignored' ? [...checked, ...unknown.map(s => ({ ...s, checkIgnored: true }))]
          : kind === 'abnormal' ? [...checked, { id: 'd1', name: '失效站', url: 'https://dead.example.org', categoryId: null, tags: [], status: 'dead', lastCheck: '2026-12-01T00:00:00.000Z', note: '' }, ...unknown]
            : kind === 'retry' ? [
              { id: 'u1', name: '未检测 A', url: 'https://u1.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
              { id: 'u2', name: '未检测 B', url: 'https://u2.example.org', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
              { id: 'c1', name: '正常 C', url: 'https://c1.example.org', categoryId: null, tags: [], status: 'ok', lastCheck: '2026-12-01T00:00:00.000Z', note: '' },
            ]
              : [...checked, ...unknown]
    const state: { checked: string[]; batch: string[][] } = { checked: [], batch: [] }
    ;(window as unknown as { __checked: string[]; __batch: string[][] }).__checked = state.checked
    ;(window as unknown as { __checked: string[]; __batch: string[][] }).__batch = state.batch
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
          case 'get_settings': return {
            theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
            autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
            checkScope: 'all', retryCount: 0, concurrency: 1, backupLimit: 10,
          }
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: '/tmp/ui03-data', isFallback: false }
          case 'get_data_file_path': return '/tmp/ui03-data/data.json'
          case 'list_backups': return []
          case 'plugin:app|version': return '0.5.0-test'
          case 'check_connectivity_cmd':
            return localStorage.getItem('mock-offline') !== '1'
          case 'check_site_once_cmd': {
            state.checked.push(String(args.url))
            if (localStorage.getItem('mock-slow') === '1') {
              await new Promise(r => setTimeout(r, 600))
            }
            if (localStorage.getItem('mock-fail') === '1' && /u[12]\.example\.org/.test(String(args.url))) {
              return { status: 'dead', usedUrl: args.url, reason: 'net::ERR_CONNECTION_REFUSED' }
            }
            return { status: 'ok', usedUrl: args.url }
          }
          case 'check_sites_cmd':
            state.batch.push(args.urls as string[])
            return []
          case 'is_maximized': return false
          case 'plugin:event|listen': return 1
          default: return undefined
        }
      },
    }
  }, mode)
}

async function openHealth(page: Page) {
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
  const manage = page.locator('[data-testid="side-manage"]')
  if (await manage.isVisible()) await manage.click()
  else await page.locator('[data-testid="side-rail-manage"]').click()
  await expect(page.locator('[data-testid="manage-health"]')).toBeVisible({ timeout: 10000 }).catch(async () => {
    await page.locator('.manage-tabs button[data-name="health"]').click()
    await expect(page.locator('[data-testid="manage-health"]')).toBeVisible()
  })
  if (!(await page.locator('[data-testid="manage-health"]').isVisible())) {
    await page.locator('.manage-tabs button[data-name="health"]').click()
  }
  await expect(page.locator('[data-testid="manage-health"]')).toBeVisible()
}

test('503 个网站 2 个未检测：空态居中、只检测这 2 个', async ({ page }) => {
  await mock(page, 'partial')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)

  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty).toBeVisible()
  await expect(empty.locator('b')).toHaveText('还有 2 个站点未检测')
  await expect(empty.locator('.hint')).toContainText('当前未发现异常，检测结果可能不完整')
  await expect(page.locator('[data-testid="health-empty-partial"]')).toHaveText('检测未检测站点')

  // 图标 44px、标题 14px、说明 12px、间距 8px
  const metrics = await empty.evaluate(el => {
    const icon = el.querySelector('.empty-icon') as HTMLElement
    const title = el.querySelector('b') as HTMLElement
    const hint = el.querySelector('.hint') as HTMLElement
    const cs = getComputedStyle(el)
    return {
      icon: icon.getBoundingClientRect().width,
      title: getComputedStyle(title).fontSize,
      hint: getComputedStyle(hint).fontSize,
      gap: cs.gap,
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      scrollH: el.scrollHeight,
      clientH: el.clientHeight,
    }
  })
  expect(Math.round(metrics.icon)).toBe(44)
  expect(metrics.title).toBe('14px')
  expect(metrics.hint).toBe('12px')
  expect(metrics.gap).toBe('8px')
  expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW + 1)
  expect(metrics.scrollH).toBeLessThanOrEqual(metrics.clientH + 1)

  // 单元格不裁剪、不固定 38px 行高，空态水平居中
  const cell = await page.locator('[data-testid="health-empty-cell"]').evaluate(el => {
    const cs = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    return { height: box.height, overflow: cs.overflow, whiteSpace: cs.whiteSpace, scrollH: el.scrollHeight, clientH: el.clientHeight }
  })
  expect(cell.height).toBeGreaterThan(100)
  expect(cell.overflow).toBe('visible')
  expect(cell.whiteSpace).toBe('normal')
  expect(cell.scrollH).toBeLessThanOrEqual(cell.clientH + 1)

  const centers = await page.evaluate(() => {
    const cell = document.querySelector('[data-testid="health-empty-cell"]')!.getBoundingClientRect()
    const empty = document.querySelector('[data-testid="health-empty"]')!.getBoundingClientRect()
    return { cell: cell.left + cell.width / 2, empty: empty.left + empty.width / 2 }
  })
  expect(Math.abs(centers.cell - centers.empty)).toBeLessThanOrEqual(2)

  await page.locator('[data-testid="health-empty-partial"]').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __checked: string[] }).__checked.length)).toBe(2)
  const requested = await page.evaluate(() => ({
    checked: (window as unknown as { __checked: string[] }).__checked,
    batch: (window as unknown as { __batch: string[][] }).__batch,
  }))
  expect(requested.checked.sort()).toEqual(['https://u1.example.org', 'https://u2.example.org'])
  expect(requested.batch).toHaveLength(0)
})

test('空库提示暂无收藏网站', async ({ page }) => {
  await mock(page, 'empty')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('暂无收藏网站')
  await expect(page.locator('[data-testid="health-empty-empty-library"]')).toHaveText('添加网站')
})

test('搜索无命中提示清除搜索并恢复列表', async ({ page }) => {
  await mock(page, 'abnormal')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  await page.fill('[data-testid="manage-search"] input', '不存在的站点')
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('没有符合条件的站点')
  await page.locator('[data-testid="health-empty-no-match"]').click()
  await expect(page.locator('[data-testid="manage-search"] input')).toHaveValue('')
  await expect(page.locator('[data-site-id="d1"]')).toBeVisible()
})

test('按上次范围重试只请求仍未成功的站点，不扩大到已正常站点', async ({ page }) => {
  await mock(page, 'retry')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  await page.evaluate(() => localStorage.setItem('mock-offline', '1'))
  await page.locator('[data-testid="health-check-all"]').click()
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('无法完成链接检测')
  await page.evaluate(() => {
    localStorage.setItem('mock-offline', '0')
    localStorage.setItem('mock-fail', '1')
  })
  await page.locator('[data-testid="health-empty-check-failed"]').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __checked: string[] }).__checked.length)).toBe(2)
  const requested = await page.evaluate(() => ({
    checked: (window as unknown as { __checked: string[] }).__checked,
    batch: (window as unknown as { __batch: string[][] }).__batch,
  }))
  expect(requested.checked.sort()).toEqual(['https://u1.example.org', 'https://u2.example.org'])
  expect(requested.checked).not.toContain('https://c1.example.org')
  expect(requested.batch).toHaveLength(0)
})

test('检测失败提示并可按上次范围重试', async ({ page }) => {
  await mock(page, 'clean')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  await page.evaluate(() => localStorage.setItem('mock-offline', '1'))
  await page.locator('[data-testid="health-check-all"]').click()
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('无法完成链接检测')
  await expect(page.locator('[data-testid="health-empty-check-failed"]')).toHaveText('按上次范围重试')

  await page.evaluate(() => localStorage.setItem('mock-offline', '0'))
  await page.locator('[data-testid="health-empty-check-failed"]').click()
  await expect(page.getByTestId('toast-success')).toContainText('没有需要重试的站点')
  const requested = await page.evaluate(() => ({
    checked: (window as unknown as { __checked: string[] }).__checked,
    batch: (window as unknown as { __batch: string[][] }).__batch,
  }))
  expect(requested.checked).toHaveLength(0)
  expect(requested.batch).toHaveLength(0)
})

test('全部正常时提示暂未发现异常并可重新检测', async ({ page }) => {
  await mock(page, 'clean')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('暂未发现异常链接')
  await expect(page.locator('[data-testid="health-empty-clean"]')).toHaveText('重新检测')
})

test('未检测站点全部被忽略时提示调整忽略范围且不全量检测', async ({ page }) => {
  await mock(page, 'ignored')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  const empty = page.locator('[data-testid="health-empty"]')
  await expect(empty.locator('b')).toHaveText('还有 2 个站点未检测')
  await expect(empty.locator('.hint')).toContainText('请调整忽略范围')
  await page.locator('[data-testid="health-empty-all-ignored"]').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __checked: string[] }).__checked.length)).toBe(2)
  const requested = await page.evaluate(() => ({
    checked: (window as unknown as { __checked: string[] }).__checked,
    batch: (window as unknown as { __batch: string[][] }).__batch,
  }))
  expect(requested.checked.sort()).toEqual(['https://u1.example.org', 'https://u2.example.org'])
  expect(requested.batch).toHaveLength(0)
})

test('检测中显示进度且不重复启动', async ({ page }) => {
  await mock(page, 'partial')
  await page.setViewportSize({ width: 1200, height: 800 })
  await openHealth(page)
  await page.evaluate(() => localStorage.setItem('mock-slow', '1'))
  await page.locator('[data-testid="health-empty-partial"]').click()
  await expect(page.locator('[data-testid="health-progress"]')).toContainText('检测中')
  // 检测中不渲染动作按钮，避免重复启动
  await expect(page.locator('.empty-actions button')).toHaveCount(0)
  await expect(page.locator('[data-testid="health-check-all"]')).toBeDisabled()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __checked: string[] }).__checked.length)).toBe(2)
  // 完成后两个站点变为正常，空态切到「无异常」场景
  await expect(page.locator('[data-testid="health-empty-clean"]')).toBeVisible()
})