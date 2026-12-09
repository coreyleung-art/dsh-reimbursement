/**
 * 报账材料标准化：从「真实场次的证据组合」里推导出每个主题的材料标准。
 *
 * 思路：不是拍脑袋定标准，而是看历史上真实发生的场次都带了哪些材料——
 * 某个材料在 ≥80% 的真实场次里出现，就把它定为必需项；照片张数取分位数。
 * 样本不足的主题回退到默认标准，并明确标注「样本不足」。
 */

import { kindLabel, sessionKeyOf } from './evidence.js'

export const DEFAULT_REQUIRED_KINDS = Object.freeze(['photo', 'signin'])

/** 默认标准（还没有历史样本时使用）。 */
export function defaultStandard(themes) {
  const byTheme = {}
  for (const theme of Array.isArray(themes) ? themes : []) {
    byTheme[theme.id] = {
      themeId: theme.id,
      themeName: theme.name,
      minPhotos: 2,
      requiredKinds: [...DEFAULT_REQUIRED_KINDS],
      photoWindowDays: 0,
      minPeople: typeof theme.basePeople === 'number' ? theme.basePeople : 15,
      source: 'default',
    }
  }
  return {
    version: 1,
    source: 'default',
    updatedAt: Date.now(),
    samples: 0,
    notes: ['还没有历史证据样本，使用默认标准（每场 ≥2 张照片 + 签到表）'],
    themes: byTheme,
  }
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * ratio)))
  return sorted[index]
}

/**
 * 从历史数据里收集每个主题的证据样本。
 * 样本 = 一个有证据记录的真实场次。
 */
export function collectSamples(data) {
  const batches = Array.isArray(data.batches) ? data.batches : []
  const evidence = Array.isArray(data.evidence) ? data.evidence : []
  const byKey = new Map()
  for (const record of evidence) {
    const list = byKey.get(record.sessionKey) ?? []
    list.push(record)
    byKey.set(record.sessionKey, list)
  }
  const samples = new Map()
  for (const batch of batches) {
    const plan = batch.plan
    if (plan === null || plan === undefined) continue
    for (const session of plan.sessions) {
      const key = sessionKeyOf(batch.id, session.no)
      const records = byKey.get(key) ?? []
      if (records.length === 0) continue
      const kinds = new Set(records.map((record) => record.kind))
      const photoCount = records.filter((record) => record.kind === 'photo').length
      const signin = records.find((record) => record.kind === 'signin')
      const list = samples.get(session.themeId) ?? []
      list.push({ kinds, photoCount, people: signin !== undefined ? signin.people : null, batchId: batch.id, no: session.no })
      samples.set(session.themeId, list)
    }
  }
  return samples
}

/**
 * 推导标准。
 * @param {object} data store 文档
 * @param {object} options minSamples（默认 3）、share（默认 0.8）、fallback（默认用 defaultStandard）
 */
export function deriveStandard(data, options = {}) {
  const minSamples = Math.max(1, Number(options.minSamples) || 3)
  const share = Math.max(0.5, Math.min(1, Number(options.share) || 0.8))
  const base = defaultStandard(data.themes)
  const samples = collectSamples(data)
  const notes = []
  const themes = {}
  let derived = 0

  for (const theme of Array.isArray(data.themes) ? data.themes : []) {
    const fallback = base.themes[theme.id]
    const list = samples.get(theme.id) ?? []
    if (list.length < minSamples) {
      themes[theme.id] = { ...fallback, sampleCount: list.length, note: '样本 ' + String(list.length) + ' 场，不足 ' + String(minSamples) + ' 场，沿用默认' }
      continue
    }
    const counts = new Map()
    for (const sample of list) {
      for (const kind of sample.kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }
    const requiredKinds = [...counts.entries()]
      .filter(([, count]) => count / list.length >= share)
      .map(([kind]) => kind)
      .sort()
    if (!requiredKinds.includes('photo')) requiredKinds.unshift('photo')
    const photoCounts = list.map((sample) => sample.photoCount).filter((count) => count > 0).sort((left, right) => left - right)
    const minPhotos = Math.max(1, percentile(photoCounts, 0.25))
    const people = list.map((sample) => sample.people).filter((value) => typeof value === 'number').sort((left, right) => left - right)
    const themeMinPeople = people.length > 0 ? Math.max(1, percentile(people, 0.25)) : fallback.minPeople
    themes[theme.id] = {
      themeId: theme.id,
      themeName: theme.name,
      minPhotos,
      requiredKinds,
      photoWindowDays: fallback.photoWindowDays,
      minPeople: themeMinPeople,
      source: 'derived',
      sampleCount: list.length,
    }
    derived += 1
  }

  notes.push('从 ' + String(derived) + ' 个有样本的主题推导；样本门槛 ' + String(minSamples) + ' 场，出现率门槛 ' + String(Math.round(share * 100)) + '%')
  if (derived === 0) notes.push('没有任何主题达到样本门槛，全部沿用默认标准')
  return {
    version: 1,
    source: derived > 0 ? 'derived' : 'default',
    derivedAt: Date.now(),
    samples: [...samples.values()].reduce((sum, list) => sum + list.length, 0),
    notes,
    themes,
  }
}

/** 标准的人读摘要（给模型和面板用）。 */
export function summarizeStandard(standard) {
  const entries = Object.values(standard.themes ?? {})
  return {
    source: standard.source,
    samples: standard.samples,
    derivedAt: standard.derivedAt,
    notes: standard.notes ?? [],
    themes: entries.map((entry) => ({
      themeId: entry.themeId,
      themeName: entry.themeName,
      minPhotos: entry.minPhotos,
      minPeople: entry.minPeople,
      requiredKinds: (entry.requiredKinds ?? []).map((kind) => ({ kind, label: kindLabel(kind) })),
      sampleCount: entry.sampleCount ?? 0,
      note: entry.note ?? null,
    })),
  }
}
