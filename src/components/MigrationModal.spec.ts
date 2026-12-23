// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import MigrationModal from './MigrationModal.vue'
import type { MigrationPlan } from '../types'

const previewMigrationMock = vi.fn()
const executeMigrationMock = vi.fn()

vi.mock('../api', () => ({
  previewMigration: (...args: unknown[]) => previewMigrationMock(...args),
  executeMigration: (...args: unknown[]) => executeMigrationMock(...args),
}))

function plan(overrides: Partial<MigrationPlan> = {}): MigrationPlan {
  return {
    sourceDir: 'C:/old-data',
    targetDir: 'D:/new-data',
    sourceBytes: 4096,
    targetBytes: 0,
    freeBytes: 1_000_000,
    items: [
      { key: 'library', label: '收藏、分类与标签', sourcePresent: true, targetPresent: false, bytes: 3000 },
      { key: 'settings', label: '设置与界面偏好', sourcePresent: true, targetPresent: false, bytes: 100 },
      { key: 'icons', label: '站点图标', sourcePresent: false, targetPresent: false, bytes: 0 },
      { key: 'backups', label: '本地备份', sourcePresent: true, targetPresent: false, bytes: 996 },
    ],
    targetSummary: null,
    blocking: [],
    warnings: [],
    status: 'ready',
    ...overrides,
  }
}

describe('MigrationModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    previewMigrationMock.mockReset().mockResolvedValue(plan())
    executeMigrationMock.mockReset().mockResolvedValue({
      sourceDir: 'C:/old-data',
      targetDir: 'D:/new-data',
      mode: 'merge',
      movedItems: ['library'],
      siteCount: 2,
      categoryCount: 0,
      tagCount: 0,
      backupCount: 0,
      keptSource: true,
    })
  })

  it('预检展示源、目标、大小、迁移项且不执行写入', async () => {
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('D:/new-data')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    expect(previewMigrationMock).toHaveBeenCalledWith('D:/new-data')
    expect(wrapper.get('[data-testid="migration-source"]').text()).toBe('C:/old-data')
    expect(wrapper.get('[data-testid="migration-size"]').text()).toBe('4.0 KB')
    expect(wrapper.text()).toContain('收藏、分类与标签')
    expect(wrapper.findAll('[data-testid="migration-items"] li')).toHaveLength(4)
    expect(wrapper.text()).toContain('不会写入')
  })

  it('阻断项存在时显示原因', async () => {
    previewMigrationMock.mockResolvedValue(plan({
      status: 'blocked',
      blocking: ['源目录与目标目录相同，无需迁移'],
    }))
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('C:/old-data')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="migration-status"]').text()).toBe('不可迁移')
    expect(wrapper.get('[data-testid="migration-blocking"]').text()).toContain('相同')
  })

  it('目标已有库时展示概况并提供使用、合并、重选三种选择', async () => {
    previewMigrationMock.mockResolvedValue(plan({
      status: 'needs-choice',
      warnings: ['目标已有收藏库，需选择使用目标库或预览合并，禁止直接覆盖'],
      targetSummary: {
        siteCount: 12, categoryCount: 3, tagCount: 4, backupCount: 2,
        modifiedMs: 1_700_000_000_000, readable: true,
      },
    }))
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('D:/new-data')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="migration-target-summary"]').text()).toContain('12 条收藏')
    expect(wrapper.get('[data-testid="migration-target-summary"]').text()).toContain('3 个分类')
    expect(wrapper.text()).toContain('预览合并')
    expect(wrapper.findAll('[data-testid="migration-merge"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="migration-use-target"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="migration-reselect"]')).toHaveLength(1)
  })

  it('预检失败时保留可重试的错误提示', async () => {
    previewMigrationMock.mockRejectedValue(new Error('目录不可读'))
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('D:/bad')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="migration-error"]').text()).toContain('目录不可读')
    expect(wrapper.find('[data-testid="migration-target-summary"]').exists()).toBe(false)
  })

  it('阻断时不能执行迁移', async () => {
    previewMigrationMock.mockResolvedValue(plan({ status: 'blocked', blocking: ['目标不可写'] }))
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('D:/bad')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    expect((wrapper.get('[data-testid="migration-execute"]').element as HTMLButtonElement).disabled).toBe(true)
    expect(executeMigrationMock).not.toHaveBeenCalled()
  })

  it('执行成功后展示结果并刷新计划', async () => {
    const wrapper = mount(MigrationModal)
    await wrapper.get('[data-testid="migration-target"]').setValue('D:/new-data')
    await wrapper.get('[data-testid="migration-recheck"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="migration-execute"]').trigger('click')
    await flushPromises()
    expect(executeMigrationMock).toHaveBeenCalledWith('D:/new-data', 'merge')
    expect(wrapper.get('[data-testid="migration-done"]').text()).toContain('已迁移 2 条收藏')
  })
})