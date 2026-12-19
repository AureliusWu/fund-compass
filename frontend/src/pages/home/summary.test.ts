import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadOverview } from '../../../tools/overview'
import { screenQuality, type ScreenFund } from '@/utils/screen-rank'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const first: ScreenFund = {
  c:'000010', n:'示例一', t:'指数型', r1m:1, r3m:null, r6m:null, r1y:8, r3y:null, ytd:null, fee:0,
}
const second = { ...first, c:'000011', n:'示例二', t:'债券型', r6m:1, r1y:11, r3y:15, fee:0.1 }
let dir: string

function writeSnapshot(rows: ScreenFund[] = [first, second], overrides: Record<string, unknown> = {}) {
  const chunk_sha256: Record<string,string> = {}
  const chunks = rows.map((row, i) => {
    const content = JSON.stringify({ funds:[row] })
    const digest = hash(content)
    const file = 'part-' + String(i).padStart(3, '0') + '-' + digest.slice(0,12) + '.json'
    chunk_sha256[file] = digest
    writeFileSync(join(dir, file), content)
    return file
  })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
    schema_version:2, collection:'funds', updated:'2026-12-01', total:rows.length,
    sha256:hash(JSON.stringify(rows)), chunks, chunk_sha256, ...overrides,
  }))
  return chunks
}

describe('homepage snapshot', () => {
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fc-overview-')) })
  afterEach(() => rmSync(dir, { recursive:true, force:true }))

  it('keeps zero fees and incomplete scores distinct using the same sort as the screener', () => {
    writeSnapshot()
    const snapshot = loadOverview(dir)
    expect(snapshot.total).toBe(2)
    expect(snapshot.types).toEqual([{label:'指数型',count:1}, {label:'债券型',count:1}])
    expect(snapshot.rankings.quality[0].c).toBe(second.c)
    expect(snapshot.rankings.r1y[0].c).toBe(second.c)
    expect(snapshot.rankings.fee[0].c).toBe(first.c)
    expect(snapshot.scores).toEqual({ [first.c]:null, [second.c]:screenQuality(second) })
  })

  it('rejects any byte change even when the JSON parses to identical records', () => {
    const [file] = writeSnapshot()
    writeFileSync(join(dir,file), JSON.stringify({funds:[first]}) + '\n')
    expect(() => loadOverview(dir)).toThrow('Invalid ranking chunk')
  })

  it('checks the ordered collection digest in addition to the file hashes', () => {
    writeSnapshot(undefined, { sha256:hash(JSON.stringify([second, first])) })
    expect(() => loadOverview(dir)).toThrow('checksum')
  })

  it('rejects duplicate codes spanning two otherwise valid files', () => {
    writeSnapshot([first,{ ...second,c:first.c }])
    expect(() => loadOverview(dir)).toThrow('dataset')
  })

  it('rejects an invalid calendar day before publishing an overview', () => {
    writeSnapshot(undefined, { updated:'2026-02-29' })
    expect(() => loadOverview(dir)).toThrow('manifest')
  })

  it('only ships top rows, counts, and linked scores', () => {
    const rows = Array.from({length:100}, (_, i) => ({
      ...second, c:String(i).padStart(6,'0'), n:'示例' + i, r1y:i,
    }))
    writeSnapshot(rows)
    const snapshot = loadOverview(dir)
    expect(snapshot.total).toBe(100)
    expect(Object.keys(snapshot.scores).length).toBeLessThanOrEqual(18)
    expect(snapshot.rankings.r1y).toHaveLength(6)
    expect(snapshot.rankings.r1y[0].c).toBe('000099')
    expect(snapshot).not.toHaveProperty('funds')
  })
})
