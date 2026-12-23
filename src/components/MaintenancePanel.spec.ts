// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MaintenancePanel from './MaintenancePanel.vue'
import type { IntegrityReport } from '../types'

const mocks = vi.hoisted(() => ({
  inspectIntegrity: vi.fn(),
  repairIntegrity: vi.fn(),
  cleanOrphanIcons: vi.fn(),
  clearCheckHistory: vi.fn(),
}))

vi.mock('../api', () => ({
  inspectIntegrity: mocks.inspectIntegrity,
  repairIntegrity: mocks.repairIntegrity,
  cleanOrphanIcons: mocks.cleanOrphanIcons,
  clearCheckHistory: mocks.clearCheckHistory,
}))
vi.mock('../store/app', () => ({
  useAppStore: () => ({ init: vi.fn() }),
}))

function report(overrides: Partial<IntegrityReport> = {}): IntegrityReport {
  return {
    ok: false,
    siteCount: 6,
    backupCount: 2,
    issues: [
      { code: 'duplicate-site-id', title: '站点 ID 重复', detail: '1 个重复', count: 1, fixable: true },
      { code: 'backup-corrupt', title: '备份文件无法解析', detail: '1 份损坏', count: 1, fixable: false },
    ],
    ...overrides,
  }
}

describe('MaintenancePanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(mocks).forEach((m) => m.mockReset())
    mocks.inspectIntegrity.mockResolvedValue(report())
    mocks.repairIntegrity.mockResolvedValue({ applied: ['duplicate-site-id'], remaining: [], changed: 1, snapshot: true })
    mocks.cleanOrphanIcons.mockResolvedValue(3)
    mocks.clearCheckHistory.mockResolvedValue(5)
  })

  it('检查只读并默认勾选可修复项', async () => {
    const wrapper = mount(MaintenancePanel)
    await flushPromises()
    expect(mocks.inspectIntegrity).toHaveBeenCalled()
    expect(wrapper.findAll('[data-testid="mt-issues"] .issue')).toHaveLength(2)
    expect((wrapper.get('[data-testid="mt-issue-duplicate-site-id"]').element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.find('[data-testid="mt-issue-backup-corrupt"]').exists()).toBe(false)
    expect(mocks.repairIntegrity).not.toHaveBeenCalled()
  })

  it('确认后才修复并重新检查', async () => {
    window.confirm = vi.fn(() => true)
    const wrapper = mount(MaintenancePanel)
    await flushPromises()
    await wrapper.get('[data-testid="mt-repair"]').trigger('click')
    await flushPromises()
    expect(mocks.repairIntegrity).toHaveBeenCalledWith(['duplicate-site-id'])
    expect(wrapper.get('[data-testid="mt-message"]').text()).toContain('已修复 1 处')
  })

  it('未勾选时不能修复', async () => {
    const wrapper = mount(MaintenancePanel)
    await flushPromises()
    await wrapper.get('[data-testid="mt-issue-duplicate-site-id"]').setValue(false)
    expect((wrapper.get('[data-testid="mt-repair"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('清理图标与检测历史需确认并显示结果', async () => {
    window.confirm = vi.fn(() => true)
    const wrapper = mount(MaintenancePanel)
    await flushPromises()
    await wrapper.get('[data-testid="mt-clean-icons"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="mt-message"]').text()).toContain('已清理 3 个')
    await wrapper.get('[data-testid="mt-clear-check"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="mt-message"]').text()).toContain('已清除 5 条')
  })

  it('取消确认不执行清理', async () => {
    window.confirm = vi.fn(() => false)
    const wrapper = mount(MaintenancePanel)
    await flushPromises()
    await wrapper.get('[data-testid="mt-clean-icons"]').trigger('click')
    await flushPromises()
    expect(mocks.cleanOrphanIcons).not.toHaveBeenCalled()
  })
})