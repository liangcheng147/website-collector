// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ContextMenuHost from './ContextMenuHost.vue'
import { useContextMenuStore } from '../store/contextMenu'
import { useAppStore } from '../store/app'

function rightClick(el: Element) {
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }))
}

describe('ContextMenuHost document dispatch', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
  })

  async function mountHost() {
    const w = mount(ContextMenuHost, { attachTo: document.body })
    await flushPromises()
    return w
  }

  it('routes site rows to a locked multi-selection snapshot', async () => {
    const store = useAppStore()
    store.data.sites = [
      { id: 'a', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      { id: 'b', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      { id: 'c', name: 'C', url: 'https://c.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]
    document.body.innerHTML = `
      <div data-ctx="site" data-site-id="a"></div>
      <div data-ctx="site" data-site-id="b"></div>
      <div data-ctx="site" data-site-id="c"></div>`
    store.selectedIds = ['a', 'b']
    const w = await mountHost()
    const menu = useContextMenuStore()
    rightClick(document.body.querySelector('[data-site-id="a"]')!)
    await flushPromises()
    expect(menu.open).toBe(true)
    expect(menu.target).toEqual({ kind: 'site', ids: ['a', 'b'], anchorId: 'a' })
    // 菜单打开期间改变选择，动作仍使用打开前的快照
    store.selectOne('c')
    document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click()
    await flushPromises()
    expect(w.emitted('action')?.[0]?.[0]).toBe('open')
    expect((w.emitted('action')?.[0]?.[1] as { ids: string[] }).ids).toEqual(['a', 'b'])

    rightClick(document.body.querySelector('[data-site-id="c"]')!)
    expect(menu.target).toEqual({ kind: 'site', ids: ['c'], anchorId: 'c' })
  })

  it('routes category, tag, recycle and list blank targets', async () => {
    document.body.innerHTML = `
      <div data-ctx="category" data-category-id="cat-1" data-depth="1"></div>
      <div data-ctx="tag" data-tag="前端"></div>
      <div data-ctx="recycle" data-recycle-id="r1"></div>
      <div data-ctx="site-blank"></div>`
    const w = await mountHost()
    const menu = useContextMenuStore()
    rightClick(document.body.querySelector('[data-category-id]')!)
    expect(menu.target).toEqual({ kind: 'category', id: 'cat-1', depth: 1 })
    rightClick(document.body.querySelector('[data-tag]')!)
    expect(menu.target).toEqual({ kind: 'tag', name: '前端' })
    rightClick(document.body.querySelector('[data-recycle-id]')!)
    expect(menu.target).toEqual({ kind: 'recycle', ids: ['r1'], anchorId: 'r1' })
    rightClick(document.body.querySelector('[data-ctx="site-blank"]')!)
    expect(menu.target).toEqual({ kind: 'site-blank' })
    expect(w.emitted('action')).toBeFalsy()
  })

  it('routes text inputs, textareas and contenteditable to the native edit menu', async () => {
    document.body.innerHTML = `
      <input id="text" value="hello">
      <textarea id="area">world</textarea>
      <div id="edit" contenteditable="true">edit</div>
      <input id="ro" value="read only" readonly>
      <input id="disabled" value="disabled" disabled>`
    const input = document.body.querySelector('#text') as HTMLInputElement
    input.focus()
    input.setSelectionRange(1, 3)
    const w = await mountHost()
    const menu = useContextMenuStore()
    rightClick(input)
    await flushPromises()
    expect(menu.target).toMatchObject({ kind: 'native', readonly: false, disabled: false, hasSelection: true })
    expect(document.body.textContent).toContain('撤销')
    expect(document.body.textContent).toContain('粘贴')

    rightClick(document.body.querySelector('#ro')!)
    await flushPromises()
    expect(menu.target).toMatchObject({ kind: 'native', readonly: true })
    const cut = [...document.body.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.includes('剪切')) as HTMLElement
    expect(cut.getAttribute('aria-disabled')).toBe('true')

    rightClick(document.body.querySelector('#disabled')!)
    await flushPromises()
    expect(menu.open).toBe(false)

    rightClick(document.body.querySelector('#edit')!)
    await flushPromises()
    expect(menu.target).toMatchObject({ kind: 'native', readonly: false })
    expect(w.emitted('action')).toBeFalsy()
  })

  it('closes on titlebar, modal background and other plain blank areas without opening a menu', async () => {
    document.body.innerHTML = `<header class="titlebar"></header><div class="modal-bg"></div>`
    const w = await mountHost()
    const menu = useContextMenuStore()
    menu.openMenu({ kind: 'site-blank' }, 10, 10)
    rightClick(document.body.querySelector('.titlebar')!)
    expect(menu.open).toBe(false)
    rightClick(document.body.querySelector('.modal-bg')!)
    expect(menu.open).toBe(false)
    expect(w.emitted('action')).toBeFalsy()
  })

  it('keeps the existing "全部网站" new-category entry untouched', async () => {
    document.body.innerHTML = `<button class="side-row">全部网站</button>`
    const w = await mountHost()
    const menu = useContextMenuStore()
    rightClick(document.body.querySelector('.side-row')!)
    expect(menu.open).toBe(false)
    expect(w.emitted('action')).toBeFalsy()
  })
})
