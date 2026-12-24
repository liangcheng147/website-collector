import { actionsFor } from './state'
import {
  resolveTheme,
  applyShellVars,
  normalizePaletteId,
  type Palette,
} from '../theme'
import type { Settings } from '../types'
import * as api from '../api'
import { collectAllIds } from './tree'

export const THEME_CACHE_KEY = 'site-collector-theme'
export const PALETTE_CACHE_KEY = 'site-collector-palette'
export const ZOOM_CACHE_KEY = 'site-collector-zoom'
export const SEARCH_HISTORY_CLEARED_EVENT = 'site-collector-search-history-cleared'

export type AppearancePreview = Pick<Settings, 'theme' | 'palette'>
export type SaveAppearanceResult = { ok: true } | { ok: false; error: string }

let systemThemeMedia: MediaQueryList | null = null
let systemThemeListener: ((e: MediaQueryListEvent) => void) | null = null
/** 应用/取消代次：关闭弹窗后迟到的保存失败不再恢复预览。 */
let appearanceApplyToken = 0

function writeAppearanceCache(s: Pick<Settings, 'theme' | 'palette' | 'zoom'>): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(THEME_CACHE_KEY, s.theme)
    localStorage.setItem(PALETTE_CACHE_KEY, normalizePaletteId(s.palette))
    const zoom = Math.min(200, Math.max(80, Math.round(Number(s.zoom) || 100)))
    localStorage.setItem(ZOOM_CACHE_KEY, String(zoom))
  } catch { /* 缓存失败不阻止已生效设置 */ }
}

export const settingsActions = actionsFor({
  applyAppearance() {
    if (typeof document === 'undefined') return
    const preview = this.appearancePreview
    const current = preview ? { ...this.settings, ...preview } : this.settings
    const { dark, palette } = resolveTheme(current, this.systemDark)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.palette = palette.id
    applyShellVars(palette, dark)

    const app = document.querySelector('.app') as HTMLElement | null
    if (!app) return
    const scale = (this.zoomPreview ?? this.settings.zoom) / 100
    document.documentElement.style.setProperty('--overlay-scale', String(scale))
    if (scale === 1) {
      app.style.transform = ''
      app.style.transformOrigin = ''
      app.style.width = ''
      app.style.height = ''
    } else {
      app.style.transform = `scale(${scale})`
      app.style.transformOrigin = '0 0'
      app.style.width = `${100 / scale}%`
      app.style.height = `${100 / scale}%`
    }
  },
  /** 预览主题或显示模式：仅更新界面，不写入设置文件或启动缓存。 */
  previewAppearance(patch: Partial<AppearancePreview>) {
    const next: Partial<AppearancePreview> = { ...(this.appearancePreview ?? {}) }
    if (patch.theme !== undefined && ['system', 'light', 'dark'].includes(patch.theme)) {
      next.theme = patch.theme
    }
    if (patch.palette !== undefined) next.palette = normalizePaletteId(patch.palette)
    this.appearancePreview = next
    this.applyAppearance()
  },
  /** 缩放拖动预览：只更新界面，不写入设置文件。 */
  previewZoom(zoom: number) {
    this.zoomPreview = Math.min(200, Math.max(80, Math.round(Number(zoom) || 100)))
    this.applyAppearance()
  },
  clearZoomPreview() {
    if (this.zoomPreview === null) return
    this.zoomPreview = null
    this.applyAppearance()
  },
  /** 取消未应用的外观预览并恢复先前外观。 */
  cancelAppearancePreview() {
    appearanceApplyToken++
    if (!this.appearancePreview) return
    this.appearancePreview = null
    this.applyAppearance()
  },
  /** 应用并保存外观：成功后更新启动缓存；失败保留预览供重试。 */
  async applyAppearancePreview(): Promise<SaveAppearanceResult> {
    const preview = this.appearancePreview
    if (!preview) return { ok: true }
    const token = ++appearanceApplyToken
    const previous = this.settings
    const next: Settings = {
      ...this.settings,
      ...preview,
      palette: normalizePaletteId(preview.palette ?? this.settings.palette),
    }
    this.settings = next
    this.appearancePreview = null
    this.applyAppearance()
    try {
      await api.setSettings(this.settings)
      writeAppearanceCache(this.settings)
      return { ok: true }
    } catch (e) {
      // 只回滚外观字段，保留等待期间已生效的其他设置修改
      this.settings = { ...this.settings, theme: previous.theme, palette: previous.palette }
      // 弹窗仍在等待重试则保留预览；已关闭/取消则不恢复预览
      this.appearancePreview = token === appearanceApplyToken ? preview : null
      this.applyAppearance()
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  },
  /** 将当前已生效的外观写入 localStorage，供下次启动首帧使用。 */
  syncAppearanceCache() {
    writeAppearanceCache(this.settings)
  },
  /** 监听系统深浅色变化；可重入，卸载端调用 stop 配对清理。 */
  startSystemThemeWatch() {
    if (typeof window === 'undefined' || !window.matchMedia) return
    this.systemThemeRefs++
    if (this.systemThemeRefs > 1) return
    systemThemeMedia = window.matchMedia('(prefers-color-scheme: dark)')
    this.systemDark = systemThemeMedia.matches
    systemThemeListener = (e: MediaQueryListEvent) => {
      this.systemDark = e.matches
      this.applyAppearance()
    }
    systemThemeMedia.addEventListener('change', systemThemeListener)
  },
  stopSystemThemeWatch() {
    if (this.systemThemeRefs <= 0) return
    this.systemThemeRefs--
    if (this.systemThemeRefs > 0) return
    if (systemThemeMedia && systemThemeListener) {
      systemThemeMedia.removeEventListener('change', systemThemeListener)
    }
    systemThemeMedia = null
    systemThemeListener = null
  },
  async updateSettings(patch: Partial<Settings>) {
    const normalizedPatch = patch.palette !== undefined
      ? { ...patch, palette: normalizePaletteId(patch.palette) }
      : patch
    if (normalizedPatch.zoom !== undefined) this.zoomPreview = null
    this.settings = { ...this.settings, ...normalizedPatch }
    this.applyAppearance()
    try {
      await api.setSettings(this.settings)
      if (normalizedPatch.theme !== undefined || normalizedPatch.palette !== undefined || normalizedPatch.zoom !== undefined) {
        writeAppearanceCache(this.settings)
      }
    } catch (e) {
      this.flash('设置保存失败：' + e)
    }
  },
  toggleCategoryCollapse(id: string) {
    const ids = this.settings.collapsedCategories
    void this.updateSettings({ collapsedCategories: ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id] })
  },
  expandAllCategories() {
    void this.updateSettings({ collapsedCategories: [] })
  },
  collapseAllCategories() {
    void this.updateSettings({ collapsedCategories: collectAllIds(this.data.categories) })
  },
})

export function paletteForSettings(s: Pick<Settings, 'palette'>): Palette {
  return resolveTheme({ theme: 'light', palette: s.palette }).palette
}
