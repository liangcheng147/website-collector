// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  markBootStarted: vi.fn(),
  showMainWindow: vi.fn(),
  exitApp: vi.fn(),
}))

vi.mock('../api', () => ({
  markBootStarted: mocks.markBootStarted,
  showMainWindow: mocks.showMainWindow,
  exitApp: mocks.exitApp,
}))

import { markBootStarted, markBootError, showMainWindowOnce } from './boot'

function bootWindow(): Record<string, unknown> {
  return window as unknown as Record<string, unknown>
}

describe('startup boot bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete bootWindow().__guijiBootModule
    delete bootWindow().__guijiBootShown
    delete bootWindow().__guijiBootState
    mocks.markBootStarted.mockResolvedValue(undefined)
    mocks.showMainWindow.mockResolvedValue(undefined)
    mocks.exitApp.mockResolvedValue(undefined)
  })

  it('marks module start before Vue mounts', async () => {
    await markBootStarted()
    expect(bootWindow().__guijiBootModule).toBe(true)
    expect(bootWindow().__guijiBootState).toBe('loading')
    expect(mocks.markBootStarted).toHaveBeenCalledTimes(1)
  })

  it('requests the native window exactly once after the first paint', async () => {
    await showMainWindowOnce()
    await showMainWindowOnce()
    expect(mocks.showMainWindow).toHaveBeenCalledTimes(1)
    expect(bootWindow().__guijiBootShown).toBe(true)
    expect(bootWindow().__guijiBootState).toBe('ready')
  })

  it('does not throw when the native command is unavailable', async () => {
    mocks.showMainWindow.mockRejectedValueOnce(new Error('not tauri'))
    await expect(showMainWindowOnce()).resolves.toBeUndefined()
    expect(bootWindow().__guijiBootShown).toBe(true)
  })

  it('records a failed frontend state for the native watchdog', () => {
    markBootError('load failed')
    expect(bootWindow().__guijiBootState).toBe('error')
    expect(bootWindow().__guijiBootError).toBe('load failed')
  })
})
