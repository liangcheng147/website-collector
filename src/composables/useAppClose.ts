import { h, ref } from 'vue'
import { NCheckbox, NText, useDialog } from 'naive-ui'
import { useAppStore } from '../store/app'
import { CANCEL_FOCUS_DIALOG } from '../utils/confirm'
import * as api from '../api'

type DialogLike = {
  warning(options: Record<string, unknown>): unknown
}

/**
 * 统一关闭入口：标题栏按钮、Alt+F4 和原生窗口关闭都走这里。
 * 保存失败先确认；关闭行为为 ask 时询问，可记住选择。
 */
export function useAppClose(providedDialog?: () => DialogLike | null | undefined) {
  const store = useAppStore()
  let dialog: DialogLike | null = null
  if (!providedDialog) {
    try { dialog = useDialog() as DialogLike } catch { dialog = null }
  }
  const getDialog = (): DialogLike | null => (providedDialog ? providedDialog() ?? null : dialog)

  async function finish() {
    if (store.settings.restoreLastView !== false) await store.rememberView()
    await api.closeWindow()
  }

  /** 明确退出：不受 closeAction 影响，保存/错误检查与普通关闭一致。 */
  async function requestExit() {
    if (store.saving) { store.flash('正在保存，请稍后退出'); return }
    if (store.saveError && !window.confirm('收藏尚未保存，退出会丢失未保存的改动。仍然退出？')) return
    if (store.settings.restoreLastView !== false) await store.rememberView()
    await api.exitApp()
  }

  async function requestClose() {
    if (store.saving) { store.flash('正在保存，请稍后关闭'); return }
    if (store.saveError && !window.confirm('收藏尚未保存，关闭会丢失未保存的改动。仍然关闭？')) return
    if (store.settings.closeAction === 'minimize') {
      const available = await api.isTrayAvailable().catch(() => false)
      if (available) {
        try { await api.hideMainWindow() }
        catch { store.flash('无法隐藏窗口，请在常规设置中重新开启托盘常驻或选择退出应用') }
        return
      }
    }
    if (store.settings.closeAction !== 'ask') { await finish(); return }
    const d = getDialog()
    if (!d) { await finish(); return }
    const remember = ref(false)
    d.warning({
      ...CANCEL_FOCUS_DIALOG,
      title: '退出应用',
      content: () => h('div', { style: 'display:flex;flex-direction:column;gap:10px' }, [
        h(NText, null, { default: () => '确定退出 SiteCollector？' }),
        h(NCheckbox, {
          checked: remember.value,
          'onUpdate:checked': (v: boolean) => { remember.value = v },
        }, { default: () => '记住选择，之后直接退出' }),
      ]),
      positiveText: '退出',
      negativeText: '取消',
      onPositiveClick: async () => {
        if (remember.value) await store.updateSettings({ closeAction: 'exit' })
        await finish()
      },
    })
  }

  return { requestClose, requestExit }
}
