// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import ToastHost from './ToastHost.vue'
import { useAppStore } from '../store/app'

describe('ToastHost', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  it('底部居中显示提示，最多三条，同类合并', async () => {
    const s = useAppStore()
    const wrapper = mount(ToastHost)
    s.flash('已保存')
    s.flash('已复制')
    s.flash('已删除')
    s.flash('已保存')
    await nextTick()
    expect(wrapper.findAll('[data-testid="toast-success"]')).toHaveLength(3)
    expect(wrapper.text()).toContain('已保存（×2）')
    expect(wrapper.get('[data-testid="toast-host"]').classes()).toContain('toast-host')
  })

  it('悬停暂停，离开继续，倒计时结束自动移除', async () => {
    const s = useAppStore()
    const wrapper = mount(ToastHost)
    s.flash('复制成功', 1500)
    await nextTick()
    await wrapper.get('[data-testid="toast-success"]').trigger('mouseenter')
    vi.advanceTimersByTime(2000)
    await nextTick()
    expect(wrapper.findAll('[data-testid="toast-success"]')).toHaveLength(1)
    await wrapper.get('[data-testid="toast-success"]').trigger('mouseleave')
    vi.advanceTimersByTime(1600)
    await nextTick()
    expect(wrapper.findAll('[data-testid="toast-success"]')).toHaveLength(0)
  })

  it('可关闭，撤销按钮执行回调并移除', async () => {
    const s = useAppStore()
    const undo = vi.fn()
    const wrapper = mount(ToastHost)
    s.flash('已移入回收站 2 个，按 Ctrl+Z 撤销', 5000, 'success', undo, '2 个')
    await nextTick()
    await wrapper.get('[data-testid="toast-undo"]').trigger('click')
    expect(undo).toHaveBeenCalled()
    expect(wrapper.findAll('[data-testid="toast-success"]')).toHaveLength(0)
  })

  it('失败提示时长更长且为错误样式', async () => {
    const s = useAppStore()
    const wrapper = mount(ToastHost)
    s.flash('保存失败', 6000, 'error')
    await nextTick()
    expect(wrapper.get('[data-testid="toast-error"]').text()).toContain('保存失败')
    vi.advanceTimersByTime(5900)
    await nextTick()
    expect(wrapper.findAll('[data-testid="toast-error"]')).toHaveLength(1)
    vi.advanceTimersByTime(200)
    await nextTick()
    expect(wrapper.findAll('[data-testid="toast-error"]')).toHaveLength(0)
  })

  it('星标与树展开不弹成功提示', () => {
    const s = useAppStore()
    s.data.sites = [{
      id: 'a', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok',
      lastCheck: null, note: '', faviconPath: null, starred: false, createdAt: null, updatedAt: null,
      lastVisit: null, visits: 0, failures: 0, checkReason: null, responseMs: null,
      consecutiveFailures: 0, checkHistory: [], checkIgnored: false,
    }]
    s.toggleStar(s.data.sites[0])
    s.setStarredSites(['a'], true)
    expect(s.toasts).toHaveLength(0)
  })
})