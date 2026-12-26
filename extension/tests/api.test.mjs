import test from 'node:test'
import assert from 'node:assert/strict'
import { target, recent, address } from '../src/api.ts'
test('本机地址不可注入', () => {
  for (const port of [0, 65536, 29120.5, '80@example.com'])
    assert.throws(() => address({ port, key: 'demo' }))
  assert.equal(address({ port: 29120, key: 'demo' }), 'http://127.0.0.1:29120/v1/')
})
test('过滤受限页面和带密码地址', () => {
  for (const url of ['chrome://extensions', 'about:blank', 'https://a:b@example.com', 'file:///C:/'])
    assert.equal(target(url), null)
  assert.equal(target('https://example.org/p?q#a').hash, '#a')
})
test('最近项去重，截取前五个', () => {
  assert.deepEqual(recent(['F', 'A'], ['A', 'B', 'C', 'D', 'E']), ['F', 'A', 'B', 'C', 'D'])
})
