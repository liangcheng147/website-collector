// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from './app'
import * as api from '../api'
import type { AppData, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
  createBackup: vi.fn().mockResolvedValue({ path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1 }),
}))

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return { categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '', ...partial }
}
function data(sites: Site[]): AppData {
  return { version: 1, categories: [], sites, recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] }
}

describe('阶段 05 重复链接', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(api.createBackup).mockResolvedValue({ path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1, kind: 'manual', locked: false, siteCount: 0, source: 'manual', note: '' })
  })

  it('区分确定重复、疑似重复与独立收藏', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 'a1', name: 'A1', url: 'https://Example.com' }),
      site({ id: 'a2', name: 'A2', url: 'https://example.com/' }),
      site({ id: 'b1', name: 'B1', url: 'http://example.com/page' }),
      site({ id: 'b2', name: 'B2', url: 'https://example.com/page/' }),
      site({ id: 'c1', name: 'C1', url: 'https://example.com/a' }),
      site({ id: 'c2', name: 'C2', url: 'https://example.com/b' }),
    ])
    const groups = s.duplicateGroups
    expect(groups).toHaveLength(2)
    const exact = groups.find(g => g.class === 'exact')!
    const suspect = groups.find(g => g.class === 'suspect')!
    expect(exact.sites.map(x => x.id)).toEqual(['a1', 'a2'])
    expect(suspect.sites.map(x => x.id)).toEqual(['b1', 'b2'])
  })

  it('忽略以成员和原 URL 签名识别，取消忽略恢复', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 'a1', name: 'A1', url: 'https://a.dev' }),
      site({ id: 'a2', name: 'A2', url: 'https://a.dev/' }),
    ])
    const group = s.duplicateGroups[0]
    s.ignoreDuplicateGroup(group.signature)
    expect(s.duplicateGroups[0].ignored).toBe(true)
    s.unignoreDuplicateGroup(group.signature)
    expect(s.duplicateGroups[0].ignored).toBe(false)
  })

  it('推荐保留优先星标、正常、备注、分类、标签与访问', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'dead', tags: [], note: '' }),
      site({ id: 'b', name: 'B', url: 'https://a.dev/', status: 'ok', tags: ['框架'], note: '备注', categoryId: 'c1', starred: true, visits: 9 }),
    ])
    expect(s.recommendedKeepId(s.duplicateGroups[0])).toBe('b')
  })

  it('合并预览合并标签、备注、访问、星标与时间，检测结果只取同 URL', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'https://a.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z', visits: 2, note: '一', tags: ['a'], createdAt: '2026-02-01T00:00:00.000Z', lastVisit: '2026-03-01T00:00:00.000Z', faviconPath: 'C:/fav/a.png' }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev/', status: 'dead', lastCheck: '2025-01-01T00:00:00.000Z', visits: 3, note: '二', tags: ['b'], starred: true, createdAt: '2025-12-01T00:00:00.000Z' }),
    ])
    const preview = s.previewDuplicateMerge(s.duplicateGroups[0].key, 's1')!
    expect(preview.merged.tags).toEqual(['a', 'b'])
    expect(preview.merged.note).toBe('一\n二')
    expect(preview.merged.visits).toBe(5)
    expect(preview.merged.starred).toBe(true)
    expect(preview.merged.createdAt).toBe('2025-12-01T00:00:00.000Z')
    expect(preview.merged.lastVisit).toBe('2026-03-01T00:00:00.000Z')
    expect(preview.merged.status).toBe('ok')
    expect(preview.merged.lastCheck).toBe('2026-01-01T00:00:00.000Z')
    expect(preview.merged.faviconPath).toBe('C:/fav/a.png')
    expect(preview.recycleCount).toBe(1)
  })

  it('疑似组检测结果不跨不同原 URL 取用', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'http://a.dev', status: 'unknown', lastCheck: null }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
    ])
    const group = s.duplicateGroups.find(g => g.class === 'suspect')!
    const preview = s.previewDuplicateMerge(group.key, 's1')!
    expect(preview.merged.status).toBe('unknown')
    expect(preview.merged.lastCheck).toBeNull()
  })

  it('合并前备份，其余进回收站，撤销恢复原记录与回收站', async () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'https://a.dev', tags: ['a'], visits: 1 }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev/', tags: ['b'], visits: 2 }),
    ])
    const key = s.duplicateGroups[0].key
    await s.mergeDuplicateGroup(key, 's1')
    expect(api.createBackup).toHaveBeenCalledTimes(1)
    expect(s.data.sites.map(x => x.id)).toEqual(['s1'])
    expect(s.trashedSites.map(x => x.site.id)).toEqual(['s2'])
    expect(s.data.sites[0].tags).toEqual(['a', 'b'])
    expect(s.data.sites[0].visits).toBe(3)
    s.undoLast()
    expect(s.data.sites.map(x => x.id).sort()).toEqual(['s1', 's2'])
    expect(s.trashedSites).toHaveLength(0)
    expect(s.data.sites.find(x => x.id === 's1')!.visits).toBe(1)
  })

  it('保留所选只移入回收站，撤销恢复', async () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'https://a.dev', tags: ['a'] }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev/', tags: ['b'] }),
    ])
    const key = s.duplicateGroups[0].key
    await s.resolveDuplicateGroupAsync(key, 's2')
    expect(s.data.sites.map(x => x.id)).toEqual(['s2'])
    expect(s.data.sites[0].tags).toEqual(['b'])
    expect(s.trashedSites.map(x => x.site.id)).toEqual(['s1'])
    s.undoLast()
    expect(s.data.sites.map(x => x.id).sort()).toEqual(['s1', 's2'])
    expect(s.trashedSites).toHaveLength(0)
  })

  it('备份失败不修改数据', async () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'https://a.dev' }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev/' }),
    ])
    vi.mocked(api.createBackup).mockRejectedValueOnce(new Error('disk full'))
    await s.mergeDuplicateGroup(s.duplicateGroups[0].key, 's1')
    expect(s.data.sites).toHaveLength(2)
    expect(s.trashedSites).toHaveLength(0)
  })

  it('标记整组添加重复标签', () => {
    const s = useAppStore()
    s.data = data([
      site({ id: 's1', name: 'A', url: 'https://a.dev' }),
      site({ id: 's2', name: 'A2', url: 'https://a.dev/' }),
    ])
    s.markDuplicateGroup(s.duplicateGroups[0].key)
    expect(s.data.sites.every(x => x.tags.includes('重复'))).toBe(true)
    expect(s.data.tags).toContain('重复')
  })
})
