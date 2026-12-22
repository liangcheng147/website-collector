// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import type { AppData, Site } from '../types'
import type { CsvRow } from '../api'
import { planCsvImport } from './importPlan'

function site(over: Partial<Site> = {}): Site {
  return {
    id: 's1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [],
    status: 'ok', lastCheck: null, note: '', ...over,
  }
}
function data(sites: Site[] = [], categories: AppData['categories'] = []): AppData {
  return { version: 1, categories, sites, recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] }
}
function row(over: Partial<CsvRow> = {}): CsvRow {
  return {
    id: 'r1', sourceLine: 2, name: 'A', url: 'https://a.dev', category: '',
    tags: [], note: '', starred: false, valid: true, duplicate: false, duplicateKind: null, error: null, ...over,
  }
}
let seq = 0
const idGen = () => `id_${++seq}`

describe('planCsvImport', () => {
  it('skip keeps the existing site and skips an exact duplicate', () => {
    const plan = planCsvImport(data([site({ name: 'Old' })]), [row({ name: 'New' })], new Set(['r1']), 'skip', null, idGen)
    expect(plan.added).toBe(0)
    expect(plan.skipped).toBe(1)
    expect(plan.data.sites).toHaveLength(1)
    expect(plan.data.sites[0].name).toBe('Old')
  })

  it('smart fills empty fields and merges tags and different notes', () => {
    const plan = planCsvImport(
      data([site({ name: '', note: 'old', tags: ['x'] })]),
      [row({ name: 'New', note: 'new', tags: ['y'], starred: true })],
      new Set(['r1']), 'smart', null, idGen,
    )
    expect(plan.updated).toBe(1)
    expect(plan.data.sites[0].name).toBe('New')
    expect(plan.data.sites[0].note).toBe('old\nnew')
    expect(plan.data.sites[0].tags).toEqual(['x', 'y'])
    expect(plan.data.sites[0].starred).toBe(true)
  })

  it('incoming updates only fields provided by the source', () => {
    const plan = planCsvImport(
      data([site({ name: 'Old', note: 'old', tags: ['x'], starred: false })]),
      [row({ name: 'New', note: '', tags: [], starred: true })],
      new Set(['r1']), 'incoming', null, idGen,
    )
    expect(plan.data.sites[0].name).toBe('New')
    expect(plan.data.sites[0].note).toBe('old')
    expect(plan.data.sites[0].tags).toEqual(['x'])
    expect(plan.data.sites[0].starred).toBe(true)
  })

  it('keep-both adds a second site', () => {
    const plan = planCsvImport(data([site()]), [row()], new Set(['r1']), 'keep-both', null, idGen)
    expect(plan.keptBoth).toBe(1)
    expect(plan.data.sites).toHaveLength(2)
  })

  it('skips a suspect duplicate until it is confirmed', () => {
    const current = data([site({ url: 'https://a.dev' })])
    const incoming = [row({ url: 'https://www.a.dev' })]
    const blocked = planCsvImport(current, incoming, new Set(['r1']), 'skip', null, idGen)
    expect(blocked.suspect).toBe(1)
    expect(blocked.added).toBe(0)
    expect(blocked.entries[0].conflict).toBe('suspect')
    const confirmed = planCsvImport(current, incoming, new Set(['r1']), 'skip', null, idGen, new Set(['r1']))
    expect(confirmed.added).toBe(1)
    expect(confirmed.data.sites).toHaveLength(2)
  })

  it('leaves data unchanged when there are zero valid items', () => {
    const plan = planCsvImport(data([site()]), [row({ valid: false, error: '无效网址' })], new Set(['r1']), 'smart', null, idGen)
    expect(plan.invalid).toBe(1)
    expect(plan.added).toBe(0)
    expect(plan.data.sites).toHaveLength(1)
  })

  it('uses the target category instead of the row path', () => {
    const categories = [{ id: 'c1', name: '目标', children: [] }]
    const plan = planCsvImport(data([], categories), [row({ category: '开发/前端' })], new Set(['r1']), 'skip', 'c1', idGen)
    expect(plan.data.sites[0].categoryId).toBe('c1')
  })

  it('skips unselected rows', () => {
    const plan = planCsvImport(data(), [row()], new Set(), 'skip', null, idGen)
    expect(plan.added).toBe(0)
    expect(plan.entries[0].action).toBe('skip')
  })
})
