import { onBeforeUnmount, ref, watch } from 'vue'
import { getFunds, type FundListItem } from '@/api/client'
import { useWatchlistStore } from '@/stores/watchlist'

export function useFundPicker() {
  const list = useWatchlistStore()
  const importShow = ref(false)
  const importQuery = ref('')
  const importResults = ref<FundListItem[]>([])
  const importLoading = ref(false)
  const error = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined

  function cancel() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
    importLoading.value = false
    importResults.value = []
    error.value = ''
  }
  function onImportInput() {
    cancel()
    const query = importQuery.value.trim()
    if (!query) return
    const controller = new AbortController()
    request = controller
    importLoading.value = true
    timer = setTimeout(async () => {
      try {
        const response = await getFunds({ q: query, page_size:20 }, controller.signal)
        if (request === controller) importResults.value = response.items.filter(f => !list.has(f.code))
      } catch {
        if (request === controller) error.value = '在线搜索暂不可用，可在基金筛选中查阅排行快照'
      } finally {
        if (request === controller) { request = undefined; importLoading.value = false }
      }
    }, 220)
  }
  watch(importShow, open => {
    if (open) return
    cancel()
    importQuery.value = ''
  })
  onBeforeUnmount(cancel)
  return { importShow, importQuery, importResults, importLoading, error, onImportInput }
}
