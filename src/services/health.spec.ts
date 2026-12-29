import { describe, expect, it } from 'vitest'
import type { CheckResult, Site } from '../types'
import { healthUpdate, homepage, needsReview, siteEntry } from './health'

const url = 'https://example.test/path'
const site: Site = { id: 'a', name: 'A', url, status: 'unknown', note: '', categoryId: null, lastCheck: null, tags: [] }
const failure: CheckResult = { usedUrl: url, status: 'dead', kind: 'timeout' }
const ok: CheckResult = { usedUrl: url, status: 'ok', kind: 'page', httpStatus: 200 }
const missing: CheckResult = { usedUrl: url, status: 'error', kind: 'missing', httpStatus: 404 }

describe('存活判定边界', () => {
  it('只共享同站入口，隔离项目、端口、子域和不同用户', () => {
    expect(homepage('https://github.com/person/app/blob/main/file')).toBe('https://github.com/person/app')
    expect(siteEntry('https://github.com/person/app')).not.toBe(siteEntry('https://github.com/person/other'))
    expect(siteEntry('https://www.youtube.com/@artist/videos')).toBe('https://www.youtube.com/@artist')
    expect(siteEntry('https://sub.example.test:8443/app')).toBe('https://sub.example.test:8443/')
    expect(homepage('https://example.test/#/article')).toBe('https://example.test/')
    expect(siteEntry('https://user:pass@host.test')).toBeNull()
  })

  it('跨域跳转不能单凭 200 判活，同站升级 HTTPS 与 www 可以', () => {
    const page = { ...ok, redirected: true, usedUrl: 'https://unrelated.test/' }
    expect(healthUpdate(site, { page }, 0).checkEvidence.verdict).toBe('incomplete')
    const confirmed = { ...site, checkEvidence: { kind: 'manual', reachable: true, trustedEntry: 'https://unrelated.test/' } }
    expect(healthUpdate(confirmed, { page }, 0).checkEvidence.verdict).toBe('live')
    expect(healthUpdate(confirmed, { page: { ...page, usedUrl: 'https://elsewhere.test/' } }, 0)
      .checkEvidence.verdict).toBe('incomplete')
    expect(healthUpdate({ ...site, url: 'http://example.test/' },
      { page: { ...page, usedUrl: 'https://www.example.test/' } }, 0).status).toBe('ok')
  })

  it.each(['closed', 'parked'])('入口与浏览器确认 %s 才判失效，冲突时保留旧结论', kind => {
    const home = { ...missing, kind, httpStatus: 200 }
    expect(healthUpdate(site, { page: missing, home }, 0).status).toBe('restricted')
    const facts = { page: missing, home, homeBrowser: home }
    expect(healthUpdate(site, facts, 0)).toMatchObject({ status: 'dead', checkEvidence: { verdict: 'gone' } })
    expect(healthUpdate(site, { ...facts, sibling: true }, 0).status).toBe('restricted')
  })

  it('本机证书警告不能推翻上次确认，也不能伪造新的确认时间', () => {
    const page: CheckResult = { ...failure, status: 'restricted', kind: 'tls', reason: '证书异常' }
    const lastCheck = '2026-01-01T00:00:00Z'
    const result = healthUpdate({ ...site, status: 'ok', lastCheck }, { page, browser: page }, Date.now())
    expect(result).toMatchObject({ status: 'ok', checkEvidence: { confirmedAt: lastCheck, verdict: 'incomplete' },
      entry: { status: 'restricted' } })
    const verified = healthUpdate(site, { page, browser: ok }, 0)
    expect(verified.status).toBe('ok')
    expect(verified.checkReason).toContain('证书')
  })

  it('首页和原链接分别复核，缺任一重试或复核均不可推定全站不可用', () => {
    const facts = { page: failure, home: failure, browser: failure, homeBrowser: failure, attempts: 2, homeAttempts: 2 }
    expect(healthUpdate(site, facts, 0).status).toBe('dead')
    for (const patch of [{ attempts: 1 }, { homeAttempts: 1 }, { browser: undefined }, { homeBrowser: undefined }]) {
      expect(healthUpdate(site, { ...facts, ...patch }, 0).status).toBe('restricted')
    }
  })

  it('疑似验证先复核，明确验证记录服务商，证据不足不累计失效', () => {
    const page: CheckResult = { ...ok, kind: 'challengePending', status: 'restricted', httpStatus: 403, reason: '疑似安全验证，尚未确认' }
    expect(needsReview(page)).toBe(true)
    expect(healthUpdate(site, { page }, 0)).toMatchObject({
      status: 'restricted', checkReason: '疑似安全验证，尚未确认', consecutiveFailures: 0,
    })
    const browser: CheckResult = { ...page, status: 'ok', kind: 'challenge', reason: '需要人机验证', challengeProvider: 'Cloudflare' }
    expect(healthUpdate(site, { page, browser }, 0)).toMatchObject({
      status: 'ok', checkReason: '需要人机验证', checkEvidence: { reachable: true, challengeProvider: 'Cloudflare' },
    })
    expect(healthUpdate(site, { page: browser }, 0).checkEvidence.challengeProvider).toBe('Cloudflare')
    expect(healthUpdate(site, { page, browser: ok }, 0).status).toBe('ok')
    expect(healthUpdate(site, { page, browser: missing }, 0).status).toBe('restricted')
    expect(healthUpdate(site, { page, browser: { ...page, kind: 'rate', httpStatus: 429, reason: '请求过于频繁' } }, 0)
      .checkReason).toContain('请求过于频繁')
  })

  it('普通请求被拒绝，浏览器同为 403 但确认是人机验证时，以复核结果为准', () => {
    const page: CheckResult = { ...ok, status: 'restricted', kind: 'denied', httpStatus: 403, reason: '网站已拒绝本次访问' }
    const browser: CheckResult = { ...page, status: 'ok', kind: 'challenge', reason: '需要人机验证', challengeProvider: 'Cloudflare' }
    expect(needsReview(page)).toBe(true)
    expect(healthUpdate(site, { page, browser }, 0)).toMatchObject({
      status: 'ok', checkReason: '需要人机验证', consecutiveFailures: 0,
      checkEvidence: { reachable: true, pageStatus: 403, browserStatus: 403, challengeProvider: 'Cloudflare' },
    })
  })

  it('空壳等待浏览器确认并保留动态渲染证据', () => {
    const page: CheckResult = { ...ok, status: 'restricted', kind: 'shell' }
    expect(needsReview(page)).toBe(true)
    const browser = { ...ok, kind: 'rendered', responseMs: 2700 }
    expect(healthUpdate(site, { page, browser }, 0)).toMatchObject({
      status: 'ok', checkEvidence: { browserKind: 'rendered', browserMs: 2700, pageStatus: 200 },
    })
    expect(healthUpdate(site, { page, browser: { ...page, kind: 'empty', reason: '未显示内容' } }, 0))
      .toMatchObject({ status: 'restricted', checkReason: 'HTTP 200，未显示内容', consecutiveFailures: 0 })
  })

  it('跳到首页不等于原页正常，缺少首页复核时也不计失败', () => {
    const home = { ...ok, usedUrl: 'https://example.test/', redirected: true }
    for (const facts of [{ page: home }, { page: failure, browser: home }]) {
      expect(healthUpdate(site, facts, 0)).toMatchObject({ status: 'ok', consecutiveFailures: 0 })
    }
    expect(healthUpdate(site, { page: { ...home, kind: 'login' } }, 0).status).toBe('ok')
  })

  it('首页成功证明网站存活，保留原链接 404', () => {
    expect(healthUpdate(site, { page: missing, home: ok }, 0)).toMatchObject({
      status: 'ok', consecutiveFailures: 0, checkEvidence: { pageStatus: 404, reachable: true },
    })
  })

  it('普通复核 200 不能覆盖明确的软 404', () => {
    const page = { ...missing, httpStatus: 200, kind: 'soft404' }
    expect(healthUpdate(site, { page, browser: ok }, 0).status).toBe('restricted')
  })

  it('不复核限流，不把未完成复核计入连续失败', () => {
    expect(needsReview({ ...ok, status: 'restricted', kind: 'rate', httpStatus: 429 })).toBe(false)
    const browser: CheckResult = { usedUrl: url, status: 'restricted', kind: 'unverified' }
    expect(healthUpdate(site, { page: failure, home: failure, browser }, 0))
      .toMatchObject({ status: 'restricted', consecutiveFailures: 0 })
  })
})
