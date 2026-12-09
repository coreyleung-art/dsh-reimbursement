/**
 * Durable JSON store for the reimbursement plugin.
 *
 * One `data.json` per profile under `<profile dir>/reimbursement/`:
 *  - reads always come from disk (the document is small and it keeps the Host
 *    HTTP half and the preset tool half consistent),
 *  - writes are serialized through one in-process queue and published with a
 *    temp-file + rename replacement, keeping the previous revision as `.bak`.
 *
 * No DSH service is required: the profile directory comes from
 * `profileContext` when present, then DSH_PROFILE_DIR, then the default
 * desktop profile location.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { THEMES } from './seed-data.js'

const DATA_DIR_MARKER = Symbol.for('dsh.reimbursement.dataDir')
const STORE_KEY = Symbol.for('dsh.reimbursement.store')
const SCHEMA_VERSION = 1

/** Absolute directory of the DSH profile that owns this plugin instance. */
export function resolveProfileDir(ctx) {
  let profileDir
  try {
    const profile = ctx !== undefined && ctx !== null && typeof ctx.get === 'function' ? ctx.get('profileContext') : undefined
    if (profile !== null && profile !== undefined && typeof profile.dir === 'string' && profile.dir !== '') profileDir = profile.dir
  } catch (_error) {
    profileDir = undefined
  }
  if (typeof profileDir === 'string' && profileDir !== '') return profileDir
  const marked = globalThis[Symbol.for('dsh.reimbursement.dataDir')]
  if (typeof marked === 'string' && marked !== '') return marked
  const fromEnv = process.env.DSH_PROFILE_DIR
  if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv
  return path.join(os.homedir(), '.dsh', 'profiles', 'desktop')
}

/** Demo districts/branches used until the real 片区表 arrives. */
function demoGeography() {
  const districts = [
    { id: 'dst_a', name: '片区 A（示例）', monthlyTarget: 80000, note: '示例数据，等真实片区表替换' },
    { id: 'dst_b', name: '片区 B（示例）', monthlyTarget: 70000, note: '示例数据，等真实片区表替换' },
    { id: 'dst_c', name: '片区 C（示例）', monthlyTarget: 50000, note: '示例数据，等真实片区表替换' },
  ]
  const patterns = [
    ['dst_a', 'A', '天河', 4],
    ['dst_b', 'B', '越秀', 4],
    ['dst_c', 'C', '海珠', 4],
  ]
  const branches = []
  for (const [districtId, tag, area, count] of patterns) {
    for (let index = 1; index <= count; index += 1) {
      branches.push({
        id: districtId + '_br' + String(index),
        name: area + '示例支行 ' + tag + String(index),
        districtId,
        address: area + '示例路 ' + String(index * 8) + ' 号',
        envShotCount: 0,
        isDemo: true,
      })
    }
  }
  return { districts, branches }
}

/** Fresh document with the 20 real themes and demo geography. */
export function createInitialData() {
  const geo = demoGeography()
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: null,
    settings: {
      unitAmount: 50,
      maxThemeShare: 0.3,
      maxSessions: 400,
      clientName: '银行活动报账',
    },
    seq: { batch: 0, evidence: 0 },
    themes: THEMES.map((theme) => ({ ...theme, issues: [], priceStatus: theme.priceStatus ?? 'pending' })),
    districts: geo.districts,
    branches: geo.branches,
    batches: [],
    evidence: [],
    standard: null,
  }
}

/** Normalize an older document without losing data. */
function normalize(document) {
  const initial = createInitialData()
  const source = document !== null && typeof document === 'object' ? document : {}
  const merged = {
    ...initial,
    ...source,
    schemaVersion: SCHEMA_VERSION,
    settings: { ...initial.settings, ...(source.settings ?? {}) },
    seq: { ...initial.seq, ...(source.seq ?? {}) },
  }
  for (const key of ['themes', 'districts', 'branches', 'batches', 'evidence']) {
    if (!Array.isArray(merged[key])) merged[key] = initial[key]
  }
  if (merged.standard === undefined) merged.standard = null
  if (merged.themes.length === 0) merged.themes = initial.themes
  return merged
}

/** Store bound to one data directory. */
export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir
    this.file = path.join(dataDir, 'data.json')
    this.queue = Promise.resolve()
    this.cache = null
    this.cacheMtime = -1
  }

  /** Read the document, seeding + persisting on first use. */
  read() {
    try {
      if (existsSync(this.file)) {
        const stat = readFileSync(this.file)
        if (this.cache !== null && this.cacheMtime === stat.length) return this.cache
        const parsed = JSON.parse(stat.toString('utf8'))
        this.cache = normalize(parsed)
        this.cacheMtime = stat.length
        return this.cache
      }
    } catch (_error) {
      // fall through to a fresh document
    }
    const fresh = createInitialData()
    this.write(fresh)
    return fresh
  }

  /** Write the document atomically (temp + rename, previous revision as .bak). */
  write(document) {
    mkdirSync(this.dataDir, { recursive: true })
    const next = { ...document, updatedAt: Date.now() }
    const temp = this.file + '.tmp-' + String(process.pid)
    writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', 'utf8')
    try {
      if (existsSync(this.file)) copyFileSync(this.file, this.file + '.bak')
    } catch (_error) {
      /* a missing backup is not fatal */
    }
    renameSync(temp, this.file)
    this.cache = next
    this.cacheMtime = -1
    return next
  }

  /** Serialized read-modify-write. `fn` may return a value for the caller. */
  mutate(fn) {
    const run = () => {
      const draft = JSON.parse(JSON.stringify(this.read()))
      const result = fn(draft)
      this.write(draft)
      return result
    }
    const next = this.queue.then(run, run)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }
}

/** Per-dataDir singleton so the HTTP half and the tool half share state. */
export function getStore(ctx) {
  const dataDir = path.join(resolveProfileDir(ctx), 'reimbursement')
  globalThis[Symbol.for('dsh.reimbursement.dataDir')] = dataDir
  const existing = globalThis[STORE_KEY]
  if (existing instanceof Store && existing.dataDir === dataDir) return existing
  const store = new Store(dataDir)
  globalThis[STORE_KEY] = store
  return store
}

export { STORE_KEY, DATA_DIR_MARKER, SCHEMA_VERSION }
