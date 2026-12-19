import type { BacktestResp, NavPoint } from '@/api/client'
import { validIsoDate } from './snapshot-age'

type Point = { date: string; v: number }
const finite = (n: number | null | undefined) => n != null && Number.isFinite(n) ? n : null
const usable = (p: Point) => validIsoDate(p.date) && Number.isFinite(p.v) && p.v > 0
const growth = (start: number, end: number) => finite((end / start - 1) * 100)

// The API starts both accounts at 1. Each returned point is the end of
// a holding interval, not its beginning. Restore the opening observation
// only when the response identifies it explicitly.
export function observedCurve(bt: BacktestResp, key: 'strategy' | 'benchmark'): Point[] {
  const points = bt[key]?.curve
  if (!bt.available || !points?.length || points.some((p,i) => !usable(p) || (i > 0 && p.date <= points[i-1].date))) return []
  return validIsoDate(bt.start) && bt.start < points[0].date ? [{ date:bt.start, v:1 }, ...points] : points
}

export interface AnnualReturn { year: number; strategy: number | null; benchmark: number | null; excess: number | null }
export function annualReturns(bt: BacktestResp): AnnualReturn[] {
  const strategy = observedCurve(bt, 'strategy')
  const benchmark = new Map(observedCurve(bt, 'benchmark').map(p => [p.date, p.v]))
  const periods = new Map<number, { from:Point; to:Point }>()
  for (let i = 1; i < strategy.length; i++) {
    const to = strategy[i]
    const year = Number(to.date.slice(0,4))
    const from = periods.get(year)?.from ?? strategy[i-1]
    if (Number(from.date.slice(0,4)) >= year - 1) periods.set(year, { from, to })
  }
  return [...periods].map(([year, { from, to }]) => {
    const sr = growth(from.v, to.v)
    const b0 = benchmark.get(from.date)
    const b1 = benchmark.get(to.date)
    const br = b0 != null && b1 != null ? growth(b0,b1) : null
    return { year, strategy:sr, benchmark:br, excess:sr != null && br != null ? sr - br : null }
  })
}
function annualizedSharpe(returns: number[], frequency: number) {
  if (returns.length < 2) return null
  const mean = returns.reduce((sum,r) => sum + r,0) / returns.length
  const sd = Math.sqrt(returns.reduce((sum,r) => sum + (r - mean) ** 2, 0) / returns.length)
  return sd > 1e-12 ? finite(mean / sd * Math.sqrt(frequency)) : null
}
function monthOf(point: Point) {
  return Number(point.date.slice(0,4)) * 12 + Number(point.date.slice(5,7))
}
function firstOfMonth(curve: Point[]) {
  return curve.filter((p,i) => !i || monthOf(curve[i-1]) !== monthOf(p))
}

export interface RollingPoint { date: string; ret: number | null; sharpe: number | null; drawdown: number | null }
export function rollingMetrics(curve: Point[], windowMonths = 12): RollingPoint[] {
  if (!Number.isInteger(windowMonths) || windowMonths <= 0 || curve.some((p,i) => !usable(p) || (i > 0 && p.date <= curve[i-1].date))) return []
  const points = firstOfMonth(curve)
  const out: RollingPoint[] = []
  // Twelve monthly returns require thirteen observations. No synthetic
  // terminal zero or interpolation across a missing month.
  for (let end = windowMonths; end < points.length; end++) {
    const start = end - windowMonths
    if (monthOf(points[end]) - monthOf(points[start]) !== windowMonths) continue
    const returns = []
    let peak = points[start].v, dd = 0
    for (let i = start + 1; i <= end; i++) {
      const value = points[i].v
      returns.push(value / points[i-1].v - 1)
      peak = Math.max(peak, value)
      dd = Math.max(dd, 1 - value / peak)
    }
    out.push({
      date: points[end].date.slice(0,7),
      ret: finite((Math.pow(points[end].v / points[start].v, 12 / windowMonths) - 1) * 100),
      sharpe: annualizedSharpe(returns, 12), drawdown: dd,
    })
  }
  return out
}

export interface DcaResult { invested: number; units: number; value: number; profit: number; rate: number; periods: number }
export function dcaTimeline(curve: Point[], monthlyAmount: number): (DcaResult & { date: string })[] {
  if (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0
      || curve.some((p,i) => !usable(p) || (i > 0 && p.date <= curve[i-1].date))) return []
  let units = 0, periods = 0
  return curve.map((point,i) => {
    if (!i || monthOf(point) !== monthOf(curve[i-1])) {
      units += monthlyAmount / point.v
      periods++
    }
    const invested = periods * monthlyAmount
    const value = units * point.v
    const profit = value - invested
    return { date:point.date, invested, units, value, profit, rate:profit / invested * 100, periods }
  })
}

export function simulateDCA(curve: Point[], monthlyAmount: number): DcaResult | null {
  const values = dcaTimeline(curve, monthlyAmount)
  if (!values.length) return null
  const { invested, units, value, profit, rate, periods } = values[values.length - 1]
  return { invested, units, value, profit, rate, periods }
}

// ── 参数扫描：不同 MA 周期下的策略表现 ──────────────────
export interface ParamSweep { period: number; ret: number; sharpe: number | null; drawdown: number }
export function sweepMAPeriod(navHistory: NavPoint[], periods: number[]): ParamSweep[] {
  if (!periods.length || periods.some(n => !Number.isInteger(n) || n < 1)
      || navHistory.length < Math.max(...periods) + 1
      || navHistory.some(row => !Number.isFinite(row.nav) || row.nav <= 0)) return []

  const navs = navHistory.map((p) => p.nav)
  const dates = navHistory.map((p) => p.date)

  return periods.map((ma) => {
    const curve: { date: string; v: number }[] = []
    let cash = 1, units = 0
    let peak = 0, maxDD = 0

    for (let i = ma; i < navs.length; i++) {
      const avg = navs.slice(i - ma, i).reduce((a, b) => a + b, 0) / ma
      const signal = navs[i] > avg ? 'buy' : 'sell' // 价格 > MA → 持有，< MA → 现金

      if (signal === 'buy' && cash > 0) {
        units = cash / navs[i]
        cash = 0
      } else if (signal === 'sell' && units > 0) {
        cash = units * navs[i]
        units = 0
      }

      const total = cash + units * navs[i]
      curve.push({ date: dates[i], v: total })
      if (total > peak) peak = total
      const dd = peak > 0 ? (peak - total) / peak : 0
      if (dd > maxDD) maxDD = dd
    }

    const totalRet = ((cash + units * navs[navs.length - 1]) - 1) * 100
    const n = curve.length

    // 简易夏普
    const dailyRets: number[] = []
    for (let i = 1; i < n; i++) {
      if (curve[i - 1].v > 0) dailyRets.push((curve[i].v - curve[i - 1].v) / curve[i - 1].v)
    }
    const sharpe = annualizedSharpe(dailyRets, 252)

    return { period: ma, ret: totalRet, sharpe, drawdown: maxDD * 100 }
  })
}

// ── 回测摘要卡片 ──────────────────────────────────────
export interface BacktestSummary {
  strategyRet: number | null
  benchmarkRet: number | null
  excess: number | null
  strategyDD: number | null
  benchmarkDD: number | null
  winRate: number | null
  sharpe: number | null
  annualRet: number | null
  bestYear: AnnualReturn | null
  worstYear: AnnualReturn | null
}

export function computeSummary(bt: BacktestResp): BacktestSummary {
  const ann = annualReturns(bt).filter(row => row.strategy != null)
  const best = ann.length ? ann.reduce((a,b) => b.strategy! > a.strategy! ? b : a) : null
  const worst = ann.length ? ann.reduce((a,b) => b.strategy! < a.strategy! ? b : a) : null
  const points = firstOfMonth(observedCurve(bt, 'strategy'))
  let annualRet: number | null = null
  let sharpe: number | null = null
  if (points.length > 1) {
    const first = points[0], last = points[points.length-1]
    const years = (Date.parse(last.date) - Date.parse(first.date)) / (365.25 * 864e5)
    if (years > .2) annualRet = finite((Math.pow(last.v / first.v, 1 / years) - 1) * 100)
    if (points.length >= 13 && monthOf(last) - monthOf(first) === points.length - 1) {
      const returns = points.slice(1).map((p,i) => p.v / points[i].v - 1)
      sharpe = annualizedSharpe(returns, 12)
    }
  }
  const rate = finite(bt.win_rate)
  return {
    strategyRet: finite(bt.strategy?.total_return), benchmarkRet: finite(bt.benchmark?.total_return),
    excess: finite(bt.outperform), strategyDD: finite(bt.strategy?.max_drawdown),
    benchmarkDD: finite(bt.benchmark?.max_drawdown),
    winRate: rate != null && rate >= 0 && rate <= 100 ? rate : null,
    sharpe, annualRet, bestYear:best, worstYear:worst,
  }
}
