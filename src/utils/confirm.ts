/**
 * 破坏性确认框公共选项。
 * Naive UI 焦点陷阱默认聚焦首个可聚焦元素；隐藏右上角关闭按钮后，
 * 对话框操作区的负按钮（取消）先于正按钮渲染，默认焦点因此落在取消。
 */
export const CANCEL_FOCUS_DIALOG = { closable: false } as const
