import type { Site, View } from '../types'

export function matchesSearch(site: Site, category: string, words: string[]) {
  const text = [site.name, site.url, category, site.note, ...site.tags].join(' ').toLowerCase()
  return words.every(word => text.includes(word))
}

export function activityView(sites: Site[], kind: View['kind']) {
  const recent = (a: Site, b: Site) => (b.lastVisit ?? '').localeCompare(a.lastVisit ?? '')
  switch (kind) {
    case 'stars': return sites.filter(s => s.starred)
    case 'recent': return sites.filter(s => s.lastVisit).sort(recent)
    case 'frequent': return sites.filter(s => s.visits).sort((a,b) => (b.visits ?? 0) - (a.visits ?? 0) || recent(a,b))
    case 'new': return sites.filter(s => s.createdAt).sort((a,b) => b.createdAt!.localeCompare(a.createdAt!))
    case 'idle': {
      const cutoff = Date.now() - 90 * 86400_000
      return sites.filter(s => Date.parse(s.lastVisit || s.createdAt || '') < cutoff)
    }
    default: return [...sites]
  }
}
