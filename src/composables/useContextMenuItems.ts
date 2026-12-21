import type { Component } from 'vue'
import {
  CheckSquare, Clipboard, ClipboardList, ClipboardPaste, Copy, Download, Eraser,
  FileText, FolderInput, FolderPlus, FolderSymlink, Info, ListFilter, Merge, Pencil,
  PencilLine, Play, Plus, Radar, Scissors, SquareCheckBig, Star, Tag, Trash2, Undo2,
} from 'lucide-vue-next'
import { useAppStore } from '../store/app'
import type { MenuTarget } from '../store/contextMenu'
import type { Site } from '../types'

export interface MenuItem {
  kind: string
  label: string
  icon?: Component
  shortcut?: string
  danger?: boolean
  disabled?: boolean
}

export interface MenuGroup {
  items: MenuItem[]
}

function sitesFor(target: Extract<MenuTarget, { kind: 'site' | 'recycle' }>, store: ReturnType<typeof useAppStore>): Site[] {
  const ids = new Set(target.ids)
  const pool = target.kind === 'recycle'
    ? store.data.recycleBin.map(t => t.site)
    : store.data.sites
  return pool.filter(s => ids.has(s.id))
}

/**
 * 按目标类型生成菜单。右键和行尾菜单共用同一份定义，保证动作一致；
 * 多选只保留适用的批量动作，单项才显示编辑/信息。
 */
export function buildContextMenuItems(target: MenuTarget): MenuGroup[] {
  const store = useAppStore()
  switch (target.kind) {
    case 'site': {
      const sites = sitesFor(target, store)
      if (!sites.length) return []
      const multi = sites.length > 1
      return [
        {
          items: [
            { kind: 'open', label: multi ? `打开所选（${sites.length}）` : '在浏览器中打开', icon: Play, shortcut: 'Enter' },
            { kind: 'star', label: sites.every(s => s.starred) ? '取消星标' : '添加星标', icon: Star },
            { kind: 'copy-url', label: '复制网址', icon: Copy, shortcut: 'Ctrl+C' },
            { kind: 'copy-name', label: '复制名称', icon: Clipboard },
            { kind: 'copy-md', label: '复制为 Markdown', icon: FileText },
          ],
        },
        {
          items: [
            ...(multi ? [] : [{ kind: 'edit', label: '编辑', icon: Pencil, shortcut: 'F2' }]),
            { kind: 'move', label: '移动分类…', icon: FolderInput },
            { kind: 'tag', label: '添加标签…', icon: Tag },
            { kind: 'check', label: multi ? '检测所选' : '检测此网站', icon: Radar },
            ...(multi ? [{ kind: 'export', label: '导出所选 Markdown', icon: Download }] : []),
          ],
        },
        {
          items: [
            ...(!multi ? [{ kind: 'detail', label: '网站信息', icon: Info }] : []),
            { kind: 'delete', label: multi ? '删除所选（移入回收站）' : '删除（移入回收站）', icon: Trash2, danger: true, shortcut: 'Del' },
          ],
        },
      ]
    }
    case 'category':
      return [
        {
          items: [
            { kind: 'add-site', label: '添加网站', icon: Plus },
            ...(target.depth < 2 ? [{ kind: 'add-sub', label: '新建子分类', icon: FolderPlus }] : []),
            { kind: 'rename', label: '重命名', icon: PencilLine },
          ],
        },
        {
          items: [
            { kind: 'move-category', label: '移动分类…', icon: FolderSymlink },
            { kind: 'check-category', label: '检测此分类', icon: Radar },
            { kind: 'export-category', label: '导出 Markdown', icon: Download },
          ],
        },
        { items: [{ kind: 'delete-category', label: '删除分类', icon: Trash2, danger: true }] },
      ]
    case 'tag':
      return [
        {
          items: [
            { kind: 'rename-tag', label: '重命名标签', icon: PencilLine },
            { kind: 'merge-tag', label: '合并标签…', icon: Merge },
          ],
        },
        { items: [{ kind: 'check-tag', label: '检测关联网站', icon: Radar }] },
        { items: [{ kind: 'delete-tag', label: '删除标签', icon: Trash2, danger: true }] },
      ]
    case 'recycle': {
      const sites = sitesFor(target, store)
      if (!sites.length) return []
      const multi = sites.length > 1
      return [
        {
          items: [
            { kind: 'restore', label: multi ? `恢复所选（${sites.length}）` : '恢复', icon: Undo2 },
            { kind: 'copy-recycle-url', label: '复制网址', icon: Copy },
          ],
        },
        { items: [{ kind: 'permanent-delete', label: '彻底删除…', icon: Eraser, danger: true }] },
      ]
    }
    case 'site-blank': {
      const hasSites = store.data.sites.length > 0
      return [
        {
          items: [
            { kind: 'add-site', label: '添加网站…', icon: Plus },
            { kind: 'add-batch', label: '批量添加…', icon: ClipboardList },
            { kind: 'add-clipboard', label: '从剪贴板添加…', icon: Clipboard },
          ],
        },
        {
          items: [
            { kind: 'select-all', label: '全选', icon: SquareCheckBig, shortcut: 'Ctrl+A', disabled: !hasSites },
            { kind: 'list-settings', label: '列表显示设置…', icon: ListFilter },
          ],
        },
      ]
    }
    case 'native': {
      const readOnly = target.readonly
      return [
        {
          items: [
            { kind: 'native-undo', label: '撤销', icon: Undo2, shortcut: 'Ctrl+Z', disabled: readOnly },
            { kind: 'native-cut', label: '剪切', icon: Scissors, shortcut: 'Ctrl+X', disabled: readOnly || !target.hasSelection },
            { kind: 'native-copy', label: '复制', icon: Copy, shortcut: 'Ctrl+C', disabled: !target.hasSelection },
            { kind: 'native-paste', label: '粘贴', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: readOnly },
          ],
        },
        { items: [{ kind: 'native-select-all', label: '全选', icon: CheckSquare, shortcut: 'Ctrl+A' }] },
      ]
    }
    default:
      return []
  }
}
