<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import ContextMenu from './ContextMenu.vue'
import { buildContextMenuItems } from '../composables/useContextMenuItems'
import { useContextMenuStore, type MenuTarget } from '../store/contextMenu'
import { useAppStore } from '../store/app'

const emit = defineEmits<{ action: [kind: string, target: MenuTarget] }>()
const menuStore = useContextMenuStore()
const store = useAppStore()
const groups = computed(() => menuStore.target ? buildContextMenuItems(menuStore.target) : [])

let nativeEl: HTMLElement | null = null
let nativeSelection: { start: number; end: number } | null = null
let nativeRange: Range | null = null

function isTextInput(el: HTMLElement): boolean {
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '') return true
  if (el instanceof HTMLTextAreaElement) return true
  if (!(el instanceof HTMLInputElement)) return false
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'range'].includes(el.type)
}

function nativeTarget(el: HTMLElement): MenuTarget | null {
  const native = el.closest('input, textarea, [contenteditable="true"], [contenteditable=""]') as HTMLElement | null
  if (!native || !isTextInput(native as HTMLInputElement)) return null
  const disabled = (native as HTMLInputElement).disabled || native.getAttribute('aria-disabled') === 'true'
  if (disabled) return null
  const readonly = native.isContentEditable
    ? native.getAttribute('contenteditable') !== 'true'
    : !!(native as HTMLInputElement).readOnly
  const hasSelection = native instanceof HTMLInputElement || native instanceof HTMLTextAreaElement
    ? native.selectionStart !== native.selectionEnd
    : !!window.getSelection()?.toString()
  nativeEl = native
  nativeSelection = native instanceof HTMLInputElement || native instanceof HTMLTextAreaElement
    ? { start: native.selectionStart ?? 0, end: native.selectionEnd ?? 0 }
    : null
  nativeRange = null
  if (native.isContentEditable) {
    const sel = window.getSelection()
    if (sel && sel.rangeCount) nativeRange = sel.getRangeAt(0).cloneRange()
  }
  return { kind: 'native', readonly, disabled, hasSelection }
}

function targetFromEvent(e: MouseEvent): MenuTarget | null {
  const el = e.target as HTMLElement | null
  if (!el) return null
  const native = nativeTarget(el)
  if (native) return native
  const site = el.closest('[data-ctx="site"]') as HTMLElement | null
  if (site) {
    const id = site.dataset.siteId
    if (!id) return null
    if (!store.selectedIds.includes(id)) store.selectOne(id)
    const ids = store.selectedIds.filter(selected => store.filteredSites.some(s => s.id === selected))
    return { kind: 'site', ids: ids.length ? ids : [id], anchorId: id }
  }
  const category = el.closest('[data-ctx="category"]') as HTMLElement | null
  if (category?.dataset.categoryId) {
    return { kind: 'category', id: category.dataset.categoryId, depth: Number(category.dataset.depth ?? 0) }
  }
  const tag = el.closest('[data-ctx="tag"]') as HTMLElement | null
  if (tag?.dataset.tag) return { kind: 'tag', name: tag.dataset.tag }
  const recycle = el.closest('[data-ctx="recycle"]') as HTMLElement | null
  if (recycle?.dataset.recycleId) {
    return { kind: 'recycle', ids: [recycle.dataset.recycleId], anchorId: recycle.dataset.recycleId }
  }
  if (el.closest('[data-ctx="site-blank"]')) return { kind: 'site-blank' }
  return null
}

function restoreNativeSelection() {
  const el = nativeEl
  if (!el) return
  el.focus({ preventScroll: true })
  if (nativeSelection && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    el.setSelectionRange(nativeSelection.start, nativeSelection.end)
  } else if (nativeRange) {
    const sel = window.getSelection()
    if (sel) {
      sel.removeAllRanges()
      sel.addRange(nativeRange)
    }
  }
}

function close() {
  menuStore.close()
  restoreNativeSelection()
}

function onContextmenu(e: MouseEvent) {
  // 只阻止浏览器默认菜单，不 stopPropagation：业务组件的 contextmenu 仍照常传播。
  e.preventDefault()
  const target = targetFromEvent(e)
  if (!target) { close(); return }
  menuStore.openMenu(target, e.clientX, e.clientY)
}

async function handleNative(kind: string) {
  const el = nativeEl
  if (!el) return
  restoreNativeSelection()
  try {
    if (kind === 'native-undo') document.execCommand('undo')
    else if (kind === 'native-cut') document.execCommand('cut')
    else if (kind === 'native-copy') document.execCommand('copy')
    else if (kind === 'native-select-all') {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select()
      else document.execCommand('selectAll')
    } else if (kind === 'native-paste') {
      if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable')
      const text = await navigator.clipboard.readText()
      document.execCommand('insertText', false, text)
    }
  } catch {
    store.flash('无法读取剪贴板，请使用 Ctrl+V 手动粘贴', 5000)
  }
}

function onAction(kind: string) {
  const target = menuStore.target
  if (!target) return
  menuStore.close()
  if (target.kind === 'native') {
    void handleNative(kind)
    return
  }
  emit('action', kind, target)
}

onMounted(() => document.addEventListener('contextmenu', onContextmenu))
onBeforeUnmount(() => {
  document.removeEventListener('contextmenu', onContextmenu)
  menuStore.close()
})
</script>

<template>
  <ContextMenu
    v-if="menuStore.open && groups.length"
    :x="menuStore.x"
    :y="menuStore.y"
    :groups="groups"
    @action="onAction"
    @close="close"
  />
</template>
