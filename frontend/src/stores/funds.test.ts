import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { getAnalyze, getBacktest, getFundDetail, getScore, getSignal, type AnalyzeResp } from '@/api/client'
import { useFundsStore } from './funds'

vi.mock('@/api/client', () => ({
  getAnalyze: vi.fn(), getBacktest: vi.fn(), getFundDetail: vi.fn(), getScore: vi.fn(), getSignal: vi.fn(),
}))

const code = '123456'
const data = new Map<string,string>()
const start = Date.UTC(2026,6,1)
const ttl = 30 * 60_000
function snapshot(name = '第一版') {
  const fund = { code, name }
  return { ...fund, detail: { ...fund }, score: { ...fund }, signal: { ...fund },
    backtest: { ...fund }, decision: { ...fund } } as AnalyzeResp
}
function deferred<T>() {
  let resolve!: (value:T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function open() {
  setActivePinia(createPinia())
  return useFundsStore()
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  vi.stubGlobal('localStorage', {
    getItem: (key:string) => data.get(key) ?? null,
    setItem: (key:string, value:string) => data.set(key,value),
    removeItem: (key:string) => data.delete(key),
  })
  vi.mocked(getAnalyze).mockResolvedValue(snapshot())
  vi.mocked(getFundDetail).mockResolvedValue(snapshot().detail)
})
afterEach(() => {
  data.clear()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('public fund reads', () => {
  it('shares a request within a page and lets a failed request be retried', async () => {
    const store = open()
    vi.mocked(getFundDetail).mockRejectedValueOnce(new Error('offline'))
    const failures = await Promise.allSettled([store.detail(code),store.detail(code)])
    expect(failures.map(row => row.status)).toEqual(['rejected','rejected'])
    expect(getFundDetail).toHaveBeenCalledOnce()
    await Promise.all([store.detail(code),store.detail(code)])
    expect(getFundDetail).toHaveBeenCalledTimes(2)
  })
  it('shares aggregate and partial reads, including after a restart', async () => {
    const store = open()
    const [a, b, part] = await Promise.all([store.analyze(code),store.analyze(code),store.detail(code)])
    expect(a.decision).toEqual(b.decision)
    expect(part).toEqual(a.detail)
    const other = open()
    await Promise.all([other.score(code),other.backtest(code),other.signal(code),other.detail(code)])
    expect(getAnalyze).toHaveBeenCalledOnce()
    for (const call of [getScore,getSignal,getBacktest,getFundDetail]) expect(call).not.toHaveBeenCalled()
    expect(data.size).toBe(1)
  })
  it('loads cost stress only for the backtest view after a summary analysis', async () => {
    const store = open()
    const summary = snapshot()
    summary.backtest.available = true
    const stress = { high_cost_return:3, high_cost_outperform:0, return_drop:1, stable:true }
    vi.mocked(getAnalyze).mockResolvedValueOnce(summary)
    vi.mocked(getBacktest).mockResolvedValueOnce({ ...summary.backtest, stress })
    await store.analyze(code)
    expect(getBacktest).not.toHaveBeenCalled()
    expect((await store.backtest(code)).stress).toEqual(stress)
    expect((await open().backtest(code)).stress).toEqual(stress)
    expect(getBacktest).toHaveBeenCalledOnce()
    expect((await store.analyze(code)).backtest.stress).toBeUndefined()
  })
  it.each(['detail','analyze'] as const)('preserves original %s expiry across disk and memory hits', async method => {
    await open()[method](code)
    const store = open()
    const call = method === 'detail' ? getFundDetail : getAnalyze
    vi.setSystemTime(start + ttl - 1)
    await store[method](code)
    expect(call).toHaveBeenCalledOnce()
    vi.setSystemTime(start + ttl)
    await store[method](code)
    expect(call).toHaveBeenCalledTimes(2)
  })
  it('keeps one observation when an old response follows a manual refresh', async () => {
    const store = open()
    const slow = deferred<AnalyzeResp>()
    const newer = snapshot('刷新版')
    vi.mocked(getAnalyze).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(newer)
    const old = store.analyze(code)
    const refreshed = await Promise.all([store.analyze(code,{ force:true }),store.analyze(code,{ force:true })])
    expect(refreshed[0].decision).toEqual(newer.decision)
    slow.resolve(snapshot())
    await old
    expect((await store.analyze(code)).decision.name).toBe('刷新版')
    expect((await open().detail(code)).name).toBe('刷新版')
    expect(getAnalyze).toHaveBeenCalledTimes(2)
  })
  it('cannot repopulate a superseded partial cache with a late success', async () => {
    const store = open()
    const slow = deferred<AnalyzeResp['detail']>()
    vi.mocked(getFundDetail).mockReturnValueOnce(slow.promise)
    const old = store.detail(code)
    await store.analyze(code)
    slow.resolve(snapshot('过期版').detail)
    await old
    expect(data.size).toBe(1)
    expect((await open().detail(code)).name).toBe('第一版')
  })
  it('does not forward or store a contextual request', async () => {
    const store = open()
    await store.analyze(code, { held:false, current_weight:4 })
    await store.analyze(code, { target_weight:12 })
    expect(vi.mocked(getAnalyze).mock.calls).toEqual([[code],[code]])
    expect(data.size).toBe(0)
  })
  it('rejects a mismatched component before publishing any part of an analysis', async () => {
    const invalid = snapshot()
    invalid.decision.code = '999999'
    vi.mocked(getAnalyze).mockResolvedValueOnce(invalid)
    await expect(open().analyze(code)).rejects.toThrow('不一致')
    expect(data.size).toBe(0)
  })
  it.each([start+1, null, 'oops'])('invalidates a non-fresh timestamp %s', async t => {
    data.set('fc_cache_v2_detail_' + code,JSON.stringify({ t, v:snapshot('过期版').detail }))
    expect((await open().detail(code)).name).toBe('第一版')
    expect(getFundDetail).toHaveBeenCalledOnce()
  })
  it('retires an obsolete disk record even if the refreshed one does not fit', async () => {
    const store = open()
    await store.analyze(code)
    vi.spyOn(localStorage,'setItem').mockImplementation(() => { throw new Error('quota') })
    vi.mocked(getAnalyze).mockResolvedValueOnce(snapshot('新版本'))
    await store.analyze(code,{ force:true })
    expect(data.size).toBe(0)
    expect((await store.detail(code)).name).toBe('新版本')
  })
})
