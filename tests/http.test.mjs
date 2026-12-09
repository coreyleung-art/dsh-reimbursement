import { join } from 'node:path'
import { rmSync } from 'node:fs'

const profileDir = join(process.cwd(), 'tmp', 'rb-profile-http')
process.env.DSH_PROFILE_DIR = profileDir
rmSync(join(profileDir, 'reimbursement'), { recursive: true, force: true })

const { createHost } = await import('../lib/http.js')

let registered = null
const ctx = {
  webServer: {
    register(options) {
      registered = options
      return () => { registered = null }
    },
  },
  effect(fn) { return fn() },
  get() { return undefined },
}

const host = createHost(ctx)
if (registered === null || registered.path !== '/reimbursement') throw new Error('route not registered')
const handler = registered.handler

function request(method, path, body, headers = {}) {
  const listeners = {}
  const req = {
    method,
    url: path,
    headers,
    on(event, fn) { listeners[event] = fn; return req },
    destroy() {},
  }
  const response = {
    statusCode: 0,
    headers: {},
    body: '',
    headersSent: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; this.headersSent = true },
    end(chunk) { if (chunk) this.body += String(chunk) },
  }
  const done = new Promise((resolve) => {
    const originalEnd = response.end.bind(response)
    response.end = (chunk) => { originalEnd(chunk); resolve() }
    handler(req, response)
  })
  if (body !== undefined) {
    setTimeout(() => {
      if (listeners.data && body !== undefined) listeners.data(Buffer.from(JSON.stringify(body)))
      if (listeners.end) listeners.end()
    }, 0)
  } else if (listeners.end) {
    setTimeout(() => listeners.end(), 0)
  }
  return done.then(() => {
    let json = null
    try { json = response.body ? JSON.parse(response.body) : null } catch (_error) { json = null }
    return { status: response.statusCode, json, raw: response.body, contentType: response.headers['content-type'] }
  })
}

const writeHeaders = { 'x-reimbursement': '1' }

const health = await request('GET', '/reimbursement/api/health')
console.log('health', health.status, health.json.version)

const state = await request('GET', '/reimbursement/api/state')
console.log('state', state.status, state.json.counts, state.json.prices.length)

const blocked = await request('POST', '/reimbursement/api/batches', { month: '2026-11' })
console.log('csrf blocked', blocked.status, blocked.json.code)

const created = await request('POST', '/reimbursement/api/batches', { month: '2026-11' }, writeHeaders)
console.log('create', created.status, created.json.batch.code)

const solved = await request('POST', '/reimbursement/api/batches/' + created.json.batch.id + '/solve', {}, writeHeaders)
console.log('solve', solved.status, solved.json.batch.plan.totalPlanned, solved.json.batch.plan.sessionCount)

const csv = await request('GET', '/reimbursement/api/batches/' + created.json.batch.id + '/export.csv')
console.log('export', csv.status, 'content-type', 'csv?', csv.json === null)

const badPrice = await request('PUT', '/reimbursement/api/themes/thm_09', { basePrice: 2010 }, writeHeaders)
console.log('bad price rejected', badPrice.status, badPrice.json.error)

const okPrice = await request('PUT', '/reimbursement/api/themes/thm_09', { basePrice: 2000, priceStatus: 'confirmed' }, writeHeaders)
console.log('price updated', okPrice.status, okPrice.json.theme.basePrice, okPrice.json.theme.priceStatus)

const district = await request('PUT', '/reimbursement/api/districts/dst_a', { monthlyTarget: 90000 }, writeHeaders)
console.log('district updated', district.status, district.json.district.monthlyTarget)

host.dispose()
console.log('disposed', registered === null)

