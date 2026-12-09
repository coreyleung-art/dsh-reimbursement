/**
 * Reimbursement Workbench — Host half.
 *
 * Wires the durable JSON store and the same-origin HTTP API
 * (`/reimbursement/api/*`) used by the client panel. Agent tools live in
 * `./lib/tools.js` and are mounted by the `reimbursement-manager` preset.
 *
 * Failures are contained: a broken store or a missing web server must never
 * take the Harness down.
 */
import { createHost } from './lib/http.js'

export const inject = ['webServer']

const log = (...args) => console.warn('[reimbursement]', ...args)

export function apply(ctx) {
  let host = null
  try {
    host = createHost(ctx)
  } catch (error) {
    log('failed to initialize host:', error instanceof Error ? error.message : String(error))
  }
  ctx.effect(() => () => {
    if (host === null) return
    try {
      host.dispose()
    } catch (error) {
      log('failed to dispose host:', error instanceof Error ? error.message : String(error))
    }
  }, 'reimbursement: http api + store')
}

export { createHost }
