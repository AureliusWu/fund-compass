import { shallowReactive, ref, computed, onBeforeUnmount, onMounted } from 'vue'
import { showToast } from 'vant'
import { useWatchlistStore } from '@/stores/watchlist'
import { useFundsStore } from '@/stores/funds'
import { pct } from '@/utils/format'
import type { FundDetail, ScoreResp } from '@/api/client'
import { alignNavHistories } from '@/utils/diagnostics'

export function useComparison() {
  const watch = useWatchlistStore()
  const funds = useFundsStore()
  const selected = ref<string[]>([])
  const data = shallowReactive<Record<string, { d: FundDetail; s: ScoreResp }>>({})

  // One request per code; a quick deselect/reselect can reuse the in-flight pair.
  const pending = new Set<string>()
  onBeforeUnmount(() => pending.clear())
  const keyword = ref('')
  const readError = ref(false)
  const available = computed(() => !readError.value && ['legacy', 'idb'].includes(watch.authorityState) && !watch.localStorageError)
  const shortcuts = computed(() => available.value ? watch.items : [])
  const customCodes = computed(() => selected.value.filter(c => !shortcuts.value.some(item => item.code === c)))
  const error = ref('')
  onMounted(() => watch.load().catch(() => { readError.value = true }))

  function addCode() {
    const target = keyword.value.trim()
    if (!/^\d{6}$/.test(target)) { error.value = '请输入 6 位基金代码'; return }
    if (selected.value.includes(target)) { error.value = '这只基金已经加入对比'; return }
    if (selected.value.length >= 3) { error.value = '最多对比 3 只基金'; return }
    keyword.value = ''
    void toggle(target)
  }

  async function toggle(code: string) {
    error.value = ''
    if (selected.value.includes(code)) {
      selected.value = selected.value.filter((c) => c !== code)
      return
    }
    if (selected.value.length >= 3) { showToast('最多对比 3 只'); return }
    selected.value.push(code)
    if (data[code] || pending.has(code)) return
    pending.add(code)
    try {
      const [d, s] = await Promise.all([funds.detail(code), funds.score(code)])
      if (pending.has(code) && selected.value.includes(code)) data[code] = { d, s }
    } catch {
      if (!pending.has(code) || !selected.value.includes(code)) return
      selected.value = selected.value.filter(c => c !== code)
      error.value = code + ' 暂时无法加载，请核对代码后重试'
      showToast('加载失败，可重新点选')
    } finally {
      pending.delete(code)
    }
  }

  const cols = computed(() => selected.value.filter((c) => data[c]))
  const headers = computed(() => cols.value.map((c) => data[c].d.name))

  function riskField(c: string, key: string): string {
    const v = (data[c].s.components?.risk?.detail as Record<string, unknown> | null)?.[key]
    if (typeof v !== 'number' || !Number.isFinite(v)) return '--'
    return key === 'sharpe' ? String(v) : v + '%'
  }

  const rows = computed(() => {
    const m = (label: string, fn: (c: string) => string) => ({ label, vals: cols.value.map(fn) })
    return [
      m('基金代码', c => c),
      m('综合评分', (c) => String(data[c].s.score ?? '--')),
      m('近1年', (c) => pct(data[c].d.ret_1y)),
      m('近3年', (c) => pct(data[c].d.ret_3y)),
      m('最大回撤', (c) => riskField(c, 'max_drawdown')),
      m('年化波动', (c) => riskField(c, 'volatility')),
      m('夏普', (c) => riskField(c, 'sharpe')),
      m('规模(亿)', (c) => (data[c].d.scale != null ? String(data[c].d.scale) : '--')),
      m('经理', (c) => data[c].d.manager || '--'),
    ]
  })

  const alignedNav = computed(() => alignNavHistories(
    cols.value.map((code) => ({ code, points: data[code].d.nav_history })),
  ))

  const navOption = computed(() => {
    const aligned = alignedNav.value
    const series = cols.value.map((c) => {
      const values = aligned.values[c] || []
      const base = values[0]
      return {
        name: data[c].d.name + ' · ' + c, type: 'line' as const, showSymbol: false,
        data: base ? values.map((value) => +(value / base).toFixed(4)) : [],
      }
    })
    return {
      grid: { left: 40, right: 12, top: 32, bottom: 24 },
      tooltip: { trigger: 'axis' as const },
      legend: { top: 0, type: 'scroll' as const },
      xAxis: { type: 'category' as const, data: aligned.dates, boundaryGap: false },
      yAxis: { type: 'value' as const, scale: true },
      series,
    }
  })

  return { keyword, error, readError, available, selected, shortcuts, customCodes, addCode, toggle,
    cols, headers, rows, alignedNav, navOption }
}
