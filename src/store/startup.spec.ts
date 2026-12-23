// @vitest-environment happy-dom
import { setActivePinia, createPinia } from 'pinia'
import { describe, it, expect, beforeEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  loadData: vi.fn(),
  getDataLocation: vi.fn(),
  getSettings: vi.fn(),
  saveData: vi.fn(),
  saveDataChecked: vi.fn(),
  setSettings: vi.fn(),
  showMainWindow: vi.fn(),
  markBootStarted: vi.fn(),
  setDataDir: vi.fn(),
  clearDataDir: vi.fn(),
  exitApp: vi.fn(),
}))

vi.mock('../api', () => ({
  openLink: vi.fn().mockResolvedValue(undefined),
  saveData: mocks.saveData,
  getDataStamp: vi.fn().mockResolvedValue({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 }),
  saveDataChecked: mocks.saveDataChecked,
  loadData: mocks.loadData,
  checkConnectivity: vi.fn().mockResolvedValue(true),
  checkSite: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  checkSiteOnce: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  verifySiteWebview: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  getDataLocation: mocks.getDataLocation,
  getSettings: mocks.getSettings,
  setSettings: mocks.setSettings,
  showMainWindow: mocks.showMainWindow,
  markBootStarted: mocks.markBootStarted,
  setDataDir: mocks.setDataDir,
  clearDataDir: mocks.clearDataDir,
  exitApp: mocks.exitApp,
}))

import { useAppStore } from './app'
import { ZOOM_CACHE_KEY } from './settings'
import type { AppData, Settings } from '../types'

const emptyData: AppData = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
const baseSettings: Settings = {
  theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
  autoCheckUpdate: false, autoFetchFavicon: true, autoCheck: false, checkInterval: 0,
  checkScope: 'all', retryCount: 1, concurrency: 3,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('stage 02 startup store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    mocks.loadData.mockResolvedValue(emptyData)
    mocks.getDataLocation.mockResolvedValue({ dir: 'C:\\data', isFallback: false })
    mocks.getSettings.mockResolvedValue(baseSettings)
    mocks.saveData.mockResolvedValue(undefined)
    mocks.setSettings.mockResolvedValue(undefined)
    mocks.showMainWindow.mockResolvedValue(undefined)
    mocks.markBootStarted.mockResolvedValue(undefined)
    mocks.setDataDir.mockResolvedValue(undefined)
    mocks.clearDataDir.mockResolvedValue(undefined)
    mocks.exitApp.mockResolvedValue(undefined)
  })

  it('reads data, location and settings concurrently', async () => {
    const data = deferred<AppData>()
    const location = deferred<{ dir: string; isFallback: boolean }>()
    const settings = deferred<Settings>()
    mocks.loadData.mockReturnValue(data.promise)
    mocks.getDataLocation.mockReturnValue(location.promise)
    mocks.getSettings.mockReturnValue(settings.promise)

    const store = useAppStore()
    const pending = store.init()
    expect(mocks.loadData).toHaveBeenCalledTimes(1)
    expect(mocks.getDataLocation).toHaveBeenCalledTimes(1)
    expect(mocks.getSettings).toHaveBeenCalledTimes(1)

    settings.resolve({ ...baseSettings, palette: 'harbor', zoom: 120 })
    location.resolve({ dir: 'C:\\harbor', isFallback: false })
    data.resolve({ ...emptyData, tags: ['并发'] })
    await pending

    expect(store.settings.palette).toBe('harbor')
    expect(store.settings.zoom).toBe(120)
    expect(store.location.dir).toBe('C:\\harbor')
    expect(store.data.tags).toEqual(['并发'])
    expect(store.dataReady).toBe(true)
    expect(store.loadError).toBe('')
  })

  it('shares one in-flight init and retries after it settles', async () => {
    const data = deferred<AppData>()
    mocks.loadData.mockReturnValueOnce(data.promise)
    const store = useAppStore()
    const first = store.init()
    const second = store.init()
    expect(mocks.loadData).toHaveBeenCalledTimes(1)
    data.resolve(emptyData)
    await Promise.all([first, second])
    expect(mocks.loadData).toHaveBeenCalledTimes(1)

    await store.init()
    expect(mocks.loadData).toHaveBeenCalledTimes(2)
  })

  it('keeps the old library and stops writes when loading fails, then recovers on retry', async () => {
    mocks.loadData.mockRejectedValueOnce(new Error('收藏文件无法解析'))
    const store = useAppStore()
    await store.init()
    expect(store.loadError).toContain('收藏文件无法解析')
    expect(store.dataReady).toBe(false)
    await store.persist()
    expect(mocks.saveData).not.toHaveBeenCalled()

    mocks.loadData.mockResolvedValueOnce({ ...emptyData, tags: ['恢复'] })
    await store.init()
    expect(store.loadError).toBe('')
    expect(store.dataReady).toBe(true)
    expect(store.data.tags).toEqual(['恢复'])
  })

  it('isolates settings and location failures without blocking data', async () => {
    mocks.getSettings.mockRejectedValueOnce(new Error('设置损坏'))
    mocks.getDataLocation.mockRejectedValueOnce(new Error('目录不可读'))
    const store = useAppStore()
    await store.init()
    expect(store.loadError).toBe('')
    expect(store.dataReady).toBe(true)
    expect(store.bootWarnings.join(' ')).toContain('设置损坏')
    expect(store.bootWarnings.join(' ')).toContain('目录不可读')
    expect(store.location).toMatchObject({ dir: '', isFallback: false, status: 'ok' })
    await store.persist()
    expect(mocks.saveDataChecked).toHaveBeenCalledTimes(1)
  })

  it('caches zoom for the first frame and syncs it after settings load', async () => {
    mocks.getSettings.mockResolvedValue({ ...baseSettings, zoom: 150 })
    const store = useAppStore()
    await store.init()
    expect(localStorage.getItem(ZOOM_CACHE_KEY)).toBe('150')
    await store.updateSettings({ zoom: 180 })
    expect(localStorage.getItem(ZOOM_CACHE_KEY)).toBe('180')
  })
})
