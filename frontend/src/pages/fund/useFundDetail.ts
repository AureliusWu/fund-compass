import { useFundMoves } from './useFundMoves'
import { ref, shallowRef, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import { useFundsStore } from '@/stores/funds'
import { useWatchlistStore } from '@/stores/watchlist'
import { fetchEstimate, type Estimate } from '@/utils/estimate'
import { getHoldings, type Holding } from '@/utils/holdings'
import { templateInterpret } from '@/utils/interpret'
import { getAiConfig, setAiConfig, hasAiKey, providerDef, type AiConfig } from '@/utils/ai'
import { findSimilar, type ScreenFund } from '@/utils/screener'
import type { FundDetail, ScoreResp, SignalResp, BacktestResp, DecisionResp } from '@/api/client'
import { entryId } from '@/utils/gist'

export function useFundDetail() {
  const route = useRoute()
  const router = useRouter()
  const funds = useFundsStore()
  const watch = useWatchlistStore()
  const watchWriting = ref(false)
  const watchDisabled = computed(() => watchWriting.value || !['legacy', 'idb'].includes(watch.authorityState) || watch.localStorageError)
  const code = route.params.code as string

  const detail = shallowRef<FundDetail | null>(null)
  const score = shallowRef<ScoreResp | null>(null)
  const signal = shallowRef<SignalResp | null>(null)
  const bt = shallowRef<BacktestResp | null>(null)
  const decision = shallowRef<DecisionResp | null>(null)
  const est = shallowRef<Estimate | null>(null)
  const estDone = ref(false)
  const holdings = shallowRef<Holding[]>([])
  const holdingsDone = ref(false)
  const loading = ref(true)
  const refreshing = ref(false)
  const error = ref('')
  let loadGeneration = 0
  let disposed = false

  function openManager() {
    if (!detail.value?.manager) return
    router.push({
      path: '/screen',
      query: { mode: 'manager', q: detail.value.manager, manager_id: detail.value.manager_id || undefined },
    })
  }

  const holdMax = computed(() => Math.max(1, ...holdings.value.map((s) => s.ratio)))
  const holdingsReportDate = computed(() => holdings.value[0]?.reportDate || null)

  const COMP_NAMES: Record<string, string> = { return: '收益', risk: '风险', management: '管理', cost: '成本' }

  // 规则解读随数据更新；自由文本 AI 暂停，不读取或改写旧解读缓存。
  const interp = computed(() =>
    detail.value ? templateInterpret(detail.value, score.value, signal.value, bt.value) : null,
  )
  const aiCfg = ref<AiConfig>(getAiConfig())
  const aiReady = ref(hasAiKey())
  const cfgShow = ref(false)
  const curDef = computed(() => providerDef(aiCfg.value.provider))

  function saveCfg() {
    aiCfg.value.apiKey = aiCfg.value.apiKey.trim()
    setAiConfig(aiCfg.value)
    aiReady.value = hasAiKey()
    showToast(aiReady.value ? '已保存 AI 配置' : '已清空')
  }

  // 同类更优（V3-7）：按需加载排行数据，避免详情页自动拉大文件
  const similar = shallowRef<ScreenFund[]>([])
  const simLoading = ref(false)
  const simDone = ref(false)
  const simError = ref(false)
  async function loadSimilar() {
    if (simDone.value || simLoading.value || !detail.value) return
    simLoading.value = true
    simError.value = false
    const request = loadGeneration
    try {
      const values = await findSimilar(detail.value.type, code, detail.value.ret_1y)
      if (request === loadGeneration) { similar.value = values; simDone.value = true }
    } catch {
      if (request === loadGeneration) simError.value = true
    } finally {
      if (request === loadGeneration) simLoading.value = false
    }
  }

  async function loadData(showInitialLoading = true) {
    const generation = ++loadGeneration
    const active = () => !disposed && generation === loadGeneration
    if (showInitialLoading) loading.value = true
    error.value = ''
    est.value = null
    estDone.value = false
    holdings.value = []
    holdingsDone.value = false
    similar.value = []
    simError.value = simDone.value = simLoading.value = false
    // 页面显示估值与后端决策并行取数；后端会独立获取盘中行情并写入可追溯决策上下文。
    fetchEstimate(code, !showInitialLoading).then((e) => { if (active()) est.value = e }).catch(() => {}).finally(() => { if (active()) estDone.value = true })
    getHoldings(code, !showInitialLoading).then((h) => { if (active()) holdings.value = h }).catch(() => {}).finally(() => { if (active()) holdingsDone.value = true })
    try {
      // Public legacy analysis receives only the fund code and cache refresh intent.
      const a = await funds.analyze(code, { force: !showInitialLoading })
      if (!active()) return
      detail.value = a.detail
      score.value = a.score
      signal.value = a.signal
      bt.value = a.backtest
      decision.value = a.decision
    } catch {
      if (active()) error.value = '暂时无法加载基金详情，请检查网络或稍后重试'
    } finally {
      if (active()) { loading.value = false; refreshing.value = false }
    }
  }

  function refreshData() {
    refreshing.value = true
    return loadData(false)
  }

  onMounted(() => {
    watch.load().catch(() => {})
    void loadData()
  })
  onBeforeUnmount(() => { disposed = true; loadGeneration++ })

  const btOption = computed(() => {
    const s = bt.value?.strategy?.curve || []
    const b = new Map(bt.value?.benchmark?.curve.map(point => [point.date,point.v]) || [])
    return {
      grid: { left: 36, right: 12, top: 30, bottom: 20 },
      tooltip: { trigger: 'axis' as const },
      legend: { top: 0, data: ['择时策略', '一直持有'], textStyle: { fontSize: 11 } },
      xAxis: { type: 'category' as const, data: s.map((p) => p.date), boundaryGap: false, axisLabel: { show: false } },
      yAxis: { type: 'value' as const, scale: true },
      series: [
        { name: '择时策略', type: 'line' as const, showSymbol: false, data: s.map((p) => p.v), lineStyle: { color: '#3F765C' }, itemStyle: { color: '#3F765C' } },
        { name: '一直持有', type: 'line' as const, showSymbol: false, data: s.map(p => b.get(p.date) ?? null), lineStyle: { color: '#D24A3A' }, itemStyle: { color: '#D24A3A' } },
      ],
    }
  })

  const backtestExcess = computed(() => {
    const value = bt.value?.outperform
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  })

  const navOption = computed(() => {
    const h = detail.value?.nav_history || []
    return {
      grid: { left: 48, right: 16, top: 16, bottom: 28 },
      tooltip: { trigger: 'axis' as const },
      xAxis: { type: 'category' as const, data: h.map((p) => p.date), boundaryGap: false },
      yAxis: { type: 'value' as const, scale: true },
      series: [{
        type: 'line' as const, data: h.map((p) => p.nav), showSymbol: false,
        lineStyle: { color: '#4C7E67' }, areaStyle: { color: 'rgba(76,126,103,0.08)' },
      }],
    }
  })

  const valuationDisplay = computed(() => {
    const v = signal.value?.layers?.valuation
    if (!v) return ''
    if (v.source === 'index_pe_pb' && v.pe != null && v.pe_pct != null) {
      return `${v.label} · PE ${v.pe}（分位 ${v.pe_pct}%）`
    }
    if (v.percentile != null) return `${v.label} · 分位 ${v.percentile}`
    return v.label
  })

  const { primaryMove, estimateExpired, showModelLine, officialNav, baseDate } = useFundMoves(detail, est)

  async function toggleWatch() {
    if (watchDisabled.value) return
    watchWriting.value = true
    try {
      await watch.toggle(code, detail.value?.name)
      if (!disposed) showToast(watch.has(code) ? '已加入自选' : '已移出自选')
    } catch (cause) {
      if (disposed) return
      if (!(cause && typeof cause === 'object' && 'code' in cause && cause.code === 'requires-confirmation')) {
        showToast('本机写入结果尚未核定；请在本机工作区核对，勿自动重试'); return
      }
      const records = watch.recordsFor(code)
      const expected = records.map(row => ({ id: row.id || entryId(row.code, row.account), snapshot: watch.entrySnapshot(row.id || entryId(row.code, row.account)) || '' }))
      try {
        await showConfirmDialog({ title: '确认移出本地记录', message: `将移出该基金的 ${records.length} 条本地记录（含持仓/多账户）；不会发起交易。` })
        if (disposed) return
        await watch.remove(code, undefined, { confirmed: true, expected })
        if (!disposed) showToast('已移出本地记录')
      } catch (error) {
        if (!disposed && error && typeof error === 'object' && 'code' in error) showToast('记录已变化或保存失败，请重新确认')
        // Dialog cancellation preserves the exact local records.
      }
    } finally { if (!disposed) watchWriting.value = false }
  }

  return {
    router, watch, watchDisabled, code, detail, score, signal, bt, decision, est, estDone,
    holdings, holdingsDone, loading, refreshing, error, openManager, holdMax, holdingsReportDate, COMP_NAMES,
    interp, aiCfg, aiReady, cfgShow, curDef, saveCfg, similar, simLoading, simError, simDone, loadSimilar,
    loadData, refreshData, btOption, backtestExcess, navOption, valuationDisplay, primaryMove, estimateExpired,
    showModelLine, officialNav, baseDate, toggleWatch,
  }
}
