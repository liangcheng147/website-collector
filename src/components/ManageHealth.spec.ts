// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { NDropdown } from 'naive-ui'
import ManageHealth from '../components/ManageHealth.vue'
import { useAppStore } from '../store/app'
import * as api from '../api'
import type { AppData, Site } from '../types'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
  checkConnectivity: vi.fn().mockResolvedValue(true),
  checkSiteOnce: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
  verifySiteWebview: vi.fn().mockResolvedValue({ status: 'ok', usedUrl: 'https://x.dev' }),
}))

const checkSiteOnce = api.checkSiteOnce as unknown as ReturnType<typeof vi.fn>

function site(partial: Partial<Site> & Pick<Site, 'id' | 'name' | 'url'>): Site {
  return { categoryId: null, tags: [], status: 'unknown', lastCheck: null, note: '', ...partial }
}
function data(sites: Site[]): AppData {
  return { version: 1, categories: [], sites, recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] }
}
function mountHealth(search = '') {
  return mount(ManageHealth, { props: { search }, global: { stubs: { teleport: true } } })
}

describe('ManageHealth', () => {
  beforeEach(() => { setActivePinia(createPinia()); checkSiteOnce.mockClear() })

  it('列出全部异常、疑似与已忽略站点，排除正常和待检测', () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' }),
      site({ id: 'e', name: '异常', url: 'https://e.dev', status: 'error' }),
      site({ id: 'r', name: '受限', url: 'https://r.dev', status: 'restricted' }),
      site({ id: 's', name: '疑似', url: 'https://s.dev', status: 'suspect' }),
      site({ id: 'i', name: '忽略', url: 'https://i.dev', status: 'ok', checkIgnored: true }),
      site({ id: 'o', name: '正常', url: 'https://o.dev', status: 'ok' }),
      site({ id: 'u', name: '待检测', url: 'https://u.dev', status: 'unknown' }),
    ])
    const w = mountHealth()
    expect(w.findAll('[data-site-id]')).toHaveLength(5)
    expect(w.text()).toContain('4 个异常')
    expect(w.text()).toContain('1 个失效')
    expect(w.text()).toContain('已忽略')
  })

  it('搜索过滤异常站点', () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' }),
      site({ id: 'e', name: '异常', url: 'https://e.dev', status: 'error' }),
    ])
    const w = mountHealth('异常')
    expect(w.findAll('[data-site-id]')).toHaveLength(1)
    expect(w.get('[data-site-id]').attributes('data-site-id')).toBe('e')
  })

  it('行操作支持忽略、标记可访问、打开与编辑', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' })])
    const w = mountHealth()
    const dropdown = w.findAllComponents(NDropdown)[0]
    dropdown.vm.$emit('select', 'ignore')
    await w.vm.$nextTick()
    expect(store.data.sites[0].checkIgnored).toBe(true)
    dropdown.vm.$emit('select', 'accessible')
    await w.vm.$nextTick()
    expect(store.data.sites[0].status).toBe('ok')
    dropdown.vm.$emit('select', 'open')
    dropdown.vm.$emit('select', 'edit')
    expect(w.emitted('open')).toBeTruthy()
    expect(w.emitted('edit')).toBeTruthy()
  })

  it('复检当前筛选调用检测管线', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' })])
    const w = mountHealth()
    await w.get('[data-testid="health-recheck"]').trigger('click')
    await w.vm.$nextTick()
    expect(store.data.sites[0].status).toBe('ok')
  })

  it('详情展示最近检测历史', async () => {
    const store = useAppStore()
    store.data = data([site({
      id: 'd', name: '失效', url: 'https://d.dev', status: 'dead',
      checkHistory: [{ at: '2026-01-01T00:00:00.000Z', status: 'dead', reason: 'HTTP 404', httpStatus: 404, responseMs: 120 }],
    })])
    const w = mountHealth()
    await w.findAll('button').find(b => b.text().includes('详情'))!.trigger('click')
    await w.vm.$nextTick()
    expect(w.get('[data-testid="health-history"]').text()).toContain('HTTP 404')
    expect(w.get('[data-testid="health-history"]').text()).toContain('120 ms')
  })

  it('失效清理入口触发 dead-cleanup', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' })])
    const w = mountHealth()
    await w.get('[data-testid="health-cleanup"]').trigger('click')
    expect(w.emitted('dead-cleanup')).toBeTruthy()
  })

  it('空库时提示暂无收藏网站并提供添加入口', async () => {
    const store = useAppStore()
    store.data = data([])
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('暂无收藏网站')
    await w.get('[data-testid="health-empty-empty-library"]').trigger('click')
    expect(w.emitted('add')).toBeTruthy()
  })

  it('搜索无命中时提示并提供清除搜索', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'd', name: '失效', url: 'https://d.dev', status: 'dead' })])
    const w = mountHealth('不存在')
    expect(w.get('[data-testid="health-empty"]').text()).toContain('没有符合条件的站点')
    await w.get('[data-testid="health-empty-no-match"]').trigger('click')
    expect(w.emitted('update:search')?.[0]).toEqual([''])
  })

  it('检测失败时按上次范围重试', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'unknown' })])
    store.connectivityError = true
    store.lastCheckIds = ['a']
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('无法完成链接检测')
    await w.get('[data-testid="health-empty-check-failed"]').trigger('click')
    await w.vm.$nextTick()
    expect(store.connectivityError).toBe(false)
    expect(store.data.sites[0].status).toBe('ok')
  })

  it('从未检测时只检测未检测站点', async () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'unknown' }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'unknown' }),
    ])
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('尚未进行链接检测')
    await w.get('[data-testid="health-empty-never-checked"]').trigger('click')
    await w.vm.$nextTick()
    const urls = checkSiteOnce.mock.calls.map(c => String(c[0]))
    expect(urls.sort()).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('部分未检测时标题带数量、说明可能不完整且只检测未检测站点', async () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'o', name: '正常', url: 'https://o.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'unknown' }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'unknown' }),
    ])
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('还有 2 个站点未检测')
    expect(w.get('[data-testid="health-empty"]').text()).toContain('当前未发现异常，检测结果可能不完整')
    await w.get('[data-testid="health-empty-partial"]').trigger('click')
    await w.vm.$nextTick()
    const urls = checkSiteOnce.mock.calls.map(c => String(c[0]))
    expect(urls.sort()).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('未检测站点全部被忽略时提示调整忽略范围并只检测这些站点', async () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'unknown', checkIgnored: true }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'unknown', checkIgnored: true }),
    ])
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('请调整忽略范围')
    await w.get('[data-testid="health-empty-all-ignored"]').trigger('click')
    await w.vm.$nextTick()
    const urls = checkSiteOnce.mock.calls.map(c => String(c[0]))
    expect(urls.sort()).toEqual(['https://a.dev', 'https://b.dev'])
    expect(store.data.sites.every(s => !s.checkIgnored)).toBe(true)
  })

  it('检测完成且无异常时重新检测可检测站点', async () => {
    const store = useAppStore()
    store.data = data([
      site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
      site({ id: 'b', name: 'B', url: 'https://b.dev', status: 'ok', lastCheck: '2026-01-01T00:00:00.000Z' }),
    ])
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('暂未发现异常链接')
    await w.get('[data-testid="health-empty-clean"]').trigger('click')
    await w.vm.$nextTick()
    const urls = checkSiteOnce.mock.calls.map(c => String(c[0]))
    expect(urls.sort()).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('检测中显示进度且按钮不可重复启动', async () => {
    const store = useAppStore()
    store.data = data([site({ id: 'a', name: 'A', url: 'https://a.dev', status: 'unknown' })])
    store.checking = true
    store.progress = { done: 1, total: 3 }
    const w = mountHealth()
    expect(w.get('[data-testid="health-empty"]').text()).toContain('正在检测链接')
    expect(w.get('[data-testid="health-progress"]').text()).toContain('1 / 3')
    expect(w.findAll('.empty-actions button')).toHaveLength(0)
  })
})
