// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from './app'
import * as api from '../api'
import type { Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
  checkConnectivity: vi.fn().mockResolvedValue(true),
  checkSiteOnce: vi.fn(),
  verifySiteWebview: vi.fn(),
}))

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return { categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '', ...partial }
}

describe('阶段 05 链接健康检测', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.saveData).mockResolvedValue({ ok: true })
  })
  afterEach(() => { vi.useRealTimers() })

  it('成功清零连续失败并记录历史', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', consecutiveFailures: 2, failures: 2 })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev', responseMs: 50 })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('ok')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
    expect(s.data.sites[0].checkHistory).toHaveLength(1)
  })

  it('401/403/407/429 记为受限并打断失败链', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', consecutiveFailures: 2 })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 403 Forbidden' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('restricted')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
  })

  it('404/5xx 记为页面异常', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 404 Not Found' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('error')
  })

  it('首轮连接失败且复核失败进入疑似状态', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('suspect')
    expect(s.data.sites[0].consecutiveFailures).toBe(1)
    expect(s.data.sites[0].lastCheck).toBe('2026-01-01T00:00:00.000Z')
  })

  it('30 分钟内第二轮失败不推进计数', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    await s.checkOne('s1')
    vi.setSystemTime(new Date('2026-01-01T00:10:00.000Z'))
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('suspect')
    expect(s.data.sites[0].consecutiveFailures).toBe(1)
    expect(s.data.sites[0].lastCheck).toBe('2026-01-01T00:00:00.000Z')
  })

  it('相隔 30 分钟的两轮连接失败才判失效', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    await s.checkOne('s1')
    vi.setSystemTime(new Date('2026-01-01T00:31:00.000Z'))
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('dead')
    expect(s.data.sites[0].consecutiveFailures).toBe(2)
  })

  it('有效 HTTP 响应打断连接失败链', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    await s.checkOne('s1')
    expect(s.data.sites[0].consecutiveFailures).toBe(1)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 500 Internal Server Error' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('error')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
  })

  it('忽略名单跳过全部检测，但允许主动单条复检', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', checkIgnored: true })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev' })
    await s.checkAll()
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    await s.checkOne('s1')
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1)
  })

  it('手动确认可访问清除失效与失败链并保留历史', () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', status: 'dead', consecutiveFailures: 2, checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'dead' }] })]
    s.confirmAccessible('s1')
    expect(s.data.sites[0].status).toBe('ok')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
    expect(s.data.sites[0].checkHistory).toHaveLength(2)
  })

  it('改 URL 重置旧检测证据与忽略状态', () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', status: 'dead', consecutiveFailures: 2, checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'dead' }], checkIgnored: true })]
    s.updateSite('s1', { url: 'https://new.dev' })
    expect(s.data.sites[0].status).toBe('unknown')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
    expect(s.data.sites[0].checkHistory).toEqual([])
    expect(s.data.sites[0].checkIgnored).toBe(false)
  })

  it('每站只保留最近 5 轮检测详情', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev' })
    for (let i = 0; i < 6; i++) {
      vi.setSystemTime(new Date('2026-01-01T00:0' + i + ':00.000Z'))
      await s.checkOne('s1')
    }
    expect(s.data.sites[0].checkHistory).toHaveLength(5)
  })

  it('历史上限跟随设置', async () => {
    const s = useAppStore()
    s.settings.checkHistoryLimit = 2
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev' })
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(new Date('2026-01-01T00:0' + i + ':00.000Z'))
      await s.checkOne('s1')
    }
    expect(s.data.sites[0].checkHistory).toHaveLength(2)
  })

  it('离线时不派发检测', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkConnectivity).mockResolvedValue(false)
    await s.checkAll()
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    expect(s.connectivityError).toBe(true)
  })

  it('按上次范围重试只请求未成功且仍存在的站点', async () => {
    const s = useAppStore()
    s.data.sites = [
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'suspect' }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'unknown' }),
      site({ id: 'c', name: 'C', url: 'https://c.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
    ]
    s.lastCheckIds = ['a', 'b', 'c']
    vi.mocked(api.checkSiteOnce).mockImplementation(async (url: string) => ({ status: 'ok', usedUrl: url }))
    await s.retryLastScope()
    const urls = vi.mocked(api.checkSiteOnce).mock.calls.map(c => String(c[0])).sort()
    expect(urls).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('上次范围中的站点已删除时只请求剩余站点', async () => {
    const s = useAppStore()
    s.data.sites = [
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'suspect' }),
      site({ id: 'c', name: 'C', url: 'https://c.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
    ]
    s.lastCheckIds = ['a', 'b', 'c']
    vi.mocked(api.checkSiteOnce).mockImplementation(async (url: string) => ({ status: 'ok', usedUrl: url }))
    await s.retryLastScope()
    expect(vi.mocked(api.checkSiteOnce).mock.calls.map(c => String(c[0]))).toEqual(['https://a.dev'])
  })

  it('空范围或全部正常时不退回全量检测', async () => {
    const s = useAppStore()
    s.data.sites = [
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
    ]
    s.lastCheckIds = ['a', 'b']
    await s.retryLastScope()
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    s.lastCheckIds = []
    await s.retryLastScope()
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
    expect(s.flashMsg).toContain('没有需要重试')
  })

  it('切库后旧范围被清空，不会复用旧 ID', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 'old', name: '旧', url: 'https://old.dev', status: 'suspect' })]
    s.lastCheckIds = ['old']
    s.replaceDataFromBackup({
      version: 1, categories: [],
      sites: [site({ id: 'new', name: '新', url: 'https://new.dev', status: 'unknown' })],
      recycleBin: [], tags: [],
    }, { path: 'fixture/websites.json', mtimeMs: 2, size: 2 })
    await s.retryLastScope()
    expect(api.checkSiteOnce).not.toHaveBeenCalled()
  })
})
