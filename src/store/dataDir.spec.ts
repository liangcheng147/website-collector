// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from './app'
import * as api from '../api'
import type { DataLocation } from '../types'

vi.mock('../api', () => ({
  loadData: vi.fn(),
  getSettings: vi.fn(),
  getDataLocation: vi.fn(),
  getDataStamp: vi.fn(),
  resolveDataDir: vi.fn(),
  reconnectDataDir: vi.fn(),
  getSiteIcon: vi.fn(),
}))

function location(overrides: Partial<DataLocation> = {}): DataLocation {
  return {
    dir: 'C:/data',
    isFallback: false,
    mode: 'standard',
    status: 'ok',
    message: '',
    ambiguous: false,
    candidates: [],
    ...overrides,
  }
}

describe('data dir location', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(api.loadData).mockReset().mockResolvedValue({
      version: 1, categories: [], sites: [], recycleBin: [], tags: [],
    })
    vi.mocked(api.getSettings).mockReset().mockResolvedValue({} as never)
    vi.mocked(api.getDataLocation).mockReset().mockResolvedValue(location())
    vi.mocked(api.getDataStamp).mockReset().mockResolvedValue({ path: 'C:/data/websites.json', mtimeMs: 1, size: 1 })
    vi.mocked(api.resolveDataDir).mockReset().mockResolvedValue(location())
    vi.mocked(api.reconnectDataDir).mockReset().mockResolvedValue(location())
  })

  it('旧后端只返回 dir/isFallback 时补默认值，不误判为目录异常', async () => {
    vi.mocked(api.getDataLocation).mockResolvedValue({ dir: 'C:/data', isFallback: false } as DataLocation)
    const store = useAppStore()
    await store.init()
    expect(store.location.mode).toBe('standard')
    expect(store.location.status).toBe('ok')
    expect(store.dataBlocked).toBe(false)
  })

  it('目录异常时标记停写并保留错误态', async () => {
    vi.mocked(api.getDataLocation).mockResolvedValue(location({
      status: 'missing',
      mode: 'custom',
      message: '数据目录不存在',
    }))
    vi.mocked(api.loadData).mockRejectedValue(new Error('数据目录不存在'))
    const store = useAppStore()
    await store.init()
    expect(store.dataBlocked).toBe(true)
    expect(store.loadError).toContain('数据目录不存在')
    expect(store.dataReady).toBe(false)
  })

  it('选择目录模式后重新读取数据', async () => {
    const store = useAppStore()
    await store.init()
    vi.mocked(api.resolveDataDir).mockResolvedValue(location({ mode: 'portable', dir: 'D:/app/data' }))
    vi.mocked(api.getDataLocation).mockResolvedValue(location({ mode: 'portable', dir: 'D:/app/data' }))
    await store.chooseDataDir('portable', null)
    expect(api.resolveDataDir).toHaveBeenCalledWith('portable', null)
    expect(store.location.dir).toBe('D:/app/data')
    expect(api.loadData).toHaveBeenCalledTimes(2)
  })

  it('chooseDataDir 选择后刷新位置并重新读取数据', async () => {
    const store = useAppStore()
    await store.init()
    vi.mocked(api.resolveDataDir).mockResolvedValue(location({ mode: 'custom', dir: 'D:/chosen' }))
    vi.mocked(api.getDataLocation).mockResolvedValue(location({ mode: 'custom', dir: 'D:/chosen' }))
    await store.chooseDataDir('custom', 'D:/chosen')
    expect(api.resolveDataDir).toHaveBeenCalledWith('custom', 'D:/chosen')
    expect(store.location.dir).toBe('D:/chosen')
    expect(store.dataBlocked).toBe(false)
  })

  it('dataBlocked 在 ambiguous 时阻止写入', async () => {
    vi.mocked(api.getDataLocation).mockResolvedValue(location({
      status: 'ambiguous',
      ambiguous: true,
      candidates: [
        { path: 'E:/a', mode: 'portable', hasLibrary: true, siteCount: 1, modifiedMs: 1 },
        { path: 'C:/b', mode: 'standard', hasLibrary: true, siteCount: 2, modifiedMs: 2 },
      ],
    }))
    const store = useAppStore()
    await store.init()
    expect(store.dataBlocked).toBe(true)
    expect(store.location.candidates).toHaveLength(2)
  })

  it('重连失败时保留错误态，不覆盖原库', async () => {
    const store = useAppStore()
    await store.init()
    vi.mocked(api.reconnectDataDir).mockRejectedValue(new Error('目录仍不可用'))
    await store.reconnectDataDir()
    expect(store.location.status).toBe('missing')
    expect(store.location.message).toContain('目录仍不可用')
    expect(api.loadData).toHaveBeenCalledTimes(1)
  })
})