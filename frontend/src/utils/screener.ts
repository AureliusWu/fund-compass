// Rank snapshots are read from the digest-checked v2 manifest, with a legacy 404 fallback.
import { ApiError, fetchWithDeadline, requestJson } from '@/api/request'
import { mapStaticCollection, shareStaticLoad } from './static-collection'

import { catOf, screenQuality, validScreenFund, validFunds, type ScreenFund } from './screen-rank'
import { validIsoDate, screenerFreshness } from './snapshot-age'

export * from './screen-rank'
export { SCREENER_MAX_AGE_DAYS, screenerFreshness } from './snapshot-age'

export interface ScreenerDataset {
  funds: ScreenFund[]
  updated: string
  ageDays: number
  stale: boolean
}

let cache: ScreenerDataset | null = null

interface StaticManifest {
  schema_version: 2
  updated: string
  total: number
  collection: string
  sha256: string
  chunks: string[]
  chunk_sha256: Record<string, string>
}

const SHA256_RE = /^[a-f0-9]{64}$/
const CHUNK_RE = /^part-(\d{3})-([a-f0-9]{12})\.json$/

async function sha256Text(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function validManifest(raw: unknown, collection: string): raw is StaticManifest {
  if (!raw || typeof raw !== 'object') return false
  const row = raw as Record<string, unknown>
  if (row.schema_version !== 2 || row.collection !== collection || !Number.isInteger(row.total) || Number(row.total) <= 0) return false
  if (!validIsoDate(row.updated)
    || typeof row.sha256 !== 'string' || !SHA256_RE.test(row.sha256)) return false
  if (!Array.isArray(row.chunks) || row.chunks.length === 0 || !row.chunk_sha256
    || typeof row.chunk_sha256 !== 'object' || Array.isArray(row.chunk_sha256)) return false
  const chunks = row.chunks as unknown[]
  const hashes = row.chunk_sha256 as Record<string, unknown>
  if (new Set(chunks).size !== chunks.length || Object.keys(hashes).length !== chunks.length) return false
  return chunks.every((file, index) => {
    if (typeof file !== 'string') return false
    const match = CHUNK_RE.exec(file)
    const digest = hashes[file]
    if (!match || typeof digest !== 'string') return false
    return match[1] === String(index).padStart(3, '0')
      && SHA256_RE.test(digest) && digest.startsWith(match[2])
  })
}

function validLegacy(raw: unknown): raw is { updated: string; funds: ScreenFund[] } {
  if (!raw || typeof raw !== 'object') return false
  const row = raw as Record<string, unknown>
  return row.schema_version === 2 && row.source === 'eastmoney_fund_ranking'
    && validIsoDate(row.updated)
    && typeof row.fetched_at === 'string' && /\+08:00$/.test(row.fetched_at)
    && Number.isFinite(Date.parse(row.fetched_at)) && validFunds(row.funds)
}

export const loadScreener = shareStaticLoad(fetchScreener)

async function fetchScreener(signal: AbortSignal): Promise<ScreenerDataset> {
  const ensureActive = () => {
    if (signal?.aborted) throw new ApiError('请求已取消', 'cancelled')
  }
  ensureActive()
  if (cache) {
    const age = screenerFreshness(cache.updated)
    if (age.ageDays !== cache.ageDays || age.stale !== cache.stale) cache = { ...cache, ...age }
    return cache
  }
  const base = `${import.meta.env.BASE_URL}data/screener`
  let manifest: unknown
  let manifestMissing = false
  try {
    manifest = await requestJson<unknown>(`${base}/manifest.json`, { cache: 'no-cache', signal })
  } catch (error) {
    // A missing manifest supports old static deployments. An outage or timeout
    // must not silently substitute another generation.
    if (!(error instanceof ApiError && error.kind === 'http' && error.status === 404)) throw error
    manifestMissing = true
  }
  if (!manifestMissing) {
    if (!validManifest(manifest, 'funds')) throw new Error('排行数据清单格式无效')
    const chunks = await mapStaticCollection(manifest.chunks, signal, async (file) => {
      try {
        return await fetchWithDeadline(`${base}/${file}`, { cache: 'force-cache', signal }, async (response) => {
          const text = await response.text()
          if (await sha256Text(text) !== manifest.chunk_sha256[file]) throw new ApiError('排行数据分片校验失败', 'network')
          const prefix = '{"funds":'
          if (!text.startsWith(prefix) || !text.endsWith('}')) throw new ApiError('排行数据分片格式无效', 'network')
          const arrayText = text.slice(prefix.length, -1)
          if (!arrayText.startsWith('[') || !arrayText.endsWith(']')) throw new ApiError('排行数据分片格式无效', 'network')
          let payload: unknown
          try { payload = JSON.parse(text) } catch { throw new ApiError('排行数据分片格式无效', 'network') }
          const rows = (payload as { funds?: unknown })?.funds
          if (!Array.isArray(rows) || !rows.every(validScreenFund)) throw new ApiError('排行数据分片格式无效', 'network')
          return { rows, arrayText }
        })
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'http') throw new Error('排行数据分片加载失败')
        throw error
      }
    })
    const funds = chunks.flatMap((chunk) => chunk.rows)
    // Each chunk has already checked every field. Only cross-chunk
    // invariants remain, including duplicate codes at chunk boundaries.
    if (funds.length !== manifest.total || new Set(funds.map(f => f.c)).size !== manifest.total) throw new Error('排行数据分片不完整')
    const datasetText = `[${chunks.map((chunk) => chunk.arrayText.slice(1, -1)).filter(Boolean).join(',')}]`
    if (await sha256Text(datasetText) !== manifest.sha256) {
      throw new Error('排行数据集合校验失败')
    }
    ensureActive()
    cache = { funds, updated: manifest.updated, ...screenerFreshness(manifest.updated) }
    return cache
  }
  let d: unknown
  try {
    d = await requestJson<unknown>(`${import.meta.env.BASE_URL}data/screener.json`, { cache: 'no-cache', signal })
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'http' && error.status === 404) throw new Error('暂无排行数据')
    throw error
  }
  if (!validLegacy(d)) throw new Error('排行数据格式无效')
  ensureActive()
  cache = { funds: d.funds, updated: d.updated, ...screenerFreshness(d.updated) }
  return cache
}

/** 同类更优（V3-7 + V6-P4）：同大类、质量/收益/费率综合更优。 */
export async function findSimilar(type: string | null, selfCode: string, baseR1y: number | null, n = 6): Promise<ScreenFund[]> {
  const cat = catOf(type)
  if (!cat) return []
  const { funds, stale } = await loadScreener()
  if (stale) return []
  let arr = funds.filter((f) => f.t === cat && f.c !== selfCode)
  if (baseR1y != null) arr = arr.filter((f) => f.r1y != null && f.r1y > baseR1y)
  arr.sort((a, b) => {
    const qa = screenQuality(a) ?? -1
    const qb = screenQuality(b) ?? -1
    if (qb !== qa) return qb - qa
    const fa = a.fee ?? 99
    const fb = b.fee ?? 99
    if (fa !== fb) return fa - fb
    return (b.r1y ?? -999) - (a.r1y ?? -999)
  })
  return arr.slice(0, n)
}
