// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import ContextMenu from './ContextMenu.vue'
import type { MenuGroup } from '../composables/useContextMenuItems'

const groups: MenuGroup[] = [
  { items: [
    { kind: 'open', label: '在浏览器中打开', shortcut: 'Enter' },
    { kind: 'star', label: '添加星标', icon: () => h('svg', { class: 'fake-icon' }) },
  ] },
  { items: [
    { kind: 'delete', label: '删除（移入回收站）', danger: true, shortcut: 'Del' },
    { kind: 'disabled', label: '不可用', disabled: true },
  ] },
]

function menuEl(): HTMLElement {
  return document.body.querySelector('[role="menu"]') as HTMLElement
}
function items(): HTMLElement[] {
  return [...document.body.querySelectorAll('[role="menuitem"]')] as HTMLElement[]
}
function key(el: HTMLElement, k: string) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
}

describe('ContextMenu', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('renders a 200px menu with 32px rows, icons, shortcuts, groups and danger', async () => {
    mount(ContextMenu, { props: { x: 100, y: 120, groups } })
    await flushPromises()
    const menu = menuEl()
    expect(menu).not.toBeNull()
    expect(menu.getAttribute('data-testid')).toBe('context-menu')
    expect(menu.style.width).toBe('200px')
    expect(menu.style.left).toBe('100px')
    expect(menu.style.top).toBe('120px')
    const rows = items()
    expect(rows).toHaveLength(4)
    expect(rows[0].style.height).toBe('32px')
    expect(rows[0].textContent).toContain('在浏览器中打开')
    expect(rows[0].textContent).toContain('Enter')
    expect(rows[1].querySelector('svg')).not.toBeNull()
    expect(rows[2].classList.contains('danger')).toBe(true)
    expect(rows[2].textContent).toContain('Del')
    expect(rows[3].getAttribute('aria-disabled')).toBe('true')
    expect(document.body.querySelectorAll('.context-menu-divider')).toHaveLength(1)
  })

  it('navigates with arrows, activates with Enter and closes with Escape', async () => {
    const w = mount(ContextMenu, { props: { x: 10, y: 10, groups } })
    await flushPromises()
    const menu = menuEl()
    menu.focus()
    key(menu, 'ArrowDown')
    await flushPromises()
    expect(items()[1].classList.contains('active')).toBe(true)
    key(menu, 'Enter')
    expect(w.emitted('action')?.[0]).toEqual(['star'])
    key(menu, 'Escape')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('skips disabled items and ignores their activation', async () => {
    const w = mount(ContextMenu, { props: { x: 10, y: 10, groups } })
    await flushPromises()
    const menu = menuEl()
    menu.focus()
    key(menu, 'ArrowUp')
    await flushPromises()
    // 从第一项向上应绕到最后一个可用项（danger），而不是 disabled 项
    expect(items()[2].classList.contains('active')).toBe(true)
    items()[3].click()
    expect(w.emitted('action')).toBeFalsy()
  })

  it('closes on outside pointerdown and wheel, but not inside the menu', async () => {
    const w = mount(ContextMenu, { props: { x: 10, y: 10, groups } })
    await flushPromises()
    const menu = menuEl()
    menu.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    expect(w.emitted('close')).toBeFalsy()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(w.emitted('close')).toBeTruthy()
    w.emitted()['close']?.splice(0)
    window.dispatchEvent(new Event('wheel'))
    expect(w.emitted('close')).toBeTruthy()
  })

  it('restores focus to the previously focused element when unmounted', async () => {
    const button = document.createElement('button')
    document.body.appendChild(button)
    button.focus()
    const w = mount(ContextMenu, { props: { x: 10, y: 10, groups } })
    await flushPromises()
    expect(document.activeElement).toBe(menuEl())
    w.unmount()
    expect(document.activeElement).toBe(button)
  })
})
