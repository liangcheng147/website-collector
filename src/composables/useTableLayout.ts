import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useAppStore } from '../store/app'

const key = 'collector-table-layout'
/** 列表布局在主页表格与右键“列表显示设置”之间共享。 */
export const tableLayout = reactive({
  hidden: [] as string[],
  widths: {} as Record<string, number>,
  height: 40,
})

let initialized = false

export function resetTableLayout() {
  tableLayout.hidden = []
  tableLayout.widths = {}
  tableLayout.height = 40
}

function ensureInit() {
  if (initialized) return
  initialized = true
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (Array.isArray(saved.hidden)) tableLayout.hidden = saved.hidden.filter((v: string) => v !== 'name')
    if ([32, 40, 48].includes(saved.height)) tableLayout.height = saved.height
    for (const [k, v] of Object.entries(saved.widths ?? {})) {
      if (typeof v === 'number' && v >= 76 && v <= 600) tableLayout.widths[k] = v
    }
  } catch { resetTableLayout() }
  watch(tableLayout, () => {
    try { localStorage.setItem(key, JSON.stringify(tableLayout)) } catch { /* session only */ }
  }, { deep: true })
}

export function useTableLayout() {
  ensureInit()
  const store = useAppStore()
  const table = ref<HTMLTableElement>()
  const offset = ref(0)
  const height = ref(800)
  let parent: HTMLElement | null
  let observer: ResizeObserver | undefined
  function sync() {
    if (!parent) return
    offset.value = parent.scrollTop
    height.value = parent.clientHeight
  }
  onMounted(() => {
    parent = table.value?.closest('main') ?? null
    if (!parent) return
    parent.addEventListener('scroll', sync, { passive: true })
    observer = new ResizeObserver(sync)
    observer.observe(parent)
    sync()
  })
  onUnmounted(() => { observer?.disconnect(); parent?.removeEventListener('scroll', sync) })
  watch([() => store.view, () => store.search, () => store.filters, () => tableLayout.height], () => {
    if (parent) parent.scrollTop = 0
    offset.value = 0
  }, { deep: true })
  const rowHeight = computed(() => tableLayout.height)
  const count = computed(() => store.filteredSites.length)
  const start = computed(() => count.value <= 100 ? 0 : Math.max(0, Math.min(count.value - 1, Math.floor(offset.value / rowHeight.value)) - 10))
  const end = computed(() => count.value <= 100 ? count.value : Math.min(count.value, start.value + Math.ceil(height.value / rowHeight.value) + 22))

  function resize(e: PointerEvent, col: string) {
    const grip = e.currentTarget as HTMLElement
    const width = grip.parentElement!.offsetWidth
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove = ev => {
      tableLayout.widths[col] = Math.min(600, Math.max(76, Math.round(width + (ev.clientX - e.clientX) * 100 / store.settings.zoom)))
    }
    grip.onlostpointercapture = () => { grip.onpointermove = null }
  }
  return { layout: tableLayout, table, rowHeight, start, end, resize, reset: resetTableLayout }
}
