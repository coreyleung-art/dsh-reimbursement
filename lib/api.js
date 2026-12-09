/**
 * Operations shared by the HTTP half and the agent-tool half.
 * Every function reads the store document and writes through `store.mutate`.
 */
import { planToCsv, solvePlan } from './plan.js'
import { runSimulation } from './simulation.js'
import { checkBatch, sessionKeyOf } from './evidence.js'
import { defaultStandard, deriveStandard, summarizeStandard } from './standard.js'

export class ApiError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.details = details
  }
}

const MAX_BATCHES = 240

function pad(value, width = 2) {
  return String(value).padStart(width, '0')
}

function batchCode(month, seq) {
  const compact = String(month || '').replace('-', '')
  return 'BZ-' + (compact === '' ? '000000' : compact) + '-' + pad(seq, 3)
}

function assertMonth(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month.trim())) {
    throw new ApiError('VALIDATION', '月份格式应为 YYYY-MM，例如 2026-11')
  }
  return month.trim()
}

function finiteNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** Compact state for the panel and the model. */
export function getState(store) {
  const data = store.read()
  const batches = (data.batches ?? []).map((batch) => ({
    id: batch.id,
    code: batch.code,
    month: batch.month,
    clientName: batch.clientName,
    status: batch.status,
    totalTarget: batch.plan === null ? null : batch.plan.totalTarget,
    totalPlanned: batch.plan === null ? null : batch.plan.totalPlanned,
    sessionCount: batch.plan === null ? 0 : batch.plan.sessionCount,
    solvedAt: batch.solvedAt ?? null,
    createdAt: batch.createdAt,
  }))
  return {
    ok: true,
    version: 1,
    dataDir: store.dataDir,
    settings: data.settings,
    counts: {
      themes: (data.themes ?? []).length,
      districts: (data.districts ?? []).length,
      branches: (data.branches ?? []).length,
      batches: batches.length,
      evidence: (data.evidence ?? []).length,
    },
    standard: summarizeStandard(data.standard !== null && typeof data.standard === 'object' ? data.standard : defaultStandard(data.themes)),
    prices: [...new Set((data.themes ?? []).map((theme) => theme.basePrice).filter((price) => Number(price) > 0))].sort((left, right) => left - right),
    pendingThemes: (data.themes ?? []).filter((theme) => theme.priceStatus !== 'confirmed').map((theme) => ({
      id: theme.id,
      name: theme.name,
      basePrice: theme.basePrice,
      issues: theme.issues ?? [],
    })),
    themes: data.themes ?? [],
    districts: (data.districts ?? []).map((district) => ({
      ...district,
      branchCount: (data.branches ?? []).filter((branch) => branch.districtId === district.id).length,
    })),
    branches: data.branches ?? [],
    batches,
    updatedAt: data.updatedAt,
  }
}

/** Create a batch (one month, per-district targets, in 元). */
export async function createBatch(store, input, operator = 'human') {
  const month = assertMonth(input?.month)
  const clientName = typeof input?.clientName === 'string' && input.clientName.trim() !== '' ? input.clientName.trim() : '银行活动报账'
  const data = store.read()
  const byId = new Map((data.districts ?? []).map((district) => [district.id, district]))
  const requested = Array.isArray(input?.districts) && input.districts.length > 0
    ? input.districts
    : (data.districts ?? []).map((district) => ({ districtId: district.id, target: district.monthlyTarget }))
  const districtTargets = []
  for (const entry of requested) {
    const district = byId.get(entry.districtId)
    if (district === undefined) throw new ApiError('VALIDATION', '未知片区：' + String(entry.districtId))
    const target = finiteNumber(entry.target)
    if (target === null || target < 0) throw new ApiError('VALIDATION', '片区「' + district.name + '」的目标金额不合法')
    districtTargets.push({ districtId: district.id, name: district.name, target: Math.round(target) })
  }
  if (districtTargets.length === 0) throw new ApiError('VALIDATION', '至少需要一个片区的目标金额')
  const totalTarget = districtTargets.reduce((sum, entry) => sum + entry.target, 0)
  if (totalTarget <= 0) throw new ApiError('VALIDATION', '总目标金额必须大于 0')

  return store.mutate((draft) => {
    if (draft.batches.length >= MAX_BATCHES) throw new ApiError('VALIDATION', '批次数量已达上限 ' + String(MAX_BATCHES) + '，请先删除旧批次')
    draft.seq.batch = (Number(draft.seq.batch) || 0) + 1
    const seq = draft.seq.batch
    const batch = {
      id: 'rb_' + String(seq),
      code: batchCode(month, seq),
      month,
      clientName,
      status: 'draft',
      districts: districtTargets,
      plan: null,
      solvedAt: null,
      operator,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    draft.batches.unshift(batch)
    return batch
  })
}

/** Run the back-solve for one batch and persist the plan. */
export async function solveBatch(store, id, options = {}) {
  const data = store.read()
  const batch = (data.batches ?? []).find((item) => item.id === id)
  if (batch === undefined) throw new ApiError('NOT_FOUND', '没有这个批次：' + String(id))
  const plan = solvePlan(data, { districts: batch.districts }, {
    maxThemeShare: finiteNumber(options.maxThemeShare) ?? undefined,
    maxSessions: finiteNumber(options.maxSessions) ?? undefined,
    includeSeasonal: options.includeSeasonal === true,
  })
  return store.mutate((draft) => {
    const target = (draft.batches ?? []).find((item) => item.id === id)
    if (target === undefined) throw new ApiError('NOT_FOUND', '批次已不存在：' + String(id))
    target.plan = plan
    target.solvedAt = Date.now()
    target.status = 'planned'
    target.updatedAt = Date.now()
    return target
  })
}

/** Read one batch (with its plan). */
export function getBatch(store, id) {
  const data = store.read()
  const batch = (data.batches ?? []).find((item) => item.id === id)
  if (batch === undefined) throw new ApiError('NOT_FOUND', '没有这个批次：' + String(id))
  return batch
}

/** Delete one batch. */
export async function deleteBatch(store, id) {
  const data = store.read()
  if (!(data.batches ?? []).some((item) => item.id === id)) throw new ApiError('NOT_FOUND', '没有这个批次：' + String(id))
  return store.mutate((draft) => {
    draft.batches = (draft.batches ?? []).filter((item) => item.id !== id)
    return { ok: true, id }
  })
}

/** Update one theme (price / seasonality / confirmation status). */
export async function updateTheme(store, id, patch, operator = 'human') {
  const data = store.read()
  const theme = (data.themes ?? []).find((item) => item.id === id)
  if (theme === undefined) throw new ApiError('NOT_FOUND', '没有这个主题：' + String(id))
  const next = {}
  if (patch?.basePrice !== undefined) {
    const price = finiteNumber(patch.basePrice)
    if (price === null || price <= 0) throw new ApiError('VALIDATION', '单价必须是正数')
    if (price % 50 !== 0) throw new ApiError('VALIDATION', '单价必须是 50 的整数倍（当前价格档 1650/1700/1800/2000/3000 都是 50 的倍数）')
    next.basePrice = Math.round(price)
  }
  if (patch?.basePeople !== undefined) {
    const people = finiteNumber(patch.basePeople)
    if (people === null || people <= 0) throw new ApiError('VALIDATION', '基准人数必须是正数')
    next.basePeople = Math.round(people)
  }
  if (patch?.seasonal !== undefined) next.seasonal = patch.seasonal === true
  if (patch?.priceStatus !== undefined) {
    if (!['confirmed', 'pending'].includes(patch.priceStatus)) throw new ApiError('VALIDATION', 'priceStatus 只能是 confirmed 或 pending')
    next.priceStatus = patch.priceStatus
  }
  if (patch?.note !== undefined) next.note = String(patch.note)
  if (Object.keys(next).length === 0) throw new ApiError('VALIDATION', '没有可更新的字段')
  return store.mutate((draft) => {
    const target = (draft.themes ?? []).find((item) => item.id === id)
    if (target === undefined) throw new ApiError('NOT_FOUND', '主题已不存在：' + String(id))
    Object.assign(target, next, { updatedAt: Date.now(), updatedBy: operator })
    return target
  })
}

/** Update one district's name / monthly target. */
export async function updateDistrict(store, id, patch) {
  const data = store.read()
  const district = (data.districts ?? []).find((item) => item.id === id)
  if (district === undefined) throw new ApiError('NOT_FOUND', '没有这个片区：' + String(id))
  const next = {}
  if (patch?.name !== undefined) {
    const name = String(patch.name).trim()
    if (name === '') throw new ApiError('VALIDATION', '片区名不能为空')
    next.name = name
  }
  if (patch?.monthlyTarget !== undefined) {
    const target = finiteNumber(patch.monthlyTarget)
    if (target === null || target < 0) throw new ApiError('VALIDATION', '月度目标必须是非负数')
    next.monthlyTarget = Math.round(target)
  }
  if (patch?.note !== undefined) next.note = String(patch.note)
  if (Object.keys(next).length === 0) throw new ApiError('VALIDATION', '没有可更新的字段')
  return store.mutate((draft) => {
    const target = (draft.districts ?? []).find((item) => item.id === id)
    if (target === undefined) throw new ApiError('NOT_FOUND', '片区已不存在：' + String(id))
    Object.assign(target, next, { updatedAt: Date.now() })
    return target
  })
}

/** CSV document for a solved batch. */
export function exportBatch(store, id) {
  const batch = getBatch(store, id)
  if (batch.plan === null || batch.plan === undefined) throw new ApiError('VALIDATION', '这个批次还没有算过，先求解再导出')
  return {
    filename: batch.code + '_报账明细.csv',
    contentType: 'text/csv; charset=utf-8',
    body: planToCsv(batch),
  }
}

/**
 * 纯数字数据模拟：用合成月份/片区目标压测倒推算法。
 * 不产生图片、不产生凭证，只返回统计与样例场景。
 */
export function simulate(store, options = {}) {
  const data = store.read()
  try {
    return runSimulation(data, options)
  } catch (error) {
    throw new ApiError('VALIDATION', error instanceof Error ? error.message : String(error))
  }
}

const EVIDENCE_KINDS = ['photo', 'signin', 'invoice', 'staff', 'other']
const EVIDENCE_ORIGINS = ['camera', 'generated', 'composited', 'manual']

/**
 * 把一个场次关联到真实活动（活动档期系统里的 activity id）和/或计划日期。
 * 关联后证据链审查才能核对照片时间与活动是否对得上。
 */
export async function updateSession(store, batchId, sessionNo, patch = {}) {
  const data = store.read()
  const batch = (data.batches ?? []).find((item) => item.id === String(batchId))
  if (batch === undefined) throw new ApiError('NOT_FOUND', '没有这个批次：' + String(batchId))
  if (batch.plan === null || batch.plan === undefined) throw new ApiError('VALIDATION', '批次还没排产')
  const no = Number(sessionNo)
  const session = (batch.plan.sessions ?? []).find((item) => item.no === no)
  if (session === undefined) throw new ApiError('VALIDATION', '批次里没有第 ' + String(sessionNo) + ' 场')
  const next = {}
  if (patch.activityId !== undefined) {
    const activityId = String(patch.activityId).trim()
    if (activityId === '') throw new ApiError('VALIDATION', 'activityId 不能为空')
    next.activityId = activityId
  }
  if (patch.plannedDate !== undefined) {
    const date = Number(patch.plannedDate)
    if (!Number.isFinite(date) || date <= 0) throw new ApiError('VALIDATION', 'plannedDate 必须是毫秒时间戳')
    next.plannedDate = date
  }
  if (Object.keys(next).length === 0) throw new ApiError('VALIDATION', '没有可更新的字段')
  return store.mutate((draft) => {
    const target = (draft.batches ?? []).find((item) => item.id === String(batchId))
    if (target === undefined || target.plan === null) throw new ApiError('NOT_FOUND', '批次或排产结果已不存在')
    const row = target.plan.sessions.find((item) => item.no === no)
    if (row === undefined) throw new ApiError('NOT_FOUND', '场次已不存在')
    Object.assign(row, next)
    target.sessionMeta = target.sessionMeta ?? {}
    target.sessionMeta[String(no)] = { ...(target.sessionMeta[String(no)] ?? {}), ...next }
    return row
  })
}

/** 当前生效的标准：用户确认过的优先，否则按主题生成默认标准。 */
export function getStandard(store) {
  const data = store.read()
  const standard = data.standard !== null && typeof data.standard === 'object' ? data.standard : defaultStandard(data.themes)
  return { ok: true, standard, summary: summarizeStandard(standard) }
}

/** 从真实场次的历史证据里推导标准（默认不落库，confirm 后才生效）。 */
export async function deriveStandardForStore(store, options = {}) {
  const data = store.read()
  const standard = deriveStandard(data, options)
  if (options.confirm === true) {
    await store.mutate((draft) => {
      draft.standard = standard
    })
  }
  return { ok: true, applied: options.confirm === true, standard, summary: summarizeStandard(standard) }
}

/** 录入一条证据。sessionKey 可用 batchId + sessionNo 拼，也可直接传。 */
export async function addEvidence(store, input, operator = 'human') {
  const data = store.read()
  const batchId = String(input?.batchId ?? '')
  const sessionNo = Number(input?.sessionNo)
  const batch = (data.batches ?? []).find((item) => item.id === batchId)
  if (batch === undefined) throw new ApiError('NOT_FOUND', '没有这个批次：' + batchId)
  if (batch.plan === null || batch.plan === undefined) throw new ApiError('VALIDATION', '批次还没排产，先求解再录证据')
  const session = (batch.plan.sessions ?? []).find((item) => item.no === sessionNo)
  if (session === undefined) throw new ApiError('VALIDATION', '批次里没有第 ' + String(sessionNo) + ' 场')
  const kind = String(input?.kind ?? '')
  if (!EVIDENCE_KINDS.includes(kind)) throw new ApiError('VALIDATION', 'kind 只能是 ' + EVIDENCE_KINDS.join(' / '))
  const origin = input?.origin === undefined ? 'camera' : String(input.origin)
  if (!EVIDENCE_ORIGINS.includes(origin)) throw new ApiError('VALIDATION', 'origin 只能是 ' + EVIDENCE_ORIGINS.join(' / '))
  if (kind === 'photo' && typeof input?.sha256 !== 'string') throw new ApiError('VALIDATION', '照片必须提供 sha256 指纹，用于查重')
  if (kind === 'photo' && origin !== 'camera') {
    // 允许录入，但审查会判 error；这里只做提示性字段，不阻断录入。
  }
  const record = {
    id: '',
    sessionKey: sessionKeyOf(batchId, sessionNo),
    batchId,
    sessionNo,
    kind,
    origin,
    shotAt: Number.isFinite(Number(input?.shotAt)) ? Number(input.shotAt) : null,
    branchId: typeof input?.branchId === 'string' && input.branchId !== '' ? input.branchId : session.branchId ?? null,
    sha256: kind === 'photo' ? String(input.sha256) : null,
    people: Number.isFinite(Number(input?.people)) ? Number(input.people) : null,
    amount: Number.isFinite(Number(input?.amount)) ? Number(input.amount) : null,
    note: typeof input?.note === 'string' ? input.note : '',
    createdBy: operator,
    createdAt: Date.now(),
  }
  return store.mutate((draft) => {
    draft.seq.evidence = (Number(draft.seq.evidence) || 0) + 1
    record.id = 'ev_' + String(draft.seq.evidence)
    draft.evidence = Array.isArray(draft.evidence) ? draft.evidence : []
    draft.evidence.push(record)
    return record
  })
}

/** 删除一条证据（录错时用）。 */
export async function removeEvidence(store, id) {
  const data = store.read()
  if (!(data.evidence ?? []).some((record) => record.id === id)) throw new ApiError('NOT_FOUND', '没有这条证据：' + String(id))
  return store.mutate((draft) => {
    draft.evidence = (draft.evidence ?? []).filter((record) => record.id !== id)
    return { ok: true, id }
  })
}

/** 证据链审查：逐场次判定能否进报账包。 */
export function checkEvidence(store, batchId, options = {}) {
  const data = store.read()
  const batch = (data.batches ?? []).find((item) => item.id === String(batchId))
  if (batch === undefined) throw new ApiError('NOT_FOUND', '没有这个批次：' + String(batchId))
  const standard = options.standard ?? (data.standard !== null && typeof data.standard === 'object' ? data.standard : defaultStandard(data.themes))
  const result = checkBatch(data, batch, standard)
  return { ...result, standardSource: standard.source ?? 'default' }
}
