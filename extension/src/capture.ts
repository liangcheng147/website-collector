import type { Entry } from './api'

// Runs only after the user invokes our menu. The host owns the position;
// the isolated extension frame owns all user data, storage and controls.
export async function openCapture(entry: Entry, tabId?: number, pageUrl?: string) {
  const key = 'capture-' + crypto.randomUUID()
  const storage = chrome.storage.session
  const session = await storage.get(null)
  await storage.remove(Object.keys(session).filter(k => k.startsWith('capture-') && session[k]?.expires < Date.now()))
  const expires = Date.now() + 60000
  const url = chrome.runtime.getURL('index.html?capture=' + key)
  if (tabId !== undefined && pageUrl && /^https?:\/\//i.test(pageUrl)) {
    await storage.set({ [key]: { entry, expires, tabId } })
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        args: [url, key, pageUrl],
        func: async (src: string, handle: string, expected: string) => {
          if (location.href !== expected || innerWidth < 300 || innerHeight < 320) return null
          const state = globalThis as typeof globalThis & {
            guiji?: { host: HTMLElement; frame: HTMLIFrameElement; key: string }
          }
          if (state.guiji?.host.isConnected) {
            state.guiji.frame.contentWindow?.focus()
            return state.guiji.key
          }
          const host = document.createElement('div')
          host.style.cssText = 'all:initial!important;position:fixed!important;inset:16px 16px auto auto!important;width:min(380px,100vw - 32px)!important;height:auto!important;max-height:calc(100vh - 32px)!important;overflow:hidden!important;border-radius:12px!important;box-shadow:0 8px 32px #001b2633,0 0 0 1px #64767840!important;z-index:2147483647!important'
          const shadow = host.attachShadow({ mode: 'closed' })
          const frame = document.createElement('iframe')
          frame.title = '归集 · 收藏网页'
          frame.style.cssText = 'display:block;border:0;width:100%;height:160px;max-height:calc(100vh - 32px)'
          frame.src = src
          shadow.append(frame)
          const origin = new URL(src).origin
          return new Promise<string | null>(resolve => {
            const remove = () => {
              clearTimeout(timeout)
              window.removeEventListener('message', receive)
              host.remove()
              if (state.guiji?.host === host) delete state.guiji
            }
            const receive = (e: MessageEvent) => {
              if (e.origin !== origin || e.source !== frame.contentWindow) return
              if (e.data?.guiji === 'close') return remove()
              if (e.data?.guiji !== 'size' || !Number.isFinite(e.data.height)) return
              clearTimeout(timeout)
              frame.style.height = Math.min(590, Math.max(130, e.data.height)) + 'px'
              if (state.guiji?.host !== host) frame.contentWindow?.focus()
              state.guiji = { host, frame, key: handle }
              resolve(handle)
            }
            const timeout = setTimeout(() => { remove(); resolve(null) }, 2200)
            window.addEventListener('message', receive)
            document.documentElement.append(host)
          })
        },
      })
      const previous = result?.result
      if (previous === key) return
      if (previous) {
        const accepted = await chrome.runtime.sendMessage({ previous, next: key })
        if (!accepted) await storage.remove(key)
        return
      }
    } catch {
      // Some documents disallow scripting or extension frames.
    }
  }
  await storage.set({ [key]: { entry, expires } })
  try {
    const parent = await chrome.windows.getLastFocused().catch(() => null)
    const position = parent?.width && parent.left !== undefined && parent.top !== undefined
      ? { left: parent.left + Math.max(0, parent.width - 412), top: parent.top + 80 } : {}
    await chrome.windows.create({
      url: url + '&fallback=1', type: 'popup', width: 396, height: 360, focused: true, ...position,
    })
  } catch {
    await storage.remove(key)
  }
}
