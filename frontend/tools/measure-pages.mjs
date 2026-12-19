// Run after vite build. The optional path accepts a second checkout's dist.
// Count the bytes of every static import exactly once, including re-exports.
// Dynamic imports are measured separately at the point of user interaction.
import { readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { parseAst } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const dist = resolve(process.argv[2] ?? resolve(here, '../dist'))
const read = name => readFileSync(resolve(dist, name), 'utf8')
const scripts = readdirSync(resolve(dist, 'assets')).filter(name => name.endsWith('.js'))
const entry = read('index.html').match(/<script[^>]+src=["'][^"']*\/assets\/([^"']+\.js)["']/)?.[1]
if (!entry || !scripts.includes(entry)) throw new Error('Cannot identify the Vite entry')

const files = new Map()
for (const file of scripts) {
  const text = read('assets/' + file)
  const dependencies = []
  for (const node of parseAst(text).body) {
    if (!['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type)) continue
    if (node.source) dependencies.push(basename(node.source.value))
  }
  files.set(file, { bytes:Buffer.byteLength(text), gzip:gzipSync(text).length, dependencies })
}

function measure(file, includeShell) {
  const visited = new Set()
  function visit(name) {
    if (visited.has(name)) return
    const record = files.get(name)
    if (!record) throw new Error('Missing local dependency ' + name)
    visited.add(name)
    record.dependencies.forEach(visit)
  }
  visit(file)
  if (includeShell) visit(entry)
  const total = key => [...visited].reduce((sum, name) => sum + files.get(name)[key], 0)
  return {
    single:files.get(file).bytes, singleGzip:files.get(file).gzip,
    static:total('bytes'), staticGzip:total('gzip'), requests:visited.size,
    dependencies:[...visited].sort(),
  }
}

const pages = { entry:measure(entry, false) }
const modules = {}
for (const file of scripts) {
  const name = file.replace(/-[\w-]{8}\.js$/, '')
  if (name.endsWith('Page')) pages[name] = measure(file, true)
  if (/^(?:owner-|Owner|echarts|watch-runtime|framework|api-runtime)/.test(name)) {
    modules[name] = measure(file, false)
  }
}
// Older builds include the homepage in the main entry.
pages.HomePage ??= pages.entry
const precache = [...read('sw.js').matchAll(/\{url:"([^"]+)",revision:/g)].map(match => match[1])
if (!precache.length) throw new Error('Cannot find the Workbox pre-cache list')
const unique = [...new Set(precache)]
const bytes = unique.reduce((sum, name) => sum + readFileSync(resolve(dist, name)).length, 0)
console.log(JSON.stringify({ pages, modules, precache:{ entries:unique.length, bytes } }, null, 2))
