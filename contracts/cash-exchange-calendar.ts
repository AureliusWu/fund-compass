import calendars from './cash-exchange-calendars.json'

/** Local civil dates for regular cash-equity sessions only. No intraday/live status. */
export type CashMarket = keyof typeof calendars
type Schedule = { kind: 'open' | 'early_close'; closeMinute: number } | { kind: 'closed' | 'unknown' }

const schedules = new Map(Object.entries(calendars).map(([market, data]) => [
  market, {
    years: new Set(data.years),
    holidays: new Set(data.holidays),
    earlyCloses: new Map<string, number>(Object.entries(data.early_closes as Record<string, number>)),
    closeMinute: data.regular_close_minute,
  },
] as const))

function civilDayMs(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN
  const ms = Date.parse(date + 'T00:00:00Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? ms : NaN
}

export function cashSession(market: CashMarket, localDate: string): Schedule {
  const s = schedules.get(market)
  const ms = civilDayMs(localDate)
  if (!s || !Number.isFinite(ms) || !s.years.has(Number(localDate.slice(0, 4)))) return { kind: 'unknown' }
  const day = new Date(ms).getUTCDay()
  if (day === 0 || day === 6 || s.holidays.has(localDate)) return { kind: 'closed' }
  const early = s.earlyCloses.get(localDate)
  return early == null ? { kind: 'open', closeMinute: s.closeMinute } : { kind: 'early_close', closeMinute: early }
}

/** Count sessions in (start, end]; UTC stepping is civil-date arithmetic, not a timezone conversion. */
export function sessionsBetween(market: CashMarket, start: string, end: string): number | null {
  if (start > end || cashSession(market, start).kind === 'unknown' || cashSession(market, end).kind === 'unknown') return null
  let count = 0
  const last = civilDayMs(end)
  for (let ms = civilDayMs(start) + 86400000; ms <= last; ms += 86400000) {
    const { kind } = cashSession(market, new Date(ms).toISOString().slice(0, 10))
    if (kind === 'unknown') return null
    if (kind !== 'closed') count++
  }
  return count
}
