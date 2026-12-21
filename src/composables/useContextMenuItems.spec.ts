// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { buildContextMenuItems } from './useContextMenuItems'
import { useAppStore } from '../store/app'
import type { Site } from '../types'

function site(id: string, name: string, starred = false): Site {
  return { id, name, url: `https://${id}.dev`, categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', starred }
}

function kinds(groups: ReturnType<typeof buildContextMenuItems>): string[] {
  return groups.flatMap(g => g.items.map(i => i.kind))
}

describe('context menu items', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('single site keeps edit and info, multi site only keeps batch actions', () => {
    const store = useAppStore()
    store.data.sites = [site('a', 'A'), site('b', 'B')]
    const single = buildContextMenuItems({ kind: 'site', ids: ['a'], anchorId: 'a' })
    expect(kinds(single)).toEqual(['open', 'star', 'copy-url', 'copy-name', 'copy-md', 'edit', 'move', 'tag', 'check', 'detail', 'delete'])

    const multi = buildContextMenuItems({ kind: 'site', ids: ['a', 'b'], anchorId: 'a' })
    expect(kinds(multi)).not.toContain('edit')
    expect(kinds(multi)).not.toContain('detail')
    expect(kinds(multi)).toContain('check')
    expect(kinds(multi)).toContain('move')
    expect(kinds(multi)).toContain('tag')
    expect(kinds(multi)).toContain('delete')
    expect(multi.flatMap(g => g.items).find(i => i.kind === 'delete')?.label).toContain('移入回收站')
  })

  it('category depth 2 hides new subcategory', () => {
    const depth0 = buildContextMenuItems({ kind: 'category', id: 'c', depth: 0 })
    expect(kinds(depth0)).toContain('add-sub')
    const depth2 = buildContextMenuItems({ kind: 'category', id: 'c', depth: 2 })
    expect(kinds(depth2)).not.toContain('add-sub')
    expect(kinds(depth2)).toContain('rename')
    expect(kinds(depth2)).toContain('delete-category')
  })

  it('tag and recycle menus expose their real actions', () => {
    const store = useAppStore()
    store.data.sites = [site('a', 'A')]
    store.data.recycleBin = [{ site: site('r', 'R'), deletedAt: '2026-01-01T00:00:00Z' }]
    expect(kinds(buildContextMenuItems({ kind: 'tag', name: '前端' }))).toEqual(['rename-tag', 'merge-tag', 'check-tag', 'delete-tag'])
    expect(kinds(buildContextMenuItems({ kind: 'recycle', ids: ['r'], anchorId: 'r' }))).toEqual(['restore', 'copy-recycle-url', 'permanent-delete'])
  })

  it('list blank disables select all for an empty library', () => {
    const store = useAppStore()
    store.data.sites = []
    const empty = buildContextMenuItems({ kind: 'site-blank' })
    expect(empty.flatMap(g => g.items).find(i => i.kind === 'select-all')?.disabled).toBe(true)
    store.data.sites = [site('a', 'A')]
    const filled = buildContextMenuItems({ kind: 'site-blank' })
    expect(filled.flatMap(g => g.items).find(i => i.kind === 'select-all')?.disabled).toBe(false)
  })

  it('native menu respects readonly and selection', () => {
    const readOnly = buildContextMenuItems({ kind: 'native', readonly: true, disabled: false, hasSelection: true })
    const items = readOnly.flatMap(g => g.items)
    expect(items.find(i => i.kind === 'native-cut')?.disabled).toBe(true)
    expect(items.find(i => i.kind === 'native-paste')?.disabled).toBe(true)
    expect(items.find(i => i.kind === 'native-copy')?.disabled).toBe(false)

    const noSelection = buildContextMenuItems({ kind: 'native', readonly: false, disabled: false, hasSelection: false })
    expect(noSelection.flatMap(g => g.items).find(i => i.kind === 'native-copy')?.disabled).toBe(true)
  })
})
