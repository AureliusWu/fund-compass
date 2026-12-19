import { defineStore } from 'pinia'
import {
  getFundDetail, getScore, getSignal, getBacktest, getAnalyze,
  type AnalyzeResp, type DecisionContextParams,
} from '@/api/client'
import { publicResource } from '@/utils/cache'

const ttl = 30 * 60 * 1000
function matches(value: { code: string }, code: string) {
  return /^\d{6}$/.test(code) && value?.code === code
}
function validAnalysis(value: AnalyzeResp, code: string) {
  return matches(value, code) && [value.detail, value.score, value.signal, value.backtest, value.decision]
    .every(section => matches(section, code))
}

export const useFundsStore = defineStore('funds', () => {
  const parts = {
    detail: publicResource({ prefix:'detail_', ttl, load:getFundDetail, matches }),
    score: publicResource({ prefix:'score_', ttl, load:getScore, matches }),
    signal: publicResource({ prefix:'signal_', ttl, load:getSignal, matches }),
    backtest: publicResource({ prefix:'bt_', ttl, load:getBacktest, matches }),
  }
  // An analysis is one immutable observation. Keep all five components
  // together so an older decision can never be paired with a new NAV.
  const snapshots = publicResource<AnalyzeResp>({
    prefix: 'analysis_', ttl, load: code => getAnalyze(code), matches: validAnalysis,
    onPublish(code) {
      for (const part of Object.values(parts)) part.invalidate(code)
    },
  })

  async function part<K extends keyof typeof parts>(key: K, code: string): Promise<AnalyzeResp[K]> {
    const pending = snapshots.inFlight(code)
    if (pending) {
      try { await pending }
      catch { /* the public partial endpoint can still be available */ }
    }
    const complete = snapshots.peek(code)
    // /analyze normally omits the cost stress scenario. Only the dedicated
    // backtest view needs it. Never graft a newer result onto an old decision.
    const needsStress = key === 'backtest' && complete?.backtest.available && !complete.backtest.stress
    if (complete && !needsStress) return complete[key]
    return parts[key].get(code) as Promise<AnalyzeResp[K]>
  }

  async function analyze(code: string, context?: DecisionContextParams) {
    // A legacy caller may still supply position fields. Never forward those
    // fields, use them as keys, or cache this call alongside public reads.
    if (context?.held != null || context?.target_weight != null || context?.current_weight != null) {
      const value = await getAnalyze(code)
      if (!validAnalysis(value, code)) throw new Error('返回的基金与请求不一致')
      return value
    }
    return snapshots.get(code, context?.force === true)
  }
  return {
    detail: (code: string) => part('detail', code),
    score: (code: string) => part('score', code),
    signal: (code: string) => part('signal', code),
    backtest: (code: string) => part('backtest', code),
    analyze,
  }
})
