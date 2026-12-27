import { onUnmounted, watch } from 'vue'
import { useAppStore } from '../store/app'

export function useSchedule() {
  const store = useAppStore()
  const key = 'collector-last-auto-check'
  let last = 0
  try { last = Number(localStorage.getItem(key)) || 0 } catch { /* session only */ }
  function rememberTime() {
    last = Date.now()
    try { localStorage.setItem(key, String(last)) } catch { /* session only */ }
  }
  function tick() {
    if (document.visibilityState === 'hidden') return
    const { autoCheck, checkInterval } = store.settings
    if (!autoCheck || checkInterval <= 0 || store.checking || store.checkingConnection || store.loadError ||
        store.saving || store.saveError || store.migrating || store.dirty || document.querySelector('.n-modal')) return
    if (Date.now() - last < checkInterval * 60_000) return
    rememberTime()
    void store.checkByScope(store.settings.staleOnly ? 'stale' : 'all', undefined, true)
  }
  watch(() => [store.settings.autoCheck, store.settings.checkInterval] as const, ([enabled, minutes]) => {
    if (enabled && minutes > 0 && (!last || last > Date.now())) rememberTime()
  }, { immediate: true })
  const timer = window.setInterval(tick, 60_000)
  onUnmounted(() => window.clearInterval(timer))
}
