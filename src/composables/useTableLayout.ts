import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useAppStore } from '../store/app'
import { parseStoredTableLayout, DEFAULT_TABLE_HEIGHT } from '../utils/siteFormat'

export const TABLE_LAYOUT_STORAGE_KEY = 'collector-table-layout'
/** 列表布局在主页表格与右键“列表显示设置”之间共享。 */
export const tableLayout = reactive({
  hidden: [] as string[],
  widths: {} as Record<string, number>,
  height: DEFAULT_TABLE_HEIGHT,
})

let initialized = false

export function resetTableLayout() {
  tableLayout.hidden = []
  tableLayout.widths = {}
  tableLayout.height = DEFAULT_TABLE_HEIGHT
}

function ensureInit() {
  if (initialized) return
  initialized = true
  try {
    const saved = parseStoredTableLayout(localStorage.getItem(TABLE_LAYOUT_STORAGE_KEY))
    tableLayout.hidden = saved.hidden
    tableLayout.widths = saved.widths
    tableLayout.height = saved.height
  } catch { resetTableLayout() }
  watch(tableLayout, () => {
    try { localStorage.setItem(TABLE_LAYOUT_STORAGE_KEY, JSON.stringify(tableLayout)) } catch { /* session only */ }
  }, { deep: true })
}

export function useTableLayout() {
  ensureInit()
  const store = useAppStore()
  const table = ref<HTMLTableElement>()
  const offset = ref(0)
  const height = ref(800)
  const available = ref(1200)
  const narrow = computed(() => available.value < 800)
  const rowHeight = computed(() => narrow.value && !tableLayout.hidden.includes('url') ? 56 : tableLayout.height)
  let parent: HTMLElement | null
  let observer: ResizeObserver | undefined
  function sync() {
    if (!parent) return
    offset.value = parent.scrollTop
    height.value = parent.clientHeight
    if (parent.clientWidth && available.value !== parent.clientWidth) {
      const previous = rowHeight.value
      available.value = parent.clientWidth
      if (previous !== rowHeight.value && offset.value) {
        const target = offset.value * rowHeight.value / previous
        offset.value = target
        void nextTick(() => { if (parent) parent.scrollTop = target })
      }
    }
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
  return { layout: tableLayout, table, rowHeight, available, narrow, start, end, resize, reset: resetTableLayout }
}
