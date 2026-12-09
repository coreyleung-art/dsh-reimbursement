import { join } from 'node:path'
import { rmSync } from 'node:fs'

const profileDir = join(process.cwd(), 'tmp', 'rb-profile-sim')
process.env.DSH_PROFILE_DIR = profileDir
rmSync(join(profileDir, 'reimbursement'), { recursive: true, force: true })

const { getStore } = await import('../lib/store.js')
const { simulate } = await import('../lib/api.js')

const store = getStore(undefined)
const first = simulate(store, { months: 12, scenariosPerMonth: 3, seed: 42 })
console.log('scenarios', first.scenarios)
console.log('summary', first.summary)
console.log('worst', first.worst && { target: first.worst.target, planned: first.worst.planned, diff: first.worst.diff, sessions: first.worst.sessions })

// 同种子必须可复现
const again = simulate(store, { months: 12, scenariosPerMonth: 3, seed: 42 })
if (JSON.stringify(first.summary) !== JSON.stringify(again.summary)) throw new Error('同种子结果不一致')

// 不同种子应当不同
const other = simulate(store, { months: 12, scenariosPerMonth: 3, seed: 7 })
if (JSON.stringify(other.summary) === JSON.stringify(first.summary)) throw new Error('不同种子结果完全相同（可疑）')
console.log('determinism ok; other seed meanAbsDiff', other.summary.meanAbsDiff)

// 收紧主题上限后，平均单主题占比应当下降
const strict = simulate(store, { months: 12, scenariosPerMonth: 3, seed: 42, maxThemeShare: 0.15 })
const loose = simulate(store, { months: 12, scenariosPerMonth: 3, seed: 42, maxThemeShare: 0.5 })
console.log('share strict/loose', strict.summary.avgTopShare, loose.summary.avgTopShare)
if (!(strict.summary.avgTopShare <= loose.summary.avgTopShare)) throw new Error('收紧上限没有降低主题占比')

// 越界参数被夹到合法范围（months 0 -> 1）
const clamped = simulate(store, { months: 0, scenariosPerMonth: 0 })
console.log('clamped scenarios', clamped.scenarios, 'months', clamped.months, 'perMonth', clamped.scenariosPerMonth)
if (clamped.months !== 1 || clamped.scenariosPerMonth !== 1) throw new Error('参数夹取失败')
console.log('note', first.note)
