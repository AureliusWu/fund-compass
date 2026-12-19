import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import { filterAndSortRank, loadScreener, screenerFreshness, type ScreenerDataset, type ScreenPresetId } from '@/utils/screener'
import { useBeijingDay } from '@/utils/beijing-day'
import { SORTS, type SortKey } from './modes'

function threshold(text: string | number) {
  const value = Number(text)
  return String(text).trim() && Number.isFinite(value) ? value : undefined
}
export function useRank(q: Ref<string>, type: Ref<string>, initialSort: unknown) {
  // A rank snapshot is immutable. Proxying 20k rows would track every field
  // read by the scorer and the sort comparator, even off screen.
  const data = shallowRef<ScreenerDataset | null>(null)
  const now = useBeijingDay()
  const sortKey = ref<SortKey>(SORTS.find(s => s.k === initialSort)?.k ?? 'quality')
  const preset = ref<ScreenPresetId>('')
  const minR1y = ref(''), minR3y = ref(''), maxFee = ref(''), minQuality = ref('')
  const rankLoading = ref(false), rankErr = ref('')
  const rankUpdated = computed(() => data.value?.updated ?? '')
  const age = computed(() => screenerFreshness(rankUpdated.value, new Date(now.value)))
  const rankStale = computed(() => !!data.value && (age.value.stale || data.value.stale))
  const effectiveSort = computed(() => rankStale.value && sortKey.value === 'quality' ? 'r1y' : sortKey.value)
  let controller: AbortController | null = null
  function cancelRank() {
    controller?.abort()
    controller = null
    rankLoading.value = false
  }
  function acceptSnapshot(d: ScreenerDataset) {
    cancelRank()
    data.value = d
    rankErr.value = ''
  }
  async function ensureRank() {
    if (data.value || controller) return
    const pending = new AbortController()
    controller = pending
    rankLoading.value = true
    rankErr.value = ''
    try {
      const d = await loadScreener({ signal: pending.signal })
      if (!pending.signal.aborted) acceptSnapshot(d)
    } catch {
      if (!pending.signal.aborted) rankErr.value = '排行加载失败，请检查网络后重试'
    } finally {
      if (controller === pending) { controller = null; rankLoading.value = false }
    }
  }
  onBeforeUnmount(cancelRank)
  function reset() {
    q.value = type.value = preset.value = ''
    minR1y.value = minR3y.value = minQuality.value = maxFee.value = ''
    sortKey.value = 'quality'
  }
  const ranked = computed(() => filterAndSortRank(data.value?.funds ?? [], {
    type: type.value || undefined,
    preset: preset.value || undefined,
    keyword: q.value,
    minR1y: threshold(minR1y.value),
    minR3y: threshold(minR3y.value),
    minQuality: rankStale.value ? undefined : threshold(minQuality.value),
    maxFee: threshold(maxFee.value),
    sortKey: effectiveSort.value,
  }))
  const pageSize = 25
  const visible = ref(pageSize)
  // Observe only the controls. Watching the ranked array would execute a
  // full sort on manager searches even when the ranking is hidden.
  watch([q, type, data, preset, minR1y, minR3y, maxFee, minQuality, effectiveSort, rankStale],
    () => { visible.value = pageSize })
  const rankedTop = computed(() => ranked.value.slice(0, 200))
  const displayed = computed(() => rankedTop.value.slice(0, visible.value))
  function more() { visible.value += pageSize }
  return { rankLoading, rankErr, rankStale, rankUpdated, sortKey, effectiveSort,
    preset, minR1y, minR3y, minQuality, maxFee, ensureRank, cancelRank, acceptSnapshot,
    ranked, rankedTop, displayed, more, reset }
}
