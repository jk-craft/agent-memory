/**
 * Agent Memory v4.0 — Capability-based Node Runtime Detector
 * Supports Node.js >= 22.13.0 (Node 22 LTS, Node 24, Node 25, Node 26+)
 * by probing actual `node:sqlite` DatabaseSync availability instead of hardcoding v24.
 */

export interface RuntimeInfo {
  nodeVersion: string
  major: number
  minor: number
  patch: number
  supported: boolean
  sqliteAvailable: boolean
  sqliteVersion: string | null
  nativeTypeStripping: boolean
}

export const MIN_NODE_MAJOR = 22
export const MIN_NODE_MINOR_FOR_22 = 13

export function parseSemver(version: string): { major: number; minor: number; patch: number } {
  const clean = version.replace(/^v/, '').trim()
  const parts = clean.split('.').map(n => Number.parseInt(n, 10) || 0)
  return { major: parts[0] ?? 0, minor: parts[1] ?? 0, patch: parts[2] ?? 0 }
}

export function isSupportedNodeVersion(version: string): boolean {
  const { major, minor } = parseSemver(version)
  return major >= 23 || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR_FOR_22)
}

export function probeRuntime(nodeVersion: string = process.versions.node): RuntimeInfo {
  const { major, minor, patch } = parseSemver(nodeVersion)
  const versionOk = isSupportedNodeVersion(nodeVersion)
  let sqliteAvailable = false
  let sqliteVersion: string | null = null
  if (versionOk) {
    try {
      // Dynamic require so older runtimes fail gracefully without syntax errors
      const mod = require('node:sqlite') as { DatabaseSync?: new (path: string) => { prepare(sql: string): { get(): { v?: string } }; close(): void } }
      if (typeof mod?.DatabaseSync === 'function') {
        const db = new mod.DatabaseSync(':memory:')
        try {
          const row = db.prepare('SELECT sqlite_version() AS v').get()
          sqliteVersion = row?.v ?? null
          sqliteAvailable = true
        } finally {
          db.close()
        }
      }
    } catch {
      sqliteAvailable = false
    }
  }
  return {
    nodeVersion,
    major,
    minor,
    patch,
    supported: versionOk && sqliteAvailable,
    sqliteAvailable,
    sqliteVersion,
    nativeTypeStripping: major >= 23 || (major === 22 && minor >= 18),
  }
}
