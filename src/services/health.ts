import type { CheckEvidence, CheckResult, Site, SiteStatus } from '../types'

export const statusLabels: Record<SiteStatus, string> = {
  ok: '正常', unknown: '待检测', restricted: '待确认', suspect: '待确认', error: '页面异常', dead: '失效',
}

export function httpCode(result?: CheckResult) {
  return result?.httpStatus ?? (Number(result?.reason?.match(/\bHTTP\s+(\d{3})\b/i)?.[1]) || null)
}

export function isConnectionFailure(result: CheckResult) {
  return result.status === 'dead' && !httpCode(result)
}

export function homepage(url: string) {
  try {
    const parsed = new URL(url)
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return null
    if (parsed.pathname === '/' && !parsed.search) return null
    return parsed.origin + '/'
  } catch { return null }
}

function preferBrowser(page: CheckResult) {
  return isConnectionFailure(page) || ['denied', 'server', 'shell', 'redirect', 'transport', 'challengePending'].includes(page.kind ?? '')
}

export function needsReview(page: CheckResult) {
  return preferBrowser(page) || page.kind === 'soft404'
}

export interface Observations {
  page: CheckResult
  home?: CheckResult
  browser?: CheckResult
}

const HALF_HOUR = 30 * 60_000
const DAY = 24 * 60 * 60_000

function fellBackToHome(original: string, result: CheckResult) {
  if (!result.redirected || !homepage(original) || !['page', 'rendered'].includes(result.kind ?? '')) return false
  try {
    const end = new URL(result.usedUrl)
    return end.pathname === '/' && !end.search && !end.hash
  } catch { return false }
}

// No failure counter is trusted without the two timestamps from the current policy.
// The latest observation and last counted failure are intentionally independent.
export function healthUpdate(site: Site, { page, home, browser }: Observations, now: number) {
  const at = new Date(now).toISOString()
  const code = httpCode(page)
  const homeCode = httpCode(home)
  const browserCode = httpCode(browser)
  const homeReachable = !!homeCode && homeCode !== 407
  const evidence: CheckEvidence = {
    kind: page.kind ?? 'legacy', reachable: null,
    pageStatus: code, homepageStatus: homeCode, browserStatus: browserCode,
    browserKind: browser?.kind, browserMs: browser?.responseMs, browserRedirected: browser?.redirected,
    browserReason: browser?.reason, redirected: !!page.redirected,
  }
  let count = 0
  let status: SiteStatus = 'restricted'
  let reason = page.reason || '无法确认'
  const failed = isConnectionFailure(page)
  // A generic browser 200 cannot disprove a soft 404 served with HTTP 200.
  const verifiedGate = page.kind === 'soft404' && ['login', 'challenge', 'membership'].includes(browser?.kind ?? '')
  const success = browser?.status === 'ok' && preferBrowser(page) ? browser : page
  if (success.status === 'ok' && fellBackToHome(site.url, success)) {
    evidence.reachable = true
    reason = '已跳转到首页，原链接待确认'
  } else if (code === 401 || page.status === 'ok') {
    status = 'ok'
    evidence.reachable = true
    reason = code === 401 ? '需要身份认证' : page.reason ?? ''
  } else if (browser?.status === 'ok' && (preferBrowser(page) || verifiedGate)) {
    status = 'ok'
    evidence.reachable = true
    reason = browser.kind === 'page' || !browser.reason ? '浏览器复核正常' : browser.reason
  } else if (browser?.status === 'error' && preferBrowser(page)) {
    status = 'error'
    evidence.reachable = home?.status === 'ok' ? true : null
    reason = '浏览器复核：' + (browser.reason || '页面异常')
    if (evidence.reachable) reason += '，首页可访问'
  } else if (browser?.kind === 'challengePending' ||
      (page.kind === 'challengePending' && ![407, 429].includes(browserCode ?? 0))) {
    reason = '疑似安全验证，尚未确认'
    if (home?.status === 'ok') evidence.reachable = true
  } else if (!failed && preferBrowser(page)) {
    reason = (code ? 'HTTP ' + code + '，' : '') + (browser?.status === 'restricted' && browser.reason
      ? browser.reason : '原链接待确认')
    if (home?.status === 'ok') evidence.reachable = true
  } else if (page.status === 'error' || (code && code >= 400 && ![403, 407, 429].includes(code))) {
    status = 'error'
    if (code === 404 || code === 410) reason = code === 404 ? '页面不存在' : '页面已删除'
    if (home?.status === 'ok') reason += '，首页可访问'
    evidence.reachable = home?.status === 'ok' ? true : null
  } else if (failed && homeReachable) {
    reason = home?.status === 'ok' ? '首页可访问，原链接待确认' : '首页有响应，原链接待确认'
    evidence.reachable = home?.status === 'ok' ? true : null
  } else if (failed && browser && isConnectionFailure(browser) &&
      (home ? isConnectionFailure(home) : !homepage(site.url))) {
    const first = Date.parse(site.checkEvidence?.firstFailureAt ?? '')
    const last = Date.parse(site.checkEvidence?.lastFailureAt ?? '')
    const previous = site.consecutiveFailures ?? 0
    const valid = previous > 0 && first <= last && last <= now
    const advance = !valid || now - last >= HALF_HOUR
    const elapsed = valid ? now - first : 0
    count = valid ? previous + Number(advance) : 1
    // A rapid recheck cannot promote a prior observation across the 24h threshold.
    const dead = count >= 3 && elapsed >= DAY && (advance || site.status === 'dead')
    status = dead ? 'dead' : 'suspect'
    evidence.firstFailureAt = valid ? site.checkEvidence!.firstFailureAt : at
    evidence.lastFailureAt = advance ? at : site.checkEvidence!.lastFailureAt
    evidence.reachable = dead ? false : null
    reason = dead ? '持续无法连接' : page.reason || '连接失败'
  } else if (failed) {
    reason = browser?.reason || home?.reason || '浏览器复核未完成'
  }
  const provider = browser?.challengeProvider ?? page.challengeProvider
  if (status === 'ok' && provider && (browser?.kind === 'challenge' || page.kind === 'challenge')) {
    evidence.challengeProvider = provider
  }
  const responseMs = page.responseMs ?? browser?.responseMs ?? null
  return {
    status, lastCheck: at, checkReason: reason || null, checkEvidence: evidence, responseMs,
    consecutiveFailures: count, failures: count,
    entry: { at, status, reason: reason || null, httpStatus: code, responseMs },
  }
}
