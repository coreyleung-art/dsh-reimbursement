import { rmSync } from 'node:fs'
import { join } from 'node:path'

const profileDir = join(process.cwd(), 'tmp', 'rb-profile')
process.env.DSH_PROFILE_DIR = profileDir
rmSync(join(profileDir, 'reimbursement'), { recursive: true, force: true })

const { getStore } = await import('../lib/store.js')
const { createBatch, solveBatch, getState, exportBatch, updateTheme } = await import('../lib/api.js')

const store = getStore(undefined)
const state = getState(store)
console.log('counts', state.counts, 'prices', state.prices)

const batch = await createBatch(store, {
  month: '2026-11',
  districts: state.districts.map((d) => ({ districtId: d.id, target: d.monthlyTarget })),
})
console.log('batch', batch.id, batch.code, batch.districts.map((d) => d.name + ':' + d.target).join(' '))

const solved = await solveBatch(store, batch.id, {})
const plan = solved.plan
console.log('target', plan.totalTarget, 'planned', plan.totalPlanned, 'diff', plan.diff, 'sessions', plan.sessionCount)
console.log('districts', plan.byDistrict.map((d) => `${d.name} ${d.planned}/${d.target} n=${d.sessions}`).join(' | '))
console.log('themes', plan.byTheme.map((t) => `${t.themeName}×${t.count}`).join(' | '))
console.log('warnings', plan.warnings)
console.log('top share', Math.round((plan.byTheme[0].count / plan.sessionCount) * 100) + '%')

const csv = exportBatch(store, batch.id)
const lines = csv.body.split('\r\n')
console.log('csv rows', lines.length, '| first', lines[3])

// 节日主题不应进入日常报账
const seasonalUsed = plan.sessions.filter((s) => {
  const theme = state.themes.find((t) => t.id === s.themeId)
  return theme && theme.seasonal
})
console.log('seasonal sessions', seasonalUsed.length)

// 改价 -> 重新排产
await updateTheme(store, 'thm_09', { basePrice: 2000, priceStatus: 'confirmed' })
const again = await solveBatch(store, batch.id, { maxThemeShare: 0.2 })
console.log('after price fix: planned', again.plan.totalPlanned, 'diff', again.plan.diff, 'themes', again.plan.byTheme.length)

