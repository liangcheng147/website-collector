import { describe, it, expect } from 'vitest'
import { classifyUrlPair, normalizeUrl, urlKeys } from './url'

describe('保守重复判定', () => {
  it('跨语言域名：Unicode 主机与 punycode 视为同一站点', () => {
    expect(classifyUrlPair('https://例子.测试', 'https://xn--fsqu00a.xn--0zwm56d')).toBe('exact')
    expect(normalizeUrl('https://例子.测试/路径')).toBe(normalizeUrl('https://xn--fsqu00a.xn--0zwm56d/路径'))
    expect(urlKeys('https://例子.测试').exact).toBe(urlKeys('https://xn--fsqu00a.xn--0zwm56d').exact)
  })
  it('确定重复：域名大小写、默认端口、根路径空与 /', () => {
    expect(classifyUrlPair('https://Example.com', 'https://example.com/')).toBe('exact')
    expect(classifyUrlPair('https://example.com:443/', 'https://example.com')).toBe('exact')
    expect(classifyUrlPair('http://example.com:80/a', 'http://example.com/a')).toBe('exact')
  })

  it('疑似重复：协议、www、非根尾斜杠、仅跟踪参数不同', () => {
    expect(classifyUrlPair('http://example.com/a', 'https://example.com/a')).toBe('suspect')
    expect(classifyUrlPair('https://www.example.com/a', 'https://example.com/a')).toBe('suspect')
    expect(classifyUrlPair('https://example.com/page', 'https://example.com/page/')).toBe('suspect')
    expect(classifyUrlPair('https://example.com/a?utm_source=x', 'https://example.com/a?utm_source=y')).toBe('suspect')
    expect(classifyUrlPair('https://example.com/a?fbclid=1', 'https://example.com/a')).toBe('suspect')
  })

  it('独立收藏：路径、文章 ID、业务参数、片段不同', () => {
    expect(classifyUrlPair('https://example.com/a', 'https://example.com/b')).toBe('distinct')
    expect(classifyUrlPair('https://example.com/?id=1', 'https://example.com/?id=2')).toBe('distinct')
    expect(classifyUrlPair('https://example.com/a#chapter1', 'https://example.com/a#chapter2')).toBe('distinct')
    expect(classifyUrlPair('https://example.com/A', 'https://example.com/a')).toBe('distinct')
    expect(classifyUrlPair('https://example.com/a//b', 'https://example.com/a/b')).toBe('distinct')
    expect(classifyUrlPair('https://example.com:8080/a', 'https://example.com:8081/a')).toBe('distinct')
  })

  it('exact key 保留路径大小写、编码、重复斜杠、查询与片段', () => {
    const a = urlKeys('https://Example.com:443/A%7E?b=2&a=1#x')
    expect(a.exact).toBe('https://example.com/A%7E?b=2&a=1#x')
    expect(a.suspect).toBe('http://example.com/A%7E?a=1&b=2#x')
  })
})
