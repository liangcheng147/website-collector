import { describe, it, expect } from 'vitest'
import {
  simplifyUrl,
  formatCheckTime,
  extractHttpStatus,
  formatResponseMs,
  normalizeTableHeight,
  parseStoredTableLayout,
} from './siteFormat'

describe('simplifyUrl', () => {
  it('去掉协议、www、查询与锚点，仅保留可读主机和路径', () => {
    expect(simplifyUrl('https://www.example.com/path/page?x=1#top')).toBe('example.com/path/page')
    expect(simplifyUrl('http://sub.example.com/')).toBe('sub.example.com')
    expect(simplifyUrl('https://www.example.com')).toBe('example.com')
  })
  it('过长路径截断', () => {
    const out = simplifyUrl('https://example.com/a/very/long/path/that/keeps/going/on/and/on')
    expect(out.startsWith('example.com/')).toBe(true)
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThan(40)
  })
  it('非法或空字符串安全回退', () => {
    expect(simplifyUrl('')).toBe('')
    expect(simplifyUrl('not a url')).toBe('not a url')
  })
})

describe('formatCheckTime', () => {
  const now = new Date(2026, 11, 22, 15, 30)
  it('今天与昨天显示相对日期加时分', () => {
    expect(formatCheckTime(new Date(2026, 11, 22, 9, 5).toISOString(), now)).toBe('今天 09:05')
    expect(formatCheckTime(new Date(2026, 11, 21, 23, 59).toISOString(), now)).toBe('昨天 23:59')
  })
  it('当年显示月日，跨年显示年月日', () => {
    expect(formatCheckTime(new Date(2026, 0, 3, 8, 0).toISOString(), now)).toBe('1月3日')
    expect(formatCheckTime(new Date(2025, 11, 31, 8, 0).toISOString(), now)).toBe('2025年12月31日')
  })
  it('缺失或非法时间返回破折号', () => {
    expect(formatCheckTime(null, now)).toBe('—')
    expect(formatCheckTime('bad-date', now)).toBe('—')
  })
})

describe('status helpers', () => {
  it('从原因中提取 HTTP 状态码，仅接受三位数 HTTP 码', () => {
    expect(extractHttpStatus('HTTP 404')).toBe('HTTP 404')
    expect(extractHttpStatus('请求超时')).toBeNull()
    expect(extractHttpStatus(null)).toBeNull()
    expect(extractHttpStatus('HTTP 99')).toBeNull()
  })
  it('耗时格式化为毫秒', () => {
    expect(formatResponseMs(0)).toBe('0 ms')
    expect(formatResponseMs(123)).toBe('123 ms')
    expect(formatResponseMs(null)).toBe('')
    expect(formatResponseMs(Number.NaN)).toBe('')
  })
})

describe('table height 兼容', () => {
  it('三档行高 32/40/56，旧 48 映射为 56', () => {
    expect(normalizeTableHeight(32)).toBe(32)
    expect(normalizeTableHeight(40)).toBe(40)
    expect(normalizeTableHeight(56)).toBe(56)
    expect(normalizeTableHeight(48)).toBe(56)
    expect(normalizeTableHeight(99)).toBe(40)
    expect(normalizeTableHeight(undefined)).toBe(40)
  })
  it('解析已存布局，兼容旧 48 与脏数据', () => {
    const parsed = parseStoredTableLayout(JSON.stringify({
      hidden: ['name', 'url', 'bogus'],
      widths: { name: 200, url: 40, note: 'x', status: 560 },
      height: 48,
    }))
    expect(parsed.height).toBe(56)
    expect(parsed.hidden).toEqual(['url', 'bogus'])
    expect(parsed.widths).toEqual({ name: 200, status: 560 })
    expect(parseStoredTableLayout('not-json')).toEqual({ hidden: [], widths: {}, height: 40 })
    expect(parseStoredTableLayout(null)).toEqual({ hidden: [], widths: {}, height: 40 })
  })
})
