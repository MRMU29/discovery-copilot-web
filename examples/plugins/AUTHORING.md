# Discovery Copilot 插件作者指南（v1）

适用版本：Discovery Copilot Web v0.3.1（`dc-plugin/1`，`apiVersion: 1`）

本文档面向两类插件作者：

- **Tier B 声明式插件包**：一个 `.dcplugin` 文件（JSON），通过「设置 → 插件 → 导入插件」安装；不执行任何插件代码。
- **Tier A 内置代码插件**：随宿主一起编译打包的 TypeScript 模块，用 `definePlugin` 定义，可使用事件、配置、私有 KV 存储等有限能力。

> 重要边界：v1 不支持从外部加载或执行第三方 JavaScript（无 Tier C 沙箱），没有网络访问、没有任意数据库/会话 Key/Provider 访问。Tier A 只能由宿主开发者在 `src/plugins/bundled/` 中登记后随版本发布。

---

## 1. 快速开始

1. 复制 `public/plugins/samples/ux-research-pack.dcplugin` 作为起点，修改 `id`、`name`、`version` 与贡献内容。
2. 本地校验：

   ```bash
   pnpm plugin:check
   ```

   也可以在宿主中通过 `validatePluginPackage(text, { appVersion: '0.3.1', bundledIds: [...], installed: [] })` 获得 `{ ok, manifest?, problems }`。
3. 打开应用「设置 → 插件 → 导入插件」，选择文件 / 拖拽 / 粘贴 JSON，点击「校验」。校验通过后确认安装；升级时若新增能力，需要重新勾选「我同意新增能力」。
4. 在 AI 对话框（假设识别 / 实验设计 / 报告生成）的模板选择、命令面板、报告新建入口、Dashboard / 项目总览小组件区查看效果。

---

## 2. 插件包（`.dcplugin`）格式

文件是 **UTF-8 JSON 对象**（允许 BOM，校验会剥离并给出 `bom-stripped` 警告），最大 **256 KB**。根对象与所有子对象均为严格对象（`strictObject`）：出现未定义字段会直接 `manifest-invalid`。

> 声明式包**不允许**出现非空的 `configSchema` 或 `settings`（会报 `unsupported-config`）；这两项仅内置代码插件可用。

### 2.1 清单（manifest）逐字段

| 字段 | 类型 / 约束 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `$schema` | 字面量 `"dc-plugin/1"` | 否 | — | 契约标识，建议写上 |
| `id` | 正则 `^[a-z][a-z0-9-]{1,39}$` | 是 | — | 全局唯一；`dc-` / `core-` 为保留前缀（`id-reserved`）；不能与内置插件同名（`duplicate-id`） |
| `name` | 1–60 字符 | 是 | — | 显示名称 |
| `version` | 普通 `x.y.z`（不允许预发布/构建后缀） | 是 | — | 升级时新版本必须严格大于已安装版本，否则 `version-not-newer` |
| `apiVersion` | 整数 ≥ 1 | 是 | — | 当前只支持 `1`；更高版本报 `api-unsupported` |
| `minAppVersion` | 普通 `x.y.z` | 否 | `"0.2.8"` | 应用低于该版本时给出 `incompatible` 警告：仍可安装，但状态为 `incompatible`、不激活贡献 |
| `enabledByDefault` | 布尔 | 否 | `true` | 首次安装后是否默认启用 |
| `description` | ≤ 500 字符 | 否 | `""` | 列表/详情说明 |
| `author` | ≤ 80 字符 | 否 | `""` | 作者 |
| `license` | ≤ 40 字符 | 否 | `""` | 许可证标识 |
| `homepage` | 合法 URL | 否 | — | 主页；示例中可省略 |
| `capabilities` | 字符串数组，最多 12 项，白名单见下 | 否 | `[]` | 必须覆盖 `contributes` 中实际出现的贡献类型 |
| `contributes` | 对象，仅允许 5 个键：`prompts` / `commands` / `reportTemplates` / `panelWidgets` / `i18n` | 否 | `{}` | 声明式贡献 |
| `configSchema` | 对象（字段见 §2.3） | 否 | `{}` | **声明式包必须为空对象** |
| `settings` | 对象（字符串/数字/布尔值） | 否 | `{}` | **声明式包必须为空对象** |

能力白名单与贡献类型对应关系：

| 能力 | 对应贡献 | 未声明时的错误 |
| --- | --- | --- |
| `ai.prompt` | `contributes.prompts` | `capability-missing` |
| `ui.palette` | `contributes.commands` | `capability-missing` |
| `ui.widget` | `contributes.panelWidgets` | `capability-missing` |
| `report.template` | `contributes.reportTemplates` | `capability-missing` |
| `i18n` | `contributes.i18n`（至少一个语言有条目） | `capability-missing` |
| `storage` | Tier A 私有 KV | — |

未在白名单内的能力名会报 `capability-unknown`。

### 2.2 五类贡献

所有贡献 `id` 使用正则 `^[a-z0-9][a-z0-9-]{0,39}$`；同一插件内同一类贡献的 `id` 不可重复（`duplicate-id`）。标题/文本中以 `$` 开头的字符串会按 `contributes.i18n` 查词条，例如 `"title": "$cmd.copyBrief.title"` 对应词条键 `cmd.copyBrief.title`。查找顺序：当前界面语言 → `zh-Hans` → `en` → 原样显示查找键。

#### prompts（AI 提示词模板，最多 20 个）

| 字段 | 约束 |
| --- | --- |
| `task` | 必填，枚举：`identify-assumptions` / `design-experiments` / `generate-report` / `summarize-source` / `extract-source` |
| `id` | 贡献项 id 正则 |
| `version` | 普通 `x.y.z`；写入 AI 账本的 `promptVersion` |
| `title` | 1–120 字符 |
| `description` | ≤ 300 字符，默认 `""` |
| `instruction` | 20–8000 字符；仅允许占位符 `{{language}}` / `{{tone}}` / `{{detail}}`，其他占位符报 `placeholder-not-allowed` |

说明：

- 宿主会在 `instruction` 之后**强制追加输出格式契约**（JSON 形状由宿主独占），插件文本不能覆盖或删除它；`ai:before-run` waterfall 之后宿主仍会校验契约保留。
- 账本中插件模板的 `promptId` 形如 `plugin:<pluginId>:<tplId>`，`promptVersion` 为模板 `version`。

#### commands（命令面板命令，最多 20 个）

| 字段 | 约束 |
| --- | --- |
| `id` | 贡献项 id 正则 |
| `title` | 1–120 字符 |
| `description` | ≤ 200 字符，默认 `""` |
| `when` | `always`（默认）或 `project`；`project` 在无当前项目时灰显并提示 |
| `action` | 三选一，见下 |

`action` 联合类型：

- `{ "kind": "navigate", "to": "..." }`：`to` 1–200 字符，只允许站内白名单路径：
  - `/settings/<小写字母开头的 slug>`，如 `/settings/plugins`
  - `/project/{{projectId}}/<section>`，其中 `<section>` 必须属于应用现有项目分区标识（例如示例中的 `/project/{{projectId}}/report`）
  - 其他目标报 `invalid-command-target`
- `{ "kind": "builtin", "name": "..." }`：仅允许 `new-assumption` / `export-backup` / `toggle-theme`
- `{ "kind": "copy", "text": "..." }`：文本 1–2000 字符，仅允许变量 `{{project.name}}` / `{{project.id}}` / `{{project.description}}` / `{{today}}`，其他占位符报 `placeholder-not-allowed`

#### reportTemplates（报告骨架模板，最多 10 个）

| 字段 | 约束 |
| --- | --- |
| `id` | 贡献项 id 正则 |
| `title` | 1–120 字符 |
| `description` | ≤ 300 字符，默认 `""` |
| `sections` | 1–12 个 `{ "heading": string, "hint"?: string }`；`heading` 1–80 字符，`hint` ≤ 200 字符 |

模板只生成 Markdown 骨架：新建报告时初始内容为每个小节一行 `## <heading>` 加空行，不改变 `generate-report` 的输入契约。

#### panelWidgets（声明式只读小组件，最多 8 个）

| 字段 | 约束 |
| --- | --- |
| `id` | 贡献项 id 正则 |
| `title` | 1–120 字符 |
| `description` | ≤ 300 字符，默认 `""` |
| `slot` | `dashboard`（首页）或 `project.overview`（项目总览） |
| `order` | 整数 0–999，默认 100；同槽位按 `order` 升序，再按插件顺序与贡献顺序 |
| `data` | 1–3 条 `{ "key": string, "query": string, "params"?: { "limit"?: 1..10 } }`；`key` 匹配 `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`，同组件内不可重复 |
| `view` | 声明式视图节点树（见下） |

**只读查询白名单（`query`）与可用字段：**

| query | 返回形状 |
| --- | --- |
| `project.counts` | `{ assumptions, openAssumptions, testingAssumptions, validatedAssumptions, invalidatedAssumptions, experiments, decisions, ostNodes, reports }` |
| `assumptions.byStatus` | `[{ status, count }]` |
| `assumptions.byType` | `[{ type, count }]` |
| `assumptions.topPriority` | `[{ id, statement, type, impact, risk, confidence, priorityScore, status }]`（受 `params.limit` 限制） |
| `experiments.byStatus` | `[{ status, count }]` |
| `experiments.outcomes` | `{ supported, refuted, inconclusive, unlabeled }` |
| `evidence.coverage` | `{ total, labeled, ratio, byType: [{ type, count }], byStrength: [{ strength, count }] }` |
| `decisions.summary` | `{ total, active, superseded, recent: [{ id, statement, decidedAt }] }` |
| `dashboard.summary` | `{ projects, activeProjects, assumptions, openAssumptions, experimentsRunning, staleExperiments }` |

说明：`project.*` / `assumptions.*` / `experiments.*` / `evidence.*` / `decisions.*` 为项目作用域（在项目总览使用）；`dashboard.summary` 为首页作用域。未知 `query` 报 `unknown-query`。

**视图节点（`view`，9 种白名单组件）：**

整棵树最大深度 4、节点总数 ≤ 60（超限报 `limit-exceeded`）；`stack` 子节点 1–60 个，`row` 子节点 1–3 个。

| `type` | 字段 | 说明 |
| --- | --- | --- |
| `stack` | `children: node[]` | 纵向堆叠 |
| `row` | `children: node[]`（1–3） | 横向排列 |
| `text` | `text`（1–300 字符） | 纯文本，可插值 |
| `metric` | `label`（1–120）、`value`（1–120）、`hint?`（≤200） | 指标卡；`value` 为单个标量插值 |
| `badge` | `label`、`value` | 徽标 |
| `list` | `items`（数组引用）、`itemText?`（行模板）、`empty?`（≤200） | 列表；`items` 必须指向数组查询字段 |
| `table` | `rows`（数组引用）、`columns: [{ label(1–80), field(1–60) }]`（1–4 列） | 表格；`field` 为行内字段名 |
| `progress` | `label`、`value`（单个数值插值）、`max?`（正数） | 进度条；证据覆盖率示例 `max: 1` |
| `divider` | 无 | 分隔线 |

**数据引用规则：**

- 插值语法 `{{alias}}`、`{{alias.field}}`、`{{alias.field.sub}}`；别名必须是 `data[].key`。数组上取字段等价于取其行元素字段。
- 仅 `list.items` / `table.rows` 可引用数组；标量位置（`text`、`metric.value`、`badge.value`、`progress.value`、`itemText`、列 `field` 等）必须最终落到标量字段。
- 行模板（`list.itemText`、`table.columns[].field`）使用 `{{row.field}}` 引用当前行；`{{row.*}}` 不能出现在列表行模板之外。
- 未知别名/字段/路径、空引用、在标量位置引用数组或对象，都会报 `unknown-field`；运行时数据缺失显示 `—`。

#### i18n（插件自带词条）

- 8 个语言键：`zh-Hans` / `zh-Hant` / `en` / `ja` / `ko` / `ru` / `de` / `fr`，全部可选；每个语言 ≤ 200 个 key；key 匹配 `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$`；value ≤ 600 字符。
- 建议至少提供 `zh-Hans` 或 `en`，否则校验会给出 `manifest-invalid` 警告（`$key` 会退化为原 key）。

### 2.3 `configSchema`（仅 Tier A 内置插件）

`configSchema` 是「配置键 → 字段定义」的对象；键匹配 `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`。字段为四类之一：

| `type` | 额外字段 | 说明 |
| --- | --- | --- |
| `string` | `default?`（≤2000）、`maxLength?`（1–2000） | 文本输入 |
| `number` | `default?`、`min?`、`max?` | 数字输入 |
| `boolean` | `default?` | 开关 |
| `enum` | `default?`、`options: [{ value(1–100), label(1–120) }]`（1–12 项） | 下拉选择 |

所有字段都有 `label`（1–120）与可选 `description`（≤300），二者都支持 `$key`。`settings` 可作为首次生效的默认配置值。

保存配置时宿主（`PluginRegistry.setConfig`）会按 `configSchema` 校验：类型、长度/范围或枚举值不符、出现未声明的配置键、或插件不存在时抛出 `PluginConfigError`，其 `code` 取自 `PLUGIN_CONFIG_ERROR_CODES`（`stringType` / `stringTooLong` / `numberType` / `numberMin` / `numberMax` / `booleanType` / `enumValue` / `unknownKey` / `unknownPlugin`）；配置表单按 `code` 显示对应错误。

### 2.4 完整示例（`ux-research-pack.dcplugin` 精简版）

```json
{
  "$schema": "dc-plugin/1",
  "id": "ux-research-pack",
  "name": "UX 研究扩展包",
  "version": "1.0.0",
  "apiVersion": 1,
  "minAppVersion": "0.2.8",
  "enabledByDefault": true,
  "description": "面向产品发现流程的 UX 研究模板包。",
  "author": "discovery-copilot 社区示例",
  "license": "MIT",
  "capabilities": ["ai.prompt", "ui.palette", "report.template", "i18n"],
  "contributes": {
    "prompts": [
      {
        "task": "design-experiments",
        "id": "cheapest-first",
        "version": "1.0.0",
        "title": "$prompt.cheapest.title",
        "description": "优先设计成本最低的小实验。",
        "instruction": "你是精益产品发现教练。请从最便宜、最快拿到行为证据的原则设计实验，写清成功标准。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。"
      }
    ],
    "commands": [
      {
        "id": "open-report",
        "title": "$cmd.openReport.title",
        "when": "project",
        "action": { "kind": "navigate", "to": "/project/{{projectId}}/report" }
      }
    ],
    "reportTemplates": [
      {
        "id": "discovery-review",
        "title": "$report.discoveryReview.title",
        "sections": [
          { "heading": "背景与目标", "hint": "为什么做这次发现" },
          { "heading": "关键假设与证据" }
        ]
      }
    ],
    "panelWidgets": [
      {
        "id": "evidence-coverage",
        "title": "证据覆盖率",
        "slot": "project.overview",
        "order": 10,
        "data": [{ "key": "coverage", "query": "evidence.coverage" }],
        "view": {
          "type": "stack",
          "children": [
            {
              "type": "row",
              "children": [
                { "type": "metric", "label": "已标注", "value": "{{coverage.labeled}}" },
                { "type": "metric", "label": "实验总数", "value": "{{coverage.total}}" }
              ]
            },
            { "type": "progress", "label": "证据覆盖率", "value": "{{coverage.ratio}}", "max": 1 }
          ]
        }
      }
    ],
    "i18n": {
      "zh-Hans": {
        "prompt.cheapest.title": "最便宜先验证",
        "cmd.openReport.title": "打开当前项目报告",
        "report.discoveryReview.title": "产品发现评审"
      },
      "en": {
        "prompt.cheapest.title": "Cheapest-first experiments",
        "cmd.openReport.title": "Open project report",
        "report.discoveryReview.title": "Discovery review"
      }
    }
  }
}
```

> 注意：上面的组合示例同时声明了 `panelWidgets`，因此还需要在 `capabilities` 中加入 `"ui.widget"`。完整可运行示例见 `public/plugins/samples/ux-research-pack.dcplugin`。

---

## 3. Tier A 内置代码插件写法

Tier A 插件是宿主仓库中的 TypeScript 文件，**不能从外部安装或加载**。编写步骤：

1. 在 `src/plugins/bundled/<id>.ts` 用 `definePlugin` 定义插件。
2. 在 `src/plugins/bundled/index.ts` 的 `BUNDLED_PLUGINS` 数组登记导出。
3. 若新增界面词条，按宿主 i18n 规则在 8 个词典补齐 `plugins.*` 键（插件贡献文本仍可用 `$key` 走自己的 `contributes.i18n`）。

### 3.1 `definePlugin` 定义

```ts
import { definePlugin } from '@/plugins/runtime'

export const myPlugin = definePlugin({
  manifest: {
    $schema: 'dc-plugin/1',
    id: 'my-bundled-plugin',
    name: '示例内置插件',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '演示 effect / 事件 / 配置。',
    capabilities: [],
    configSchema: {
      suffix: {
        type: 'string',
        label: '后缀文字',
        default: '（本地）',
        maxLength: 100,
      },
    },
    settings: { suffix: '（本地）' },
  },
  inject: ['config', 'events'],
  apply(ctx) {
    ctx.effect(() => {
      ctx.on('report:before-export', (payload) => {
        if (payload.format === 'json') return payload
        const suffix = String(ctx.getConfig().suffix ?? '').trim()
        if (!suffix) return payload
        return { ...payload, content: `${payload.content}\n\n${suffix}\n` }
      })
    })
  },
})
```

### 3.2 `PluginContext` 能力

| 成员 | 说明 |
| --- | --- |
| `pluginId` / `manifest` | 当前插件标识与已补全默认值的清单 |
| `locale` | 当前界面语言（getter，随界面语言动态读取） |
| `t(raw)` | 解析 `$key` 文本（当前语言 → `zh-Hans` → `en` → 原 key） |
| `getConfig()` | 当前生效配置（已按 `configSchema` 填充默认值）；配置变更时 runtime 会先逆序执行全部清理函数再重新 `apply` |
| `effect(fn)` | 注册副作用；`fn` 可返回清理函数。禁用、配置重放、`apply` 失败回滚时按**逆序**执行清理 |
| `on(event, handler)` | 订阅宿主事件：`ai:before-run`（waterfall，可返回新载荷）、`report:before-export`（waterfall，载荷含 `content` / `title` / 可选 `format: 'html' \| 'md' \| 'json'`） |
| `contributePrompt` / `contributeCommand` / `contributeReportTemplate` / `contributeWidget` | 运行时注册贡献；需要清单 `capabilities` 声明对应能力，否则抛 `PluginContributionError`（`capability-missing`） |
| `storage` | 插件私有 KV（`get` / `set` / `remove`），落在 `plugin_data` 表 |

`inject` 可声明 `config` / `events` / `storage`；未声明就访问对应上下文能力会抛 `inject-missing`。`storage` 是特例：除 `inject: ['storage']` 外，还必须在清单的 `capabilities` 中声明 `"storage"`（缺能力抛 `capability-missing`）；KV 的 key 需匹配 `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$`（与声明式插件数据 key 同一规则，不含冒号），单值 ≤ 8 KB、单插件总量 ≤ 256 KB。

### 3.3 运行时语义与限制

- **启用**：runtime 对 `{插件版本, 配置}` 计算指纹；指纹不变时不重复 `apply`（幂等）。`apply` 抛错时逆序回滚已注册的 effect/监听、摘除该插件贡献，状态记为 `failed`，上报 `apply-failed` 问题；界面上以停用呈现。
- **禁用**：逆序执行清理函数，摘除监听与运行时贡献；内置静态贡献（manifest 中声明的 `contributes`）按启用状态过滤。
- **配置变更**：重放（清理旧副作用 → 用新配置重新 `apply`）；配置值来自插件页的配置表单（`PluginConfigForm`）。
- **存储配额**：单值序列化后 ≤ **8 KB**，单插件总量 ≤ **256 KB**；key 需匹配 `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$`，否则抛 `invalid-storage-key`；超限抛 `storage-quota`。
- **安全约束**：`src/plugins/**` 不得 import React / Dexie / `@/db` / `@/ai` / `@/services` / `@/app` / `@/pages` / `@/components`，只允许 `@/schemas`、`@/lib`、`@/domain`、自身与 `zod`；不得使用 `eval` / `new Function` / `innerHTML` / iframe / Worker 代码。
- 插件数据不随 `.dcopilot` 备份导出；`clearProductData` 只清 `plugin_data`（保留安装记录与启停/配置），`resetApp` 才三表全清。

事件 `report:before-export` 的处理器应返回新的载荷对象，不要原地修改；`format` 为 `json` 时建议直接透传，避免破坏备份结构。

---

## 4. 常见 problem 排查

| code | 严重级别 | 常见原因 | 处理 |
| --- | --- | --- | --- |
| `bom-stripped` | warning | 文件以 UTF-8 BOM 开头 | 正常，无需处理；可用 UTF-8 无 BOM 保存 |
| `manifest-invalid` | error | JSON 语法错误；缺少必填字段；长度/正则不符；出现未定义字段；i18n 缺少 `zh-Hans` 和 `en`（此项为 warning） | 对照 §2.1 检查字段名与取值；删掉多余字段；补齐基础语言词条 |
| `id-reserved` | error | `id` 以 `dc-` 或 `core-` 开头 | 换一个不以保留前缀开头的 id |
| `duplicate-id` | error | 同插件内贡献 id 重复（含小组件 data 别名重复）；或与已安装插件/内置插件 id 冲突 | 修改冲突 id；内置 id 见 `src/plugins/bundled/` |
| `version-not-newer` | error | 升级时新 `version` ≤ 已安装版本 | 提升 `version`（例如 `1.0.0` → `1.0.1`）；同版本不能重装覆盖 |
| `api-unsupported` | error | `apiVersion` > 1 | 改为 `1` |
| `incompatible` | warning | `minAppVersion` 高于宿主版本 | 降低 `minAppVersion` 或升级宿主；该状态下插件不会激活 |
| `capability-missing` | error | `contributes` 中有 prompts/commands/reportTemplates/panelWidgets/i18n，但 `capabilities` 未声明对应能力；或 Tier A 插件访问 `ctx.storage` 但 `capabilities` 缺 `"storage"` | 按 §2.1 能力表补全（Tier A 运行时由 `ctx.contributePrompt` 等 `contribute*` 方法校验也会报 `capability-missing`） |
| `capability-unknown` | error | 声明了白名单外的能力名 | 只用 `ai.prompt` / `ui.palette` / `ui.widget` / `report.template` / `i18n` / `storage` |
| `unsupported-config` | error | 声明式包里 `configSchema` 或 `settings` 非空 | 删除这两个字段或改为 `{}`；配置表单仅内置插件支持 |
| `placeholder-not-allowed` | error | prompt `instruction` 用了 `{{language}} / {{tone}} / {{detail}}` 之外的占位符；或 copy 命令用了 `{{project.name}} / {{project.id}} / {{project.description}} / {{today}}` 之外的变量 | 改为允许的占位符；普通花括号文本避免写成 `{{...}}` |
| `invalid-command-target` | error | navigate 目标不是 `/settings/<slug>` 或 `/project/{{projectId}}/<现有分区>` | 改用白名单路径；分区名必须与项目导航一致 |
| `unknown-query` | error | 小组件 `data[].query` 不在 9 个白名单查询中 | 使用 §2.2 表格中的 query |
| `unknown-field` | error | `{{alias}}` 别名未声明；字段路径拼错；数组/对象用在了标量位置；`{{row.*}}` 出现在列表行模板外；`list.items` / `table.rows` 指向的查询不是数组 | 对照查询形状修正路径；仅对数组字段使用 `items` / `rows`，行内用 `{{row.field}}` |
| `limit-exceeded` | error | 超过大小/数量限制（256KB、各类贡献最大个数、widget 深度 >4 或节点 >60、i18n 每语言 >200 键等） | 拆分或删减内容；限额常量见 `src/schemas/plugin.ts` |
| `apply-failed` | error | Tier A `apply` 抛出异常；runtime 已回滚 | 查看插件页问题列表与宿主错误上下文；修复 `apply` 或配置后重新启用 |
| `storage-quota` | error | Tier A `ctx.storage.set` 超过单值 8KB 或单插件 256KB | 减少存储内容或分片前先清理旧数据 |

运行时 `PluginContributionError` 还可能给出 `inject-missing`（未在 `inject` 声明就访问 `getConfig` / 事件 / storage）与 `invalid-storage-key`（存储 key 不合法）。

---

## 5. 提交前自检清单

- [ ] `id` / 贡献 id 合法且不重复；`version` 为严格递增的 `x.y.z`。
- [ ] `capabilities` 与五类贡献一一对应，无多余未知能力。
- [ ] prompt 只含 `{{language}}` / `{{tone}}` / `{{detail}}`；copy 只含 4 个允许变量。
- [ ] navigate 目标在白名单内；`when: "project"` 的命令已考虑无项目上下文。
- [ ] 小组件的 query、字段路径、数组/标量位置、组件深度与节点数均合法。
- [ ] 所有 `$key` 至少在 `zh-Hans` 或 `en` 中有词条。
- [ ] 文件 ≤ 256 KB；`pnpm plugin:check` 通过；示例包唯一来源为 `public/plugins/samples/ux-research-pack.dcplugin`（`examples/plugins/` 不再保留重复副本）。
- [ ] Tier A 插件：副作用放进 `ctx.effect` 并返回清理函数；已跑 `pnpm arch:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`。
