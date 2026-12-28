import { describe, expect, it } from 'vitest'
import type { CheckResult, Site } from '../types'
import { healthUpdate, needsReview } from './health'

const url = 'https://example.test/path'
const site: Site = { id: 'a', name: 'A', url, status: 'unknown', note: '', categoryId: null, lastCheck: null, tags: [] }
const failure: CheckResult = { usedUrl: url, status: 'dead', kind: 'timeout' }
const ok: CheckResult = { usedUrl: url, status: 'ok', kind: 'page', httpStatus: 200 }
const missing: CheckResult = { usedUrl: url, status: 'error', kind: 'missing', httpStatus: 404 }

describe('存活判定边界', () => {
  it('疑似验证先复核，明确验证记录服务商，证据不足不累计失效', () => {
    const page: CheckResult = { ...ok, kind: 'challengePending', status: 'restricted', httpStatus: 403 }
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
    expect(healthUpdate(site, { page, browser: missing }, 0).status).toBe('error')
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
    for (const facts of [{ page: home }, { page: failure, browser: home }, { page: failure, browser: failure }]) {
      expect(healthUpdate(site, facts, 0)).toMatchObject({ status: 'restricted', consecutiveFailures: 0 })
    }
    expect(healthUpdate(site, { page: { ...home, kind: 'login' } }, 0).status).toBe('ok')
  })

  it('首页成功不能覆盖原链接 404', () => {
    expect(healthUpdate(site, { page: missing, home: ok }, 0)).toMatchObject({
      status: 'error', consecutiveFailures: 0, checkEvidence: { reachable: true },
    })
  })

  it('普通复核 200 不能覆盖明确的软 404', () => {
    const page = { ...missing, httpStatus: 200, kind: 'soft404' }
    expect(healthUpdate(site, { page, browser: ok }, 0).status).toBe('error')
  })

  it('不复核限流，不把未完成复核计入连续失败', () => {
    expect(needsReview({ ...ok, status: 'restricted', kind: 'rate', httpStatus: 429 })).toBe(false)
    const browser: CheckResult = { usedUrl: url, status: 'restricted', kind: 'unverified' }
    expect(healthUpdate(site, { page: failure, home: failure, browser }, 0))
      .toMatchObject({ status: 'restricted', consecutiveFailures: 0 })
  })
})
