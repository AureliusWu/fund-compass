// Public reads only. Rehydrating an entry must not restart its age.
const PREFIX = 'fc_cache_v2_'
interface Entry<T> { t: number; v: T }

function fresh(t: number, ttl: number) {
  const age = Date.now() - t
  return Number.isFinite(t) && t > 0 && age >= 0 && age < ttl
}
function read<T>(key: string, ttl: number): Entry<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const entry = JSON.parse(raw)
    return entry && fresh(entry.t, ttl) && entry.v != null ? entry : null
  } catch { return null }
}
function write<T>(key: string, entry: Entry<T> | null) {
  try {
    if (entry) localStorage.setItem(PREFIX + key, JSON.stringify(entry))
    else localStorage.removeItem(PREFIX + key)
  } catch {
    // If the replacement did not fit, never resurrect the older snapshot.
    try { localStorage.removeItem(PREFIX + key) } catch { /* storage unavailable */ }
  }
}

export function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  return read<T>(key, maxAgeMs)?.v ?? null
}
export function cacheSet<T>(key: string, value: T): void {
  write(key, { t: Date.now(), v: value })
}

// Scope memory and requests to one Pinia instance. Callers can supersede
// an ordinary read with an explicit refresh without racing the disk write.
export function publicResource<T>(options: {
  prefix: string
  ttl: number
  limit?: number
  load: (code: string) => Promise<T>
  matches: (value: T, code: string) => boolean
  onPublish?: (code: string) => void
}) {
  const memory = new Map<string, Entry<T>>()
  const pending = new Map<string, { force: boolean; result: Promise<T> }>()
  const limit = options.limit ?? 40
  const remember = (code: string, entry: Entry<T>) => {
    memory.delete(code)
    memory.set(code, entry)
    if (memory.size > limit) memory.delete(memory.keys().next().value!)
  }
  function peek(code: string) {
    const saved = memory.get(code)
    if (saved && !fresh(saved.t, options.ttl)) memory.delete(code)
    const entry = memory.get(code) ?? read<T>(options.prefix + code, options.ttl)
    if (!entry || !options.matches(entry.v, code)) return null
    remember(code, entry)
    return entry.v
  }
  function invalidate(code: string) {
    memory.delete(code)
    pending.delete(code)
    write(options.prefix + code, null)
  }
  function get(code: string, force = false): Promise<T> {
    const existing = pending.get(code)
    if (existing && (!force || existing.force)) return existing.result
    if (!force) {
      const hit = peek(code)
      if (hit) return Promise.resolve(hit)
    }
    const result = options.load(code).then(value => {
      if (!options.matches(value, code)) throw new Error('返回的基金与请求不一致')
      if (pending.get(code)?.result === result) {
        const entry = { t: Date.now(), v: value }
        remember(code, entry)
        options.onPublish?.(code)
        write(options.prefix + code, entry)
      }
      return value
    }).finally(() => {
      if (pending.get(code)?.result === result) pending.delete(code)
    })
    pending.set(code, { force, result })
    return result
  }
  return { get, peek, invalidate, inFlight: (code: string) => pending.get(code)?.result }
}
