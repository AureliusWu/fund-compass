import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { hasOwnerSession, ownerSession, ownerSessionGeneration } from '@/stores/ownerSession'
import {
  getPortfolioOutcomes, getStrategyOutcomes,
  type OutcomeMetric, type PortfolioOutcomesResp, type StrategyOutcomesResp,
} from '@/api/client'
import type { AccuracyReport } from '@/utils/overseasAccuracy'
import { exportDecisionOutcomesCSV, exportOverseasAccuracyCSV } from '@/utils/export'

const loginMessage = '请在自选页登录私人会话后查看实盘结果'

export function useOutcomes() {
  const loading = ref(false)
  const error = ref('')
  const data = shallowRef<StrategyOutcomesResp | null>(null)
  const dimension = ref<'action' | 'confidence' | 'type'>('action')
  const horizon = ref(20)
  const accuracy = shallowRef<AccuracyReport | null>(null)
  const portfolio = shallowRef<PortfolioOutcomesResp | null>(null)
  const portfolioLoading = ref(false)
  const portfolioError = ref(false)
  const exportOpen = ref(false)
  const exportActions = computed(() => [
    { name:'决策实盘 CSV', key:'decisions', disabled:!data.value },
    { name:'海外误差 CSV', key:'overseas', disabled:!accuracy.value },
  ])

  let version = 0
  function retire() {
    version++
    data.value = portfolio.value = null
    loading.value = portfolioLoading.value = portfolioError.value = false
    exportOpen.value = false
  }

  async function retryPortfolio() {
    if (portfolioLoading.value || !hasOwnerSession()) return
    const request = version
    portfolioLoading.value = true
    portfolioError.value = false
    try {
      const value = await getPortfolioOutcomes()
      if (request === version && hasOwnerSession()) portfolio.value = value
    } catch {
      if (request === version) portfolioError.value = true
    } finally {
      if (request === version) portfolioLoading.value = false
    }
  }

  async function loadPrivateOutcomes() {
    retire()
    if (!hasOwnerSession()) { error.value = loginMessage; return }
    const request = version
    loading.value = true
    error.value = ''
    // The optional portfolio endpoint must not delay strategy results.
    void retryPortfolio()
    try {
      const outcomes = await getStrategyOutcomes()
      if (request === version && hasOwnerSession()) data.value = outcomes
    } catch {
      if (request === version) error.value = ownerSession.value ? '实盘结果暂时不可用' : loginMessage
    } finally {
      if (request === version) loading.value = false
    }
  }

  watch(ownerSessionGeneration, () => { void loadPrivateOutcomes() }, { immediate:true, flush:'sync' })
  onScopeDispose(retire)

  function onExport(action: { key:string }) {
    if (action.key === 'decisions' && data.value && hasOwnerSession()) exportDecisionOutcomesCSV(data.value)
    if (action.key === 'overseas' && accuracy.value) exportOverseasAccuracyCSV(accuracy.value)
    exportOpen.value = false
  }

  const rows = computed(() => (data.value?.breakdowns?.[dimension.value] || [])
    .filter(row => row.horizon === horizon.value)
    .sort((a, b) => b.samples - a.samples))
  const labelOf = (row: OutcomeMetric) => String(row[dimension.value] || '未知')

  return {
    ownerSession, loading, error, data, dimension, horizon, accuracy, portfolio, portfolioLoading,
    portfolioError, exportOpen, exportActions, loadPrivateOutcomes, retryPortfolio, onExport, rows, labelOf,
  }
}
