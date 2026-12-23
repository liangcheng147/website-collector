import { useDialog } from 'naive-ui'
import { useAppStore } from '../store/app'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'

type DialogLike = {
  warning(options: Record<string, unknown>): unknown
}

/**
 * 站点删除与批量星标的统一确认入口。
 * 工具栏、右键菜单、更多操作、Delete 快捷键都必须走这里，避免任一入口绕过确认。
 */
export function useRiskConfirm(providedDialog?: () => DialogLike | null | undefined) {
  const store = useAppStore()
  let dialog: DialogLike | null = null
  if (!providedDialog) {
    // 组件单元测试可能不带 NDialogProvider 直接挂载，此时退回直接执行；
    // 正式应用与带 provider 的回归测试始终经过确认对话框。
    try { dialog = useDialog() as DialogLike } catch { dialog = null }
  }
  const getDialog = (): DialogLike | null => (providedDialog ? providedDialog() ?? null : dialog)

  function guard(options: { title: string; content: string; positiveText: string; onConfirm: () => void }) {
    const d = getDialog()
    if (!d) { options.onConfirm(); return }
    d.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: options.title,
      content: options.content,
      positiveText: options.positiveText,
      negativeText: '取消',
      onPositiveClick: options.onConfirm,
    })
  }

  function requestDelete(ids: string[], after?: () => void) {
    const targets = store.data.sites.filter(s => ids.includes(s.id))
    if (!targets.length) return
    const undo = targets.length > 1 || store.settings.singleDeleteUndo !== false
    const run = () => {
      store.deleteSites(targets.map(s => s.id), { undo })
      after?.()
    }
    if (targets.length <= 1) { run(); return }
    // 删除是强制保护：批量确认开关只影响批量星标，删除始终确认。
    const starred = targets.filter(s => s.starred).length
    guard({
      title: '移入回收站',
      content: `确定将选中的 ${targets.length} 个网站移入回收站？其中 ${starred} 个已加星标。移入后可在回收站恢复，也可按 Ctrl+Z 撤销。`,
      positiveText: '移入回收站',
      onConfirm: run,
    })
  }

  function requestStar(ids: string[]) {
    const targets = store.data.sites.filter(s => ids.includes(s.id))
    if (!targets.length) return
    const starred = !targets.every(s => s.starred)
    const run = () => store.setStarredSites(targets.map(s => s.id), starred)
    if (targets.length <= 1 || store.settings.batchConfirm === false) { run(); return }
    guard({
      title: '批量修改星标',
      content: `确定将选中的 ${targets.length} 个网站${starred ? '添加' : '取消'}星标？可按 Ctrl+Z 撤销。`,
      positiveText: starred ? '添加星标' : '取消星标',
      onConfirm: run,
    })
  }

  return { requestDelete, requestStar }
}
