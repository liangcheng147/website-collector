// @vitest-environment happy-dom
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import App from './App.vue'
import { useAppStore } from './store/app'
import type { AppData, Settings } from './types'

enableAutoUnmount(afterEach)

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

const stubs = {
  TitleBar: true,
  TopBar: true,
  Sidebar: true,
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
}

const settings: Settings = {
  theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
  autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
  checkScope: 'all', retryCount: 0, concurrency: 1,
}

function site(id: string, name: string): AppData['sites'][number] {
  return { id, name, url: `https://${id}.dev`, categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' }
}

async function mountApp() {
  const w = mount(App, { global: { stubs }, attachTo: document.body })
  await flushPromises()
  await nextTick()
  return w
}

function rightClick(el: Element) {
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }))
}

async function clickMenu(text: string) {
  const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    .find(el => el.textContent?.includes(text))
  expect(item, `menu item ${text}`).toBeTruthy()
  item!.click()
  await flushPromises()
  await nextTick()
}

describe('App context menu actions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    vi.clearAllMocks()
    mocks.loadData.mockResolvedValue({
      version: 1,
      categories: [],
      sites: [site('a', 'A'), site('b', 'B'), site('c', 'C')],
      recycleBin: [],
      tags: [],
    })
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
    mocks.checkSiteOnce.mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev' })
    mocks.verifySiteWebview.mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev' })
    mocks.readFavicon.mockResolvedValue(null)
    mocks.fetchSiteTitle.mockResolvedValue('Title')
    mocks.fetchFavicon.mockResolvedValue(null)
    mocks.openLink.mockResolvedValue(undefined)
  })

  it('toggles star from the row context menu', async () => {
    const store = useAppStore()
    await mountApp()
    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    await clickMenu('添加星标')
    expect(store.data.sites.find(s => s.id === 'a')?.starred).toBe(true)
  })

  it('keeps the pre-menu multi-selection for batch check and hides single-only actions', async () => {
    const store = useAppStore()
    await mountApp()
    store.selectedIds = ['a', 'b']
    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    const text = document.body.querySelector('[role="menu"]')?.textContent ?? ''
    expect(text).toContain('检测所选')
    expect(text).not.toContain('编辑')
    expect(text).not.toContain('网站信息')
    // 菜单打开期间改变选择，动作仍使用打开前的 a/b
    store.selectOne('c')
    await clickMenu('检测所选')
    expect(mocks.checkSiteOnce).toHaveBeenCalledTimes(2)
    expect(mocks.checkSiteOnce.mock.calls.map(c => c[0]).sort()).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('opens the shared list settings section from list blank', async () => {
    await mountApp()
    rightClick(document.body.querySelector('[data-ctx="site-blank"]')!)
    await flushPromises()
    const text = document.body.querySelector('[role="menu"]')?.textContent ?? ''
    expect(text).toContain('添加网站…')
    expect(text).toContain('批量添加…')
    expect(text).toContain('从剪贴板添加…')
    expect(text).toContain('全选')
    await clickMenu('列表显示设置…')
    // 不再有独立弹窗：直接打开全局设置（分区定位由 SettingsModal 单测覆盖）
    expect(document.body.querySelector('settings-modal-stub')).not.toBeNull()
  })

  it('opens site detail and edit from the row menu', async () => {
    const w = await mountApp()
    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    await clickMenu('网站信息')
    expect(document.body.querySelector('[data-testid="modal-site-detail"]')).not.toBeNull()
    document.body.querySelector<HTMLElement>('[data-testid="modal-site-detail"] .n-card__footer button, [data-testid="modal-site-detail"] button')?.click()
    await flushPromises()

    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    await clickMenu('编辑')
    expect(w.find('add-edit-modal-stub').exists()).toBe(true)
  })

  it('moves a deleted site to the recycle bin', async () => {
    const store = useAppStore()
    await mountApp()
    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    await clickMenu('删除（移入回收站）')
    expect(store.data.sites.map(s => s.id)).toEqual(['b', 'c'])
    expect(store.data.recycleBin.map(t => t.site.id)).toEqual(['a'])
  })
})
