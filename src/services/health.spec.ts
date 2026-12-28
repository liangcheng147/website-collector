import { describe, expect, it } from 'vitest'
import type { CheckResult, Site } from '../types'
import { healthUpdate, needsReview } from './health'

const url = 'https://example.test/path'
const site: Site = { id: 'a', name: 'A', url, status: 'unknown', note: '', categoryId: null, lastCheck: null, tags: [] }
const failure: CheckResult = { usedUrl: url, status: 'dead', kind: 'timeout' }
const ok: CheckResult = { usedUrl: url, status: 'ok', kind: 'page', httpStatus: 200 }
const missing: CheckResult = { usedUrl: url, status: 'error', kind: 'missing', httpStatus: 404 }

describe('存活判定边界', () => {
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
