// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const getSettingsMock = vi.fn()
const setSettingsMock = vi.fn()
const loadDataMock = vi.fn()
const getDataLocationMock = vi.fn()

vi.mock('../api', () => ({
  openLink: vi.fn().mockResolvedValue(undefined),
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: (...a: unknown[]) => loadDataMock(...a),
  checkConnectivity: vi.fn().mockResolvedValue(true),
  checkSite: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  checkSiteOnce: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  verifySiteWebview: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  getDataLocation: (...a: unknown[]) => getDataLocationMock(...a),
  getSettings: (...a: unknown[]) => getSettingsMock(...a),
  setSettings: (...a: unknown[]) => setSettingsMock(...a),
}))

import { useAppStore } from './app'
import { THEME_CACHE_KEY, PALETTE_CACHE_KEY } from './settings'
import { getPalette } from '../theme'

const originalMatchMedia = window.matchMedia

interface MediaMock {
  matches: boolean
  media: string
  listeners: Set<(e: { matches: boolean }) => void>
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
  addListener: ReturnType<typeof vi.fn>
  removeListener: ReturnType<typeof vi.fn>
  dispatchEvent: ReturnType<typeof vi.fn>
  setDark: (dark: boolean) => void
}

function installMatchMedia(initialDark = false): MediaMock {
  const media: MediaMock = {
    matches: initialDark,
    media: '(prefers-color-scheme: dark)',
    listeners: new Set(),
    addEventListener: vi.fn((type: string, fn: (e: { matches: boolean }) => void) => {
      if (type === 'change') media.listeners.add(fn)
    }),
    removeEventListener: vi.fn((type: string, fn: (e: { matches: boolean }) => void) => {
      if (type === 'change') media.listeners.delete(fn)
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    setDark(dark: boolean) {
      media.matches = dark
      for (const fn of [...media.listeners]) fn({ matches: dark })
    },
  }
  window.matchMedia = vi.fn().mockReturnValue(media) as unknown as typeof window.matchMedia
  return media
}

function style(name: string): string {
  return document.documentElement.style.getPropertyValue(name).trim()
}

describe('settings store 外观预览与应用', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    getSettingsMock.mockReset().mockResolvedValue({
      theme: 'system', palette: 'graphite', zoom: 100,
      sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: true, autoFetchFavicon: true, autoCheck: false,
      checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
    })
    setSettingsMock.mockReset().mockResolvedValue(undefined)
    loadDataMock.mockReset().mockResolvedValue({ version: 1, categories: [], sites: [], recycleBin: [], tags: [] })
    getDataLocationMock.mockReset().mockResolvedValue({ dir: 'C:\\data', isFallback: false })
    localStorage.clear()
    document.documentElement.removeAttribute('style')
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-palette')
    document.body.innerHTML = '<div class="app"></div>'
  })

  afterEach(() => {
    window.matchMedia = originalMatchMedia
    document.documentElement.removeAttribute('style')
    vi.restoreAllMocks()
  })

  it('默认石墨青、跟随系统、100%', () => {
    const store = useAppStore()
    expect(store.settings.theme).toBe('system')
    expect(store.settings.palette).toBe('graphite')
    expect(store.settings.zoom).toBe(100)
  })

  it('预览主题/显示模式只改界面，不写设置和缓存', () => {
    const store = useAppStore()
    store.applyAppearance()
    store.previewAppearance({ palette: 'harbor', theme: 'dark' })
    expect(store.settings.palette).toBe('graphite')
    expect(store.settings.theme).toBe('system')
    expect(store.appearanceSettings.palette).toBe('harbor')
    expect(store.appearanceSettings.theme).toBe('dark')
    expect(document.documentElement.dataset.palette).toBe('harbor')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(style('--bg')).toBe(getPalette('harbor').dark.bg)
    expect(style('--rail')).toBe(getPalette('harbor').dark.rail)
    expect(setSettingsMock).not.toHaveBeenCalled()
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBeNull()
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBeNull()
  })

  it('预览旧色板 ID 与未知值会规范化', () => {
    const store = useAppStore()
    store.previewAppearance({ palette: 'teal' })
    expect(store.appearancePreview?.palette).toBe('graphite')
    store.previewAppearance({ palette: 'ocean' })
    expect(store.appearancePreview?.palette).toBe('harbor')
    store.previewAppearance({ palette: 'unknown' })
    expect(store.appearancePreview?.palette).toBe('graphite')
    expect(document.documentElement.dataset.palette).toBe('graphite')
  })

  it('取消预览恢复先前外观且不回滚其他已生效设置', async () => {
    const store = useAppStore()
    store.applyAppearance()
    await store.updateSettings({ zoom: 150, palette: 'paper' })
    store.previewAppearance({ palette: 'iris', theme: 'dark' })
    expect(document.documentElement.dataset.palette).toBe('iris')
    await store.updateSettings({ zoom: 160 })
    store.cancelAppearancePreview()
    expect(store.appearancePreview).toBeNull()
    expect(store.settings.palette).toBe('paper')
    expect(store.settings.theme).toBe('system')
    expect(store.settings.zoom).toBe(160)
    expect(document.documentElement.dataset.palette).toBe('paper')
    expect(style('--primary')).toBe(getPalette('paper').light.p)
  })

  it('应用成功才保存并更新启动缓存', async () => {
    const store = useAppStore()
    store.applyAppearance()
    store.previewAppearance({ palette: 'harbor', theme: 'dark' })
    const result = await store.applyAppearancePreview()
    expect(result).toEqual({ ok: true })
    expect(store.settings.palette).toBe('harbor')
    expect(store.settings.theme).toBe('dark')
    expect(store.appearancePreview).toBeNull()
    expect(setSettingsMock).toHaveBeenCalledTimes(1)
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ palette: 'harbor', theme: 'dark' }))
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('dark')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('harbor')
    expect(document.documentElement.dataset.palette).toBe('harbor')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('应用旧 ID 时保存规范化后的主题 ID', async () => {
    const store = useAppStore()
    store.settings.palette = 'teal'
    store.previewAppearance({ palette: 'violet' })
    await store.applyAppearancePreview()
    expect(store.settings.palette).toBe('iris')
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ palette: 'iris' }))
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('iris')
  })

  it('保存失败恢复原设置并保留预览供重试', async () => {
    const store = useAppStore()
    store.applyAppearance()
    store.previewAppearance({ palette: 'iris', theme: 'dark' })
    setSettingsMock.mockRejectedValueOnce(new Error('disk full'))
    const failed = await store.applyAppearancePreview()
    expect(failed).toEqual({ ok: false, error: 'disk full' })
    expect(store.settings.palette).toBe('graphite')
    expect(store.settings.theme).toBe('system')
    expect(store.appearancePreview).toEqual({ palette: 'iris', theme: 'dark' })
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBeNull()
    // 失败后界面仍保留预览，可直接重试
    expect(document.documentElement.dataset.palette).toBe('iris')
    expect(document.documentElement.dataset.theme).toBe('dark')

    const retried = await store.applyAppearancePreview()
    expect(retried).toEqual({ ok: true })
    expect(store.settings.palette).toBe('iris')
    expect(store.settings.theme).toBe('dark')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('iris')
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('dark')
  })

  it('关闭/取消后迟到的保存失败不再恢复预览', async () => {
    let rejectSave!: (e: Error) => void
    setSettingsMock.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
    const store = useAppStore()
    store.applyAppearance()
    store.previewAppearance({ palette: 'paper' })
    const pending = store.applyAppearancePreview()
    store.cancelAppearancePreview()
    rejectSave(new Error('network'))
    const result = await pending
    expect(result).toEqual({ ok: false, error: 'network' })
    expect(store.settings.palette).toBe('graphite')
    expect(store.appearancePreview).toBeNull()
    expect(document.documentElement.dataset.palette).toBe('graphite')
  })

  it('保存失败仅回滚外观字段，不覆盖等待期间的其他设置', async () => {
    let rejectSave!: (e: Error) => void
    setSettingsMock.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
    const store = useAppStore()
    store.applyAppearance()
    store.previewAppearance({ palette: 'paper' })
    const pending = store.applyAppearancePreview()
    store.settings.zoom = 180
    rejectSave(new Error('disk'))
    await pending
    expect(store.settings.palette).toBe('graphite')
    expect(store.settings.zoom).toBe(180)
    expect(store.appearancePreview).toEqual({ palette: 'paper' })
  })

  it('updateSettings 规范化旧色板并更新缓存', async () => {
    const store = useAppStore()
    await store.updateSettings({ palette: 'sky' })
    expect(store.settings.palette).toBe('harbor')
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ palette: 'harbor' }))
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('harbor')
    expect(document.documentElement.dataset.palette).toBe('harbor')
  })

  it('init 加载旧主题映射并同步启动缓存', async () => {
    getSettingsMock.mockResolvedValue({
      theme: 'dark', palette: 'rose', zoom: 120,
      sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: true, autoFetchFavicon: true, autoCheck: false,
      checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
    })
    const store = useAppStore()
    await store.init()
    expect(store.settings.palette).toBe('iris')
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('dark')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('iris')
    expect(document.documentElement.dataset.palette).toBe('iris')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('applyAppearance 按缩放设置缩放 .app', () => {
    const store = useAppStore()
    store.settings.zoom = 100
    store.applyAppearance()
    const app = document.querySelector('.app') as HTMLElement
    expect(app.style.transform).toBe('')
    store.settings.zoom = 150
    store.applyAppearance()
    expect(app.style.transform).toBe('scale(1.5)')
    expect(app.style.width).toBe(`${100 / 1.5}%`)
    expect(app.style.height).toBe(`${100 / 1.5}%`)
  })

  it('监听系统主题变化，引用计数共享并在归零时清理', () => {
    const media = installMatchMedia(true)
    const store = useAppStore()
    store.startSystemThemeWatch()
    store.applyAppearance()
    store.startSystemThemeWatch()
    expect(store.systemDark).toBe(true)
    expect(media.addEventListener).toHaveBeenCalledTimes(1)
    expect(document.documentElement.dataset.theme).toBe('dark')

    media.setDark(false)
    expect(store.systemDark).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')

    store.stopSystemThemeWatch()
    expect(media.removeEventListener).not.toHaveBeenCalled()
    expect(media.listeners.size).toBe(1)
    store.stopSystemThemeWatch()
    expect(media.removeEventListener).toHaveBeenCalledTimes(1)
    expect(media.listeners.size).toBe(0)

    // 多余 stop 不会变负
    store.stopSystemThemeWatch()
    expect(store.systemThemeRefs).toBe(0)
  })

  it('显式浅色/深色不随系统变化，system 才跟随', () => {
    const media = installMatchMedia(false)
    const store = useAppStore()
    store.settings.theme = 'light'
    store.startSystemThemeWatch()
    media.setDark(true)
    expect(document.documentElement.dataset.theme).toBe('light')
    store.settings.theme = 'system'
    media.setDark(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    store.stopSystemThemeWatch()
  })
})
