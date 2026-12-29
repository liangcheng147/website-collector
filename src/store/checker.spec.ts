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
  cancelSiteVerification: vi.fn().mockResolvedValue(undefined),
}))

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return { categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '', ...partial }
}

describe('阶段 05 链接健康检测', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.mocked(api.verifySiteWebview).mockReset()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    vi.mocked(api.checkConnectivity).mockResolvedValue(true)
    vi.mocked(api.saveData).mockResolvedValue({ ok: true })
  })
  afterEach(() => { vi.useRealTimers() })

  it('同址只请求一次，同源首页复用，首页成功不能替代原页面', async () => {
    const s = useAppStore()
    s.data.sites = ['first', 'first', 'second', ''].map((path, i) =>
      site({ id: String(i), name: path, url: 'https://a.dev/' + path }))
    vi.mocked(api.checkSiteOnce).mockImplementation(async url => url === 'https://a.dev/'
      ? { status: 'ok', usedUrl: url, httpStatus: 200 }
      : { status: 'error', usedUrl: url, httpStatus: 404, kind: 'missing' })
    await s.checkAll()
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(3)
    expect(s.data.sites.map(x => x.status)).toEqual(['ok', 'ok', 'ok', 'ok'])
    expect(s.data.sites[0].checkEvidence).toMatchObject({ reachable: true, homepageStatus: 200 })
    expect(s.data.sites[0].checkHistory?.[0].httpStatus).toBe(404)
    expect(s.progress.done).toBe(4)
  })

  it('访问限制由浏览器复核，保存原始响应和复核结论', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 'a', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'restricted', kind: 'denied', httpStatus: 403, usedUrl: 'https://a.dev' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'ok', kind: 'login', httpStatus: 200, usedUrl: 'https://a.dev/login', reason: '需要登录' })
    await s.checkAll()
    expect(s.data.sites[0]).toMatchObject({ status: 'ok', checkReason: '需要登录', checkEvidence: { browserStatus: 200 } })
    expect(s.data.sites[0].checkHistory?.[0].httpStatus).toBe(403)
    expect(s.pendingVerifications).toBe(0)
  })

  it('已识别的浏览器验证页直接判为正常，保留原始 521', async () => {
    const s = useAppStore()
    const url = 'https://a.dev/'
    s.data.sites = [site({ id: 'a', name: 'A', url, status: 'error' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValueOnce({
      status: 'ok', kind: 'challenge', httpStatus: 521, usedUrl: url, reason: '需要浏览器验证',
    })
    await s.checkAll()
    expect(api.verifySiteWebview).not.toHaveBeenCalled()
    expect(s.data.sites[0]).toMatchObject({
      status: 'ok', checkReason: '需要浏览器验证', checkEvidence: { reachable: true },
    })
    expect(s.data.sites[0].checkHistory?.[0].httpStatus).toBe(521)
  })

  it.each([500, 502, 503, 504, 522])('HTTP %i 在首次任务内复核两处全站故障', async code => {
    const s = useAppStore()
    const url = 'https://a.dev/path'
    s.data.sites = [site({ id: 'a', name: 'A', url })]
    const error = async (usedUrl: string) => ({ status: 'error' as const, kind: 'server', httpStatus: code, usedUrl })
    vi.mocked(api.checkSiteOnce).mockImplementation(error)
    vi.mocked(api.verifySiteWebview).mockImplementation(error)
    const run = s.checkAll()
    await vi.advanceTimersByTimeAsync(1500)
    await run
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(2)
    expect(s.data.sites[0]).toMatchObject({ status: 'dead',
      checkEvidence: { verdict: 'outage', browserStatus: code, homepageBrowserStatus: code, attempts: 2, homepageAttempts: 2 } })
  })

  it.each([false, true])('同站成功覆盖故障，保留各自页面，反转顺序 %s', async reverse => {
    const s = useAppStore()
    s.data.sites = ['bad', 'good'].map(id => site({ id, name: id, url: 'https://a.dev/' + id }))
    if (reverse) s.data.sites.reverse()
    const response = async (usedUrl: string) => usedUrl.endsWith('good')
      ? { status: 'ok' as const, kind: 'page', httpStatus: 200, usedUrl }
      : { status: 'error' as const, kind: 'server', httpStatus: 502, usedUrl }
    vi.mocked(api.checkSiteOnce).mockImplementation(response)
    vi.mocked(api.verifySiteWebview).mockImplementation(response)
    const run = s.checkAll()
    await vi.advanceTimersByTimeAsync(1500)
    await run
    expect(s.data.sites.map(item => item.status)).toEqual(['ok', 'ok'])
    expect(s.data.sites.find(item => item.id === 'bad')?.checkEvidence?.pageStatus).toBe(502)
  })

  it('超过任务预算的 Retry-After 暂停同站，禁止改用浏览器继续请求', async () => {
    const s = useAppStore()
    s.data.sites = ['a', 'b'].map(id => site({ id, name: id, url: 'https://a.dev/' + id }))
    vi.mocked(api.checkSiteOnce).mockImplementation(async usedUrl =>
      ({ status: 'error', kind: 'server', httpStatus: 503, retryAfter: '120', usedUrl }))
    await s.checkAll()
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1)
    expect(api.verifySiteWebview).not.toHaveBeenCalled()
    expect(s.data.sites.map(x => x.status)).toEqual(['restricted', 'unknown'])
  })

  it('同域限流不重复请求，也不覆盖未检测记录', async () => {
    const s = useAppStore()
    s.data.sites = ['a', 'b'].map(id => site({ id, name: id, status: 'ok', url: 'https://a.dev/' + id }))
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'restricted', kind: 'rate', httpStatus: 429, usedUrl: 'https://a.dev/a' })
    await s.checkAll()
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1)
    expect(api.verifySiteWebview).not.toHaveBeenCalled()
    expect(s.data.sites[1].status).toBe('ok')
    expect(s.summary).toContain('跳过 1')
  })

  it('不同主机连续失败时，即使在联网缓存期内也立即复查网络', async () => {
    const s = useAppStore()
    s.settings.concurrency = 1
    s.settings.retryCount = 0
    s.data.sites = ['a', 'b', 'c', 'd'].map(id => site({ id, name: id, status: 'ok', url: 'https://' + id + '.test' }))
    vi.mocked(api.checkConnectivity).mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    vi.mocked(api.checkSiteOnce).mockImplementation(async usedUrl => ({ status: 'dead', kind: 'dns', usedUrl }))
    vi.mocked(api.verifySiteWebview).mockImplementation(async usedUrl => ({ status: 'dead', kind: 'connect', usedUrl }))
    await s.checkAll()
    expect(s.connectivityError).toBe(true)
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(3)
    expect(s.data.sites[2]).toMatchObject({ status: 'ok', lastCheck: null })
    expect(s.data.sites[3]).toMatchObject({ status: 'ok', lastCheck: null })
  })

  it('取消时终止当前浏览器复核，丢弃迟到结果及等待中的复核', async () => {
    const s = useAppStore()
    s.settings.retryCount = 0
    s.data.sites = ['a', 'b'].map(id => site({ id, name: id, status: 'ok', url: 'https://' + id + '.test' }))
    vi.mocked(api.checkSiteOnce).mockImplementation(async usedUrl => ({ status: 'error', kind: 'server', httpStatus: 500, usedUrl }))
    vi.mocked(api.verifySiteWebview).mockImplementation(async usedUrl => {
      s.cancelCheck()
      return { status: 'error', kind: 'server', httpStatus: 500, usedUrl }
    })
    await s.checkAll()
    expect(api.cancelSiteVerification).toHaveBeenCalledTimes(1)
    expect(api.verifySiteWebview).toHaveBeenCalledTimes(1)
    expect(s.pendingVerifications).toBe(0)
    expect(s.data.sites.every(t => t.status === 'ok' && !t.lastCheck)).toBe(true)
  })

  it('检测期间断网时不写入失败记录', async () => {
    const s = useAppStore()
    s.settings.retryCount = 0
    s.data.sites = [site({ id: 'a', name: 'A', status: 'ok', url: 'https://a.dev' })]
    vi.mocked(api.checkConnectivity).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev' })
    await s.checkAll()
    expect(s.connectivityError).toBe(true)
    expect(s.data.sites[0]).toMatchObject({ status: 'ok', lastCheck: null })
    expect(s.progress.done).toBe(0)
  })

  it('一次请求期间手动确认或删除时，丢弃延迟到达的结果', async () => {
    const s = useAppStore()
    s.data.sites = ['a', 'b'].map(id => site({ id, name: id, url: 'https://a.dev/' }))
    vi.mocked(api.checkSiteOnce).mockImplementationOnce(async url => {
      s.confirmAccessible('a')
      s.data.sites.pop()
      return { status: 'error', httpStatus: 404, usedUrl: url }
    })
    await s.checkAll()
    expect(s.data.sites[0].status).toBe('ok')
    expect(s.progress.done).toBe(0)
  })

  it('成功清零连续失败并记录历史', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', consecutiveFailures: 2, failures: 2 })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'ok', usedUrl: 'https://a.dev', responseMs: 50 })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('ok')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
    expect(s.data.sites[0].checkHistory).toHaveLength(1)
  })

  it('HTTP 403 记为待确认并打断失败链', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev', consecutiveFailures: 2 })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 403 Forbidden' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('restricted')
    expect(s.data.sites[0].consecutiveFailures).toBe(0)
  })

  it('单独 404 不能判定网站失效', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 404 Not Found' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('restricted')
  })

  it.each([0, 1])('重试设置 %i，首次任务只在证据完整时推定失效', async retryCount => {
    const s = useAppStore()
    s.settings.retryCount = retryCount
    s.data.sites = [site({ id: 'a', name: 'A', url: 'https://a.dev' })]
    const result = { status: 'dead' as const, usedUrl: 'https://a.dev', reason: 'timeout' }
    vi.mocked(api.checkSiteOnce).mockResolvedValue(result)
    vi.mocked(api.verifySiteWebview).mockResolvedValue(result)
    await s.checkAll()
    expect(s.data.sites[0].status).toBe(retryCount ? 'dead' : 'restricted')
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1 + retryCount)
  })

  it('暂停期间不执行重试，恢复后沿用剩余次数', async () => {
    const s = useAppStore()
    const url = 'https://paused.dev'
    s.settings.retryCount = 1
    s.data.sites = [site({ id: 'p', name: '暂停', url })]
    vi.mocked(api.checkSiteOnce)
      .mockResolvedValueOnce({ status: 'dead', kind: 'connect', usedUrl: url })
      .mockResolvedValueOnce({ status: 'ok', httpStatus: 200, usedUrl: url })
    const run = s.checkAll()
    await vi.advanceTimersByTimeAsync(10)
    s.pauseCheck()
    await vi.advanceTimersByTimeAsync(800)
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(1)
    expect(s.progress.done).toBe(0)
    s.resumeCheck()
    await vi.advanceTimersByTimeAsync(100)
    await run
    expect(api.checkSiteOnce).toHaveBeenCalledTimes(2)
    expect(s.data.sites[0].status).toBe('ok')
    expect(api.verifySiteWebview).not.toHaveBeenCalled()
  })

  it('复核识别到登录页可纠正疑似缺页，保留原始信号', async () => {
    const s = useAppStore()
    const url = 'https://login.dev'
    s.data.sites = [site({ id: 'a', name: '登录', url })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'error', kind: 'soft404', usedUrl: url, httpStatus: 200 })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'ok', kind: 'login', usedUrl: url, reason: '需要登录', httpStatus: 403 })
    await s.checkAll()
    expect(s.data.sites[0]).toMatchObject({ status: 'ok', checkReason: '需要登录',
      checkEvidence: { kind: 'soft404', browserStatus: 403, reachable: true } })
  })

  it('504 条收藏依照并发上限调度，同一个主机串行', async () => {
    const s = useAppStore()
    s.settings.concurrency = 8
    s.data.sites = Array.from({ length: 504 }, (_, i) =>
      site({ id: String(i), name: String(i), url: 'https://h' + i % 28 + '.test/' + i }))
    const active = new Set<string>()
    let peak = 0
    let collided = false
    vi.mocked(api.checkSiteOnce).mockImplementation(async url => {
      const host = new URL(url).host
      if (active.has(host)) collided = true
      active.add(host)
      peak = Math.max(peak, active.size)
      await Promise.resolve()
      active.delete(host)
      return { status: 'ok', usedUrl: url, httpStatus: 200 }
    })
    await s.checkAll()
    expect(s.progress.done).toBe(504)
    expect(collided).toBe(false)
    expect(peak).toBe(8)
  })

  it('证据不足保留先前结论，本次记录待确认', async () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's1', name: 'A', url: 'https://a.dev' })]
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    vi.mocked(api.verifySiteWebview).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'timeout' })
    await s.checkOne('s1')
    expect(s.data.sites[0].consecutiveFailures).toBe(1)
    vi.mocked(api.checkSiteOnce).mockResolvedValue({ status: 'dead', usedUrl: 'https://a.dev', reason: 'HTTP 500 Internal Server Error' })
    await s.checkOne('s1')
    expect(s.data.sites[0].status).toBe('dead')
    expect(s.data.sites[0].checkHistory?.[0].status).toBe('restricted')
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

  it('手动确认保留证书风险，拒绝过期的新址确认', () => {
    const s = useAppStore()
    s.data.sites = [site({ id: 's', name: 'A', url: 'https://a.dev', status: 'restricted',
      checkEvidence: { kind: 'tls', reachable: null, redirectEntry: 'https://b.dev/' } })]
    s.confirmAccessible('s', 'https://wrong.dev/')
    expect(s.data.sites[0].status).toBe('restricted')
    s.confirmAccessible('s', 'https://b.dev/')
    expect(s.data.sites[0].checkEvidence?.trustedEntry).toBe('https://b.dev/')
    expect(s.data.sites[0].checkReason).toContain('证书')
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
