// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { useAppStore } from '../store/app'
import AddEditModal from './AddEditModal.vue'
import { mount, flushPromises } from '@vue/test-utils'

const { fetchSiteTitleMock, fetchFaviconMock, readFaviconMock, saveDataMock, setSettingsMock } = vi.hoisted(() => ({
  fetchSiteTitleMock: vi.fn(),
  fetchFaviconMock: vi.fn(),
  readFaviconMock: vi.fn(),
  saveDataMock: vi.fn().mockResolvedValue({ ok: true }),
  setSettingsMock: vi.fn(),
}))
vi.mock('../api', () => ({
  fetchSiteTitle: fetchSiteTitleMock,
  fetchFavicon: fetchFaviconMock,
  readFavicon: readFaviconMock,
  saveData: saveDataMock,
  setSettings: setSettingsMock,
  getDataStamp: vi.fn().mockResolvedValue({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 }),
  saveDataChecked: vi.fn((...args: unknown[]) => saveDataMock(...args)),
}))

function input(testid: string): HTMLInputElement {
  return document.body.querySelector(`[data-testid="${testid}"] input`) as HTMLInputElement
}
function setValue(testid: string, value: string) {
  const el = input(testid)
  el.value = value
  el.dispatchEvent(new Event('input'))
}
function saveBtn(): HTMLElement {
  return document.body.querySelector('[data-testid="btn-save"]') as HTMLElement
}
function clickCheckbox(testid: string) {
  const root = document.body.querySelector(`[data-testid="${testid}"]`) as HTMLElement
  const input = root.querySelector('input[type="checkbox"]') as HTMLInputElement | null
  if (input) input.click()
  else root.click()
}

describe('AddEditModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    fetchSiteTitleMock.mockReset().mockResolvedValue('Fetched Title')
    fetchFaviconMock.mockReset().mockResolvedValue({ faviconPath: 'C:/data/favicons/abc.png' })
    readFaviconMock.mockReset().mockResolvedValue('data:image/png;base64,AAAA')
    useAppStore().libraryStamp = { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
    saveDataMock.mockReset().mockResolvedValue({ ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } })
    setSettingsMock.mockReset().mockResolvedValue(undefined)
  })

  it.each(['other', 'same', 'removed', 'long'])('编辑时保留并发更新和旧备注 %s', async mode => {
    const store = useAppStore()
    store.settings.autoFetchFavicon = false
    const row = { id: 'a', name: '原名称', url: 'https://a.test', categoryId: null, tags: [],
      status: 'unknown' as const, lastCheck: null, note: mode === 'long' ? 'a'.repeat(301) : '原备注' }
    store.data.sites = [row]
    const w = mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    setValue('input-name', '新名称')
    if (mode !== 'long') {
      store.data = { ...store.data, sites: mode === 'removed' ? [] :
        [{ ...row, name: mode === 'same' ? '扩展名称' : row.name, note: '扩展备注' }] }
      store.libraryId++
    }
    await nextTick()
    saveBtn().click()
    await flushPromises()
    if (mode === 'same' || mode === 'removed') {
      expect(w.emitted('close')).toBeUndefined()
      expect(saveDataMock).not.toHaveBeenCalled()
      expect(input('input-name').value).toBe('新名称')
      expect(document.body.textContent).toContain('复制草稿')
    } else {
      expect(w.emitted('close')).toBeTruthy()
      expect(store.data.sites[0]).toMatchObject({ name: '新名称', note: mode === 'long' ? row.note : '扩展备注' })
    }
    w.unmount()
  })

  it('shows validation error for empty name', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    saveBtn().click()
    await nextTick()
    expect(document.body.textContent).toContain('请填写名称')
  })

  it('shows validation error for bad URL', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'not-a-url')
    await nextTick()
    saveBtn().click()
    await nextTick()
    expect(document.body.textContent).toContain('链接格式')
  })

  it('auto-completes missing https:// and saves', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'example.dev')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites[0].url).toBe('https://example.dev')
  })

  it('shows validation error for note over 200 chars', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    const textarea = document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement
    textarea.value = '好'.repeat(201)
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    saveBtn().click()
    await nextTick()
    expect(document.body.textContent).toContain('备注不能超过 200 字')
  })

  it('shows char count for note', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    const textarea = document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement
    textarea.value = 'Hello'
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.body.querySelector('.char-count')?.textContent).toBe('5/200')
  })

  it('shows duplicate details and allows explicit still-add', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Existing', url: 'https://exists.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', createdAt: '2026-01-01T00:00:00.000Z' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'New Site')
    setValue('input-url', 'https://exists.dev')
    await nextTick()
    expect(document.body.querySelector('[data-testid="duplicate-panel"]')).not.toBeNull()
    expect(document.body.textContent).toContain('Existing')
    saveBtn().click()
    await nextTick()
    expect(store.data.sites).toHaveLength(1)
    clickCheckbox('duplicate-still-add')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(2)
  })

  it('resets the still-add exception when the URL changes', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [
        { id: '1', name: 'One', url: 'https://one.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: '2', name: 'Two', url: 'https://two.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', createdAt: '2026-01-02T00:00:00.000Z' },
      ],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'New')
    setValue('input-url', 'https://one.dev')
    await nextTick()
    clickCheckbox('duplicate-still-add')
    await nextTick()
    expect(document.body.querySelector('[data-testid="duplicate-still-add"]')?.classList.contains('n-checkbox--checked')).toBe(true)
    setValue('input-url', 'https://two.dev')
    await nextTick()
    expect(document.body.querySelector('[data-testid="duplicate-still-add"]')?.classList.contains('n-checkbox--checked') ?? false).toBe(false)
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(2)
  })

  it('keeps the still-add exception when saving a bare domain', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Bare', url: 'https://bare.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'New')
    setValue('input-url', 'bare.dev')
    await nextTick()
    clickCheckbox('duplicate-still-add')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(2)
  })

  it('detects duplicates in real time for a bare domain', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Bare', url: 'https://bare.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'bare.dev')
    await nextTick()
    expect(document.body.querySelector('[data-testid="duplicate-panel"]')).not.toBeNull()
  })

  it('emits edit-existing for the duplicate site', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Existing', url: 'https://exists.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    const w = mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'https://exists.dev')
    await nextTick()
    const panel = document.body.querySelector('[data-testid="duplicate-panel"]') as HTMLElement
    ;(Array.from(panel.querySelectorAll('button')).find(b => b.textContent?.includes('编辑')) as HTMLElement).click()
    expect(w.emitted('edit-existing')?.[0]?.[0]).toMatchObject({ id: '1' })
  })

  it.each(['https://example.org/', 'https://EXAMPLE.org:443'])('同网址记录仅编辑备注时保留原链接与检测历史 %s', async (inputUrl) => {
    const store = useAppStore()
    store.settings.autoFetchFavicon = false
    const site = {
      id: 'a', name: 'A', url: 'https://example.org', categoryId: null, tags: [],
      status: 'ok' as const, lastCheck: '2026-01-01T00:00:00Z', note: '原始备注', consecutiveFailures: 1,
    }
    const second = { ...site, id: 'b', name: 'B', url: 'https://example.org/' }
    store.data.sites = [{ ...site }, { ...second }]
    const w = mount(AddEditModal, { props: { editing: store.data.sites[1] } })
    await nextTick()
    if (inputUrl !== second.url) setValue('input-url', inputUrl)
    const note = document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement
    note.value = 'B 的新备注'
    note.dispatchEvent(new Event('input'))
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(w.emitted('close')).toBeTruthy()
    expect(store.data.sites).toHaveLength(2)
    expect(store.data.sites[0]).toEqual(site)
    expect(store.data.sites[1]).toMatchObject({ ...second, note: 'B 的新备注' })
    w.unmount()
  })

  it('shows error for duplicate URL on edit', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [
        { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
        { id: '2', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      ],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { editing: store.data.sites[1] } })
    await nextTick()
    setValue('input-url', 'https://a.dev')
    await nextTick()
    saveBtn().click()
    await nextTick()
    expect(document.body.textContent).toContain('该链接已存在')
  })

  it('shows fetch title button and edit mode title', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Edit Me', url: 'https://edit.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    expect(document.body.textContent).toContain('编辑网站')
    expect(input('input-name').value).toBe('Edit Me')
    expect(document.body.textContent).toContain('获取名称')
  })

  it('renders form controls with naive-ui components and no legacy buttons', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    expect(document.body.querySelector('.n-input')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="input-url"]')?.classList.contains('n-input')).toBe(true)
    expect(document.body.querySelector('textarea')).not.toBeNull()
    expect(document.body.querySelector('.n-select')).not.toBeNull()
    expect(document.body.querySelector('select')).toBeNull()
    expect(saveBtn().classList.contains('n-button')).toBe(true)
    const cancel = Array.from(document.body.querySelectorAll('.n-button')).find(el => el.textContent?.trim() === '取消') as HTMLElement
    expect(cancel.classList.contains('n-button')).toBe(true)
  })

  it('shows the fetched favicon preview and saves it', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    await nextTick()
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 0))
    const preview = document.body.querySelector('[data-testid="favicon-preview"]') as HTMLElement
    const img = preview.querySelector('[data-testid="site-favicon"]') as HTMLImageElement
    expect(img.src).toContain('data:image/png;base64,AAAA')
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites[0].faviconPath).toBe('C:/data/favicons/abc.png')
  })

  it('keeps faviconPath when editing an existing site', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', faviconPath: 'C:/data/favicons/old.png' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    fetchFaviconMock.mockImplementation(async () => ({ faviconPath: 'C:/data/favicons/new.png' }))
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await flushPromises()
    saveBtn().click()
    await nextTick()
    expect(store.data.sites[0].faviconPath).toBe('C:/data/favicons/new.png')
  })

  it('favicon failure is silent and does not block saving', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    fetchFaviconMock.mockRejectedValue(new Error('offline'))
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    await nextTick()
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await flushPromises()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].faviconPath ?? null).toBeNull()
  })

  it('auto-fetches favicon on url blur only when the setting is enabled', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.settings.autoFetchFavicon = false
    mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'https://test.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(fetchFaviconMock).not.toHaveBeenCalled()
    store.settings.autoFetchFavicon = true
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(fetchFaviconMock).toHaveBeenCalledWith('https://test.dev')
  })

  it('respects auto title, clipboard prompt and category inheritance settings', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.settings.autoTitle = false
    store.settings.clipboardPrompt = false
    store.settings.inheritCategory = false
    const readText = vi.fn().mockResolvedValue('https://clipboard.dev')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } })
    mount(AddEditModal, { props: { defaultCategoryId: 'c1' } })
    await nextTick()
    expect(readText).not.toHaveBeenCalled()
    setValue('input-name', 'No Auto')
    setValue('input-url', 'https://no-auto.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(fetchSiteTitleMock).not.toHaveBeenCalled()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites[0].categoryId).toBeNull()
    delete (navigator as unknown as Record<string, unknown>).clipboard
  })

  it('hides the duplicate panel when warnings are off but still blocks duplicates', async () => {
    const store = useAppStore()
    store.data = {
      version: 1, categories: [], recycleBin: [], tags: [],
      sites: [{ id: 's1', name: 'Existing', url: 'https://dup.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
    }
    store.settings.duplicateWarning = false
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Duplicate')
    setValue('input-url', 'https://dup.dev')
    await nextTick()
    expect(document.body.querySelector('[data-testid="duplicate-panel"]')).toBeNull()
    saveBtn().click()
    await nextTick()
    expect(document.body.textContent).toContain('链接已存在')
    expect(store.data.sites).toHaveLength(1)
  })

  it('does not wait for a slow favicon and backfills the saved site', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.settings.autoFetchFavicon = true
    let resolveFetch!: (value: { faviconPath: string } | null) => void
    fetchFaviconMock.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve }))
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].faviconPath ?? null).toBeNull()
    resolveFetch({ faviconPath: 'C:/data/favicons/late.png' })
    await flushPromises()
    expect(store.data.sites[0].faviconPath).toBe('C:/data/favicons/late.png')
  })

  it('falls back to the domain when the title fetch fails', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    fetchSiteTitleMock.mockRejectedValue(new Error('offline'))
    mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'https://fallback.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(input('input-name').value).toBe('fallback.dev')
  })

  it('does not overwrite a manually typed name with a fetched title', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'My Name')
    setValue('input-url', 'https://named.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(input('input-name').value).toBe('My Name')
  })

  it('ignores an out-of-order title result', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    let resolveA!: (value: string) => void
    let resolveB!: (value: string) => void
    fetchSiteTitleMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveA = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveB = resolve }))
    mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'https://a.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await nextTick()
    setValue('input-url', 'https://b.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await nextTick()
    resolveB('B Title')
    await flushPromises()
    resolveA('A Title')
    await flushPromises()
    expect(input('input-name').value).toBe('B Title')
  })

  it('normalizes a missing scheme before fetching title and icon', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-url', 'bare.dev')
    await nextTick()
    ;(document.body.querySelector('[data-testid="btn-fetch-title"]') as HTMLElement).click()
    await flushPromises()
    expect(fetchSiteTitleMock).toHaveBeenCalledWith('https://bare.dev')
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await flushPromises()
    expect(fetchFaviconMock).toHaveBeenCalledWith('https://bare.dev')
  })

  it('does not apply a late favicon after the library is replaced', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.settings.autoFetchFavicon = true
    let resolveFetch!: (value: { faviconPath: string } | null) => void
    fetchFaviconMock.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve }))
    const w = mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await nextTick()
    saveBtn().click()
    await flushPromises()
    const replaced = { ...store.data, sites: store.data.sites.map(s => ({ ...s })) }
    store.data = replaced
    resolveFetch({ faviconPath: 'C:/data/favicons/late.png' })
    await flushPromises()
    expect(store.data.sites[0].faviconPath ?? null).toBeNull()
    w.unmount()
  })

  it('does not backfill another site after switching the edit target', async () => {
    const store = useAppStore()
    const siteA = { id: 'a', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok' as const, lastCheck: null, note: '', faviconPath: null as string | null }
    const siteB = { id: 'b', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok' as const, lastCheck: null, note: '', faviconPath: null as string | null }
    store.data = { version: 1, categories: [], sites: [siteA, siteB], recycleBin: [], tags: [] }
    store.settings.autoFetchFavicon = true
    let resolveFetch!: (value: { faviconPath: string } | null) => void
    fetchFaviconMock.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve }))
    const w = mount(AddEditModal, { props: { editing: siteA } })
    await nextTick()
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await nextTick()
    saveBtn().click()
    await flushPromises()
    await w.setProps({ editing: siteB })
    resolveFetch({ faviconPath: 'C:/data/favicons/a.png' })
    await flushPromises()
    expect(siteA.faviconPath ?? null).toBeNull()
  })

  it('drops the old faviconPath when the URL changes and fetching fails', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'A', url: 'https://old.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '', faviconPath: 'C:/data/favicons/old.png' }],
      recycleBin: [],
      tags: [],
    }
    store.settings.autoFetchFavicon = true
    fetchFaviconMock.mockResolvedValue(null)
    mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    setValue('input-url', 'https://new.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await flushPromises()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites[0].faviconPath ?? null).toBeNull()
  })

  it('ignores a late fetch result for a URL the user has already left', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.settings.autoFetchFavicon = true
    let resolveA!: (value: { faviconPath: string }) => void
    let resolveB!: (value: { faviconPath: string }) => void
    fetchFaviconMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveA = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveB = resolve }))
      .mockRejectedValue(new Error('offline'))
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://a.dev')
    ;(document.body.querySelector('[data-testid="btn-fetch-favicon"]') as HTMLElement).click()
    await nextTick()
    setValue('input-url', 'https://b.dev')
    input('input-url').dispatchEvent(new Event('blur'))
    await nextTick()
    resolveB({ faviconPath: 'C:/data/favicons/b.png' })
    await flushPromises()
    resolveA({ faviconPath: 'C:/data/favicons/a.png' })
    await flushPromises()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites[0].faviconPath).toBe('C:/data/favicons/b.png')
  })

  it('opens batch mode with clipboard text and previews Markdown names', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal, { props: { initialBatch: true, initialClipboard: '[A](https://a.dev)\nhttps://b.dev' } })
    await nextTick()
    expect(document.body.textContent).toContain('可添加 2 条')
    const textarea = document.body.querySelector('[data-testid="batch-input"] textarea') as HTMLTextAreaElement
    expect(textarea.value).toContain('https://a.dev')
  })

  it('parses mixed text, explicit names, in-file and library duplicates and invalid rows', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Lib', url: 'https://lib.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { initialBatch: true } })
    await nextTick()
    const textarea = document.body.querySelector('[data-testid="batch-input"] textarea') as HTMLTextAreaElement
    textarea.value = [
      'see [A](https://a.dev) and https://b.dev',
      '[Lib](lib.dev)',
      'https://a.dev',
      '坏链接 not-a-url https://',
      'C|https://c.dev',
    ].join('\n')
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    const preview = document.body.querySelector('[data-testid="batch-preview"]') as HTMLElement
    expect(preview.textContent).toContain('可添加 3 条')
    expect(preview.textContent).toContain('重复 2 条')
    expect(preview.textContent).toContain('无效 3 条')
  })

  it('writes a batch once and skips duplicates', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'Lib', url: 'https://lib.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    fetchSiteTitleMock.mockReturnValue(new Promise(() => { /* keep enrichment pending */ }))
    mount(AddEditModal, { props: { initialBatch: true, initialClipboard: 'https://a.dev\nhttps://b.dev\nhttps://lib.dev' } })
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(3)
    expect(saveDataMock).toHaveBeenCalledTimes(1)
  })

  it('rolls back a failed batch so retry does not duplicate', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    saveDataMock.mockRejectedValueOnce(new Error('disk'))
    mount(AddEditModal, { props: { initialBatch: true, initialClipboard: 'https://a.dev\nhttps://b.dev' } })
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.saveError).toContain('disk')
    expect(store.data.sites).toHaveLength(0)
    expect(document.body.textContent).toContain('保存失败')
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(2)
    expect(store.data.sites.map(s => s.url)).toEqual(['https://a.dev', 'https://b.dev'])
  })

  it('does not overwrite a name edited after batch save', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    let resolveTitle!: (value: string) => void
    fetchSiteTitleMock.mockReturnValue(new Promise((resolve) => { resolveTitle = resolve }))
    mount(AddEditModal, { props: { initialBatch: true, initialClipboard: 'https://a.dev' } })
    await nextTick()
    saveBtn().click()
    await flushPromises()
    const site = store.data.sites[0]
    await store.updateSite(site.id, { name: 'Mine' })
    resolveTitle('Fetched Title')
    await flushPromises()
    expect(store.data.sites[0].name).toBe('Mine')
  })

  it('prefills a single clipboard URL without opening batch mode', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal, { props: { initialClipboard: 'https://single.dev' } })
    await nextTick()
    expect(input('input-url').value).toBe('https://single.dev')
    expect(document.body.textContent).not.toContain('可添加')
  })

  it('continuous mode clears fields and keeps category/tags', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [{ id: 'c1', name: '开发', children: [] }], sites: [], recycleBin: [], tags: ['框架'] }
    mount(AddEditModal)
    await nextTick()
    clickCheckbox('continuous')
    setValue('input-name', 'Test Site')
    setValue('input-url', 'https://test.dev')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(input('input-url').value).toBe('')
    expect(input('input-name').value).toBe('')
    expect(document.body.querySelector('[data-testid="continuous"]')?.classList.contains('n-checkbox--checked')).toBe(true)
  })

  it('shows edit info and recheck/refresh actions', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'dead', lastCheck: '2026-01-01T00:00:00.000Z', note: '', visits: 3, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-02-01T00:00:00.000Z' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    expect(document.body.querySelector('[data-testid="edit-info"]')).not.toBeNull()
    expect(document.body.textContent).toContain('访问 3 次')
    expect(document.body.querySelector('[data-testid="btn-recheck"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="btn-refresh-icon"]')).not.toBeNull()
  })

  it('dirty form asks before closing', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    const w = mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Dirty')
    await nextTick()
    ;(document.body.querySelector('[data-testid="modal-add-edit"] .n-card-header__close') as HTMLElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="confirm-close"]')).not.toBeNull()
    expect(w.emitted('close')).toBeFalsy()
  })

  it('saves star and Ctrl+Enter', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Starred')
    setValue('input-url', 'https://star.dev')
    clickCheckbox('input-star')
    await nextTick()
    input('input-url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await flushPromises()
    expect(store.data.sites[0].starred).toBe(true)
  })

  it('still allows manual input when clipboard access is denied', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    mount(AddEditModal)
    await flushPromises()
    expect(document.body.querySelector('[data-testid="clipboard-prompt"]')).toBeNull()
    setValue('input-name', 'Manual')
    setValue('input-url', 'https://manual.dev')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].url).toBe('https://manual.dev')
  })

  it('prompts to switch to batch for multiple clipboard URLs', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: vi.fn().mockResolvedValue('https://a.dev https://b.dev') },
    })
    mount(AddEditModal)
    await flushPromises()
    const prompt = document.body.querySelector('[data-testid="clipboard-prompt"]') as HTMLElement
    expect(prompt).not.toBeNull()
    expect(prompt.textContent).toContain('转批量')
    ;(Array.from(prompt.querySelectorAll('button')).find(b => b.textContent?.includes('转批量')) as HTMLElement).click()
    await nextTick()
    expect(document.body.textContent).toContain('可添加 2 条')
  })

  it('keeps the form when saving fails', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    saveDataMock.mockRejectedValueOnce(new Error('disk'))
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'Keep Me')
    setValue('input-url', 'https://keep.dev')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(input('input-url').value).toBe('https://keep.dev')
    expect(input('input-name').value).toBe('Keep Me')
    expect(document.body.textContent).toContain('保存失败')
    expect(document.body.querySelector('[data-testid="modal-add-edit"]')).not.toBeNull()
    expect(store.data.sites).toHaveLength(1)
  })

  it('continuous reset keeps category, tags and toggles but clears star and note', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [] }],
      sites: [],
      recycleBin: [],
      tags: ['框架'],
    }
    const w = mount(AddEditModal)
    await nextTick()
    clickCheckbox('continuous')
    const selects = w.findAllComponents({ name: 'Select' })
    selects[0].vm.$emit('update:value', 'c1')
    await nextTick()
    w.findComponent({ name: 'TagInput' }).vm.$emit('update:modelValue', ['框架'])
    await nextTick()
    clickCheckbox('input-star')
    ;(document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement).value = '备注'
    ;(document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement).dispatchEvent(new Event('input'))
    setValue('input-name', 'Reset Me')
    setValue('input-url', 'https://reset.dev')
    await nextTick()
    saveBtn().click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].starred).toBe(true)
    expect(input('input-url').value).toBe('')
    expect(input('input-name').value).toBe('')
    expect((document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement).value).toBe('')
    expect(document.body.querySelector('[data-testid="input-star"]')?.classList.contains('n-checkbox--checked')).toBe(false)
    expect(document.body.querySelector('[data-testid="continuous"]')?.classList.contains('n-checkbox--checked')).toBe(true)
    expect(document.body.textContent).toContain('开发')
    expect(document.body.textContent).toContain('框架')
  })

  it('hides batch and continuous entries in edit mode and collapses site info', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [{ id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [],
      tags: [],
    }
    mount(AddEditModal, { props: { editing: store.data.sites[0] } })
    await nextTick()
    expect(document.body.querySelector('[role="tablist"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="continuous"]')).toBeNull()
    expect((document.body.querySelector('[data-testid="edit-info"]') as HTMLDetailsElement).open).toBe(false)
  })

  it('focuses the URL input when opened', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    // happy-dom 的 focus-trap 会把焦点重定向到哨兵节点，这里改为断言组件确实对链接输入框调用了 focus。
    const focused: HTMLInputElement[] = []
    const focusSpy = vi.spyOn(HTMLInputElement.prototype, 'focus').mockImplementation(function (this: HTMLInputElement) {
      focused.push(this)
    })
    mount(AddEditModal)
    await nextTick()
    await flushPromises()
    expect(focused).toContain(input('input-url'))
    focusSpy.mockRestore()
  })

  it('shows category paths and recent categories', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }],
      sites: [{ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c2', tags: [], status: 'ok', lastCheck: null, note: '', updatedAt: '2026-01-02T00:00:00.000Z' }],
      recycleBin: [],
      tags: [],
    }
    const w = mount(AddEditModal)
    await nextTick()
    const options = w.findAllComponents({ name: 'Select' })[0].props('options') as Array<Record<string, unknown>>
    const recent = options.find(o => o.type === 'group' && o.label === '最近使用')
    expect(recent).toBeTruthy()
    const all = options.find(o => o.key === 'all')?.children as Array<Record<string, unknown>>
    expect(all.some(o => o.label === '开发 / 前端')).toBe(true)
  })

  it('passes recent tags to the tag input', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [],
      sites: [
        { id: 's1', name: 'A', url: 'https://a.dev', categoryId: null, tags: ['框架', '工具'], status: 'ok', lastCheck: null, note: '', updatedAt: '2026-01-02T00:00:00.000Z' },
        { id: 's2', name: 'B', url: 'https://b.dev', categoryId: null, tags: ['框架'], status: 'ok', lastCheck: null, note: '', updatedAt: '2026-01-01T00:00:00.000Z' },
      ],
      recycleBin: [],
      tags: ['框架', '工具'],
    }
    const w = mount(AddEditModal)
    await nextTick()
    expect(w.findComponent({ name: 'TagInput' }).props('recent')).toEqual(['框架', '工具'])
  })

  it('opens create-category with the current context as parent', async () => {
    const store = useAppStore()
    store.data = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [] }],
      sites: [],
      recycleBin: [],
      tags: [],
    }
    const w = mount(AddEditModal, { props: { defaultCategoryId: 'c1' } })
    await nextTick()
    w.findAllComponents({ name: 'Select' })[0].vm.$emit('update:value', '__new_cat__')
    await nextTick()
    const modal = w.findComponent({ name: 'AddCategoryModal' })
    expect(modal.exists()).toBe(true)
    expect(modal.props('parentId')).toBe('c1')
  })

  it('does not save on Enter while composing', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'A')
    setValue('input-url', 'https://a.dev')
    await nextTick()
    input('input-url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
    await nextTick()
    expect(store.data.sites).toHaveLength(0)
  })

  it('allows newline in the note and saves on Ctrl+Enter', async () => {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    mount(AddEditModal)
    await nextTick()
    setValue('input-name', 'A')
    setValue('input-url', 'https://a.dev')
    const note = document.body.querySelector('[data-testid="textarea-note"] textarea') as HTMLTextAreaElement
    note.value = 'line1\nline2'
    note.dispatchEvent(new Event('input'))
    await nextTick()
    note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    expect(store.data.sites).toHaveLength(0)
    note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await flushPromises()
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].note).toBe('line1\nline2')
  })
})
