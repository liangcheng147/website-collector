// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from './app'
import * as api from '../api'
import { healthUpdate } from '../services/health'
import type { AppData, Site } from '../types'

vi.mock('../api', () => ({
  readSnapshot: vi.fn(), saveDataChecked: vi.fn(), checkConnectivity: vi.fn(),
  checkSiteOnce: vi.fn(), verifySiteWebview: vi.fn(), createBackup: vi.fn(),
}))

const stamp = { path: 'fixture/websites.json', mtimeMs: 10, size: 10 }
const fresh = { ...stamp, mtimeMs: 20 }
function site(id: string, url = 'https://a.test/'): Site {
  return { id, name: id, url, tags: [], categoryId: null, note: '', status: 'unknown', lastCheck: null }
}
function library(sites: Site[]): AppData {
  return { version: 1, categories: [], sites, tags: [], recycleBin: [] }
}
function gate() {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}
const ok = { status: 'ok', usedUrl: 'https://a.test/', httpStatus: 200 } as const
beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  const s = useAppStore()
  s.libraryStamp = stamp
  s.settings.concurrency = 1
  s.settings.retryCount = 0
  vi.mocked(api.saveDataChecked).mockResolvedValue({ ok: true, stamp: fresh })
  vi.mocked(api.checkConnectivity).mockResolvedValue(true)
  vi.mocked(api.checkSiteOnce).mockResolvedValue(ok)
})

it('写入跨库时，旧回执不能让新库提前显示已保存', async () => {
  const s = useAppStore()
  const a = gate(), b = gate()
  vi.mocked(api.saveDataChecked)
    .mockImplementationOnce(async () => { await a.wait; return { ok: false, reason: 'stale' } })
    .mockImplementationOnce(async () => { await b.wait; return { ok: true, stamp: fresh } })
  const old = s.persist()
  await Promise.resolve()
  s.replaceDataFromBackup(library([site('B')]), fresh)
  const next = s.persist()
  a.release()
  await old
  expect(s.dirty).toBe(true)
  expect(s.saveError).toBe('')
  b.release()
  await next
  expect(api.saveDataChecked).toHaveBeenCalledTimes(2)
  expect(s.dirty).toBe(false)
})

it.each([1, 49, 50])('检测到第 %i 条发生外部写入时保留双方结果', async n => {
  const s = useAppStore()
  const make = () => Array.from({ length: n + 1 }, (_, i) => site(String(i), 'https://a.test/' + i))
  s.data = library(make())
  const disk = library(make())
  disk.sites[0].note = '外部修改'
  disk.sites.push(site('new'))
  vi.mocked(api.readSnapshot).mockResolvedValue({ data: disk, stamp: fresh })
  if (n === 50) {
    vi.mocked(api.saveDataChecked).mockImplementationOnce(async () => {
      await s.applyExternalChange()
      return { ok: false, reason: 'stale' }
    })
  } else {
    vi.mocked(api.checkSiteOnce).mockImplementation(async url => {
      if (url.endsWith('/' + n)) await s.applyExternalChange()
      return ok
    })
  }
  await s.checkAll()
  expect(s.saveError).toBe('')
  expect(s.data.sites[0]).toMatchObject({ note: '外部修改', status: 'ok' })
  expect(s.data.sites[n - 1].status).toBe('ok')
  expect(s.data.sites[s.data.sites.length - 1]?.id).toBe('new')
  expect(api.saveDataChecked).toHaveBeenLastCalledWith(s.data, fresh)
  expect(s.checking).toBe(false)
})

it('外部变更网址或手动确认的结果不被旧检测覆盖', async () => {
  const s = useAppStore()
  s.data = library([site('a'), site('b')])
  const disk = library([site('a', 'https://changed.test'), { ...site('b'), status: 'ok', lastCheck: 'manual' }])
  vi.mocked(api.readSnapshot).mockResolvedValue({ data: disk, stamp: fresh })
  vi.mocked(api.checkSiteOnce).mockImplementationOnce(async () => {
    await s.applyExternalChange()
    return ok
  })
  await s.checkAll()
  expect(s.data.sites[0].status).toBe('unknown')
  expect(s.data.sites[1].lastCheck).toBe('manual')
  expect(api.saveDataChecked).not.toHaveBeenCalled()
})

it('队列跳过已删除和已改址记录，同址还有有效成员时照常检测', async () => {
  const s = useAppStore()
  s.data = library(['1', '2', '3', '4', '4'].map((x, i) => site(String(i), 'https://a.test/' + x)))
  vi.mocked(api.checkSiteOnce).mockImplementationOnce(async () => {
    s.data.sites[2].url = 'https://changed.test'
    s.data.sites.splice(3, 1)
    s.data.sites.splice(1, 1)
    return ok
  })
  await s.checkAll()
  expect(vi.mocked(api.checkSiteOnce).mock.calls.map(c => c[0])).toEqual(['https://a.test/1', 'https://a.test/4'])
  expect(s.progress.done).toBe(2)
})

it('浏览器收到 429 后本轮不再访问同主机，其他主机继续', async () => {
  const s = useAppStore()
  s.data = library([site('1'), site('2', 'https://a.test/2'), site('3', 'https://b.test/')])
  vi.mocked(api.checkSiteOnce).mockResolvedValueOnce({ ...ok, status: 'restricted', httpStatus: 403, kind: 'denied' })
  vi.mocked(api.verifySiteWebview).mockResolvedValue({ ...ok, status: 'restricted', httpStatus: 429 })
  await s.checkAll()
  expect(api.verifySiteWebview).toHaveBeenCalledTimes(1)
  expect(s.data.sites.map(t => t.status)).toEqual(['restricted', 'unknown', 'ok'])
})

it.each(['retry', 'homepage', 'review'])('网址修改后不再请求旧地址 %s', async phase => {
  const s = useAppStore()
  s.data = library([site('1', 'https://a.test/path')])
  s.settings.retryCount = phase === 'retry' ? 1 : 0
  vi.mocked(api.checkSiteOnce).mockImplementationOnce(async url => {
    if (phase !== 'review') s.data.sites[0].url = 'https://new.test'
    return { status: 'dead', usedUrl: url }
  })
  if (phase === 'review') {
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.test/' })
    vi.mocked(api.checkConnectivity).mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      s.data.sites[0].url = 'https://new.test'
      return true
    })
  }
  await s.checkAll()
  expect(api.checkSiteOnce).toHaveBeenCalledTimes(phase === 'review' ? 2 : 1)
  expect(api.verifySiteWebview).not.toHaveBeenCalled()
  expect(s.data.sites[0].status).toBe('unknown')
})

it.each([false, true])('连续三天自动检测遵守长期未检测开关 %s', async staleOnly => {
  vi.useFakeTimers()
  try {
    const s = useAppStore()
    s.settings.staleOnly = staleOnly
    s.data = library([site('a')])
    const failed = { status: 'dead', usedUrl: 'https://a.test/', reason: '连接失败' } as const
    vi.mocked(api.checkSiteOnce).mockResolvedValue(failed)
    vi.mocked(api.verifySiteWebview).mockResolvedValue(failed)
    for (let day = 0; day < 3; day++) {
      vi.setSystemTime(Date.UTC(2026, 0, 1 + day))
      await s.checkByScope(staleOnly ? 'stale' : 'all', undefined, true)
    }
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(staleOnly ? 1 : 3)
    expect(s.data.sites[0].status).toBe('restricted') // 禁用重试时不累计跨任务失败
  } finally { vi.useRealTimers() }
})

it('浏览器确认缺页时保留首页存活证据和原始拒绝响应', () => {
  const browser = { ...ok, status: 'error', httpStatus: 404, reason: 'HTTP 404' } as const
  const failed = healthUpdate(site('1'), { page: { status: 'dead', usedUrl: ok.usedUrl }, home: ok, browser }, 0)
  expect(failed).toMatchObject({ status: 'ok', checkEvidence: { reachable: true, homepageStatus: 200, browserStatus: 404 } })
  const denied = healthUpdate(site('2'), { page: { ...ok, status: 'restricted', kind: 'denied', httpStatus: 403 }, browser }, 0)
  expect(denied).toMatchObject({ status: 'restricted', entry: { httpStatus: 403 }, checkEvidence: { browserStatus: 404 } })
})

it('撤销只影响本次合并，不复活其他已恢复的回收站记录', async () => {
  const s = useAppStore()
  s.data = library([site('1'), site('2')])
  s.data.recycleBin.push({ site: site('3', 'https://b.test'), deletedAt: '2026-01-01' })
  await s.mergeDuplicateGroup(s.duplicateGroups[0].key, '1')
  s.restoreSites(['3'])
  s.undoLast()
  expect(s.data.sites.map(t => t.id).sort()).toEqual(['1', '2', '3'])
  expect(s.data.recycleBin).toHaveLength(0)
})

it('合并后修改保留项，撤销不会覆盖新内容', async () => {
  const s = useAppStore()
  s.data = library([site('1'), site('2')])
  await s.mergeDuplicateGroup(s.duplicateGroups[0].key, '1')
  s.data.sites[0].note = '更新'
  s.undoLast()
  expect(s.data.sites).toHaveLength(1)
  expect(s.data.sites[0].note).toBe('更新')
})

it.each(['url', 'library', 'note'])('备份期间变化 %s，合并或保留操作必须中止', async mode => {
  const s = useAppStore()
  s.data = library([site('1'), site('2')])
  const wait = gate()
  vi.mocked(api.createBackup).mockImplementationOnce(async () => {
    await wait.wait
    return { path: 'b', fileName: 'b', size: 0, createdAt: 0, kind: 'manual', locked: false, siteCount: 2, source: '', note: '' }
  })
  const key = s.duplicateGroups[0].key
  const save = mode === 'library' ? s.resolveDuplicateGroupAsync(key, '1') : s.mergeDuplicateGroup(key, '1')
  if (mode === 'library') s.data = library([site('1'), site('2')])
  else s.data.sites[1][mode === 'url' ? 'url' : 'note'] = 'https://changed.test'
  wait.release()
  await save
  expect(s.data.sites).toHaveLength(2)
  expect(s.data.recycleBin).toHaveLength(0)
})

it('确定与疑似分组互不覆盖', () => {
  const s = useAppStore()
  s.data = library(['http://a.test/', 'http://a.test/', 'https://a.test/', 'https://www.a.test/'].map((url, i) => site(String(i), url)))
  expect(new Set(s.duplicateGroups.map(g => g.key)).size).toBe(2)
  for (const g of s.duplicateGroups) expect(s.previewDuplicateMerge(g.key, g.sites[0].id)).toBeTruthy()
})

it('超长备注不截断，明确精简后可合并，回收站冲突不会丢失', async () => {
  const s = useAppStore()
  s.data = library([{ ...site('1'), note: 'a'.repeat(150) }, { ...site('2'), note: 'b'.repeat(150) }])
  const key = s.duplicateGroups[0].key
  await s.mergeDuplicateGroup(key, '1')
  expect(s.data.sites).toHaveLength(2)
  await s.mergeDuplicateGroup(key, '1', { note: 'a'.repeat(201) })
  expect(s.data.sites).toHaveLength(2)
  await s.mergeDuplicateGroup(key, '1', { note: 'x'.repeat(200) })
  expect(s.data.sites).toHaveLength(1)
  expect(s.restoreSites(['2'], 'merge')).toEqual(['2'])
  expect(s.data.recycleBin).toHaveLength(1)
  expect(s.data.sites[0].note).toHaveLength(200)
})
