/**
 * 数据模拟（simulation）：不做图、不生成素材，只对「金额 → 场次」这条链路做压力测试。
 *
 * 用途：
 *  1. 用合成月份/片区目标把倒推算法跑几百次，看残差、场次数、主题占比的分布；
 *  2. 换 maxThemeShare / 主题价格后回归，确认没有把可行场景跑成不可行；
 *  3. 给内部演示一个「不碰真实台账」的数据集。
 *
 * 注意：这里产生的是纯数字场景，不产生任何图片或凭证。
 */
import { solvePlan } from './plan.js'

/** 可复现的伪随机数（mulberry32）。 */
function createRng(seed) {
  let state = (Number(seed) || 1) >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function between(rng, min, max) {
  return min + rng() * (max - min)
}

function roundTo50(value) {
  return Math.round(value / 50) * 50
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * ratio)))
  return sorted[index]
}

/**
 * 跑一批合成场景。
 * @param {object} data  store 文档（用其中的 themes / branches / settings）
 * @param {object} options months, scenariosPerMonth, scaleMin, scaleMax, seed, maxThemeShare, includeSeasonal
 */
export function runSimulation(data, options = {}) {
  const rawMonths = options.months === undefined || options.months === null ? 12 : Number(options.months)
  const rawPerMonth = options.scenariosPerMonth === undefined || options.scenariosPerMonth === null ? 3 : Number(options.scenariosPerMonth)
  const months = Number.isFinite(rawMonths) ? Math.max(1, Math.min(60, Math.round(rawMonths))) : 12
  const perMonth = Number.isFinite(rawPerMonth) ? Math.max(1, Math.min(20, Math.round(rawPerMonth))) : 3
  const scaleMin = Number(options.scaleMin) || 0.8
  const scaleMax = Number(options.scaleMax) || 1.2
  const seed = Number(options.seed) || 20261105
  const rng = createRng(seed)
  const districts = Array.isArray(data.districts) ? data.districts : []
  if (districts.length === 0) throw new Error('没有片区，无法模拟')
  if (!Array.isArray(data.themes) || data.themes.length === 0) throw new Error('没有主题，无法模拟')

  const rows = []
  for (let monthIndex = 0; monthIndex < months; monthIndex += 1) {
    for (let scenario = 0; scenario < perMonth; scenario += 1) {
      const targets = districts.map((district) => ({
        districtId: district.id,
        name: district.name,
        target: Math.max(0, roundTo50((Number(district.monthlyTarget) || 0) * between(rng, scaleMin, scaleMax))),
      }))
      const plan = solvePlan(data, { districts: targets }, {
        maxThemeShare: Number(options.maxThemeShare) || undefined,
        includeSeasonal: options.includeSeasonal === true,
      })
      const top = plan.byTheme.slice().sort((left, right) => right.count - left.count)[0]
      rows.push({
        monthIndex,
        scenario,
        target: plan.totalTarget,
        planned: plan.totalPlanned,
        diff: plan.diff,
        sessions: plan.sessionCount,
        themes: plan.byTheme.length,
        topTheme: top === undefined ? null : top.themeName,
        topShare: plan.sessionCount === 0 ? 0 : Math.round((top.count / plan.sessionCount) * 100),
        warnings: plan.warnings.length,
      })
    }
  }

  const diffs = rows.map((row) => row.diff).sort((left, right) => left - right)
  const sessions = rows.map((row) => row.sessions).sort((left, right) => left - right)
  const shares = rows.map((row) => row.topShare).sort((left, right) => left - right)
  const exact = rows.filter((row) => row.diff === 0).length
  const worst = rows.slice().sort((left, right) => Math.abs(right.diff) - Math.abs(left.diff))[0]

  return {
    ok: true,
    seed,
    months,
    scenariosPerMonth: perMonth,
    scenarios: rows.length,
    summary: {
      exactRate: Math.round((exact / rows.length) * 1000) / 10,
      avgSessions: Math.round((sessions.reduce((sum, value) => sum + value, 0) / rows.length) * 10) / 10,
      p95Sessions: percentile(sessions, 0.95),
      minSessions: sessions[0] ?? 0,
      maxSessions: sessions[sessions.length - 1] ?? 0,
      avgTopShare: Math.round((shares.reduce((sum, value) => sum + value, 0) / rows.length) * 10) / 10,
      p95TopShare: percentile(shares, 0.95),
      meanAbsDiff: Math.round((rows.reduce((sum, row) => sum + Math.abs(row.diff), 0) / rows.length) * 10) / 10,
      maxAbsDiff: diffs.length === 0 ? 0 : Math.round(Math.max(Math.abs(diffs[0]), Math.abs(diffs[diffs.length - 1]))),
      warningsTotal: rows.reduce((sum, row) => sum + row.warnings, 0),
    },
    worst: worst === undefined ? null : worst,
    sample: rows.slice(0, 8),
    note: '纯数字模拟：不生成图片、不产生凭证，仅用于算法回归与内部演示。',
  }
}
