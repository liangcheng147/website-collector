import { saveData } from '../api'
import type { AppData } from '../types'

interface Library {
  data: AppData
  saving: boolean
  saveError: string
  revision: number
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
        await saveData(store.data)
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
