import * as api from '../api'

/**
 * 启动桥：让原生侧知道前端脚本是否真的开始执行，并在首帧绘制后请求显示窗口。
 * 浏览器（无 Tauri 运行时）里命令会失败，但界面仍按已渲染状态继续，不影响 E2E。
 */
declare global {
  interface Window {
    __guijiBootModule?: boolean
    __guijiBootShown?: boolean
    __guijiBootState?: 'booting' | 'loading' | 'ready' | 'error'
    __guijiBootError?: string
  }
}

export async function markBootStarted(): Promise<void> {
  if (typeof window === 'undefined') return
  window.__guijiBootModule = true
  window.__guijiBootState = 'loading'
  try { await api.markBootStarted() } catch { /* 浏览器或旧后端：原生看门狗会兜底 */ }
}

export async function showMainWindowOnce(): Promise<void> {
  if (typeof window === 'undefined') return
  if (window.__guijiBootShown) return
  window.__guijiBootShown = true
  window.__guijiBootState = 'ready'
  try { await api.showMainWindow() } catch { /* 浏览器环境无需原生窗口 */ }
}

export function markBootError(error: unknown): void {
  if (typeof window === 'undefined') return
  window.__guijiBootState = 'error'
  window.__guijiBootError = error instanceof Error ? error.message : String(error)
}
