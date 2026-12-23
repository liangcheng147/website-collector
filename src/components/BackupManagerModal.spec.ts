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
}))
vi.mock('../store/app', () => ({
  useAppStore: () => ({
    location: { dir: 'C:/data' },
    init: vi.fn(),
    refreshLocation: vi.fn(),
  }),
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
    Object.values(mocks).forEach((m) => m.mockReset())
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
    expect(mocks.restoreBackup).toHaveBeenCalledWith('C:/data/backups/auto-1.json')
    expect(mocks.listBackups).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="bm-message"]').text()).toContain('已恢复')
  })
})