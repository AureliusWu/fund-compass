import { onBeforeUnmount, ref, type Ref } from 'vue'
import type { ScreenMode } from './modes'
import { getFunds, type FundListItem } from '@/api/client'

export function useSearch(mode: Ref<ScreenMode>, q: Ref<string>, type: Ref<string>) {
  const TYPES = ['', '股票型', '混合型', '债券型', '指数型', 'QDII', 'ETF', '货币型', 'FOF']
  const items = ref<FundListItem[]>([])
  const total = ref<number | null>(null)
  const page = ref(1)
  const loading = ref(false)
  const finished = ref(false)
  const basicError = ref(false)
  let basicRequest: AbortController | null = null
  // Paging always belongs to the submitted search, even while editing the next query.
  let basicQuery = { q: '', type: '' }

  function cancelBasic() {
    basicRequest?.abort()
    basicRequest = null
    loading.value = false
  }
  onBeforeUnmount(cancelBasic)

  async function loadBasic() {
    if (mode.value !== 'basic' || finished.value || basicRequest) return
    const controller = new AbortController()
    basicRequest = controller
    loading.value = true
    basicError.value = false
    try {
      const r = await getFunds({ ...basicQuery, page: page.value, page_size: 20 }, controller.signal)
      if (controller.signal.aborted) return
      total.value = r.total
      items.value.push(...r.items)
      page.value++
      finished.value = items.value.length >= r.total || r.items.length === 0
    } catch {
      if (!controller.signal.aborted) basicError.value = true
    } finally {
      if (basicRequest === controller) {
        basicRequest = null
        loading.value = false
      }
    }
  }
  function resetBasic() {
    cancelBasic()
    basicQuery = { q: q.value.trim(), type: type.value }
    page.value = 1
    items.value = []
    total.value = null
    finished.value = false
    void loadBasic()
  }

  function resumeBasic() {
    if (!items.value.length || basicQuery.q !== q.value.trim() || basicQuery.type !== type.value) resetBasic()
  }

  return { TYPES, items, total, loading, finished, basicError, cancelBasic, resetBasic, loadBasic, resumeBasic }
}
