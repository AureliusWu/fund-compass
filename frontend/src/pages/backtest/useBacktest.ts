import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useWatchlistStore } from '@/stores/watchlist'
import { useFundsStore } from '@/stores/funds'
import { getCalibration } from '@/api/client'
import {
  annualReturns, rollingMetrics, sweepMAPeriod, computeSummary, dcaTimeline, observedCurve,
} from '@/utils/backtest'
import type { BacktestResp, CalibrationResp, FundDetail } from '@/api/client'

export function useBacktest() {
  const watchStore = useWatchlistStore()
  const fundsStore = useFundsStore()

  const picked = ref('')
  const bt = shallowRef<BacktestResp | null>(null)
  const loading = ref(false)
  const err = ref('')
  const detail = shallowRef<FundDetail | null>(null)
  const calibration = ref<CalibrationResp | null>(null)
  const dcaAmount = ref(1000)
  const localListLoading = ref(true)
  const localListFailed = ref(false)
  const localAuthorityReady = computed(() => ['legacy', 'idb'].includes(watchStore.authorityState) && !watchStore.localStorageError)
  const localListUnavailable = computed(() => localListFailed.value || !localListLoading.value && !localAuthorityReady.value)
  let mounted = true
  onBeforeUnmount(() => { mounted = false })
  onMounted(async () => {
    try { await watchStore.load() }
    catch { if (mounted) localListFailed.value = true }
    finally { if (mounted) localListLoading.value = false }
  })

  // 基金列表（有持仓的优先）
  const fundOpts = computed(() => {
    // Direct page entry must wait for the application locator, never fall back to
    // archived LS or publish a retained view after an authority read failure.
    if (localListLoading.value || localListFailed.value || !localAuthorityReady.value) return []
    const seen = new Set<string>()
    const out: { code: string; name: string }[] = []
    for (const e of watchStore.entries) {
      if (e.deleted || seen.has(e.code)) continue
      seen.add(e.code)
      out.push({ code: e.code, name: e.name || e.code })
    }
    return out
  })

  let version = 0
  const valid = computed(() => /^\d{6}$/.test(picked.value.trim()))
  const calibrationLoading = ref(false)
  const calibrationFailed = ref(false)
  const detailFailed = ref(false)
  function reset() {
    version++
    bt.value = detail.value = calibration.value = null
    loading.value = calibrationLoading.value = calibrationFailed.value = detailFailed.value = false
    err.value = ''
  }
  watch(picked, reset, { flush:'sync' })

  async function run() {
    if (loading.value || !mounted) return
    if (!valid.value) { err.value = '请输入 6 位基金代码'; return }
    reset()
    const code = picked.value.trim()
    const request = version
    const current = () => mounted && version === request
    loading.value = true
    calibrationLoading.value = true
    // Optional studies must not block the main public backtest or replace a
    // newer fund after a slow response.
    const result = fundsStore.backtest(code)
    void fundsStore.detail(code).then(d => {
      if (current()) detail.value = d
    }).catch(() => { if (current()) detailFailed.value = true })
    void getCalibration(code).then(c => {
      if (current()) calibration.value = c
    }).catch(() => { if (current()) calibrationFailed.value = true })
      .finally(() => { if (current()) calibrationLoading.value = false })
    try {
      const report = await result
      if (!current()) return
      if (!report.available) err.value = report.reason || '历史数据不足，暂时无法回测'
      else bt.value = report
    } catch {
      if (current()) err.value = '暂时无法取得回测结果，请检查基金代码或稍后重试'
    } finally { if (current()) loading.value = false }
  }

  // 年度数据
  const ann = computed(() => bt.value ? annualReturns(bt.value) : [])
  const sm = computed(() => bt.value ? computeSummary(bt.value) : null)

  // 回测对比图（策略 vs 基准 vs 定投）
  const strategy = computed(() => bt.value ? observedCurve(bt.value, 'strategy') : [])
  const benchmark = computed(() => bt.value ? observedCurve(bt.value, 'benchmark') : [])
  const timeline = computed(() => dcaTimeline(benchmark.value, dcaAmount.value))
  const dca = computed(() => timeline.value[timeline.value.length - 1])
  const comparisonOption = computed(() => {
    const sc = strategy.value, bc = benchmark.value
    if (!sc.length || sc.length !== bc.length || sc.some((p,i) => bc[i].date !== p.date)) return null
    const indexed = (points: typeof sc) => points.map(p => +(p.v * 100 / points[0].v).toFixed(2))
    return {
      grid: { left: 52, right: 43, top: 34, bottom: 28 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, data: ['择时策略', '买入持有', '定投'], textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: sc.map((p) => p.date.slice(0, 10)), boundaryGap: false, axisLabel: { fontSize: 9 } },
      yAxis: { type: 'value', scale: true, axisLabel: { fontSize: 10, formatter: '{value}' } },
      series: [
        { name: '择时策略', type: 'line', showSymbol: false, data: indexed(sc), lineStyle: { color: '#C44536' } },
        { name: '买入持有', type: 'line', showSymbol: false, data: indexed(bc), lineStyle: { color: '#4C7E67' } },
        { name: '定投', type: 'line', showSymbol: false, data: timeline.value.map(p => +(100 + p.rate).toFixed(2)), lineStyle: { color: '#C8A75B' } },
      ],
    }
  })

  // 年度收益热力表
  const heatOption = computed(() => {
    const a = ann.value
    if (!a.length) return null
    const years = a.map((x) => String(x.year))
    return {
      grid: { left: 48, right: 80, top: 10, bottom: 28 },
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: years, axisLabel: { fontSize: 10, rotate: 30 } },
      yAxis: { type: 'value', axisLabel: { fontSize: 10, formatter: '{value}%' } },
      series: [
        { name: '策略', type: 'bar', data: a.map((x) => x.strategy != null ? +x.strategy.toFixed(2) : null), itemStyle: { color: '#C44536' } },
        { name: '基准', type: 'bar', data: a.map((x) => x.benchmark != null ? +x.benchmark.toFixed(2) : null), itemStyle: { color: '#4C7E67' } },
      ],
    }
  })

  // 滚动指标图
  const rollingOption = computed(() => {
    if (!bt.value?.strategy?.curve) return null
    const r = rollingMetrics(strategy.value)
    if (!r.length) return null
    return {
      grid: { left: 52, right: 43, top: 34, bottom: 28 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, data: ['滚动年化', '滚动夏普'], textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: r.map((p) => p.date), boundaryGap: false, axisLabel: { fontSize: 9 } },
      yAxis: [
        { type:'value', scale:true, axisLabel:{ formatter:'{value}%' } },
        { type:'value', scale:true, splitLine:{ show:false } },
      ],
      series: [
        { name: '滚动年化', type: 'line', showSymbol: false, data: r.map((p) => p.ret != null ? +p.ret.toFixed(2) : null), lineStyle: { color: '#C44536' } },
        { name: '滚动夏普', yAxisIndex:1, type: 'line', showSymbol: false, data: r.map((p) => p.sharpe != null ? +p.sharpe.toFixed(2) : null), lineStyle: { color: '#C8A75B' } },
      ],
    }
  })

  // MA 参数扫描
  const sweep = computed(() => {
    if (!detail.value?.nav_history?.length) return []
    return sweepMAPeriod(detail.value.nav_history, [5, 10, 20, 30, 60, 90, 120])
  })

  return { picked, bt, loading, err, valid, calibration, calibrationLoading, calibrationFailed, detailFailed,
    dcaAmount, dca, localListLoading, localListUnavailable, fundOpts, run, ann, sm, strategy,
    comparisonOption, heatOption, rollingOption, sweep }
}
