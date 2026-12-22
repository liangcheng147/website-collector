// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useAppStore } from '../store/app'
import PickCategoryModal from './PickCategoryModal.vue'

describe('PickCategoryModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
  })

  it('double-click confirms once and the move is undoable', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }],
      recycleBin: [],
      tags: [],
      tagColors: {},
      ignoredDuplicateKeys: [],
      sites: [{ id: 's1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
    }
    const spy = vi.spyOn(store, 'moveSites')
    mount(PickCategoryModal, { props: { siteIds: ['s1'] } })
    await nextTick()
    const row = Array.from(document.body.querySelectorAll<HTMLElement>('.pick-row'))
      .find(el => el.textContent?.includes('开发 / 前端')) as HTMLElement
    expect(row).toBeTruthy()
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(['s1'], 'c2')
    expect(store.data.sites[0].categoryId).toBe('c2')
    store.undoLast()
    expect(store.data.sites[0].categoryId).toBeNull()
  })
})
