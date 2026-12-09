# 报账工作台（dsh-reimbursement）

把「本月要报多少钱」变成「可交付、可追溯的场次清单」的活动报账插件。

## 它做什么

| 模块 | 能力 |
|---|---|
| 主题库 | 20 个真实主题（含单价、基准人数、超员单价、节日限定标记、价格确认状态） |
| 片区 | 片区月度目标 + 下辖支行（当前为示例数据，等真实片区表替换） |
| 批次 | 按月建批次：各片区目标金额 → 倒推场次组合 → 场次清单 → 导出 CSV |
| 仿真压测 | 纯数字模拟：合成几十~几百个月度场景跑倒推算法，看精确平账率、场次与主题占比分布 |
| 证据链审查 | 逐场次 11 条规则（活动关联/照片数量/时间/支行/查重/来源/人数/金额/凭据），判 pass/warn/blocked |
| 材料标准 | 从真实场次的证据组合推导每个主题的材料标准（样本不足自动回退默认） |
| 素材库 | 743 张真实照片的只读索引：按支行/主题/月份检索、25 组重复检测 |
| 倒推算法 | 按 50 元为单位做分层 DP：偏差最小 → 场次最少，并限制「单主题占比」与「总场次上限」 |
| 校验 | 金额不是 50 的倍数时提示零头；主题超限、残差、节日主题排除都会列在提示里 |

## 关键业务规则

1. **单价都是 50 的倍数**（1650/1700/1800/2000/3000），目标金额不是 50 的倍数就一定会有零头。
2. **单主题占比上限**（默认 30%）：不加这个约束，最少场次解会塌缩成「全用水晶树」。
3. **节日限定主题默认不参与日常报账**；需要时勾选 `includeSeasonal`。
4. 费用只算基准档（≤基准人数）；超员加价记录在主题库里，尚未进入求解（P1）。

## 安装

```powershell
# 在 DSH 里
plugin_manager install_bundle dsh-reimbursement  # target = 本目录绝对路径
```

安装后：侧边栏出现「报账工作台」入口；新建会话选「报账管家」模式可使用 `reimbursement_*` 工具。

## HTTP API

前缀 `/reimbursement/api`，写操作需带请求头 `x-reimbursement: 1`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/state` | 全量状态（主题、片区、支行、批次、待确认价格） |
| POST | `/batches` | 建批次 `{month, districts:[{districtId,target}]}` |
| GET | `/batches/:id` | 批次详情（含 plan） |
| POST | `/batches/:id/solve` | 倒推求解 `{maxThemeShare,maxSessions,includeSeasonal}` |
| DELETE | `/batches/:id` | 删除批次 |
| GET | `/batches/:id/export.csv` | 导出明细 CSV（UTF-8 BOM，Excel 直接打开） |
| PUT | `/themes/:id` | 改主题单价/人数/节日标记/价格确认 |
| PUT | `/districts/:id` | 改片区名称/月度目标 |
| POST | `/simulate` | 跑数字模拟 `{months,scenariosPerMonth,scaleMin,scaleMax,seed,maxThemeShare}` |
| POST | `/evidence` | 录入证据 `{batchId,sessionNo,kind,origin,sha256,shotAt,people,amount}` |
| DELETE | `/evidence/:id` | 删除证据 |
| POST | `/batches/:id/check` | 证据链审查，返回逐场判定与得分 |
| PUT | `/batches/:id/sessions/:no` | 场次关联真实活动 `{activityId,plannedDate}` |
| GET | `/standard` | 当前材料标准 |
| POST | `/standard/derive` | 从历史推导标准 `{minSamples,share,confirm}` |
| GET | `/assets/summary` | 素材库摘要（743 张、月份分布、支行/主题 Top、时间来源） |
| GET | `/assets?q=&branch=&theme=&month=` | 素材检索 |
| GET | `/assets/duplicates` | 重复组（同一张图多个目录） |

> `/simulate` 只跑金额→场次，不生成图片、不产生凭证。

## Agent 工具

`reimbursement_state / reimbursement_batch_create / reimbursement_batch_solve /
reimbursement_batch_get / reimbursement_batch_export / reimbursement_batch_delete /
reimbursement_theme_update / reimbursement_district_update / reimbursement_simulate /
reimbursement_session_link / reimbursement_evidence_add / reimbursement_evidence_remove /
reimbursement_evidence_check / reimbursement_standard / reimbursement_standard_derive /
reimbursement_assets_summary / reimbursement_assets_search / reimbursement_assets_duplicates`

## 数据位置

`<profile>/reimbursement/data.json`（原子写，保留一份 `.bak`）。首次启动自动写入 20 个主题与示例片区。

## 开发

```powershell
node build.mjs          # 由 src/client/*.js 生成 client.js
node --check client.js  # 语法检查
```

## 还没做（P1+）

- 支行别名归一表、图片库主题 → 20 报账主题的映射
- 素材库写操作（导入新照片、人工打标、把素材挂到场次）
- 超员人数计价进入求解
- 真实片区表导入、支行与业务系统对接
- 飞书审批 + 云盘归档
- XLSX 导出（当前是 CSV）
