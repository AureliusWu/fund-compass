import { computed, ref, shallowReactive } from 'vue'
import { useDisplayClock } from '@/composables/useDisplayClock'
import type { NavPoint } from '@/api/client'
import { preferredDailyMove, type Estimate, type NavMove } from '@/utils/estimate'
import { computeAttribution } from '@/utils/attribution'
import { computeAssetClass, REFERENCE_ALLOCATION, CLASS_COLORS, type AssetClass } from '@/utils/assetclass'
import { completeFiniteSum, costBasisCoverage, holdingCostBasis, holdingMarketValue, valuationCoverage } from '@/utils/portfolioCoverage'
import { aggregateFundHoldings } from '@/utils/holding-aggregation'
import type { useManualAssets } from './useManualAssets'

export function useValuation(local: ReturnType<typeof useManualAssets>) {
  const { watch, manualAssets, isPortfolio, localReadError, localAuthorityKnown, localAuthorityReady,
    manualStorageKnown, portfolioCostUnknown } = local
  const clock = useDisplayClock()
  const meta = shallowReactive<Record<string, {
    nav: number | null
    type: string
    navMove: NavMove | null
    navHistory: NavPoint[]
  }>>({})
  const est = shallowReactive<Record<string, Estimate | null>>({})
  const dim = ref<'account' | 'type'>('account')
  const UNGROUPED = '未分组'
  const holdingInput = computed(() => aggregateFundHoldings(watch.activeHoldings))
  const positiveHoldings = computed(() => {
    const identities = new Map<string, number>()
    for (const row of watch.activeHoldings) {
      if (row.deleted || (row.account != null && typeof row.account !== 'string')) continue
      const identity = `${row.code}::${row.account?.trim() || ''}`
      identities.set(identity, (identities.get(identity) || 0) + 1)
    }
    return watch.activeHoldings.filter(row => {
      if (row.deleted || row.position_kind === 'watch' || typeof row.shares !== 'number' || !Number.isFinite(row.shares) || row.shares <= 0) return false
      if (!aggregateFundHoldings([row]).complete) return false
      const identity = `${row.code}::${row.account?.trim() || ''}`
      return identities.get(identity) === 1
    })
  })

  // 单只持仓的派生指标
  interface Holding {
    key: string; code: string; name: string; account: string; type: string
    shares: number; cost: number | null; costBasis: number | null; nav: number | null
    value: number | null; profit: number | null; today: number | null
  }
  const holdings = computed<Holding[]>(() => {
    const out: Holding[] = []
    // V3-12：迭代 activeHoldings（复合键），同一基金不同账户各自独立一行
    for (const e of positiveHoldings.value) {
      // The positive-position view must not make omitted unknown/invalid inputs
      // look like a complete portfolio; holdingInput gates the whole result.
      if (e.shares == null) continue
      const m = meta[e.code]
      const nav = m?.nav != null && Number.isFinite(m.nav) && m.nav > 0 ? m.nav : null
      const value = holdingMarketValue(e.shares, nav)
      const cost = e.cost != null && Number.isFinite(e.cost) && e.cost >= 0 ? e.cost : null
      const costBasis = holdingCostBasis(e.shares, cost)
      const move = preferredDailyMove(est[e.code], m?.navMove, m?.type || e.name, clock.value)
      const moveValue = move && move.change != null && move.baseNav != null
        ? e.shares * move.baseNav * move.change / 100 : null
      const today = moveValue != null && Number.isFinite(moveValue) ? moveValue : null
      out.push({
        key: `${e.code}::${e.account?.trim() || ''}`, code: e.code, name: e.name || e.code, account: e.account?.trim() || UNGROUPED,
        type: m?.type || '其他', shares: e.shares, cost, costBasis, nav,
        value, profit: value != null && costBasis != null ? value - costBasis : null, today,
      })
    }
    return out
  })
  const codesForDiagnostics = computed(() => [...new Set(holdings.value.map((holding) => holding.code))])

  const valuation = computed(() => valuationCoverage(holdings.value))
  const costs = computed(() => costBasisCoverage(holdings.value.map((holding) => ({
    code: holding.code,
    name: holding.name,
    basis: holding.costBasis,
  }))))
  const portfolioReady = computed(() => localAuthorityReady.value && localAuthorityKnown.value && !localReadError.value && holdingInput.value.complete && valuation.value.complete && costs.value.complete && total.value.value != null && total.value.cost != null)
  const unpricedNames = computed(() => [...new Set(valuation.value.missing.map((holding) => holding.name))])
  const missingCostNames = computed(() => [...new Set(costs.value.missing.map((holding) => holding.name))])
  const todayCoverage = computed(() => {
    const missingHoldings = holdings.value.filter((holding) => holding.today == null).map((holding) => holding.name)
    const missing = [...missingHoldings, ...manualAssets.value.map((asset) => asset.name), ...(!manualStorageKnown.value ? ['本地手工资产未知'] : []), ...(!holdingInput.value.complete ? ['持仓输入未知或账户重复'] : [])]
    return {
      complete: holdings.value.length > 0 && missing.length === 0,
      covered: holdings.value.filter((holding) => holding.today != null).length,
      total: holdings.value.length + manualAssets.value.length,
      missing: [...new Set(missing)],
    }
  })

  const total = computed(() => {
    let manualValue = 0
    for (const a of manualAssets.value) {
      manualValue += a.value
    }
    const sum = (first: number | null, second: number): number | null => first != null && Number.isFinite(first + second) ? first + second : null
    const pricedValue = holdingInput.value.complete ? sum(valuation.value.pricedValue, manualValue) : null
    const value = valuation.value.complete && manualStorageKnown.value ? pricedValue : null
    const knownCost = holdingInput.value.complete ? sum(costs.value.knownCost, isPortfolio.value ? 0 : manualValue) : null
    // A manual balance is not a purchase cost. v5 keeps that unknown instead of
    // manufacturing zero manual P/L from the current balance.
    const cost = costs.value.complete && manualStorageKnown.value && !portfolioCostUnknown.value ? knownCost : null
    const profit = value != null && cost != null ? value - cost : null
    return {
      value,
      pricedValue,
      cost,
      profit,
      knownCost,
      rate: profit != null && cost != null && cost > 0 && Number.isFinite((profit / cost) * 100) ? (profit / cost) * 100 : null,
      today: manualStorageKnown.value && holdingInput.value.complete ? completeFiniteSum([
        ...holdings.value.map((holding) => holding.today),
        ...manualAssets.value.map(() => null),
      ]) : null,
    }
  })

  // V3-8 收益归因
  const attr = computed(() => {
    if (!portfolioReady.value) return null
    const hl = holdings.value.filter(
      (h): h is Holding & { value: number; profit: number } => h.value != null && h.value > 0 && h.profit != null,
    )
    if (!hl.length) return null
    return computeAttribution(hl.map((h) => {
      const move = preferredDailyMove(est[h.code], meta[h.code]?.navMove, h.type || h.name, clock.value)
      return {
        code: h.code, name: h.name, account: h.account, type: h.type,
        shares: h.shares, cost: h.cost as number, nav: h.nav, value: h.value, profit: h.profit,
        today: todayCoverage.value.complete ? h.today : null,
        todayPct: todayCoverage.value.complete ? move?.change ?? null : null,
      }
    }))
  })
  const attrDim = ref<'account' | 'type'>('account')

  // V3-13 大类资产
  const assetClass = computed(() => computeAssetClass(valuation.value.complete && total.value.value != null ? [
    ...holdings.value.map((holding) => ({ ...holding, value: holding.value as number })),
    ...manualAssets.value.map((a) => ({ value: a.value, type: a.cls })),
  ] : []))
  const classPieOption = computed(() => ({
    tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
    legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11 } },
    series: [{
      type: 'pie', stillShowZeroSum: false, radius: ['40%', '60%'], center: ['50%', '42%'], label: { show: false },
      data: assetClass.value.classes.map((c) => ({ name: c.cls, value: c.value, itemStyle: { color: CLASS_COLORS[c.cls] } })),
    }],
  }))
  const classBars = computed(() => {
    const map = new Map(assetClass.value.classes.map((c) => [c.cls, c.pct]))
    const order: AssetClass[] = ['权益', '固收', '混合', '海外', '现金', '商品']
    return order.map((cls) => ({ cls, actual: map.get(cls) || 0, ref: REFERENCE_ALLOCATION[cls] }))
  })

  // 按账户聚合
  interface Group { key: string; value: number | null; cost: number | null; profit: number | null; count: number; today: number | null; todayComplete: boolean }
  function groupBy(field: 'account' | 'type'): Group[] {
    const map = new Map<string, Group & { pricedValue: number; knownCost: number; valueComplete: boolean; costComplete: boolean; knownToday: number }>()
    for (const h of holdings.value) {
      const k = field === 'account' ? h.account : h.type
      let g = map.get(k)
      if (!g) {
        g = {
          key: k, value: null, cost: null, profit: null, count: 0, today: null, todayComplete: true,
          pricedValue: 0, knownCost: 0, valueComplete: true, costComplete: true, knownToday: 0,
        }
        map.set(k, g)
      }
      if (h.value == null || !Number.isFinite(h.value) || !Number.isFinite(g.pricedValue + h.value)) g.valueComplete = false
      else g.pricedValue += h.value
      if (h.costBasis == null || !Number.isFinite(h.costBasis) || !Number.isFinite(g.knownCost + h.costBasis)) g.costComplete = false
      else g.knownCost += h.costBasis
      g.count++
      if (h.today == null || !Number.isFinite(h.today) || !Number.isFinite(g.knownToday + h.today)) g.todayComplete = false
      else g.knownToday += h.today
    }
    return [...map.values()].map((g) => ({
      key: g.key,
      value: g.valueComplete ? g.pricedValue : null,
      cost: g.costComplete ? g.knownCost : null,
      profit: g.valueComplete && g.costComplete ? g.pricedValue - g.knownCost : null,
      count: g.count,
      today: g.todayComplete ? g.knownToday : null,
      todayComplete: g.todayComplete,
    })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  }
  const byAccount = computed(() => groupBy('account'))

  const pieOption = computed(() => {
    const groups = (dim.value === 'account' ? byAccount.value : groupBy('type')).filter((g): g is Group & { value: number } => g.value != null)
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
      legend: { bottom: 0, type: 'scroll', textStyle: { fontSize: 11 } },
      series: [{
        type: 'pie', stillShowZeroSum: false, radius: ['42%', '64%'], center: ['50%', '42%'], label: { show: false },
        data: groups.map((g) => ({ name: g.key, value: g.value })),
      }],
    }
  })

  const rateOf = (g: Group) => (g.profit != null && g.cost != null && g.cost > 0 && Number.isFinite((g.profit / g.cost) * 100) ? (g.profit / g.cost) * 100 : null)
  const share = (v: number | null) => (v != null && total.value.value != null && total.value.value > 0 && Number.isFinite((v / total.value.value) * 100) ? (v / total.value.value) * 100 : null)
  const shareText = (value: number | null) => {
    const percentage = share(value)
    return percentage == null ? '--' : `${percentage.toFixed(1)}%`
  }

  return {
    meta, est, dim, holdingInput, positiveHoldings, holdings, codesForDiagnostics, valuation, costs,
    portfolioReady, unpricedNames, missingCostNames, todayCoverage, total, attr, attrDim,
    assetClass, classPieOption, classBars, byAccount, pieOption, rateOf, shareText,
  }
}
