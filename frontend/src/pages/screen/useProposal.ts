import { computed, onBeforeUnmount, ref, shallowRef, watch as observe } from 'vue'
import { loadScreener, screenerFreshness, type ScreenFund, type ScreenerDataset } from '@/utils/screener'
import { parseQuery, applySpec, type FilterSpec } from '@/utils/nlselect'

export function useProposal(acceptSnapshot: (dataset: ScreenerDataset) => void) {
  const nlQuery = ref('')
  const nlSpec = ref<FilterSpec | null>(null)
  const nlLoading = ref(false)
  const nlErr = ref('')
  const nlDone = ref(false)
  const nlProposalQuery = ref('')
  const nlDataset = shallowRef<ScreenerDataset | null>(null)
  const nlFiltered = shallowRef<ScreenFund[]>([])
  const nlTop = computed(() => nlFiltered.value.slice(0, 200))
  let nlGeneration = 0
  let nlController: AbortController | null = null

  function cancelNlSearch(message = '') {
    nlGeneration++
    nlController?.abort()
    nlController = null
    nlLoading.value = false; nlDone.value = false
    nlSpec.value = null; nlDataset.value = null; nlProposalQuery.value = ''
    nlFiltered.value = []; nlErr.value = message
  }

  observe(nlQuery, () => {
    if (nlLoading.value || nlSpec.value || nlDone.value) cancelNlSearch('需求已修改，请重新解析并核对条件')
  })
  onBeforeUnmount(() => cancelNlSearch())

  async function runNlSearch() {
    const q = nlQuery.value.trim()
    if (!q || nlLoading.value) return
    cancelNlSearch()
    const generation = nlGeneration
    const controller = new AbortController()
    nlController = controller
    nlLoading.value = true
    try {
      // Check the real dataset before starting an optional, potentially paid POST.
      const dataset = await loadScreener({ signal: controller.signal })
      if (generation !== nlGeneration) return
      if (!dataset.funds.length) throw new Error('暂无可用排行数据，未调用 AI')
      if (dataset.stale || screenerFreshness(dataset.updated).stale) throw new Error('排行数据已过期，AI 选基已暂停')
      const spec = await parseQuery(q, { signal: controller.signal })
      if (generation !== nlGeneration || controller.signal.aborted) return
      nlSpec.value = spec
      nlDataset.value = dataset
      nlProposalQuery.value = q
      acceptSnapshot(dataset)
      if (spec.unsupported?.length) nlErr.value = '包含未支持条件，未执行筛选。请修改需求后重新解析。'
    } catch (e) {
      if (generation === nlGeneration) nlErr.value = e instanceof Error ? e.message : '解析失败'
    } finally {
      if (generation === nlGeneration) { nlLoading.value = false; nlController = null }
    }
  }

  function confirmNlSearch() {
    if (!nlSpec.value || !nlDataset.value || nlLoading.value || nlProposalQuery.value !== nlQuery.value.trim()) return
    if (screenerFreshness(nlDataset.value.updated).stale) {
      cancelNlSearch('排行数据已过期，未执行筛选')
      return
    }
    try {
      nlFiltered.value = applySpec(nlDataset.value.funds, nlSpec.value)
      nlDone.value = true
    } catch (error) { nlErr.value = error instanceof Error ? error.message : '筛选失败' }
  }

  return { nlQuery, nlLoading, nlErr, nlSpec, nlDone, nlProposalQuery, nlDataset, nlFiltered, nlTop, runNlSearch, cancelNlSearch, confirmNlSearch }
}
