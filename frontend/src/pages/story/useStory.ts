import { ref, computed, onMounted, onBeforeUnmount, watch as observe } from 'vue'
import { useWatchlistStore } from '@/stores/watchlist'
import { useFundsStore } from '@/stores/funds'
import { estimateDataFreshness, fetchEstimates, latestNavMove, preferredDailyMove, type Estimate, type NavMove } from '@/utils/estimate'
import { useDisplayClock } from '@/composables/useDisplayClock'
import {
  compileStoryData,
  type RawStoryScoreEvidence,
  type RawStorySignalEvidence,
  type StoryData,
} from '@/utils/story'
import { aggregateFundHoldings } from '@/utils/holding-aggregation'

export function useStory() {
  const watch = useWatchlistStore()
  const funds = useFundsStore()

  const chart = ref<{ prepareExport: () => Promise<void> }>()
  let disposed = false
  const clock = useDisplayClock()
  const ready = computed(() => ['legacy','idb'].includes(watch.authorityState) && !watch.localStorageError)
  const identity = computed(() => JSON.stringify([watch.authorityState,watch.activeHoldings]))
  let loadedKey = ''
  const unavailable = '本机持仓读取失败，已暂停生成和导出，请到自选页核对本机记录。'
  function valid() {
    return !disposed && ready.value && identity.value === loadedKey
  }
  function invalidate() {
    story.value = null
    inputError.value = unavailable
  }
  observe(identity, () => {
    if (loadedKey && !valid()) invalidate()
  }, { flush:'sync' })
  observe(ready, available => {
    if (loadedKey && !available) invalidate()
  }, { flush:'sync' })
  let stopClock: (() => void) | undefined
  onBeforeUnmount(() => { disposed = true; stopClock?.() })
  const loading = ref(true)
  const story = ref<StoryData | null>(null)
  const inputError = ref('')
  const zeroHoldingCount = ref(0)
  const emptyDescription = ref('还没有正持仓数据。去自选页添加持仓。')
  const exporting = ref(false)
  const exportErr = ref('')
  const cardRef = ref<HTMLElement | null>(null)

  const meta = ref<Record<string, {
    nav: number | null
    navDate: string | null
    navStale: boolean | null
    type: string
    navMove: NavMove | null
    signalEvidence: RawStorySignalEvidence | null
    scoreEvidence: RawStoryScoreEvidence | null
  }>>({})
  const est = ref<Record<string, Estimate | null>>({})

  onMounted(async () => {
    loading.value = true
    try {
      await watch.load(true)
      if (disposed) return
      if (!ready.value) { invalidate(); return }
      loadedKey = identity.value
      // Validate every account before selecting economic positions. Otherwise an
      // explicit holding with unknown shares could disappear from the denominator.
      const entries = watch.activeHoldings
      const inputs = aggregateFundHoldings(entries)
      if (!inputs.complete) {
        story.value = null
        inputError.value = '持仓输入不完整、无效或账户重复；组合总额保持未知（--），已暂停排行和长图导出。请在自选页修正原记录；缺失份额不会按 0 处理。'
        return
      }
      const isHolding = (entry: typeof entries[number]) => entry.position_kind === 'holding'
        || entry.position_kind == null && typeof entry.shares === 'number' && entry.shares > 0
      zeroHoldingCount.value = entries.filter(entry => !entry.deleted && isHolding(entry) && entry.shares === 0).length
      const held = entries.filter(entry => !entry.deleted && isHolding(entry)
        && typeof entry.shares === 'number' && Number.isFinite(entry.shares) && entry.shares > 0)
      if (!held.length) {
        story.value = null
        emptyDescription.value = zeroHoldingCount.value
          ? `有 ${zeroHoldingCount.value} 条 0 份持仓记录，不计入正持仓金额和排行；可在自选页继续编辑。`
          : '仅关注基金不计入持仓金额和排行；请在自选页录入正持仓。'
        return
      }
      const codes = [...new Set(held.map((e) => e.code))]

      const quotes = fetchEstimates(codes).then(estMap => {
        if (valid()) estMap.forEach((v, k) => { est.value[k] = v })
      }).catch(() => {})
      const publicData = Promise.all(codes.map(async (code) => {
        try {
          const [d, sig, sc] = await Promise.all([
            funds.detail(code),
            funds.signal(code).catch(() => null),
            funds.score(code).catch(() => null),
          ])
          if (!valid()) return
          meta.value[code] = {
            nav: d.latest_nav,
            navDate: d.latest_nav_date,
            navStale: typeof d.stale === 'boolean' ? d.stale : null,
            type: d.type || '其他',
            navMove: latestNavMove(d.nav_history),
            signalEvidence: sig ? {
              value: sig.signal,
              coverage: sig.coverage ?? null,
              stale: typeof sig.data_stale === 'boolean' ? sig.data_stale : null,
              asOfDate: sig.as_of_date ?? null,
            } : null,
            scoreEvidence: sc ? {
              score: sc.score,
              star: sc.star,
              coverage: sc.coverage,
              eligible: sc.eligible,
              stale: typeof sc.data_stale === 'boolean' ? sc.data_stale : null,
              asOfDate: sc.as_of_date ?? null,
            } : null,
          }
        } catch {
          if (!valid()) return
          meta.value[code] = {
            nav: null,
            navDate: null,
            navStale: null,
            type: '其他',
            navMove: null,
            signalEvidence: null,
            scoreEvidence: null,
          }
        }
      }))

      await Promise.all([quotes, publicData])
      if (!valid()) { if (!disposed) invalidate(); return }
      function updateStory() {
        if (!valid()) return
        const hlds = held.map((e) => {
          const m = meta.value[e.code]
          const nav = m?.nav ?? null
          const estimate = est.value[e.code]
          const move = preferredDailyMove(estimate, m?.navMove, m?.type || e.name)
          const today = move && move.change != null && Number.isFinite(move.change)
            && move.baseNav != null && Number.isFinite(move.baseNav) && move.baseNav > 0
            ? e.shares! * move.baseNav * move.change / 100 : null
          const usesDetailNav = Boolean(today != null && m?.navMove && move?.label === '净' && move.date === m.navMove.date)
          const todayStale = today == null
            ? null
            : usesDetailNav
              ? m?.navStale ?? null
              : estimate
                ? estimateDataFreshness(estimate) !== 'fresh'
                : null
          return {
            code: e.code, name: e.name || e.code, type: m?.type || '其他',
            shares: e.shares!, cost: e.cost ?? null,
            nav, navDate: m?.navDate ?? null, navStale: m?.navStale ?? null,
            today, todayDate: today != null ? move?.date ?? null : null, todayStale,
            detailStale: m?.navStale ?? null,
            signalEvidence: m?.signalEvidence ?? null,
            scoreEvidence: m?.scoreEvidence ?? null,
          }
        })

        story.value = compileStoryData({ holdings:hlds })
      }
      updateStory()
      // The observer created after await must be disposed explicitly.
      stopClock = observe(clock, () => { if (story.value && !exporting.value) updateStory() })
    } catch { if (!disposed) invalidate() }
    finally { loading.value = false }
  })

  // 持仓收益排序图
  const barOption = computed(() => {
    if (!story.value?.coverage.returns.publishable) return null
    const sorted = [...story.value.holdings].sort((a, b) => (b.rate as number) - (a.rate as number))
    return {
      grid: { left: 96, right: 36, top: 10, bottom: 28 },
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'value', axisLabel: { fontSize: 10, formatter: '{value}%' } },
      yAxis: { type: 'category', data: sorted.map(h => h.name + ' ' + h.code), axisLabel: {
        width:86, lineHeight:15, formatter: (_: string, i: number) => {
          const fund = sorted[i]
          return (fund.name.length > 6 ? fund.name.slice(0,6) + '…' : fund.name) + '\n' + fund.code
        },
      }, inverse: true },
      series: [{
        type: 'bar', data: sorted.map((h) => +(h.rate as number).toFixed(2)),
        itemStyle: { color: (p: { value:number }) => p.value >= 0 ? '#C44536' : '#3D8B63' },
      }],
    }
  })

  // 导出 PNG
  async function doExport() {
    if (!cardRef.value || !story.value || exporting.value || !valid()) return
    exporting.value = true; exportErr.value = ''
    try {
      const { toPng } = await import('html-to-image')
      if (!valid() || !cardRef.value) return
      if (barOption.value) await chart.value?.prepareExport()
      if (!valid() || !cardRef.value) return
      const backgroundColor = getComputedStyle(cardRef.value).backgroundColor
      const dataUrl = await toPng(cardRef.value, { pixelRatio:2, backgroundColor, skipFonts:true })
      if (!valid()) return
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = `司南周报_${new Date().toISOString().slice(0, 10)}.png`
      a.click()
    } catch {
      if (valid()) exportErr.value = '长图导出失败，请稍后重试'
    }
    finally { exporting.value = false }
  }

  return {
    loading, story, inputError, zeroHoldingCount, emptyDescription, exporting, exportErr,
    cardRef, chart, barOption, doExport,
  }
}
