import * as api from '../api'
import type { CheckResult, Site } from '../types'
import { homepage, httpCode, isConnectionFailure, isOutage, needsReview, operating, siteEntry, type Observations } from './health'

export type Target = ReturnType<typeof snapshotTarget>
export function checkVersion(site: Site) {
  const facts = site.checkEvidence
  return JSON.stringify([site.status, site.lastCheck, !!site.checkIgnored, site.consecutiveFailures ?? 0,
    facts?.kind, facts?.reachable, facts?.firstFailureAt, facts?.lastFailureAt, site.checkHistory?.length ?? 0])
}
export function snapshotTarget(site: Site) {
  return { site, url: site.url, id: site.id, lastCheck: site.lastCheck, evidence: site.checkEvidence,
    version: checkVersion(site), applied: undefined as Site['checkEvidence'] }
}

interface Controls {
  retryCount: number
  concurrency: number
  active(target: Target): boolean
  stopped(): boolean
  paused(): boolean
  offline(): void
  pending(delta: number): void
  finish(targets: Target[], results: Observations): Promise<void>
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Each host has a sequential lane. Browser verification has its own single slot
 * and does not hold an HTTP worker while waiting. All caches expire with the run. */
export async function runHealthQueue(targets: Target[], control: Controls) {
  const hosts = new Map<string, Map<string, Target[]>>()
  for (const item of targets) {
    let host = item.url
    let key = item.url
    try {
      const parsed = new URL(item.url)
      host = parsed.hostname
      key = parsed.href
    } catch { /* the backend handles invalid URLs */ }
    let requests = hosts.get(host)
    if (!requests) hosts.set(host, requests = new Map())
    let bucket = requests.get(key)
    if (!bucket) requests.set(key, bucket = [])
    bucket.push(item)
  }

  const cache = new Map<string, CheckResult>()
  let verification = Promise.resolve()
  let connection: Promise<boolean> | null = null
  let checkedAt = -Infinity
  const failedHosts = new Set<string>()
  const connected = async (force = false) => {
    if (!force && !connection && Date.now() - checkedAt < 5000) return !control.stopped()
    connection ??= api.checkConnectivity().catch(() => false)
    const ok = await connection
    checkedAt = Date.now()
    connection = null
    if (!ok) control.offline()
    return ok
  }
  const attempts = new Map<string, number>()
  const limitedHosts = new Set<string>()
  function backoff(result: CheckResult) {
    if (!result.retryAfter) return 0
    const value = result.retryAfter.trim()
    const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
    return Math.max(0, ms || 0)
  }
  async function request(key: string, url: string, active: () => boolean) {
    while (control.paused() && !control.stopped()) await delay(100)
    if (control.stopped() || !active()) throw new Error('检测已停止')
    const hit = cache.get(key)
    if (hit) return hit
    let result = await api.checkSiteOnce(url)
    attempts.set(key, 1)
    for (let n = 0; n < control.retryCount && isOutage(result); n++) {
      if (control.stopped() || !active() || backoff(result) > 5000) break
      let remaining = Math.max(backoff(result), result.kind ? Math.min(2000, 400 * (n + 1)) : 0)
      while (remaining > 0 && !control.stopped() && active()) {
        await delay(Math.min(remaining, 100))
        remaining -= 100
      }
      while (control.paused() && !control.stopped()) await delay(100)
      if (control.stopped() || !active()) throw new Error('检测目标已变化')
      result = await api.checkSiteOnce(url, true)
      attempts.set(key, n + 2)
    }
    if (httpCode(result) === 429 || backoff(result) > 0) limitedHosts.add(new URL(url).hostname)
    cache.set(key, result)
    return result
  }

  // A lane waits for its own review before making another request to that host.
  const waiting: (() => void)[] = []
  let slots = control.concurrency
  async function lane(host: string, requests: Map<string, Target[]>) {
    const reviews = new Map<string, CheckResult>()
    const pending: { group: Target[], facts: Observations, entry: string }[] = []
    const healthy = new Set<string>()
    const review = async (key: string, url: string) => {
      const hit = reviews.get(key)
      if (hit) return hit
      const result = await api.verifySiteWebview(url)
      if (result) {
        reviews.set(key, result)
        if (httpCode(result) === 429 || backoff(result)) limitedHosts.add(host)
      }
      return result
    }
    for (const [key, group] of requests) {
      if (control.stopped()) return
      const active = () => group.some(control.active)
      const url = group[0].url
      const root = homepage(url)
      const entry = siteEntry(url) ?? key
      if (slots > 0) slots--
      else await new Promise<void>(resolve => waiting.push(resolve))
      let page: CheckResult
      let home: CheckResult | undefined
      try {
        if (limitedHosts.has(host) && !cache.has(key)) continue
        page = await request(key, url, active)
        if (isConnectionFailure(page) || page.kind === 'proxy' || page.kind === 'tls') {
          failedHosts.add(host)
          if (failedHosts.size >= 3 && !control.stopped()) {
            failedHosts.clear()
            if (!(await connected(true))) return
          }
        } else if (page.status === 'ok' || httpCode(page)) {
          failedHosts.clear()
        }
        if (root && !control.stopped() && !limitedHosts.has(host) &&
            (needsReview(page) || (page.status === 'ok' && !operating(url, page)))) {
          home = await request(root, root, active)
        }
      } catch {
        // IPC errors and client failures are not evidence about a remote site.
        continue
      } finally {
        const release = waiting.shift()
        if (release) release()
        else slots++
      }
      const facts: Observations = {
        page, home, attempts: attempts.get(key), homeAttempts: root ? attempts.get(root) : undefined,
      }
      const wantsReview = needsReview(page) || page.status === 'ok' && !operating(url, page)
      if (wantsReview && !operating(url, home) && !healthy.has(entry) &&
          active() && !control.stopped() && !limitedHosts.has(host)) {
        control.pending(group.length)
        verification = verification.then(async () => {
          while (control.paused() && !control.stopped()) await delay(100)
          if (control.stopped() || !active()) return
          if (isOutage(page) && !(await connected())) return
          if (root && home && active() && !control.stopped()) facts.homeBrowser = await review(root, root)
          while (control.paused() && !control.stopped()) await delay(100)
          if (!control.stopped() && active() && !limitedHosts.has(host) && !operating(url, facts.homeBrowser)) {
            facts.browser = await review(key, url)
          }
        }).catch(() => { /* engine failure is inconclusive */ })
        await verification
        control.pending(-group.length)
      }
      if (wantsReview && control.stopped()) return
      if (!active()) continue
      if (isOutage(page) && isOutage(facts.browser) && !(await connected())) return
      // Publish unambiguous successes immediately for progress and checkpoints.
      // Defer negative results until later URLs of the same site can contradict them.
      if (operating(url, page) || operating(url, home)) {
        healthy.add(entry)
        await control.finish(group, facts)
      } else {
        if ((operating(url, facts.browser) && !['parked', 'closed', 'soft404'].includes(page.kind ?? '')) ||
            (operating(url, facts.homeBrowser) && !['parked', 'closed', 'soft404'].includes(home?.kind ?? ''))) {
          healthy.add(entry)
        }
        pending.push({ group, facts, entry })
      }
    }
    for (const { group, facts, entry } of pending) {
      if (control.stopped()) return
      await control.finish(group, { ...facts, sibling: healthy.has(entry) })
    }
  }
  await Promise.all([...hosts].map(([host, requests]) => lane(host, requests)))
}
