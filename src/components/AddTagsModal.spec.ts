// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useAppStore } from '../store/app'
import AddTagsModal from './AddTagsModal.vue'

describe('AddTagsModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
  })

  it('shows tri-state counts and only changes toggled tags', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      recycleBin: [],
      tags: ['x', 'y'],
      tagColors: {},
      ignoredDuplicateKeys: [],
      sites: [
        { id: 's1', name: 'A', url: 'https://a.dev', categoryId: null, tags: ['x', 'y'], status: 'ok', lastCheck: null, note: '' },
        { id: 's2', name: 'B', url: 'https://b.dev', categoryId: null, tags: ['x'], status: 'ok', lastCheck: null, note: '' },
        { id: 's3', name: 'C', url: 'https://c.dev', categoryId: null, tags: ['x'], status: 'ok', lastCheck: null, note: '' },
      ],
    }
    mount(AddTagsModal, { props: { siteIds: ['s1', 's2', 's3'] } })
    await nextTick()
    const x = document.body.querySelector('[data-testid="tag-state-x"]') as HTMLElement
    const y = document.body.querySelector('[data-testid="tag-state-y"]') as HTMLElement
    expect(x.classList.contains('n-checkbox--checked')).toBe(true)
    expect(y.classList.contains('n-checkbox--indeterminate')).toBe(true)
    expect(y.textContent).toContain('1/3')

    y.click()
    await nextTick()
    expect(store.data.sites.every(s => s.tags.includes('y'))).toBe(true)

    const x2 = document.body.querySelector('[data-testid="tag-state-x"]') as HTMLElement
    x2.click()
    await nextTick()
    expect(store.data.sites.some(s => s.tags.includes('x'))).toBe(false)
    expect(store.data.sites.every(s => s.tags.includes('y'))).toBe(true)
  })
})
