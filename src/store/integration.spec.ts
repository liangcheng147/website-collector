// @vitest-environment happy-dom
/**
 * 11-I1 数据往返与故障回归：前端选择/保存/重载/恢复与 Rust 侧读写契约的交界处。
 * 全部使用内存桩与合成数据，不接触真实收藏。
 */
import { setActivePinia, createPinia } from 'pinia'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore } from './app'
import type { AppData, DataStamp, Settings } from '../types'

const state: {
  data: AppData
  stamp: DataStamp
  settings: Settings
  writes: { data: AppData; expected: DataStamp }[]
  stale: boolean
  failSave: boolean
  restarts: number
} = {
  data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] },
  stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 },
  settings: {
    theme: 'system', palette: 'graphite', zoom: 100, sidebarCollapsed: [], collapsedCategories: [],
    autoCheckUpdate: false, autoFetchFavicon: false, autoCheck: false, checkInterval: 0,
    checkScope: 'all', retryCount: 1, concurrency: 3, backupLimit: 10, recordVisits: false, staleOnly: false,
  } as Settings,
  writes: [],
  stale: false,
  failSave: false,
  restarts: 0,
}

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }

vi.mock('../api', () => ({
  readSnapshot: vi.fn(async () => ({ data: clone(state.data), stamp: { ...state.stamp } })),
  loadData: vi.fn(async () => clone(state.data)),
  getDataStamp: vi.fn(async () => ({ ...state.stamp })),
  saveDataChecked: vi.fn(async (data: AppData, expected: DataStamp) => {
    if (state.failSave) return { ok: false, reason: 'disk full' }
    if (state.stale || expected.mtimeMs !== state.stamp.mtimeMs) return { ok: false, reason: 'stale' }
    state.data = clone(data)
    state.stamp = { ...state.stamp, mtimeMs: state.stamp.mtimeMs + 1, size: JSON.stringify(data).length }
    state.writes.push({ data: clone(data), expected: { ...expected } })
    return { ok: true, stamp: { ...state.stamp } }
  }),
  saveData: vi.fn(async (data: AppData) => {
    state.data = clone(data)
    return { ok: true }
  }),
  getDataLocation: vi.fn(async () => ({ dir: '/tmp/integration', isFallback: false, mode: 'standard', status: 'ok', message: '' })),
  reconnectDataDir: vi.fn(async () => ({ dir: '/tmp/integration', isFallback: false, mode: 'standard', status: 'ok', message: '' })),
  getSettings: vi.fn(async () => clone(state.settings)),
  setSettings: vi.fn(async (settings: Settings) => { state.settings = clone(settings) }),
  getDataUsage: vi.fn(async () => ({ dataBytes: 1, backupBytes: 0, backupCount: 0, siteCount: 0, categoryCount: 0, tagCount: 0 })),
  listBackups: vi.fn(async () => []),
  getDataFilePath: vi.fn(async () => '/tmp/integration/websites.json'),
  isAutostartEnabled: vi.fn(async () => false),
  setAutostart: vi.fn(async () => undefined),
  isTrayAvailable: vi.fn(async () => false),
  refreshTrayMenu: vi.fn(async () => undefined),
  setGlobalShortcut: vi.fn(async () => ({ ok: true })),
  isGlobalShortcutRegistered: vi.fn(async () => false),
  checkConnectivity: vi.fn(async () => true),
  checkSiteOnce: vi.fn(async (url: string) => ({ status: 'ok', usedUrl: url })),
  verifySiteWebview: vi.fn(async (url: string) => ({ status: 'ok', usedUrl: url })),
}))

function seedData(): AppData {
  return {
    version: 1,
    categories: [
      { id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] },
    ],
    sites: [
      {
        id: 's1', name: '文档', url: 'https://docs.example.org/guide', categoryId: 'c2',
        tags: ['前端', '文档'], status: 'ok', lastCheck: '2026-12-20T08:00:00.000Z', note: '主站',
        starred: true, consecutiveFailures: 0,
        checkHistory: [{ at: '2026-12-20T08:00:00.000Z', status: 'ok', reason: '', responseMs: 42 }],
      },
      {
        id: 's2', name: '受限', url: 'https://restricted.example.org', categoryId: null,
        tags: [], status: 'restricted', lastCheck: '2026-12-19T08:00:00.000Z', note: '',
        checkIgnored: true, consecutiveFailures: 2,
      },
    ],
    recycleBin: [
      {
        site: {
          id: 's3', name: '回收', url: 'https://trash.example.org', categoryId: null, tags: [],
          status: 'unknown', lastCheck: null, note: '',
        },
        deletedAt: '2026-12-18T08:00:00.000Z',
      },
    ],
    tags: ['前端', '文档'],
    tagColors: { 前端: 'blue', 文档: 'green' },
    ignoredDuplicateKeys: ['sig-1'],
  }
}

async function boot() {
  const store = useAppStore()
  await store.init()
  return store
}

describe('11-I1 数据往返与故障回归', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    state.data = seedData()
    state.stamp = { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
    state.writes = []
    state.stale = false
    state.failSave = false
    state.restarts = 0
    localStorage.clear()
  })

  it('选择导入 → Rust 读回 → 重启后关联、标签颜色、星标、时间、历史、回收站与忽略项保持一致', async () => {
    const store = await boot()
    // 模拟导入预览确认后的整库替换（前端会带指纹写入）
    store.replaceDataFromBackup(seedData(), { ...state.stamp })
    await store.persist()

    expect(state.writes).toHaveLength(1)
    const written = state.writes[0].data
    expect(written.sites[0]).toMatchObject({
      id: 's1', categoryId: 'c2', tags: ['前端', '文档'], starred: true,
      lastCheck: '2026-12-20T08:00:00.000Z',
      checkHistory: [{ at: '2026-12-20T08:00:00.000Z', status: 'ok', reason: '', responseMs: 42 }],
    })
    expect(written.sites[1]).toMatchObject({ checkIgnored: true, consecutiveFailures: 2, status: 'restricted' })
    expect(written.recycleBin[0]).toMatchObject({ site: { id: 's3' }, deletedAt: '2026-12-18T08:00:00.000Z' })
    expect(written.tagColors).toEqual({ 前端: 'blue', 文档: 'green' })
    expect(written.ignoredDuplicateKeys).toEqual(['sig-1'])

    // 重启：新 Pinia + 新 store 从“磁盘”读回
    setActivePinia(createPinia())
    state.restarts++
    const reloaded = await boot()
    expect(reloaded.data.sites).toHaveLength(2)
    expect(reloaded.data.sites[0]).toMatchObject({ categoryId: 'c2', starred: true, tags: ['前端', '文档'] })
    expect(reloaded.data.sites[0].checkHistory?.[0]).toMatchObject({ responseMs: 42 })
    expect(reloaded.data.recycleBin).toHaveLength(1)
    expect(reloaded.data.tagColors).toEqual({ 前端: 'blue', 文档: 'green' })
    expect(reloaded.data.ignoredDuplicateKeys).toEqual(['sig-1'])
  })

  it('重启后再编辑只写一次且带最新指纹', async () => {
    const store = await boot()
    const site = store.data.sites[0]
    site.note = '编辑后'
    await store.persist()
    expect(state.writes).toHaveLength(1)
    expect(state.writes[0].data.sites[0].note).toBe('编辑后')
    expect(state.writes[0].expected.mtimeMs).toBe(1)

    site.note = '再次编辑'
    await store.persist()
    expect(state.writes).toHaveLength(2)
    expect(state.writes[1].expected.mtimeMs).toBe(2)
    expect(state.writes[1].data.sites[0].note).toBe('再次编辑')
  })

  it('保存失败保留内存与错误，重试成功后落盘', async () => {
    const store = await boot()
    state.failSave = true
    store.data.sites[0].note = '失败尝试'
    await store.persist()
    expect(store.saveError).toContain('disk full')
    expect(state.data.sites[0].note).toBe('主站')

    state.failSave = false
    await store.persist()
    expect(store.saveError).toBe('')
    expect(state.data.sites[0].note).toBe('失败尝试')
  })

  it('并发编辑合并为一次写入，不产生中间态覆盖', async () => {
    const store = await boot()
    const site = store.data.sites[0]
    site.note = 'A'
    const first = store.persist()
    site.note = 'B'
    const second = store.persist()
    await Promise.all([first, second])
    expect(state.writes).toHaveLength(1)
    expect(state.data.sites[0].note).toBe('B')
    expect(state.writes[0].data.sites[0].note).toBe('B')
  })

  it('外部窗口改动（指纹过期）时停写并提示重新加载，不覆盖', async () => {
    const store = await boot()
    state.stale = true
    store.data.sites[0].note = '本地修改'
    await store.persist()
    expect(store.saveError).toContain('其他窗口')
    expect(state.data.sites[0].note).toBe('主站')
  })

  it('恢复备份后立即写入新库，且不沿用旧库指纹', async () => {
    const store = await boot()
    const restored = seedData()
    restored.sites[0].name = '恢复后的站点'
    // Rust 已把恢复结果落盘，磁盘指纹同步为恢复后的指纹
    state.stamp = { path: 'backup.json', mtimeMs: 7, size: 9 }
    store.replaceDataFromBackup(restored, { path: 'backup.json', mtimeMs: 7, size: 9 })
    await store.persist()
    expect(state.writes).toHaveLength(1)
    expect(state.writes[0].expected).toEqual({ path: 'backup.json', mtimeMs: 7, size: 9 })
    expect(state.data.sites[0].name).toBe('恢复后的站点')
  })

  it('读取失败时停写并保留原文件内容', async () => {
    vi.mocked((await import('../api')).readSnapshot).mockRejectedValueOnce(new Error('收藏文件无法解析'))
    vi.mocked((await import('../api')).loadData).mockRejectedValueOnce(new Error('收藏文件无法解析'))
    const store = await boot()
    expect(store.loadError).toContain('收藏文件无法解析')
    state.data.sites[0].note = '不应写入'
    await store.persist()
    expect(state.writes).toHaveLength(0)
    expect(state.data.sites[0].note).toBe('不应写入')
  })

  it('read_snapshot 失败时不许用 load_data 加 getDataStamp 拼装快照', async () => {
    const api = await import('../api')
    vi.mocked(api.readSnapshot).mockRejectedValueOnce(new Error('快照读取失败'))
    vi.mocked(api.loadData).mockClear()
    const store = await boot()
    expect(store.loadError).toContain('快照读取失败')
    expect(store.dataReady).toBe(false)
    expect(api.loadData).not.toHaveBeenCalled()
    expect(store.libraryStamp).toBeNull()
    await store.persist()
    expect(state.writes).toHaveLength(0)
    expect(state.data.sites[0].note).toBe('主站')
  })

  it('主窗用旧指纹保存得到 stale，磁盘保持另一窗口写入的 S2', async () => {
    const store = await boot()
    // 快速窗新增 B 并写成 S2
    const quick = seedData()
    quick.sites.push({
      id: 's9', name: '快速窗', url: 'https://quick.example.org', categoryId: null,
      tags: [], status: 'unknown', lastCheck: null, note: '',
    })
    state.data = quick
    state.stamp = { path: 'fixture/websites.json', mtimeMs: 2, size: 2 }
    // 主窗仍持有 S1，编辑 A 后保存
    store.data.sites[0].note = '主窗修改'
    await store.persist()
    expect(store.saveError).toContain('其他窗口')
    expect(store.saveError).toContain('重新加载')
    expect(state.writes).toHaveLength(0)
    expect(state.data.sites.map(s => s.id)).toContain('s9')
    expect(state.data.sites[0].note).toBe('主站')
    expect(state.stamp.mtimeMs).toBe(2)
  })
})