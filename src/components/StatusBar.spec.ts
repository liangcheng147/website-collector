// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import StatusBar from './StatusBar.vue'
import { useAppStore } from '../store/app'
import type { Site } from '../types'

function site(id: string, status: Site['status']): Site {
  return {
    id,
    name: id.toUpperCase(),
    url: `https://${id}.dev`,
    categoryId: null,
    tags: [],
    status,
    lastCheck: null,
    note: '',
    faviconPath: null,
    starred: false,
    createdAt: null,
    updatedAt: null,
    lastVisit: null,
    visits: 0,
    failures: 0,
    checkReason: null,
    responseMs: null,
    consecutiveFailures: 0,
    checkHistory: [],
    checkIgnored: false,
  }
}

describe('StatusBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('正常显示总数、失效数、未检测、上次检测与已保存', () => {
    const s = useAppStore()
    s.data.sites = [site('a', 'dead'), site('b', 'unknown')]
    const wrapper = mount(StatusBar)
    expect(wrapper.get('[data-testid="status-total"]').text()).toBe('共 2 个')
    expect(wrapper.get('[data-testid="status-dead"]').text()).toBe('失效 1')
    expect(wrapper.get('[data-testid="status-unchecked"]').text()).toBe('未检测 1')
    expect(wrapper.get('[data-testid="status-last-check"]').text()).toContain('上次检测')
    expect(wrapper.get('[data-testid="status-saved"]').text()).toBe('已保存')
  })

  it('失效为零时隐藏失效计数，点击失效筛选', async () => {
    const s = useAppStore()
    s.data.sites = [site('a', 'ok')]
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-testid="status-dead"]').exists()).toBe(false)
    s.data.sites = [site('a', 'dead'), site('b', 'ok')]
    await nextTick()
    await wrapper.get('[data-testid="status-dead"]').trigger('click')
    expect(s.view).toEqual({ kind: 'dead' })
  })

  it('筛选时显示当前/总数、已选与清除筛选', async () => {
    const s = useAppStore()
    s.data.sites = [site('a', 'ok'), site('b', 'ok')]
    s.search = 'A'
    s.selectedIds = ['a']
    const wrapper = mount(StatusBar)
    expect(wrapper.get('[data-testid="status-current"]').text()).toBe('当前 1 / 2')
    expect(wrapper.get('[data-testid="status-selected"]').text()).toBe('已选 1')
    await wrapper.get('[data-testid="status-clear-filter"]').trigger('click')
    expect(s.search).toBe('')
    expect(s.filters).toMatchObject({ status: 'all', tags: [] })
  })

  it('检测时显示进度、暂停/继续与取消', async () => {
    const s = useAppStore()
    s.checking = true
    s.paused = false
    s.progress = { done: 3, total: 10 }
    const wrapper = mount(StatusBar)
    expect(wrapper.get('[data-testid="status-progress-text"]').text()).toContain('3/10')
    expect(wrapper.get('[data-testid="status-progress-text"]').text()).toContain('30%')
    await wrapper.get('[data-testid="status-pause"]').trigger('click')
    expect(s.paused).toBe(true)
    expect(wrapper.get('[data-testid="status-pause"]').text()).toBe('继续')
    await wrapper.get('[data-testid="status-cancel"]').trigger('click')
    expect(s.cancelRequested).toBe(true)
  })

  it('保存失败优先且常驻，不被已保存覆盖', () => {
    const s = useAppStore()
    s.saveError = '磁盘写入失败'
    s.saving = false
    const wrapper = mount(StatusBar)
    expect(wrapper.get('[data-testid="status-save-error"]').text()).toBe('未保存')
    expect(wrapper.find('[data-testid="status-saved"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="status-save-retry"]').exists()).toBe(true)
  })
})