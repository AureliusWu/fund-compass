import { computed, ref, onBeforeUnmount, watch as observe } from 'vue'
import type { StyleBoxItem, StressResult, RebalanceAction, CorrMatrix } from '@/utils/diagnostics'
import { REFERENCE_ALLOCATION } from '@/utils/assetclass'
import type { useValuation } from './useValuation'

export function useDiagnostics(metrics: ReturnType<typeof useValuation>) {
  const { holdings, portfolioReady, assetClass, total, codesForDiagnostics, meta } = metrics
  const diagLoading = ref(false)
  const styleBox = ref<StyleBoxItem[]>([])
  const stressRes = ref<StressResult[]>([])
  const stressNote = ref('')
  const rebalance = ref<RebalanceAction[]>([])
  const corrMatrix = ref<CorrMatrix | null>(null)
  const diagErr = ref('')
  const rankedCorrPairs = computed(() => (corrMatrix.value?.pairs || []).slice().sort((a, b) => {
    if (a.corr == null) return b.corr == null ? 0 : 1
    if (b.corr == null) return -1
    return b.corr - a.corr
  }))
  const unknownCorrCount = computed(() => corrMatrix.value?.pairs.filter((pair) => pair.corr == null).length || 0)
  const highCorrExists = computed(() => corrMatrix.value?.pairs.some((pair) => pair.corr != null && pair.corr > 0.8) || false)

  // An old result cannot describe a newly edited portfolio. A timer
  // rechecking quote freshness alone does not change NAV-based diagnostics.
  let version = 0
  observe(() => JSON.stringify([
    portfolioReady.value, total.value.value, assetClass.value.classes,
    holdings.value.map(h => [h.key, h.name, h.value, h.type, h.cost]),
  ]), () => {
    version++
    diagLoading.value = false
    diagErr.value = ''
    styleBox.value = []
    stressRes.value = []
    stressNote.value = ''
    rebalance.value = []
    corrMatrix.value = null
  })
  onBeforeUnmount(() => { version++ })

  async function runDiagnostics() {
    if (diagLoading.value) return
    const portfolioValue = total.value.value
    if (!portfolioReady.value || portfolioValue == null) {
      diagErr.value = '存在未定价或成本缺失持仓，不能计算组合诊断'
      return
    }
    const request = ++version
    diagLoading.value = true; diagErr.value = ''
    try {
      const { computeStyleBox, allocationStress, rebalancePlan, computeCorrelation } = await import('@/utils/diagnostics')
      if (request !== version) return
      styleBox.value = computeStyleBox(
        holdings.value.map((h) => ({ code: h.code, name: h.name, type: h.type, value: h.value as number })),
      )

      // 压力测试
      const stress = allocationStress(assetClass.value.classes)
      stressRes.value = stress.results
      stressNote.value = stress.note

      // 再平衡
      rebalance.value = rebalancePlan(
        assetClass.value.classes.map((c) => ({ cls: c.cls, pct: c.pct, value: c.value })),
        REFERENCE_ALLOCATION,
        portfolioValue,
      )

      // 相关性复用本页已经加载的详情历史，不再对每只基金重复请求。
      const result = await computeCorrelation(
        holdings.value.map((h) => ({ code: h.code, name: h.name })),
        new Map(codesForDiagnostics.value.map((code) => [code, meta[code]?.navHistory || []])),
      )
      if (version === request) corrMatrix.value = result
    } catch (e) {
      if (version !== request) return
      diagErr.value = e instanceof Error ? e.message : '诊断失败'
    } finally { if (version === request) diagLoading.value = false }
  }

  return {
    diagLoading, styleBox, stressRes, stressNote, rebalance, corrMatrix, diagErr, rankedCorrPairs,
    unknownCorrCount, highCorrExists, runDiagnostics,
  }
}
