import { actionsFor } from './state'
import { resolveTheme, applyShellVars } from '../theme'
import type { Settings } from '../types'
import * as api from '../api'
import { collectAllIds } from './tree'

export const settingsActions = actionsFor({
  applyAppearance() {
    if (typeof document === 'undefined') return
    const { dark, palette } = resolveTheme(this.settings)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.palette = palette.id
    applyShellVars(palette, dark)

    const app = document.querySelector('.app') as HTMLElement | null
    if (!app) return
    const scale = this.settings.zoom / 100
    if (scale === 1) {
      app.style.transform = ''
      app.style.width = ''
      app.style.height = ''
    } else {
      app.style.transform = `scale(${scale})`
      app.style.transformOrigin = '0 0'
      app.style.width = `${100 / scale}%`
      app.style.height = `${100 / scale}%`
    }
  },
  async updateSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch }
    this.applyAppearance()
    if (patch.theme) try { localStorage.setItem('site-collector-theme', patch.theme) } catch { /* ignore */ }
    if (patch.palette) try { localStorage.setItem('site-collector-palette', patch.palette) } catch { /* ignore */ }
    try { await api.setSettings(this.settings) } catch (e) { this.flash('设置保存失败：' + e) }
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
