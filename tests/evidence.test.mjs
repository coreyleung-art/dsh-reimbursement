import { join } from 'node:path'
import { rmSync } from 'node:fs'

const profileDir = join(process.cwd(), 'tmp', 'rb-profile-evidence')
process.env.DSH_PROFILE_DIR = profileDir
rmSync(join(profileDir, 'reimbursement'), { recursive: true, force: true })

const { getStore } = await import('../lib/store.js')
const api = await import('../lib/api.js')
const { assetsSummary, searchAssets, duplicateGroups } = await import('../lib/assets.js')

// 1) 素材索引
const summary = assetsSummary()
console.log('assets', summary.files, 'files', summary.totalMB, 'MB', 'dups', summary.duplicateGroups, 'groups')
const hits = searchAssets({ q: '白云支行', limit: 3 })
console.log('search 白云支行', hits.total, hits.items[0] && hits.items[0].name)
const byMonth = searchAssets({ month: '2022-05', limit: 2 })
console.log('search 2022-05', byMonth.total)
const dups = duplicateGroups()
console.log('dup groups', dups.groups, dups.files)

// 2) 批次 + 证据链
const store = getStore(undefined)
const state = api.getState(store)
const batch = await api.createBatch(store, { month: '2026-11' })
const solved = await api.solveBatch(store, batch.id, {})
const session = solved.plan.sessions[0]
console.log('solved', solved.plan.sessionCount, 'first session', session.no, session.branchName)

const before = api.checkEvidence(store, batch.id)
console.log('check before evidence:', before.verdict, 'blocked', before.summary.failed)
if (before.verdict !== 'blocked') throw new Error('没证据应该被阻断')

await api.updateSession(store, batch.id, session.no, { activityId: 'HD-261105-001', plannedDate: Date.now() })
const shotAt = Date.now() - 2 * 60 * 60 * 1000

// 两张照片（不同指纹）+ 签到 + 发票
const real = hits.items[0]
await api.addEvidence(store, { batchId: batch.id, sessionNo: session.no, kind: 'photo', origin: 'camera', sha256: real.sha256, shotAt })
await api.addEvidence(store, { batchId: batch.id, sessionNo: session.no, kind: 'photo', origin: 'camera', sha256: real.sha256 + 'x', shotAt })
await api.addEvidence(store, { batchId: batch.id, sessionNo: session.no, kind: 'signin', people: 18, shotAt })
await api.addEvidence(store, { batchId: batch.id, sessionNo: session.no, kind: 'invoice', amount: session.amount, shotAt })

const after = api.checkEvidence(store, batch.id)
const row = after.sessions.find((item) => item.no === session.no)
console.log('check after:', row.verdict, 'score', row.score, 'issues', row.findings.map((f) => f.ruleId).join(',') || 'none')
if (row.verdict !== 'pass') throw new Error('证据齐了应该通过：' + JSON.stringify(row.findings))

// 3) 重复使用：同一指纹出现在另一场
const second = solved.plan.sessions[1]
await api.updateSession(store, batch.id, second.no, { activityId: 'HD-261105-002', plannedDate: Date.now() })
await api.addEvidence(store, { batchId: batch.id, sessionNo: second.no, kind: 'photo', origin: 'camera', sha256: real.sha256, shotAt })
const dupCheck = api.checkEvidence(store, batch.id)
const dupRow = dupCheck.sessions.find((item) => item.no === second.no)
console.log('duplicate session verdict', dupRow.verdict, 'rules', dupRow.findings.map((f) => f.ruleId).join(','))
if (!dupRow.findings.some((f) => f.ruleId === 'E06')) throw new Error('重复指纹没有触发 E06')

// 4) 生成图不能当凭证
await api.addEvidence(store, { batchId: batch.id, sessionNo: second.no, kind: 'photo', origin: 'generated', sha256: 'gen-' + String(Date.now()), shotAt })
const genCheck = api.checkEvidence(store, batch.id)
const genRow = genCheck.sessions.find((item) => item.no === second.no)
console.log('generated origin flagged', genRow.findings.some((f) => f.ruleId === 'E07'))

// 5) 标准：默认 + 推导
const std = api.getStandard(store)
console.log('standard source', std.standard.source, 'themes', Object.keys(std.standard.themes).length)
console.log('theme1 minPhotos', std.summary.themes[0].minPhotos, 'kinds', std.summary.themes[0].requiredKinds.map((k) => k.kind).join('+'))
const derived = await api.deriveStandardForStore(store, { minSamples: 1, share: 0.8, confirm: true })
console.log('derived source', derived.standard.source, 'samples', derived.standard.samples, 'notes', derived.standard.notes.join(' | '))

// 6) 报告输出
console.log('OK evidence+assets+standard')
