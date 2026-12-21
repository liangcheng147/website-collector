// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useContextMenuStore, type MenuTarget } from './contextMenu'

describe('context menu store', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('opens with a locked target snapshot and viewport position', () => {
    const store = useContextMenuStore()
    const target: MenuTarget = { kind: 'site', ids: ['a', 'b'], anchorId: 'a' }
    store.openMenu(target, 120, 240)
    expect(store.open).toBe(true)
    expect(store.x).toBe(120)
    expect(store.y).toBe(240)
    expect(store.target).toEqual(target)
  })

  it('closes and clears the target so a later action cannot reuse it', () => {
    const store = useContextMenuStore()
    store.openMenu({ kind: 'tag', name: '前端' }, 10, 20)
    store.close()
    expect(store.open).toBe(false)
    expect(store.target).toBeNull()
  })
})
