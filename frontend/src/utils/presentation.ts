import type { DecisionResp } from '@/api/client'
import { estimateDataFreshness, type Estimate } from './estimate'
import type { Freshness } from './source-status'
export * from './source-status'

import { primary } from '../shell/navigation'

export const MAIN_NAV_ITEMS = primary.map(({ to, short, icon }) => ({ to, label: short, icon }))

export const WATCH_SECTIONS = ['今日决策摘要', '盘中估值'] as const

export function estimateFreshness(estimate: Estimate | null | undefined, now = Date.now()): Freshness {
  return estimateDataFreshness(estimate, now)
}

export function estimateChangeForDisplay(estimate: Estimate | null | undefined, now = Date.now()): number | null {
  return estimateFreshness(estimate, now) === 'expired' ? null : estimate?.estChange ?? null
}

export function estimateTrustText(estimate: Estimate | null | undefined): string {
  if (!estimate) return '暂无可信度信息'
  const parts: string[] = []
  if (estimate.baseNavDate || estimate.navDate) parts.push(`净值基准 ${estimate.baseNavDate || estimate.navDate}`)
  if (estimate.kind === 'holdings_model') {
    if (estimate.modelReportDate) parts.push(`重仓披露 ${estimate.modelReportDate}`)
    const coverage = estimate.modelCoverage ?? estimate.modelWeight
    if (coverage != null) parts.push(`覆盖 ${coverage.toFixed(1)}%`)
    if (estimate.modelQuoteCount != null) parts.push(`${estimate.modelQuoteCount} 只行情`)
    const oldest = estimate.modelOldestQuoteTime
    const newest = estimate.modelNewestQuoteTime
    if (oldest || newest) parts.push(`行情 ${oldest || '未知'} → ${newest || '未知'}`)
    if (estimate.modelRejectedCount) parts.push(`剔除 ${estimate.modelRejectedCount} 只`)
    parts.push('非官方模型估算')
  }
  if (estimate.kind === 'overseas_model') {
    if (estimate.modelWeight != null) parts.push(`覆盖 ${estimate.modelWeight.toFixed(0)}%`)
    parts.push(estimate.confidence || '样本积累中')
    if (estimate.accuracySamples != null) parts.push(`${estimate.accuracySamples} 样本`)
    if (estimate.errorBand != null) parts.push(`P80 ±${estimate.errorBand.toFixed(2)}%`)
  }
  return parts.join(' · ') || estimate.sourceNote
}

export interface DecisionGroup {
  action: string
  names: string[]
  confidence: DecisionResp['confidence']
  reason: string
}

export function groupDecisions(
  items: Array<{ code: string; name: string }>,
  decisions: Record<string, DecisionResp>,
): DecisionGroup[] {
  const groups = new Map<string, DecisionGroup>()
  for (const item of items) {
    const decision = decisions[item.code]
    if (!decision) continue
    const existing = groups.get(decision.action)
    if (existing) {
      existing.names.push(item.name)
      continue
    }
    groups.set(decision.action, {
      action: decision.action,
      names: [item.name],
      confidence: decision.confidence,
      reason: decision.reasons[0] || decision.summary || '等待更多数据',
    })
  }
  return [...groups.values()]
}
