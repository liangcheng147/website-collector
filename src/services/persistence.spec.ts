// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { writeLatest } from './persistence'
import type { AppData, DataStamp } from '../types'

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

function library() {
  return { data, saving: false, saveError: '', revision: 0, libraryStamp: stamp }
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
})