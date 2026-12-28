import * as api from '../api'
import type { CheckResult, Site } from '../types'
import { homepage, httpCode, isConnectionFailure, needsReview, type Observations } from './health'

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
  async function request(key: string, url: string, active: () => boolean) {
    while (control.paused() && !control.stopped()) await delay(100)
    if (control.stopped() || !active()) throw new Error('检测已停止')
    const hit = cache.get(key)
    if (hit) return hit
    let result = await api.checkSiteOnce(url)
    for (let n = 0; n < control.retryCount && isConnectionFailure(result); n++) {
      if (control.stopped()) break
      if (result.kind) await delay(Math.min(2000, 400 * (n + 1)))
      while (control.paused() && !control.stopped()) await delay(100)
      if (control.stopped() || !active()) throw new Error('检测目标已变化')
      result = await api.checkSiteOnce(url)
    }
    cache.set(key, result)
    return result
  }

  // A lane waits for its own review before making another request to that host.
  const waiting: (() => void)[] = []
  let slots = control.concurrency
  async function lane(host: string, requests: Map<string, Target[]>) {
    let limited = false
    for (const [key, group] of requests) {
      if (control.stopped()) return
      const active = () => group.some(control.active)
      const url = group[0].url
      if (slots > 0) slots--
      else await new Promise<void>(resolve => waiting.push(resolve))
      let page: CheckResult
      let home: CheckResult | undefined
      try {
        if (limited && !cache.has(key)) continue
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
        limited ||= httpCode(page) === 429
        const root = homepage(url)
        if (root && !control.stopped() && (isConnectionFailure(page) || page.status === 'error')) {
          home = await request(root, root, active)
          limited ||= httpCode(home) === 429
        }
      } catch {
        // IPC errors and client failures are not evidence about a remote site.
        continue
      } finally {
        const release = waiting.shift()
        if (release) release()
        else slots++
      }
      let browser: CheckResult | undefined
      if (needsReview(page) && active() && !control.stopped() && !limited) {
        control.pending(group.length)
        verification = verification.then(async () => {
          while (control.paused() && !control.stopped()) await delay(100)
          if (control.stopped()) return
          if (isConnectionFailure(page) && !(await connected())) return
          if (!control.stopped() && active()) {
            browser = await api.verifySiteWebview(url)
            limited ||= httpCode(browser) === 429
          }
        }).catch(() => { /* the verdict will remain uncertain */ })
        await verification
        control.pending(-group.length)
      }
      if (needsReview(page) && control.stopped()) return
      if (isConnectionFailure(page) && browser && isConnectionFailure(browser) && !(await connected())) return
      await control.finish(group, { page, home, browser })
    }
  }
  await Promise.all([...hosts].map(([host, requests]) => lane(host, requests)))
}
