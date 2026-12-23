// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFaviconCache, faviconDataUrl, faviconQueueSize } from './useFavicon'
import * as api from '../api'

vi.mock('../api', () => ({
  readFavicon: vi.fn(),
}))

describe('useFavicon', () => {
  beforeEach(() => {
    clearFaviconCache()
    vi.mocked(api.readFavicon).mockReset()
  })

  it('同一路径只读一次并复用缓存', async () => {
    vi.mocked(api.readFavicon).mockResolvedValue('data:image/png;base64,AAA')
    const a = await faviconDataUrl('C:/icons/a.png')
    const b = await faviconDataUrl('C:/icons/a.png')
    expect(a).toBe('data:image/png;base64,AAA')
    expect(b).toBe(a)
    expect(api.readFavicon).toHaveBeenCalledTimes(1)
  })

  it('失败后短暂退避，不立即重复请求', async () => {
    vi.mocked(api.readFavicon).mockRejectedValue(new Error('missing'))
    expect(await faviconDataUrl('C:/icons/b.png')).toBeNull()
    expect(await faviconDataUrl('C:/icons/b.png')).toBeNull()
    expect(api.readFavicon).toHaveBeenCalledTimes(1)
  })

  it('并发超过上限时排队，完成后继续', async () => {
    let releaseFirst: (v: string | null) => void = () => {}
    const first = new Promise<string | null>(resolve => { releaseFirst = resolve })
    vi.mocked(api.readFavicon)
      .mockReturnValueOnce(first)
      .mockResolvedValue('data:image/png;base64,OK')
    const pending = Array.from({ length: 8 }, (_, i) => faviconDataUrl(`C:/icons/${i}.png`))
    expect(faviconQueueSize()).toBeGreaterThan(0)
    releaseFirst('data:image/png;base64,FIRST')
    const values = await Promise.all(pending)
    expect(values[0]).toBe('data:image/png;base64,FIRST')
    expect(values[1]).toBe('data:image/png;base64,OK')
    expect(faviconQueueSize()).toBe(0)
  })

  it('清理缓存后重新读取', async () => {
    vi.mocked(api.readFavicon).mockResolvedValue('data:image/png;base64,X')
    await faviconDataUrl('C:/icons/c.png')
    clearFaviconCache()
    await faviconDataUrl('C:/icons/c.png')
    expect(api.readFavicon).toHaveBeenCalledTimes(2)
  })
})