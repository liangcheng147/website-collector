import * as api from '../api'

/**
 * favicon 读取队列：可视区优先、并发受限、失败退避、缓存复用。
 * - 同一本地路径只读一次；失败按 TTL 退避，避免每帧重试；
 * - 页面隐藏时不发起读取，回到可见后再继续；
 * - `clearFaviconCache` 在换库/恢复后调用，避免旧路径命中新库。
 */
const MAX_CONCURRENT = 6
const FAILURE_BACKOFF_MS = 30_000
const CACHE_LIMIT = 512

const cache = new Map<string, Promise<string | null>>()
const failures = new Map<string, number>()
const queue: Array<() => void> = []
let active = 0

function next() {
  if (document.visibilityState === 'hidden') return
  const job = queue.shift()
  if (!job) return
  job()
}

function release() {
  active = Math.max(0, active - 1)
  next()
}

function run(task: () => Promise<string | null>): Promise<string | null> {
  if (document.visibilityState === 'hidden') {
    // 隐藏时排队，可见后再执行；避免最小化时继续占用 IPC
    return new Promise(resolve => {
      queue.push(() => {
        run(task).then(resolve)
      })
    })
  }
  if (active >= MAX_CONCURRENT) {
    return new Promise(resolve => {
      queue.push(() => {
        run(task).then(resolve)
      })
    })
  }
  active++
  return task().finally(release)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') {
      // 恢复可见后按队列顺序放行
      while (active < MAX_CONCURRENT && queue.length) next()
    }
  })
}

/**
 * 把本地缓存的 favicon 路径读成 base64 data URL，供 `<img>` 直接加载。
 * 进程内按路径缓存，避免每行重复 IPC；失败静默返回 null 并短暂退避。
 */
export function faviconDataUrl(path: string): Promise<string | null> {
  const hit = cache.get(path)
  if (hit) return hit
  const failedAt = failures.get(path)
  if (failedAt && Date.now() - failedAt < FAILURE_BACKOFF_MS) return Promise.resolve(null)
  const task = run(() => api.readFavicon(path))
    .then(value => {
      if (!value) {
        failures.set(path, Date.now())
        cache.delete(path)
      }
      return value
    })
    .catch(() => {
      failures.set(path, Date.now())
      cache.delete(path)
      return null
    })
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(path, task)
  return task
}

/** 换库、恢复或清理图标后调用，丢弃旧缓存与退避记录。 */
export function clearFaviconCache(): void {
  cache.clear()
  failures.clear()
  queue.length = 0
}

/** 当前排队/进行中的读取数量，供测试与诊断。 */
export function faviconQueueSize(): number {
  return queue.length + active
}