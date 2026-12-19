import { describe, expect, it } from 'vitest'
import type { BacktestResp, BtSeries } from '@/api/client'
import { annualReturns, computeSummary, dcaTimeline, observedCurve, rollingMetrics, simulateDCA, sweepMAPeriod } from './backtest'

const series = (curve: BtSeries['curve']): BtSeries => ({ curve, max_drawdown:-5, total_return:20 })
const monthly = (values: number[]) => values.map((v,i) => ({
  v, date:new Date(Date.UTC(2025,i,3)).toISOString().slice(0,10),
}))
function response(): BacktestResp {
  return {
    code:'000001', name:'测试', available:true, start:'2025-11-03', win_rate:66.7,
    strategy:series([{ date:'2025-12-03',v:1.1 },{ date:'2026-01-05',v:1.21 }]),
    benchmark:series([{ date:'2025-12-03',v:1.05 },{ date:'2026-01-05',v:1.26 }]),
  }
}

describe('annual and monthly backtest observations', () => {
  it('includes the first completed holding interval and carries the last observed value across years', () => {
    const bt = response()
    expect(observedCurve(bt,'strategy')[0]).toEqual({ date:bt.start, v:1 })
    const [first,last] = annualReturns(bt)
    expect(first.strategy).toBeCloseTo(10)
    expect(last.strategy).toBeCloseTo(10)
    expect(last.benchmark).toBeCloseTo(20)
    expect(last.excess).toBeCloseTo(-10)
    expect(bt.strategy?.curve).toHaveLength(2)
    expect(computeSummary(bt).winRate).toBe(66.7)
  })
  it('does not replace a missing benchmark with strategy returns or a different date', () => {
    const bt = response()
    bt.benchmark!.curve[0].date = '2025-12-04'
    for (const row of annualReturns(bt)) {
      expect(row.benchmark).toBeNull()
      expect(row.excess).toBeNull()
    }
    delete bt.benchmark
    expect(annualReturns(bt)[0].benchmark).toBeNull()
    expect(computeSummary({ ...bt, win_rate:0 }).winRate).toBe(0)
    expect(computeSummary({ ...bt, win_rate:101 }).winRate).toBeNull()
  })
  it('keeps absent, nonpositive, out-of-order and insufficient series out of derived charts', () => {
    const bt = response()
    for (const points of [[], monthly([1,0]), monthly([2,1]).reverse(), monthly([NaN,1])]) {
      bt.strategy = series(points)
      expect(observedCurve(bt,'strategy')).toEqual([])
      expect(computeSummary(bt).annualRet).toBeNull()
      expect(computeSummary(bt).bestYear).toBeNull()
    }
    expect(sweepMAPeriod([{date:'2026-01-01', nav:0, ac_return:null}], [5])).toEqual([])
  })
  it('uses 12 full intervals without a fabricated final month and reports return in percent', () => {
    const series = monthly([1,1,1,1,1,1,1,1,1,1,1,1,.8])
    const result = rollingMetrics(series)
    expect(result).toHaveLength(1)
    expect(result[0].date).toBe('2026-01')
    expect(result[0].ret).toBeCloseTo(-20)
    expect(result[0].drawdown).toBeCloseTo(.2)
    expect(rollingMetrics(series.slice(1))).toEqual([])
    expect(rollingMetrics(series.filter((_,i) => i !== 6),11)).toEqual([])
    expect(rollingMetrics(monthly(Array(13).fill(1)))[0].sharpe).toBeNull()
  })
  it('uses the same monthly annualization in the summary as in a full rolling window', () => {
    const curve = monthly(Array.from({ length:13 },(_,i) => 1 + Math.cos(i) / 10))
    const report = { ...response(), start:curve[0].date, strategy:series(curve) }
    expect(computeSummary(report).sharpe).toBeCloseTo(rollingMetrics(curve)[0].sharpe!)
    expect(computeSummary(report).annualRet).toBeCloseTo((Math.pow(curve[12].v / curve[0].v,365.25/365)-1)*100)
  })
})

describe('recurring contributions', () => {
  it('contributes once per observed month and never reports contributions as gains', () => {
    const curve = [...monthly([1,1]),{ date:'2025-02-21',v:1 }]
    const history = dcaTimeline(curve,1000)
    expect(history.map(p => p.invested)).toEqual([1000,2000,2000])
    expect(history.map(p => p.rate)).toEqual([0,0,0])
    expect(simulateDCA(curve,1000)).toMatchObject({ invested:2000, value:2000, periods:2, profit:0, rate:0 })
  })
  it('uses the unit price at each purchase and does not normalize by the first deposit', () => {
    expect(simulateDCA(monthly([1,2]),500)).toMatchObject({ invested:1000, value:1500, profit:500, rate:50 })
    expect(simulateDCA([],100)).toBeNull()
    expect(simulateDCA(monthly([1,0]),500)).toBeNull()
    expect(simulateDCA(monthly([1]),0)).toBeNull()
  })
})
