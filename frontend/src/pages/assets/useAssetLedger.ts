import { computed, onBeforeUnmount, onMounted, ref, watch as observe } from 'vue'
import { showToast } from 'vant'
import { useFundsStore } from '@/stores/funds'
import { fetchEstimates, latestNavMove } from '@/utils/estimate'
import { computePeriodAttribution } from '@/utils/attribution'
import { exportSnapshotsCSV } from '@/utils/export'
import { takeSnapshot, takeDailySnapshot, buildSnapChart } from '@/utils/snapshots'
import { useDiagnostics } from './useDiagnostics'
import { useValuation } from './useValuation'
import { useManualAssets } from './useManualAssets'

export function useAssetLedger() {
  const local = useManualAssets()
  const metrics = useValuation(local)
  const diagnostics = useDiagnostics(metrics)
  const { watch, isPortfolio, isLegacy, manualAssets, localReadError, localAuthorityKnown, localAuthorityReady,
    manualStorageKnown, legacySnaps, readLocalAssets } = local
  const { meta, est, positiveHoldings, holdingInput, holdings, total, valuation, portfolioReady } = metrics
  const funds = useFundsStore()
  const loading = ref(true)
  const snapshotSaving = ref(false)
  let disposed = false
  let version = 0
  onBeforeUnmount(() => { disposed = true; version++ })

  async function refresh() {
    const request = ++version
    const active = () => !disposed && version === request
    loading.value = true
    localReadError.value = false; localAuthorityKnown.value = false
    try {
      await watch.load(true)
      if (!active()) return
      if (!localAuthorityReady.value) throw new Error('local_authority_unavailable')
      localAuthorityKnown.value = true
      readLocalAssets()
      const authority = watch.authorityState
      const current = () => active() && localAuthorityReady.value && authority === watch.authorityState
      const codes = [...new Set(positiveHoldings.value.map(e => e.code))]
      for (const code of Object.keys(meta)) delete meta[code]
      for (const code of Object.keys(est)) delete est[code]
      if (codes.length) void fetchEstimates(codes).then(values => {
        if (current()) values.forEach((value, code) => { est[code] = value })
      }).catch(() => {})
      await Promise.all(codes.map(async (code) => {
        try {
          const d = await funds.detail(code)
          if (!current()) return
          meta[code] = { nav: d.latest_nav, type: d.type || '其他', navMove: latestNavMove(d.nav_history), navHistory: d.nav_history || [] }
        } catch { if (current()) meta[code] = { nav: null, type: '其他', navMove: null, navHistory: [] } }
      }))
      if (!active()) return
      if (!current()) throw new Error('local_authority_unavailable')
      if (isLegacy.value && portfolioReady.value && total.value.value != null && total.value.cost != null) {
        legacySnaps.value = takeDailySnapshot(total.value.value, total.value.cost, new Date(), snapshotHoldings.value)
      }
    } catch {
      if (active()) { localReadError.value = true; localAuthorityKnown.value = false }
    } finally { if (active()) loading.value = false }
  }

  // V3-10 组合历史快照
  const portfolioHistory = computed(() => isPortfolio.value ? watch.portfolioState!.history : [])
  const emptyPortfolio = computed(() => manualStorageKnown.value && holdingInput.value.complete && manualAssets.value.length === 0
    && (isPortfolio.value ? holdingInput.value.funds.length === 0 && portfolioHistory.value.length === 0 : holdings.value.length === 0))
  const snaps = computed(() => legacySnaps.value)
  const historyPage = ref(0)
  const expandedHistory = ref<ReadonlySet<string>>(new Set())
  const historyPageCount = computed(() => Math.max(1, Math.ceil(portfolioHistory.value.length / 10)))
  const historyRows = computed(() => {
    const rows = portfolioHistory.value
    const end = Math.max(0, rows.length - historyPage.value * 10)
    return rows.slice(Math.max(0, end - 10), end).reverse()
  })
  observe(() => portfolioHistory.value.length, () => { historyPage.value = 0; expandedHistory.value = new Set() })
  function toggleHistory(id: string, event: Event) {
    const next = new Set(expandedHistory.value)
    if ((event.target as HTMLDetailsElement).open) next.add(id); else next.delete(id)
    expandedHistory.value = next
  }
  const snapChart = computed(() => {
    if (!isPortfolio.value) return buildSnapChart(snaps.value)
    const history = portfolioHistory.value
    if (history.length < 2) return null
    return { grid: { left: 48, right: 16, top: 30, bottom: 32 }, tooltip: { trigger: 'axis' },
      legend: { top: 0, data: ['余额', '成本/旧记录值'], textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: history.map(row => `${row.date}${row.calendar === 'legacy-utc' ? ' UTC旧档' : ' 上海'}`), boundaryGap: false },
      yAxis: { type: 'value', scale: true }, series: [
        { name: '余额', type: 'line', showSymbol: false, data: history.map(row => row.value), lineStyle: { color: '#4C7E67' } },
        { name: '成本/旧记录值', type: 'line', showSymbol: false, connectNulls: false, data: history.map(row => row.cost), lineStyle: { color: '#969799' } },
      ] }
  })
  const snapshotHoldings = computed(() => {
    if (!portfolioReady.value) return []
    return holdings.value.map((h) => ({
      id: `${h.account}|${h.code}`,
      code: h.code,
      name: h.name,
      account: h.account,
      type: h.type,
      value: h.value as number,
      cost: h.costBasis as number,
    })).concat(manualAssets.value.map((a) => ({
      id: `manual|${a.id}`,
      code: a.id,
      name: a.name,
      account: '手工资产',
      type: a.cls,
      value: a.value,
      cost: a.value,
    })))
  })
  const periodAttr = computed(() => isLegacy.value ? computePeriodAttribution(snaps.value, 30) : null)
  const observationReady = computed(() => isPortfolio.value && holdingInput.value.complete && valuation.value.complete
    && manualStorageKnown.value && total.value.value !== null && !watch.hasPendingLocalWorkspaceEdit)
  function doSnap() {
    if (isPortfolio.value) return appendObservation()
    if (!isLegacy.value || !portfolioReady.value || total.value.value == null || total.value.cost == null) return
    legacySnaps.value = takeSnapshot(total.value.value, total.value.cost, new Date(), snapshotHoldings.value)
  }
  async function appendObservation() {
    if (!observationReady.value || snapshotSaving.value) return
    const original = watch.portfolioState, inputs = watch.activeHoldings, priced = holdings.value
    const assertCurrent = () => {
      if (disposed || !observationReady.value || watch.portfolioState !== original || watch.activeHoldings !== inputs
        || holdings.value !== priced) throw new Error('portfolio_observation_source_changed')
    }
    snapshotSaving.value = true
    try {
      const builder = await import('@/utils/owner-portfolio-observation')
      assertCurrent()
      const observation = builder.buildOwnerPortfolioObservation(original, inputs, meta, `observation:${crypto.randomUUID()}`, new Date())
      assertCurrent()
      await watch.editPortfolio({ type: 'append_observation', observation })
      if (!disposed) showToast('已记录本机余额观察，未上传；不是现金流调整收益')
    } catch { if (!disposed) showToast('余额观察未核定；请保留原本机请求并手动核对，不要重复点击') }
    finally { if (!disposed) snapshotSaving.value = false }
  }
  async function exportHistory() {
    if (!isPortfolio.value) { if (isLegacy.value) exportSnapshotsCSV(snaps.value); return }
    const original = watch.portfolioState
    try {
      const builder = await import('@/utils/owner-portfolio-observation')
      if (disposed || !isPortfolio.value || watch.portfolioState !== original) throw new Error('portfolio_export_source_changed')
      const raw = builder.buildOwnerPortfolioHistoryExport(original)
      if (disposed || !isPortfolio.value || watch.portfolioState !== original) throw new Error('portfolio_export_source_changed')
      const url = URL.createObjectURL(new Blob([raw], { type: 'application/json;charset=utf-8' })), anchor = document.createElement('a')
      try { anchor.href = url; anchor.download = '司南基金_余额观察与旧历史.json'; document.body.appendChild(anchor); anchor.click() }
      finally { anchor.remove(); URL.revokeObjectURL(url) }
    } catch { if (!disposed) showToast('历史导出未完成或来源已变化；原记录保留，未回退旧存储') }
  }

  onMounted(refresh)

  return {
    ...local, ...metrics, ...diagnostics, loading, snapshotSaving, refresh, portfolioHistory, emptyPortfolio,
    snaps, historyPage, expandedHistory, historyPageCount, historyRows, toggleHistory, snapChart,
    periodAttr, observationReady, doSnap, exportHistory,
  }
}
