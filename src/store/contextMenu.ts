import { defineStore } from 'pinia'

/**
 * 右键菜单目标快照。打开菜单时锁定 ID/名称，菜单关闭后动作只使用这份快照，
 * 避免用户在菜单打开期间改变选择导致误操作。
 */
export type MenuTarget =
  | { kind: 'site'; ids: string[]; anchorId: string }
  | { kind: 'category'; id: string; depth: number }
  | { kind: 'tag'; name: string }
  | { kind: 'recycle'; ids: string[]; anchorId: string }
  | { kind: 'site-blank' }
  | { kind: 'native'; readonly: boolean; disabled: boolean; hasSelection: boolean }

export const useContextMenuStore = defineStore('contextMenu', {
  state: () => ({
    open: false,
    x: 0,
    y: 0,
    target: null as MenuTarget | null,
  }),
  actions: {
    openMenu(target: MenuTarget, x: number, y: number) {
      this.target = target
      this.x = x
      this.y = y
      this.open = true
    },
    close() {
      this.open = false
      this.target = null
    },
  },
})
