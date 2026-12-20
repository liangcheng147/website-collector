const DEFAULT_PORTS: Record<string, string> = { http: '80', https: '443', ws: '80', wss: '443', ftp: '21' }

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
  host = host.toLowerCase()
  if (DEFAULT_PORTS[scheme] === port) port = ''
  const path = pathRaw.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return `${scheme}://${host}${port ? ':' + port : ''}${path}${query}`
}
