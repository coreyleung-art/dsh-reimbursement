/**
 * 素材库索引：读取 `data/assets.scan.json`（由 tools/scan-assets.py 扫描产出）。
 *
 * 只做检索与去重，不做视觉推理。索引是静态快照，重新扫描后需要替换该文件。
 */
import { readFileSync } from 'node:fs'

const INDEX_URL = new URL('../data/assets.scan.json', import.meta.url)

let cache = null

function load() {
  if (cache !== null) return cache
  try {
    cache = JSON.parse(readFileSync(INDEX_URL, 'utf8'))
  } catch (_error) {
    cache = { summary: { files: 0, totalMB: 0 }, assets: [], duplicateGroups: [], errors: [] }
  }
  return cache
}

/** 库况摘要。 */
export function assetsSummary() {
  const index = load()
  const assets = index.assets ?? []
  const byMonth = new Map()
  const byBranch = new Map()
  const byTheme = new Map()
  const bySource = new Map()
  for (const asset of assets) {
    if (typeof asset.takenAt === 'number') {
      const month = new Date(asset.takenAt + 8 * 60 * 60 * 1000).toISOString().slice(0, 7)
      byMonth.set(month, (byMonth.get(month) ?? 0) + 1)
    }
    const branch = (asset.meta && asset.meta.branch) || '未识别'
    byBranch.set(branch, (byBranch.get(branch) ?? 0) + 1)
    const theme = (asset.meta && asset.meta.theme) || '未识别'
    byTheme.set(theme, (byTheme.get(theme) ?? 0) + 1)
    const source = asset.takenFrom ?? (asset.exif ? 'exif' : 'none')
    bySource.set(source, (bySource.get(source) ?? 0) + 1)
  }
  const top = (map, limit) => [...map.entries()].sort((left, right) => right[1] - left[1]).slice(0, limit).map(([name, count]) => ({ name, count }))
  return {
    ok: true,
    files: assets.length,
    totalMB: index.summary?.totalMB ?? 0,
    months: [...byMonth.entries()].sort((left, right) => left[0].localeCompare(right[0])).map(([name, count]) => ({ name, count })),
    topBranches: top(byBranch, 15),
    topThemes: top(byTheme, 20),
    timeSources: top(bySource, 5),
    duplicateGroups: (index.duplicateGroups ?? []).length,
    duplicateFiles: (index.duplicateGroups ?? []).reduce((sum, group) => sum + group.length, 0),
    scannedAt: index.summary?.scannedAt ?? null,
  }
}

/**
 * 检索素材。
 * @param {{q?:string, branch?:string, theme?:string, month?:string, limit?:number}} query
 */
export function searchAssets(query = {}) {
  const index = load()
  const q = typeof query.q === 'string' ? query.q.trim().toLowerCase() : ''
  const branch = typeof query.branch === 'string' ? query.branch.trim() : ''
  const theme = typeof query.theme === 'string' ? query.theme.trim() : ''
  const month = typeof query.month === 'string' ? query.month.trim() : ''
  const limit = Math.max(1, Math.min(200, Number(query.limit) || 40))
  const matched = (index.assets ?? []).filter((asset) => {
    const meta = asset.meta ?? {}
    if (branch !== '' && (meta.branch ?? '') !== branch) return false
    if (theme !== '' && (meta.theme ?? '') !== theme) return false
    if (month !== '') {
      if (typeof asset.takenAt !== 'number') return false
      const assetMonth = new Date(asset.takenAt + 8 * 60 * 60 * 1000).toISOString().slice(0, 7)
      if (assetMonth !== month) return false
    }
    if (q !== '') {
      const haystack = [asset.rel, meta.branch, meta.theme, meta.bank, meta.title].filter(Boolean).join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })
  return {
    ok: true,
    total: matched.length,
    returned: Math.min(limit, matched.length),
    items: matched.slice(0, limit).map((asset) => ({
      rel: asset.rel,
      name: asset.name,
      branch: (asset.meta && asset.meta.branch) || null,
      theme: (asset.meta && asset.meta.theme) || null,
      takenAt: asset.takenAt ?? null,
      takenFrom: asset.takenFrom ?? null,
      width: asset.width,
      height: asset.height,
      sha256: asset.sha256,
      dhash: asset.dhash,
    })),
  }
}

/** 重复组（同一张图被放在多个活动/支行目录下）。 */
export function duplicateGroups() {
  const index = load()
  const groups = index.duplicateGroups ?? []
  return {
    ok: true,
    groups: groups.length,
    files: groups.reduce((sum, group) => sum + group.length, 0),
    items: groups.slice(0, 100),
  }
}

/** 给证据链审查用：按文件指纹找是否已在别的场次用过。 */
export function findBySha(sha256) {
  const index = load()
  return (index.assets ?? []).filter((asset) => asset.sha256 === sha256)
}
