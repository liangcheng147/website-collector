// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { writeLatest } from './persistence'
import type { AppData, DataStamp } from '../types'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from '../store/app'

const saveDataMock = vi.fn()
const saveDataCheckedMock = vi.fn()
const getDataStampMock = vi.fn()

vi.mock('../api', () => ({
  saveData: (...args: unknown[]) => saveDataMock(...args),
  saveDataChecked: (...args: unknown[]) => saveDataCheckedMock(...args),
  getDataStamp: (...args: unknown[]) => getDataStampMock(...args),
}))

const data: AppData = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
const stamp: DataStamp = { path: 'C:/data/websites.json', mtimeMs: 1, size: 10 }

function library(): { data: AppData; saving: boolean; saveError: string; revision: number; libraryStamp: DataStamp | null; libraryId: number } {
  return { data, saving: false, saveError: '', revision: 0, libraryStamp: stamp, libraryId: 0 }
}

describe('writeLatest', () => {
  beforeEach(() => {
    saveDataMock.mockReset().mockResolvedValue(undefined)
    saveDataCheckedMock.mockReset().mockResolvedValue({ ok: true, stamp: { ...stamp, mtimeMs: 2 } })
    getDataStampMock.mockReset().mockResolvedValue(stamp)
  })

  it('使用校验保存并更新指纹', async () => {
    const store = library()
    await writeLatest(store)
    expect(saveDataCheckedMock).toHaveBeenCalledWith(data, stamp)
    expect(store.libraryStamp).toEqual({ ...stamp, mtimeMs: 2 })
    expect(store.saveError).toBe('')
  })

  it('过期写入保留错误且不误报成功', async () => {
    saveDataCheckedMock.mockResolvedValue({ ok: false, reason: 'stale' })
    const store = library()
    await writeLatest(store)
    expect(store.saveError).toContain('其他窗口')
    expect(saveDataMock).not.toHaveBeenCalled()
  })

  it('替换数据后的迟到回执不能改写新库指纹', async () => {
    let release: ((value: { ok: boolean; stamp: DataStamp }) => void) | null = null
    saveDataCheckedMock.mockReturnValue(new Promise(resolve => {
      release = resolve
    }))
    const store = library()
    const pending = writeLatest(store)
    await Promise.resolve()
    // 模拟恢复/导入整体替换数据：代次自增、旧指纹清空
    store.libraryId++
    store.libraryStamp = null
    store.revision++
    release!({ ok: true, stamp: { ...stamp, mtimeMs: 99 } })
    await pending
    expect(store.libraryStamp).toBeNull()
  })

  it('替换数据后立即保存会重新取当前指纹', async () => {
    const store = library()
    store.libraryId++
    store.libraryStamp = null
    getDataStampMock.mockResolvedValue({ ...stamp, mtimeMs: 7 })
    saveDataCheckedMock.mockResolvedValue({ ok: true, stamp: { ...stamp, mtimeMs: 8 } })
    await writeLatest(store)
    expect(getDataStampMock).toHaveBeenCalled()
    expect(saveDataCheckedMock).toHaveBeenCalledWith(data, { ...stamp, mtimeMs: 7 })
    expect(store.libraryStamp).toEqual({ ...stamp, mtimeMs: 8 })
  })

  it('真实 Pinia：替换数据后立即保存使用新库指纹', async () => {
    setActivePinia(createPinia())
    const store = useAppStore()
    store.data = { version: 1, categories: [], sites: [], recycleBin: [], tags: [] }
    store.libraryStamp = { path: 'C:/old/websites.json', mtimeMs: 1, size: 1 }
    store.replaceDataFromBackup({
      version: 1,
      categories: [],
      sites: [{
        id: 'x', name: 'X', url: 'https://x.dev', categoryId: null, tags: [], status: 'ok',
        lastCheck: null, note: '', faviconPath: null, consecutiveFailures: 0, checkHistory: [], checkIgnored: false,
      }],
      recycleBin: [],
      tags: [],
    })
    getDataStampMock.mockResolvedValue({ path: 'C:/new/websites.json', mtimeMs: 5, size: 5 })
    saveDataCheckedMock.mockResolvedValue({ ok: true, stamp: { path: 'C:/new/websites.json', mtimeMs: 6, size: 6 } })
    await store.persist()
    expect(saveDataCheckedMock).toHaveBeenCalledWith(expect.anything(), { path: 'C:/new/websites.json', mtimeMs: 5, size: 5 })
    expect(store.libraryStamp).toEqual({ path: 'C:/new/websites.json', mtimeMs: 6, size: 6 })
    expect(store.saveError).toBe('')
  })
})