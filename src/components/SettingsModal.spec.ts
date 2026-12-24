// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, nextTick, type Component } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { NDialogProvider, NSlider, NSelect } from 'naive-ui'
import { useAppStore } from '../store/app'
import { PALETTES } from '../theme'
import { THEME_CACHE_KEY, PALETTE_CACHE_KEY } from '../store/settings'
import { resetTableLayout, tableLayout } from '../composables/useTableLayout'
import { SIDEBAR_WIDTH_STORAGE_KEY } from '../composables/useSidebarResize'
import SettingsModal from './SettingsModal.vue'
import type { AppData, BackupInfo, Site } from '../types'

const getDataFilePathMock = vi.fn()
const openDataDirMock = vi.fn()
const openLinkMock = vi.fn()
const setSettingsMock = vi.fn()
const getVersionMock = vi.fn()
const checkForUpdateMock = vi.fn()
const downloadAndInstallMock = vi.fn()
const relaunchAppMock = vi.fn()
const listBackupsMock = vi.fn()
const createBackupMock = vi.fn()
const restoreBackupMock = vi.fn()
const saveDataMock = vi.fn()
const isAutostartEnabledMock = vi.fn()
const setAutostartMock = vi.fn()
const isTrayAvailableMock = vi.fn()
const refreshTrayMenuMock = vi.fn()
const setGlobalShortcutMock = vi.fn()
const isGlobalShortcutRegisteredMock = vi.fn()
const getDataUsageMock = vi.fn()
const setBackupDirMock = vi.fn()
const openBackupDirMock = vi.fn()
const setBackupLockMock = vi.fn()
const deleteBackupMock = vi.fn()
const exportMigrationPackageMock = vi.fn()
const inspectMigrationPackageMock = vi.fn()
const applyMigrationPackageMock = vi.fn()

vi.mock('../api', () => ({
  getDataFilePath: () => getDataFilePathMock(),
  openDataDir: () => openDataDirMock(),
  openLink: (...args: unknown[]) => openLinkMock(...args),
  setSettings: (...args: unknown[]) => setSettingsMock(...args),
  listBackups: () => listBackupsMock(),
  createBackup: () => createBackupMock(),
  restoreBackup: (...args: unknown[]) => restoreBackupMock(...args),
  getDataStamp: vi.fn().mockResolvedValue({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 }),
  saveData: () => saveDataMock(),
  isAutostartEnabled: () => isAutostartEnabledMock(),
  setAutostart: (...args: unknown[]) => setAutostartMock(...args),
  isTrayAvailable: () => isTrayAvailableMock(),
  refreshTrayMenu: () => refreshTrayMenuMock(),
  setGlobalShortcut: (...args: unknown[]) => setGlobalShortcutMock(...args),
  isGlobalShortcutRegistered: () => isGlobalShortcutRegisteredMock(),
  getDataUsage: () => getDataUsageMock(),
  setBackupDir: (...args: unknown[]) => setBackupDirMock(...args),
  openBackupDir: () => openBackupDirMock(),
  setBackupLock: (...args: unknown[]) => setBackupLockMock(...args),
  deleteBackup: (...args: unknown[]) => deleteBackupMock(...args),
  exportMigrationPackage: (...args: unknown[]) => exportMigrationPackageMock(...args),
  inspectMigrationPackage: (...args: unknown[]) => inspectMigrationPackageMock(...args),
  applyMigrationPackage: (...args: unknown[]) => applyMigrationPackageMock(...args),
}))
vi.mock('../updater', () => ({
  checkForUpdate: () => checkForUpdateMock(),
  downloadAndInstall: (...a: unknown[]) => downloadAndInstallMock(...a),
  relaunchApp: () => relaunchAppMock(),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => getVersionMock() }))

function backupInfo(name: string, size = 2048, createdAt = 0): BackupInfo {
  return { path: 'C:/data/backups/' + name, fileName: name, size, createdAt, kind: 'auto', locked: false, siteCount: 0, source: 'auto', note: '' }
}

function seedData(ids: string[] = []): AppData {
  return {
    version: 1,
    categories: [],
    sites: ids.map((id) => ({
      id, name: '站点' + id, url: `https://${id}.dev`, categoryId: null,
      tags: [], status: 'unknown' as const, lastCheck: null, note: '',
    })),
    recycleBin: [],
    tags: [],
  }
}

// n-modal teleports into document.body, so assert against document.body
describe('SettingsModal', () => {
  const mounted: ReturnType<typeof mount>[] = []

  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('style')
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-palette')
    localStorage.clear()
    resetTableLayout()
    getDataFilePathMock.mockReset().mockResolvedValue('C:/data/data.json')
    getVersionMock.mockReset().mockResolvedValue('0.2.1')
    checkForUpdateMock.mockReset().mockResolvedValue({ ok: true, update: null })
    downloadAndInstallMock.mockReset().mockResolvedValue(undefined)
    relaunchAppMock.mockReset().mockResolvedValue(undefined)
    setSettingsMock.mockReset().mockResolvedValue(undefined)
    listBackupsMock.mockReset().mockResolvedValue([])
    createBackupMock.mockReset().mockResolvedValue(backupInfo('backup-20260101-000000.json'))
    restoreBackupMock.mockReset().mockResolvedValue({data: seedData([]), stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    isAutostartEnabledMock.mockReset().mockResolvedValue(false)
    setAutostartMock.mockReset().mockResolvedValue(undefined)
    isTrayAvailableMock.mockReset().mockResolvedValue(true)
    refreshTrayMenuMock.mockReset().mockResolvedValue(undefined)
    setGlobalShortcutMock.mockReset().mockResolvedValue({ ok: true })
    isGlobalShortcutRegisteredMock.mockReset().mockResolvedValue(false)
    getDataUsageMock.mockReset().mockResolvedValue({
      dataBytes: 2048,
      backupBytes: 4096,
      totalBytes: 6144,
      dataFiles: 3,
      backupFiles: 2,
      backupDir: 'D:/cloud-backups',
      backupIsCustom: true,
    })
    setBackupDirMock.mockReset().mockResolvedValue({
      dataBytes: 2048,
      backupBytes: 0,
      totalBytes: 2048,
      dataFiles: 3,
      backupFiles: 0,
      backupDir: 'C:/data/backups',
      backupIsCustom: false,
    })
    openBackupDirMock.mockReset().mockResolvedValue(undefined)
    setBackupLockMock.mockReset().mockResolvedValue({})
    deleteBackupMock.mockReset().mockResolvedValue(undefined)
    exportMigrationPackageMock.mockReset().mockResolvedValue({
      sourceDir: 'C:/data', targetDir: 'D:/pkg.zip', mode: 'export', movedItems: [],
      siteCount: 2, categoryCount: 0, tagCount: 0, backupCount: 0, keptSource: true,
    })
    inspectMigrationPackageMock.mockReset().mockResolvedValue({
      appVersion: '0.5.0', dataVersion: 1, siteCount: 3, categoryCount: 1, tagCount: 2,
      backupCount: 1, includesIcons: true, includesBackups: true,
      tempDir: 'C:/tmp/pkg', warnings: [],
    })
    applyMigrationPackageMock.mockReset().mockResolvedValue({
      sourceDir: 'C:/tmp/pkg', targetDir: 'C:/data', mode: 'package', movedItems: [],
      siteCount: 5, categoryCount: 1, tagCount: 2, backupCount: 1, keptSource: true,
    })
    saveDataMock.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount()
    document.body.innerHTML = ''
    localStorage.clear()
  })

  // useDialog 与 n-modal 都需要 provider；modal 内容 teleport 到 document.body
  function mountWithProvider(component: Component) {
    const wrapper = mount({
      setup: () => () => h(NDialogProvider, null, { default: () => h(component) }),
    })
    mounted.push(wrapper)
    return wrapper
  }

  async function mountModal() {
    const store = useAppStore()
    store.location = {
      dir: 'C:/data',
      isFallback: false,
      mode: 'standard',
      status: 'ok',
      message: '',
      ambiguous: false,
      candidates: [],
    }
    mountWithProvider(SettingsModal)
    await nextTick()
    await nextTick()
    return store
  }

  async function openTab(testid: string) {
    ;(document.body.querySelector(`[data-testid="${testid}"]`) as HTMLElement).click()
    await nextTick()
  }

  function byTestId<T extends Element = HTMLElement>(testid: string): T {
    const el = document.body.querySelector(`[data-testid="${testid}"]`)
    if (!el) throw new Error(`missing [data-testid="${testid}"]`)
    return el as T
  }

  function clickButton(text: string) {
    const btn = Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === text) as HTMLElement | undefined
    if (!btn) throw new Error(`missing button: ${text}`)
    btn.click()
  }

  async function mountAndOpenAbout() {
    const store = await mountModal()
    await openTab('settings-tab-about')
    return store
  }

  it('shows version and a check-for-update button in the about section', async () => {
    await mountAndOpenAbout()
    expect(document.body.textContent).toContain('SiteCollector v0.2.1')
    expect(document.body.textContent).toContain('检查更新')
  })

  it('reports already up to date when check succeeds with no update', async () => {
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '检查更新') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(document.body.textContent).toContain('已是最新版本')
    expect(document.body.textContent).not.toContain('下载并安装')
  })

  it('offers download when an update is available', async () => {
    checkForUpdateMock.mockResolvedValue({ ok: true, update: { version: '0.3.0', body: 'notes' } })
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '检查更新') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(document.body.textContent).toContain('发现新版本 v0.3.0')
    expect(document.body.textContent).toContain('下载并安装')
  })

  it('shows a check failure instead of claiming up to date', async () => {
    checkForUpdateMock.mockResolvedValue({ ok: false, error: 'offline' })
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '检查更新') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(document.body.textContent).toContain('检查失败：offline')
    expect(document.body.textContent).not.toContain('已是最新版本')
  })

  it('shows indeterminate text while the total size is unknown, then a percentage', async () => {
    checkForUpdateMock.mockResolvedValue({ ok: true, update: { version: '0.3.0', body: '' } })
    let progress: ((p: unknown) => void) | undefined
    downloadAndInstallMock.mockImplementation((_u: unknown, cb: (p: unknown) => void) => {
      progress = cb
      return new Promise<void>(() => {})
    })
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '检查更新') as HTMLElement).click()
    await nextTick()
    await nextTick()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '下载并安装') as HTMLElement).click()
    await nextTick()

    progress?.({ downloaded: 10, total: undefined, finished: false })
    await nextTick()
    expect(document.body.textContent).toContain('下载中…')
    expect(document.body.querySelector('.n-progress')).toBeNull()

    progress?.({ downloaded: 50, total: 100, finished: false })
    await nextTick()
    expect(document.body.textContent).toContain('下载中 50%')
    expect(document.body.querySelector('.n-progress')).not.toBeNull()
  })

  it('renders theme mode and palette as eight themed radio cards', async () => {
    await mountModal()
    // 外观页不再使用 naive radio 或独立色点/自定义强调色
    expect(document.body.querySelector('.n-radio-group')).toBeNull()
    expect(document.body.querySelector('.n-radio')).toBeNull()
    expect(document.body.querySelector('.palette-swatch')).toBeNull()
    expect(document.body.querySelector('.palette-dot')).toBeNull()
    expect(document.body.querySelector('.palette-grid')).toBeNull()
    expect(document.body.querySelector('input[type="color"]')).toBeNull()

    const pane = byTestId('appearance-pane')
    expect(pane.querySelector('.theme-grid')).not.toBeNull()
    const cards = Array.from(pane.querySelectorAll<HTMLElement>('.theme-card'))
    expect(cards).toHaveLength(8)
    expect(cards).toHaveLength(PALETTES.length)
    expect(cards.map(card => card.querySelector('.theme-card-name')?.textContent?.trim()))
      .toEqual(PALETTES.map(p => p.name))
    for (const p of PALETTES) {
      expect(document.body.textContent).toContain(p.name)
      const card = byTestId('theme-card-' + p.id)
      expect(card.tagName).toBe('BUTTON')
      expect(card.getAttribute('role')).toBe('radio')
      expect(card.getAttribute('aria-label')).toBe(p.name)
      expect(card.querySelectorAll('.theme-sketch i')).toHaveLength(4)
      expect(card.querySelectorAll('.theme-swatches i')).toHaveLength(5)
      expect(card.textContent).toContain(p.name)
    }
    const graphite = byTestId('theme-card-graphite')
    expect(graphite.getAttribute('aria-checked')).toBe('true')
    expect(graphite.querySelector('.theme-check')).not.toBeNull()
    expect(byTestId('theme-card-harbor').getAttribute('aria-checked')).toBe('false')
    expect(byTestId('theme-card-harbor').querySelector('.theme-check')).toBeNull()
    expect(byTestId('theme-caption').textContent).toBe(PALETTES[0].caption)

    for (const mode of ['light', 'dark', 'system']) {
      const btn = byTestId('appearance-mode-' + mode)
      expect(btn.getAttribute('role')).toBe('radio')
      expect(btn.getAttribute('aria-checked')).toBe(mode === 'system' ? 'true' : 'false')
    }
    expect(byTestId('appearance-mode-light').textContent).toContain('浅色')
    expect(byTestId('appearance-mode-dark').textContent).toContain('深色')
    expect(byTestId('appearance-mode-system').textContent).toContain('跟随系统')
    expect(document.body.querySelector('[data-testid="appearance-msg"]')).toBeNull()
  })

  it('clicking a theme card previews the whole window without persisting', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-harbor').click()
    await nextTick()
    expect(document.documentElement.dataset.palette).toBe('harbor')
    expect(store.appearanceSettings.palette).toBe('harbor')
    // 未点击应用前不修改已保存设置和启动缓存
    expect(store.settings.palette).toBe('graphite')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBeNull()
    expect(setSettingsMock).not.toHaveBeenCalled()
    expect(byTestId('theme-card-harbor').getAttribute('aria-checked')).toBe('true')
    expect(byTestId('theme-card-harbor').querySelector('.theme-check')).not.toBeNull()
    expect(byTestId('theme-card-graphite').getAttribute('aria-checked')).toBe('false')
    expect(byTestId('theme-caption').textContent).toBe(PALETTES[1].caption)

    byTestId('appearance-mode-dark').click()
    await nextTick()
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(store.settings.theme).toBe('system')
    expect(store.appearanceSettings.theme).toBe('dark')
    expect(byTestId('appearance-mode-dark').getAttribute('aria-checked')).toBe('true')
    expect(setSettingsMock).not.toHaveBeenCalled()
  })

  it('cancelling or closing restores the previous appearance without touching other settings', async () => {
    const store = await mountModal()
    await store.updateSettings({ palette: 'paper', theme: 'light', zoom: 120 })
    setSettingsMock.mockClear()
    byTestId('theme-card-iris').click()
    await nextTick()
    expect(document.documentElement.dataset.palette).toBe('iris')
    await store.updateSettings({ zoom: 140 })
    expect(store.settings.zoom).toBe(140)
    clickButton('取消')
    await nextTick()
    expect(store.appearancePreview).toBeNull()
    expect(document.documentElement.dataset.palette).toBe('paper')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(store.settings.palette).toBe('paper')
    expect(store.settings.zoom).toBe(140)
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('paper')
  })

  it('closing via the modal close button discards preview', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-harbor').click()
    await nextTick()
    expect(document.documentElement.dataset.palette).toBe('harbor')
    // 外观页没有重复的底部关闭，使用右上角关闭
    const close = document.body.querySelector('.n-card-header__close') as HTMLElement | null
    expect(close).not.toBeNull()
    close!.click()
    await nextTick()
    expect(store.appearancePreview).toBeNull()
    expect(document.documentElement.dataset.palette).toBe('graphite')
  })

  it('外观页只保留正文内取消/应用，底栏关闭在其他分区可用', async () => {
    await mountModal()
    expect(byTestId('btn-cancel-appearance')).toBeTruthy()
    expect(byTestId('btn-apply-appearance')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="settings-footer"]')).toBeNull()
    byTestId('settings-tab-general').click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="settings-footer"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="btn-cancel-appearance"]')).toBeNull()
  })

  it('切换分区遇到未应用预览时先询问，取消则留在本页', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-harbor').click()
    await nextTick()
    byTestId('settings-tab-general').click()
    await nextTick()
    expect(document.body.querySelector('.n-dialog')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="general-pane"]')).toBeNull()
    const stay = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(b => b.textContent?.includes('留在本页')) as HTMLElement
    expect(stay).toBeTruthy()
    stay.click()
    await nextTick()
    expect(byTestId('appearance-pane')).toBeTruthy()
    expect(store.appearancePreview).not.toBeNull()
  })

  it('切换分区确认放弃预览后切页并恢复原外观', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-harbor').click()
    await nextTick()
    byTestId('settings-tab-general').click()
    await nextTick()
    const discard = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(b => b.textContent?.includes('放弃预览并切换')) as HTMLElement
    expect(discard).toBeTruthy()
    discard.click()
    await nextTick()
    expect(byTestId('general-pane')).toBeTruthy()
    expect(store.appearancePreview).toBeNull()
    expect(document.documentElement.dataset.palette).toBe('graphite')
  })

  it('pressing Esc discards preview and closes the modal', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-iris').click()
    await nextTick()
    expect(document.documentElement.dataset.palette).toBe('iris')
    const modal = document.body.querySelector('.n-modal') as HTMLElement
    expect(modal).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
    modal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
    await nextTick()
    await nextTick()
    expect(store.appearancePreview).toBeNull()
    expect(document.documentElement.dataset.palette).toBe('graphite')
  })

  it('applying saves settings and updates the startup cache', async () => {
    const store = await mountModal()
    store.applyAppearance()
    byTestId('theme-card-harbor').click()
    byTestId('appearance-mode-dark').click()
    await nextTick()
    byTestId('btn-apply-appearance').click()
    await flushPromises()
    await nextTick()
    expect(setSettingsMock).toHaveBeenCalledTimes(1)
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ palette: 'harbor', theme: 'dark' }))
    expect(store.settings.palette).toBe('harbor')
    expect(store.settings.theme).toBe('dark')
    expect(store.appearancePreview).toBeNull()
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe('dark')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('harbor')
    expect(byTestId('appearance-msg').textContent).toContain('外观已应用')
    expect(byTestId('theme-card-harbor').getAttribute('aria-checked')).toBe('true')
    expect((byTestId('btn-apply-appearance') as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a failure message and allows retrying when saving settings fails', async () => {
    const store = await mountModal()
    store.applyAppearance()
    setSettingsMock.mockRejectedValueOnce(new Error('disk full'))
    byTestId('theme-card-iris').click()
    await nextTick()
    byTestId('btn-apply-appearance').click()
    await flushPromises()
    await nextTick()
    expect(byTestId('appearance-msg').textContent).toContain('保存失败：disk full')
    expect(byTestId('appearance-msg').textContent).toContain('重试')
    expect(store.settings.palette).toBe('graphite')
    expect(store.appearancePreview?.palette).toBe('iris')
    expect(document.documentElement.dataset.palette).toBe('iris')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBeNull()
    expect((byTestId('btn-apply-appearance') as HTMLButtonElement).disabled).toBe(false)

    byTestId('btn-apply-appearance').click()
    await flushPromises()
    await nextTick()
    expect(setSettingsMock).toHaveBeenCalledTimes(2)
    expect(store.settings.palette).toBe('iris')
    expect(localStorage.getItem(PALETTE_CACHE_KEY)).toBe('iris')
    expect(byTestId('appearance-msg').textContent).toContain('外观已应用')
  })

  it('restoring default appearance only previews/resets appearance, never collections', async () => {
    const store = await mountModal()
    store.data = seedData(['keep-a', 'keep-b'])
    await store.updateSettings({ palette: 'iris', theme: 'dark' })
    byTestId('theme-card-paper').click()
    await nextTick()
    byTestId('btn-reset-appearance').click()
    await nextTick()
    expect(store.appearanceSettings.theme).toBe('dark')
    const confirm = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复默认') as HTMLElement
    expect(confirm).toBeTruthy()
    confirm.click()
    await nextTick()
    expect(store.appearanceSettings.theme).toBe('system')
    expect(store.appearanceSettings.palette).toBe('graphite')
    expect(document.documentElement.dataset.palette).toBe('graphite')
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    byTestId('btn-apply-appearance').click()
    await flushPromises()
    await nextTick()
    expect(store.settings.theme).toBe('system')
    expect(store.settings.palette).toBe('graphite')
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])
  })

  it('unmounting with an active preview clears it and releases the system listener', async () => {
    const listeners = new Set<() => void>()
    const media = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn((_t: string, fn: () => void) => listeners.add(fn)),
      removeEventListener: vi.fn((_t: string, fn: () => void) => listeners.delete(fn)),
    }
    const original = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue(media) as unknown as typeof window.matchMedia
    try {
      const store = await mountModal()
      await flushPromises()
      store.applyAppearance()
      expect(media.addEventListener).toHaveBeenCalledTimes(1)
      byTestId('theme-card-harbor').click()
      await nextTick()
      expect(document.documentElement.dataset.palette).toBe('harbor')
      mounted[0].unmount()
      mounted.length = 0
      await nextTick()
      expect(store.appearancePreview).toBeNull()
      expect(document.documentElement.dataset.palette).toBe('graphite')
      expect(media.removeEventListener).toHaveBeenCalledTimes(1)
      expect(listeners.size).toBe(0)
      expect(store.systemThemeRefs).toBe(0)
    } finally {
      window.matchMedia = original
    }
  })

  it('renders display zoom as n-slider with an 80–200 range and persists changes', async () => {
    const appStore = await mountModal()
    await openTab('settings-tab-display')
    const wrapper = mounted[mounted.length - 1]
    const sliders = wrapper.findAllComponents(NSlider)
    expect(sliders.length).toBeGreaterThan(0)
    const zoomSlider = sliders.find(s => s.props('min') === 80 && s.props('max') === 200)
    expect(zoomSlider).toBeTruthy()
    expect(zoomSlider!.props('step')).toBe(10)
    zoomSlider!.vm.$emit('update:value', 200)
    await nextTick()
    expect(appStore.settings.zoom).toBe(100)
    expect(setSettingsMock).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('200%')
    zoomSlider!.vm.$emit('dragend')
    await nextTick()
    expect(appStore.settings.zoom).toBe(200)
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ zoom: 200 }))
    zoomSlider!.vm.$emit('update:value', 80)
    await nextTick()
    expect(appStore.settings.zoom).toBe(200)
    zoomSlider!.vm.$emit('dragend')
    await nextTick()
    expect(appStore.settings.zoom).toBe(80)
    expect(document.body.textContent).toContain('80%')
  })

  it('restores each settings section default after confirmation without deleting data', async () => {
    const store = await mountModal()
    store.data = seedData(['keep-a', 'keep-b'])
    await store.updateSettings({
      zoom: 160, autoCheck: true, checkInterval: 30, checkScope: 'tag', retryCount: 4, concurrency: 6,
      checkHistoryLimit: 12, backupLimit: 30, recordVisits: false, autoCheckUpdate: false, restoreLastView: false,
      closeAction: 'ask', startHidden: true, trayEnabled: true,
      showSiteIcons: false, simplifyUrl: false, showStarColumn: false, starFirst: false,
      showCategoryCounts: false, hideZeroCounts: false,
      autoTitle: false, clipboardPrompt: false, inheritCategory: false, duplicateWarning: false,
      recentSearch: false, singleDeleteUndo: false, batchConfirm: false,
      quickAddEnabled: true, quickAddShortcut: 'Ctrl+Alt+Q',
    })
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '300')
    tableLayout.hidden = ['note']
    tableLayout.widths = { name: 220 }
    tableLayout.height = 56
    store.sortKey = 'name'
    store.sortDir = 'desc'

    const confirmReset = async () => {
      await nextTick()
      await nextTick()
      const buttons = Array.from(document.body.querySelectorAll('.n-dialog button'))
        .filter(el => el.textContent?.trim() === '恢复默认')
      ;(buttons[buttons.length - 1] as HTMLElement).click()
      await nextTick()
    }

    await openTab('settings-tab-general')
    byTestId('btn-reset-general').click()
    await confirmReset()
    expect(store.settings).toMatchObject({ autoCheckUpdate: true, restoreLastView: true, closeAction: 'exit', startHidden: false, trayEnabled: false })
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-display')
    byTestId('btn-reset-display').click()
    await confirmReset()
    expect(store.settings.zoom).toBe(100)
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-list')
    byTestId('btn-reset-list').click()
    await confirmReset()
    expect(store.settings).toMatchObject({
      showSiteIcons: true, simplifyUrl: true, showStarColumn: true, starFirst: true,
      showCategoryCounts: true, hideZeroCounts: true,
    })
    expect(tableLayout).toMatchObject({ hidden: [], widths: {}, height: 40 })
    // 列表分区恢复默认不改排序与侧栏宽度（各有独立动作）
    expect(store.sortKey).toBe('name')
    expect(store.sortDir).toBe('desc')
    expect(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('300')
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-favorites')
    byTestId('btn-reset-favorites').click()
    await confirmReset()
    expect(store.settings).toMatchObject({
      autoTitle: true, autoFetchFavicon: true, clipboardPrompt: true, inheritCategory: true,
      duplicateWarning: true, recordVisits: true, recentSearch: true, singleDeleteUndo: true, batchConfirm: true,
    })
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-check')
    byTestId('btn-reset-check').click()
    await confirmReset()
    expect(store.settings).toMatchObject({
      autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
      staleOnly: false, checkHistoryLimit: 5,
    })
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-storage')
    byTestId('btn-reset-storage').click()
    await confirmReset()
    expect(store.settings).toMatchObject({ backupLimit: 30, backupFrequency: 'daily' })
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])

    await openTab('settings-tab-shortcuts')
    byTestId('btn-reset-shortcuts').click()
    await confirmReset()
    expect(store.settings).toMatchObject({ quickAddEnabled: false, quickAddShortcut: 'Ctrl+Alt+N' })
    expect(store.data.sites.map(s => s.id)).toEqual(['keep-a', 'keep-b'])
  })

  it('renders the settings framework with a left nav and independent content area', async () => {
    await mountModal()
    expect(document.body.querySelector('.settings-shell')).not.toBeNull()
    expect(document.body.querySelectorAll('.settings-nav .settings-nav-btn')).toHaveLength(10)
    expect(byTestId('settings-tab-general').textContent).toContain('常规')
    expect(byTestId('settings-tab-theme').textContent).toContain('外观与主题')
    expect(byTestId('settings-tab-display').textContent).toContain('显示')
    expect(byTestId('settings-tab-list').textContent).toContain('列表与显示')
    expect(byTestId('settings-tab-favorites').textContent).toContain('收藏与行为')
    expect(byTestId('settings-tab-shortcuts').textContent).toContain('快捷键')
    await byTestId('settings-tab-display').click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="settings-content"] .settings-pane')).not.toBeNull()
    // 导航只保留图标 + 单行名称，说明移到右侧标题下
    expect(document.body.querySelector('.settings-nav-desc')).toBeNull()
    expect(document.body.querySelector('.settings-pane-title')?.textContent).toContain('显示')
    expect(document.body.querySelector('.settings-pane-desc')?.textContent).toContain('界面缩放')
  })

  it('renders general window and update preferences and persists toggles', async () => {
    const store = await mountModal()
    await openTab('settings-tab-general')
    expect(store.settings.autoCheckUpdate).toBe(true)
    expect(store.settings.restoreLastView).toBe(true)
    const restoreLabel = document.body.querySelector('#restore-last-view-label') as HTMLElement
    expect(restoreLabel).not.toBeNull()
    restoreLabel.click()
    await nextTick()
    expect(store.settings.restoreLastView).toBe(false)
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ restoreLastView: false }))
    const updateLabel = document.body.querySelector('#auto-update-label') as HTMLElement
    updateLabel.click()
    await nextTick()
    expect(store.settings.autoCheckUpdate).toBe(false)
    const wrapper = mounted[mounted.length - 1]
    const closeSelect = wrapper.findAllComponents(NSelect).find(s => s.attributes('data-testid') === 'settings-close-action')
    expect(closeSelect).toBeTruthy()
    closeSelect!.vm.$emit('update:value', 'ask')
    await nextTick()
    expect(store.settings.closeAction).toBe('ask')
    byTestId('settings-autostart').click()
    await nextTick()
    expect(setAutostartMock).toHaveBeenCalledWith(true)
    byTestId('settings-tray-enabled').click()
    await nextTick()
    await flushPromises()
    expect(store.settings.trayEnabled).toBe(true)
    expect(refreshTrayMenuMock).toHaveBeenCalled()
  })

  it('opens directly on the requested section', async () => {
    const store = useAppStore()
    store.location = { dir: 'C:/data', isFallback: false, mode: 'standard', status: 'ok', message: '', ambiguous: false, candidates: [] }
    const wrapper = mount({
      setup: () => () => h(NDialogProvider, null, { default: () => h(SettingsModal, { initialSection: 'list' }) }),
    })
    mounted.push(wrapper)
    await nextTick()
    await nextTick()
    expect(byTestId('list-pane')).not.toBeNull()
    expect(byTestId('settings-density')).not.toBeNull()
    expect(byTestId('settings-col-note')).not.toBeNull()
  })

  it('renders list preferences and resets table layout, sidebar and sort separately', async () => {
    const store = await mountModal()
    await openTab('settings-tab-list')
    for (const id of ['settings-show-icons', 'settings-simplify-url', 'settings-show-star', 'settings-star-first', 'settings-category-counts', 'settings-hide-zero']) {
      expect(byTestId(id)).not.toBeNull()
    }
    // 行高与列显隐在设置页与表头快捷菜单共享同一 tableLayout
    expect(byTestId('settings-density')).not.toBeNull()
    expect(byTestId('settings-col-note')).not.toBeNull()
    expect(byTestId('settings-col-name')).not.toBeNull()
    byTestId('settings-show-icons').click()
    await nextTick()
    expect(store.settings.showSiteIcons).toBe(false)

    tableLayout.hidden = ['note']
    tableLayout.widths = { name: 220 }
    tableLayout.height = 56
    store.sortKey = 'name'
    store.sortDir = 'desc'
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '300')

    // 恢复表格布局只影响行高/列宽/列显隐
    byTestId('btn-reset-layout').click()
    await nextTick()
    expect(tableLayout).toMatchObject({ hidden: [], widths: {}, height: 40 })
    expect(store.sortKey).toBe('name')
    expect(store.sortDir).toBe('desc')
    expect(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('300')

    // 恢复排序不影响表格布局
    tableLayout.hidden = ['note']
    byTestId('btn-reset-sort').click()
    await nextTick()
    expect(store.sortKey).toBeNull()
    expect(store.sortDir).toBe('asc')
    expect(tableLayout.hidden).toEqual(['note'])

    // 恢复侧栏宽度不影响其他设置
    byTestId('btn-reset-sidebar').click()
    await nextTick()
    expect(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('190')
  })

  it('renders favorite behavior switches and clears local search history', async () => {
    const store = await mountModal()
    await openTab('settings-tab-favorites')
    for (const id of ['settings-auto-title', 'settings-auto-icon', 'settings-clipboard-prompt', 'settings-inherit-category', 'settings-duplicate-warning', 'settings-record-visits', 'settings-recent-search', 'settings-single-delete-undo', 'settings-batch-confirm']) {
      expect(byTestId(id)).not.toBeNull()
    }
    expect(store.settings.autoTitle).toBe(true)
    byTestId('settings-auto-title').click()
    await nextTick()
    expect(store.settings.autoTitle).toBe(false)
    localStorage.setItem('collector-search-history', JSON.stringify(['old']))
    byTestId('settings-recent-search').click()
    await nextTick()
    expect(store.settings.recentSearch).toBe(false)
    const clear = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '清除最近搜索') as HTMLElement
    clear.click()
    await nextTick()
    expect(localStorage.getItem('collector-search-history')).toBeNull()
  })

  it('renders check advanced settings and manages the ignored list', async () => {
    const store = await mountModal()
    store.data.sites = [
      { id: 'i1', name: '忽略站点', url: 'https://ignored.dev', categoryId: null, tags: [], status: 'ok', note: '', checkIgnored: true },
    ] as unknown as Site[]
    await openTab('settings-tab-check')
    expect(byTestId('check-advanced')).not.toBeNull()
    expect(document.body.textContent).toContain('判定规则')
    expect(document.body.textContent).toContain('历史上限')
    expect(byTestId('ignored-list').textContent).toContain('忽略站点')
    const unignore = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '取消忽略') as HTMLElement
    unignore.click()
    await nextTick()
    expect(store.data.sites[0].checkIgnored).toBe(false)
  })

  it('shows read-only shortcuts and validates the global quick-add shortcut', async () => {
    const store = await mountModal()
    await openTab('settings-tab-shortcuts')
    expect(byTestId('shortcuts-pane').textContent).toContain('Ctrl+Shift+N')
    expect(byTestId('shortcuts-pane').textContent).toContain('Ctrl+Enter')
    const input = byTestId('settings-quick-add-shortcut').querySelector('input') as HTMLInputElement
    input.value = 'Ctrl+N'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('blur'))
    await nextTick()
    expect(byTestId('quick-add-error').textContent).toContain('单个添加')
    expect(store.settings.quickAddShortcut).toBe('Ctrl+Alt+N')
    input.value = 'Ctrl+Alt+Q'
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('blur'))
    await nextTick()
    await flushPromises()
    expect(store.settings.quickAddShortcut).toBe('Ctrl+Alt+Q')
    expect(setGlobalShortcutMock).toHaveBeenCalledWith(false, 'Ctrl+Alt+Q')
    byTestId('settings-quick-add-enabled').click()
    await nextTick()
    await flushPromises()
    expect(store.settings.quickAddEnabled).toBe(true)
    expect(setGlobalShortcutMock).toHaveBeenCalledWith(true, 'Ctrl+Alt+Q')
  })

  it('renders display zoom as n-slider with the current value', async () => {
    await mountModal()
    await openTab('settings-tab-display')
    expect(document.body.querySelector('.n-slider')).not.toBeNull()
    expect(document.body.textContent).toContain('100%')
  })

  it('renders the data file path as a naive input, not a native readonly input', async () => {
    await mountModal()
    await openTab('settings-tab-storage')
    expect(document.body.querySelector('.n-input')).not.toBeNull()
    const readonly = document.body.querySelector('input[readonly]')
    expect(readonly).not.toBeNull()
    expect(readonly!.closest('.n-input')).not.toBeNull()
    expect((readonly as HTMLInputElement).value).toBe('C:/data/data.json')
    expect(document.body.querySelector('.palette-swatch')).toBeNull()
    // 设计 §4.2：路径输入框与“打开数据目录”同一行
    const pathRow = document.body.querySelector('.path-row')
    expect(pathRow).not.toBeNull()
    expect(pathRow!.querySelector('.n-input')).not.toBeNull()
    expect(pathRow!.querySelector('button')?.textContent?.trim()).toBe('打开')
  })

  it('renders about controls as naive-ui and uses the LICENSE copyright', async () => {
    await mountModal()
    await openTab('settings-tab-about')
    expect(document.body.querySelector('.n-button')).not.toBeNull()
    expect(document.body.querySelector('.n-switch')).toBeNull()
    expect(document.body.textContent).toContain('MIT License')
    expect(document.body.textContent).toContain('Copyright (c) 2026 fan-root')
    expect(document.body.textContent).not.toContain('作者 bjb')
  })

  it('shows the app summary, project links, license and dynamic version in the about section', async () => {
    await mountAndOpenAbout()
    expect(document.body.textContent).toContain('本地优先的网站收藏与可用性检测桌面应用')
    expect(document.body.textContent).toContain('问题反馈')
    expect(document.body.textContent).toContain('发布页')
    expect(document.body.textContent).toContain('MIT License · Copyright (c) 2026 fan-root')
    expect(document.body.textContent).not.toContain('作者 bjb')
    expect(getVersionMock).toHaveBeenCalled()
    expect(document.body.textContent).toContain('v0.2.1')
  })

  it('lays out the about section as app info, update, changelog and diagnostics', async () => {
    await mountAndOpenAbout()
    const titles = Array.from(document.body.querySelectorAll('.settings-pane .group-title'))
      .map(el => el.textContent?.trim())
    expect(titles).toEqual(['应用信息', '更新', '更新日志'])
    expect(document.body.querySelector('.app-icon')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="diagnostics"]')).not.toBeNull()
    expect(document.body.textContent).toContain('User Agent')
  })

  it('opens the feedback and release pages from the about links', async () => {
    await mountAndOpenAbout()
    const buttons = Array.from(document.body.querySelectorAll('button'))
    ;(buttons.find(el => el.textContent?.trim() === '问题反馈') as HTMLElement).click()
    ;(buttons.find(el => el.textContent?.trim() === '发布页') as HTMLElement).click()
    await nextTick()
    expect(openLinkMock).toHaveBeenCalledWith('https://github.com/liangcheng147/website-collector/issues')
    expect(openLinkMock).toHaveBeenCalledWith('https://github.com/liangcheng147/website-collector/releases')
  })

  function stubClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
  }

  afterEach(() => {
    delete (window.navigator as unknown as Record<string, unknown>).clipboard
  })

  it('copies the app identity, version and user agent as diagnostic info', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard(writeText)
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '复制诊断信息') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(writeText).toHaveBeenCalledTimes(1)
    const text = writeText.mock.calls[0][0] as string
    expect(text).toContain('SiteCollector')
    expect(text).toContain('v0.2.1')
    expect(text).toContain(navigator.userAgent)
    expect(document.body.textContent).toContain('已复制诊断信息')
  })

  it('shows a fallback hint when copying diagnostics fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    stubClipboard(writeText)
    await mountAndOpenAbout()
    ;(Array.from(document.body.querySelectorAll('button'))
      .find(el => el.textContent?.trim() === '复制诊断信息') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(document.body.textContent).toContain('复制失败，请手动复制')
    expect(document.body.textContent).not.toContain('已复制诊断信息')
  })

  it('does not depend on the legacy .modal-content layout', async () => {
    await mountModal()
    expect(document.body.querySelector('[data-testid="modal-settings"] .modal-content')).toBeNull()
  })

  it('selecting a theme card only previews until applied', async () => {
    const store = await mountModal()
    byTestId('theme-card-iris').click()
    await nextTick()
    expect(store.settings.palette).toBe('graphite')
    expect(store.appearanceSettings.palette).toBe('iris')
    expect(setSettingsMock).not.toHaveBeenCalled()
    byTestId('btn-apply-appearance').click()
    await flushPromises()
    expect(store.settings.palette).toBe('iris')
    expect(setSettingsMock).toHaveBeenCalledWith(expect.objectContaining({ palette: 'iris' }))
  })

  it('renders an auto-fetch favicon switch defaulting to on in the display section', async () => {
    const store = await mountModal()
    await openTab('settings-tab-display')
    expect(store.settings.autoFetchFavicon).toBe(true)
    const label = document.body.querySelector('#auto-favicon-label') as HTMLElement
    expect(label).not.toBeNull()
    expect(label.textContent).toContain('自动抓取图标')
    label.click()
    await nextTick()
    expect(store.settings.autoFetchFavicon).toBe(false)
  })

  it('renders the check policy section with defaults and naive controls', async () => {
    await mountModal()
    await openTab('settings-tab-check')
    const text = document.body.textContent || ''
    for (const label of ['自动检查', '检查频率', '默认范围', '重试次数', '并发上限']) {
      expect(text).toContain(label)
    }
    // 频率/重试/并发用 slider（非当前页签的控件可能仍在 DOM，故用下限断言），范围用 select，自动检查用 switch
    expect(document.body.querySelectorAll('.n-slider').length).toBeGreaterThanOrEqual(3)
    expect(document.body.querySelectorAll('.n-select').length).toBeGreaterThanOrEqual(1)
    expect(document.body.querySelector('.n-switch')).not.toBeNull()
    expect(text).toContain('0 分钟')
    expect(text).toContain('1 次')
    expect(text).toContain('3 路')
  })

  it('toggling auto check persists through updateSettings', async () => {
    const store = await mountModal()
    await openTab('settings-tab-check')
    const autoCheckLabel = document.body.querySelector('#auto-check-label') as HTMLElement
    expect(autoCheckLabel).not.toBeNull()
    autoCheckLabel.click()
    await nextTick()
    expect(store.settings.autoCheck).toBe(true)
    expect(store.settings.checkInterval).toBe(10080)
    expect(setSettingsMock).toHaveBeenCalledWith(
      expect.objectContaining({ autoCheck: true, checkInterval: 10080, checkScope: 'all', retryCount: 1, concurrency: 3 }),
    )
  })

  it('renders the backup group with retention hint and empty state', async () => {
    await mountModal()
    await openTab('settings-tab-storage')
    const text = document.body.textContent || ''
    expect(text).toContain('本地备份')
    expect(text).toContain('最近 30 份')
    expect(text).toContain('备份频率')
    expect(document.body.querySelector('[data-testid="backup-frequency"]')).not.toBeNull()
    expect(text).toContain('暂无备份')
    expect(listBackupsMock).toHaveBeenCalled()
    expect(document.body.querySelector('[data-testid="data-dir-mode"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="data-dir-pick"]')).not.toBeNull()
    expect(text).toContain('标准目录')
    expect(text).toContain('便携目录')
  })

  it('shows active mode, usage and the independent backup directory', async () => {
    await mountModal()
    await openTab('settings-tab-storage')
    const text = document.body.textContent || ''
    expect(text).toContain('当前模式：标准目录')
    expect(text).toContain('合计')
    expect(text).toContain('D:/cloud-backups')
    expect(text).toContain('自定义，独立于活动数据目录')
    expect(document.body.querySelector('[data-testid="data-dir-copy"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="data-dir-default"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="backup-dir-pick"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="backup-dir-default"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="migration-export"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="export-icons"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="export-backups"]')).not.toBeNull()
    expect(getDataUsageMock).toHaveBeenCalled()
  })

  it('lists backups with file name and size', async () => {
    listBackupsMock.mockResolvedValue([
      backupInfo('backup-20260102-030405.json', 2048),
      backupInfo('backup-20260101-000000.json', 512),
    ])
    await mountModal()
    await openTab('settings-tab-storage')
    const text = document.body.textContent || ''
    expect(text).toContain('backup-20260102-030405.json')
    expect(text).toContain('backup-20260101-000000.json')
    expect(text).toContain('2 KB')
    expect(text).toContain('512 B')
    expect(text).toContain('自动')
    expect(document.body.querySelectorAll('[data-testid="backup-lock"]')).toHaveLength(2)
    expect(document.body.querySelectorAll('[data-testid="backup-delete"]')).toHaveLength(2)
    expect(document.body.querySelectorAll('[data-testid="backup-row"]')).toHaveLength(2)
  })

  it('does not restore until the warning dialog is confirmed', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    const restoreBtn = document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement
    restoreBtn.click()
    await nextTick()
    expect(restoreBackupMock).not.toHaveBeenCalled()
    const negative = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.includes('取消')) as HTMLElement
    negative.click()
    await nextTick()
    expect(restoreBackupMock).not.toHaveBeenCalled()
    expect(store.data.sites.map(s => s.id)).toEqual(['a'])
  })

  it('replaces store data and refreshes the list after a successful restore', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    restoreBackupMock.mockResolvedValue({data: seedData(['restored']), stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    ;(document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement).click()
    await nextTick()
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复') as HTMLElement
    positive.click()
    await flushPromises()
    expect(restoreBackupMock).toHaveBeenCalledWith(target.path, expect.anything())
    expect(store.data.sites.map(s => s.id)).toEqual(['restored'])
    expect(document.body.textContent).toContain('已恢复备份：backup-20260101-000000.json')
    expect(listBackupsMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps current data and shows an error when restore fails', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    restoreBackupMock.mockRejectedValue(new Error('boom'))
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    ;(document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement).click()
    await nextTick()
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复') as HTMLElement
    positive.click()
    await flushPromises()
    expect(store.data.sites.map(s => s.id)).toEqual(['a'])
    expect(document.body.textContent).toContain('恢复失败')
  })

  it('creates a manual backup and reloads the list', async () => {
    await mountModal()
    await openTab('settings-tab-storage')
    ;(document.body.querySelector('[data-testid="btn-create-backup"]') as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(createBackupMock).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('已创建备份')
    expect(listBackupsMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('restores the newest backup from the dedicated latest entry after confirmation', async () => {
    const newest = backupInfo('backup-20260102-030405.json', 2048)
    const older = backupInfo('backup-20260101-000000.json', 512)
    listBackupsMock.mockResolvedValue([newest, older])
    restoreBackupMock.mockResolvedValue({data: seedData(['restored']), stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    ;(document.body.querySelector('[data-testid="btn-restore-latest-backup"]') as HTMLElement).click()
    await nextTick()
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复') as HTMLElement
    positive.click()
    await flushPromises()
    expect(restoreBackupMock).toHaveBeenCalledWith(newest.path, expect.anything())
    expect(store.data.sites.map(s => s.id)).toEqual(['restored'])
  })

  it('ignores repeated restore clicks while a confirm dialog is open', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    restoreBackupMock.mockResolvedValue({data: seedData(['restored']), stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    const restoreBtn = document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement
    restoreBtn.click()
    restoreBtn.click()
    await nextTick()
    const positives = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .filter(el => el.textContent?.trim() === '恢复')
    expect(positives).toHaveLength(1)
    ;(positives[0] as HTMLElement).click()
    await nextTick()
    await nextTick()
    expect(restoreBackupMock).toHaveBeenCalledTimes(1)
  })

  it('re-arms the restore entry after cancelling the confirmation', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    const store = useAppStore()
    store.data = seedData(['a'])
    await mountModal()
    await openTab('settings-tab-storage')
    const restoreBtn = document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement
    restoreBtn.click()
    await nextTick()
    expect(restoreBtn.className).toContain('n-button--disabled')
    const negative = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.includes('取消')) as HTMLElement
    negative.click()
    await nextTick()
    expect(restoreBtn.className).not.toContain('n-button--disabled')
    expect(restoreBackupMock).not.toHaveBeenCalled()
  })

  it('预览后收藏被其他窗口修改时拒绝恢复', async () => {
    const target = backupInfo('backup-20260101-000000.json')
    listBackupsMock.mockResolvedValue([target])
    const store = useAppStore()
    store.data = seedData(['a'])
    store.libraryStamp = { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
    await mountModal()
    await openTab('settings-tab-storage')
    ;(document.body.querySelector('[aria-label="恢复备份 backup-20260101-000000.json"]') as HTMLElement).click()
    await nextTick()
    store.libraryStamp = { path: 'other/websites.json', mtimeMs: 5, size: 5 }
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复') as HTMLElement
    positive.click()
    await flushPromises()
    expect(restoreBackupMock).not.toHaveBeenCalled()
    expect(store.data.sites.map(s => s.id)).toEqual(['a'])
    expect(document.body.textContent).toContain('收藏已变化')
  })
})
