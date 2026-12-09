import { join } from 'node:path'
import { rmSync } from 'node:fs'

const profileDir = join(process.cwd(), 'tmp', 'rb-profile-tools')
process.env.DSH_PROFILE_DIR = profileDir
rmSync(join(profileDir, 'reimbursement'), { recursive: true, force: true })

const { apply } = await import('../lib/tools.js')

const tools = new Map()
const disposers = []
const ctx = {
  tools: {
    register(definition) {
      tools.set(definition.name, definition)
      return () => tools.delete(definition.name)
    },
  },
  effect(fn) {
    const dispose = fn()
    disposers.push(dispose)
    return dispose
  },
}

apply(ctx)
console.log('tools', [...tools.keys()].join(', '))

const state = await tools.get('reimbursement_state').execute({})
console.log('state counts', state.counts, 'pending', state.pendingThemes.length)

const created = await tools.get('reimbursement_batch_create').execute({ month: '2026-12' })
console.log('created', created.batch.code, created.batch.districts.map((d) => d.target).join('/'))

const solved = await tools.get('reimbursement_batch_solve').execute({ batchId: created.batch.id })
console.log('solved', solved.plan.totalPlanned, solved.plan.sessionCount, 'warnings', solved.plan.warnings.length)

const full = await tools.get('reimbursement_batch_get').execute({ batchId: created.batch.id })
console.log('sessions', full.plan.sessions.length, 'first', full.plan.sessions[0].branchName, full.plan.sessions[0].themeName)

const exported = await tools.get('reimbursement_batch_export').execute({ batchId: created.batch.id })
console.log('csv', exported.filename, 'lines', exported.csv.split('\r\n').length)

const theme = await tools.get('reimbursement_theme_update').execute({ themeId: 'thm_02', basePeople: 15, priceStatus: 'confirmed' })
console.log('theme', theme.theme.id, theme.theme.basePeople, theme.theme.priceStatus)

const district = await tools.get('reimbursement_district_update').execute({ districtId: 'dst_b', monthlyTarget: 60000 })
console.log('district', district.district.name, district.district.monthlyTarget)

const deleted = await tools.get('reimbursement_batch_delete').execute({ batchId: created.batch.id })
console.log('deleted', deleted.ok)

// 渲染器输出
const rendered = tools.get('reimbursement_state').output.render({}, { ok: true })
console.log('render type', rendered[0].type, 'len', rendered[0].text.length)

