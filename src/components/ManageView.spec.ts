// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { h, type Component } from 'vue'
import { NDialogProvider } from 'naive-ui'
import ManageView from '../components/ManageView.vue'
import { useAppStore } from '../store/app'

vi.mock('../api', () => ({
  saveData: vi.fn().mockResolvedValue(undefined),
  loadData: vi.fn().mockResolvedValue(undefined),
}))

function mountView() {
  return mount({
    setup: () => () => h(NDialogProvider, null, { default: () => h(ManageView as Component) }),
  }, { attachTo: document.body, global: { stubs: { teleport: true } } })
}

describe('ManageView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })
  afterEach(() => { document.body.innerHTML = '' })

  it('返回按钮触发 back', async () => {
    const w = mountView()
    await w.findAll('button').find(b => b.text().includes('返回主页面'))!.trigger('click')
    expect(w.findComponent(ManageView).emitted('back')).toBeTruthy()
  })

  it('页签只有分类、标签、重复链接、链接健康，右侧一个设置齿轮', () => {
    const store = useAppStore()
    store.data.categories = [{ id: 'c1', name: '开发', children: [] }]
    store.data.tags = ['框架']
    const w = mountView()
    expect(w.get('[data-name="categories"]').text()).toContain('分类')
    expect(w.get('[data-name="tags"]').text()).toContain('标签')
    expect(w.get('[data-name="duplicates"]').text()).toContain('重复链接')
    expect(w.get('[data-name="health"]').text()).toContain('链接健康')
    expect(w.find('[data-name="settings"]').exists()).toBe(false)
    expect(w.findAll('[role="tab"]')).toHaveLength(4)
    expect(w.get('[data-name="duplicates"]').find('.tab-count').exists()).toBe(false)
    const gear = w.get('[data-testid="manage-settings-open"]')
    expect(gear.attributes('title')).toBe('设置')
    expect(gear.attributes('aria-label')).toBe('设置')
    expect(gear.text()).toBe('')
  })

  it('切换页签渲染对应管理页，齿轮直接打开全局设置', async () => {
    const w = mountView()
    expect(w.find('[data-testid="manage-categories"]').exists()).toBe(true)
    await w.get('[data-name="tags"]').trigger('click')
    expect(w.find('[data-testid="manage-tags"]').exists()).toBe(true)
    await w.get('[data-name="health"]').trigger('click')
    expect(w.find('[data-testid="manage-health"]').exists()).toBe(true)
    await w.get('[data-testid="manage-settings-open"]').trigger('click')
    expect(w.findComponent(ManageView).emitted('settings')).toBeTruthy()
    // 齿轮不是页签：仍在链接健康页
    expect(w.find('[data-testid="manage-health"]').exists()).toBe(true)
  })

  it('旧设置页签状态回退到分类，不显示空白页', async () => {
    localStorage.setItem('site-collector-manage-tab', 'settings')
    const w = mountView()
    expect(w.get('[data-name="categories"]').attributes('aria-selected')).toBe('true')
    expect(w.find('[data-testid="manage-categories"]').exists()).toBe(true)
  })

  it('页签支持方向键、Home、End 并移动焦点', async () => {
    const w = mountView()
    const categories = w.get('[data-name="categories"]')
    expect(categories.attributes('tabindex')).toBe('0')
    await categories.trigger('keydown', { key: 'ArrowRight' })
    expect(w.get('[data-name="tags"]').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(w.get('[data-name="tags"]').element)
    await w.get('[data-name="tags"]').trigger('keydown', { key: 'End' })
    expect(w.get('[data-name="health"]').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(w.get('[data-name="health"]').element)
    await w.get('[data-name="health"]').trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(w.get('[data-name="categories"]').element)
    await w.get('[data-name="categories"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(w.get('[data-name="health"]').element)
  })

  it('设置关闭后焦点回到齿轮', async () => {
    const w = mountView()
    ;(w.findComponent(ManageView).vm as unknown as { focusSettings: () => void }).focusSettings()
    expect(document.activeElement).toBe(w.get('[data-testid="manage-settings-open"]').element)
  })

  it('记住上次模块', async () => {
    localStorage.setItem('site-collector-manage-tab', 'tags')
    const w = mountView()
    expect(w.get('[data-name="tags"]').attributes('aria-selected')).toBe('true')
    expect(w.find('[data-testid="manage-tags"]').exists()).toBe(true)
  })

  it('Ctrl+F 聚焦当前页搜索', async () => {
    const w = mountView()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await w.vm.$nextTick()
    expect(document.activeElement).toBe(w.get('[data-testid="manage-search"] input').element)
  })

  it('Esc 先清空搜索，再返回主页', async () => {
    const w = mountView()
    const input = w.get('[data-testid="manage-search"] input')
    await input.setValue('开发')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await w.vm.$nextTick()
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(w.findComponent(ManageView).emitted('back')).toBeFalsy()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await w.vm.$nextTick()
    expect(w.findComponent(ManageView).emitted('back')).toBeTruthy()
  })
})
