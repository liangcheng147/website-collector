import { actionsFor } from './state'


export const selectionActions = actionsFor({
  toggleSelect(id: string) {
    const i = this.selectedIds.indexOf(id)
    if (i >= 0) this.selectedIds.splice(i, 1)
    else this.selectedIds.push(id)
    this.lastSelectedId = id
  },
  selectOne(id: string) {
    this.selectedIds = [id]
    this.lastSelectedId = id
  },
  selectRange(id: string) {
    const ids = this.filteredSites.map(s => s.id)
    const cur = ids.indexOf(id)
    if (cur < 0) { this.selectedIds = [id]; this.lastSelectedId = id; return }
    const anchor = ids.indexOf(this.lastSelectedId ?? id)
    if (anchor < 0) { this.selectedIds = [id]; this.lastSelectedId = id; return }
    const from = Math.min(cur, anchor)
    const to = Math.max(cur, anchor)
    this.selectedIds = ids.slice(from, to + 1)
    this.lastSelectedId = id
  },
  selectAllVisible() {
    const ids = this.filteredSites.map(s => s.id)
    const selected = new Set(this.selectedIds)
    if (ids.length && ids.every(i => selected.has(i))) this.selectedIds = []
    else this.selectedIds = ids
  },
  clearSelection() {
    this.selectedIds = []
    this.lastSelectedId = null
    this.activeId = null
  },
  deleteSelected() { this.deleteSites([...this.selectedIds]) },

  selectRelative(dir: 'up' | 'down') {
    const list = this.filteredSites
    if (!list.length) return
    const ids = list.map(s => s.id)
    let idx = this.activeId ? ids.indexOf(this.activeId) : -1
    idx = dir === 'down' ? Math.min(idx + 1, ids.length - 1) : Math.max(idx - 1, 0)
    this.activeId = ids[idx]
    this.selectOne(this.activeId)
  },
  deleteSelectedToRecycle() {
    if (this.selectedIds.length) this.deleteSites([...this.selectedIds])
    this.clearSelection()
  },
})
