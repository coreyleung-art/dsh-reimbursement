/**
 * Host HTTP half: same-origin JSON API under `/reimbursement/api`.
 *
 * Non-GET requests must carry `x-reimbursement: 1` (a CSRF guard: browsers
 * cannot send a custom header cross-origin without a preflight the server
 * never grants).
 */
import {
  ApiError,
  addEvidence,
  checkEvidence,
  createBatch,
  deleteBatch,
  deriveStandardForStore,
  exportBatch,
  getBatch,
  getStandard,
  getState,
  removeEvidence,
  simulate,
  solveBatch,
  updateDistrict,
  updateSession,
  updateTheme,
} from './api.js'
import { assetsSummary, duplicateGroups, searchAssets } from './assets.js'
import { getStore } from './store.js'

const ROUTE_PREFIX = '/reimbursement'
const API_PREFIX = '/reimbursement/api'
const WRITE_HEADER = 'x-reimbursement'
const MAX_BODY_BYTES = 1024 * 1024
const VERSION = '0.1.0'

const log = (...args) => console.warn('[reimbursement]', ...args)

const STATUS_BY_CODE = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL: 500,
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function sendDownload(response, document) {
  const body = Buffer.from(document.body, 'utf8')
  response.writeHead(200, {
    'content-type': document.contentType,
    'content-disposition': 'attachment; filename="' + document.filename.replace(/"/g, '') + '"',
    'cache-control': 'no-store',
    'content-length': body.length,
  })
  response.end(body)
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError('VALIDATION', '请求体过大（上限 1MB）'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (chunks.length === 0) {
        resolve(null)
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (_error) {
        reject(new ApiError('VALIDATION', '请求体不是合法 JSON'))
      }
    })
    request.on('error', (error) => reject(new ApiError('INTERNAL', '读取请求失败：' + String(error && error.message ? error.message : error))))
  })
}

/** Route table. Each handler gets `{ store, params, body, operator }`. */
function buildRoutes() {
  return [
    { method: 'GET', pattern: /^\/health$/, handler: ({ store }) => ({ ok: true, version: VERSION, dataDir: store.dataDir }) },
    { method: 'GET', pattern: /^\/state$/, handler: ({ store }) => getState(store) },

    { method: 'POST', pattern: /^\/batches$/, handler: async ({ store, body, operator }) => ({ ok: true, batch: await createBatch(store, body, operator) }) },
    { method: 'GET', pattern: /^\/batches\/([^/]+)$/, handler: ({ store, params }) => ({ ok: true, batch: getBatch(store, decodeURIComponent(params[0])) }) },
    { method: 'POST', pattern: /^\/batches\/([^/]+)\/solve$/, handler: async ({ store, params, body }) => ({ ok: true, batch: await solveBatch(store, decodeURIComponent(params[0]), body ?? {}) }) },
    { method: 'DELETE', pattern: /^\/batches\/([^/]+)$/, handler: async ({ store, params }) => deleteBatch(store, decodeURIComponent(params[0])) },
    {
      method: 'GET',
      pattern: /^\/batches\/([^/]+)\/export\.csv$/,
      download: true,
      handler: ({ store, params }) => exportBatch(store, decodeURIComponent(params[0])),
    },

    { method: 'PUT', pattern: /^\/themes\/([^/]+)$/, handler: async ({ store, params, body, operator }) => ({ ok: true, theme: await updateTheme(store, decodeURIComponent(params[0]), body ?? {}, operator) }) },
    { method: 'PUT', pattern: /^\/districts\/([^/]+)$/, handler: async ({ store, params, body }) => ({ ok: true, district: await updateDistrict(store, decodeURIComponent(params[0]), body ?? {}) }) },

    { method: 'POST', pattern: /^\/simulate$/, handler: async ({ store, body }) => simulate(store, body ?? {}) },

    { method: 'GET', pattern: /^\/standard$/, handler: ({ store }) => getStandard(store) },
    { method: 'POST', pattern: /^\/standard\/derive$/, handler: async ({ store, body }) => deriveStandardForStore(store, body ?? {}) },
    { method: 'POST', pattern: /^\/evidence$/, handler: async ({ store, body, operator }) => ({ ok: true, evidence: await addEvidence(store, body ?? {}, operator) }) },
    { method: 'DELETE', pattern: /^\/evidence\/([^/]+)$/, handler: async ({ store, params }) => removeEvidence(store, decodeURIComponent(params[0])) },
    { method: 'POST', pattern: /^\/batches\/([^/]+)\/check$/, handler: ({ store, params, body }) => checkEvidence(store, decodeURIComponent(params[0]), body ?? {}) },
    { method: 'PUT', pattern: /^\/batches\/([^/]+)\/sessions\/(\d+)$/, handler: async ({ store, params, body }) => ({ ok: true, session: await updateSession(store, decodeURIComponent(params[0]), Number(params[1]), body ?? {}) }) },

    { method: 'GET', pattern: /^\/assets\/summary$/, handler: () => assetsSummary() },
    {
      method: 'GET',
      pattern: /^\/assets$/,
      handler: ({ query }) => searchAssets({
        q: query.get('q') ?? '',
        branch: query.get('branch') ?? '',
        theme: query.get('theme') ?? '',
        month: query.get('month') ?? '',
        limit: Number(query.get('limit') ?? 40),
      }),
    },
    { method: 'GET', pattern: /^\/assets\/duplicates$/, handler: () => duplicateGroups() },
  ]
}

async function handleRequest(routes, store, request, response) {
  const method = (request.method ?? 'GET').toUpperCase()
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const path = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : url.pathname
  if (method !== 'GET' && method !== 'HEAD') {
    if (request.headers[WRITE_HEADER] !== '1') {
      sendJson(response, 403, { ok: false, code: 'WRITE_PROTECTED', error: '写操作缺少 ' + WRITE_HEADER + ': 1 请求头' })
      return
    }
  }
  const operator = request.headers['x-reimbursement-operator'] === 'agent' ? 'agent' : 'human'
  const body = method === 'GET' || method === 'HEAD' ? null : await readBody(request)
  for (const route of routes) {
    if (route.method !== method) continue
    const match = route.pattern.exec(path)
    if (match === null) continue
    const result = await route.handler({ store, request, params: match.slice(1), query: url.searchParams, body, operator })
    if (route.download === true) sendDownload(response, result)
    else sendJson(response, 200, result)
    return
  }
  sendJson(response, 404, { ok: false, code: 'NOT_FOUND', error: '未知接口：' + method + ' ' + url.pathname })
}

export function createHost(ctx) {
  const store = getStore(ctx)
  const routes = buildRoutes()
  let disposeHttp = null
  let retryTimer = null
  let disposed = false

  const handler = (request, response) => {
    handleRequest(routes, store, request, response).catch((error) => {
      const apiError = error instanceof ApiError ? error : new ApiError('INTERNAL', '内部错误：' + String(error && error.message ? error.message : error))
      if (!(error instanceof ApiError)) log('request failed:', error)
      try {
        if (!response.headersSent) {
          sendJson(response, STATUS_BY_CODE[apiError.code] ?? 500, { ok: false, code: apiError.code, error: apiError.message })
        } else {
          response.end()
        }
      } catch (sendError) {
        log('failed to send error response:', sendError)
      }
    })
  }

  const register = (attempt) => {
    if (disposed) return
    try {
      disposeHttp = ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (attempt < 8) {
        log('HTTP route registration attempt ' + String(attempt) + ' failed (' + message + '); retrying')
        retryTimer = setTimeout(() => {
          retryTimer = null
          register(attempt + 1)
        }, 250 * attempt)
      } else {
        log('failed to register HTTP routes:', error)
      }
    }
  }

  try {
    if (ctx !== null && ctx !== undefined && typeof ctx.webServer?.register === 'function') register(1)
    else log('webServer service is unavailable; the HTTP API was not registered')
  } catch (error) {
    log('failed to register HTTP routes:', error)
  }

  const dispose = () => {
    disposed = true
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    try {
      if (typeof disposeHttp === 'function') disposeHttp()
    } catch (error) {
      log('failed to dispose HTTP routes:', error)
    }
  }

  return { store, routes, dispose }
}

export { API_PREFIX, ROUTE_PREFIX, VERSION }
