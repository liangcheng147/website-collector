// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BackupManagerModal from './BackupManagerModal.vue'
import type { BackupInfo } from '../types'

const mocks = vi.hoisted(() => ({
  listBackups: vi.fn(),
  createBackup: vi.fn(),
  restoreBackup: vi.fn(),
  deleteBackup: vi.fn(),
  setBackupLock: vi.fn(),
  previewBackup: vi.fn(),
  exportBackup: vi.fn(),
  setBackupNote: vi.fn(),
  revealBackup: vi.fn(),
  previewRestore: vi.fn(),
  restoreMissingFromBackup: vi.fn(),
  store: {
    location: { dir: 'C:/data' },
    saving: false,
    checking: false,
    saveError: '',
    libraryStamp: null as { path: string; mtimeMs: number; size: number; fingerprint?: string } | null,
    init: vi.fn(),
    refreshLocation: vi.fn(),
    replaceDataFromBackup: vi.fn(),
  },
}))

vi.mock('../api', () => ({
  listBackups: mocks.listBackups,
  createBackup: mocks.createBackup,
  restoreBackup: mocks.restoreBackup,
  deleteBackup: mocks.deleteBackup,
  setBackupLock: mocks.setBackupLock,
  previewBackup: mocks.previewBackup,
  exportBackup: mocks.exportBackup,
  setBackupNote: mocks.setBackupNote,
  revealBackup: mocks.revealBackup,
  previewRestore: mocks.previewRestore,
  restoreMissingFromBackup: mocks.restoreMissingFromBackup,
  getDataStamp: vi.fn().mockResolvedValue({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 }),
}))
vi.mock('../store/app', () => ({
  useAppStore: () => mocks.store,
}))

function backup(overrides: Partial<BackupInfo> = {}): BackupInfo {
  return {
    path: 'C:/data/backups/auto-1.json',
    fileName: 'auto-1.json',
    size: 2048,
    createdAt: 1_700_000_000_000,
    kind: 'auto',
    locked: false,
    siteCount: 5,
    source: 'auto',
    note: '',
    ...overrides,
  }
}

describe('BackupManagerModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(mocks).forEach((m) => {
      if (typeof m === 'object' && m !== null && 'replaceDataFromBackup' in m) {
        m.replaceDataFromBackup.mockReset()
        m.init.mockReset()
        m.refreshLocation.mockReset().mockResolvedValue(undefined)
        m.saving = false
        m.checking = false
        m.saveError = ''
        m.libraryStamp = null
        return
      }
      ;(m as ReturnType<typeof vi.fn>).mockReset()
    })
    mocks.listBackups.mockResolvedValue([
      backup(),
      backup({ path: 'C:/data/backups/manual-2.json', fileName: 'manual-2.json', kind: 'manual', siteCount: 9, source: 'manual', size: 4096 }),
      backup({ path: 'C:/data/backups/snapshot-3.json', fileName: 'snapshot-3.json', kind: 'snapshot', siteCount: 2, source: 'migration', locked: true }),
    ])
    mocks.createBackup.mockResolvedValue(backup())
    mocks.restoreBackup.mockResolvedValue({})
    mocks.deleteBackup.mockResolvedValue(undefined)
    mocks.setBackupLock.mockResolvedValue(backup({ locked: true }))
    mocks.previewBackup.mockResolvedValue({ siteCount: 5, categoryCount: 2, tagCount: 3, recycleCount: 1 })
    mocks.exportBackup.mockResolvedValue(undefined)
    mocks.setBackupNote.mockResolvedValue(backup({ note: '保留' }))
    mocks.revealBackup.mockResolvedValue(undefined)
    mocks.previewRestore.mockResolvedValue({
      current: { sites: 5, categories: 1, tags: 1, starred: 2, recycle: 0 },
      backup: { sites: 7, categories: 2, tags: 2, starred: 1, recycle: 1 },
      added: [{ change: 'added', kind: 'site', id: 'n1', name: '新站', url: 'https://new.dev' }],
      missing: [],
      modified: [{ change: 'modified', kind: 'site', id: 'm1', name: '改站', url: 'https://mod.dev' }],
      duplicates: [],
      categoryMissing: [{ change: 'category-missing', kind: 'site', id: 'c1', name: '旧分类站', url: 'https://c.dev' }],
    })
    mocks.restoreMissingFromBackup.mockResolvedValue({data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
  })

  it('列出全部备份并显示分类、来源、站点数与总占用', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    expect(wrapper.findAll('[data-testid="bm-row"]')).toHaveLength(3)
    expect(wrapper.get('[data-testid="bm-stats"]').text()).toContain('全部 3 份')
    expect(wrapper.text()).toContain('8.0 KB')
    expect(wrapper.text()).toContain('操作前')
    expect(wrapper.text()).toContain('迁移')
    expect(mocks.listBackups).toHaveBeenCalled()
  })

  it('按分类与关键字筛选', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.get('[data-testid="bm-filter"]').setValue('manual')
    expect(wrapper.findAll('[data-testid="bm-row"]')).toHaveLength(1)
    await wrapper.get('[data-testid="bm-filter"]').setValue('all')
    await wrapper.get('[data-testid="bm-search"]').setValue('snapshot')
    expect(wrapper.findAll('[data-testid="bm-row"]')).toHaveLength(1)
    await wrapper.get('[data-testid="bm-search"]').setValue('不存在')
    expect(wrapper.get('[data-testid="bm-empty"]').text()).toContain('暂无匹配')
  })

  it('预览展示记录数与分类标签', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-preview"]')[0].trigger('click')
    await flushPromises()
    expect(mocks.previewBackup).toHaveBeenCalledWith('C:/data/backups/auto-1.json')
    const text = wrapper.get('[data-testid="bm-preview-panel"]').text()
    expect(text).toContain('5 条收藏')
    expect(text).toContain('2 个分类')
    expect(text).toContain('1 条回收站')
  })

  it('锁定备份禁止删除，解锁后可删除', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    const lockedRow = wrapper.findAll('[data-testid="bm-row"]')[2]
    expect((lockedRow.get('[data-testid="bm-delete"]').element as HTMLButtonElement).disabled).toBe(true)
    await lockedRow.get('[data-testid="bm-lock"]').trigger('click')
    await flushPromises()
    expect(mocks.setBackupLock).toHaveBeenCalledWith('C:/data/backups/snapshot-3.json', false)
    window.confirm = vi.fn(() => true)
    const autoRow = wrapper.findAll('[data-testid="bm-row"]')[0]
    await autoRow.get('[data-testid="bm-delete"]').trigger('click')
    await flushPromises()
    expect(mocks.deleteBackup).toHaveBeenCalledWith('C:/data/backups/auto-1.json')
  })

  it('恢复后刷新数据与列表', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    expect(mocks.previewRestore).toHaveBeenCalledWith('C:/data/backups/auto-1.json')
    expect(wrapper.get('[data-testid="restore-preview"]').text()).toContain('当前：5 条')
    expect(wrapper.text()).toContain('备份：7 条')
    expect(wrapper.findAll('[data-testid="restore-added"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="restore-modified"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="restore-category-missing"]')).toHaveLength(1)
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-missing-only"]').trigger('click')
    await flushPromises()
    expect(mocks.restoreMissingFromBackup).toHaveBeenCalledWith('C:/data/backups/auto-1.json', expect.anything())
    expect(mocks.listBackups).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('已找回缺失项')
  })

  it('取消恢复不写入', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="restore-cancel"]').trigger('click')
    expect(mocks.restoreBackup).not.toHaveBeenCalled()
    expect(mocks.restoreMissingFromBackup).not.toHaveBeenCalled()
  })

  it('完整恢复把命令返回的数据与指纹交给 store', async () => {
    const restoredData = { version: 1, categories: [], sites: [{ id: 'r1', name: '恢复站', url: 'https://r.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }], recycleBin: [], tags: [] }
    const restoredStamp = { path: 'fixture/websites.json', mtimeMs: 9, size: 99 }
    mocks.restoreBackup.mockResolvedValue({ data: restoredData, stamp: restoredStamp })
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(mocks.restoreBackup).toHaveBeenCalledWith('C:/data/backups/auto-1.json', expect.anything())
    expect(mocks.store.replaceDataFromBackup).toHaveBeenCalledWith(restoredData, restoredStamp)
  })

  it('恢复进行中重复点击只写一次', async () => {
    let release: (value: unknown) => void = () => {}
    mocks.restoreBackup.mockReturnValue(new Promise(resolve => { release = resolve }))
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    window.confirm = vi.fn(() => true)
    const full = wrapper.get('[data-testid="restore-full"]')
    await full.trigger('click')
    await full.trigger('click')
    await flushPromises()
    expect(mocks.restoreBackup).toHaveBeenCalledTimes(1)
    release({ data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }, stamp: { path: 'fixture/websites.json', mtimeMs: 9, size: 9 } })
    await flushPromises()
  })

  it('恢复失败后仍可再次发起恢复', async () => {
    mocks.restoreBackup.mockRejectedValueOnce(new Error('boom'))
    mocks.restoreBackup.mockResolvedValueOnce({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      stamp: { path: 'fixture/websites.json', mtimeMs: 9, size: 9 },
    })
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('恢复失败')
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(mocks.restoreBackup).toHaveBeenCalledTimes(2)
    expect(mocks.store.replaceDataFromBackup).toHaveBeenCalledTimes(1)
  })

  it('读取失败显示错误与重试，不伪装成空列表', async () => {
    mocks.listBackups.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    expect(wrapper.get('[data-testid="bm-load-error"]').text()).toContain('读取备份失败')
    expect(wrapper.find('[data-testid="bm-empty"]').exists()).toBe(false)
    mocks.listBackups.mockResolvedValue([backup()])
    await wrapper.get('[data-testid="bm-retry"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="bm-load-error"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="bm-row"]')).toHaveLength(1)
  })

  it('没有备份时显示暂无备份', async () => {
    mocks.listBackups.mockResolvedValue([])
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    expect(wrapper.get('[data-testid="bm-empty"]').text()).toBe('暂无备份')
  })

  it('保存或检测进行中拒绝恢复', async () => {
    mocks.store.saving = true
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    expect(mocks.previewRestore).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('请等待检测结束并确认收藏已保存')
  })

  it('取消恢复后可再次发起恢复', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    const restoreBtn = wrapper.findAll('[data-testid="bm-restore"]')[0]
    await restoreBtn.trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="restore-cancel"]').trigger('click')
    expect(mocks.restoreBackup).not.toHaveBeenCalled()
    await restoreBtn.trigger('click')
    await flushPromises()
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(mocks.restoreBackup).toHaveBeenCalledTimes(1)
  })

  it('预览后备份被重新锁定时后端拒绝，当前数据不变', async () => {
    mocks.restoreBackup.mockRejectedValue(new Error('该备份已锁定，请先解锁再恢复'))
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(mocks.store.replaceDataFromBackup).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('已锁定')
  })

  it('锁定备份的恢复按钮说明原因', async () => {
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    const lockedRestore = wrapper.findAll('[data-testid="bm-row"]')[2].get('[data-testid="bm-restore"]')
    expect(lockedRestore.attributes('title')).toContain('已锁定')
  })

  it('预览后收藏被其他窗口修改时拒绝恢复', async () => {
    mocks.store.libraryStamp = { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
    const wrapper = mount(BackupManagerModal)
    await flushPromises()
    await wrapper.findAll('[data-testid="bm-restore"]')[0].trigger('click')
    await flushPromises()
    mocks.store.libraryStamp = { path: 'fixture/websites.json', mtimeMs: 2, size: 2 }
    window.confirm = vi.fn(() => true)
    await wrapper.get('[data-testid="restore-full"]').trigger('click')
    await flushPromises()
    expect(mocks.restoreBackup).not.toHaveBeenCalled()
    expect(mocks.store.replaceDataFromBackup).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('收藏已变化')
  })
})