import { rankMetric, type ScreenFund, type RankSortKey } from '@/utils/screen-rank'
import { pct } from '@/utils/format'

export function metricText(f: ScreenFund, key: RankSortKey) {
  const value = rankMetric(f, key)
  if (value == null || !Number.isFinite(value)) return '—'
  if (key === 'quality' || key === 'stable') return value + ' 分'
  if (key === 'fee') return value + '%'
  return pct(value)
}
