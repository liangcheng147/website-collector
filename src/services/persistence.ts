import * as api from '../api'
import type { AppData, DataStamp } from '../types'

interface Library {
  data: AppData
  saving: boolean
  saveError: string
  revision: number
  libraryStamp: DataStamp | null
}

// One in-flight write per store. Consecutive changes collapse into the latest revision.
const writes = new WeakMap<Library, Promise<void>>()
export function writeLatest(store: Library) {
  const current = writes.get(store)
  if (current) return current
  store.saving = true
  const task = Promise.resolve().then(async () => {
    try {
      let revision: number
      do {
        revision = store.revision
        let stamp = store.libraryStamp
        if ('getDataStamp' in api && !stamp) {
          stamp = await api.getDataStamp().catch(() => null)
          store.libraryStamp = stamp
        }
        if ('saveDataChecked' in api && stamp) {
          const result = await api.saveDataChecked(store.data, stamp)
          if (!result.ok) {
            throw new Error(result.reason === 'stale'
              ? '数据已被其他窗口修改，请重新加载后再保存'
              : (result.reason || '保存失败'))
          }
          if (result.stamp) store.libraryStamp = result.stamp
        } else {
          await api.saveData(store.data)
        }
      } while (revision !== store.revision)
      store.saveError = ''
    } catch (e) {
      store.saveError = String(e)
    } finally {
      store.saving = false
      writes.delete(store)
    }
  })
  writes.set(store, task)
  return task
}