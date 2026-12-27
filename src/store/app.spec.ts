// @vitest-environment happy-dom
import { setActivePinia, createPinia } from 'pinia'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore, UNCATEGORIZED_ID, resolveScopeIds } from './app'
import { useRiskConfirm } from '../composables/useRiskConfirm'
vi.mock('../api', () => ({
  openLink: vi.fn().mockResolvedValue(undefined),
  saveData: vi.fn().mockResolvedValue({ ok: true }),
  loadData: vi.fn().mockResolvedValue(undefined),
  createBackup: vi.fn().mockResolvedValue({ path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1 }),
  checkConnectivity: vi.fn().mockResolvedValue(true),
  checkSite: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  checkSiteOnce: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  verifySiteWebview: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  getDataLocation: vi.fn().mockResolvedValue({ dir: 'C:\\data', isFallback: false }),
  getSettings: vi.fn().mockResolvedValue({ theme: 'system', zoom: 100, sidebarCollapsed: [], collapsedCategories: [] }),
  setSettings: vi.fn().mockResolvedValue(undefined),
}))
import * as api from '../api'
import { getPalette } from '../theme/palettes'
import type { AppData, CheckResult, Settings, Site } from '../types'

function makeSite(id: string, status: Site['status'], tags: string[]): Site {
  return { id, name: 'Site' + id, url: 'https://' + id + '.dev', categoryId: 'c1', tags, status, lastCheck: null, note: '' }
}

const makeData = (): AppData => ({
  version: 1,
  categories: [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }],
  sites: [
    makeSite('a', 'ok', ['框架']),
    makeSite('b', 'dead', ['框架']),
    makeSite('c', 'unknown', ['工具']),
  ],
  recycleBin: [],
  tags: ['框架', '工具'],
})

let baseData: AppData = makeData()

describe('app store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    baseData = makeData()
    vi.clearAllMocks()
  })

  it('tracks only successful opens and respects privacy and clearing', async () => {
    const s = useAppStore()
    s.data = baseData
    const site = s.data.sites[1]
    s.toggleStar(site)
    expect(s.filteredSites[0].id).toBe('b')
    await s.openSites([site])
    s.settings.recordVisits = false
    await s.openSites([site])
    expect(site.visits).toBe(1)
    s.view = { kind:'recent' }
    expect(s.filteredSites).toHaveLength(1)
    s.clearHistory()
    expect(s.filteredSites).toHaveLength(0)
  })

  it('never saves the initial empty state after a read failure', async () => {
    const s = useAppStore()
    vi.mocked(api.loadData).mockRejectedValueOnce(new Error('JSON'))
    await s.init()
    expect(s.loadError).toContain('JSON')
    await s.persist()
    expect(api.saveData).not.toHaveBeenCalled()
  })

  it('serializes pending writes and saves the latest revision', async () => {
    const s = useAppStore()
    s.data = baseData
    let finish!: () => void
    const first = new Promise<{ ok: boolean }>(resolve => { finish = () => resolve({ ok: true }) })
    vi.mocked(api.saveData).mockImplementationOnce(() => first)
    const pending = s.persist()
    await Promise.resolve()
    s.updateSite('a', { note: 'first edit' })
    s.updateSite('a', { note: 'second edit' })
    expect(api.saveData).toHaveBeenCalledTimes(1)
    finish()
    await pending
    expect(api.saveData).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.saveData).mock.calls[1][0].sites[0].note).toBe('second edit')
    expect(s.saving).toBe(false)
  })

  it('keeps a failed write visible until retry', async () => {
    const s = useAppStore()
    vi.mocked(api.saveData).mockRejectedValueOnce(new Error('disk'))
    await s.persist()
    expect(s.saveError).toContain('disk')
    await s.persist()
    expect(s.saveError).toBe('')
  })

  it('does not apply results to a changed URL', async () => {
    const s = useAppStore()
    s.data = baseData
    const run = s.checkSiteWithVerify(s.data.sites[1])
    s.updateSite('b', {url:'https://changed.dev'})
    await run
    expect(s.data.sites[1]).toMatchObject({status:'unknown',lastCheck:null})
  })

  it('undoes moves and deletes without losing notes on restore conflicts', () => {
    const s = useAppStore()
    s.data = baseData
    s.moveSites(['a'],null)
    s.undoLast()
    expect(s.data.sites[0].categoryId).toBe('c1')
    s.deleteSites(['a'])
    s.undoLast()
    expect(s.data.sites).toHaveLength(3)
    s.data.recycleBin.push({site:{...s.data.sites[0],id:'old',note:'unique'},deletedAt:''})
    expect(s.restoreSites(['old'])).toEqual(['old'])
    s.restoreSites(['old'],'merge')
    expect(s.data.sites[0].note).toBe('unique')
  })

  it('undoes tag and star changes while keeping later edits', () => {
    const s = useAppStore()
    s.data = baseData
    s.addTagsToSites(['a'], ['x'])
    s.data.sites[0].note = 'later'
    s.undoLast()
    expect(s.data.sites[0].tags).not.toContain('x')
    expect(s.data.sites[0].note).toBe('later')
    s.toggleStar(s.data.sites[0])
    expect(s.data.sites[0].starred).toBe(true)
    s.undoLast()
    expect(!!s.data.sites[0].starred).toBe(false)
  })

  it('rejects undo after the library was replaced', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a'])
    s.data = makeData()
    s.undoLast()
    expect(s.data.sites).toHaveLength(3)
    expect(s.flashMsg).toContain('已切换数据')
  })

  it('all view returns all sites', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'all' }
    expect(s.filteredSites).toHaveLength(3)
  })

  it('flash sets message and auto-clears', () => {
    vi.useFakeTimers()
    const s = useAppStore()
    s.flash('已导出 md')
    expect(s.flashMsg).toBe('已导出 md')
    vi.advanceTimersByTime(2600)
    expect(s.flashMsg).toBe('')
    vi.useRealTimers()
  })

  it('dead view returns only dead', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'dead' }
    expect(s.filteredSites.map(x => x.id)).toEqual(['b'])
    expect(s.deadCount).toBe(1)
  })

  it('category view includes descendants', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'category', id: 'c1' }
    // c1 下无直属站点，但包含子分类 c2（也无站点），这里调整数据让 c2 下有站点
    s.data.sites[0].categoryId = 'c2'
    expect(s.filteredSites).toHaveLength(3)
  })

  it('filtered count differs from total when filtering by category', () => {
    const s = useAppStore()
    s.data = makeData()
    s.data.sites[1].categoryId = 'c2' // b 挂到 c1 的子分类 c2
    s.data.sites[2].categoryId = null // c 移出 c1 子树
    s.view = { kind: 'category', id: 'c1' }
    // c1 子树包含 a（直属）和 b（经子分类 c2），c 已移出
    expect(s.filteredSites.length).to.be.lessThan(s.data.sites.length)
    expect(s.filteredSites.length).to.be.greaterThan(0)
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
  })

  it('uncategorized view returns only sites without a category', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].categoryId = null
    s.view = { kind: 'category', id: UNCATEGORIZED_ID }
    expect(s.filteredSites.map(x => x.id)).toEqual(['a'])
    s.data.sites[1].categoryId = null
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
  })

  it('uncategorizedCount counts sites without a category', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[1].categoryId = null
    s.data.sites[2].categoryId = null
    expect(s.uncategorizedCount).toBe(2)
  })

  it('快捷标签单选：点击切换，再点唯一选中项清除', () => {
    const s = useAppStore()
    s.data = baseData
    s.quickTag('框架')
    expect(s.filters.tags).toEqual(['框架'])
    expect(s.selectedTag).toBe('框架')
    expect(s.filteredSites.map(x => x.id)).toEqual(['a', 'b'])
    s.quickTag('工具')
    expect(s.filters.tags).toEqual(['工具'])
    expect(s.filteredSites.map(x => x.id)).toEqual(['c'])
    s.quickTag('工具')
    expect(s.filters.tags).toEqual([])
    expect(s.selectedTag).toBeNull()
    expect(s.filteredSites).toHaveLength(3)
  })

  it('search filters by name/url/tag', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'all' }
    s.search = '框架'
    expect(s.filteredSites).toHaveLength(2)
    s.search = '.dev'
    expect(s.filteredSites).toHaveLength(3)
  })

  it('addSite persists and dedups tags', async () => {
    const s = useAppStore()
    s.data = baseData
    s.addSite({ name: 'Vite', url: 'https://vite.dev', categoryId: 'c2', tags: ['工具', '框架'], note: '' })
    expect(s.data.sites).toHaveLength(4)
    expect(s.data.tags).toContain('框架')
    expect(s.data.tags).toContain('工具')
  })

  it('addSite carries note', () => {
    const s = useAppStore()
    s.data = baseData
    s.addSite({ name: 'Vite', url: 'https://vite.dev', categoryId: 'c2', tags: ['工具'], note: '构建工具' })
    expect(s.data.sites[s.data.sites.length - 1]!.note).toBe('构建工具')
  })

  it('addSite carries faviconPath', () => {
    const s = useAppStore()
    s.data = baseData
    s.addSite({ name: 'Vite', url: 'https://vite.dev', categoryId: 'c2', tags: [], note: '', faviconPath: 'C:/data/favicons/vite.png' })
    expect(s.data.sites[s.data.sites.length - 1]!.faviconPath).toBe('C:/data/favicons/vite.png')
  })

  it('updateSite sets note', () => {
    const s = useAppStore()
    s.data = baseData
    s.updateSite('a', { note: '新备注' })
    expect(s.data.sites[0].note).toBe('新备注')
  })

  it('search matches notes and category across words', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].note = '绝密内部关键词'
    s.view = { kind: 'all' }
    s.search = '绝密内部关键词 开发'
    expect(s.filteredSites.map(site => site.id)).toEqual(['a'])
  })

  it('updateSettings persists and applies', async () => {
    const s = useAppStore()
    await s.updateSettings({ zoom: 150 })
    expect(s.settings.zoom).toBe(150)
    expect(api.setSettings).toHaveBeenCalledWith({ theme: 'system', palette: 'graphite', zoom: 150, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: true, autoFetchFavicon: true, restoreLastView: true, lastView: { kind: 'all' }, showSiteIcons: true, simplifyUrl: true, showStarColumn: true, starFirst: true, showCategoryCounts: true, hideZeroCounts: true, autoTitle: true, clipboardPrompt: true, inheritCategory: true, duplicateWarning: true, recentSearch: true, singleDeleteUndo: true, batchConfirm: true, checkHistoryLimit: 5, quickAddEnabled: false, quickAddShortcut: 'Ctrl+Alt+N', closeAction: 'exit', autoStart: false, startHidden: false, trayEnabled: false, backupLimit: 30, backupFrequency: 'daily', motion: 'system', autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3 })
  })

  it('starFirst controls the default starred priority and rememberView persists the current view', async () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].starred = false
    s.data.sites[1].starred = true
    s.view = { kind: 'all' }
    expect(s.filteredSites.map(x => x.id)).toEqual(['b', 'a', 'c'])
    s.settings.starFirst = false
    expect(s.filteredSites.map(x => x.id)).toEqual(['a', 'b', 'c'])
    s.view = { kind: 'category', id: 'c2' }
    await s.rememberView()
    expect(api.setSettings).toHaveBeenCalledWith(expect.objectContaining({ lastView: { kind: 'category', id: 'c2' } }))
  })

  it('init loads settings', async () => {
    vi.mocked(api.getSettings).mockResolvedValue({ theme: 'dark', palette: 'teal', zoom: 130, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: true, autoFetchFavicon: false, autoCheck: true, checkInterval: 15, checkScope: 'category', retryCount: 2, concurrency: 6 })
    const s = useAppStore()
    await s.init()
    // 旧色板 ID 在加载时映射到当前主题
    expect(s.settings).toEqual({ theme: 'dark', palette: 'graphite', zoom: 130, sidebarCollapsed: [], collapsedCategories: [], autoCheckUpdate: true, autoFetchFavicon: false, restoreLastView: true, lastView: { kind: 'all' }, showSiteIcons: true, simplifyUrl: true, showStarColumn: true, starFirst: true, showCategoryCounts: true, hideZeroCounts: true, autoTitle: true, clipboardPrompt: true, inheritCategory: true, duplicateWarning: true, recentSearch: true, singleDeleteUndo: true, batchConfirm: true, checkHistoryLimit: 5, quickAddEnabled: false, quickAddShortcut: 'Ctrl+Alt+N', closeAction: 'exit', autoStart: false, startHidden: false, trayEnabled: false, backupLimit: 30, backupFrequency: 'daily', motion: 'system', autoCheck: true, checkInterval: 15, checkScope: 'category', retryCount: 2, concurrency: 6 })
  })

  it('init keeps defaults when getSettings omits collapsedCategories', async () => {
    vi.mocked(api.getSettings).mockResolvedValue({ theme: 'system', zoom: 100, sidebarCollapsed: [] } as unknown as Settings)
    const s = useAppStore()
    await s.init()
    expect(s.settings.collapsedCategories).toEqual([])
    expect(s.settings.collapsedCategories.includes('c1')).toBe(false)
  })

  it('init restores a valid last view and falls back for deleted targets', async () => {
    vi.mocked(api.loadData).mockResolvedValue(baseData)
    vi.mocked(api.getSettings).mockResolvedValue({
      theme: 'system', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      restoreLastView: true, lastView: { kind: 'category', id: 'c2' },
    } as unknown as Settings)
    const s = useAppStore()
    await s.init()
    expect(s.view).toEqual({ kind: 'category', id: 'c2' })

    vi.clearAllMocks()
    vi.mocked(api.loadData).mockResolvedValue(baseData)
    vi.mocked(api.getSettings).mockResolvedValue({
      theme: 'system', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      restoreLastView: true, lastView: { kind: 'tag', id: 'deleted-tag' },
    } as unknown as Settings)
    const next = useAppStore()
    await next.init()
    expect(next.view).toEqual({ kind: 'all' })

    // 有效的旧 tag 视图迁移为等价标签筛选，主视图回到全部网站
    vi.clearAllMocks()
    vi.mocked(api.loadData).mockResolvedValue(baseData)
    vi.mocked(api.getSettings).mockResolvedValue({
      theme: 'system', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      restoreLastView: true, lastView: { kind: 'tag', id: '框架' },
    } as unknown as Settings)
    const tagged = useAppStore()
    await tagged.init()
    expect(tagged.view).toEqual({ kind: 'all' })
    expect(tagged.filters.tags).toEqual(['框架'])
    expect(tagged.filteredSites.map(x => x.id)).toEqual(['a', 'b'])
  })

  it('init does not restore last view when the preference is off', async () => {
    vi.mocked(api.loadData).mockResolvedValue(baseData)
    vi.mocked(api.getSettings).mockResolvedValue({
      theme: 'system', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
      restoreLastView: false, lastView: { kind: 'category', id: 'c2' },
    } as unknown as Settings)
    const s = useAppStore()
    await s.init()
    expect(s.view).toEqual({ kind: 'all' })
  })

  it('deleteSites moves to recycle bin', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a'])
    expect(s.data.sites.map(x => x.id)).toEqual(['b', 'c'])
    expect(s.trashedSites).toHaveLength(1)
    expect(s.trashedSites[0].site.id).toBe('a')
  })

  it('deleteSites can skip undo for single delete when the preference is off', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a'], { undo: false })
    expect(s.undo).toBeNull()
    expect(s.trashedSites).toHaveLength(1)
  })

  it('risk confirm respects single-delete undo and batch-star confirmation settings', () => {
    const s = useAppStore()
    s.data = makeData()
    const warnings: Record<string, unknown>[] = []
    const { requestDelete, requestStar } = useRiskConfirm(() => ({
      warning: (options: Record<string, unknown>) => { warnings.push(options) },
    }))
    s.settings.singleDeleteUndo = false
    requestDelete(['a'])
    expect(s.undo).toBeNull()
    expect(s.trashedSites).toHaveLength(1)

    s.data = makeData()
    s.settings.batchConfirm = false
    requestStar(['a', 'b'])
    expect(warnings).toHaveLength(0)
    expect(s.data.sites.filter(x => x.starred).map(x => x.id)).toEqual(['a', 'b'])
  })

  it('restoreSite returns to sites', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a'])
    s.restoreSite('a')
    expect(s.data.sites).toHaveLength(3)
    expect(s.trashedSites).toHaveLength(0)
  })

  it('restoreSites restores multiple in one go', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a', 'b'])
    s.restoreSites(['a', 'b'])
    expect(s.data.sites).toHaveLength(3)
    expect(s.trashedSites).toHaveLength(0)
  })

  it('restoreSites ignores ids not in recycle bin', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a'])
    s.restoreSites(['a', 'zzz'])
    expect(s.data.sites).toHaveLength(3)
    expect(s.trashedSites).toHaveLength(0)
  })

  it('moveSites updates multiple sites at once (multi-select drag)', () => {
    const s = useAppStore()
    s.data = baseData
    s.moveSites(['a', 'b'], 'c2')
    expect(s.data.sites.find(x => x.id === 'a')!.categoryId).toBe('c2')
    expect(s.data.sites.find(x => x.id === 'b')!.categoryId).toBe('c2')
    expect(s.data.sites.find(x => x.id === 'c')!.categoryId).toBe('c1') // untouched
  })

  it('moveSites to null makes sites uncategorized (drag to uncategorized)', () => {
    const s = useAppStore()
    s.data = baseData
    s.moveSites(['a', 'b'], null)
    expect(s.data.sites.find(x => x.id === 'a')!.categoryId).toBeNull()
    expect(s.data.sites.find(x => x.id === 'b')!.categoryId).toBeNull()
  })

  it('moveSites ignores empty and unknown ids', () => {
    const s = useAppStore()
    s.data = baseData
    s.moveSites([], 'c2')
    s.moveSites(['zzz'], 'c2')
    expect(s.data.sites.every(x => x.categoryId === 'c1')).toBe(true)
  })

  it('addTagsToSites ignores empty ids and empty tags', () => {
    const s = useAppStore()
    s.data = baseData
    s.addTagsToSites([], ['新标签'])
    s.addTagsToSites(['zzz'], ['新标签'])
    s.addTagsToSites(['a'], [])
    expect(s.data.sites.every(x => !x.tags.includes('新标签'))).toBe(true)
  })

  it('deleteSites ignores empty and unknown ids', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites([])
    s.deleteSites(['zzz'])
    expect(s.data.sites).toHaveLength(3)
    expect(s.trashedSites).toHaveLength(0)
  })

  it('deleteSites prunes selectedIds and lastSelectedId of removed sites', () => {
    const s = useAppStore()
    s.data = baseData
    s.selectOne('a')
    s.toggleSelect('b') // 选中 [a, b]，锚点为 b
    s.deleteSites(['a'])
    expect(s.selectedIds).toEqual(['b'])
    expect(s.lastSelectedId).toBe('b')
    s.deleteSites(['b'])
    expect(s.selectedIds).toEqual([])
    expect(s.lastSelectedId).toBeNull() // 锚点被删时一并清理
  })

  it('deleteSelected removes exactly the selection and clears it', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'all' }
    s.selectedIds = ['a', 'c']
    s.lastSelectedId = 'a'
    s.deleteSelected()
    expect(s.data.sites.map(x => x.id)).toEqual(['b'])
    expect(s.trashedSites.map(t => t.site.id)).toEqual(['a', 'c'])
    expect(s.selectedIds).toEqual([])
    expect(s.lastSelectedId).toBeNull()
  })

  it('replaceDataFromBackup prunes selection and falls back when restored data drops targets', () => {
    const s = useAppStore()
    s.data = baseData
    s.selectOne('a')
    s.toggleSelect('b') // [a, b]，锚点 b
    s.activeId = 'a'
    s.lastSelectedId = 'b'
    s.view = { kind: 'category', id: 'c1' }
    const restored: AppData = {
      version: 1,
      categories: [],
      sites: [makeSite('x', 'ok', ['新标签'])],
      recycleBin: [],
      tags: [],
    }
    s.replaceDataFromBackup(restored)
    expect(s.data.sites.map(x => x.id)).toEqual(['x'])
    expect(s.selectedIds).toEqual([])
    expect(s.activeId).toBeNull()
    expect(s.lastSelectedId).toBeNull()
    expect(s.view).toEqual({ kind: 'all' })
    expect(s.data.tags).toEqual(['新标签'])
  })

  it('applyExternalChange does not discard unsaved edits', async () => {
    const s = useAppStore()
    s.data = baseData
    s.revision = 5
    s.savedRevision = 3
    await s.applyExternalChange()
    expect(api.loadData).not.toHaveBeenCalled()
    expect(s.flashMsg).toContain('未保存修改')
  })

  it('applyExternalChange queues refresh while saving', async () => {
    const s = useAppStore()
    s.data = baseData
    s.saving = true
    await s.applyExternalChange()
    expect(s.pendingRefresh).toBe(true)
    expect(api.loadData).not.toHaveBeenCalled()
  })

  it('applyExternalChange does not refresh after a save failure', async () => {
    const s = useAppStore()
    s.data = baseData
    s.saveError = 'disk'
    await s.applyExternalChange()
    expect(api.loadData).not.toHaveBeenCalled()
    expect(s.flashMsg).toContain('保存失败')
  })

  it('applyExternalChange refreshes when local state is clean', async () => {
    const s = useAppStore()
    s.data = baseData
    s.revision = 3
    s.savedRevision = 3
    await s.applyExternalChange()
    expect(api.loadData).toHaveBeenCalled()
  })

  it('persist records the saved revision', async () => {
    const s = useAppStore()
    s.data = baseData
    await s.persist()
    expect(s.savedRevision).toBe(s.revision)
    expect(s.dirty).toBe(false)
  })

  it('replaceDataFromBackup clears stamp and bumps generation', () => {
    const s = useAppStore()
    s.data = baseData
    s.libraryStamp = { path: 'C:/old/websites.json', mtimeMs: 1, size: 1 }
    s.libraryId = 3
    s.replaceDataFromBackup(makeData())
    expect(s.libraryStamp).toBeNull()
    expect(s.libraryId).toBe(4)
  })

  it('saves immediately after replace using a freshly fetched stamp', async () => {
    const s = useAppStore()
    s.data = baseData
    s.libraryStamp = { path: 'C:/old/websites.json', mtimeMs: 1, size: 1 }
    s.replaceDataFromBackup(makeData())
    await s.persist()
    expect(s.saveError).toBe('')
    expect(s.libraryStamp).toBeNull()
  })

  it('replaceDataFromBackup keeps surviving selection and valid views', () => {
    const s = useAppStore()
    s.data = baseData
    s.selectOne('a')
    s.activeId = 'a'
    s.lastSelectedId = 'a'
    const restored: AppData = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [] }],
      sites: [makeSite('a', 'ok', ['框架'])],
      recycleBin: [],
      tags: ['框架'],
    }
    s.view = { kind: 'category', id: 'c1' }
    s.replaceDataFromBackup(restored)
    expect(s.selectedIds).toEqual(['a'])
    expect(s.activeId).toBe('a')
    expect(s.lastSelectedId).toBe('a')
    expect(s.view).toEqual({ kind: 'category', id: 'c1' })
  })

  it('replaceDataFromBackup keeps uncategorized view but falls back a stale tag view', () => {
    const s = useAppStore()
    s.data = baseData
    const restored: AppData = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    s.view = { kind: 'category', id: UNCATEGORIZED_ID }
    s.replaceDataFromBackup(restored)
    expect(s.view).toEqual({ kind: 'category', id: UNCATEGORIZED_ID })
    s.view = { kind: 'tag', id: '框架' }
    s.replaceDataFromBackup(restored)
    expect(s.view).toEqual({ kind: 'all' })
  })

  it('replaceDataFromBackup aborts in-flight check state', () => {
    const s = useAppStore()
    s.data = baseData
    s.checking = true
    s.cancelled = false
    s.cancelRequested = true
    s.progress = { done: 2, total: 5 }
    s.replaceDataFromBackup(makeData())
    expect(s.checking).toBe(false)
    expect(s.cancelled).toBe(true)
    expect(s.cancelRequested).toBe(false)
    expect(s.progress).toEqual({ done: 0, total: 0 })
  })

  it('permanentlyDeleteSites removes from recycle bin only', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteSites(['a', 'b'])
    s.permanentlyDeleteSites(['a'])
    expect(s.data.sites.map(x => x.id)).toEqual(['c'])
    expect(s.trashedSites.map(t => t.site.id)).toEqual(['b'])
  })

  it('deleteCategory move-to-uncategorized clears categoryId', () => {
    const s = useAppStore()
    s.data = baseData
    // baseData 站点都挂在 c1 下，删除 c1 应清空其站点 categoryId
    s.deleteCategory('c1', 'move-to-uncategorized')
    expect(s.data.sites[0].categoryId).toBeNull()
  })

  it('deleteCategory delete-sites sends sites to recycle', () => {
    const s = useAppStore()
    s.data = baseData
    // 把站点挂在 c2 下
    s.data.sites.forEach(x => x.categoryId = 'c2')
    s.deleteCategory('c2', 'delete-sites')
    expect(s.data.sites).toHaveLength(0)
    expect(s.trashedSites).toHaveLength(3)
  })

  it('addTagsToSites appends and dedups', () => {
    const s = useAppStore()
    s.data = baseData
    s.addTagsToSites(['a', 'b'], ['新标签'])
    expect(s.data.sites[0].tags).toContain('新标签')
    expect(s.data.sites[1].tags).toContain('新标签')
  })

  it('removeTagsFromSites only removes the given tags', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].tags = ['x', 'y']
    s.data.sites[1].tags = ['x']
    s.removeTagsFromSites(['a'], ['x'])
    expect(s.data.sites[0].tags).toEqual(['y'])
    expect(s.data.sites[1].tags).toEqual(['x'])
  })

  it('addCategory returns new id and appends under parent', () => {
    const s = useAppStore()
    s.data = baseData
    const id = s.addCategory('子分类', 'c1')
    expect(id).toMatch(/^id_/)
    expect(s.data.categories[0].children.some(c => c.id === id)).toBe(true)
  })

  it('checkAll updates statuses and progress', async () => {
    const s = useAppStore()
    s.data = baseData
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://x.dev' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://x.dev' })
    await s.checkAll()
    expect(s.data.sites.every(x => x.status === 'suspect')).toBe(true)
    s.data.sites.forEach(x => { x.checkEvidence!.lastFailureAt = x.checkEvidence!.firstFailureAt = new Date(Date.now() - 31 * 60 * 1000).toISOString() })
    await s.checkAll()
    expect(s.data.sites.every(x => x.status === 'suspect' && x.consecutiveFailures === 2)).toBe(true)
    expect(s.progress.done).toBe(s.progress.total)
    expect(s.checking).toBe(false)
  })

  it('checkAll processes all sites and tracks progress', async () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [],
      sites: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => ({
        id, name: id.toUpperCase(), url: `https://${id}.dev`, categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '',
      })),
      recycleBin: [],
      tags: [],
    }
    s.settings.concurrency = 5 // 显式恢复旧测试的并发上限语义
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    let callCount = 0
    let active = 0
    let maxActive = 0
    vi.mocked(api.checkSiteOnce).mockImplementation(async () => {
      callCount++
      active++
      maxActive = Math.max(maxActive, active)
      await Promise.resolve()
      active--
      return { status: 'ok', usedUrl: 'https://x.dev' }
    })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' })
    await s.checkAll()
    expect(callCount).toBe(8)
    expect(maxActive).toBe(5) // 并发上限 5 个 worker
    expect(s.progress.done).toBe(8)
    expect(s.progress.total).toBe(8)
    expect(s.checking).toBe(false)
  })

  it('checkSelected checks only selected sites and clears selection', async () => {
    const s = useAppStore()
    s.data = baseData
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    s.selectedIds = ['a', 'c']
    await s.checkSelected()
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(2)
    expect(s.data.sites.find(x => x.id === 'b')!.status).toBe('dead') // 未选中的 b 保持原状态
    expect(s.progress.done).toBe(2)
    expect(s.selectedIds).toEqual([])
  })

  it('checkAll skips when already checking', async () => {
    const s = useAppStore()
    s.data = baseData
    s.checking = true
    await s.checkAll()
    expect(api.checkConnectivity).not.toHaveBeenCalled()
  })

  it('checkAll aborts when offline', async () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites.forEach(x => x.status = 'unknown') // baseData 状态不全是 unknown，先归位再验证未误标
    vi.mocked(api.checkConnectivity).mockResolvedValue(false)
    await s.checkAll()
    expect(s.checking).toBe(false)
    expect(s.data.sites.every(x => x.status === 'unknown')).toBe(true) // 未误标
    expect(s.connectivityError).toBe(true)
  })

  it('init loads data and location', async () => {
    const s = useAppStore()
    await s.init()
    expect(s.location).toMatchObject({ dir: 'C:\\data', isFallback: false, status: 'ok' })
  })

  it('selectOne resets selection and records anchor', () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a', 'b']
    s.selectOne('c')
    expect(s.selectedIds).toEqual(['c'])
    expect(s.lastSelectedId).toBe('c')
  })

  it('toggleSelect maintains anchor', () => {
    const s = useAppStore()
    s.data = baseData
    s.toggleSelect('a')
    s.toggleSelect('b')
    expect(s.selectedIds).toEqual(['a', 'b'])
    expect(s.lastSelectedId).toBe('b')
  })

  it('selectRange selects between anchor and target', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'all' } // filteredSites 顺序 = [a, b, c]
    s.selectOne('a')
    s.selectRange('c')
    expect(s.selectedIds).toEqual(['a', 'b', 'c'])
  })

  it('selectRange respects filtered order', () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'tag', id: '框架' } // filteredSites = [a, b]
    s.selectOne('b')
    s.selectRange('a')
    expect(s.selectedIds).toEqual(['a', 'b'])
  })

  it('selectRange falls back to single-select when anchor hidden', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].categoryId = 'c9' // a 移出 c1 视图 → filteredSites = [b, c]
    s.view = { kind: 'category', id: 'c1' }
    s.selectOne('a') // 锚点 a 不在当前视图
    s.selectRange('b') // 目标非最后一行：buggy slice(-1, 1) 会得到 []，修复后应回退单选 ['b']
    expect(s.selectedIds).toEqual(['b'])
    expect(s.lastSelectedId).toBe('b')
  })

  it('selectAllVisible selects all filtered sites', () => {
    const s = useAppStore()
    s.data = baseData
    s.search = '框架'
    s.selectAllVisible()
    expect(s.selectedIds).toEqual(['a', 'b'])
  })

  it('selectAllVisible clears when already all selected', () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a', 'b', 'c']
    s.selectAllVisible()
    expect(s.selectedIds).toEqual([])
  })

  it('moveCategory moves to top level', () => {
    const s = useAppStore()
    s.data = baseData // c1(开发) → c2(前端)
    s.moveCategory('c2', null)
    expect(s.data.categories.some(c => c.id === 'c2')).toBe(true)
    expect(s.data.categories[0].children.some(c => c.id === 'c2')).toBe(false)
  })

  it('moveCategory moves under another category', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.categories.push({ id: 'c3', name: '工具', children: [] })
    s.moveCategory('c1', 'c3')
    expect(s.data.categories.some(c => c.id === 'c1')).toBe(false)
    expect(s.data.categories.find(c => c.id === 'c3')!.children.some(c => c.id === 'c1')).toBe(true)
  })

  it('moveCategory rejects moving into own subtree', () => {
    const s = useAppStore()
    s.data = baseData
    s.moveCategory('c1', 'c2') // c2 是 c1 的子孙
    expect(s.data.categories[0].id).toBe('c1')
    expect(s.data.categories[0].children.some(c => c.id === 'c2')).toBe(true)
  })

  it('moveCategory rejects too deep target', () => {
    const s = useAppStore()
    s.data = baseData
    // baseData: c1(开发) → c2(前端)；把 c2 再挂一个子分类 c3（depth 2）
    s.data.categories[0].children[0].children.push({ id: 'c3', name: 'C', children: [] })
    s.moveCategory('c1', 'c3') // c3 已是第 3 层（depth 2），不能再作为父
    expect(s.data.categories.some(c => c.id === 'c1')).toBe(true)
  })

  it('keeps the source intact for a missing target or an overly deep subtree', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.categories.push({ id: 'other', name: '工具', children: [{ id: 'nested', name: '子级', children: [] }] })
    const before = JSON.stringify(s.data.categories)
    s.moveCategory('c1', 'gone')
    expect(JSON.stringify(s.data.categories)).toBe(before)
    s.moveCategory('c1', 'nested')
    expect(JSON.stringify(s.data.categories)).toBe(before)
  })

  it('categoryCounts counts descendants', () => {
    const s = useAppStore()
    s.data = baseData
    // baseData: 站点 a,b,c 都在 c1 下；把 a 挂到 c2
    s.data.sites[0].categoryId = 'c2'
    expect(s.categoryCounts['c1']).toBe(3)
    expect(s.categoryCounts['c2']).toBe(1)
  })

  it('deleteCategories moves sites to uncategorized', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites.forEach(x => x.categoryId = 'c2') // 站点都挂 c2 下
    s.deleteCategories(['c2'], 'move-to-uncategorized')
    expect(s.data.categories[0].children).toHaveLength(0)
    expect(s.data.sites.every(x => x.categoryId === null)).toBe(true)
  })

  it('deleteCategories with parent removes descendants too', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteCategories(['c1'], 'move-to-uncategorized')
    expect(s.data.categories).toHaveLength(0)
    expect(s.data.sites.every(x => x.categoryId === null)).toBe(true)
  })

  it('deleteCategories delete-sites sends sites to recycle', () => {
    const s = useAppStore()
    s.data = baseData
    s.deleteCategories(['c1'], 'delete-sites')
    expect(s.data.categories).toHaveLength(0)
    expect(s.data.sites).toHaveLength(0)
    expect(s.trashedSites).toHaveLength(3)
  })

  it('renameTag renames across sites', () => {
    const s = useAppStore()
    s.data = baseData
    s.quickTag('框架')
    s.renameTag('框架', '前端框架')
    expect(s.data.sites[0].tags).toContain('前端框架')
    expect(s.data.sites[0].tags).not.toContain('框架')
    expect(s.data.tags).toContain('前端框架')
    expect(s.data.tags).not.toContain('框架')
    // 当前标签筛选跟随改名，列表不空
    expect(s.filters.tags).toEqual(['前端框架'])
    expect(s.filteredSites.map(x => x.id)).toEqual(['a', 'b'])
  })

  it('deleteTags removes from all sites and drops the active tag filter', () => {
    const s = useAppStore()
    s.data = baseData
    s.quickTag('框架')
    s.deleteTags(['框架'])
    expect(s.data.sites.every(x => !x.tags.includes('框架'))).toBe(true)
    expect(s.data.tags).toEqual(['工具'])
    expect(s.filters.tags).toEqual([])
    expect(s.filteredSites).toHaveLength(3)
  })

  it('mergeTags merges into target and keeps the active tag filter valid', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].tags = ['框架', '工具']
    s.quickTag('框架')
    s.mergeTags(['框架', '工具'], '全栈')
    expect(s.data.sites[0].tags).toEqual(['全栈'])
    expect(s.data.sites[2].tags).toEqual(['全栈'])
    expect(s.data.tags).toContain('全栈')
    expect(s.data.tags).not.toContain('框架')
    expect(s.filters.tags).toEqual(['全栈'])
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('addTagsByScope adds to category descendants only', () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites[0].categoryId = 'c2' // a 挂 c2（c1 的子树）
    s.data.sites[1].categoryId = 'c1' // b 挂 c1
    s.data.sites[2].categoryId = null // c 未分类
    s.addTagsByScope('c2', ['新标签'])
    expect(s.data.sites[0].tags).toContain('新标签')
    expect(s.data.sites[1].tags).not.toContain('新标签')
    expect(s.data.sites[2].tags).not.toContain('新标签')
  })

  it('addTagsByScope null applies to all', () => {
    const s = useAppStore()
    s.data = baseData
    s.addTagsByScope(null, ['全部'])
    expect(s.data.sites.every(x => x.tags.includes('全部'))).toBe(true)
  })

  it('removeTagsByScope removes from scope', () => {
    const s = useAppStore()
    s.data = baseData
    s.removeTagsByScope(null, ['框架'])
    expect(s.data.sites.every(x => !x.tags.includes('框架'))).toBe(true)
  })

  it('cancelCheck stops checkAll after in-flight sites', async () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [],
      sites: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => ({
        id, name: id.toUpperCase(), url: `https://${id}.dev`, categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '',
      })),
      recycleBin: [],
      tags: [],
    }
    s.settings.concurrency = 5 // 显式恢复旧测试的 5 worker 取消语义
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    const resolvers: ((v: CheckResult) => void)[] = []
    vi.mocked(api.checkSiteOnce).mockImplementation(() => new Promise<CheckResult>(res => resolvers.push(res)))
    const promise = s.checkAll()
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(resolvers.length).toBe(5) // 5 个 worker 同时在检，剩余 2 个未开始
    s.cancelCheck()
    resolvers.forEach(r => r({ status: 'ok', usedUrl: 'x' }))
    await promise
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(5) // f、g 不再发起
    expect(s.data.sites.filter(x => x.lastCheck).length).toBe(5) // 在检的结果保留
    expect(s.progress.done).toBe(5)
    expect(s.checking).toBe(false)
    expect(s.cancelled).toBe(true)
  })

  it('checkOne is skipped while checking', async () => {
    const s = useAppStore()
    s.data = baseData
    s.checking = true
    await s.checkOne('a')
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
  })

  it('checkOne aborts when offline', async () => {
    const s = useAppStore()
    s.data = makeData()
    s.data.sites.forEach(x => x.status = 'unknown') // baseData 状态不全是 unknown，先归位再验证未误标
    vi.mocked(api.checkConnectivity).mockResolvedValueOnce(false) // 用 once 避免污染后续测试的默认实现
    await s.checkOne('a')
    expect(s.connectivityError).to.equal(true)
    expect(s.data.sites.find(x => x.id === 'a')?.status).to.equal('unknown')
  })

  it('checkAll verifies dead sites via webview', async () => {
    const s = useAppStore()
    s.data = baseData // a:ok, b:dead, c:unknown
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'x' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkAll()
    expect(s.data.sites.every(x => x.status === 'ok')).toBe(true)
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(3)
  })

  it('checkAll does not verify already-ok sites', async () => {
    const s = useAppStore()
    s.data = baseData
    vi.mocked(api.checkSiteOnce).mockImplementation(async (url) =>
      url.includes('a') ? { status: 'ok', usedUrl: url } : { status: 'dead', usedUrl: url })
    await s.checkAll()
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(2) // 只复核 b、c
  })

  it('resolveScopeIds returns every site for all scope', () => {
    expect(resolveScopeIds(baseData.sites, baseData.categories, { kind: 'all' }, [], 'all'))
      .toEqual(['a', 'b', 'c'])
  })

  it('resolveScopeIds category scope includes descendants only', () => {
    const data = makeData()
    data.sites[0].categoryId = 'c2' // a 挂 c1 的子分类
    data.sites[2].categoryId = null // c 移出 c1 子树
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'category', id: 'c1' }, [], 'category'),
    ).toEqual(['a', 'b'])
  })

  it('resolveScopeIds uncategorized scope returns only uncategorized sites', () => {
    const data = makeData()
    data.sites[0].categoryId = null
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'category', id: UNCATEGORIZED_ID }, [], 'category'),
    ).toEqual(['a'])
  })

  it('resolveScopeIds tag scope uses current tag view and falls back to selectedTag', () => {
    const data = makeData()
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'tag', id: '框架' }, [], 'tag'),
    ).toEqual(['a', 'b'])
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'all' }, [], 'tag'),
    ).toEqual([])
  })

  it('resolveScopeIds tag scope ORs multiple fallback tags（多选并集）', () => {
    const data = makeData()
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'all' }, [], 'tag', ['框架', '工具']),
    ).toEqual(['a', 'b', 'c'])
    // 旧单标签 fallback 路径不回归
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'all' }, [], 'tag', ['框架']),
    ).toEqual(['a', 'b'])
    // 已有明确多选时以多选为准，不再叠加旧 tag 视图（避免隐藏交集）
    expect(
      resolveScopeIds(data.sites, data.categories, { kind: 'tag', id: '工具' }, [], 'tag', ['框架']),
    ).toEqual(['a', 'b'])
  })

  it('resolveScopeIds selected scope keeps chosen ids in data order', () => {
    expect(
      resolveScopeIds(baseData.sites, baseData.categories, { kind: 'all' }, ['c', 'a'], 'selected'),
    ).toEqual(['a', 'c'])
  })

  it('checkByScope checks only sites inside the requested scope', async () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'tag', id: '框架' }
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope('tag')
    const urls = vi.mocked(api.checkSiteOnce).mock.calls.map(c => c[0]).sort()
    expect(urls).toEqual(['https://a.dev', 'https://b.dev'])
    expect(s.progress.total).toBe(2)
    expect(s.progress.done).toBe(2)
    expect(s.checking).toBe(false)
  })

  it('checkByScope tag scope unions multi-tag filter when view is not a tag', async () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'all' }
    s.setTagFilter(['框架', '工具']) // selectedTag 只同步首个（兼容别名），filters.tags 才是多选真源
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope('tag')
    const urls = vi.mocked(api.checkSiteOnce).mock.calls.map(c => c[0]).sort()
    expect(urls).toEqual(['https://a.dev', 'https://b.dev', 'https://c.dev'])
    expect(s.progress.total).toBe(3)
  })

  it('checkByScope tag scope follows quickTag single-select and never checks all when empty', async () => {
    const s = useAppStore()
    s.data = baseData
    s.quickTag('框架')
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope('tag')
    expect(vi.mocked(api.checkSiteOnce).mock.calls.map(c => c[0]).sort()).toEqual(['https://a.dev', 'https://b.dev'])

    vi.mocked(api.checkSiteOnce).mockClear()
    s.quickTag('框架') // 再点唯一选中项 → 清除标签
    expect(s.filters.tags).toEqual([])
    await s.checkByScope('tag')
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    expect(s.flashMsg).toContain('当前范围没有可检测的站点')
  })

  it('checkByScope defaults to settings.checkScope', async () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a']
    s.settings.checkScope = 'selected'
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope()
    expect(vi.mocked(api.checkSiteOnce).mock.calls.map(c => c[0])).toEqual(['https://a.dev'])
  })

  it('checkByScope flashes and stops when the scope has no sites', async () => {
    const s = useAppStore()
    s.data = baseData
    s.view = { kind: 'category', id: 'missing' }
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    await s.checkByScope('category')
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    expect(s.flashMsg).toContain('没有可检测')
    expect(s.checking).toBe(false)
  })

  it('checkByScope aborts when offline without marking sites', async () => {
    const s = useAppStore()
    s.data = baseData
    s.data.sites.forEach(x => x.status = 'unknown')
    vi.mocked(api.checkConnectivity).mockResolvedValue(false)
    await s.checkByScope('all')
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    expect(s.data.sites.every(x => x.status === 'unknown')).toBe(true)
    expect(s.connectivityError).toBe(true)
  })

  it('settings.retryCount adds extra attempts before webview verification', async () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a']
    s.settings.retryCount = 2
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce)
      .mockResolvedValueOnce({ status: 'dead', usedUrl: 'x' })
      .mockResolvedValueOnce({ status: 'dead', usedUrl: 'x' })
      .mockResolvedValueOnce({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope('selected')
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(3)
    expect(api.verifySiteWebview).not.toHaveBeenCalled()
    expect(s.data.sites.find(x => x.id === 'a')!.status).toBe('ok')
  })

  it('default retryCount=1 gives exactly one extra attempt before webview verification', async () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a']
    expect(s.settings.retryCount).toBe(1) // 默认值即「失败后的额外重试次数」
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'x' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'ok', usedUrl: 'x' })
    await s.checkByScope('selected')
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(2) // 首次 + 1 次额外重试
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(1)
  })

  it('retryCount=0 skips extra retries but still verifies dead sites', async () => {
    const s = useAppStore()
    s.data = baseData
    s.selectedIds = ['a']
    s.settings.retryCount = 0
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'x' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'x' })
    await s.checkByScope('selected')
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1)
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(1)
  })

  it('settings.concurrency caps simultaneous checks', async () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [],
      sites: ['a', 'b', 'c', 'd'].map(id => ({
        id, name: id.toUpperCase(), url: `https://${id}.dev`, categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '',
      })),
      recycleBin: [],
      tags: [],
    }
    s.settings.concurrency = 2
    let active = 0
    let maxActive = 0
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.checkSiteOnce).mockImplementation(async () => {
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise(r => setTimeout(r, 10))
      active--
      return { status: 'ok', usedUrl: 'x' }
    })
    await s.checkByScope('all')
    expect(maxActive).toBe(2)
  })

  it('checkOne resets cancelled after a cancelled batch', async () => {
    const s = useAppStore()
    s.data = baseData
    s.cancelled = true
    await s.checkOne('a')
    expect(s.cancelled).toBe(false)
  })

  it('collapseAllCategories collapses every category', () => {
    const s = useAppStore()
    s.data.categories = [
      { id: 'a', name: 'A', children: [{ id: 'a1', name: 'A1', children: [] }] },
      { id: 'b', name: 'B', children: [] },
    ]
    s.expandAllCategories()
    expect(s.settings.collapsedCategories).toEqual([])
    s.collapseAllCategories()
    expect(s.settings.collapsedCategories.sort()).toEqual(['a', 'a1', 'b'])
  })

  it('expandAllCategories clears collapsed set', () => {
    const s = useAppStore()
    s.data.categories = [{ id: 'x', name: 'X', children: [] }]
    s.settings.collapsedCategories = ['x']
    s.expandAllCategories()
    expect(s.settings.collapsedCategories).toEqual([])
  })

  it('    validateSite rejects empty name/url and bad url', () => {
    const s = useAppStore()
    expect(s.validateSite('', 'https://a.dev')).toMatch(/名称/)
    expect(s.validateSite('站点', '')).toMatch(/链接/)
    expect(s.validateSite('站点', 'not-a-url')).toMatch(/链接/)
    expect(s.validateSite('站点', 'https://a.dev')).toBeNull()
  })

  it('validateSite allows note up to 200 chars', () => {
    const s = useAppStore()
    const note = '好'.repeat(200)
    const result = s.validateSite('Test', 'https://test.dev', note)
    expect(result).to.equal(null)
  })

  it('validateSite rejects note over 200 chars', () => {
    const s = useAppStore()
    const note = '好'.repeat(201)
    const result = s.validateSite('Test', 'https://test.dev', note)
    expect(result).to.equal('备注不能超过 200 字')
  })

  it('selectRelative moves active selection by arrow and Delete moves to recycle', () => {
  const s = useAppStore()
  s.data.sites = [
    { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    { id: '2', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    { id: '3', name: 'C', url: 'https://c.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
  ]
  s.view = { kind: 'all' }
  s.selectRelative('down')        // active -> 1
  s.selectRelative('down')        // active -> 2
  expect(s.activeId).toBe('2')
  s.deleteSelectedToRecycle()     // moves [2] to recycle
  expect(s.data.sites.map(x => x.id)).toEqual(['1', '3'])
  expect(s.trashedSites.some(x => x.site.id === '2')).toBe(true)
})

  it('normalizeUrl unifies scheme/host case, default port, extra and trailing slashes', () => {
    const s = useAppStore()
    expect(s.normalizeUrl('HTTPS://Example.com///')).to.equal(s.normalizeUrl('https://example.com'))
    expect(s.normalizeUrl('https://GitHub.com/')).to.equal('https://github.com')
    expect(s.normalizeUrl('https://example.com')).to.equal('https://example.com')
    expect(s.normalizeUrl('https://Example.COM/path/')).to.equal('https://example.com/path')
    expect(s.normalizeUrl('http://example.com:80')).to.equal('http://example.com')
    expect(s.normalizeUrl('https://example.com:443/a//b/')).to.equal('https://example.com/a/b')
  })

  it('normalizeUrl treats an empty port as no port (parity with Rust)', () => {
    const s = useAppStore()
    expect(s.normalizeUrl('https://a.dev:/path')).to.equal(s.normalizeUrl('https://a.dev/path'))
    expect(s.normalizeUrl('https://a.dev:/path')).to.equal('https://a.dev/path')
    expect(s.normalizeUrl('https://[::1]:/path')).to.equal(s.normalizeUrl('https://[::1]/path'))
    // scheme 非法时整体走「无 scheme」回退路径，与 Rust split_scheme 一致。
    expect(s.normalizeUrl('1http://x')).to.equal('1http://x')
    expect(s.normalizeUrl('a_b://x')).to.equal('a_b://x')
  })

  it('duplicateGroups groups by normalized URL and drops single-entry keys', () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: '2', name: 'A2', url: 'HTTPS://A.dev/', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: '3', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    const groups = s.duplicateGroups
    expect(groups).toHaveLength(1)
    expect(groups[0].key).toBe('https://a.dev/')
    expect(groups[0].sites.map(x => x.id)).toEqual(['1', '2'])
  })

  it('resolveDuplicateGroup keeps chosen site and trashes the rest', async () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: '2', name: 'A2', url: 'https://a.dev/', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    s.persist = async () => {}
    const key = s.duplicateGroups[0].key
    await s.resolveDuplicateGroupAsync(key, '2')
    expect(s.data.sites.map(x => x.id)).toEqual(['2'])
    expect(s.trashedSites.map(x => x.site.id)).toEqual(['1'])
  })

  it('duplicate group actions ignore a keeper outside the group', async () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: '2', name: 'A2', url: 'https://a.dev/', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    s.persist = async () => {}
    const key = s.duplicateGroups[0].key
    await s.resolveDuplicateGroupAsync(key, 'zzz')
    await s.mergeDuplicateGroup(key, 'zzz')
    expect(s.data.sites.map(x => x.id)).toEqual(['1', '2'])
    expect(s.trashedSites).toHaveLength(0)
  })

  it('mergeDuplicateGroup unions tags, merges notes into keeper and trashes others', async () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: ['框架'], status: 'ok', lastCheck: null, note: '第一条' },
      { id: '2', name: 'A2', url: 'https://a.dev/', categoryId: null, tags: ['工具', '框架'], status: 'dead', lastCheck: null, note: '第二条' },
    ]
    s.persist = async () => {}
    const key = s.duplicateGroups[0].key
    await s.mergeDuplicateGroup(key, '2')
    expect(s.data.sites).toHaveLength(1)
    const keeper = s.data.sites[0]
    expect(keeper.id).toBe('2')
    expect(keeper.tags.slice().sort()).toEqual(['工具', '框架'])
    expect(keeper.note).toContain('第一条')
    expect(keeper.note).toContain('第二条')
    expect(s.trashedSites.map(x => x.site.id)).toEqual(['1'])
  })

  it('markDuplicateGroup tags every site in the group', () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
      { id: '2', name: 'A2', url: 'https://a.dev/', categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '' },
    ]
    s.markDuplicateGroup(s.duplicateGroups[0].key)
    expect(s.data.sites.every(x => x.tags.includes('重复'))).toBe(true)
    expect(s.data.tags).toContain('重复')
  })


  it('isDuplicateUrl excludes given id', () => {
    const s = useAppStore()
    s.data = makeData()
    expect(s.isDuplicateUrl('https://a.dev', 'a')).to.equal(false)
    expect(s.isDuplicateUrl('https://a.dev', 'z')).to.equal(true)
  })

  it('isDuplicateUrl normalizes case and trailing slash', () => {
    const s = useAppStore()
    s.data = makeData()
    expect(s.isDuplicateUrl('https://A.dev/', 'z')).to.equal(true)
  })

  it('搜索补全根路径和默认端口，保留当前筛选范围', () => {
    const s = useAppStore()
    s.data = makeData()
    for (const query of ['a.dev/', 'https://A.dev:443/']) {
      s.search = query
      expect(s.filteredSites.map(site => site.id)).toEqual(['a'])
    }
    s.filters.status = 'dead'
    expect(s.filteredSites).toHaveLength(0)
  })

  it('restoreSite skips when URL conflicts', () => {
    const s = useAppStore()
    s.data = makeData()
    s.data.recycleBin = [{ site: s.data.sites.find(x => x.id === 'a')!, deletedAt: new Date().toISOString() }]
    s.data.sites = s.data.sites.filter(x => x.id !== 'a')
    s.data.sites.push({
      id: 'dup', name: 'Duplicate', url: 'https://a.dev',
      categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: ''
    })
    s.persist = async () => {}
    s.restoreSite('a')
    expect(s.data.sites.find(x => x.id === 'a')).to.equal(undefined)
    expect(s.data.recycleBin.find(x => x.site.id === 'a')).toBeDefined()
  })

  it('toggleSort cycles and orders filteredSites', () => {
    const s = useAppStore()
    s.data.sites = [
      { id: '1', name: 'Banana', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      { id: '2', name: 'Apple', url: 'https://a.dev', categoryId: null, tags: [], status: 'dead', lastCheck: null, note: '' },
    ]
    s.toggleSort('name')
    expect(s.sortKey).toBe('name'); expect(s.sortDir).toBe('asc')
    expect(s.filteredSites.map(x => x.name)).toEqual(['Apple', 'Banana'])
    s.toggleSort('name')
    expect(s.sortDir).toBe('desc')
    expect(s.filteredSites.map(x => x.name)).toEqual(['Banana', 'Apple'])
  })

  it('sorts by category display name with pinyin', () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }],
      sites: [
        { id: 'a', name: 'A', url: 'https://a.dev', categoryId: 'c2', tags: [], status: 'unknown', lastCheck: null, note: '' },
        { id: 'b', name: 'B', url: 'https://b.dev', categoryId: 'c1', tags: [], status: 'unknown', lastCheck: null, note: '' },
      ],
      recycleBin: [],
      tags: [],
    }
    s.toggleSort('category')
    // 开发 < 前端 (k < q in pinyin)
    expect(s.filteredSites[0].id).to.equal('b')
    expect(s.filteredSites[1].id).to.equal('a')
  })

  it('sorts by lastCheck with nulls following direction', () => {
    const s = useAppStore()
    s.data = makeData()
    s.data.sites[0].lastCheck = '2026-01-01T00:00:00Z'
    s.data.sites[1].lastCheck = null
    s.data.sites[2].lastCheck = '2026-06-01T00:00:00Z'
    s.toggleSort('lastCheck')
    // asc: null first (oldest), then 2026-01, then 2026-06
    expect(s.filteredSites[0].lastCheck).to.equal(null)
    expect(s.filteredSites[2].lastCheck).to.equal('2026-06-01T00:00:00Z')
  })

  it('写入 data-theme 与 data-palette', () => {
    const store = useAppStore()
    store.applyAppearance()
    expect(document.documentElement.dataset.theme).toMatch(/light|dark/)
    expect(document.documentElement.dataset.palette).toBe('graphite')
    expect(document.documentElement.style.getPropertyValue('--primary').trim())
      .toBe(getPalette('graphite').light.p)
  })
})

describe('组合筛选', () => {
  const DAY_MS = 86400_000
  const isoDaysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString()

  function filterData(): AppData {
    return {
      version: 1,
      categories: [
        { id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] },
        { id: 'c3', name: '工具', children: [] },
      ],
      sites: [
        { id: 'a', name: 'Alpha', url: 'https://alpha.dev', categoryId: 'c2', tags: ['框架', '前端'], status: 'ok', lastCheck: isoDaysAgo(1), note: '' },
        { id: 'b', name: 'Beta', url: 'https://beta.dev', categoryId: 'c1', tags: ['框架'], status: 'dead', lastCheck: isoDaysAgo(10), note: '' },
        { id: 'c', name: 'Gamma', url: 'https://gamma.dev', categoryId: null, tags: ['工具'], status: 'unknown', lastCheck: null, note: '' },
        { id: 'd', name: 'Delta', url: 'https://delta.dev', categoryId: 'c3', tags: ['工具', '框架'], status: 'ok', lastCheck: isoDaysAgo(40), note: '' },
      ],
      recycleBin: [],
      tags: ['框架', '前端', '工具'],
    }
  }

  const defaults = () => ({ categoryId: null, tags: [], status: 'all' as const, timeRange: 'all' as const })

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('关键词 + 分类 + 标签 + 状态逐层组合过滤', () => {
    const s = useAppStore()
    s.data = filterData()
    s.view = { kind: 'all' }
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b', 'c', 'd'])

    s.search = 'ta'
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['b', 'd'])

    s.filters.categoryId = 'c1'
    expect(s.filteredSites.map(x => x.id)).toEqual(['b'])

    s.filters.tags = ['框架']
    expect(s.filteredSites.map(x => x.id)).toEqual(['b'])

    s.filters.status = 'dead'
    expect(s.filteredSites.map(x => x.id)).toEqual(['b'])

    s.filters.status = 'ok'
    expect(s.filteredSites).toHaveLength(0)
  })

  it('标签多选为 OR（包含任一选中标签）', () => {
    const s = useAppStore()
    s.data = filterData()
    s.filters.tags = ['工具', '前端']
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'c', 'd'])
    s.filters.tags = ['框架']
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b', 'd'])
  })

  it('分类筛选包含子树：c1 结果同时含直属站点与子分类 c2 下站点', () => {
    const s = useAppStore()
    s.data = filterData() // a→c2（c1 子分类）、b→c1 直属、c 未分类、d→c3
    s.view = { kind: 'all' }
    s.filters.categoryId = 'c1'
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
  })

  it('时间筛选：最近 7 天 / 30 天 / 从未检查', () => {
    const s = useAppStore()
    s.data = filterData()
    s.filters.timeRange = '7d'
    expect(s.filteredSites.map(x => x.id)).toEqual(['a'])
    s.filters.timeRange = '30d'
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])
    s.filters.timeRange = 'never'
    expect(s.filteredSites.map(x => x.id)).toEqual(['c'])
    s.filters.timeRange = 'all'
    expect(s.filteredSites).toHaveLength(4)
  })

  it('分类筛选支持未分类，并与视图/关键词叠加', () => {
    const s = useAppStore()
    s.data = filterData()
    s.filters.categoryId = UNCATEGORIZED_ID
    expect(s.filteredSites.map(x => x.id)).toEqual(['c'])

    // 视图先决定基础集合，组合筛选在其上继续过滤
    s.filters = defaults()
    s.view = { kind: 'category', id: 'c1' }
    s.filters.tags = ['框架']
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b'])

    s.view = { kind: 'all' }
    s.filters.tags = ['工具']
    s.filters.status = 'ok'
    expect(s.filteredSites.map(x => x.id)).toEqual(['d'])

    s.view = { kind: 'dead' }
    s.filters.status = 'ok'
    expect(s.filteredSites).toHaveLength(0)
  })

  it('selectedTag 在组合标签为空时仍作为单标签快捷筛选生效', () => {
    const s = useAppStore()
    s.data = filterData()
    s.selectedTag = '框架'
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'b', 'd'])
    // 多选标签优先于旧的 selectedTag
    s.filters.tags = ['工具']
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['c', 'd'])
  })

  it('快捷标签保留分类、关键词、状态、时间与排序，只替换标签条件', () => {
    const s = useAppStore()
    s.data = filterData()
    s.view = { kind: 'category', id: 'c1' }
    s.search = 'Beta'
    s.filters.status = 'dead'
    s.filters.timeRange = '30d'
    s.sortKey = 'name'
    s.sortDir = 'desc'
    s.quickTag('框架')
    expect(s.view).toEqual({ kind: 'category', id: 'c1' })
    expect(s.search).toBe('Beta')
    expect(s.filters.categoryId).toBeNull()
    expect(s.filters.status).toBe('dead')
    expect(s.filters.timeRange).toBe('30d')
    expect(s.sortKey).toBe('name')
    expect(s.sortDir).toBe('desc')
    expect(s.filters.tags).toEqual(['框架'])
  })

  it('标签筛选隐藏后的站点不再留在批量选择里', () => {
    const s = useAppStore()
    s.data = filterData()
    s.view = { kind: 'all' }
    s.selectedIds = ['a', 'b', 'c']
    s.activeId = 'b'
    s.lastSelectedId = 'b'
    s.quickTag('工具')
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['c', 'd'])
    expect(s.selectedIds).toEqual(['c'])
    expect(s.activeId).toBeNull()
    expect(s.lastSelectedId).toBeNull()
  })

  it('保存筛选写入 localStorage，可恢复并重新应用', () => {
    const s = useAppStore()
    s.data = filterData()
    s.filters = { categoryId: 'c1', tags: ['框架'], status: 'dead', timeRange: 'all' }
    expect(s.saveFilter('常用')).toBe(true)

    const raw = localStorage.getItem('site-collector-saved-filters')
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toBe('常用')
    expect(parsed[0].filters).toEqual({ categoryId: 'c1', tags: ['框架'], status: 'dead', timeRange: 'all' })

    // 同名保存覆盖而不是追加
    s.filters.status = 'ok'
    s.saveFilter('常用')
    expect(JSON.parse(localStorage.getItem('site-collector-saved-filters')!)).toHaveLength(1)

    // 模拟重启：新 pinia 从 localStorage 恢复
    setActivePinia(createPinia())
    const s2 = useAppStore()
    expect(s2.savedFilters).toHaveLength(0)
    s2.loadSavedFilters()
    expect(s2.savedFilters).toHaveLength(1)

    s2.data = filterData()
    s2.filters = defaults()
    expect(s2.filteredSites).toHaveLength(4)
    s2.applySavedFilter(s2.savedFilters[0].id)
    expect(s2.filters).toEqual({ categoryId: 'c1', tags: ['框架'], status: 'ok', timeRange: 'all' })
    expect(s2.filteredSites.map(x => x.id)).toEqual(['a'])

    s2.deleteSavedFilter(s2.savedFilters[0].id)
    expect(s2.savedFilters).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem('site-collector-saved-filters')!)).toHaveLength(0)
  })

  it('应用已保存筛选时剔除已删除的分类/标签引用', () => {
    const s = useAppStore()
    s.data = filterData()
    s.savedFilters = [{
      id: 'sf1',
      name: '旧筛选',
      filters: { categoryId: 'c_missing', tags: ['框架', '标签已删'], status: 'ok', timeRange: 'all' },
    }]
    s.applySavedFilter('sf1')
    expect(s.filters.categoryId).toBeNull()
    expect(s.filters.tags).toEqual(['框架'])
    expect(s.selectedTag).toBe('框架')
    // c1 失效置空后按剩余维度过滤：框架 + ok → a、d（b 为 dead）
    expect(s.filteredSites.map(x => x.id).sort()).toEqual(['a', 'd'])
  })

  it('空名称不保存且返回 false', () => {
    const s = useAppStore()
    expect(s.saveFilter('   ')).toBe(false)
    expect(localStorage.getItem('site-collector-saved-filters')).toBeNull()
  })

  it('activeFilterCount 统计非默认筛选维度', () => {
    const s = useAppStore()
    expect(s.activeFilterCount).toBe(0)
    s.filters = { categoryId: 'c1', tags: ['框架'], status: 'all', timeRange: '7d' }
    expect(s.activeFilterCount).toBe(3)
    s.resetFilters()
    expect(s.activeFilterCount).toBe(0)
    expect(s.filters).toEqual(defaults())
  })

  it('同值按名称升序、再按 id 兜底（方向不影响次要排序）', () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [],
      sites: [
        { id: '2', name: 'Banana', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
        { id: '1', name: 'Apple', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
        { id: '3', name: 'Cherry', url: 'https://c.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      ],
      recycleBin: [],
      tags: [],
    }
    s.toggleSort('status')
    expect(s.filteredSites.map(x => x.name)).toEqual(['Apple', 'Banana', 'Cherry'])
    s.toggleSort('status')
    expect(s.sortDir).toBe('desc')
    expect(s.filteredSites.map(x => x.name)).toEqual(['Apple', 'Banana', 'Cherry'])
  })

  it('名称相同按 id 升序兜底', () => {
    const s = useAppStore()
    s.data = {
      version: 1,
      categories: [],
      sites: [
        { id: 'z', name: 'Same', url: 'https://z.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
        { id: 'y', name: 'Same', url: 'https://y.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      ],
      recycleBin: [],
      tags: [],
    }
    s.toggleSort('name')
    expect(s.filteredSites.map(x => x.id)).toEqual(['y', 'z'])
  })
})
