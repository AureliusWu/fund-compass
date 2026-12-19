import { validIsoDate } from './snapshot-age'
import type { Alert } from './alert-inbox'
import type { EstimateDataFreshness } from './estimate'
import type { SourceStatus } from './resilience'

export function combineTemperature(market: number | null | undefined, watch: number | null | undefined): number | null {
  if (market == null) return watch ?? null
  if (watch == null) return market
  return Math.round(market * 0.6 + watch * 0.4)
}

export function visibleUnreadAlerts(alerts: Alert[]): Alert[] {
  return alerts
    .filter((alert) => !alert.dismissed && !alert.read)
    .sort((a, b) => b.time.localeCompare(a.time))
    .slice(0, 8)
}

export type Freshness = EstimateDataFreshness
const MAX_FUTURE_SOURCE_SKEW_MS = 5 * 60 * 1000

function parseTime(value: string | null | undefined): number | null {
  const text = String(value || '').trim()
  if (!validIsoDate(text.slice(0, 10))) return null
  let normalized = text.replace(' ', 'T')
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) normalized += 'T15:00:00+08:00'
  else if (/^\d{4}-\d{2}-\d{2}T\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalized)) normalized += '+08:00'
  const parsed = Date.parse(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function beijingDateKey(timestamp: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(timestamp))
  const part = (type: string) => parts.find((item) => item.type === type)?.value || ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function tradingDaysBetween(start: string, end: string): number {
  const cursor = new Date(`${start}T12:00:00Z`)
  const finish = new Date(`${end}T12:00:00Z`)
  if (!Number.isFinite(cursor.getTime()) || !Number.isFinite(finish.getTime())) return 4
  let tradingDays = 0
  while (cursor < finish && tradingDays <= 3) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const day = cursor.getUTCDay()
    if (day !== 0 && day !== 6) tradingDays++
  }
  return tradingDays
}

export function freshnessFromTime(
  value: string | null | undefined,
  now = Date.now(),
  staleAfterMs = 90 * 60 * 1000,
  expireAfterMs = 24 * 60 * 60 * 1000,
): Freshness {
  const timestamp = parseTime(value)
  if (timestamp == null || !Number.isFinite(now) || timestamp > now + MAX_FUTURE_SOURCE_SKEW_MS) return 'expired'
  const age = Math.max(0, now - timestamp)
  if (age > expireAfterMs) return 'expired'
  if (age > staleAfterMs) return 'stale'
  return 'fresh'
}

export function marketDataFreshness(value: string | null | undefined, now = Date.now()): Freshness {
  if (!Number.isFinite(now)) return 'expired'
  const text = String(value || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const sourceTimestamp = Date.parse(`${text}T00:00:00+08:00`)
    if (!Number.isFinite(sourceTimestamp) || beijingDateKey(sourceTimestamp) !== text) return 'expired'
    const today = beijingDateKey(now)
    if (text > today) return 'expired'
    const tradingDays = tradingDaysBetween(text, today)
    if (tradingDays === 0) return 'fresh'
    if (tradingDays <= 2) return 'stale'
    return 'expired'
  }
  const timestamp = parseTime(value)
  if (timestamp == null) return 'expired'
  if (timestamp > now + MAX_FUTURE_SOURCE_SKEW_MS) return 'expired'
  const tradingDays = tradingDaysBetween(beijingDateKey(timestamp), beijingDateKey(now))
  if (tradingDays === 0) return 'fresh'
  if (tradingDays <= 2) return 'stale'
  return 'expired'
}

export function sourceFreshness(source: SourceStatus, now = Date.now()): Freshness {
  if (!source.ok || !Number.isFinite(new Date(source.lastCheck).getTime())) return 'expired'
  return freshnessFromTime(
    source.lastCheck ? new Date(source.lastCheck).toISOString() : null,
    now,
    15 * 60 * 1000,
    24 * 60 * 60 * 1000,
  )
}
