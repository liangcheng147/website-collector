/**
 * 04A 备份界面只保留一条管理路径：设置页只做摘要与入口，逐条操作集中在管理窗口。
 * 仅模拟 IPC，不接触真实备份。
 */
import { test, expect, type Page } from '@playwright/test'

const BACKUPS = [
  { path: 'C:/data/backups/backup-20261223-103200.json', fileName: 'backup-20261223-103200.json', size: 2048, createdAt: new Date(2026, 11, 23, 10, 32).getTime(), kind: 'auto', locked: false, siteCount: 5, source: 'auto', note: '' },
  { path: 'C:/data/backups/backup-20261220-090000.json', fileName: 'backup-20261220-090000.json', size: 512, createdAt: new Date(2026, 11, 20, 9, 0).getTime(), kind: 'manual', locked: false, siteCount: 4, source: 'manual', note: '' },
]

async function mockBackup(page: Page, opts: { backups?: unknown[]; failList?: boolean } = {}) {
  const backups = opts.backups ?? BACKUPS
  const failList = opts.failList ?? false
  await page.addInitScript(({ backups, failList }) => {
    const w = window as any
    w.__calls = [] as string[]
    let current = backups.map((b: any) => ({ ...b }))
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: any) => {
        w.__calls.push(cmd)
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as any).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data': return { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data':
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'get_settings':
            return { theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10 }
          case 'set_settings': return undefined
          case 'get_data_location': return { dir: 'C:/data', isFallback: false }
          case 'get_data_usage': return { dir: 'C:/data', dataBytes: 100, dataFiles: 1, backupBytes: 2560, backupFiles: 2, totalBytes: 2660, backupDir: 'C:/data/backups', backupIsCustom: false }
          case 'is_maximized': return false
          case 'check_connectivity_cmd': return true
          case 'list_backups':
            if (failList) throw new Error('boom')
            return current
          case 'create_backup': return current[0]
          case 'preview_backup': return { siteCount: 5, categoryCount: 1, tagCount: 1, recycleCount: 0 }
          case 'preview_restore': return {
            current: { sites: 3, categories: 0, tags: 0, starred: 0, recycle: 0 },
            backup: { sites: 5, categories: 0, tags: 0, starred: 0, recycle: 0 },
            added: [{ change: 'added', kind: 'site', id: 'n1', name: '新站', url: 'https://new.dev' }],
            missing: [], modified: [], duplicates: [], categoryMissing: [],
          }
          case 'restore_backup':
          case 'restore_missing_from_backup': return { data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'delete_backup':
            current = current.filter((b: any) => b.path !== args.path)
            return undefined
          case 'set_backup_lock':
            current = current.map((b: any) => (b.path === args.path ? { ...b, locked: args.locked } : b))
            return current.find((b: any) => b.path === args.path)
          case 'set_backup_note':
            current = current.map((b: any) => (b.path === args.path ? { ...b, note: args.note } : b))
            return current.find((b: any) => b.path === args.path)
          case 'export_backup':
          case 'reveal_backup':
          case 'open_backup_dir':
          case 'set_backup_dir': return undefined
          default: return undefined
        }
      },
    }
  }, { backups, failList })
}

async function boot(page: Page, opts: { backups?: unknown[]; failList?: boolean } = {}) {
  await mockBackup(page, opts)
  await page.goto('/')
  await expect(page.locator('[data-testid="status-total"]')).toBeVisible()
}

async function openStorage(page: Page) {
  await page.locator('[data-testid="btn-settings"]').click()
  await page.locator('[data-testid="settings-tab-storage"]').click()
  await expect(page.locator('[data-testid="storage-pane"]')).toBeVisible()
}

test('设置页只保留摘要与入口，逐条操作不在设置页', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await boot(page)
  await openStorage(page)
  const pane = page.locator('[data-testid="storage-pane"]')
  await expect(pane).toContainText('备份与恢复')
  await expect(pane).toContainText('自动备份')
  await expect(pane).toContainText('保留数量')
  await expect(pane.locator('[data-testid="backup-dir-line"]')).toContainText('C:/data/backups')
  await expect(pane.locator('[data-testid="backup-last"]')).toHaveText(await page.evaluate((ms) => new Date(ms).toLocaleString(), new Date(2026, 11, 23, 10, 32).getTime()))
  for (const id of ['btn-create-backup', 'btn-backup-manager', 'backup-dir-open', 'backup-dir-pick', 'backup-dir-default', 'backup-frequency']) {
    await expect(pane.locator(`[data-testid="${id}"]`)).toBeVisible()
  }
  // 逐条列表与「恢复最近备份」已移除
  await expect(pane.locator('[data-testid="backup-list"]')).toHaveCount(0)
  await expect(pane.locator('[data-testid="backup-row"]')).toHaveCount(0)
  await expect(pane.locator('[data-testid="btn-restore-latest-backup"]')).toHaveCount(0)
})

test('空列表与读取失败区分：暂无备份 / 错误 + 重试', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await boot(page, { backups: [] })
  await openStorage(page)
  await expect(page.locator('[data-testid="backup-last"]')).toHaveText('暂无备份')
  await page.locator('[data-testid="btn-backup-manager"]').click()
  await expect(page.locator('[data-testid="bm-empty"]')).toHaveText('暂无备份')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="backup-manager"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="storage-pane"]')).toBeVisible()

  await mockBackup(page, { failList: true })
  await page.reload()
  await page.waitForLoadState('networkidle')
  await openStorage(page)
  await expect(page.locator('[data-testid="backup-load-error"]')).toContainText('读取备份失败')
  await expect(page.locator('[data-testid="btn-backup-retry"]')).toBeVisible()
})

test('Esc 先关备份管理再关设置，900×600 底部操作可达', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await boot(page)
  await openStorage(page)
  await page.locator('[data-testid="btn-backup-manager"]').click()
  await expect(page.locator('[data-testid="backup-manager"]')).toBeVisible()
  await expect(page.locator('[data-testid="bm-row"]')).toHaveCount(2)

  // 恢复预览的底部操作可达
  await page.locator('[data-testid="bm-restore"]').first().click()
  await expect(page.locator('[data-testid="restore-preview"]')).toBeVisible()
  const full = page.locator('[data-testid="restore-full"]')
  await full.scrollIntoViewIfNeeded()
  await expect(full).toBeInViewport()
  await page.locator('[data-testid="restore-cancel"]').click()

  // Esc 先关管理窗口，设置仍停在数据存储
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="backup-manager"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="storage-pane"]')).toBeVisible()
  // 再按 Esc 关设置
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="modal-settings"]')).toHaveCount(0)
})

test('锁定备份不能恢复或删除，但可预览、导出和手动解锁', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await boot(page, { backups: [{ ...BACKUPS[0], locked: true }, BACKUPS[1]] })
  await openStorage(page)
  await page.locator('[data-testid="btn-backup-manager"]').click()
  const lockedRow = page.locator('[data-testid="bm-row"]').first()
  await expect(lockedRow).toContainText('🔒')
  // 锁定备份仍可预览、导出、解锁
  await expect(lockedRow.locator('[data-testid="bm-preview"]')).toBeEnabled()
  await expect(lockedRow.locator('[data-testid="bm-export"]')).toBeEnabled()
  await expect(lockedRow.locator('[data-testid="bm-lock"]')).toHaveText('解锁')
  // 锁定备份禁止删除
  await expect(lockedRow.locator('[data-testid="bm-delete"]')).toBeDisabled()
  // 恢复被拒绝并说明原因，不产生恢复预览
  await lockedRow.locator('[data-testid="bm-restore"]').click()
  await expect(page.locator('[data-testid="bm-message"]')).toContainText('已锁定')
  await expect(page.locator('[data-testid="restore-preview"]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).__calls.includes('restore_backup'))).toBe(false)

  // 手动解锁后可恢复
  await lockedRow.locator('[data-testid="bm-lock"]').click()
  await expect(lockedRow.locator('[data-testid="bm-lock"]')).toHaveText('锁定')
  await lockedRow.locator('[data-testid="bm-restore"]').click()
  await expect(page.locator('[data-testid="restore-preview"]')).toBeVisible()
})

test('管理窗口创建/删除后设置页摘要刷新', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await boot(page)
  await openStorage(page)
  await page.locator('[data-testid="btn-backup-manager"]').click()
  await page.locator('[data-testid="bm-create"]').click()
  await expect.poll(async () => page.evaluate(() => (window as any).__calls.filter((c: string) => c === 'list_backups').length)).toBeGreaterThan(1)
  page.on('dialog', d => d.accept())
  await page.locator('[data-testid="bm-delete"]').first().click()
  await expect.poll(async () => page.evaluate(() => (window as any).__calls.includes('delete_backup'))).toBe(true)
  await page.locator('[data-testid="bm-close"]').click()
  await expect(page.locator('[data-testid="storage-pane"]')).toBeVisible()
})