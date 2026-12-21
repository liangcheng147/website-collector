<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { MenuGroup, MenuItem } from '../composables/useContextMenuItems'

const props = defineProps<{ x: number; y: number; groups: MenuGroup[] }>()
const emit = defineEmits<{ action: [kind: string]; close: [] }>()

const menuRef = ref<HTMLElement>()
const pos = ref({ x: props.x, y: props.y })
const active = ref(0)
const flat = computed(() => props.groups.flatMap(g => g.items))
const enabled = computed(() => flat.value.map((item, i) => item.disabled ? -1 : i).filter(i => i >= 0))
let previousFocus: HTMLElement | null = null
let openedAt = 0

function firstEnabled(): number { return enabled.value[0] ?? -1 }
function move(delta: number) {
  const list = enabled.value
  if (!list.length) return
  const current = list.indexOf(active.value)
  const next = current < 0 ? 0 : (current + delta + list.length) % list.length
  active.value = list[next]
}
function activate(item: MenuItem) {
  if (item.disabled) return
  emit('action', item.kind)
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); move(1); return }
  if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); move(-1); return }
  if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); active.value = firstEnabled(); return }
  if (e.key === 'End') { e.preventDefault(); e.stopPropagation(); active.value = enabled.value[enabled.value.length - 1] ?? -1; return }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault(); e.stopPropagation()
    const item = flat.value[active.value]
    if (item) activate(item)
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation()
    emit('close')
  }
}
function onDocPointerDown(e: PointerEvent) {
  if (menuRef.value && !menuRef.value.contains(e.target as Node)) emit('close')
}
function onScroll(e: Event) {
  const target = e.target as Node | null
  // 聚焦菜单时浏览器可能滚动列表；这不是用户滚动，不能因此关闭菜单。
  if (Date.now() - openedAt < 150) return
  if (!target || target === document || target === document.documentElement || target === document.body) return
  if (!menuRef.value?.contains(target)) emit('close')
}
function onWheel(e: WheelEvent) {
  if (menuRef.value?.contains(e.target as Node)) return
  emit('close')
}
function restoreFocus() {
  const el = previousFocus
  if (el && el.isConnected && typeof el.focus === 'function') el.focus({ preventScroll: true })
}

onMounted(async () => {
  openedAt = Date.now()
  previousFocus = document.activeElement as HTMLElement | null
  await nextTick()
  const el = menuRef.value
  if (el) {
    const w = el.offsetWidth || 200
    const h = el.offsetHeight
    const pad = 6
    let x = props.x
    let y = props.y
    if (x + w > window.innerWidth - pad) x = Math.max(pad, window.innerWidth - w - pad)
    if (y + h > window.innerHeight - pad) y = Math.max(pad, window.innerHeight - h - pad)
    pos.value = { x, y }
  }
  active.value = firstEnabled()
  await nextTick()
  el?.focus({ preventScroll: true })
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('scroll', onScroll, true)
  window.addEventListener('wheel', onWheel, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('wheel', onWheel, true)
  restoreFocus()
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="menuRef"
      class="context-menu"
      role="menu"
      aria-label="操作菜单"
      tabindex="-1"
      data-testid="context-menu"
      :style="{ left: pos.x + 'px', top: pos.y + 'px', width: '200px' }"
      @keydown="onKey"
      @mousedown.prevent
    >
      <div v-for="(group, gi) in groups" :key="gi" class="context-menu-group">
        <div v-if="gi > 0" class="context-menu-divider" role="separator" />
        <button
          v-for="(item, ii) in group.items"
          :key="item.kind + '-' + ii"
          type="button"
          class="context-menu-item"
          :class="{ active: flat.indexOf(item) === active, danger: item.danger }"
          role="menuitem"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :tabindex="-1"
          :style="{ height: '32px' }"
          @mouseenter="!item.disabled && (active = flat.indexOf(item))"
          @click="activate(item)"
        >
          <component :is="item.icon" v-if="item.icon" :size="16" :stroke-width="1.75" class="context-menu-icon" />
          <span v-else class="context-menu-icon context-menu-icon-placeholder" aria-hidden="true" />
          <span class="context-menu-label">{{ item.label }}</span>
          <span v-if="item.shortcut" class="context-menu-shortcut">{{ item.shortcut }}</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>
