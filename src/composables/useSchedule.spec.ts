// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { useAppStore } from '../store/app'
import { useSchedule } from './useSchedule'

const Host = defineComponent({ setup() { useSchedule(); return () => null } })
beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  localStorage.clear()
})
afterEach(() => {
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('keeps the first interval across restarts and skips busy periods', () => {
  const store = useAppStore()
  const check = vi.spyOn(store, 'checkByScope').mockResolvedValue(undefined)
  Object.assign(store.settings, { autoCheck: true, checkInterval: 3 })
  const first = mount(Host)
  vi.advanceTimersByTime(120_000)
  first.unmount()
  const second = mount(Host)
  store.saving = true
  vi.advanceTimersByTime(60_000)
  expect(check).not.toHaveBeenCalled()
  store.saving = false
  vi.advanceTimersByTime(60_000)
  expect(check).toHaveBeenCalledWith('all', undefined, true)
  store.settings.staleOnly = true
  vi.advanceTimersByTime(180_000)
  expect(check).toHaveBeenLastCalledWith('stale', undefined, true)
  second.unmount()
  vi.advanceTimersByTime(240_000)
  expect(check).toHaveBeenCalledTimes(2)
})

it('never starts a check with scheduling turned off', () => {
  const store = useAppStore()
  const check = vi.spyOn(store, 'checkByScope').mockResolvedValue(undefined)
  Object.assign(store.settings, { autoCheck: false, checkInterval: 1 })
  const wrapper = mount(Host)
  vi.advanceTimersByTime(120_000)
  expect(check).not.toHaveBeenCalled()
  wrapper.unmount()
})
