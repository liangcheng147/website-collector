// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import QuickAddWindow from './QuickAddWindow.vue'
import { useAppStore } from '../store/app'
import type { AppData, DataStamp } from '../types'

const loadDataMock = vi.fn()
const getDataStampMock = vi.fn()
const getSettingsMock = vi.fn()
const submitActionMock = vi.fn()
const closeQuickAddMock = vi.fn()
const fetchSiteTitleMock = vi.fn()

vi.mock('../api', () => ({
  readSnapshot: async () => ({ data: await loadDataMock(), stamp: await getDataStampMock() }),
  loadData: (...args: unknown[]) => loadDataMock(...args),
  getDataStamp: (...args: unknown[]) => getDataStampMock(...args),
  getSettings: (...args: unknown[]) => getSettingsMock(...args),
  submitAction: (...args: unknown[]) => submitActionMock(...args),
  closeQuickAdd: (...args: unknown[]) => closeQuickAddMock(...args),
  fetchSiteTitle: (...args: unknown[]) => fetchSiteTitleMock(...args),
}))

const stamp: DataStamp = { path: 'C:/data/websites.json', mtimeMs: 1, size: 10 }

function data(sites: AppData['sites'] = []): AppData {
  return { version: 1, categories: [], sites, recycleBin: [], tags: [] }
}

describe('QuickAddWindow', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    loadDataMock.mockReset().mockResolvedValue(data())
    getDataStampMock.mockReset().mockResolvedValue(stamp)
    getSettingsMock.mockReset().mockResolvedValue({ autoTitle: false })
    submitActionMock.mockReset().mockResolvedValue({ ok: true, stamp })
    closeQuickAddMock.mockReset().mockResolvedValue(undefined)
    fetchSiteTitleMock.mockReset().mockResolvedValue('Fetched Title')
  })

  it('保存时提交 add-site 动作并关闭快速收藏窗', async () => {
    const store = useAppStore()
    const wrapper = mount(QuickAddWindow)
    await flushPromises()
    await wrapper.get('[data-testid="quick-url"]').setValue('example.dev')
    await wrapper.get('[data-testid="quick-name"]').setValue('Example')
    await wrapper.get('[data-testid="quick-save"]').trigger('click')
    await flushPromises()
    expect(submitActionMock).toHaveBeenCalledWith(stamp, expect.objectContaining({
      type: 'add-site', name: 'Example', url: 'https://example.dev', starred: false,
    }))
    expect(closeQuickAddMock).toHaveBeenCalled()
    expect(store.data.sites).toHaveLength(0)
  })

  it('重复链接未确认时不写入', async () => {
    loadDataMock.mockResolvedValue(data([
      { id: 's1', name: 'Existing', url: 'https://dup.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]))
    const wrapper = mount(QuickAddWindow)
    await flushPromises()
    await wrapper.get('[data-testid="quick-url"]').setValue('https://dup.dev')
    await wrapper.get('[data-testid="quick-name"]').setValue('Dup')
    await wrapper.get('[data-testid="quick-save"]').trigger('click')
    await flushPromises()
    expect(submitActionMock).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="quick-error"]').text()).toContain('链接已存在')
  })

  it('取消不写入并关闭窗口', async () => {
    const wrapper = mount(QuickAddWindow)
    await flushPromises()
    await wrapper.get('[data-testid="quick-cancel"]').trigger('click')
    await flushPromises()
    expect(submitActionMock).not.toHaveBeenCalled()
    expect(closeQuickAddMock).toHaveBeenCalled()
  })

  it('其他窗口写入后保存过期，提示重载并刷新为磁盘上的 S2', async () => {
    const store = useAppStore()
    const wrapper = mount(QuickAddWindow)
    await flushPromises()
    submitActionMock.mockResolvedValueOnce({ ok: false, reason: 'stale' })
    loadDataMock.mockResolvedValue(data([
      { id: 's2', name: '快速窗', url: 'https://quick.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]))
    getDataStampMock.mockResolvedValue({ ...stamp, mtimeMs: 2 })
    await wrapper.get('[data-testid="quick-url"]').setValue('example.dev')
    await wrapper.get('[data-testid="quick-name"]').setValue('Example')
    await wrapper.get('[data-testid="quick-save"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="quick-error"]').text()).toContain('其他窗口')
    expect(closeQuickAddMock).not.toHaveBeenCalled()
    expect(store.data.sites.map(s => s.id)).toEqual(['s2'])
    expect(store.libraryStamp?.mtimeMs).toBe(2)
  })
})