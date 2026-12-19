import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useWatchlistStore } from '@/stores/watchlist'
import { useFundsStore } from '@/stores/funds'
import { computeLookthrough, type Lookthrough, type HeldFund } from '@/utils/lookthrough'
import { aggregateFundHoldings } from '@/utils/holding-aggregation'
import { holdingMarketValue } from '@/utils/portfolioCoverage'

export function useLookthrough() {
  const watch = useWatchlistStore()
  const funds = useFundsStore()

  const lt = ref<Lookthrough | null>(null)
  const loading = ref(true)
  const refreshError = ref('')
  const localAuthorityReady = computed(() => ['legacy', 'idb'].includes(watch.authorityState) && !watch.localStorageError)
  const authorityError = '本机持仓权威无法安全读取，持仓穿透已暂停；未知记录不当作 0 或空组合。请到自选页核对本机工作区，未回退旧存储。'
  const inputs = computed(() => aggregateFundHoldings(watch.activeHoldings))
  const identity = computed(() => JSON.stringify([watch.authorityState, inputs.value]))
  const published = ref('')
  const changed = '本机持仓已变化，请重新计算穿透结果。'
  const visibleError = computed(() => !localAuthorityReady.value
    ? authorityError : refreshError.value || (published.value !== identity.value ? changed : ''))
  let mounted = true
  onBeforeUnmount(() => { mounted = false })

  const SOURCE_LABEL: Record<string, string> = {
    enrich: '公开定期报告持仓（AKShare 富集）',
    top10: '前十大重仓（近似）',
    mixed: '部分定期报告 / 部分前十大回退',
    none: '无数据',
  }

  async function refresh() {
    loading.value = true
    refreshError.value = ''
    let authorityRead = false
    try {
      await watch.load(true)
      if (!mounted) return
      if (!localAuthorityReady.value) throw new Error('local_authority_unavailable')
      authorityRead = true
      const key = identity.value
      if (!inputs.value.complete) {
        refreshError.value = '持仓份额缺失或账户记录有冲突，请到自选页核对后重试。'
        return
      }
      const positive = inputs.value.funds.filter(row => row.shares != null && row.shares > 0)
      const priced = await Promise.all(positive.map(async row => {
        try {
          const detail = await funds.detail(row.code)
          const value = holdingMarketValue(row.shares!, detail.latest_nav)
          if (value != null && value > 0) return { code:row.code, name:detail.name || row.name, value }
        } catch { /* Missing quotes must remain in the coverage check. */ }
        return null
      }))
      if (!mounted) return
      if (!localAuthorityReady.value) throw new Error('local_authority_unavailable')
      if (identity.value !== key) { refreshError.value = changed; return }
      const missing = positive.filter((_,i) => !priced[i])
      if (missing.length) {
        refreshError.value = '无法定价 ' + missing.map(f => f.name || f.code).join('、') + '，已暂停穿透，避免高估其他基金占比。'
        return
      }
      const held = priced.filter((row): row is HeldFund => row != null)
      if (!Number.isFinite(held.reduce((sum,f) => sum + f.value,0))) {
        refreshError.value = '持仓金额超出计算范围，请核对持仓记录。'
        return
      }
      const next = held.length ? await computeLookthrough(held) : null
      if (!mounted) return
      if (!localAuthorityReady.value) throw new Error('local_authority_unavailable')
      if (identity.value !== key) { refreshError.value = changed; return }
      published.value = key
      lt.value = next
    } catch {
      if (mounted) refreshError.value = authorityRead && localAuthorityReady.value ? '穿透数据更新未完成，当前结果未更新。' : authorityError
    } finally { if (mounted) loading.value = false }
  }

  const topStocks = computed(() => (lt.value?.stocks || []).slice(0, 15))
  const stockMax = computed(() => Math.max(1, ...topStocks.value.map((s) => s.pct)))

  const indOption = computed(() => ({
    tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
    legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11 } },
    series: [{
      type: 'pie', radius: ['42%', '64%'], center: ['50%', '42%'], label: { show: false },
      data: (lt.value?.industries || []).slice(0, 10).map((i) => ({ name: i.name, value: i.value })),
    }],
  }))

  const coverPct = computed(() =>
    lt.value && lt.value.totalValue > 0 ? Math.round((lt.value.coveredValue / lt.value.totalValue) * 100) : 0,
  )
  const top10Share = computed(() => topStocks.value.slice(0, 10).reduce((a, s) => a + s.pct, 0))

  onMounted(refresh)

  return { lt, loading, visibleError, refresh, topStocks, stockMax, indOption, coverPct, top10Share, SOURCE_LABEL }
}
