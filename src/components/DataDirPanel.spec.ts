// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import DataDirPanel from './DataDirPanel.vue'
import type { DataLocation } from '../types'

function location(overrides: Partial<DataLocation> = {}): DataLocation {
  return {
    dir: 'D:/backup/sites',
    isFallback: false,
    mode: 'custom',
    status: 'missing',
    message: '数据目录不存在或已断开：D:/backup/sites',
    ambiguous: false,
    candidates: [],
    ...overrides,
  }
}

describe('DataDirPanel', () => {
  it('展示目录异常原因和恢复操作', () => {
    const wrapper = mount(DataDirPanel, { props: { location: location() } })
    expect(wrapper.get('[data-testid="data-dir-status"]').text()).toBe('missing')
    expect(wrapper.get('[data-testid="data-dir-message"]').text()).toContain('不存在')
    expect(wrapper.get('[data-testid="data-dir-current"]').text()).toBe('D:/backup/sites')
    wrapper.get('[data-testid="data-dir-reconnect"]').trigger('click')
    wrapper.get('[data-testid="data-dir-exit"]').trigger('click')
    expect(wrapper.emitted('reconnect')).toHaveLength(1)
    expect(wrapper.emitted('exit')).toHaveLength(1)
  })

  it('多候选时列出路径、记录数与修改时间，并允许选择', () => {
    const wrapper = mount(DataDirPanel, {
      props: {
        location: location({
          status: 'ambiguous',
          ambiguous: true,
          message: '发现多份不同的收藏库，请选择要使用的目录',
          candidates: [
            { path: 'E:/app/data', mode: 'portable', hasLibrary: true, siteCount: 12, modifiedMs: 1_700_000_000_000 },
            { path: 'C:/Users/x/AppData', mode: 'standard', hasLibrary: true, siteCount: 3, modifiedMs: 1_700_000_100_000 },
            { path: 'F:/empty', mode: 'custom', hasLibrary: false, siteCount: 0, modifiedMs: 0 },
          ],
        }),
      },
    })
    const buttons = wrapper.findAll('[data-testid="data-dir-candidate"]')
    expect(buttons).toHaveLength(2)
    expect(wrapper.text()).toContain('12 条')
    expect(wrapper.text()).toContain('3 条')
    buttons[0].trigger('click')
    expect(wrapper.emitted('choose')).toEqual([['custom', 'E:/app/data']])
  })

  it('标准与便携切换发出模式选择', () => {
    const wrapper = mount(DataDirPanel, { props: { location: location({ status: 'ok' }) } })
    wrapper.get('[data-testid="data-dir-standard"]').trigger('click')
    wrapper.get('[data-testid="data-dir-portable"]').trigger('click')
    expect(wrapper.emitted('choose')).toEqual([
      ['standard', null],
      ['portable', null],
    ])
  })
})