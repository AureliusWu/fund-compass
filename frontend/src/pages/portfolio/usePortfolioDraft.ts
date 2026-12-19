import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import type { PortfolioLabResp } from '@/api/client'
import { useFundsStore } from '@/stores/funds'
import { useWatchlistStore } from '@/stores/watchlist'
import { completePortfolioWeights, holdingMarketValue, valuationCoverage } from '@/utils/portfolioCoverage'
import { aggregateFundHoldings } from '@/utils/holding-aggregation'

interface LabItem { code: string; name: string; current: number | null; target: number | null; value: number | null; costComplete: boolean }

export function usePortfolioDraft() {
  const watch = useWatchlistStore()
  const funds = useFundsStore()
  const items = reactive<LabItem[]>([])
  const loading = ref(true)
  const running = ref(false)
  const error = ref('')
  const result = ref<PortfolioLabResp | null>(null)
  const inputsComplete = ref(true)
  const coverage = computed(() => valuationCoverage(items))
  const unpricedItems = computed(() => coverage.value.missing)
  const missingCostItems = computed(() => items.filter((item) => !item.costComplete))
  const portfolioReady = computed(() => inputsComplete.value && coverage.value.complete && missingCostItems.value.length === 0)
  const portfolioValue = computed(() => inputsComplete.value && coverage.value.complete ? coverage.value.pricedValue : null)
  const missingTargetItems = computed(() => items.filter((item) => item.target == null))
  const invalidTargetItems = computed(() => items.filter((item) => (
    item.target != null && (!Number.isFinite(item.target) || item.target < 0 || item.target > 100)
  )))
  const targetTotal = computed<number | null>(() => {
    if (missingTargetItems.value.length || invalidTargetItems.value.length) return null
    let total = 0
    for (const item of items) {
      if (item.target == null) return null
      total += item.target
    }
    return Math.round(total * 10000) / 10000
  })
  const targetReady = computed(() => targetTotal.value === 100)
  // The legacy server endpoint is Admin-only. Browser personal analysis remains
  // closed until a restricted Owner endpoint and explicit input confirmation exist.
  const analysisReady = computed(() => false)
  const targetSummary = computed(() => {
    if (missingTargetItems.value.length) return `目标缺失 ${missingTargetItems.value.length} 项`
    if (invalidTargetItems.value.length) return `目标无效 ${invalidTargetItems.value.length} 项`
    return targetTotal.value == null ? '目标未就绪' : `目标 ${targetTotal.value.toFixed(1)}%`
  })
  const targetValidationError = computed(() => {
    if (missingTargetItems.value.length) {
      return `目标权重缺失：${missingTargetItems.value.map((item) => item.name).join('、')}。请逐项填写；系统不会自动均分。`
    }
    if (invalidTargetItems.value.length) {
      return `目标权重必须在 0% 到 100% 之间：${invalidTargetItems.value.map((item) => item.name).join('、')}。`
    }
    if (targetTotal.value != null && !targetReady.value) {
      return `目标权重合计 ${targetTotal.value.toFixed(1)}%，必须精确为 100.0%；系统不会自动归一化。`
    }
    return ''
  })

  function updateTarget(item: LabItem, event: Event) {
    const raw = (event.target as HTMLInputElement).value.trim()
    const parsed = raw === '' ? null : Number(raw)
    item.target = parsed != null && Number.isFinite(parsed) ? parsed : null
    result.value = null
    error.value = ''
  }

  const ready = computed(() => ['idb','legacy'].includes(watch.authorityState) && !watch.localStorageError)
  const currentKey = computed(() => JSON.stringify([watch.authorityState, watch.activeHoldings]))
  const source = ref('')
  const changed = computed(() => !ready.value || !!source.value && source.value !== currentKey.value)
  let disposed = false
  onBeforeUnmount(() => { disposed = true })
  onMounted(async () => {
    try {
      await watch.load(true)
      if (disposed) return
      if (!ready.value) throw new Error('unavailable local records')
      source.value = currentKey.value
      const grouped = aggregateFundHoldings(watch.activeHoldings)
      inputsComplete.value = grouped.complete
      const loaded = await Promise.all(grouped.funds.map(async (row) => {
        try {
          const detail = await funds.detail(row.code)
          return { ...row, name: detail.name || row.name, value: row.shares == null ? null : row.shares === 0 ? 0 : holdingMarketValue(row.shares, detail.latest_nav) }
        } catch { return { ...row, value: row.shares === 0 ? 0 : null } }
      }))
      if (disposed) return
      if (changed.value) return
      const currentWeights = grouped.complete ? completePortfolioWeights(loaded) : null
      loaded.forEach((row, index) => items.push({
        code: row.code, name: row.name, value: row.value,
        current: currentWeights?.[index] ?? null,
        target: row.targetWeight,
        costComplete: row.costComplete,
      }))
      if (!grouped.complete) error.value = '本地持仓输入不完整或账户重复，请先修正；未发送私人输入'
    } catch { if (!disposed) error.value = '本地持仓读取失败；未发送私人输入' }
    finally { if (!disposed) loading.value = false }
  })

  async function run() {
    result.value = null
    error.value = '私人组合分析暂未启用：等待受限 Owner 分析接口，本地输入未发送'
  }

  const curveOption = computed(() => {
    const bt = result.value?.backtest
    if (!bt) return {}
    return {
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0, data: ['月度再平衡', '买入持有', '现金'] },
      grid: { left: 46, right: 16, top: 20, bottom: 45 },
      xAxis: { type: 'category', data: bt.strategy.curve.map((row) => row.date), axisLabel: { show: false } },
      yAxis: { type: 'value', scale: true },
      series: [
        { name: '月度再平衡', type: 'line', showSymbol: false, data: bt.strategy.curve.map((row) => row.v) },
        { name: '买入持有', type: 'line', showSymbol: false, data: bt.benchmark.curve.map((row) => row.v) },
        { name: '现金', type: 'line', showSymbol: false, data: bt.cash.curve.map((row) => row.v) },
      ],
    }
  })

  return {
    items, loading, running, error, result, coverage, unpricedItems,
    missingCostItems, portfolioReady, portfolioValue, targetReady, analysisReady, targetSummary, targetValidationError,
    updateTarget, run, curveOption, changed,
  }
}
