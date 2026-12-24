// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, h } from 'vue'
import { NDialogProvider } from 'naive-ui'
import { mount, flushPromises } from '@vue/test-utils'
import { useAppStore } from '../store/app'
import type { AppData } from '../types'
import ImportExportModal from './ImportExportModal.vue'

const { openMock, saveMock, previewImportMock, previewCsvMock, createBackupMock, saveDataMock, exportCsvMock, exportSelectedMock, exportJsonMock, exportHtmlMock, revealPathMock, importJsonMock, exportJsonFullMock } = vi.hoisted(() => ({
  openMock: vi.fn(),
  saveMock: vi.fn(),
  previewImportMock: vi.fn(),
  previewCsvMock: vi.fn(),
  createBackupMock: vi.fn(),
  saveDataMock: vi.fn(),
  exportCsvMock: vi.fn(),
  exportSelectedMock: vi.fn(),
  exportJsonMock: vi.fn(),
  exportHtmlMock: vi.fn(),
  revealPathMock: vi.fn(),
  importJsonMock: vi.fn(),
  exportJsonFullMock: vi.fn(),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: openMock, save: saveMock }))
vi.mock('../api', () => ({
  previewImport: previewImportMock,
  previewCsvImport: previewCsvMock,
  createBackup: createBackupMock,
  saveData: saveDataMock,
  exportCsvToFile: exportCsvMock,
  exportSelected: exportSelectedMock,
  exportJsonDataToFile: exportJsonMock,
  exportHtmlDataToFile: exportHtmlMock,
  openDataDir: vi.fn(),
  revealPath: revealPathMock,
  importJsonFromFile: importJsonMock,
  exportJsonToFile: exportJsonFullMock,
  getDataStamp: vi.fn().mockResolvedValue({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 }),
  saveDataChecked: vi.fn().mockResolvedValue({ ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }),
}))

function actionButton(label: string): HTMLElement | undefined {
  return Array.from(document.body.querySelectorAll('button')).find(el => el.textContent?.trim() === label) as HTMLElement | undefined
}

describe('ImportExportModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    openMock.mockReset().mockResolvedValue('C:/test.csv')
    saveMock.mockReset().mockResolvedValue('C:/out.csv')
    previewImportMock.mockReset()
    importJsonMock.mockReset()
    exportJsonFullMock.mockReset().mockResolvedValue(undefined)
    previewCsvMock.mockReset().mockResolvedValue({
      rows: [
        { id: 'csv_1', sourceLine: 2, name: 'A', url: 'https://a.dev', category: '开发/前端', tags: ['框架'], note: '备注', starred: true, valid: true, duplicate: false, duplicateKind: null, error: null },
        { id: 'csv_2', sourceLine: 3, name: 'B', url: 'https://b.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, duplicateKind: null, error: null },
      ],
      headers: ['名称', '网址', '分类', '标签', '备注', '星标'],
      source: 'csv',
      targetVersion: 1,
    })
    createBackupMock.mockReset().mockResolvedValue({ path: 'backup.json', fileName: 'backup.json', size: 1, createdAt: 1 })
    saveDataMock.mockReset().mockResolvedValue({ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    exportCsvMock.mockReset().mockResolvedValue(undefined)
    exportSelectedMock.mockReset().mockResolvedValue(undefined)
    exportJsonMock.mockReset().mockResolvedValue(undefined)
    exportHtmlMock.mockReset().mockResolvedValue(undefined)
  })

  async function mountModal(props?: { initialTab?: 'import' | 'export' }) {
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] }
    const w = mount({ setup: () => () => h(NDialogProvider, null, { default: () => h(ImportExportModal, props) }) })
    await nextTick()
    await nextTick()
    return w
  }

  it('renders import/export tabs and format actions', async () => {
    await mountModal()
    expect(actionButton('导入')).toBeDefined()
    expect(actionButton('导出')).toBeDefined()
    for (const label of ['导入 MD', '导入 HTML', '导入 CSV']) {
      expect(actionButton(label), `missing ${label}`).toBeDefined()
    }
    expect(actionButton('选择 JSON 备份')).toBeDefined()
    actionButton('导出')!.click()
    await nextTick()
    for (const label of ['导出 MD', '导出 JSON（完整）', '导出 HTML', '导出 CSV']) {
      expect(actionButton(label), `missing ${label}`).toBeDefined()
    }
  })

  it('blocks an import when another window changed the library before preview', async () => {
    const store = useAppStore()
    await mountModal()
    store.libraryStamp = { path: 'fixture/websites.json', mtimeMs: 1, size: 1, fingerprint: 'old' }
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect(document.body.textContent).toContain('其他窗口已修改收藏')
    expect(saveDataMock).not.toHaveBeenCalled()
  })

  it('keeps preview and original library when Rust returns a stale result', async () => {
    const store = useAppStore()
    await mountModal()
    saveDataMock.mockResolvedValueOnce({ ok: false, reason: 'stale' })
    actionButton('导入 CSV')!.click()
    await flushPromises()
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(0)
    expect(document.body.textContent).toContain('请重新预览')
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
  })

  it('previews CSV rows and imports selected rows with the backend import backup', async () => {
    const store = useAppStore()
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect(previewCsvMock).toHaveBeenCalledWith('C:/test.csv')
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('共 2 条')
    expect(document.body.textContent).toContain('导入前 0 条')
    expect(document.body.textContent).toContain('预计导入后 2 条')
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(createBackupMock).not.toHaveBeenCalled()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    expect(saveDataMock.mock.calls[0][2]).toBe(true)
    expect(store.data.sites).toHaveLength(2)
    expect(store.data.sites[0].name).toBe('A')
    expect(store.data.sites[0].starred).toBe(true)
    expect(store.libraryStamp?.mtimeMs).toBe(2)
  })

  it('requires explicit confirmation for suspect CSV rows before adding', async () => {
    const store = useAppStore()
    await mountModal()
    store.data.sites = [
      { id: '1', name: 'Existing', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]
    previewCsvMock.mockResolvedValueOnce({
      rows: [
        { id: 'csv_s', sourceLine: 2, name: 'A www', url: 'https://www.a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, duplicateKind: null, error: null },
      ],
      headers: ['名称', '网址'],
      source: 'csv',
      targetVersion: 1,
    })
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect(document.body.textContent).toContain('疑似重复')
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(saveDataMock).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-testid="import-message"]')?.textContent).toContain('没有可导入')
    expect(document.body.textContent).toContain('预计导入后 1 条')

    ;(document.body.querySelector('[data-testid="csv-suspect-toggle"]') as HTMLElement).click()
    await nextTick()
    expect(document.body.textContent).toContain('疑似重复（已确认）')
    expect(document.body.textContent).toContain('预计导入后 2 条')
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    expect(store.data.sites).toHaveLength(2)
  })

  it('exports CSV for the selected scope', async () => {
    const store = useAppStore()
    await mountModal()
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      { id: '2', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]
    await nextTick()
    actionButton('导出')!.click()
    await nextTick()
    actionButton('导出 CSV')!.click()
    await flushPromises()
    expect(exportCsvMock).toHaveBeenCalledTimes(1)
    expect(exportCsvMock.mock.calls[0][1]).toHaveLength(2)
  })

  it('opens directly on the export tab', async () => {
    await mountModal({ initialTab: 'export' })
    expect(actionButton('导出 MD')).toBeDefined()
    expect(document.body.querySelector('[data-testid="import-drop-zone"]')).toBeNull()
  })

  it('does nothing when the file dialog is cancelled', async () => {
    openMock.mockResolvedValue(null)
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect(previewCsvMock).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-testid="csv-table"]')).toBeNull()
  })

  it('rejects an unsupported file format', async () => {
    openMock.mockResolvedValue('C:/test.txt')
    await mountModal()
    actionButton('选择文件')!.click()
    await flushPromises()
    expect(document.body.textContent).toContain('不支持的文件格式')
    expect(previewCsvMock).not.toHaveBeenCalled()
  })

  it('accepts a dropped CSV file and shows the detected mapping', async () => {
    await mountModal()
    const file = { path: 'C:/drop.csv', name: 'drop.csv' } as unknown as File
    const dataTransfer = { files: [file] } as unknown as DataTransfer
    const zone = document.body.querySelector('[data-testid="import-drop-zone"]') as HTMLElement
    const over = new Event('dragover', { bubbles: true }) as Event & { dataTransfer: DataTransfer }
    over.dataTransfer = dataTransfer
    zone.dispatchEvent(over)
    await nextTick()
    expect(zone.classList.contains('active')).toBe(true)
    const drop = new Event('drop', { bubbles: true }) as Event & { dataTransfer: DataTransfer }
    drop.dataTransfer = dataTransfer
    zone.dispatchEvent(drop)
    await flushPromises()
    expect(previewCsvMock).toHaveBeenCalledWith('C:/drop.csv')
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('名称 ← 名称')
    expect(document.body.textContent).toContain('网址 ← 网址')
  })

  it('refuses a dropped file without a trusted path', async () => {
    await mountModal()
    const file = { name: 'drop.csv' } as unknown as File
    const dataTransfer = { files: [file] } as unknown as DataTransfer
    const zone = document.body.querySelector('[data-testid="import-drop-zone"]') as HTMLElement
    const drop = new Event('drop', { bubbles: true }) as Event & { dataTransfer: DataTransfer }
    drop.dataTransfer = dataTransfer
    zone.dispatchEvent(drop)
    await flushPromises()
    expect(previewCsvMock).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('无法获取拖入文件路径')
  })

  it('refuses a dropped file with a relative path', async () => {
    await mountModal()
    const file = { path: 'drop.csv', name: 'drop.csv' } as unknown as File
    const dataTransfer = { files: [file] } as unknown as DataTransfer
    const zone = document.body.querySelector('[data-testid="import-drop-zone"]') as HTMLElement
    const drop = new Event('drop', { bubbles: true }) as Event & { dataTransfer: DataTransfer }
    drop.dataTransfer = dataTransfer
    zone.dispatchEvent(drop)
    await flushPromises()
    expect(previewCsvMock).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('路径不可信')
  })

  it('refuses to import when the preview target version changed', async () => {
    const store = useAppStore()
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    store.data.version = 2
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(createBackupMock).not.toHaveBeenCalled()
    expect(saveDataMock).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-testid="import-message"]')?.textContent).toContain('收藏版本已变化')
  })

  it('keeps the original library and preview when the backend import backup fails', async () => {
    const store = useAppStore()
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    saveDataMock.mockResolvedValueOnce({ ok: false, reason: '备份失败，已停止写入' })
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    expect(store.data.sites).toHaveLength(0)
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('导入失败')
  })

  it('reports planned counts on successful CSV import', async () => {
    const store = useAppStore()
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(store.flashMsg).toContain('新增 2')
    expect(store.flashMsg).toContain('跳过 0')
    expect(store.flashMsg).toContain('无效 0')
  })

  it('flushes pending saves before exporting and can reveal the folder', async () => {
    const store = useAppStore()
    await mountModal()
    store.data.sites = [{ id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }]
    store.saving = true
    const persistSpy = vi.spyOn(store, 'persist').mockImplementation(async () => { store.saving = false })
    actionButton('导出')!.click()
    await nextTick()
    actionButton('导出 CSV')!.click()
    await flushPromises()
    expect(persistSpy).toHaveBeenCalled()
    expect(exportCsvMock).toHaveBeenCalledTimes(1)
    expect(exportCsvMock.mock.calls[0][1]).toHaveLength(1)
    expect(document.body.querySelector('[data-testid="export-status"]')?.textContent).toContain('已导出 CSV')
    ;(document.body.querySelector('[data-testid="open-export-folder"]') as HTMLElement).click()
    expect(revealPathMock).toHaveBeenCalledWith('C:/out.csv')
  })

  it('exports selected, category and tag scopes', async () => {
    const store = useAppStore()
    const w = await mountModal()
    store.data.categories = [{ id: 'c1', name: '开发', children: [{ id: 'c2', name: '前端', children: [] }] }]
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: 'c2', tags: ['x'], status: 'ok', lastCheck: null, note: '' },
      { id: '2', name: 'B', url: 'https://b.dev', categoryId: null, tags: ['y'], status: 'ok', lastCheck: null, note: '' },
    ]
    store.selectedIds = ['2']
    await nextTick()
    actionButton('导出')!.click()
    await nextTick()
    const selects = () => w.findAllComponents({ name: 'Select' })
    selects()[0].vm.$emit('update:value', 'selected')
    await nextTick()
    actionButton('导出 CSV')!.click()
    await flushPromises()
    expect(exportCsvMock.mock.calls[exportCsvMock.mock.calls.length - 1][1].map((s: { id: string }) => s.id)).toEqual(['2'])

    selects()[0].vm.$emit('update:value', 'category')
    await nextTick()
    selects()[1].vm.$emit('update:value', 'c1')
    await nextTick()
    actionButton('导出 CSV')!.click()
    await flushPromises()
    expect(exportCsvMock.mock.calls[exportCsvMock.mock.calls.length - 1][1].map((s: { id: string }) => s.id)).toEqual(['1'])

    selects()[0].vm.$emit('update:value', 'tag')
    await nextTick()
    selects()[1].vm.$emit('update:value', 'x')
    await nextTick()
    actionButton('导出 CSV')!.click()
    await flushPromises()
    expect(exportCsvMock.mock.calls[exportCsvMock.mock.calls.length - 1][1].map((s: { id: string }) => s.id)).toEqual(['1'])
  })

  it('exports full JSON regardless of the selected scope', async () => {
    const store = useAppStore()
    const w = await mountModal()
    store.data.sites = [
      { id: '1', name: 'A', url: 'https://a.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
      { id: '2', name: 'B', url: 'https://b.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' },
    ]
    store.selectedIds = ['1']
    await nextTick()
    actionButton('导出')!.click()
    await nextTick()
    w.findAllComponents({ name: 'Select' })[0].vm.$emit('update:value', 'selected')
    await nextTick()
    actionButton('导出 JSON（完整）')!.click()
    await flushPromises()
    expect(exportJsonFullMock).toHaveBeenCalledWith('C:/out.csv')
    expect(exportJsonMock).not.toHaveBeenCalled()
  })

  it('restores a full JSON backup after confirmation', async () => {
    const restored = {
      version: 1,
      categories: [{ id: 'c1', name: '开发', children: [] }],
      sites: [{ id: 's1', name: 'A', url: 'https://a.dev', categoryId: 'c1', tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [], tags: ['x'], tagColors: {}, ignoredDuplicateKeys: [],
    }
    previewImportMock.mockResolvedValue({ data: restored, added: 1, conflicts: 0, duplicates: 0, invalid: 0, source: 'json', targetVersion: 1, rows: [] })
    useAppStore().revision = 3
    importJsonMock.mockResolvedValue({data: restored, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 }})
    openMock.mockResolvedValue('C:/backup.json')
    const store = useAppStore()
    await mountModal()
    actionButton('选择 JSON 备份')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="json-restore-preview"]')).not.toBeNull()
    ;(document.body.querySelector('[data-testid="json-restore-confirm"]') as HTMLElement).click()
    await nextTick()
    actionButton('恢复整库')!.click()
    await nextTick()
    expect(importJsonMock).not.toHaveBeenCalled()
    const dialogNegative = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '取消') as HTMLElement
    expect(dialogNegative).toBeDefined()
    dialogNegative.click()
    await nextTick()
    expect(importJsonMock).not.toHaveBeenCalled()
    actionButton('恢复整库')!.click()
    await nextTick()
    const dialogPositive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '恢复整库') as HTMLElement
    dialogPositive.click()
    await flushPromises()
    expect(importJsonMock).toHaveBeenCalledWith('C:/backup.json', expect.anything())
    expect(store.data.sites).toHaveLength(1)
    expect(store.data.sites[0].name).toBe('A')
  })

  it('requires a cancel-focused confirmation before overwrite import', async () => {
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [] },
      added: 1, conflicts: 0, duplicates: 0, invalid: 0, source: 'md', targetVersion: 1,
      rows: [{ id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null }],
    })
    openMock.mockResolvedValue('C:/test.md')
    const store = useAppStore()
    await mountModal()
    const overwriteRadio = document.body.querySelectorAll<HTMLElement>('.n-radio')[1]
    overwriteRadio.click()
    await nextTick()
    actionButton('导入 MD')!.click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="overwrite-confirm"]') as HTMLElement).click()
    await nextTick()
    actionButton('确认覆盖')!.click()
    await nextTick()
    expect(saveDataMock).not.toHaveBeenCalled()
    const negative = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '取消') as HTMLElement
    expect(negative).toBeDefined()
    negative.click()
    await nextTick()
    expect(saveDataMock).not.toHaveBeenCalled()
    actionButton('确认覆盖')!.click()
    await nextTick()
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '覆盖导入') as HTMLElement
    positive.click()
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    expect(store.data).toBeDefined()
  })

  it('does not overwrite when JSON preview fails', async () => {
    previewImportMock.mockRejectedValue(new Error('bad json'))
    openMock.mockResolvedValue('C:/bad.json')
    const store = useAppStore()
    await mountModal()
    const before = JSON.stringify(store.data)
    actionButton('选择 JSON 备份')!.click()
    await flushPromises()
    expect(importJsonMock).not.toHaveBeenCalled()
    expect(JSON.stringify(store.data)).toBe(before)
    expect(document.body.textContent).toContain('JSON 预览失败')
  })

  it('does nothing when the JSON file dialog is cancelled', async () => {
    openMock.mockResolvedValue(null)
    await mountModal()
    actionButton('选择 JSON 备份')!.click()
    await flushPromises()
    expect(previewImportMock).not.toHaveBeenCalled()
  })

  it('keeps preview selection by stable id while searching', async () => {
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 2, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: null, name: 'Alpha', url: 'https://alpha.dev', category: '开发/前端', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
        { id: 'm2', source: 'md', sourceLine: 2, name: 'Beta', url: 'https://beta.dev', category: '生活', tags: [], note: '', starred: true, valid: true, duplicate: true, conflict: false, error: '文件内重复' },
      ],
    })
    openMock.mockResolvedValue('C:/test.md')
    await mountModal()
    actionButton('导入 MD')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="preview-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('导入前 0 条')
    expect(document.body.textContent).toContain('预计导入后 1 条')
    const search = document.body.querySelector('[data-testid="preview-search"] input') as HTMLInputElement
    search.value = 'Beta'
    search.dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.body.querySelectorAll('[data-testid="preview-table"] tbody tr')).toHaveLength(1)
    expect(document.body.textContent).toContain('已选 1')
    const search2 = document.body.querySelector('[data-testid="preview-search"] input') as HTMLInputElement
    search2.value = ''
    search2.dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.body.querySelectorAll('[data-testid="preview-table"] tbody tr')).toHaveLength(2)
    const boxes = document.body.querySelectorAll<HTMLElement>('[data-testid="preview-table"] .n-checkbox')
    expect(boxes[1].classList.contains('n-checkbox--checked')).toBe(true)
    expect(boxes[2].classList.contains('n-checkbox--checked')).toBe(false)
  })

  it('imports only checked MD rows and keeps original records and categories', async () => {
    const store = useAppStore()
    await mountModal()
    store.data = {
      version: 1,
      categories: [{ id: 'keep', name: '保留分类', children: [] }],
      sites: [{ id: 'old', name: 'Old', url: 'https://old.dev', categoryId: 'keep', tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [],
    }
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 2, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '仅A分类', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
        { id: 'm2', source: 'md', sourceLine: 2, name: 'B', url: 'https://b.dev', category: '仅B分类', tags: [], note: '', starred: true, valid: true, duplicate: false, conflict: false, error: null },
      ],
    })
    openMock.mockResolvedValue('C:/test.md')
    actionButton('导入 MD')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="preview-table"]')).not.toBeNull()

    // 搜索 B 后取消勾选，再清空搜索
    const search = document.body.querySelector('[data-testid="preview-search"] input') as HTMLInputElement
    search.value = 'B'
    search.dispatchEvent(new Event('input'))
    await nextTick()
    const rowCheckbox = document.body.querySelector('[data-testid="preview-table"] tbody .n-checkbox') as HTMLElement
    rowCheckbox.click()
    await nextTick()
    search.value = ''
    search.dispatchEvent(new Event('input'))
    await nextTick()

    actionButton('确认合并')!.click()
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    const saved = saveDataMock.mock.calls[0][0] as AppData
    expect(saved.sites.map(s => s.name)).toEqual(['Old', 'A'])
    expect(saved.categories.some(c => c.name === '保留分类')).toBe(true)
    expect(saved.categories.some(c => c.name === '仅A分类')).toBe(true)
    expect(saved.categories.some(c => c.name === '仅B分类')).toBe(false)
    expect(store.data.sites.map(s => s.name)).toEqual(['Old', 'A'])
  })

  it('refuses to import when nothing is checked', async () => {
    await mountModal()
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 1, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
      ],
    })
    openMock.mockResolvedValue('C:/test.md')
    actionButton('导入 MD')!.click()
    await flushPromises()
    const rowCheckbox = document.body.querySelector('[data-testid="preview-table"] tbody .n-checkbox') as HTMLElement
    rowCheckbox.click()
    await nextTick()
    const confirm = actionButton('确认合并') as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    confirm.click()
    await flushPromises()
    expect(saveDataMock).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-testid="preview-table"]')).not.toBeNull()
  })

  it('disables the confirm button when no row is checked', async () => {
    await mountModal()
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 1, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
      ],
    })
    openMock.mockResolvedValue('C:/test.md')
    actionButton('导入 MD')!.click()
    await flushPromises()
    expect((actionButton('确认合并') as HTMLButtonElement).disabled).toBe(false)
    ;(document.body.querySelector('[data-testid="preview-table"] tbody .n-checkbox') as HTMLElement).click()
    await nextTick()
    expect((actionButton('确认合并') as HTMLButtonElement).disabled).toBe(true)
  })

  it('disables the CSV confirm button when nothing is selected', async () => {
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect((actionButton('确认导入') as HTMLButtonElement).disabled).toBe(false)
    ;(document.body.querySelector('[data-testid="csv-table"] thead .n-checkbox') as HTMLElement).click()
    await nextTick()
    expect((actionButton('确认导入') as HTMLButtonElement).disabled).toBe(true)
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(saveDataMock).not.toHaveBeenCalled()
  })

  it('overwrite import saves only checked rows and writes nothing after cancel', async () => {
    const store = useAppStore()
    await mountModal()
    store.data = {
      version: 1, categories: [],
      sites: [{ id: 'c1', name: 'C', url: 'https://c.dev', categoryId: null, tags: [], status: 'ok', lastCheck: null, note: '' }],
      recycleBin: [], tags: [], tagColors: {}, ignoredDuplicateKeys: [],
    }
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 2, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
        { id: 'm2', source: 'md', sourceLine: 2, name: 'B', url: 'https://b.dev', category: '', tags: [], note: '', starred: true, valid: true, duplicate: false, conflict: false, error: null },
      ],
    })
    openMock.mockResolvedValue('C:/test.md')
    ;(document.body.querySelectorAll<HTMLElement>('.n-radio')[1]).click()
    await nextTick()
    actionButton('导入 MD')!.click()
    await flushPromises()
    ;(document.body.querySelector('[data-testid="overwrite-confirm"]') as HTMLElement).click()
    await nextTick()
    // 只保留 B
    ;(document.body.querySelectorAll<HTMLElement>('[data-testid="preview-table"] tbody .n-checkbox')[0]).click()
    await nextTick()
    expect(document.body.textContent).toContain('预计导入后 1 条')

    actionButton('确认覆盖')!.click()
    await nextTick()
    const negative = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '取消') as HTMLElement
    negative.click()
    await nextTick()
    expect(saveDataMock).not.toHaveBeenCalled()
    expect(store.data.sites.map(s => s.name)).toEqual(['C'])

    actionButton('确认覆盖')!.click()
    await nextTick()
    const positive = Array.from(document.body.querySelectorAll('.n-dialog button'))
      .find(el => el.textContent?.trim() === '覆盖导入') as HTMLElement
    positive.click()
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    const saved = saveDataMock.mock.calls[0][0] as AppData
    expect(saved.sites.map(s => s.name)).toEqual(['B'])
    expect(store.data.sites.map(s => s.name)).toEqual(['B'])
  })

  it('invalidates the previous preview when the new source fails to load', async () => {
    const store = useAppStore()
    await mountModal()
    actionButton('导入 CSV')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
    previewImportMock.mockRejectedValueOnce(new Error('read fail'))
    openMock.mockResolvedValueOnce('C:/test.html')
    actionButton('选择文件')!.click()
    await flushPromises()
    expect(previewImportMock).toHaveBeenCalledWith('C:/test.html', 'html', false)
    expect(document.body.querySelector('[data-testid="csv-table"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="preview-table"]')).toBeNull()
    expect(actionButton('确认导入')).toBeUndefined()
    expect(document.body.textContent).toContain('预览失败')
    expect(saveDataMock).not.toHaveBeenCalled()
    expect(store.data.sites).toHaveLength(0)
  })

  it('keeps library and preview when the save receipt has no stamp', async () => {
    const store = useAppStore()
    await mountModal()
    saveDataMock.mockResolvedValueOnce({ ok: true })
    actionButton('导入 CSV')!.click()
    await flushPromises()
    actionButton('确认导入')!.click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(0)
    expect(document.body.querySelector('[data-testid="csv-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('未收到有效的保存回执')
    expect(document.body.textContent).not.toContain('CSV 导入完成')
  })

  it('导入进行中重复点击只写一次', async () => {
    const store = useAppStore()
    const api = await import('../api')
    let releaseStamp: (value: import('../types').DataStamp) => void = () => {}
    vi.mocked(api.getDataStamp)
      .mockResolvedValueOnce({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 })
      .mockReturnValueOnce(new Promise<import('../types').DataStamp>(resolve => { releaseStamp = resolve }))
    await mountModal()
    let release: (value: unknown) => void = () => {}
    saveDataMock.mockReturnValue(new Promise(resolve => { release = resolve }))
    actionButton('导入 CSV')!.click()
    await flushPromises()
    const confirm = actionButton('确认导入') as HTMLButtonElement
    confirm.click()
    await nextTick()
    // 第一次请求仍在等指纹，此时再点一次
    confirm.click()
    releaseStamp({ path: 'fixture/websites.json', mtimeMs: 1, size: 1 })
    await flushPromises()
    expect(saveDataMock).toHaveBeenCalledTimes(1)
    release({ ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 12 } })
    await flushPromises()
    expect(store.data.sites).toHaveLength(2)
  })

  it('keeps library and preview when the source file changed after preview', async () => {
    const store = useAppStore()
    await mountModal()
    previewImportMock.mockResolvedValue({
      data: { version: 1, categories: [], sites: [], recycleBin: [], tags: [] },
      added: 1, conflicts: 0, duplicates: 0, invalid: 0,
      source: 'md', targetVersion: 1,
      rows: [
        { id: 'm1', source: 'md', sourceLine: 1, name: 'A', url: 'https://a.dev', category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null },
      ],
    })
    saveDataMock.mockResolvedValueOnce({ ok: false, reason: '文件内容已变化，请重新预览' })
    actionButton('导入 MD')!.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="preview-table"]')).not.toBeNull()
    actionButton('确认合并')!.click()
    await flushPromises()
    expect(store.data.sites).toHaveLength(0)
    expect(document.body.querySelector('[data-testid="preview-table"]')).not.toBeNull()
    expect(document.body.textContent).toContain('文件内容已变化')
    expect(document.body.textContent).not.toContain('导入完成')
  })
})
