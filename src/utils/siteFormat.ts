import type { Site } from '../types'

export const TABLE_HEIGHTS = [32, 40, 56] as const
export const DEFAULT_TABLE_HEIGHT = 40
const URL_PATH_LIMIT = 18

/** 仅用于列表展示：隐藏协议、www、查询/锚点和过长路径；打开/复制/搜索/去重仍用原值。 */
function parseHttpUrl(input: string): URL | null {
  try {
    return new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) ? input : `https://${input}`)
  } catch {
    return null
  }
}
export function simplifyUrl(raw: string): string {
  const input = (raw ?? '').trim()
  if (!input) return ''
  const parsed = parseHttpUrl(input)
  if (!parsed) {
    return input
      .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
      .replace(/^www\./i, '')
      .replace(/[?#].*$/, '')
  }
  const host = parsed.host.replace(/^www\./i, '')
  let path = parsed.pathname || ''
  if (path === '/') path = ''
  path = path.replace(/\/+$/, '')
  if (path.length > URL_PATH_LIMIT) path = path.slice(0, URL_PATH_LIMIT - 1) + '…'
  return host + path
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 检测时间：今天/昨天 + 时分，同年月日，跨年日期；缺失/非法显示破折号。 */
export function formatCheckTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86400_000)
  if (diffDays === 0) return `今天 ${time}`
  if (diffDays === 1) return `昨天 ${time}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export function formatCheckTitle(iso: string | null | undefined): string {
  if (!iso) return '尚未检测'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '尚未检测' : d.toLocaleString()
}

/** 从检测原因中取 HTTP 状态码（如 "HTTP 404"），没有则返回 null。 */
export function extractHttpStatus(reason: string | null | undefined): string | null {
  if (!reason) return null
  const m = /\bHTTP\s+(\d{3})\b/i.exec(reason)
  return m ? `HTTP ${m[1]}` : null
}

export function formatResponseMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(Number(ms))) return ''
  return `${Math.round(Number(ms))} ms`
}

export function statusReason(site: Pick<Site, 'checkReason' | 'responseMs'>): string {
  const code = extractHttpStatus(site.checkReason)
  const reason = site.checkReason && !site.checkReason.startsWith('HTTP ') ? site.checkReason : code ?? (site.checkReason || '')
  const ms = formatResponseMs(site.responseMs)
  return [reason, ms].filter(Boolean).join(' · ')
}

export function normalizeTableHeight(value: unknown): number {
  if (value === 48) return 56
  if ((TABLE_HEIGHTS as readonly number[]).includes(Number(value))) return Number(value)
  return DEFAULT_TABLE_HEIGHT
}

export interface StoredTableLayout {
  hidden: string[]
  widths: Record<string, number>
  height: number
}

export function parseStoredTableLayout(raw: string | null): StoredTableLayout {
  const fallback: StoredTableLayout = { hidden: [], widths: {}, height: DEFAULT_TABLE_HEIGHT }
  if (!raw) return fallback
  try {
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object') return fallback
    const hidden = Array.isArray(saved.hidden)
      ? saved.hidden.filter((v: unknown): v is string => typeof v === 'string' && v !== 'name')
      : []
    const widths: Record<string, number> = {}
    if (saved.widths && typeof saved.widths === 'object') {
      for (const [k, v] of Object.entries(saved.widths)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 76 && v <= 600) widths[k] = Math.round(v)
      }
    }
    return { hidden, widths, height: normalizeTableHeight(saved.height) }
  } catch {
    return fallback
  }
}
