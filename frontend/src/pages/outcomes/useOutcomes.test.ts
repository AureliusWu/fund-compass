import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { ownerSession, ownerSessionGeneration } from '@/stores/ownerSession'
import { getPortfolioOutcomes, getStrategyOutcomes, type PortfolioOutcomesResp, type StrategyOutcomesResp } from '@/api/client'
import { exportDecisionOutcomesCSV } from '@/utils/export'
import { useOutcomes } from './useOutcomes'

vi.mock('@/api/client', () => ({ getPortfolioOutcomes:vi.fn(), getStrategyOutcomes:vi.fn() }))
vi.mock('@/utils/export', () => ({ exportDecisionOutcomesCSV:vi.fn(), exportOverseasAccuracyCSV:vi.fn() }))
vi.mock('@/stores/ownerSession', async () => {
  const { ref } = await import('vue')
  const ownerSession = ref<unknown>(null)
  return { ownerSession, ownerSessionGeneration:ref(0), hasOwnerSession:() => !!ownerSession.value }
})

const portfolio: PortfolioOutcomesResp = { total:0, mature:0, pending:0, items:[] }
const outcomes: StrategyOutcomesResp = {
  total:0, mature:0, pending:0, items:[], summary:[],
  breakdowns:{ action:[], confidence:[], type:[], strategy_version:[] },
}
let scope: EffectScope
function changeSession(active: boolean) {
  Object.assign(ownerSession, { value:active ? { synthetic:true } : null })
  Object.assign(ownerSessionGeneration, { value:ownerSessionGeneration.value + 1 })
}
function open(active = true) {
  changeSession(active)
  return scope.run(useOutcomes)!
}

beforeEach(() => {
  scope = effectScope()
  vi.mocked(getPortfolioOutcomes).mockResolvedValue(portfolio)
  vi.mocked(getStrategyOutcomes).mockResolvedValue(outcomes)
})
afterEach(() => { scope.stop(); vi.resetAllMocks() })

describe('outcome panels', () => {
  it('does not request any private results before login', () => {
    const view = open(false)
    expect(view.error.value).toContain('登录')
    expect(getPortfolioOutcomes).not.toHaveBeenCalled()
    expect(getStrategyOutcomes).not.toHaveBeenCalled()
  })
  it('publishes strategy results without awaiting the optional portfolio read', async () => {
    let finish!: (value:PortfolioOutcomesResp) => void
    vi.mocked(getPortfolioOutcomes).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const view = open()
    await vi.waitFor(() => expect(view.loading.value).toBe(false))
    expect(view.data.value).toBe(outcomes)
    expect(view.portfolioLoading.value).toBe(true)
    view.exportOpen.value = true
    changeSession(false)
    expect(view.data.value).toBeNull()
    expect(view.exportOpen.value).toBe(false)
    finish(portfolio)
    await Promise.resolve()
    expect(view.portfolio.value).toBeNull()
    view.onExport({key:'decisions'})
    expect(exportDecisionOutcomesCSV).not.toHaveBeenCalled()
  })
  it('retries only the missing panel', async () => {
    vi.mocked(getPortfolioOutcomes).mockRejectedValueOnce(new Error('offline'))
    const view = open()
    await vi.waitFor(() => expect(view.portfolioError.value).toBe(true))
    await view.retryPortfolio()
    expect(getStrategyOutcomes).toHaveBeenCalledOnce()
    expect(view.portfolio.value).toBe(portfolio)
    expect(view.portfolioError.value).toBe(false)
  })
  it('ignores an old strategy response after a session change', async () => {
    let finish!: (value:StrategyOutcomesResp) => void
    vi.mocked(getStrategyOutcomes).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const view = open()
    changeSession(false)
    changeSession(true)
    await vi.waitFor(() => expect(view.data.value).toBe(outcomes))
    finish({ ...outcomes, total:42 })
    await Promise.resolve()
    expect(view.data.value?.total).toBe(0)
    scope.stop()
    expect(view.data.value).toBeNull()
  })
})
