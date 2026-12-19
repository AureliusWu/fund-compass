// V4-3 组合诊断报告。相关性矩阵、压力测试、风格箱、再平衡路线图。
// 依赖持仓基金的净值序列（从缓存 FundDetail.nav_history 取）。

import { getFundDetail, type NavPoint } from '@/api/client'
import type { AssetClass, ClassAllocation } from './assetclass'

// ── 相关性矩阵 ─────────────────────────────────────────
export interface CorrItem { a: string; b: string; aName: string; bName: string; corr: number | null; samples: number }
export interface CorrMatrix { funds: { code: string; name: string }[]; matrix: (number | null)[][]; pairs: CorrItem[] }

export interface AlignedNavHistories {
  dates: string[]
  values: Record<string, number[]>
}

function usableNavPoints(points: NavPoint[]): Map<string, number> {
  const values = new Map<string, number>()
  for (const point of points) {
    if (!point.date || !Number.isFinite(point.nav) || point.nav <= 0) continue
    values.set(point.date, point.nav)
  }
  return values
}

/** Align multiple NAV histories to their shared dates; never forward-fill missing observations. */
export function alignNavHistories(
  histories: { code: string; points: NavPoint[] }[],
  limit = 250,
): AlignedNavHistories {
  if (!histories.length || !Number.isSafeInteger(limit) || limit <= 0) return { dates: [], values: {} }
  const maps = histories.map((history) => ({ code: history.code, values: usableNavPoints(history.points) }))
  const dates = [...maps[0].values.keys()]
    .filter((date) => maps.every((history) => history.values.has(date)))
    .sort((a, b) => a.localeCompare(b))
    .slice(-limit)
  return {
    dates,
    values: Object.fromEntries(maps.map((history) => [
      history.code,
      dates.map((date) => history.values.get(date) as number),
    ])),
  }
}

/** 计算两只基金同期日收益率序列的皮尔逊相关系数 */
function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length)
  if (n < 10) return null
  const x = xs.slice(-n), y = ys.slice(-n)
  const mx = x.reduce((a, b) => a + b, 0) / n
  const my = y.reduce((a, b) => a + b, 0) / n
  let cov = 0, vx = 0, vy = 0
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my
    cov += dx * dy; vx += dx * dx; vy += dy * dy
  }
  if (vx === 0 || vy === 0) return null
  return cov / Math.sqrt(vx * vy)
}

function dailyReturns(values: number[]): number[] {
  const out: number[] = []
  for (let index = 1; index < values.length; index++) {
    const previous = values[index - 1]
    const current = values[index]
    if (!(previous > 0) || !Number.isFinite(current)) continue
    out.push(current / previous - 1)
  }
  return out
}

export function uniqueFundsByCode<T extends { code: string }>(holdings: T[]): T[] {
  return [...new Map(holdings.map((holding) => [holding.code, holding])).values()]
}

/** 从缓存或后端获取持有基金的净值 */
async function fetchNavMap(holdings: { code: string }[]): Promise<Map<string, NavPoint[]>> {
  const map = new Map<string, NavPoint[]>()
  const tasks = uniqueFundsByCode(holdings).map(async (h) => {
    try {
      const d = await getFundDetail(h.code)
      if (d?.nav_history?.length) {
        map.set(h.code, d.nav_history)
      }
    } catch { /* skip */ }
  })
  await Promise.all(tasks)
  return map
}

export function correlationFromNavHistories(
  holdings: { code: string; name: string }[],
  navMap: Map<string, NavPoint[]>,
): CorrMatrix | null {
  const funds = uniqueFundsByCode(holdings)
  if (funds.length < 2) return null

  // Every pair uses the same globally aligned window so 3+ fund comparisons are comparable.
  const aligned = alignNavHistories(funds.map((fund) => ({
    code: fund.code,
    points: navMap.get(fund.code) || [],
  })))
  const returns = Object.fromEntries(funds.map((fund) => [
    fund.code,
    dailyReturns(aligned.values[fund.code] || []),
  ])) as Record<string, number[]>
  const samples = Math.max(0, aligned.dates.length - 1)

  const matrix: (number | null)[][] = funds.map(() => Array<number | null>(funds.length).fill(null))
  const pairs: CorrItem[] = []
  for (let i = 0; i < funds.length; i++) {
    matrix[i][i] = 1
    for (let j = i + 1; j < funds.length; j++) {
      const corr = pearson(returns[funds[i].code], returns[funds[j].code])
      matrix[i][j] = corr
      matrix[j][i] = corr
      pairs.push({
        a: funds[i].code,
        b: funds[j].code,
        aName: funds[i].name,
        bName: funds[j].name,
        corr,
        samples,
      })
    }
  }
  return { funds, matrix, pairs }
}

export async function computeCorrelation(
  holdings: { code: string; name: string }[],
  providedNavMap?: Map<string, NavPoint[]>,
): Promise<CorrMatrix | null> {
  const funds = uniqueFundsByCode(holdings)
  if (funds.length < 2) return null

  const navMap = providedNavMap ?? await fetchNavMap(funds)
  return correlationFromNavHistories(funds, navMap)
}

// ── 压力测试 ───────────────────────────────────────────
export interface StressScenario { name: string; desc: string; equityDrop: number; bondReturn: number; goldReturn: number; overseas: number }
export interface StressResult { name: string; desc: string; pnl: number; pnlPct: number; detail: string }

// A 股历史上几次著名回撤场景（简化模型
const SCENARIOS: StressScenario[] = [
  { name: '2015 股灾', desc: '沪深300 -35%，债市 +3%', equityDrop: -35, bondReturn: 3, goldReturn: 0, overseas: -15 },
  { name: '2018 熊市', desc: '沪深300 -25%，债市 +8%', equityDrop: -25, bondReturn: 8, goldReturn: 5, overseas: -10 },
  { name: '2020 新冠', desc: '沪深300 -15%（V型恢复），债市 +2%', equityDrop: -15, bondReturn: 2, goldReturn: 8, overseas: -20 },
  { name: '2022 调整', desc: '沪深300 -21%，债市 +1%', equityDrop: -21, bondReturn: 1, goldReturn: -2, overseas: -18 },
  { name: '温和下跌', desc: '权益 -10%，海外 -5%，固收不变', equityDrop: -10, bondReturn: 0, goldReturn: 2, overseas: -5 },
  { name: '极端风险', desc: '权益 -50%，海外 -40%，仅债市 +2%', equityDrop: -50, bondReturn: 2, goldReturn: -10, overseas: -40 },
]

/** 基于大类资产配置做压力测试 */
export function stressTest(
  allocations: { equityPct: number; bondPct: number; cashPct: number; overseasPct: number; totalValue: number },
): StressResult[] {
  const { equityPct, bondPct, cashPct, overseasPct, totalValue } = allocations
  return SCENARIOS.map((sc) => {
    const pnl = totalValue * (
      (equityPct / 100) * (sc.equityDrop / 100) +
      (bondPct / 100) * (sc.bondReturn / 100) +
      (cashPct / 100) * 0 +  // 现金不变
      (overseasPct / 100) * (sc.overseas / 100)
    )
    const pnlPct = totalValue > 0 ? (pnl / totalValue) * 100 : 0
    const detail = `权益${equityPct.toFixed(0)}%×${sc.equityDrop}% + 固收${bondPct.toFixed(0)}%×${sc.bondReturn >= 0 ? '+' : ''}${sc.bondReturn}% + 海外${overseasPct.toFixed(0)}%×${sc.overseas}%`
    return { name: sc.name, desc: sc.desc, pnl, pnlPct, detail }
  })
}

// The scenario model does not assign a return to mixed holdings or to
// generic commodities. A gold assumption cannot represent every commodity.
export function allocationStress(classes: ClassAllocation[]) {
  const supported: AssetClass[] = ['权益', '固收', '海外', '现金']
  const values = new Map<AssetClass, number>()
  let total = 0
  for (const row of classes) {
    total += row.value
    if (row.value < 0 || !Number.isFinite(total)) return { results:[], note:'资产市值无效，暂不计算压力测试。' }
    if (row.value > 0) values.set(row.cls, (values.get(row.cls) ?? 0) + row.value)
  }
  if (!total) return { results:[], note:'没有可用于压力测试的正市值。' }
  const covered = supported.reduce((sum, cls) => sum + (values.get(cls) ?? 0), 0)
  const missing = [...values.keys()].filter(cls => !supported.includes(cls))
  if (!covered) return { results:[], note:'场景未覆盖' + missing.join('、') + '类资产，无法估算组合损益。' }
  const pct = (cls: AssetClass) => ((values.get(cls) ?? 0) / covered) * 100
  const results = stressTest({
    equityPct:pct('权益'), bondPct:pct('固收'), overseasPct:pct('海外'), cashPct:pct('现金'), totalValue:covered,
  })
  const share = (covered / total) * 100
  const shareText = share < 0.1 ? '不足 0.1%' : share > 99.9 ? '超过 99.9%' : '约 ' + share.toFixed(1) + '%'
  const note = missing.length
    ? '场景覆盖' + shareText + ' 的市值，未覆盖' + missing.join('、') + '类资产。以下金额和比例只针对已覆盖部分。'
    : ''
  return { results, note }
}

// ── 风格箱 ─────────────────────────────────────────────
export type Style = '大盘价值' | '大盘平衡' | '大盘成长' | '中盘价值' | '中盘平衡' | '中盘成长' | '小盘价值' | '小盘平衡' | '小盘成长' | '未知'
export interface StyleBoxItem { code: string; name: string; style: Style; value: number; pct: number }

/** 根据基金类型 + 规模粗糙映射风格箱。
 *  真实风格箱需要持仓数据或 Morningstar 分类，这里用类型近似：
 *  指数型/ETF → 大盘平衡（沪深300）或 中盘平衡（中证500）
 *  股票型 → 大盘成长
 *  混合偏股 → 大盘平衡
 *  混合偏债 → 中盘平衡
 *  债券型 → 不适用
 */
export function classifyStyle(fundType: string | null, scale: number | null): Style {
  if (!fundType) return '未知'
  const t = fundType.replace(/\s/g, '')
  if (t.includes('沪深300') || t.includes('上证50') || t.includes('中证100')) return '大盘平衡'
  if (t.includes('中证500') || t.includes('中证800')) return '中盘平衡'
  if (t.includes('中证1000') || t.includes('创业板') || t.includes('科创')) return '小盘成长'
  if (t.includes('股票型') || t.includes('偏股')) return '大盘成长'
  if (t.includes('指数型')) return scale && scale > 50 ? '大盘平衡' : '中盘平衡'
  if (t.includes('混合型') && t.includes('偏债')) return '中盘平衡'
  if (t.includes('混合型')) return '大盘平衡'
  if (t.includes('QDII') && t.includes('纳斯达克')) return '大盘成长'
  if (t.includes('QDII')) return '大盘平衡'
  if (t.includes('债券型')) return '中盘平衡'
  return '大盘平衡'
}

export function computeStyleBox(holdings: { code: string; name: string; type: string | null; value: number; scale?: number | null }[]): StyleBoxItem[] {
  const total = holdings.reduce((s, h) => s + h.value, 0)
  if (!total) return []
  const funds = new Map<string, typeof holdings[number]>()
  for (const holding of holdings) {
    const item = funds.get(holding.code)
    if (item) item.value += holding.value
    else funds.set(holding.code, { ...holding })
  }
  return [...funds.values()].map((h) => ({
    code: h.code, name: h.name,
    style: classifyStyle(h.type, h.scale ?? null),
    value: h.value,
    pct: (h.value / total) * 100,
  }))
}

// ── 再平衡路线图 ───────────────────────────────────────
export interface RebalanceAction { cls: string; current: number; target: number; delta: number; action: string; detail: string }

export function rebalancePlan(
  current: { cls: string; pct: number; value: number }[],
  target: Record<string, number>,  // {权益: 60, ...}
  totalValue: number,
): RebalanceAction[] {
  const out: RebalanceAction[] = []
  if (!Number.isFinite(totalValue) || totalValue <= 0) return out
  // Include zero-weight classes too. Omitting them only showed the
  // excesses and made a full allocation appear to have an unbalanced gap.
  const listed = new Map(current.map(row => [row.cls, row]))
  for (const cls of new Set([...Object.keys(target), ...listed.keys()])) {
    const c = listed.get(cls) ?? { cls, pct:0, value:0 }
    const t = target[c.cls] ?? 0
    const delta = t - c.pct
    const deltaAmt = (delta / 100) * totalValue
    let action: string, detail: string
    if (Math.abs(delta) < 3) {
      action = '接近'
      detail = `偏差 ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} 个百分点（容差范围内）`
    } else if (delta > 0) {
      action = '偏低'
      detail = `低于参考值约 ${Math.abs(deltaAmt).toLocaleString('zh-CN', { maximumFractionDigits: 0 })} 元（+${delta.toFixed(1)} 个百分点）`
    } else {
      action = '偏高'
      detail = `高于参考值约 ${Math.abs(deltaAmt).toLocaleString('zh-CN', { maximumFractionDigits: 0 })} 元（${delta.toFixed(1)} 个百分点）`
    }
    out.push({ cls: c.cls, current: c.pct, target: t, delta, action, detail })
  }
  return out
}
