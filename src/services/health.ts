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

// Hosted projects may be independent sites even when their hostname is shared.
const tenantPaths = new Map([
  ['github.com', 2], ['gitlab.com', 2], ['gitee.com', 2], ['bitbucket.org', 2],
  ['medium.com', 1], ['www.notion.so', 1],
])

export function siteEntry(url: string) {
  try {
    const parsed = new URL(url)
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return null
    const parts = parsed.pathname.split('/').filter(Boolean)
    const depth = parsed.hostname === 'www.youtube.com'
      ? (parts[0]?.startsWith('@') ? 1 : ['channel', 'user', 'c'].includes(parts[0]) ? 2 : 0)
      : tenantPaths.get(parsed.hostname) ?? 0
    return parsed.origin + '/' + parts.slice(0, depth).join('/')
  } catch { return null }
}

export function homepage(url: string) {
  const entry = siteEntry(url)
  return entry && new URL(url).href !== entry ? entry : null
}

export function isOutage(result?: CheckResult) {
  if (!result) return false
  return isConnectionFailure(result) || (result.kind === 'server' && (httpCode(result) ?? 0) >= 500)
}

export function needsReview(page: CheckResult) {
  return page.status !== 'ok' && !['proxy', 'invalid', 'rate'].includes(page.kind ?? '') &&
    ![407, 429].includes(httpCode(page) ?? 0)
}

export interface Observations {
  page: CheckResult
  home?: CheckResult
  browser?: CheckResult
  homeBrowser?: CheckResult
  attempts?: number
  homeAttempts?: number
  sibling?: boolean
}

export function belongs(url: string, result?: CheckResult) {
  if (!result) return false
  if (!result.redirected) return true
  const entry = siteEntry(url)
  const end = siteEntry(result.usedUrl)
  if (!entry || !end) return false
  const canonical = (s: string) => s.replace(/^(https?:\/\/)www\./, '$1')
  return canonical(entry) === canonical(end) ||
    canonical(entry).replace(/^http:/, 'https:') === canonical(end)
}

export function operating(url: string, result?: CheckResult) {
  return result?.status === 'ok' && belongs(url, result)
}

const gone = (r?: CheckResult) => r?.kind === 'parked' || r?.kind === 'closed'
const proof = (r?: CheckResult) => ['login', 'challenge', 'access', 'maintenance', 'membership'].includes(r?.kind ?? '')

export function healthUpdate(site: Site, observations: Observations, now: number) {
  const { page, home, browser, homeBrowser, sibling, attempts = 1, homeAttempts = 0 } = observations
  const url = site.url
  const root = homepage(url)
  const at = new Date(now).toISOString()
  const code = httpCode(page)
  const trustedEntry = site.checkEvidence?.trustedEntry
  const redirect = [browser, page, homeBrowser, home].find(r => r?.redirected &&
    r.status === 'ok' && !belongs(url, r))
  const redirectEntry = redirect ? siteEntry(redirect.usedUrl) : null
  const verified = (r?: CheckResult) => operating(url, r) ||
    (!!trustedEntry && r?.status === 'ok' && r.redirected && siteEntry(r.usedUrl) === trustedEntry)
  const evidence: CheckEvidence = {
    trustedEntry, redirectEntry,
    kind: page.kind ?? 'legacy', reachable: null, verdict: 'incomplete',
    pageStatus: code, pageReason: page.reason, redirected: !!page.redirected,
    homepageStatus: httpCode(home), homepageKind: home?.kind,
    browserStatus: httpCode(browser), browserKind: browser?.kind, browserMs: browser?.responseMs,
    browserRedirected: browser?.redirected, browserReason: browser?.reason, browserEngine: browser?.engine,
    homepageBrowserKind: homeBrowser?.kind, homepageBrowserStatus: httpCode(homeBrowser),
    homepageBrowserReason: homeBrowser?.reason, homepageEngine: homeBrowser?.engine,
    attempts, homepageAttempts: homeAttempts,
  }
  const entry = root ? home : page
  const rendered = root ? homeBrowser : browser
  const confirmedGone = gone(rendered) && entry?.kind === rendered?.kind &&
    belongs(url, entry) && belongs(url, rendered)
  const own = [page, browser].find(r => verified(r) &&
    (r === page || proof(r) || (page.kind !== 'soft404' && !gone(page))))
  const landing = [home, homeBrowser].find(r => verified(r) &&
    (r === home || proof(r) || (home?.kind !== 'soft404' && !gone(home))))
  const live = own ?? landing
  const exhausted = (http: CheckResult | undefined, review: CheckResult | undefined, tries: number) =>
    tries > 1 && isOutage(http) && isOutage(review) && belongs(url, http) && belongs(url, review)
  const outage = exhausted(page, browser, attempts) && (!root || exhausted(home, homeBrowser, homeAttempts))
  const uncertain = [browser, homeBrowser, home, page].find(r => r?.status === 'restricted' && r.reason)
  let reason = uncertain?.reason ?? page.reason ?? '原站状态未确认'
  const previous = site.status === 'dead' || site.status === 'ok'
  let status: SiteStatus = previous ? site.status : 'restricted'
  const linked = root && own?.redirected && !homepage(own.usedUrl)
  if ((live || sibling) && confirmedGone) {
    reason = '停运信息与同站内容冲突，请核实网站身份'
  } else if (live || sibling) {
    status = 'ok'
    evidence.verdict = 'live'
    evidence.reachable = true
    if (live?.challengeProvider) evidence.challengeProvider = live.challengeProvider
    if (!own) {
      const detail = code ? 'HTTP ' + code : page.reason ?? '访问异常'
      reason = (landing ? '首页可访问' : '同站其他页面可访问') + '，原链接 ' + detail
    } else if (trustedEntry && redirectEntry === trustedEntry) reason = '已跳转到确认过的新站'
    else if (linked && !proof(own)) reason = '已跳转到网站首页'
    else reason = own.reason ?? (own === browser ? '浏览器复核正常' : '')
    if (page.kind === 'tls') reason = '证书或加密连接异常，' + (reason || '已确认网站可用')
  } else if (confirmedGone || outage) {
    status = 'dead'
    evidence.verdict = confirmedGone ? 'gone' : 'outage'
    evidence.reachable = false
    reason = confirmedGone ? (rendered?.kind === 'closed' ? '已确认原站停止运营' : '原站已被域名停放或出售页取代')
      : '推定失效，原站复核及重试均失败' + (code ? '（HTTP ' + code + '）' : '')
  } else if ([page, home, browser, homeBrowser].some(r => r?.redirected && !belongs(url, r))) {
    reason = '跳转到其他网站，原站身份未确认'
  } else if (uncertain?.kind === 'challengePending') reason = '疑似安全验证，尚未确认'
  else if (uncertain && code && uncertain !== page) reason = 'HTTP ' + code + '，' + reason
  else if (isOutage(page) && !uncertain) reason = '未取得完整的全站故障证据'
  evidence.confirmedAt = evidence.verdict === 'incomplete'
    ? (previous ? site.checkEvidence?.confirmedAt ?? site.lastCheck : null) : at
  if (previous && evidence.verdict === 'incomplete') reason = '沿用上次结论 · ' + reason
  const count = evidence.verdict === 'outage' || evidence.verdict === 'gone' ? 1 : 0
  const responseMs = page.responseMs ?? browser?.responseMs ?? null
  return {
    status, lastCheck: at, checkReason: reason || null, checkEvidence: evidence, responseMs,
    consecutiveFailures: count, failures: count,
    entry: { at, status: evidence.verdict === 'incomplete' ? 'restricted' as const : status,
      reason: reason || null, httpStatus: code, responseMs },
  }
}
