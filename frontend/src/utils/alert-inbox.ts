export type AlertKind = 'signal_change' | 'nav_spike' | 'drawdown' | 'rebalance'
export interface Alert {
  id: string
  kind: AlertKind
  title: string
  body: string
  code?: string
  name?: string
  level: 'info' | 'warn' | 'danger'
  time: string       // ISO
  read: boolean
  dismissed: boolean
  fingerprint?: string
}

const LS = 'sinan_alerts_v1'
const MAX_ALERTS = 100
const DEDUPE_WINDOW_MS = 36 * 60 * 60 * 1000

function alertKey(alert: Pick<Alert, 'kind' | 'code' | 'body' | 'fingerprint'>): string {
  return alert.fingerprint || `${alert.kind}|${alert.code || ''}|${alert.body}`
}

function dedupeAlerts(alerts: Alert[]): Alert[] {
  const latest = new Map<string, number>()
  return [...alerts].reverse().filter((alert) => {
    const key = alertKey(alert)
    const time = new Date(alert.time).getTime()
    const newer = latest.get(key)
    if (newer != null && Number.isFinite(time) && newer - time < DEDUPE_WINDOW_MS) return false
    latest.set(key, Number.isFinite(time) ? time : Date.now())
    return true
  }).reverse()
}

// ── 存储 ──────────────────────────────────────────────
export function loadAlerts(): Alert[] {
  try {
    const raw = localStorage.getItem(LS)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    const readable = arr.filter(row => row && typeof row.id === 'string'
      && typeof row.title === 'string' && typeof row.body === 'string'
      && typeof row.time === 'string' && Number.isFinite(Date.parse(row.time)))
    const deduped = dedupeAlerts(readable)
    // Do not rewrite a partially unreadable inbox during page startup.
    if (readable.length === arr.length && deduped.length !== arr.length) saveAlerts(deduped)
    return deduped
  } catch { return [] }
}

function saveAlerts(alerts: Alert[]): void {
  const trimmed = alerts.slice(-MAX_ALERTS)
  try { localStorage.setItem(LS, JSON.stringify(trimmed)) } catch { /* quota */ }
}

export function pushAlert(a: Omit<Alert, 'id' | 'time' | 'read' | 'dismissed'>): Alert | null {
  const alerts = loadAlerts()
  const id = `${a.kind}_${a.code || ''}_${Date.now()}`
  const full: Alert = { ...a, id, time: new Date().toISOString(), read: false, dismissed: false }

  const duplicate = alerts.some((existing) =>
    alertKey(existing) === alertKey(full)
    && Date.now() - new Date(existing.time).getTime() < DEDUPE_WINDOW_MS,
  )
  if (duplicate) return null

  alerts.push(full)
  saveAlerts(alerts)
  return full
}

/** 获取未读提醒数 */
export function unreadCount(): number {
  return loadAlerts().filter((a) => !a.read && !a.dismissed).length
}

/** 标记已读 */
export function markRead(id: string): void {
  const alerts = loadAlerts()
  const a = alerts.find((x) => x.id === id)
  if (a) { a.read = true; saveAlerts(alerts) }
}

/** 标记全部已读 */
export function markAllRead(): void {
  const alerts = loadAlerts()
  alerts.forEach((a) => { a.read = true })
  saveAlerts(alerts)
}

/** 关闭提醒 */
export function dismissAlert(id: string): void {
  const alerts = loadAlerts()
  const a = alerts.find((x) => x.id === id)
  if (a) { a.dismissed = true; saveAlerts(alerts) }
}
