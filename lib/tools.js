/**
 * Agent-tool half of the plugin (mounted by the `reimbursement-manager` preset).
 *
 * Every tool uses the same `lib/api.js` operations as the HTTP half and the
 * same per-dataDir store singleton, so the panel and the model always agree.
 */
import {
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

export const inject = ['tools']

function textOf(value) {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch (_error) {
    return String(value)
  }
}

const OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render(_args, value) {
    return [{ type: 'text', text: textOf(value) }]
  },
}

function register(ctx, definition) {
  return ctx.effect(() => ctx.tools.register(definition), 'reimbursement: tool ' + definition.name)
}

function wrap(fn) {
  return async (args) => fn(args ?? {})
}

/** Trimmed plan for model replies (keeps token cost low). */
function briefPlan(plan) {
  if (plan === null || plan === undefined) return null
  return {
    totalTarget: plan.totalTarget,
    totalPlanned: plan.totalPlanned,
    diff: plan.diff,
    sessionCount: plan.sessionCount,
    byDistrict: plan.byDistrict,
    byTheme: plan.byTheme,
    warnings: plan.warnings,
  }
}

export function apply(ctx) {
  const store = getStore(ctx)

  register(ctx, {
    name: 'reimbursement_state',
    description: '报账工作台现状：主题数与单价档、片区与支行、批次列表、尚未确认价格的主题。开始任何报账计算前先调用它。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUTPUT,
    execute: wrap(() => {
      const state = getState(store)
      return {
        ok: true,
        counts: state.counts,
        prices: state.prices,
        settings: state.settings,
        pendingThemes: state.pendingThemes,
        districts: state.districts,
        batches: state.batches,
      }
    }),
  })

  register(ctx, {
    name: 'reimbursement_batch_create',
    description: '创建一个报账批次：指定月份与各片区目标金额（元）。不传 districts 时使用各片区当前的月度目标。金额必须是 50 的整数倍，否则会有零头。',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'string', description: '月份，格式 YYYY-MM，例如 2026-11' },
        clientName: { type: 'string', description: '客户/甲方名称，默认「银行活动报账」' },
        districts: {
          type: 'array',
          description: '片区目标列表；省略则用片区月度目标',
          items: {
            type: 'object',
            properties: {
              districtId: { type: 'string', description: '片区 id' },
              target: { type: 'number', description: '该片区目标金额（元）' },
            },
            required: ['districtId', 'target'],
            additionalProperties: false,
          },
        },
      },
      required: ['month'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => createBatch(store, args, 'agent').then((batch) => ({
      ok: true,
      batch: { id: batch.id, code: batch.code, month: batch.month, districts: batch.districts },
    }))),
  })

  register(ctx, {
    name: 'reimbursement_batch_solve',
    description: '对批次执行倒推求解：按各片区目标金额、主题单价与「单主题占比上限」算出场次组合。返回片区汇总、主题汇总和提示（残差、超限主题等）。',
    parameters: {
      type: 'object',
      properties: {
        batchId: { type: 'string', description: '批次 id，例如 rb_1' },
        maxThemeShare: { type: 'number', description: '单主题场次占比上限，0-1，默认 0.3' },
        maxSessions: { type: 'number', description: '总场次上限，默认 400' },
        includeSeasonal: { type: 'boolean', description: '是否把节日限定主题也纳入（默认否）' },
      },
      required: ['batchId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap(async (args) => {
      const batch = await solveBatch(store, args.batchId, args)
      return { ok: true, batch: { id: batch.id, code: batch.code, status: batch.status }, plan: briefPlan(batch.plan) }
    }),
  })

  register(ctx, {
    name: 'reimbursement_batch_get',
    description: '读取一个批次的完整场次清单（序号、片区、支行、主题、单价、金额）与汇总。',
    parameters: {
      type: 'object',
      properties: { batchId: { type: 'string', description: '批次 id' } },
      required: ['batchId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => {
      const batch = getBatch(store, args.batchId)
      return { ok: true, batch: { id: batch.id, code: batch.code, month: batch.month, status: batch.status, districts: batch.districts }, plan: batch.plan ?? null }
    }),
  })

  register(ctx, {
    name: 'reimbursement_batch_export',
    description: '导出批次明细 CSV（含片区汇总与主题汇总）。返回文件名与 CSV 文本，可直接保存为 .csv 用 Excel 打开。',
    parameters: {
      type: 'object',
      properties: { batchId: { type: 'string', description: '批次 id' } },
      required: ['batchId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => {
      const document = exportBatch(store, args.batchId)
      return { ok: true, filename: document.filename, csv: document.body.replace(/^\uFEFF/, '') }
    }),
  })

  register(ctx, {
    name: 'reimbursement_batch_delete',
    description: '删除一个批次（不可恢复）。',
    parameters: {
      type: 'object',
      properties: { batchId: { type: 'string', description: '批次 id' } },
      required: ['batchId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => deleteBatch(store, args.batchId)),
  })

  register(ctx, {
    name: 'reimbursement_theme_update',
    description: '修改一个主题的单价/基准人数/是否节日限定/价格确认状态。单价必须是 50 的整数倍（现有档位 1650/1700/1800/2000/3000）。',
    parameters: {
      type: 'object',
      properties: {
        themeId: { type: 'string', description: '主题 id，例如 thm_09' },
        basePrice: { type: 'number', description: '基准单价（元，50 的整数倍）' },
        basePeople: { type: 'number', description: '基准人数' },
        seasonal: { type: 'boolean', description: '是否节日限定（不参与日常报账）' },
        priceStatus: { type: 'string', enum: ['confirmed', 'pending'], description: '价格是否已确认' },
        note: { type: 'string', description: '备注' },
      },
      required: ['themeId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => updateTheme(store, args.themeId, args, 'agent').then((theme) => ({
      ok: true,
      theme: { id: theme.id, name: theme.name, basePrice: theme.basePrice, basePeople: theme.basePeople, seasonal: theme.seasonal, priceStatus: theme.priceStatus },
    }))),
  })

  register(ctx, {
    name: 'reimbursement_simulate',
    description: '纯数字数据模拟：用合成月份/片区目标（按当前片区月度目标上下浮动）批量压测倒推算法，返回精确平账率、场次分布、单主题占比分布与最差场景。不生成图片、不产生任何凭证，只用于算法回归与内部演示。',
    parameters: {
      type: 'object',
      properties: {
        months: { type: 'number', description: '模拟几个月，默认 12' },
        scenariosPerMonth: { type: 'number', description: '每月几个场景，默认 3' },
        scaleMin: { type: 'number', description: '目标下限倍数，默认 0.8' },
        scaleMax: { type: 'number', description: '目标上限倍数，默认 1.2' },
        maxThemeShare: { type: 'number', description: '单主题占比上限，默认用设置里的值' },
        seed: { type: 'number', description: '随机种子（可复现），默认 20261105' },
      },
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => simulate(store, args)),
  })

  register(ctx, {
    name: 'reimbursement_evidence_add',
    description: '给某个批次的某一场录入一条证据：照片（必须带 sha256 指纹）、签到表、发票/结算单、人员到场记录。photo 的 origin 只能是 camera（实拍）；generated/composited 会被审查判为阻断。',
    parameters: {
      type: 'object',
      properties: {
        batchId: { type: 'string', description: '批次 id，例如 rb_1' },
        sessionNo: { type: 'number', description: '场次序号（清单里的序号）' },
        kind: { type: 'string', enum: ['photo', 'signin', 'invoice', 'staff', 'other'], description: '证据类型' },
        origin: { type: 'string', enum: ['camera', 'generated', 'composited', 'manual'], description: '来源，照片应为 camera' },
        sha256: { type: 'string', description: '照片指纹（kind=photo 必填），用于查重' },
        shotAt: { type: 'number', description: '拍摄时间（毫秒时间戳）' },
        branchId: { type: 'string', description: '所属支行 id，默认取场次支行' },
        people: { type: 'number', description: '签到/参与人数（kind=signin）' },
        amount: { type: 'number', description: '凭据金额（kind=invoice）' },
        note: { type: 'string', description: '备注' },
      },
      required: ['batchId', 'sessionNo', 'kind'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => addEvidence(store, args, 'agent')),
  })

  register(ctx, {
    name: 'reimbursement_evidence_remove',
    description: '删除一条录错的证据。',
    parameters: {
      type: 'object',
      properties: { evidenceId: { type: 'string', description: '证据 id，例如 ev_1' } },
      required: ['evidenceId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => removeEvidence(store, args.evidenceId)),
  })

  register(ctx, {
    name: 'reimbursement_evidence_check',
    description: '证据链审查：逐场次检查是否关联真实活动、照片数量/时间/支行/查重/来源、签到人数、金额与凭据是否一致。返回每场的判定（pass/warn/blocked）、得分与具体问题。',
    parameters: {
      type: 'object',
      properties: { batchId: { type: 'string', description: '批次 id' } },
      required: ['batchId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => checkEvidence(store, args.batchId)),
  })

  register(ctx, {
    name: 'reimbursement_standard',
    description: '读取当前报账材料标准（每个主题：最少照片张数、必需材料类型、人数下限、照片时间窗口）。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUTPUT,
    execute: wrap(() => getStandard(store)),
  })

  register(ctx, {
    name: 'reimbursement_standard_derive',
    description: '从真实场次的历史证据里推导标准：某材料在 ≥80% 的真实场次出现就列为必需，照片张数取分位数。样本不足的主题沿用默认。confirm=true 才写入生效。',
    parameters: {
      type: 'object',
      properties: {
        minSamples: { type: 'number', description: '每个主题最少样本场次，默认 3' },
        share: { type: 'number', description: '必需项出现率门槛，0-1，默认 0.8' },
        confirm: { type: 'boolean', description: '是否写入并生效，默认 false（只预览）' },
      },
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => deriveStandardForStore(store, args)),
  })

  register(ctx, {
    name: 'reimbursement_session_link',
    description: '把一个报账场次关联到真实活动（活动档期系统的 activity id），并可指定计划日期。关联后证据链审查会核对照片时间、支行与活动是否一致。',
    parameters: {
      type: 'object',
      properties: {
        batchId: { type: 'string', description: '批次 id' },
        sessionNo: { type: 'number', description: '场次序号' },
        activityId: { type: 'string', description: '真实活动 id，例如活动档期系统里的活动编号' },
        plannedDate: { type: 'number', description: '计划日期（毫秒时间戳），可选' },
      },
      required: ['batchId', 'sessionNo'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap(async (args) => {
      const session = await updateSession(store, args.batchId, args.sessionNo, args)
      return { ok: true, session: { no: session.no, activityId: session.activityId ?? null, plannedDate: session.plannedDate ?? null } }
    }),
  })

  register(ctx, {
    name: 'reimbursement_assets_summary',
    description: '活动照片库现状：总张数、体积、月份分布、支行/主题 Top、时间来源（EXIF/文件名/目录）、重复组数量。开始找素材前先看它。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUTPUT,
    execute: wrap(() => assetsSummary()),
  })

  register(ctx, {
    name: 'reimbursement_assets_search',
    description: '在活动照片库里检索素材（按关键词/支行/主题/月份）。返回相对路径、拍摄时间、时间来源、指纹。用于给某个场次找候选照片。',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', description: '关键词：支行/主题/文件名片段' },
        branch: { type: 'string', description: '支行名（精确匹配目录解析结果）' },
        theme: { type: 'string', description: '主题名（精确匹配）' },
        month: { type: 'string', description: '月份 YYYY-MM' },
        limit: { type: 'number', description: '最多返回条数，默认 40，最大 200' },
      },
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => searchAssets(args)),
  })

  register(ctx, {
    name: 'reimbursement_assets_duplicates',
    description: '照片库里的重复组：同一张图（或高度相似）被放在多个目录下，常见于同一批照片被记到不同支行。用于排查「一张图多处使用」。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUTPUT,
    execute: wrap(() => duplicateGroups()),
  })

  register(ctx, {
    name: 'reimbursement_district_update',
    description: '修改片区的名称或月度目标金额（元）。',
    parameters: {
      type: 'object',
      properties: {
        districtId: { type: 'string', description: '片区 id' },
        name: { type: 'string', description: '片区名称' },
        monthlyTarget: { type: 'number', description: '月度目标金额（元）' },
        note: { type: 'string', description: '备注' },
      },
      required: ['districtId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    execute: wrap((args) => updateDistrict(store, args.districtId, args).then((district) => ({
      ok: true,
      district: { id: district.id, name: district.name, monthlyTarget: district.monthlyTarget },
    }))),
  })
}
