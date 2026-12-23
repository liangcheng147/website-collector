const DEFAULT_PORTS: Record<string, string> = { http: '80', https: '443', ws: '80', wss: '443', ftp: '21' }

/** 国际化域名转 punycode；ASCII 主机仅小写，IPv6 原样。 */
function normalizeHost(host: string): string {
  const ascii = Array.from(host).every((ch) => ch.charCodeAt(0) <= 0x7f)
  if (!host || host.startsWith('[') || ascii) return host.toLowerCase()
  try {
    return new URL(`http://${host}/`).hostname.toLowerCase()
  } catch {
    return host.toLowerCase()
  }
}

/** 旧版破坏性归一化仅用于历史调用；重复判定请用 urlKeys/classifyUrlPair。 */
export function normalizeUrl(raw: string): string {
  const trimmed = (raw ?? '').trim()
  const hashIdx = trimmed.indexOf('#')
  const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(beforeHash)
  if (!schemeMatch) return beforeHash.toLowerCase().replace(/\/+$/, '')
  const scheme = schemeMatch[1].toLowerCase()
  let rest = beforeHash.slice(schemeMatch[0].length)
  let query = ''
  const qIdx = rest.indexOf('?')
  if (qIdx >= 0) {
    query = rest.slice(qIdx)
    rest = rest.slice(0, qIdx)
    if (query === '?') query = ''
  }
  const slashIdx = rest.indexOf('/')
  let authority = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest
  const pathRaw = slashIdx >= 0 ? rest.slice(slashIdx) : ''
  const atIdx = authority.lastIndexOf('@')
  if (atIdx >= 0) authority = authority.slice(atIdx + 1)
  let host = authority
  let port = ''
  if (authority.startsWith('[')) {
    const closeIdx = authority.indexOf(']')
    if (closeIdx >= 0) {
      host = authority.slice(0, closeIdx + 1)
      const tail = authority.slice(closeIdx + 1)
      if (tail.startsWith(':')) port = tail.slice(1)
    }
  } else {
    const colonIdx = authority.lastIndexOf(':')
    if (colonIdx >= 0) { host = authority.slice(0, colonIdx); port = authority.slice(colonIdx + 1) }
  }
  host = normalizeHost(host)
  if (DEFAULT_PORTS[scheme] === port) port = ''
  const path = pathRaw.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return `${scheme}://${host}${port ? ':' + port : ''}${path}${query}`
}

const TRACKING_PARAMS = new Set(['fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid'])

function isTrackingParam(name: string): boolean {
  const key = name.toLowerCase()
  return key.startsWith('utm_') || TRACKING_PARAMS.has(key)
}

export interface UrlKeys { exact: string; suspect: string }

/**
 * 保守重复判定：
 * - exact：域名大小写、默认端口、根路径空与 / 视为相同；保留路径大小写、编码、重复斜杠、查询和片段。
 * - suspect：http/https、www/裸域、非根尾斜杠、仅跟踪参数不同；保留业务查询、路径和片段。
 */
export function urlKeys(raw: string): UrlKeys {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { exact: '', suspect: '' }
  let u: URL
  try { u = new URL(trimmed) } catch { return { exact: trimmed.toLowerCase(), suspect: trimmed.toLowerCase() } }
  const scheme = u.protocol.replace(':', '').toLowerCase()
  const host = u.hostname.toLowerCase()
  const port = u.port && DEFAULT_PORTS[scheme] !== u.port ? u.port : ''
  const path = u.pathname || '/'
  const exact = `${scheme}://${host}${port ? ':' + port : ''}${path}${u.search}${u.hash}`
  const suspectHost = host.replace(/^www\./, '')
  const suspectPath = path.length > 1 ? path.replace(/\/+$/, '') : '/'
  const params = [...u.searchParams.entries()]
    .filter(([name]) => !isTrackingParam(name))
    .sort(([a], [b]) => a.localeCompare(b))
  const suspectQuery = params.length ? '?' + new URLSearchParams(params).toString() : ''
  const suspect = `http://${suspectHost}${port ? ':' + port : ''}${suspectPath}${suspectQuery}${u.hash}`
  return { exact, suspect }
}

export type DuplicateClass = 'exact' | 'suspect' | 'distinct'

export function classifyUrlPair(a: string, b: string): DuplicateClass {
  const ka = urlKeys(a)
  const kb = urlKeys(b)
  if (!ka.exact || !kb.exact) return 'distinct'
  if (ka.exact === kb.exact) return 'exact'
  if (ka.suspect === kb.suspect) return 'suspect'
  return 'distinct'
}
