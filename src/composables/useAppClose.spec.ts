// @vitest-environment happy-dom
import { setActivePinia, createPinia } from 'pinia'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useAppStore } from '../store/app'
import { useAppClose } from './useAppClose'

const closeWindowMock = vi.fn()
const hideMainWindowMock = vi.fn()
const isTrayAvailableMock = vi.fn()
const exitAppMock = vi.fn()
vi.mock('../api', () => ({
  closeWindow: (...args: unknown[]) => closeWindowMock(...args),
  hideMainWindow: (...args: unknown[]) => hideMainWindowMock(...args),
  isTrayAvailable: (...args: unknown[]) => isTrayAvailableMock(...args),
  exitApp: (...args: unknown[]) => exitAppMock(...args),
  setSettings: vi.fn().mockResolvedValue(undefined),
}))

describe('useAppClose', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    closeWindowMock.mockReset().mockResolvedValue(undefined)
    hideMainWindowMock.mockReset().mockResolvedValue(undefined)
    isTrayAvailableMock.mockReset().mockResolvedValue(true)
    exitAppMock.mockReset().mockResolvedValue(undefined)
  })

  it('直接退出并保存上次浏览位置', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'exit'
    const { requestClose } = useAppClose(() => null)
    await requestClose()
    expect(closeWindowMock).toHaveBeenCalledTimes(1)
  })

  it('每次询问时先确认，确认后才退出', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'ask'
    let options: Record<string, unknown> | undefined
    const { requestClose } = useAppClose(() => ({
      warning: (value: Record<string, unknown>) => { options = value },
    }))
    await requestClose()
    expect(closeWindowMock).not.toHaveBeenCalled()
    expect(options).toBeTruthy()
    await (options!.onPositiveClick as () => Promise<void>)()
    expect(closeWindowMock).toHaveBeenCalledTimes(1)
  })

  it('保存失败时取消确认不会退出', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'exit'
    store.saveError = 'disk full'
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { requestClose } = useAppClose(() => null)
    await requestClose()
    expect(closeWindowMock).not.toHaveBeenCalled()
  })

  it('托盘可用时最小化到托盘，不可用时回退退出', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'minimize'
    isTrayAvailableMock.mockResolvedValue(true)
    const { requestClose } = useAppClose(() => null)
    await requestClose()
    expect(hideMainWindowMock).toHaveBeenCalledTimes(1)
    expect(closeWindowMock).not.toHaveBeenCalled()

    isTrayAvailableMock.mockResolvedValue(false)
    await requestClose()
    expect(closeWindowMock).toHaveBeenCalledTimes(1)
  })

  it('隐藏失败保留主窗和数据，并提示处理方法', async () => {
    const store = useAppStore()
    const flash = vi.spyOn(store, 'flash')
    store.settings.closeAction = 'minimize'
    hideMainWindowMock.mockRejectedValueOnce(new Error('unavailable'))
    await useAppClose(() => null).requestClose()
    expect(flash).toHaveBeenCalled()
    expect(closeWindowMock).not.toHaveBeenCalled()
  })

  it('托盘退出不受最小化偏好影响', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'minimize'
    isTrayAvailableMock.mockResolvedValue(true)
    const { requestExit } = useAppClose(() => null)
    await requestExit()
    expect(exitAppMock).toHaveBeenCalledTimes(1)
    expect(hideMainWindowMock).not.toHaveBeenCalled()
    expect(closeWindowMock).not.toHaveBeenCalled()
  })

  it('托盘退出在保存失败取消时不退出', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'exit'
    store.saveError = 'disk full'
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { requestExit } = useAppClose(() => null)
    await requestExit()
    expect(exitAppMock).not.toHaveBeenCalled()
  })

  it('托盘退出在保存中不退出', async () => {
    const store = useAppStore()
    store.settings.closeAction = 'exit'
    store.saving = true
    const { requestExit } = useAppClose(() => null)
    await requestExit()
    expect(exitAppMock).not.toHaveBeenCalled()
  })
})
