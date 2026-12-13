import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const FULL_GIT_SHA_RE = /^[0-9a-f]{40}$/
const workerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function git(args) {
  const result = spawnSync('git', args, {
    cwd: workerRoot,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim()
    throw new Error(detail || `git ${args.join(' ')} failed`)
  }
  return String(result.stdout).trim()
}

export function normalizeGitSha(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!FULL_GIT_SHA_RE.test(normalized)) {
    throw new Error('Worker deployment requires a full 40-character Git commit SHA')
  }
  return normalized
}

export function buildWranglerArgs(sha) {
  const normalized = normalizeGitSha(sha)
  return [
    'deploy',
    '--define',
    `WORKER_BUILD_SHA:${JSON.stringify(normalized)}`,
  ]
}

// Approved registry archives and unpacked file trees, including Wrangler's bundle.
const reviewedPackages = {
  wrangler: {
    version: '4.172.1',
    integrity: 'sha512-SbuDOa55HmlQp1f4WhAMYeswaQUcpdonZ7k1QxduwtP6HV/pve56VqodAiPAkbHEVqV9/ZWZbJI1ZN8CEGdWaQ==',
    tree: 'efac03948e53d56169aca9d6b1360a860bc22e7d1ecb43452db343b8679c5a70',
  },
  miniflare: {
    version: '5.20261207.1',
    integrity: 'sha512-GnsYrwst8LwY15YjhY5T0+v/cZeLeSwXqlzqjbjluFjhIhuSFnFggaTEb5xBUX5Oa5zd2GZORSOiro114WRXkA==',
    tree: '3afaab5f70c210799b063364c0338402e036f32a8fce9746e2646879da31c4f2',
  },
  '@cloudflare/workers-utils': {
    version: '0.63.0',
    integrity: 'sha512-sPT0MuY5H/8Vl+YUbmxYml3MYD2aIDTe5joN9koXbyiB/CQ956JtSgEPwbE8yTkci9DWBv3uB5CDPopNLZIQsw==',
    tree: '0f1fc4cae889dec79e52771727cf28316bff0a93e73c86ea6049ff77ca44d572',
  },
  undici: {
    version: '7.30.2',
    integrity: 'sha512-mLyPQnHwUxaM/rideoK/+KL8DaAJLRl4aBCfmX444aCSLnIaomqPLtNRe2jdCYcsk5wZzXrDIQC8ZeYNRAYyIA==',
    tree: 'c4038e82251c62871573d912e36e307d81bc1967630beff4d5beed7e4262981b',
  },
  ws: {
    version: '8.23.1',
    integrity: 'sha512-1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA==',
    tree: 'c0aa288127211241b657cb7cd31d8284fc950f47a7606dff766fc293fa3c5584',
  },
}

function packageTreeSha256(root) {
  if (!lstatSync(root).isDirectory()) throw new Error('Installed package must be a directory')
  const digest = createHash('sha256')

  function hashEntries(directory, prefix = '') {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
    for (const entry of entries) {
      const relative = prefix + entry.name
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        hashEntries(absolute, relative + '/')
      } else if (entry.isFile()) {
        const fileDigest = createHash('sha256').update(readFileSync(absolute)).digest('hex')
        digest.update(relative + '\0' + fileDigest + '\n')
      } else {
        throw new Error('Installed package must contain only directories and regular files')
      }
    }
  }

  hashEntries(root)
  return digest.digest('hex')
}

export function assertDeploymentToolchainSecurity(root = workerRoot) {
  try {
    const { packages } = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
    const lockedPaths = Object.keys(packages)
    for (const [name, reviewed] of Object.entries(reviewedPackages)) {
      const packagePath = `node_modules/${name}`
      const copies = lockedPaths.filter(key => key === packagePath || key.endsWith('/' + packagePath))
      const locked = packages[packagePath]
      if (copies.length !== 1 || locked?.version !== reviewed.version || locked.integrity !== reviewed.integrity) {
        throw new Error(`Unreviewed lock entry for ${name}`)
      }
      if (packageTreeSha256(path.join(root, packagePath)) !== reviewed.tree) {
        throw new Error(`Unreviewed installed bytes for ${name}`)
      }
    }
  } catch (error) {
    throw new Error(`Worker deployment blocked: ${error.message}`)
  }
}

export function deploymentIdentity() {
  const dirty = git(['status', '--porcelain=v1', '--untracked-files=all'])
  if (dirty) {
    throw new Error('Refusing to deploy a dirty worktree: commit the complete release source first')
  }
  return normalizeGitSha(git(['rev-parse', '--verify', 'HEAD^{commit}']))
}

function main() {
  if (process.argv.length > 2) {
    throw new Error('Worker deploy wrapper does not accept pass-through arguments')
  }
  assertDeploymentToolchainSecurity()
  const sha = deploymentIdentity()
  const wranglerBin = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url))
  const result = spawnSync(process.execPath, [wranglerBin, ...buildWranglerArgs(sha)], {
    cwd: workerRoot,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.signal) throw new Error(`Wrangler terminated by ${result.signal}`)
  process.exitCode = result.status ?? 1
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
