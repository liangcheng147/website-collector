// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import App from './App.vue'
import { useAppStore } from './store/app'
import type { AppData, Settings } from './types'

const mocks = vi.hoisted(() => ({
  loadData: vi.fn(),
  saveData: vi.fn(),
  getSettings: vi.fn(),
  getDataLocation: vi.fn(),
  setSettings: vi.fn(),
  showMainWindow: vi.fn(),
  markBootStarted: vi.fn(),
  setDataDir: vi.fn(),
  clearDataDir: vi.fn(),
  exitApp: vi.fn(),
  checkConnectivity: vi.fn(),
  checkSiteOnce: vi.fn(),
  verifySiteWebview: vi.fn(),
  readFavicon: vi.fn(),
  fetchSiteTitle: vi.fn(),
  fetchFavicon: vi.fn(),
  openLink: vi.fn(),
}))

vi.mock('./api', () => ({
  loadData: mocks.loadData,
  saveData: mocks.saveData,
  getSettings: mocks.getSettings,
  getDataLocation: mocks.getDataLocation,
  setSettings: mocks.setSettings,
  showMainWindow: mocks.showMainWindow,
  markBootStarted: mocks.markBootStarted,
  setDataDir: mocks.setDataDir,
  clearDataDir: mocks.clearDataDir,
  exitApp: mocks.exitApp,
  checkConnectivity: mocks.checkConnectivity,
  checkSiteOnce: mocks.checkSiteOnce,
  verifySiteWebview: mocks.verifySiteWebview,
  readFavicon: mocks.readFavicon,
  fetchSiteTitle: mocks.fetchSiteTitle,
  fetchFavicon: mocks.fetchFavicon,
  openLink: mocks.openLink,
}))
vi.mock('./updater', () => ({ checkForUpdate: vi.fn().mockResolvedValue({ ok: false }) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn().mockResolvedValue('C:\\new-data') }))

const stubs = {
  TitleBar: true,
  ContextMenuHost: true,
  TopBar: true,
  Sidebar: true,
  SiteTable: true,
  StatusBar: true,
  RecycleView: true,
  ManageView: true,
  ImportExportModal: true,
  SettingsModal: true,
  PickCategoryModal: true,
  AddTagsModal: true,
  DeadCleanupModal: true,
  AddEditModal: true,
  AddCategoryModal: true,
  SiteDetailModal: true,
  ListSettingsModal: true,
}

const settings: Settings = {
  theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
  autoCheckUpdate: false, autoFetchFavicon: true, autoCheck: false, checkInterval: 0,
  checkScope: 'all', retryCount: 1, concurrency: 3,
}
const emptyData: AppData = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function mountApp() {
  const w = mount(App, { global: { stubs }, attachTo: document.body })
  await flushPromises()
  await nextTick()
  return w
}

describe('App startup states', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    document.documentElement.className = ''
    const bootWindow = window as unknown as Record<string, unknown>
    delete bootWindow.__guijiBootShown
    delete bootWindow.__guijiBootState
    delete bootWindow.__guijiBootError
    vi.clearAllMocks()
    mocks.loadData.mockResolvedValue(emptyData)
    mocks.saveData.mockResolvedValue(undefined)
    mocks.getSettings.mockResolvedValue(settings)
    mocks.getDataLocation.mockResolvedValue({ dir: 'C:\\data', isFallback: false })
    mocks.setSettings.mockResolvedValue(undefined)
    mocks.showMainWindow.mockResolvedValue(undefined)
    mocks.markBootStarted.mockResolvedValue(undefined)
    mocks.setDataDir.mockResolvedValue(undefined)
    mocks.clearDataDir.mockResolvedValue(undefined)
    mocks.exitApp.mockResolvedValue(undefined)
    mocks.checkConnectivity.mockResolvedValue(true)
    mocks.checkSiteOnce.mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' })
    mocks.verifySiteWebview.mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' })
    mocks.readFavicon.mockResolvedValue(null)
    mocks.fetchSiteTitle.mockResolvedValue('Title')
    mocks.fetchFavicon.mockResolvedValue(null)
    mocks.openLink.mockResolvedValue(undefined)
  })

  afterEach(() => { vi.useRealTimers() })

  it('shows the same-color skeleton after 300ms and the slow hint after 2s, then reveals once', async () => {
    const data = deferred<AppData>()
    mocks.loadData.mockReturnValue(data.promise)
    document.documentElement.classList.add('startup')
    const w = await mountApp()
    expect(w.find('[data-testid="boot-screen"]').exists()).toBe(true)
    expect(w.find('[data-testid="boot-skeleton"]').exists()).toBe(false)
    expect(w.find('status-bar-stub').exists()).toBe(false)

    await wait(340)
    expect(w.find('[data-testid="boot-skeleton"]').exists()).toBe(true)
    expect(w.find('[data-testid="boot-slow"]').exists()).toBe(false)

    await wait(1800)
    expect(w.find('[data-testid="boot-slow"]').exists()).toBe(true)
    expect(w.find('[data-testid="boot-slow"]').text()).toContain('正在读取收藏')

    data.resolve(emptyData)
    await flushPromises()
    await nextTick()
    await wait(20)
    expect(w.find('[data-testid="boot-screen"]').exists()).toBe(false)
    expect(w.find('status-bar-stub').exists()).toBe(true)
    expect(mocks.showMainWindow).toHaveBeenCalledTimes(1)
    expect(document.documentElement.classList.contains('startup')).toBe(false)
  })

  it('shows recoverable error actions and keeps writes stopped', async () => {
    const store = useAppStore()
    mocks.loadData.mockRejectedValueOnce(new Error('收藏文件无法解析'))
    const w = await mountApp()
    await wait(20)
    expect(w.find('[data-testid="load-error"]').exists()).toBe(true)
    expect(w.find('[data-testid="btn-retry-load"]').exists()).toBe(true)
    expect(w.find('[data-testid="btn-switch-data-dir"]').exists()).toBe(true)
    expect(w.find('[data-testid="btn-restore-backup"]').exists()).toBe(true)
    expect(mocks.showMainWindow).toHaveBeenCalledTimes(1)
    await store.persist()
    expect(mocks.saveData).not.toHaveBeenCalled()

    mocks.loadData.mockResolvedValueOnce(emptyData)
    w.find<HTMLElement>('[data-testid="btn-retry-load"]')!.trigger('click')
    await flushPromises()
    await nextTick()
    expect(w.find('[data-testid="load-error"]').exists()).toBe(false)
    expect(w.find('top-bar-stub').exists()).toBe(true)
  })

  it('switches the data directory from the error state and retries', async () => {
    mocks.loadData.mockRejectedValueOnce(new Error('目录不可读'))
    const w = await mountApp()
    w.find<HTMLElement>('[data-testid="btn-switch-data-dir"]')!.trigger('click')
    await flushPromises()
    await nextTick()
    expect(mocks.setDataDir).toHaveBeenCalledWith('C:\\new-data')
    expect(mocks.loadData).toHaveBeenCalledTimes(2)
  })

  it('opens settings for backup recovery from the error state', async () => {
    mocks.loadData.mockRejectedValueOnce(new Error('收藏文件无法解析'))
    const w = await mountApp()
    w.find<HTMLElement>('[data-testid="btn-restore-backup"]')!.trigger('click')
    await nextTick()
    expect(w.find('settings-modal-stub').exists()).toBe(true)
  })
})
