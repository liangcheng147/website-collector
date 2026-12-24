import type { AppData, Category, Site } from '../types'
import { urlKeys } from '../utils/url'

export type ImportStrategy = 'skip' | 'smart' | 'incoming' | 'keep-both'
export type ConflictKind = 'none' | 'exact' | 'suspect'

/** CSV 行与 MD/HTML 预览行共用的最小结构，保证两种来源走同一份计划。 */
export interface ImportPlanRow {
  id: string
  name: string
  url: string
  category: string
  tags: string[]
  note: string
  starred: boolean
  valid: boolean
}

export interface ImportPlanEntry {
  rowId: string
  action: 'add' | 'update' | 'keep-both' | 'skip'
  conflict: ConflictKind
  reason: string
}

export interface ImportPlan {
  data: AppData
  entries: ImportPlanEntry[]
  added: number
  updated: number
  keptBoth: number
  skipped: number
  invalid: number
  suspect: number
}

function ensureCategoryPath(data: AppData, path: string, idGen: () => string): string | null {
  const parts = path.split('/').map(s => s.trim()).filter(Boolean)
  if (!parts.length) return null
  let list: Category[] = data.categories
  let parent: Category | null = null
  for (const part of parts) {
    let node = list.find(c => c.name === part)
    if (!node) {
      node = { id: idGen(), name: part, children: [] }
      list.push(node)
    }
    parent = node
    list = node.children
  }
  return parent?.id ?? null
}

function rowToSite(row: ImportPlanRow, categoryId: string | null, now: string, idGen: () => string): Site {
  return {
    id: idGen(), name: row.name, url: row.url, categoryId,
    tags: [...row.tags], note: row.note, starred: row.starred,
    status: 'unknown', lastCheck: null, createdAt: now, updatedAt: now,
  }
}

function smartPatch(existing: Site, row: ImportPlanRow, data: AppData, target: string | null, idGen: () => string): Partial<Site> {
  const patch: Partial<Site> = {}
  if (!existing.name && row.name) patch.name = row.name
  if (!existing.categoryId) patch.categoryId = target ?? ensureCategoryPath(data, row.category, idGen)
  const tags = [...new Set([...existing.tags, ...row.tags])]
  if (tags.length !== existing.tags.length) patch.tags = tags
  if (!existing.note && row.note) patch.note = row.note
  else if (row.note && existing.note && existing.note !== row.note) patch.note = `${existing.note}\n${row.note}`
  if (row.starred && !existing.starred) patch.starred = true
  return patch
}

function incomingPatch(existing: Site, row: ImportPlanRow, data: AppData, target: string | null, idGen: () => string): Partial<Site> {
  const patch: Partial<Site> = {}
  if (row.name) patch.name = row.name
  if (row.category || target) patch.categoryId = target ?? ensureCategoryPath(data, row.category, idGen) ?? existing.categoryId
  if (row.tags.length) patch.tags = [...row.tags]
  if (row.note) patch.note = row.note
  patch.starred = row.starred
  return patch
}

/**
 * 纯合并计划：不写库、不改原数据，按当前勾选和策略重算。
 * 预览与确认共用同一份计划，避免两边计数不一致。
 */
export function planCsvImport(
  current: AppData,
  rows: ImportPlanRow[],
  selected: ReadonlySet<string>,
  strategy: ImportStrategy,
  targetCategory: string | null,
  idGen: () => string,
  confirmedSuspects: ReadonlySet<string> = new Set(),
): ImportPlan {
  const data: AppData = JSON.parse(JSON.stringify(current))
  const entries: ImportPlanEntry[] = []
  let added = 0
  let updated = 0
  let keptBoth = 0
  let skipped = 0
  let invalid = 0
  let suspect = 0
  const now = new Date().toISOString()

  const byExact = new Map<string, Site>()
  const similar = new Set<string>()
  function index(site: Site) {
    const keys = urlKeys(site.url)
    if (!byExact.has(keys.exact)) byExact.set(keys.exact, site)
    similar.add(keys.suspect)
  }
  data.sites.forEach(index)
  for (const row of rows) {
    if (!selected.has(row.id)) {
      entries.push({ rowId: row.id, action: 'skip', conflict: 'none', reason: '未选择' })
      continue
    }
    if (!row.valid) {
      invalid++
      entries.push({ rowId: row.id, action: 'skip', conflict: 'none', reason: '无效网址' })
      continue
    }
    const key = urlKeys(row.url)
    const exact = byExact.get(key.exact)
    if (exact) {
      if (strategy === 'skip') {
        skipped++
        entries.push({ rowId: row.id, action: 'skip', conflict: 'exact', reason: '已存在，跳过' })
        continue
      }
      if (strategy === 'keep-both') {
        data.sites.push(rowToSite(row, targetCategory ?? ensureCategoryPath(data, row.category, idGen), now, idGen))
        keptBoth++
        entries.push({ rowId: row.id, action: 'keep-both', conflict: 'exact', reason: '两者保留' })
        continue
      }
      const patch = strategy === 'smart'
        ? smartPatch(exact, row, data, targetCategory, idGen)
        : incomingPatch(exact, row, data, targetCategory, idGen)
      Object.assign(exact, patch, { updatedAt: now })
      updated++
      entries.push({ rowId: row.id, action: 'update', conflict: 'exact', reason: strategy === 'smart' ? '智能补缺' : '采用导入记录' })
      continue
    }
    const suspectSite = similar.has(key.suspect)
    if (suspectSite && !confirmedSuspects.has(row.id)) {
      suspect++
      entries.push({ rowId: row.id, action: 'skip', conflict: 'suspect', reason: '疑似重复，需确认' })
      continue
    }
    data.sites.push(rowToSite(row, targetCategory ?? ensureCategoryPath(data, row.category, idGen), now, idGen))
    index(data.sites[data.sites.length - 1])
    added++
    entries.push({ rowId: row.id, action: 'add', conflict: suspectSite ? 'suspect' : 'none', reason: suspectSite ? '已确认疑似重复' : '' })
  }

  data.tags = [...new Set([...data.tags, ...data.sites.flatMap(s => s.tags)])]
  return { data, entries, added, updated, keptBoth, skipped, invalid, suspect }
}
