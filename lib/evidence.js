/**
 * 证据链审查：逐场次检查「这场活动能不能被证明发生过、金额对不对得上」。
 *
 * 规则全部是确定性检查（时间、地点、金额、重复、来源、数量），不依赖模型。
 * 输出分 error（阻断：这场不能进报账包）与 warn（提示：需人工确认）。
 */

export const RULE_IDS = {
  ACTIVITY: 'E01',
  NO_PHOTO: 'E02',
  PHOTO_COUNT: 'E03',
  PHOTO_TIME: 'E04',
  BRANCH: 'E05',
  DUPLICATE: 'E06',
  ORIGIN: 'E07',
  PEOPLE: 'E08',
  AMOUNT: 'E09',
  INVOICE: 'E10',
  KIND_MISSING: 'E11',
}

const RULES = [
  {
    id: RULE_IDS.ACTIVITY,
    severity: 'error',
    title: '缺真实活动关联',
    check(session) {
      if (session.activityId) return null
      return { message: '这场没有关联到真实活动（activityId 为空），无法证明发生过', fix: '把场次关联到活动档期系统里的已完成活动' }
    },
  },
  {
    id: RULE_IDS.NO_PHOTO,
    severity: 'error',
    title: '没有现场照片',
    check(session, ctx) {
      if (ctx.photos.length > 0) return null
      return { message: '这场没有任何现场照片', fix: '补传当次活动照片（实拍）' }
    },
  },
  {
    id: RULE_IDS.PHOTO_COUNT,
    severity: 'error',
    title: '照片数量不足',
    check(session, ctx) {
      const need = ctx.spec.minPhotos
      if (ctx.photos.length >= need) return null
      return { message: '现场照片 ' + String(ctx.photos.length) + ' 张，标准要求 ' + String(need) + ' 张', fix: '补传到标准张数' }
    },
  },
  {
    id: RULE_IDS.PHOTO_TIME,
    severity: 'error',
    title: '照片时间对不上',
    check(session, ctx) {
      const window = ctx.spec.photoWindowDays
      const outside = ctx.photos.filter((photo) => {
        if (typeof photo.shotAt !== 'number') return true
        const day = 24 * 60 * 60 * 1000
        if (typeof session.plannedDate === 'number') {
          return Math.abs(photo.shotAt - session.plannedDate) > (window + 0.5) * day
        }
        const reference = ctx.monthStart
        return photo.shotAt < reference || photo.shotAt >= reference + 32 * day
      })
      if (outside.length === 0) return null
      return {
        message: outside.length + ' 张照片的拍摄时间不在' + (typeof session.plannedDate === 'number' ? '活动日 ±' + String(window) + ' 天' : '批次月份') + '内',
        fix: '换成当次活动的照片，或核实照片时间',
      }
    },
  },
  {
    id: RULE_IDS.BRANCH,
    severity: 'error',
    title: '照片地点与支行不一致',
    check(session, ctx) {
      if (!session.branchId) return null
      const wrong = ctx.photos.filter((photo) => photo.branchId && photo.branchId !== session.branchId)
      if (wrong.length === 0) return null
      return { message: wrong.length + ' 张照片标注的支行与本场不一致', fix: '核对照片所属支行' }
    },
  },
  {
    id: RULE_IDS.DUPLICATE,
    severity: 'error',
    title: '照片重复使用',
    check(session, ctx) {
      if (ctx.duplicates.length === 0) return null
      return {
        message: ctx.duplicates.length + ' 张照片的指纹在同一批次的其他场次里出现过',
        fix: '同一张照片只能用于一场活动',
      }
    },
  },
  {
    id: RULE_IDS.ORIGIN,
    severity: 'error',
    title: '证据来源不是实拍',
    check(session, ctx) {
      const bad = ctx.photos.filter((photo) => photo.origin && photo.origin !== 'camera')
      if (bad.length === 0) return null
      return { message: bad.length + ' 张照片来源是 ' + [...new Set(bad.map((photo) => photo.origin))].join('/') + '，不是实拍', fix: '生成/合成图不能作为报账凭证' }
    },
  },
  {
    id: RULE_IDS.PEOPLE,
    severity: 'warn',
    title: '参与人数低于主题要求',
    check(session, ctx) {
      const signin = ctx.signins[0]
      if (signin === undefined || typeof signin.people !== 'number') return null
      if (signin.people >= ctx.spec.minPeople) return null
      return { message: '签到 ' + String(signin.people) + ' 人，主题要求 ' + String(ctx.spec.minPeople) + ' 人', fix: '核对人数或改用匹配的单价档' }
    },
  },
  {
    id: RULE_IDS.AMOUNT,
    severity: 'error',
    title: '金额与单价对不上',
    check(session, ctx) {
      const invoice = ctx.invoices[0]
      if (invoice === undefined || typeof invoice.amount !== 'number') return null
      if (invoice.amount === session.amount) return null
      return { message: '凭据金额 ' + String(invoice.amount) + ' 元，场次金额 ' + String(session.amount) + ' 元', fix: '核对发票/结算单' }
    },
  },
  {
    id: RULE_IDS.INVOICE,
    severity: 'warn',
    title: '缺结算凭据',
    check(session, ctx) {
      if (ctx.invoices.length > 0) return null
      return { message: '没有发票/结算单记录', fix: '补录结算凭据' }
    },
  },
  {
    id: RULE_IDS.KIND_MISSING,
    severity: 'warn',
    title: '缺标准要求的材料',
    check(session, ctx) {
      const missing = ctx.spec.requiredKinds.filter((kind) => !ctx.byKind[kind] || ctx.byKind[kind].length === 0)
      if (missing.length === 0) return null
      return { message: '缺少：' + missing.map(kindLabel).join('、'), fix: '按标准补齐材料' }
    },
  },
]

const KIND_LABELS = {
  photo: '现场照片',
  signin: '签到表',
  invoice: '发票/结算单',
  staff: '人员到场记录',
  other: '其他材料',
}

export function kindLabel(kind) {
  return KIND_LABELS[kind] ?? String(kind)
}

/** 会话的唯一键：批次 + 场次序号。 */
export function sessionKeyOf(batchId, sessionNo) {
  return String(batchId) + '#' + String(sessionNo)
}

function monthStart(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''))
  if (match === null) return 0
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, 1, 0, 0, 0) - 8 * 60 * 60 * 1000
}

/** 取本场次的证据。 */
function evidenceOf(all, key) {
  return all.filter((record) => record.sessionKey === key)
}

function specFor(standard, session, theme) {
  const byTheme = standard !== null && typeof standard === 'object' ? standard.themes : null
  const found = byTheme !== null && byTheme !== undefined ? byTheme[session.themeId] : undefined
  const minPeople = found !== undefined && typeof found.minPeople === 'number'
    ? found.minPeople
    : (theme !== null && typeof theme.basePeople === 'number' ? theme.basePeople : 15)
  return {
    minPhotos: found !== undefined && Number.isFinite(found.minPhotos) ? found.minPhotos : 2,
    requiredKinds: found !== undefined && Array.isArray(found.requiredKinds) ? found.requiredKinds : ['photo', 'signin'],
    photoWindowDays: found !== undefined && Number.isFinite(found.photoWindowDays) ? found.photoWindowDays : 0,
    minPeople,
  }
}

/**
 * 审查一个批次。
 * @param {object} data store 文档
 * @param {object} batch 批次（含 plan.sessions）
 * @param {object} standard 标准（可为 null，用默认值）
 */
export function checkBatch(data, batch, standard = null) {
  const plan = batch.plan
  if (plan === null || plan === undefined) {
    return { ok: true, batchId: batch.id, verdict: 'blocked', score: 0, findings: [{ ruleId: 'E00', severity: 'error', message: '批次还没排产', fix: '先求解' }], sessions: [], summary: { sessions: 0, passed: 0, failed: 0, warnings: 0 } }
  }
  const allEvidence = Array.isArray(data.evidence) ? data.evidence : []
  const themes = Array.isArray(data.themes) ? data.themes : []
  const themeById = new Map(themes.map((theme) => [theme.id, theme]))
  const monthStartMs = monthStart(batch.month)

  // 全批次的照片指纹统计：同一指纹出现在多个场次 = 重复使用。
  const fingerprintOwners = new Map()
  for (const session of plan.sessions) {
    const key = sessionKeyOf(batch.id, session.no)
    for (const photo of evidenceOf(allEvidence, key)) {
      if (photo.kind !== 'photo' || typeof photo.sha256 !== 'string' || photo.sha256 === '') continue
      const owners = fingerprintOwners.get(photo.sha256) ?? new Set()
      owners.add(key)
      fingerprintOwners.set(photo.sha256, owners)
    }
  }

  const results = []
  for (const session of plan.sessions) {
    const key = sessionKeyOf(batch.id, session.no)
    const records = evidenceOf(allEvidence, key)
    const photos = records.filter((record) => record.kind === 'photo')
    const byKind = {}
    for (const record of records) {
      byKind[record.kind] = byKind[record.kind] ?? []
      byKind[record.kind].push(record)
    }
    const duplicates = photos.filter((photo) => {
      const owners = fingerprintOwners.get(photo.sha256)
      return owners !== undefined && owners.size > 1
    })
    const theme = themeById.get(session.themeId) ?? null
    const spec = specFor(standard, session, theme)
    const ctx = {
      photos,
      signins: byKind.signin ?? [],
      invoices: byKind.invoice ?? [],
      byKind,
      duplicates,
      spec,
      monthStart: monthStartMs,
    }
    const findings = []
    for (const rule of RULES) {
      const finding = rule.check(session, ctx)
      if (finding !== null) findings.push({ ruleId: rule.id, severity: rule.severity, title: rule.title, ...finding })
    }
    const errors = findings.filter((finding) => finding.severity === 'error').length
    const warns = findings.filter((finding) => finding.severity === 'warn').length
    const score = Math.max(0, 100 - errors * 25 - warns * 5)
    results.push({
      no: session.no,
      sessionKey: key,
      districtName: session.districtName,
      branchName: session.branchName,
      themeName: session.themeName,
      amount: session.amount,
      evidenceCount: records.length,
      score,
      verdict: errors > 0 ? 'blocked' : warns > 0 ? 'warn' : 'pass',
      findings,
    })
  }

  const passed = results.filter((item) => item.verdict === 'pass').length
  const failed = results.filter((item) => item.verdict === 'blocked').length
  const warnings = results.filter((item) => item.verdict === 'warn').length
  const score = results.length === 0 ? 0 : Math.round((results.reduce((sum, item) => sum + item.score, 0) / results.length) * 10) / 10
  const verdict = failed > 0 ? 'blocked' : warnings > 0 ? 'warn' : 'pass'
  return {
    ok: true,
    batchId: batch.id,
    batchCode: batch.code,
    verdict,
    score,
    summary: { sessions: results.length, passed, failed, warnings },
    sessions: results,
  }
}
