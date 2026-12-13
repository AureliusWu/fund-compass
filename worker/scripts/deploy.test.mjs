import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { assertDeploymentToolchainSecurity, buildWranglerArgs, normalizeGitSha } from './deploy.mjs'

const sha = '0123456789abcdef0123456789abcdef01234567'

describe('Worker deployment identity', () => {
  it('accepts only a complete Git commit SHA', () => {
    expect(normalizeGitSha(sha.toUpperCase())).toBe(sha)
    expect(() => normalizeGitSha('0123456')).toThrow('full 40-character')
    expect(() => normalizeGitSha('g'.repeat(40))).toThrow('full 40-character')
  })

  it('injects the exact SHA as an esbuild string definition', () => {
    expect(buildWranglerArgs(sha)).toEqual([
      'deploy',
      '--define',
      `WORKER_BUILD_SHA:${JSON.stringify(sha)}`,
    ])
  })

  it('accepts the reviewed npm archives and their installed package trees', () => {
    expect(assertDeploymentToolchainSecurity).not.toThrow()
  })

  it('rejects an additional locked copy before any Wrangler code can load', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'worker-toolchain-'))
    try {
      const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))
      lock.packages['node_modules/miniflare/node_modules/wrangler'] = lock.packages['node_modules/wrangler']
      writeFileSync(path.join(fixture, 'package-lock.json'), JSON.stringify(lock))
      expect(() => assertDeploymentToolchainSecurity(fixture)).toThrow('Unreviewed lock entry for wrangler')
    } finally {
      rmSync(fixture, { recursive: true })
    }
  })

  it('rejects an install with the approved version and lock but different bytes', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'worker-toolchain-'))
    try {
      const packagePath = path.join(fixture, 'node_modules', 'wrangler')
      mkdirSync(packagePath, { recursive: true })
      copyFileSync(new URL('../package-lock.json', import.meta.url), path.join(fixture, 'package-lock.json'))
      copyFileSync(new URL('../node_modules/wrangler/package.json', import.meta.url), path.join(packagePath, 'package.json'))
      expect(() => assertDeploymentToolchainSecurity(fixture)).toThrow('Unreviewed installed bytes for wrangler')
    } finally {
      rmSync(fixture, { recursive: true })
    }
  })

  it('rejects pass-through arguments at the real entry point', () => {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./deploy.mjs', import.meta.url)), '--dry-run'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
    })
    expect(result.error).toBeUndefined()
    expect(result.signal).toBeNull()
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('Worker deploy wrapper does not accept pass-through arguments')
  })
})
