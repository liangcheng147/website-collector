// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { readFaviconMock } = vi.hoisted(() => ({ readFaviconMock: vi.fn() }))
vi.mock('../api', () => ({ readFavicon: readFaviconMock }))

import SiteFavicon from './SiteFavicon.vue'

describe('SiteFavicon', () => {
  beforeEach(() => {
    readFaviconMock.mockReset().mockResolvedValue('data:image/png;base64,AAAA')
  })

  it('defers the favicon IPC until after the first paint', async () => {
    mount(SiteFavicon, { props: { name: 'A', path: 'C:/data/favicons/a.png' } })
    expect(readFaviconMock).not.toHaveBeenCalled()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flushPromises()
    expect(readFaviconMock).toHaveBeenCalledWith('C:/data/favicons/a.png')
  })
})
