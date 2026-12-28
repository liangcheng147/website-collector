// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import CheckDetail from './CheckDetail.vue'
import type { CheckEvidence, Site } from '../types'

function detail(checkEvidence: CheckEvidence) {
  const site: Site = { id: 'a', name: 'A', url: 'https://a.test/', categoryId: null, tags: [],
    status: 'ok', lastCheck: null, note: '', checkEvidence }
  return mount(CheckDetail, { props: { site }, global: { plugins: [createPinia()] } }).text()
}

it('展示原响应和浏览器复核耗时，区分实际显示与验证门槛', () => {
  const text = detail({ kind: 'server', reachable: true, pageStatus: 521, browserStatus: 200,
    browserKind: 'rendered', browserMs: 2350, browserRedirected: true })
  for (const value of ['HTTP 521', 'HTTP 200', '已跳转', '2.35 秒', '已显示有效内容']) {
    expect(text).toContain(value)
  }
  expect(detail({ kind: 'challenge', reachable: true })).toContain('尚未确认正文')
  expect(detail({ kind: 'challenge', reachable: true, challengeProvider: 'Cloudflare' })).toContain('Cloudflare')
  expect(detail({ kind: 'challengePending', reachable: null })).toContain('疑似安全验证')
  expect(detail({ kind: 'legacy', reachable: true })).not.toContain('页面内容')
})
