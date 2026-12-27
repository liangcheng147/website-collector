import * as api from '../api'
import type { AppData, DataStamp } from '../types'

export function sameLibraryStamp(a: DataStamp, b: DataStamp) {
  return a.path === b.path && a.mtimeMs === b.mtimeMs
    && a.size === b.size && a.fingerprint === b.fingerprint
}

interface Library {
  data: AppData
  saving: boolean
  saveError: string
  saveConflict?: boolean
  revision: number
  libraryStamp: DataStamp | null
  libraryId: number
}

// One in-flight write per store. Consecutive changes collapse into the latest revision.
const writes = new WeakMap<Library, { generation: number; task: Promise<void> }>()
export function writeLatest(store: Library) {
  const current = writes.get(store)
  if (current?.generation === store.libraryId) return current.task
  // 捕获本次写入所属的库代次；替换数据后旧回执一律丢弃
  const generation = store.libraryId
  store.saving = true
  const task = (current?.task ?? Promise.resolve()).then(async () => {
    try {
      let revision: number
      do {
        if (store.libraryId !== generation) return
        store.saveConflict = false
        revision = store.revision
        const hasStampApi = 'getDataStamp' in api
        // 只能使用与内存数据一起读取或提交的版本，不能把磁盘新版本配给旧数据。
        const stamp = store.libraryStamp
        if ('saveDataChecked' in api && stamp) {
          const result = await api.saveDataChecked(store.data, stamp)
          if (store.libraryId !== generation) return
          if (!result.ok) {
            store.saveConflict = result.reason === 'stale'
            throw new Error(result.reason === 'stale'
              ? '数据已被其他窗口修改，请重新加载后再保存'
              : (result.reason || '保存失败'))
          }
          if (!result.stamp) throw new Error('未收到保存回执，请重新加载')
          store.libraryStamp = result.stamp
        } else if (!hasStampApi) {
          // 旧后端没有指纹接口：保留兼容写入；新后端取不到指纹时下面直接停写
          await api.saveData(store.data)
          if (store.libraryId !== generation) return
        } else {
          // 新后端无法获得可靠指纹就停写，绝不退回无校验保存
          throw new Error('无法获取可靠指纹，已停止写入')
        }
      } while (revision !== store.revision)
      store.saveError = ''
    } catch (e) {
      if (store.libraryId === generation) store.saveError = String(e)
    } finally {
      if (writes.get(store)?.generation === generation) {
        store.saving = false
        writes.delete(store)
      }
    }
  })
  writes.set(store, { generation, task })
  return task
}
