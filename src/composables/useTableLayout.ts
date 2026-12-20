import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useAppStore } from '../store/app'

const key = 'collector-table-layout'
export function useTableLayout() {
  const store = useAppStore()
  const layout = reactive({ hidden: [] as string[], widths: {} as Record<string, number>, height: 40 })
  const reset = () => { layout.hidden = []; layout.widths = {}; layout.height = 40 }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (Array.isArray(saved.hidden)) layout.hidden = saved.hidden.filter((v: string) => v !== 'name')
    if ([32,40,48].includes(saved.height)) layout.height = saved.height
    for (const [k,v] of Object.entries(saved.widths ?? {})) {
      if (typeof v === 'number' && v >= 76 && v <= 600) layout.widths[k] = v
    }
  } catch { reset() }
  watch(layout, () => { try { localStorage.setItem(key, JSON.stringify(layout)) } catch { /* session only */ } })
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
    parent.addEventListener('scroll', sync, { passive:true })
    observer = new ResizeObserver(sync)
    observer.observe(parent)
    sync()
  })
  onUnmounted(() => { observer?.disconnect(); parent?.removeEventListener('scroll', sync) })
  watch([() => store.view, () => store.search, () => store.filters, () => layout.height], () => {
    if (parent) parent.scrollTop = 0
    offset.value = 0
  }, { deep:true })
  const rowHeight = computed(() => layout.height)
  const count = computed(() => store.filteredSites.length)
  const start = computed(() => count.value <= 100 ? 0 : Math.max(0, Math.min(count.value - 1, Math.floor(offset.value / rowHeight.value)) - 10))
  const end = computed(() => count.value <= 100 ? count.value : Math.min(count.value, start.value + Math.ceil(height.value / rowHeight.value) + 22))

  function resize(e: PointerEvent, col: string) {
    const grip = e.currentTarget as HTMLElement
    const width = grip.parentElement!.offsetWidth
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove = ev => {
      layout.widths[col] = Math.min(600, Math.max(76, Math.round(width + (ev.clientX - e.clientX) * 100 / store.settings.zoom)))
    }
    grip.onlostpointercapture = () => { grip.onpointermove = null }
  }
  return { layout, table, rowHeight, start, end, resize, reset }
}
