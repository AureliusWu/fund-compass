// Build the small homepage snapshot from the same digest-checked ranking as Screen.
// Never ship the complete fund collection in a JS chunk or pre-cache it in the PWA.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validIsoDate } from '../src/utils/snapshot-age'
import { filterAndSortRank, validFunds, screenQuality, type ScreenFund } from '../src/utils/screen-rank'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')

export function loadOverview(directory: string) {
  const read = (file: string) => readFileSync(resolve(directory, file), 'utf8')
  const manifest = JSON.parse(read('manifest.json'))
  const prefix = '{"funds":['
  if (manifest.schema_version !== 2 || manifest.collection !== 'funds'
      || !Array.isArray(manifest.chunks) || !validIsoDate(manifest.updated) || !Number.isSafeInteger(manifest.total)
      || manifest.total <= 0 || !manifest.chunk_sha256 || Object.keys(manifest.chunk_sha256).length !== manifest.chunks.length
      || !manifest.chunks.length || manifest.chunks.length > 1000) {
    throw new Error('Unexpected screener manifest')
  }
  const payloads: string[] = manifest.chunks.map((file: string, i: number) => {
    if (typeof file !== 'string') throw new Error('Invalid ranking filename')
    const m = /^part-(\d{3})-([a-f0-9]{12})\.json$/.exec(file)
    if (!m || Number(m[1]) !== i) throw new Error('Unexpected ranking filename')
    const body = read(file)
    const hash = digest(body)
    if (!hash.startsWith(m[2]) || hash !== manifest.chunk_sha256[file]
      || !body.startsWith(prefix) || !body.endsWith(']}')) throw new Error('Invalid ranking chunk')
    return body.slice(prefix.length, -2)
  })
  const collection = '[' + payloads.filter(Boolean).join(',') + ']'
  if (digest(collection) !== manifest.sha256) throw new Error('Invalid ranking checksum')
  const funds: ScreenFund[] = JSON.parse(collection)
  if (!validFunds(funds, manifest.total)) throw new Error('Invalid ranking dataset')
  const counts = new Map<string, number>()
  for (const f of funds) counts.set(f.t, (counts.get(f.t) ?? 0) + 1)
  function top(sortKey: 'quality' | 'r1y' | 'fee') {
    return filterAndSortRank(funds, { sortKey }).slice(0, 6)
      .map(({ c,n,t,r1y,fee,r3y }) => ({ c,n,t,r1y,r3y,fee }))
  }
  const rankings = { quality: top('quality'), r1y: top('r1y'), fee: top('fee') }
  const included = new Set(Object.values(rankings).flat().map(f => f.c))
  const scores = Object.fromEntries(funds.filter(f => included.has(f.c)).map(f => [f.c, screenQuality(f)]))
  return { updated:manifest.updated as string, total:funds.length, rankings, scores,
    types: [...counts].sort((a,b) => b[1]-a[1]).map(([label,count]) => ({label,count})) }
}
