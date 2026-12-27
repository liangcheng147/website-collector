export type Config = { port: number; key: string; connectionId?: string }
export type Category = { id: string; name: string; children: Category[] }
export type Site = {
  id?: string
  name: string
  categoryId: string | null
  tags: string[]
  note: string
  starred: boolean
}
export type Lookup = {
  scope: string
  revision: string
  matches: Site[]
  categories: Category[]
  tags: string[]
}
export type SaveResult = { id: string; result: 'created' | 'updated'; categoryId: string | null }
export type Entry = { url: string; title: string; selection?: string; icon?: string }
export type Recent = { categories: string[]; tags: string[] }

export const CONNECTION_CHANGED = -1
export const errors: Record<number, string> = {
  [CONNECTION_CHANGED]: '其他窗口已修改连接设置。请复制需要保留的输入后重新打开扩展，或在连接设置中重新配对。',
  0: '未连接到归集，请先启动客户端并开启浏览器集成。',
  401: '通信密钥无效，请在连接设置中更新。',
  403: '客户端拒绝连接，请确认使用归集扩展。',
  409: '收藏库已变化，输入已保留。请核对后再保存。',
  413: '提交内容过长，请精简后重试。',
  422: '请检查网址、名称、分类是否重名或备注是否过长。',
  500: '保存失败，请检查收藏库是否可写。',
  503: '收藏库暂不可用，请在客户端中检查数据目录。',
  504: '请求超时，请重新核对保存结果。',
  505: '服务版本不兼容，请检查端口及归集版本。',
}
export function address(c: Config) {
  if (!Number.isInteger(c.port) || c.port < 1024 || c.port > 65535 || !c.key.trim()) throw 422
  return 'http://127.0.0.1:' + c.port + '/v1/'
}
export async function api<T>(
  c: Config,
  route: 'status' | 'lookup' | 'focus' | 'save',
  data?: unknown,
): Promise<T> {
  const url = address(c) + route
  const headers: Record<string, string> = { Authorization: 'Bearer ' + c.key }
  if (data) headers['Content-Type'] = 'application/json'
  try {
    const res = await fetch(url, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data ? JSON.stringify(data) : undefined,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(route === 'save' ? 14000 : 4500),
    })
    if (!res.ok) throw res.status
    const result = await res.json()
    if (route === 'status' && (result.service !== 'guiji' || result.version !== 1)) throw 505
    return result
  } catch (e) {
    if (typeof e === 'number') throw e
    throw e instanceof DOMException && e.name === 'TimeoutError' ? 504 : 0
  }
}
export function target(raw?: string): URL | null {
  try {
    const url = new URL(raw ?? '')
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}
export function recent(values: string[], old: string[]): string[] {
  return [...new Set([...values, ...old])].slice(0, 5)
}
export async function configuration(): Promise<Config> {
  return (await chrome.storage.local.get('connection')).connection || { port: 29120, key: '' }
}
