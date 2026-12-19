import { afterEach, describe, expect, it, vi } from 'vitest'
import { directionalVolumeScore, fetchMarketTemp } from './market-temp'

const storage = new Map<string, string>()

afterEach(() => {
  storage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('market temperature failure semantics', () => {
  it('returns unavailable without caching a fabricated neutral observation', async () => {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))

    const result = await fetchMarketTemp()

    expect(result.status).toBe('unavailable')
    expect(storage.size).toBe(0)
  })

  it('labels an expired observation as stale when refresh fails', async () => {
    storage.set('sinan_market_temp_v1', JSON.stringify({
      score: 67,
      label: '偏热',
      color: '#C8963E',
      sources: [],
      updated: '2026-07-10T01:00:00.000Z',
      _ts: Date.now() - 5 * 3600 * 1000,
    }))
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))

    const result = await fetchMarketTemp()

    expect(result.status).toBe('stale')
    expect(result.score).toBe(67)
    expect(result.updated).toBe('2026-07-10T01:00:00.000Z')
  })
})

describe('directional volume temperature', () => {
  it('treats rising volume as hotter and falling volume as colder', () => {
    expect(directionalVolumeScore(1.5, 2)).toBeGreaterThan(50)
    expect(directionalVolumeScore(1.5, -2)).toBeLessThan(50)
  })

  it('keeps weak volume close to neutral', () => {
    expect(directionalVolumeScore(0.8, 2)).toBe(50)
  })
})


describe('market temperature clock and transport', () => {
  it('limits a stalled response body to the same deadline as the headers', async () => {
    vi.useFakeTimers()
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      signals.push(options.signal)
      return { ok:true, status:200, json:() => new Promise(() => {}) }
    }))
    const result = fetchMarketTemp()
    await vi.advanceTimersByTimeAsync(8_001)
    expect((await result).status).toBe('unavailable')
    expect(signals).toHaveLength(2)
    expect(signals.every(signal => signal.aborted)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('never treats future data or a malformed score as a current observation', async () => {
    const now = Date.now()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    for (const options of [{ _ts:now+3600000 }, { score:101 }, { score:'60' }, { updated:'invalid' }]) {
      const bad = { score:60, sources:[], _ts:now, updated:new Date(now).toISOString(), ...options }
      vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(bad) })
      expect((await fetchMarketTemp()).status).toBe('unavailable')
    }
  })
  it('honors an explicit refresh and marks a failed refresh as stale', async () => {
    const previous = { score:60, sources:[], _ts:Date.now(), updated:new Date().toISOString() }
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(previous) })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect((await fetchMarketTemp()).status).toBe('fresh')
    expect(fetch).not.toHaveBeenCalled()
    expect((await fetchMarketTemp(true)).status).toBe('stale')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
