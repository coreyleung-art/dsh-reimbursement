/**
 * Budget back-solving (倒推): given a district's target amount, choose a set of
 * activity sessions (theme x price) whose sum lands as close as possible to the
 * target, then assign branches.
 *
 * Why not plain "fewest sessions": open-loop DP collapses onto the single most
 * expensive theme (实测 20 万 -> 66 场全是水晶树). So every theme is capped at
 * `maxThemeShare` of the estimated session count, which keeps the mix usable.
 *
 * All prices are multiples of 50 (1650/1700/1800/2000/3000), so the DP runs in
 * units of 50 元 and the residual is reported separately.
 */

export const UNIT = 50

/** Round to the nearest 50 元 (the smallest price granularity). */
export function roundToUnit(amount) {
  return Math.round(Number(amount) / UNIT) * UNIT
}

function averagePrice(themes) {
  if (themes.length === 0) return 2000
  return themes.reduce((sum, theme) => sum + Number(theme.basePrice || 0), 0) / themes.length
}

/**
 * Solve one district.
 * @returns {{target:number, planned:number, diff:number, sessions:Array, byTheme:Array, warnings:string[]}}
 */
export function solveDistrict(district, themes, options = {}) {
  const warnings = []
  const target = Number(district.target) || 0
  if (target <= 0) {
    return { districtId: district.districtId, target: 0, planned: 0, diff: 0, sessions: [], byTheme: [], warnings: ['片区目标为 0，跳过'] }
  }
  if (target % UNIT !== 0) {
    warnings.push('片区目标 ' + target + ' 不是 ' + UNIT + ' 的整数倍，最多会有 ' + (target % UNIT) + ' 元零头')
  }

  const eligible = themes.filter((theme) => Number(theme.basePrice) > 0 && (options.includeSeasonal === true || theme.seasonal !== true))
  const pool = eligible.length > 0 ? eligible : themes.filter((theme) => Number(theme.basePrice) > 0)
  if (pool.length === 0) {
    return { districtId: district.districtId, target, planned: 0, diff: -target, sessions: [], byTheme: [], warnings: ['没有可用主题（检查单价是否已填）'] }
  }

  const share = typeof options.maxThemeShare === 'number' ? options.maxThemeShare : 0.3
  const maxSessions = typeof options.maxSessions === 'number' ? options.maxSessions : 400
  const maxPrice = Math.max(...pool.map((theme) => Number(theme.basePrice) || 0))
  // 用「最少可能场次」（全按最贵主题算）做上限基数：这样 cap / 实际场次 <= share 才真正成立。
  const minSessions = Math.max(1, Math.ceil(target / Math.max(1, maxPrice)))
  const cap = Math.max(2, Math.ceil(minSessions * Math.max(0.05, Math.min(1, share))))

  const targetUnits = Math.round(target / UNIT)
  const maxPriceUnits = Math.max(...pool.map((theme) => Math.round(Number(theme.basePrice) / UNIT)))
  const limit = targetUnits + maxPriceUnits + 1
  const INF = Infinity
  // 分层 DP：layers[i][a] = 只用前 i 个主题凑到 a（单位 50 元）的最少场次。
  // 分层而不是原地滚动，是因为回溯必须对应「做决策时」的旧值，否则会重复计入同一主题。
  const layers = new Array(pool.length + 1)
  const base = new Float64Array(limit + 1).fill(INF)
  base[0] = 0
  layers[0] = base
  for (let index = 0; index < pool.length; index += 1) {
    const priceUnits = Math.round(Number(pool[index].basePrice) / UNIT)
    const next = layers[index].slice()
    if (priceUnits > 0) {
      for (let amount = 0; amount <= limit; amount += 1) {
        for (let count = 1; count <= cap; count += 1) {
          const previous = amount - count * priceUnits
          if (previous < 0) break
          const candidate = layers[index][previous] + count
          if (candidate < next[amount]) next[amount] = candidate
        }
      }
    }
    layers[index + 1] = next
  }
  const dp = layers[pool.length]

  let bestAmount = -1
  let bestDiff = Infinity
  let bestSessions = Infinity
  for (let amount = 1; amount <= limit; amount += 1) {
    if (!Number.isFinite(dp[amount]) || dp[amount] > maxSessions) continue
    const diff = Math.abs(amount - targetUnits)
    if (diff < bestDiff || (diff === bestDiff && dp[amount] < bestSessions)) {
      bestAmount = amount
      bestDiff = diff
      bestSessions = dp[amount]
    }
  }

  if (bestAmount < 0) {
    return { districtId: district.districtId, target, planned: 0, diff: -target, sessions: [], byTheme: [], warnings: ['在主题上限与场次上限内凑不出任何组合，请放宽限制'] }
  }

  const counts = new Map()
  let cursor = bestAmount
  for (let index = pool.length; index >= 1; index -= 1) {
    const priceUnits = Math.round(Number(pool[index - 1].basePrice) / UNIT)
    const before = layers[index - 1]
    const after = layers[index]
    let used = 0
    for (let count = 0; count <= cap; count += 1) {
      const previous = cursor - count * priceUnits
      if (previous < 0) break
      if (before[previous] + count === after[cursor]) {
        used = count
        break
      }
    }
    if (used > 0) {
      counts.set(index - 1, (counts.get(index - 1) || 0) + used)
      cursor -= used * priceUnits
    }
  }

  const branches = Array.isArray(district.branches) ? district.branches : []
  const sessions = []
  const byTheme = []
  let planned = 0
  let branchCursor = 0
  for (const [themeIndex, count] of counts.entries()) {
    const theme = pool[themeIndex]
    const price = Number(theme.basePrice)
    for (let index = 0; index < count; index += 1) {
      const branch = branches.length > 0 ? branches[branchCursor % branches.length] : null
      branchCursor += 1
      planned += price
      sessions.push({
        districtId: district.districtId,
        districtName: district.name,
        branchId: branch === null ? null : branch.id,
        branchName: branch === null ? district.name : branch.name,
        themeId: theme.id,
        themeName: theme.name,
        price,
        people: Number(theme.basePeople) || 15,
        amount: price,
      })
    }
    byTheme.push({ themeId: theme.id, themeName: theme.name, price, count })
  }

  const diff = planned - target
  if (diff !== 0) warnings.push('金额残差 ' + (diff > 0 ? '+' : '') + diff + ' 元（已是最接近解）')
  const top = byTheme.slice().sort((left, right) => right.count - left.count)[0]
  if (top !== undefined && sessions.length > 0) {
    const sharePct = Math.round((top.count / sessions.length) * 100)
    if (sharePct > Math.round(share * 100)) {
      warnings.push('主题「' + top.themeName + '」占 ' + String(sharePct) + '%，超过上限 ' + String(Math.round(share * 100)) + '%')
    }
  }

  return { districtId: district.districtId, target, planned, diff, sessions, byTheme, warnings }
}

/**
 * Solve a whole batch: one district at a time, then aggregate.
 * @returns {{totalTarget:number, totalPlanned:number, diff:number, sessionCount:number, byDistrict:Array, byTheme:Array, sessions:Array, warnings:string[]}}
 */
export function solvePlan(data, planInput, options = {}) {
  const settings = data.settings ?? {}
  const merged = {
    maxThemeShare: typeof options.maxThemeShare === 'number' ? options.maxThemeShare : (Number(settings.maxThemeShare) || 0.3),
    maxSessions: typeof options.maxSessions === 'number' ? options.maxSessions : (Number(settings.maxSessions) || 400),
    includeSeasonal: options.includeSeasonal === true,
  }
  const districtTargets = Array.isArray(planInput?.districts) ? planInput.districts : []
  const allBranches = Array.isArray(data.branches) ? data.branches : []
  const warnings = []
  const byDistrict = []
  const sessions = []

  for (const entry of districtTargets) {
    const district = {
      districtId: entry.districtId,
      name: entry.name ?? entry.districtId,
      target: Number(entry.target) || 0,
      branches: allBranches.filter((branch) => branch.districtId === entry.districtId),
    }
    const result = solveDistrict(district, data.themes ?? [], merged)
    byDistrict.push({
      districtId: result.districtId,
      name: district.name,
      target: result.target,
      planned: result.planned,
      diff: result.diff,
      sessions: result.sessions.length,
      warnings: result.warnings,
    })
    for (const warning of result.warnings) warnings.push(district.name + '：' + warning)
    sessions.push(...result.sessions)
  }

  // Number the sessions in a stable order (district, theme, index).
  sessions.sort((left, right) => {
    if (left.districtName !== right.districtName) return String(left.districtName).localeCompare(String(right.districtName), 'zh-Hans-CN')
    if (left.themeName !== right.themeName) return String(left.themeName).localeCompare(String(right.themeName), 'zh-Hans-CN')
    return 0
  })
  sessions.forEach((session, index) => {
    session.no = index + 1
  })

  const themeMap = new Map()
  for (const session of sessions) {
    const current = themeMap.get(session.themeId) ?? { themeId: session.themeId, themeName: session.themeName, price: session.price, count: 0, amount: 0 }
    current.count += 1
    current.amount += session.amount
    themeMap.set(session.themeId, current)
  }

  const totalTarget = byDistrict.reduce((sum, item) => sum + item.target, 0)
  const totalPlanned = byDistrict.reduce((sum, item) => sum + item.planned, 0)
  if (totalTarget % UNIT !== 0) warnings.unshift('总目标 ' + totalTarget + ' 不是 50 的整数倍，一定会有零头')

  return {
    totalTarget,
    totalPlanned,
    diff: totalPlanned - totalTarget,
    sessionCount: sessions.length,
    byDistrict,
    byTheme: [...themeMap.values()].sort((left, right) => right.amount - left.amount),
    sessions,
    warnings,
    options: merged,
    solvedAt: Date.now(),
  }
}

/** Human-readable CSV for a solved batch (Excel-friendly: UTF-8 BOM). */
export function planToCsv(batch) {
  const plan = batch.plan
  const lines = []
  const escape = (value) => {
    const raw = value === null || value === undefined ? '' : String(value)
    return /[",\n]/.test(raw) ? '"' + raw.replace(/"/g, '""') + '"' : raw
  }
  lines.push('报账场次明细')
  lines.push(['批次', batch.code, '月份', batch.month, '客户', batch.clientName ?? ''].map(escape).join(','))
  lines.push(['目标总额', plan.totalTarget, '已排总额', plan.totalPlanned, '差额', plan.diff].map(escape).join(','))
  lines.push('')
  lines.push(['序号', '片区', '支行', '主题', '单价', '人数', '金额'].map(escape).join(','))
  for (const session of plan.sessions) {
    lines.push([session.no, session.districtName, session.branchName, session.themeName, session.price, session.people, session.amount].map(escape).join(','))
  }
  lines.push('')
  lines.push(['片区汇总', '目标', '已排', '差额', '场次'].map(escape).join(','))
  for (const item of plan.byDistrict) {
    lines.push([item.name, item.target, item.planned, item.diff, item.sessions].map(escape).join(','))
  }
  lines.push('')
  lines.push(['主题汇总', '单价', '场次', '金额'].map(escape).join(','))
  for (const item of plan.byTheme) {
    lines.push([item.themeName, item.price, item.count, item.amount].map(escape).join(','))
  }
  if (plan.warnings.length > 0) {
    lines.push('')
    lines.push('提示')
    for (const warning of plan.warnings) lines.push(escape(warning))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
