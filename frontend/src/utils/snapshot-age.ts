export const SCREENER_MAX_AGE_DAYS = 10

export function validIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

function beijingCalendarDay(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day))
}

export function screenerFreshness(updated: string, now = new Date()): { ageDays: number; stale: boolean } {
  if (!validIsoDate(updated) || !Number.isFinite(now.getTime())) return { ageDays: 0, stale: true }
  const [year, month, day] = updated.split('-').map(Number)
  const ageDays = Math.floor((beijingCalendarDay(now) - Date.UTC(year, month - 1, day)) / 86_400_000)
  return { ageDays, stale: ageDays < 0 || ageDays > SCREENER_MAX_AGE_DAYS }
}
